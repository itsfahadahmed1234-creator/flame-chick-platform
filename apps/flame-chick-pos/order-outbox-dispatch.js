/* Incremental POS outbox dispatchers for initial Takeaway creates and
 * server-linked Dine-in append operations. Other commands remain separate.
 */
(function(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.FlameChickPosOrderOutboxDispatch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';

  function fail(message, code, status) {
    const error = new Error(message);
    error.code = code || 'POS_OUTBOX_DISPATCH_ERROR';
    if (status) error.status = status;
    return error;
  }
  function isRecord(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }
  function clone(value) {
    if (value === undefined) return undefined;
    try { return JSON.parse(JSON.stringify(value)); }
    catch (_) { throw fail('The frozen POS create snapshot is not serializable.', 'POS_OUTBOX_PAYLOAD_INVALID', 409); }
  }
  function paymentMethod(value) {
    return String(value?.method || value?.payment_method || '').trim().toLowerCase();
  }
  function paymentMatches(expected, actual) {
    if (!expected) return actual == null;
    if (!isRecord(actual)) return false;
    return String(expected.request_id || '') === String(actual.requestId || actual.request_id || '') &&
      Number(expected.amount) === Number(actual.amount) &&
      String(expected.payment_method || '').toLowerCase() === paymentMethod(actual);
  }

  function createTakeawayCreateDispatcher(options) {
    const config = options || {};
    const outbox = config.outbox;
    const store = config.store;
    const readOrder = config.readOrder;
    const buildSyncPayload = config.buildSyncPayload;
    const syncPayloadContentSignature = config.syncPayloadContentSignature;
    const sendRequest = config.sendRequest;
    const acknowledgementMatches = config.acknowledgementMatches;
    const paymentIntentAcknowledged = config.paymentIntentAcknowledged;
    const applyServerState = config.applyServerState;
    const snapshot = config.snapshot;
    const branchId = config.branchId;
    const buildOptions = config.buildOptions;
    const now = typeof config.now === 'function' ? config.now : () => new Date();

    if (!outbox || typeof outbox.normalizeEnvelope !== 'function' ||
        typeof outbox.selectNextOperation !== 'function' ||
        !store || typeof store.ensureEnvelope !== 'function' ||
        typeof store.attachRequest !== 'function' ||
        typeof store.updateOperation !== 'function' ||
        typeof store.acknowledgeOperation !== 'function' ||
        typeof readOrder !== 'function' ||
        typeof buildSyncPayload !== 'function' ||
        typeof syncPayloadContentSignature !== 'function' ||
        typeof sendRequest !== 'function' ||
        typeof acknowledgementMatches !== 'function' ||
        typeof paymentIntentAcknowledged !== 'function' ||
        typeof applyServerState !== 'function') {
      throw fail('The Takeaway outbox dispatcher dependencies are incomplete.', 'POS_OUTBOX_DISPATCH_CONFIG_INVALID');
    }

    async function dispatch(localOrderId, onAttemptCounted) {
      const id = String(localOrderId || '').trim();
      if (!id) throw fail('A local POS order ID is required.', 'POS_OUTBOX_STORE_ORDER_ID_REQUIRED', 400);

      const initialOrder = await readOrder(id);
      if (!isRecord(initialOrder) ||
          String(initialOrder.orderSource || '').toUpperCase() !== 'POS' ||
          String(initialOrder.fulfillmentType || '').trim().toLowerCase() !== 'takeaway' ||
          initialOrder.checkoutPending !== false ||
          String(initialOrder.status || '').trim().toLowerCase() !== 'pending' ||
          !['pending', 'failed', 'syncing'].includes(String(initialOrder.syncStatus || '').trim().toLowerCase()) ||
          initialOrder.serverOrderId) {
        return { handled: false, notEligible: true };
      }
      const ensured = await store.ensureEnvelope(id);
      let envelope = ensured?.queue || ensured;
      envelope = outbox.normalizeEnvelope(envelope);
      const first = envelope.operations[0];
      if (!first) throw fail('The saved Takeaway create operation is missing from its outbox.', 'POS_OUTBOX_OPERATION_NOT_FOUND', 409);
      if (first.state === 'needs_review') {
        return { handled: false, needsReview: true };
      }
      if (first.kind !== 'create_order' ||
          String(first.localOrderId) !== id ||
          String(first.syncOrderId) !== String(envelope.syncOrderId)) {
        throw fail('The first queued command is not the expected initial Takeaway create.', 'POS_OUTBOX_OPERATION_ROUTE_UNDEFINED', 409);
      }
      const source = first.payload?.order;
      if (!isRecord(source) || String(source.fulfillmentType || '').trim().toLowerCase() !== 'takeaway') {
        throw fail('The Takeaway queue mirror and immutable create snapshot disagree. Keep the operation for Manager review.', 'POS_OUTBOX_SOURCE_SNAPSHOT_MISMATCH', 409);
      }
      if (Number(source.localRevision) !== Number(first.targetRevision)) {
        throw fail('The saved Takeaway create snapshot has a different local revision from its operation.', 'POS_OUTBOX_LOCAL_REVISION_DRIFT', 409);
      }

      let operation = first;
      if (!operation.request) {
        const immutableOrder = clone(source);
        if (operation.payload.payment) {
          immutableOrder.pendingPayment = {
            requestId: operation.payload.payment.request_id,
            amount: operation.payload.payment.amount,
            method: operation.payload.payment.payment_method
          };
        }
        const body = buildSyncPayload(immutableOrder, snapshot, branchId, buildOptions);
        const attached = await store.attachRequest(id, operation.operationId, {
          endpoint: 'flame-chick-order-api',
          method: 'POST',
          query: null,
          body
        });
        operation = attached.operation || outbox.selectNextOperation(attached.queue);
      } else {
        operation = outbox.selectNextOperation(envelope);
      }
      if (!operation?.request || !operation.requestFingerprint ||
          operation.requestFingerprint !== outbox.stableStringify(operation.request)) {
        throw fail('The exact Takeaway create request was not durably prepared.', 'POS_OUTBOX_REQUEST_UNPREPARED', 409);
      }

      let current = await readOrder(id);
      if (!isRecord(current) || String(current.localOrderId || '') !== id ||
          String(current.syncOrderId || '') !== operation.syncOrderId ||
          Number(current.localRevision) !== Number(operation.targetRevision)) {
        throw fail('The local Takeaway order changed after its immutable create operation was saved. Keep the original request for Manager review.', 'POS_OUTBOX_LOCAL_REVISION_DRIFT', 409);
      }
      if (!paymentMatches(operation.payload.payment, current.pendingPayment)) {
        throw fail('A different Takeaway payment intent is now saved locally than the one in the immutable create operation.', 'POS_OUTBOX_LOCAL_PAYMENT_DRIFT', 409);
      }

      const currentBody = buildSyncPayload(current, snapshot, branchId, buildOptions);
      if (syncPayloadContentSignature(currentBody) !==
          syncPayloadContentSignature(operation.request.body)) {
        throw fail('The Takeaway order content changed after its create request was frozen. The original request remains queued for Manager review.', 'POS_OUTBOX_LOCAL_CONTENT_DRIFT', 409);
      }

      const attemptedAt = now();
      const attemptedAtIso = attemptedAt instanceof Date ? attemptedAt.toISOString() : new Date(attemptedAt).toISOString();
      const nextAttempts = (Number(current.syncAttempts) || 0) + 1;
      const updated = await store.updateOperation(id, operation.operationId, {
        state: 'syncing',
        attempts: (Number(operation.attempts) || 0) + 1,
        nextAttemptAt: 0,
        lastAttemptAt: attemptedAtIso,
        lastError: ''
      }, {
        syncStatus: 'syncing',
        syncAttempts: nextAttempts,
        lastSyncAttemptAt: attemptedAtIso,
        lastSyncError: '',
        nextSyncAt: 0
      });
      if (typeof onAttemptCounted === 'function') onAttemptCounted();
      operation = outbox.selectNextOperation(updated.queue);
      if (!operation?.request) {
        throw fail('The first Takeaway operation was not dispatchable after request preparation.', 'POS_OUTBOX_REQUEST_UNPREPARED', 409);
      }

      const body = operation.request.body;
      const response = await sendRequest(operation.request);
      if (!acknowledgementMatches(body, response) ||
          String(response.fulfillment_type || '').toLowerCase() !== 'pickup') {
        throw fail('The server did not confirm the exact Takeaway order identity, fulfillment and revision. The saved create request remains queued.', 'POS_SYNC_ACK_MISMATCH', 503);
      }
      if (operation.payload.payment) {
        const expectedPayment = operation.payload.payment;
        const exactPaymentEcho = response.request_id === expectedPayment.request_id &&
          Number(response.amount) === Number(expectedPayment.amount) &&
          String(response.payment_method || '').toLowerCase() === String(expectedPayment.payment_method || '').toLowerCase() &&
          outbox.UUID_RE.test(String(response.payment_id || ''));
        if (!exactPaymentEcho ||
            !paymentIntentAcknowledged(body.payment, current.pendingPayment, response)) {
          throw fail('The server did not confirm the exact Takeaway create payment. Keep the same order/payment request for retry; do not collect again.', 'POS_PAYMENT_ACK_MISMATCH', 503);
        }
      }

      current = await readOrder(id);
      if (!isRecord(current) || Number(current.localRevision) !== Number(operation.targetRevision) ||
          String(current.syncOrderId || '') !== operation.syncOrderId ||
          !paymentMatches(operation.payload.payment, current.pendingPayment)) {
        throw fail('The Takeaway order changed while its initial create was being confirmed. The server result is retained for exact retry and Manager review.', 'POS_OUTBOX_LOCAL_REVISION_DRIFT', 409);
      }
      const currentAfterBody = buildSyncPayload(current, snapshot, branchId, buildOptions);
      if (syncPayloadContentSignature(currentAfterBody) !== syncPayloadContentSignature(body)) {
        throw fail('The Takeaway order content changed while the initial create was being confirmed. The original request remains queued for Manager review.', 'POS_OUTBOX_LOCAL_CONTENT_DRIFT', 409);
      }

      const nextOrder = applyServerState(clone(current), response);
      nextOrder.serverSyncContentSignature = syncPayloadContentSignature(body);
      if (operation.payload.payment) nextOrder.pendingPayment = null;
      nextOrder.syncStatus = 'synced';
      nextOrder.syncAttempts = 0;
      nextOrder.lastSyncError = '';
      nextOrder.nextSyncAt = 0;
      nextOrder.lastSyncAttemptAt = attemptedAtIso;
      const completedAt = now();
      nextOrder.syncedAt = completedAt instanceof Date ? completedAt.toISOString() : new Date(completedAt).toISOString();

      const acknowledgement = {
        operationId: operation.operationId,
        sequence: operation.sequence,
        localOrderId: operation.localOrderId,
        syncOrderId: operation.syncOrderId,
        localRevision: operation.targetRevision
      };
      const committed = await store.acknowledgeOperation(id, acknowledgement, nextOrder);
      return {
        handled: true,
        response,
        order: committed.order,
        queue: committed.queue,
        acknowledgedOperation: committed.acknowledgedOperation
      };
    }

    return Object.freeze({ dispatch });
  }

  function createDineInAppendDispatcher(options) {
    const config = options || {};
    const outbox = config.outbox;
    const store = config.store;
    const buildSyncPayload = config.buildSyncPayload;
    const syncPayloadContentSignature = config.syncPayloadContentSignature;
    const sendRequest = config.sendRequest;
    const acknowledgementMatches = config.acknowledgementMatches;
    const normalizeAppendQueue = config.normalizeAppendQueue;
    const acknowledgeAppend = config.acknowledgeAppend;
    const acknowledgeLocalPayment = config.acknowledgeLocalPayment;
    const applyServerState = config.applyServerState;
    const snapshot = config.snapshot;
    const branchId = config.branchId;
    const buildOptions = config.buildOptions;
    const now = typeof config.now === 'function' ? config.now : () => new Date();

    if (!outbox || typeof outbox.normalizeEnvelope !== 'function' ||
        typeof outbox.selectNextOperation !== 'function' ||
        typeof outbox.sameOperationPayload !== 'function' ||
        typeof outbox.stableStringify !== 'function' ||
        !store || typeof store.ensureEnvelope !== 'function' ||
        typeof store.read !== 'function' ||
        typeof store.attachRequest !== 'function' ||
        typeof store.updateOperation !== 'function' ||
        typeof store.acknowledgeOperation !== 'function' ||
        typeof buildSyncPayload !== 'function' ||
        typeof syncPayloadContentSignature !== 'function' ||
        typeof sendRequest !== 'function' ||
        typeof acknowledgementMatches !== 'function' ||
        typeof normalizeAppendQueue !== 'function' ||
        typeof acknowledgeAppend !== 'function' ||
        typeof acknowledgeLocalPayment !== 'function' ||
        typeof applyServerState !== 'function') {
      throw fail('The Dine-in append outbox dispatcher dependencies are incomplete.', 'POS_OUTBOX_DISPATCH_CONFIG_INVALID');
    }

    function sameAppendRow(operation, row) {
      if (!operation || operation.kind !== 'dinein_append' ||
          operation.operationId !== String(row?.requestId || '') ||
          Number(operation.baseRevision) !== Number(row?.baseServerRevision) ||
          Number(operation.targetRevision) !== Number(row?.localRevision)) return false;
      const payload = clone(operation.payload);
      delete payload.payment;
      return outbox.sameOperationPayload(payload, row);
    }

    function sameDineInCoreSnapshot(order, snapshot) {
      if (!isRecord(order) || !isRecord(snapshot)) return false;
      const fields = [
        'tableId','tableNumber','customerName','phone','notes','discount',
        'catalogPublicationId','catalogVersion'
      ];
      const normalize = (field, value) => {
        if (field === 'discount' || field === 'catalogVersion') {
          const number = Number(value ?? 0);
          return Number.isFinite(number) ? number : null;
        }
        const text = String(value ?? '').trim();
        return field === 'catalogPublicationId' ? text.toLowerCase() : text;
      };
      return fields.every(field =>
        outbox.stableStringify(normalize(field, order[field])) ===
        outbox.stableStringify(normalize(field, snapshot[field]))
      );
    }

    function buildRequest(operation) {
      const source = operation.payload;
      if (!isRecord(source) || !isRecord(source.fullOrderSnapshot) ||
          !Array.isArray(source.items) || !source.items.length ||
          !Array.isArray(source.fullItems) || !source.fullItems.length) {
        throw fail('The saved Dine-in append does not contain a complete immutable revision snapshot.', 'POS_OUTBOX_DINEIN_APPEND_SNAPSHOT_INVALID', 409);
      }
      const targetRevision = Number(operation.targetRevision);
      const fullSnapshot = {
        ...clone(source.fullOrderSnapshot),
        items: clone(source.fullItems),
        localRevision: targetRevision
      };
      const appendOrder = {
        ...fullSnapshot,
        items: clone(source.items),
        localRevision: targetRevision
      };
      if (source.payment) {
        appendOrder.pendingPayment = {
          requestId: source.payment.request_id,
          amount: source.payment.amount,
          method: source.payment.payment_method
        };
      }
      const payload = buildSyncPayload(appendOrder, snapshot, branchId, buildOptions);
      const fullOrderPayload = buildSyncPayload(fullSnapshot, snapshot, branchId, buildOptions);
      payload.amendment_mode = 'append';
      payload.base_server_revision = Number(operation.baseRevision);
      payload.amendment_request_id = operation.operationId;
      payload.full_order_items = clone(fullOrderPayload.items);
      return {
        descriptor: {
          endpoint: 'flame-chick-order-api',
          method: 'POST',
          query: null,
          body: payload
        },
        fullOrderPayload
      };
    }

    async function dispatch(localOrderId, onAttemptCounted) {
      const id = String(localOrderId || '').trim();
      if (!id) throw fail('A local POS order ID is required.', 'POS_OUTBOX_STORE_ORDER_ID_REQUIRED', 400);
      let state = await store.read(id);
      if (!isRecord(state?.order) ||
          String(state.order.orderSource || '').toUpperCase() !== 'POS' ||
          String(state.order.fulfillmentType || '').trim().toLowerCase() !== 'dine-in' ||
          !state.order.serverOrderId) {
        return { handled: false, notEligible: true, sent: 0 };
      }
      if (!normalizeAppendQueue(state.order).length) return { handled: false, notEligible: true, sent: 0 };
      if (String(state.order.syncStatus || '').toLowerCase() === 'needs_review') {
        return { handled: false, needsReview: true, sent: 0 };
      }

      await store.ensureEnvelope(id);
      let sent = 0;
      let lastResponse = null;
      while (true) {
        state = await store.read(id);
        const order = state?.order;
        if (!isRecord(order) || !state.queue) {
          throw fail('The saved Dine-in order/outbox row disappeared during synchronization.', 'POS_OUTBOX_QUEUE_ROW_MISSING', 409);
        }
        const rows = normalizeAppendQueue(order);
        if (!rows.length) {
          return { handled: sent > 0, sent, order, queue: state.queue, response: lastResponse };
        }
        if (String(order.syncStatus || '').toLowerCase() === 'needs_review') {
          return { handled: sent > 0, needsReview: true, sent, order, queue: state.queue, response: lastResponse };
        }
        const envelope = outbox.normalizeEnvelope(state.queue);
        // The queue head is intentionally unprepared on first encounter.
        // selectNextOperation() only returns a request after attachRequest()
        // has committed the immutable HTTP descriptor.
        const operation = envelope.operations[0] || null;
        if (!operation) {
          throw fail('The first saved Dine-in append has no matching immutable outbox operation.', 'POS_OUTBOX_DINEIN_APPEND_OPERATION_MISSING', 409);
        }
        if (operation.state === 'needs_review') {
          return { handled: sent > 0, needsReview: true, sent, order, queue: state.queue, response: lastResponse };
        }
        const row = rows[0];
        if (!sameDineInCoreSnapshot(order, row.fullOrderSnapshot)) {
          throw fail('A non-additive Dine-in field changed after this append snapshot was saved. No replacement table/order payload was sent; preserve it for Manager review.',
            'POS_OUTBOX_DINEIN_APPEND_CORE_DRIFT', 409);
        }
        if (operation.kind !== 'dinein_append' || !sameAppendRow(operation, row) ||
            String(operation.localOrderId) !== id ||
            String(operation.syncOrderId) !== String(order.syncOrderId || '') ||
            !outbox.UUID_RE.test(String(order.serverOrderId || '')) ||
            String(order.serverLocalOrderId || order.syncOrderId || '') !== String(order.syncOrderId || '') ||
            Number(operation.baseRevision) !== Number(order.serverLocalRevision) ||
            Number(operation.targetRevision) !== Number(operation.baseRevision) + 1) {
          throw fail('The first Dine-in outbox operation no longer matches the exact linked Production check and pending append. Keep it for Manager review.', 'POS_OUTBOX_DINEIN_APPEND_IDENTITY_MISMATCH', 409);
        }
        if (operation.payload.payment &&
            (rows.length !== 1 || order.localDineInClosedPendingSync !== true ||
             !paymentMatches(operation.payload.payment, order.pendingPayment))) {
          throw fail('An attached Dine-in payment must remain on the final append and match the locally saved full-balance payment. No request was sent.', 'POS_OUTBOX_DINEIN_APPEND_PAYMENT_MISMATCH', 409);
        }

        const prepared = buildRequest(operation);
        let request = operation.request;
        if (request) {
          if (!outbox.sameOperationPayload(request, prepared.descriptor)) {
            throw fail('The frozen Dine-in append request differs from its immutable revision snapshot. The original request remains queued for Manager review.', 'POS_OUTBOX_LOCAL_CONTENT_DRIFT', 409);
          }
        } else {
          const attached = await store.attachRequest(id, operation.operationId, prepared.descriptor);
          request = attached.operation?.request;
        }
        if (!isRecord(request) || !request.body ||
            outbox.stableStringify(request) !== outbox.stableStringify(operation.request || request)) {
          throw fail('The exact Dine-in append request was not durably prepared before dispatch.', 'POS_OUTBOX_REQUEST_UNPREPARED', 409);
        }

        state = await store.read(id);
        const current = state?.order;
        const currentEnvelope = outbox.normalizeEnvelope(state?.queue);
        const currentOperation = outbox.selectNextOperation(currentEnvelope);
        const currentRows = isRecord(current) ? normalizeAppendQueue(current) : [];
        if (!isRecord(current) || !currentRows.length ||
            !sameDineInCoreSnapshot(current, currentRows[0]?.fullOrderSnapshot) ||
            !sameAppendRow(currentOperation, currentRows[0]) ||
            currentOperation.operationId !== operation.operationId ||
            !outbox.sameOperationPayload(currentOperation.request, request) ||
            String(current.serverOrderId || '') !== String(order.serverOrderId || '') ||
            String(current.syncOrderId || '') !== String(operation.syncOrderId) ||
            Number(current.serverLocalRevision) !== Number(operation.baseRevision) ||
            (operation.payload.payment && !paymentMatches(operation.payload.payment, current.pendingPayment))) {
          throw fail('The local Dine-in append changed after its exact request was prepared. The original request remains queued for Manager review.', 'POS_OUTBOX_LOCAL_CONTENT_DRIFT', 409);
        }

        const attemptedAt = now();
        const attemptedAtIso = attemptedAt instanceof Date ? attemptedAt.toISOString() : new Date(attemptedAt).toISOString();
        const nextAttempts = (Number(current.syncAttempts) || 0) + 1;
        const updated = await store.updateOperation(id, operation.operationId, {
          state: 'syncing',
          attempts: (Number(operation.attempts) || 0) + 1,
          nextAttemptAt: 0,
          lastAttemptAt: attemptedAtIso,
          lastError: ''
        }, {
          syncStatus: 'syncing',
          syncAttempts: nextAttempts,
          lastSyncAttemptAt: attemptedAtIso,
          lastSyncError: '',
          nextSyncAt: 0
        });
        if (typeof onAttemptCounted === 'function') onAttemptCounted();
        const dispatchable = outbox.selectNextOperation(updated.queue);
        if (!dispatchable?.request ||
            dispatchable.operationId !== operation.operationId) {
          throw fail('The first Dine-in append was not dispatchable after its exact request was persisted.', 'POS_OUTBOX_REQUEST_UNPREPARED', 409);
        }

        const response = await sendRequest(dispatchable.request);
        const body = dispatchable.request.body;
        if (!acknowledgementMatches(body, response) ||
            String(response.fulfillment_type || '').toLowerCase() !== 'dine_in' ||
            String(response.order_id || '') !== String(current.serverOrderId || '') ||
            String(response.amendment_request_id || '') !== operation.operationId) {
          throw fail('Production did not acknowledge this exact Dine-in append ID, linked order and target revision. The same frozen operation remains queued.', 'POS_DINE_IN_APPEND_ACK_MISMATCH', 503);
        }
        if (operation.payload.payment) {
          const expected = operation.payload.payment;
          const exactPayment = response.request_id === expected.request_id &&
            Number(response.amount) === Number(expected.amount) &&
            String(response.payment_method || '').toLowerCase() === String(expected.payment_method || '').toLowerCase() &&
            outbox.UUID_RE.test(String(response.payment_id || '')) &&
            String(response.status || '').toLowerCase() === 'completed' &&
            String(response.payment_status || '').toLowerCase() === 'paid' &&
            Number(response.total) === Number(expected.amount) &&
            Number(response.paid_amount) === Number(expected.amount) &&
            Number(response.balance_due) === 0;
          if (!exactPayment) {
            throw fail('Production did not confirm the exact payment attached to this Dine-in append. Keep the same operation/payment request; do not collect again.', 'POS_DINE_IN_PAYMENT_ACK_MISMATCH', 503);
          }
        }

        const acknowledgement = {
          operationId: operation.operationId,
          sequence: operation.sequence,
          localOrderId: operation.localOrderId,
          syncOrderId: operation.syncOrderId,
          localRevision: operation.targetRevision
        };
        const committed = await store.acknowledgeOperation(id, acknowledgement, (latestOrder, acknowledged) => {
          if (!isRecord(latestOrder) ||
              !sameDineInCoreSnapshot(latestOrder, normalizeAppendQueue(latestOrder)[0]?.fullOrderSnapshot) ||
              !sameAppendRow(acknowledged, normalizeAppendQueue(latestOrder)[0]) ||
              acknowledged.operationId !== operation.operationId ||
              !outbox.sameOperationPayload(acknowledged.request, dispatchable.request) ||
              String(latestOrder.serverOrderId || '') !== String(current.serverOrderId || '') ||
              Number(latestOrder.serverLocalRevision) !== Number(operation.baseRevision)) {
            throw fail('The Dine-in order changed before the exact acknowledgement could be committed. Keep the accepted request for safe idempotent replay and Manager review.', 'POS_OUTBOX_LOCAL_CONTENT_DRIFT', 409);
          }
          let nextOrder = acknowledgeAppend(latestOrder, operation.operationId, response.local_revision);
          nextOrder = applyServerState(nextOrder, response);
          nextOrder.serverSyncContentSignature = syncPayloadContentSignature(prepared.fullOrderPayload);
          nextOrder.lastCommittedDineInAppend = {
            ...clone(nextOrder.lastCommittedDineInAppend),
            outboxRequest: clone(acknowledged.request)
          };
          if (operation.payload.payment) {
            const paid = acknowledgeLocalPayment(nextOrder, {
              ...response,
              payment_method_summary: body.payment?.payment_method || ''
            }, body.payment);
            if (!paid) {
              throw fail('The saved local payment did not match the exact Production payment acknowledgement. Preserve the same request for Manager review.', 'POS_DINE_IN_PAYMENT_ACK_MISMATCH', 503);
            }
            nextOrder = paid;
            nextOrder.serverPaymentStatus = 'paid';
            nextOrder.serverPaidAmount = Number(response.paid_amount);
            nextOrder.serverBalanceDue = 0;
          }
          const remaining = normalizeAppendQueue(nextOrder);
          const paymentOnlyPending = nextOrder.localDineInClosedPendingSync === true && !!nextOrder.pendingPayment;
          nextOrder.syncStatus = remaining.length || paymentOnlyPending ? 'pending' : 'synced';
          nextOrder.syncAttempts = 0;
          nextOrder.lastSyncError = '';
          nextOrder.nextSyncAt = 0;
          nextOrder.lastSyncAttemptAt = attemptedAtIso;
          const completedAt = now();
          nextOrder.syncedAt = completedAt instanceof Date ? completedAt.toISOString() : new Date(completedAt).toISOString();
          return nextOrder;
        });
        sent += 1;
        lastResponse = response;
        if (typeof config.onAcknowledged === 'function') config.onAcknowledged(committed, response);
      }
    }

    return Object.freeze({ dispatch });
  }

  return Object.freeze({ createTakeawayCreateDispatcher, createDineInAppendDispatcher });
});
