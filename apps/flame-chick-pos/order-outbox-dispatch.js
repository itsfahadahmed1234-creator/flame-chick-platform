/* Incremental POS outbox dispatchers for Takeaway creates, linked Dine-in
 * appends and payment-only settlements. Other commands remain separate.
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

  function createOrderSnapshotSignature(order, outbox) {
    if (!isRecord(order)) return '';
    const fields = [
      'orderSource','localOrderId','syncOrderId','localRevision','fulfillmentType',
      'createdAt','customerName','phone','address','area','areaId','deliveryAreaId',
      'deliveryLocality','otherLocality','deliveryInstructions','deliveryFee',
      'deliveryFeeWaived','deliveryFeeBeforeWaiver','proposedPaymentMethod',
      'paymentMethod','notes','items','subtotal','discount','total',
      'catalogPublicationId','catalogVersion','tableId','tableNumber'
    ];
    const snapshot = {};
    for (const field of fields) snapshot[field] = order[field] === undefined ? null : order[field];
    return outbox.stableStringify(snapshot);
  }

  function createPosCreateDispatcher(options) {
    const config = options || {};
    const fulfillmentType = String(config.fulfillmentType || 'takeaway').trim().toLowerCase();
    const apiFulfillmentType = String(config.apiFulfillmentType ||
      (fulfillmentType === 'takeaway' ? 'pickup' : fulfillmentType)).trim().toLowerCase();
    const allowPayment = config.allowPayment !== false;
    if (!['takeaway', 'delivery'].includes(fulfillmentType) ||
        !['pickup', 'delivery'].includes(apiFulfillmentType)) {
      throw fail('A supported POS create fulfillment route is required.', 'POS_OUTBOX_DISPATCH_CONFIG_INVALID');
    }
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
    const resolveSnapshot = config.resolveSnapshot;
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
          String(initialOrder.fulfillmentType || '').trim().toLowerCase() !== fulfillmentType ||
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
      if (!isRecord(source) || String(source.fulfillmentType || '').trim().toLowerCase() !== fulfillmentType) {
        throw fail('The Takeaway queue mirror and immutable create snapshot disagree. Keep the operation for Manager review.', 'POS_OUTBOX_SOURCE_SNAPSHOT_MISMATCH', 409);
      }
      if (Number(source.localRevision) !== Number(first.targetRevision)) {
        throw fail('The saved Takeaway create snapshot has a different local revision from its operation.', 'POS_OUTBOX_LOCAL_REVISION_DRIFT', 409);
      }

      let operation = first;
      if (!allowPayment && operation.payload?.payment) {
        throw fail('This Delivery create contains a payment that belongs to the post-delivery collection workflow. No create request was sent.',
          'POS_OUTBOX_DELIVERY_CREATE_PAYMENT_FORBIDDEN', 409);
      }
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
      if (!allowPayment && current.pendingPayment) {
        throw fail('A Delivery payment must not be collected or attached before Rider Delivered. The saved local intent was preserved.',
          'POS_OUTBOX_DELIVERY_CREATE_PAYMENT_FORBIDDEN', 409);
      }
      if (!paymentMatches(operation.payload.payment, current.pendingPayment)) {
        throw fail('A different Takeaway payment intent is now saved locally than the one in the immutable create operation.', 'POS_OUTBOX_LOCAL_PAYMENT_DRIFT', 409);
      }

      if (createOrderSnapshotSignature(current, outbox) !==
          createOrderSnapshotSignature(source, outbox)) {
        throw fail('The local order content changed after its immutable create snapshot was saved. The original request remains queued for Manager review.', 'POS_OUTBOX_LOCAL_CONTENT_DRIFT', 409);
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
          String(response.fulfillment_type || '').toLowerCase() !== apiFulfillmentType) {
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
      if (createOrderSnapshotSignature(current, outbox) !==
          createOrderSnapshotSignature(source, outbox)) {
        throw fail('The local order content changed while the initial create was being confirmed. The original request remains queued for Manager review.', 'POS_OUTBOX_LOCAL_CONTENT_DRIFT', 409);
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

  function createTakeawayCreateDispatcher(options) {
    return createPosCreateDispatcher({
      ...(options || {}),
      fulfillmentType: 'takeaway',
      apiFulfillmentType: 'pickup',
      allowPayment: true
    });
  }

  function createDeliveryCreateDispatcher(options) {
    return createPosCreateDispatcher({
      ...(options || {}),
      fulfillmentType: 'delivery',
      apiFulfillmentType: 'delivery',
      allowPayment: false
    });
  }

  function createDineInCreateDispatcher(options) {
    const config = options || {};
    const outbox = config.outbox;
    const store = config.store;
    const readOrder = config.readOrder;
    const buildSyncPayload = config.buildSyncPayload;
    const syncPayloadContentSignature = config.syncPayloadContentSignature;
    const sendRequest = config.sendRequest;
    const acknowledgementMatches = config.acknowledgementMatches;
    const paymentIntentAcknowledged = config.paymentIntentAcknowledged;
    const acknowledgeLocalPayment = config.acknowledgeLocalPayment;
    const getInitialDineInCoreChanges = config.getInitialDineInCoreChanges;
    const buildDineInAppendItems = config.buildDineInAppendItems;
    const enqueueAppend = config.enqueueAppend;
    const applyServerState = config.applyServerState;
    const snapshot = config.snapshot;
    const resolveSnapshot = typeof config.resolveSnapshot === 'function' ? config.resolveSnapshot : null;
    const branchId = config.branchId;
    const buildOptions = config.buildOptions;
    const now = typeof config.now === 'function' ? config.now : () => new Date();

    if (!outbox || typeof outbox.normalizeEnvelope !== 'function' ||
        typeof outbox.selectNextOperation !== 'function' ||
        typeof outbox.sameOperationPayload !== 'function' ||
        typeof outbox.stableStringify !== 'function' ||
        !store || typeof store.read !== 'function' ||
        typeof store.ensureEnvelope !== 'function' ||
        typeof store.persistOrderAndQueue !== 'function' ||
        typeof store.attachRequest !== 'function' ||
        typeof store.updateOperation !== 'function' ||
        typeof store.acknowledgeOperation !== 'function' ||
        typeof readOrder !== 'function' ||
        typeof buildSyncPayload !== 'function' ||
        typeof syncPayloadContentSignature !== 'function' ||
        typeof sendRequest !== 'function' ||
        typeof acknowledgementMatches !== 'function' ||
        typeof paymentIntentAcknowledged !== 'function' ||
        typeof acknowledgeLocalPayment !== 'function' ||
        typeof getInitialDineInCoreChanges !== 'function' ||
        typeof buildDineInAppendItems !== 'function' ||
        typeof enqueueAppend !== 'function' ||
        typeof applyServerState !== 'function') {
      throw fail('The initial Dine-in create dispatcher dependencies are incomplete.', 'POS_OUTBOX_DISPATCH_CONFIG_INVALID');
    }

    function baselineFrom(order) {
      const baseline = clone(order);
      [
        'initialDineInSyncSnapshot','pendingDineInAppend','pendingDineInAppends',
        'pendingPayment','lastCommittedDineInAppend','localDineInClosedPendingSync',
        'localDineInPaymentSyncState','localDineInPaidAmount','localDineInPaidAt'
      ].forEach(key => delete baseline[key]);
      baseline.items = clone(order.items || []);
      return baseline;
    }

    function paymentFor(order) {
      const pending = order?.pendingPayment || {};
      return {
        request_id: String(pending.requestId || pending.request_id || ''),
        amount: Number(pending.amount),
        payment_method: paymentMethod(pending)
      };
    }

    async function buildRequest(operation) {
      const source = operation?.payload?.order;
      if (!isRecord(source) || !Array.isArray(source.items) || !source.items.length ||
          String(source.fulfillmentType || '').trim().toLowerCase() !== 'dine-in' ||
          Number(source.localRevision) !== Number(operation.targetRevision)) {
        throw fail('The original Dine-in create snapshot is incomplete or does not match its operation revision.', 'POS_OUTBOX_DINEIN_CREATE_SNAPSHOT_INVALID', 409);
      }
      const immutableOrder = clone(source);
      if (operation.payload.payment) {
        immutableOrder.pendingPayment = {
          requestId: operation.payload.payment.request_id,
          amount: operation.payload.payment.amount,
          method: operation.payload.payment.payment_method
        };
      }
      const requestSnapshot = resolveSnapshot ? await resolveSnapshot(source) : snapshot;
      const isLocalFirstV2 = source.dineInLifecycleVersion === 2;
      if (!isRecord(requestSnapshot) || requestSnapshot.schemaVersion !== 3 ||
          String(requestSnapshot.publicationId || '') !== String(source.catalogPublicationId || '') ||
          (isLocalFirstV2 && Number(requestSnapshot.publicationNumber) !== Number(source.catalogVersion))) {
        throw fail('The exact published V3 catalog snapshot used for this Dine-in order is unavailable. The closed order and payment remain queued without being changed.',
          'POS_OUTBOX_DINEIN_CATALOG_SNAPSHOT_MISSING', 409);
      }
      const body = buildSyncPayload(immutableOrder, requestSnapshot, branchId, buildOptions);
      return {
        endpoint: 'flame-chick-order-api',
        method: 'POST',
        query: null,
        body
      };
    }

    function validateCurrent(order, operation) {
      const source = operation?.payload?.order;
      if (source?.dineInLifecycleVersion === 2 &&
          (String(source.dineInBranchId || '') !== String(branchId || '') ||
           String(order?.dineInBranchId || '') !== String(branchId || ''))) {
        throw fail('This local Dine-in order belongs to a different branch. Switch to its original authorised branch before synchronizing it.',
          'POS_OUTBOX_DINEIN_BRANCH_MISMATCH', 403);
      }
      if (String(order?.status || '').trim().toLowerCase() === 'scheduled' ||
          String(source?.status || '').trim().toLowerCase() === 'scheduled') {
        throw fail('Scheduled Dine-in orders are no longer supported by this POS. The saved local check and its outbox operation are preserved for Manager review.',
          'POS_OUTBOX_DINEIN_SCHEDULED_UNSUPPORTED', 409);
      }
      if (!isRecord(order) || !isRecord(source) ||
          String(order.orderSource || '').toUpperCase() !== 'POS' ||
          String(order.fulfillmentType || '').trim().toLowerCase() !== 'dine-in' ||
          order.serverOrderId ||
          String(order.localOrderId || '') !== String(operation.localOrderId || '') ||
          String(order.syncOrderId || '') !== String(operation.syncOrderId || '') ||
          Number(order.localRevision) < Number(operation.targetRevision) ||
          getInitialDineInCoreChanges(order, source).length) {
        throw fail('The local Dine-in check changed its original table/customer/catalog snapshot or identity before the initial create was acknowledged. Preserve it for Manager review.', 'POS_OUTBOX_DINEIN_CREATE_CORE_DRIFT', 409);
      }
      if (Array.isArray(order.pendingDineInAppends) && order.pendingDineInAppends.length) {
        throw fail('An unlinked Dine-in create cannot contain server append revisions. Preserve the saved additions for Manager review.', 'POS_OUTBOX_DINEIN_CREATE_APPEND_CONFLICT', 409);
      }
      if (order.pendingDineInAppend) {
        throw fail('An unlinked Dine-in create contains an unsupported legacy append command. Preserve it for Manager review.', 'POS_OUTBOX_DINEIN_CREATE_APPEND_CONFLICT', 409);
      }
      let additions;
      try {
        additions = buildDineInAppendItems(source.items || [], order.items || []);
      } catch (error) {
        throw fail('The local Dine-in items are not a strictly additive extension of the original create snapshot. Preserve them for Manager review.',
          'POS_OUTBOX_DINEIN_CREATE_ITEM_DRIFT', 409);
      }
      const baselineRevision = Number(operation.targetRevision);
      const currentRevision = Number(order.localRevision);
      if ((additions.length && currentRevision <= baselineRevision) ||
          (!additions.length && currentRevision !== baselineRevision)) {
        throw fail('The local Dine-in revision does not match its original snapshot and additive item changes. Preserve it for Manager review.',
          'POS_OUTBOX_DINEIN_CREATE_REVISION_DRIFT', 409);
      }
      if (operation.payload.payment) {
        const expected = operation.payload.payment;
        if (!order.localDineInClosedPendingSync ||
            !paymentMatches(expected, order.pendingPayment) ||
            additions.length) {
          throw fail('A payment frozen into the initial Dine-in create must match the same locally closed table with no later item additions.',
            'POS_OUTBOX_DINEIN_CREATE_PAYMENT_DRIFT', 409);
        }
      } else if (order.pendingPayment && order.localDineInClosedPendingSync !== true) {
        throw fail('A saved Dine-in payment is not attached to a locally closed table. Preserve it for Manager review.',
          'POS_OUTBOX_DINEIN_CREATE_PAYMENT_DRIFT', 409);
      }
      return additions;
    }

    async function prepare(localOrderId) {
      const id = String(localOrderId || '').trim();
      if (!id) throw fail('A local POS order ID is required.', 'POS_OUTBOX_STORE_ORDER_ID_REQUIRED', 400);
      let state = await store.read(id);
      let order = state?.order;
      if (!isRecord(order) ||
          order.dineInLifecycleVersion !== 2 ||
          String(order.fulfillmentType || '').trim().toLowerCase() !== 'dine-in' ||
          order.serverOrderId ||
          order.localDineInClosedPendingSync !== true ||
          !order.pendingPayment) {
        return { prepared: false, notEligible: true, sent: 0 };
      }
      if (String(order.syncStatus || '').toLowerCase() === 'needs_review') {
        return { prepared: false, needsReview: true, sent: 0 };
      }
      if (!state?.queue) {
        throw fail('The closed Dine-in order has no durable outbox row.', 'POS_OUTBOX_QUEUE_ROW_MISSING', 409);
      }
      await store.ensureEnvelope(id);
      state = await store.read(id);
      order = state?.order;
      const envelope = outbox.normalizeEnvelope(state?.queue);
      const operation = envelope.operations[0] || null;
      if (!operation ||
          operation.kind !== 'create_order' ||
          String(operation.localOrderId) !== id ||
          String(operation.syncOrderId) !== String(order?.syncOrderId || '') ||
          Number(operation.targetRevision) !== Number(order?.localRevision) ||
          operation.baseRevision !== null ||
          !paymentMatches(operation.payload?.payment, order?.pendingPayment)) {
        throw fail('The closed Dine-in order does not have one exact final create-and-payment operation.', 
          'POS_OUTBOX_DINEIN_FINAL_CREATE_INVALID', 409);
      }
      validateCurrent(order, operation);
      if (!operation.request) {
        const request = await buildRequest(operation);
        await store.attachRequest(id, operation.operationId, request);
      }
      const reloaded = await store.read(id);
      const frozenEnvelope = outbox.normalizeEnvelope(reloaded?.queue);
      const frozen = outbox.selectNextOperation(frozenEnvelope);
      if (!frozen?.request ||
          frozen.operationId !== operation.operationId ||
          frozen.requestFingerprint !== outbox.stableStringify(frozen.request)) {
        throw fail('The final Dine-in request was not durably frozen. The local payment remains committed and must not be collected again.',
          'POS_OUTBOX_DINEIN_REQUEST_NOT_FROZEN', 409);
      }
      return { prepared: true, sent: 0, operation: frozen, request: frozen.request };
    }

    async function dispatch(localOrderId, onAttemptCounted) {
      const id = String(localOrderId || '').trim();
      if (!id) throw fail('A local POS order ID is required.', 'POS_OUTBOX_STORE_ORDER_ID_REQUIRED', 400);
      let state = await store.read(id);
      let initial = state?.order;
      const queueRow = state?.queue;
      if (!isRecord(initial) ||
          String(initial.orderSource || '').toUpperCase() !== 'POS' ||
          String(initial.fulfillmentType || '').trim().toLowerCase() !== 'dine-in' ||
          initial.serverOrderId) {
        return { handled: false, notEligible: true, sent: 0 };
      }
      if (String(initial.syncStatus || '').toLowerCase() === 'needs_review') {
        return { handled: false, needsReview: true, sent: 0 };
      }
      if (!queueRow) throw fail('The initial Dine-in order has no durable queue row.', 'POS_OUTBOX_QUEUE_ROW_MISSING', 409);

      if (Number(queueRow.outboxSchemaVersion || 0) !== Number(outbox.VERSION) &&
          !isRecord(initial.initialDineInSyncSnapshot)) {
        const baseline = baselineFrom(initial);
        initial.initialDineInSyncSnapshot = baseline;
        await store.persistOrderAndQueue(initial, true, { preserveLegacy: true });
      }
      await store.ensureEnvelope(id);
      state = await store.read(id);
      initial = state?.order;
      const envelope = outbox.normalizeEnvelope(state?.queue);
      const operation = envelope.operations[0] || null;
      if (!operation) {
        throw fail('The unlinked Dine-in order has no immutable initial-create operation.', 'POS_OUTBOX_DINEIN_CREATE_OPERATION_MISSING', 409);
      }
      if (operation.state === 'needs_review' || String(initial.syncStatus || '').toLowerCase() === 'needs_review') {
        return { handled: false, needsReview: true, sent: 0 };
      }
      if (operation.kind !== 'create_order' ||
          String(operation.localOrderId) !== id ||
          String(operation.syncOrderId) !== String(initial.syncOrderId || '') ||
          !outbox.UUID_RE.test(String(operation.syncOrderId || '')) ||
          operation.targetRevision === null ||
          operation.baseRevision !== null) {
        throw fail('The first Dine-in outbox operation is not the exact initial create for this local check.', 'POS_OUTBOX_DINEIN_CREATE_SEQUENCE_CONFLICT', 409);
      }
      const source = operation.payload?.order;
      if (!isRecord(source) ||
          String(source.orderSource || '').toUpperCase() !== 'POS' ||
          String(source.fulfillmentType || '').trim().toLowerCase() !== 'dine-in' ||
          String(source.syncOrderId || '') !== operation.syncOrderId) {
        throw fail('The initial Dine-in operation does not contain its original immutable order snapshot.', 'POS_OUTBOX_DINEIN_CREATE_SNAPSHOT_INVALID', 409);
      }

      let current = await readOrder(id);
      if (!isRecord(current)) throw fail('The initial Dine-in order disappeared before dispatch.', 'POS_OUTBOX_ORDER_NOT_FOUND', 409);
      let additions = validateCurrent(current, operation);
      let request = operation.request;
      let requestFingerprint = operation.requestFingerprint;
      if (!request) {
        const prepared = await buildRequest(operation);
        const attached = await store.attachRequest(id, operation.operationId, prepared);
        request = attached.operation?.request;
        requestFingerprint = attached.operation?.requestFingerprint;
      }
      if (!isRecord(request) || !isRecord(request.body) ||
          request.endpoint !== 'flame-chick-order-api' ||
          String(request.method || '').toUpperCase() !== 'POST' ||
          request.query !== null ||
          request.body.action !== 'sync_pos_order' ||
          String(request.body.local_order_id || '') !== String(operation.syncOrderId) ||
          Number(request.body.local_revision) !== Number(operation.targetRevision) ||
          String(request.body.fulfillment_type || '').toLowerCase() !== 'dine_in' ||
          !requestFingerprint ||
          requestFingerprint !== outbox.stableStringify(request)) {
        throw fail('The exact initial Dine-in create request is missing or does not match its immutable operation identity.', 'POS_OUTBOX_REQUEST_UNPREPARED', 409);
      }

      current = await readOrder(id);
      const recheckedEnvelope = outbox.normalizeEnvelope((await store.read(id))?.queue);
      const dispatchable = outbox.selectNextOperation(recheckedEnvelope);
      if (!isRecord(current) || !dispatchable ||
          dispatchable.operationId !== operation.operationId ||
          !outbox.sameOperationPayload(dispatchable.request, request)) {
        throw fail('The initial Dine-in operation changed after its exact request was prepared.', 'POS_OUTBOX_LOCAL_CONTENT_DRIFT', 409);
      }
      additions = validateCurrent(current, dispatchable);
      const body = dispatchable.request.body;
      const currentPayment = current.pendingPayment;
      if (dispatchable.payload.payment && !paymentMatches(dispatchable.payload.payment, currentPayment)) {
        throw fail('The payment attached to the frozen Dine-in create no longer matches the saved local payment.', 'POS_OUTBOX_DINEIN_CREATE_PAYMENT_DRIFT', 409);
      }

      const attemptedAt = now();
      const attemptedAtIso = attemptedAt instanceof Date ? attemptedAt.toISOString() : new Date(attemptedAt).toISOString();
      const updated = await store.updateOperation(id, dispatchable.operationId, {
        state: 'syncing',
        attempts: (Number(dispatchable.attempts) || 0) + 1,
        nextAttemptAt: 0,
        lastAttemptAt: attemptedAtIso,
        lastError: ''
      }, {
        syncStatus: 'syncing',
        syncAttempts: (Number(current.syncAttempts) || 0) + 1,
        lastSyncAttemptAt: attemptedAtIso,
        lastSyncError: '',
        nextSyncAt: 0
      });
      if (typeof onAttemptCounted === 'function') onAttemptCounted();
      const ready = outbox.selectNextOperation(updated.queue);
      if (!ready?.request || ready.operationId !== dispatchable.operationId) {
        throw fail('The first Dine-in create was not dispatchable after its exact request was persisted.', 'POS_OUTBOX_REQUEST_UNPREPARED', 409);
      }

      const response = await sendRequest(ready.request);
      if (!acknowledgementMatches(body, response) ||
          String(response.fulfillment_type || '').toLowerCase() !== 'dine_in' ||
          !outbox.UUID_RE.test(String(response.order_id || ''))) {
        throw fail('Production did not confirm the exact initial Dine-in order identity, fulfillment and original revision. Keep the same frozen create request for retry.',
          'POS_DINEIN_CREATE_ACK_MISMATCH', 503);
      }
      if (dispatchable.payload.payment) {
        const expected = dispatchable.payload.payment;
        const exactPayment = String(response.request_id || '') === expected.request_id &&
          Number(response.amount) === Number(expected.amount) &&
          String(response.payment_method || '').toLowerCase() === expected.payment_method &&
          outbox.UUID_RE.test(String(response.payment_id || ''));
        if (!exactPayment ||
            !paymentIntentAcknowledged(body.payment, current.pendingPayment, response)) {
          throw fail('Production did not confirm the exact payment attached to the initial Dine-in create. Keep the same order/payment request for retry; do not collect again.',
            'POS_DINEIN_CREATE_PAYMENT_ACK_MISMATCH', 503);
        }
      }

      const acknowledgement = {
        operationId: dispatchable.operationId,
        sequence: dispatchable.sequence,
        localOrderId: dispatchable.localOrderId,
        syncOrderId: dispatchable.syncOrderId,
        localRevision: dispatchable.targetRevision
      };
      const committed = await store.acknowledgeOperation(id, acknowledgement, (latestOrder, acknowledged) => {
        if (!isRecord(latestOrder) ||
            acknowledged.kind !== 'create_order' ||
            acknowledged.operationId !== dispatchable.operationId ||
            !outbox.sameOperationPayload(acknowledged.request, ready.request)) {
          throw fail('The initial Dine-in acknowledgement does not match the exact frozen create request.', 'POS_DINEIN_CREATE_ACK_MISMATCH', 503);
        }
        const latestAdditions = validateCurrent(latestOrder, acknowledged);
        if (latestAdditions.length && acknowledged.payload.payment) {
          throw fail('Production accepted a paid initial Dine-in create while newer local items were saved. Preserve both states for Manager review.',
            'POS_OUTBOX_DINEIN_CREATE_PAID_WITH_LOCAL_ADDITIONS', 409);
        }
        const serverStatus = String(response.status || '').toLowerCase();
        const serverPaymentStatus = String(response.payment_status || 'unpaid').toLowerCase();
        if (latestAdditions.length &&
            (!['new','accepted','preparing','ready','served'].includes(serverStatus) ||
             serverPaymentStatus !== 'unpaid' || Number(response.paid_amount || 0) !== 0)) {
          throw fail('Production no longer has an active unpaid Dine-in check for the saved local additions. Preserve them for Manager review.',
            'POS_OUTBOX_DINEIN_CREATE_REMOTE_NOT_APPENDABLE', 409);
        }

        let nextOrder = applyServerState(clone(latestOrder), response);
        nextOrder.serverSyncContentSignature = syncPayloadContentSignature(body);
        if (latestAdditions.length) {
          const revision = Number(response.local_revision);
          nextOrder.localRevision = revision + 1;
          nextOrder = enqueueAppend(nextOrder, {
            baseServerRevision: revision,
            localRevision: revision + 1,
            requestId: String(config.createAppendRequestId ? config.createAppendRequestId() : ''),
            items: clone(latestAdditions),
            fullItems: clone(nextOrder.items || []),
            createdAt: attemptedAtIso
          });
          nextOrder.syncStatus = 'pending';
          nextOrder.checkoutPending = false;
        } else if (acknowledged.payload.payment) {
          const paid = acknowledgeLocalPayment(nextOrder, {
            ...response,
            payment_method_summary: response.payment_method_summary || response.payment_method
          }, body.payment);
          if (!paid) {
            throw fail('The local Dine-in payment could not be matched to the exact initial-create financial acknowledgement.',
              'POS_DINEIN_CREATE_PAYMENT_ACK_MISMATCH', 503);
          }
          nextOrder = paid;
          nextOrder.serverPaymentStatus = 'paid';
          nextOrder.serverPaidAmount = Number(response.paid_amount);
          nextOrder.serverBalanceDue = 0;
          nextOrder.syncStatus = 'synced';
        } else if (nextOrder.pendingPayment && nextOrder.localDineInClosedPendingSync === true) {
          // A cashier may have closed the table after the create request was
          // frozen. The adapter will add a payment-only settlement operation
          // after this create watermark is committed.
          nextOrder.syncStatus = 'pending';
        } else {
          if (nextOrder.pendingPayment) {
            throw fail('An initial Dine-in create has an unclosed payment intent. Preserve it for Manager review.',
              'POS_OUTBOX_DINEIN_CREATE_PAYMENT_DRIFT', 409);
          }
          nextOrder.syncStatus = 'synced';
        }
        nextOrder.syncAttempts = 0;
        nextOrder.lastSyncError = '';
        nextOrder.nextSyncAt = 0;
        nextOrder.lastSyncAttemptAt = attemptedAtIso;
        const completedAt = now();
        nextOrder.syncedAt = completedAt instanceof Date ? completedAt.toISOString() : new Date(completedAt).toISOString();
        return nextOrder;
      });
      return {
        handled: true,
        sent: 1,
        response,
        order: committed.order,
        queue: committed.queue,
        acknowledgedOperation: committed.acknowledgedOperation
      };
    }

    return Object.freeze({ prepare, dispatch });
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
    const resolveSnapshot = typeof config.resolveSnapshot === 'function' ? config.resolveSnapshot : null;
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

    async function buildRequest(operation) {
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
      const pinnedSnapshot = typeof resolveSnapshot === 'function'
        ? await resolveSnapshot(fullSnapshot)
        : snapshot;
      if (!pinnedSnapshot) {
        throw fail('The original V3 catalog snapshot for this Dine-in append is unavailable. Keep the immutable append queued for Manager review.',
          'POS_OUTBOX_DINEIN_CATALOG_SNAPSHOT_MISSING', 409);
      }
      const payload = buildSyncPayload(appendOrder, pinnedSnapshot, branchId, buildOptions);
      const fullOrderPayload = buildSyncPayload(fullSnapshot, pinnedSnapshot, branchId, buildOptions);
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

        let request = operation.request;
        let fullOrderPayload;
        if (request) {
          if (!isRecord(request.body) || !Array.isArray(request.body.full_order_items) ||
              request.body.amendment_request_id !== operation.operationId ||
              Number(request.body.base_server_revision) !== Number(operation.baseRevision)) {
            throw fail('The frozen Dine-in append request does not match its immutable append operation.', 'POS_OUTBOX_REQUEST_UNPREPARED', 409);
          }
          fullOrderPayload = clone(request.body);
          fullOrderPayload.items = clone(request.body.full_order_items);
          delete fullOrderPayload.full_order_items;
          delete fullOrderPayload.amendment_mode;
          delete fullOrderPayload.base_server_revision;
          delete fullOrderPayload.amendment_request_id;
        } else {
          const prepared = await buildRequest(operation);
          const attached = await store.attachRequest(id, operation.operationId, prepared.descriptor);
          request = attached.operation?.request;
          fullOrderPayload = prepared.fullOrderPayload;
        }
        if (!isRecord(request) || !request.body ||
            request.endpoint !== 'flame-chick-order-api' ||
            String(request.method || '').toUpperCase() !== 'POST' ||
            request.query !== null ||
            request.body.action !== 'sync_pos_order' ||
            String(request.body.local_order_id || '') !== String(operation.syncOrderId) ||
            Number(request.body.local_revision) !== Number(operation.targetRevision) ||
            String(request.body.fulfillment_type || '').toLowerCase() !== 'dine_in' ||
            !operation.requestFingerprint && operation.request ||
            operation.request && operation.requestFingerprint !== outbox.stableStringify(request)) {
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
          nextOrder.serverSyncContentSignature = syncPayloadContentSignature(fullOrderPayload);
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

  function createDineInSettleDispatcher(options) {
    const config = options || {};
    const outbox = config.outbox;
    const store = config.store;
    const sendRequest = config.sendRequest;
    const acknowledgementMatches = config.acknowledgementMatches;
    const acknowledgeLocalPayment = config.acknowledgeLocalPayment;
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
        typeof sendRequest !== 'function' ||
        typeof acknowledgementMatches !== 'function' ||
        typeof acknowledgeLocalPayment !== 'function') {
      throw fail('The Dine-in settlement outbox dispatcher dependencies are incomplete.', 'POS_OUTBOX_DISPATCH_CONFIG_INVALID');
    }

    function paymentFor(order) {
      const pending = order?.pendingPayment || {};
      return {
        request_id: String(pending.requestId || pending.request_id || ''),
        amount: Number(pending.amount),
        payment_method: String(pending.method || pending.payment_method || '').trim().toLowerCase()
      };
    }

    function validateLocalOrder(order, operation) {
      const payment = paymentFor(order);
      const expected = operation?.payload?.payment;
      const revision = Number(operation?.targetRevision);
      if (!isRecord(order) ||
          String(order.orderSource || '').toUpperCase() !== 'POS' ||
          String(order.fulfillmentType || '').trim().toLowerCase() !== 'dine-in' ||
          !order.serverOrderId || !outbox.UUID_RE.test(String(order.serverOrderId)) ||
          !outbox.UUID_RE.test(String(order.syncOrderId || '')) ||
          String(order.serverLocalOrderId || '') !== String(order.syncOrderId || '') ||
          order.localDineInClosedPendingSync !== true ||
          String(order.localDineInPaymentSyncState || '').toLowerCase() !== 'pending' ||
          Number(order.serverLocalRevision) !== revision ||
          Number(order.localRevision) !== revision ||
          Number(operation.baseRevision) !== revision ||
          String(operation.localOrderId || '') !== String(order.localOrderId || '') ||
          String(operation.syncOrderId || '') !== String(order.syncOrderId || '') ||
          (Array.isArray(order.pendingDineInAppends) && order.pendingDineInAppends.length > 0) ||
          !!order.pendingDineInAppend ||
          !outbox.UUID_RE.test(payment.request_id) ||
          !Number.isFinite(payment.amount) || payment.amount <= 0 ||
          Math.round(payment.amount * 100) !== payment.amount * 100 ||
          payment.amount !== Number(order.total) ||
          payment.amount !== Number(order.localDineInPaidAmount ?? order.paidAmount) ||
          payment.amount !== Number(order.paidAmount) ||
          Number(order.balanceDue) !== 0 ||
          String(order.status || '').trim().toLowerCase() !== 'completed' ||
          String(order.paymentStatus || '').trim().toLowerCase() !== 'paid' ||
          !['cash','card','bank','wallet','other'].includes(payment.payment_method) ||
          !isRecord(expected) ||
          payment.request_id !== String(expected.request_id || '') ||
          payment.amount !== Number(expected.amount) ||
          payment.payment_method !== String(expected.payment_method || '').toLowerCase() ||
          String(operation.payload.orderId || '') !== String(order.serverOrderId || '') ||
          String(operation.payload.localOrderId || '') !== String(order.localOrderId || '') ||
          String(operation.payload.syncOrderId || '') !== String(order.syncOrderId || '') ||
          Number(operation.payload.localRevision) !== revision ||
          operation.kind !== 'dinein_settle' ||
          operation.operationId !== payment.request_id ||
          Number(operation.baseRevision) !== revision) {
        throw fail('The local Dine-in payment no longer matches its exact Production order, unchanged revision or full-balance payment request. Keep the same request for Manager review.', 'POS_OUTBOX_DINEIN_SETTLE_LOCAL_MISMATCH', 409);
      }
      return payment;
    }

    function buildRequest(operation) {
      const source = operation.payload;
      const body = {
        action: 'settle_dinein_payment',
        order_id: String(source.orderId || ''),
        local_order_id: String(operation.syncOrderId || ''),
        local_revision: Number(operation.targetRevision),
        request_id: String(source.payment?.request_id || ''),
        amount: Number(source.payment?.amount),
        payment_method: String(source.payment?.payment_method || '').toLowerCase()
      };
      return {
        endpoint: 'flame-chick-order-api',
        method: 'POST',
        query: null,
        body
      };
    }

    function exactPaymentResponse(request, response) {
      const body = request?.body || {};
      return isRecord(response) &&
        response.ok === true &&
        acknowledgementMatches(body, response) &&
        String(response.order_id || '') === String(body.order_id || '') &&
        String(response.local_order_id || '') === String(body.local_order_id || '') &&
        Number(response.local_revision) === Number(body.local_revision) &&
        String(response.fulfillment_type || '').toLowerCase() === 'dine_in' &&
        String(response.status || '').toLowerCase() === 'completed' &&
        String(response.payment_status || '').toLowerCase() === 'paid' &&
        Number(response.total) === Number(body.amount) &&
        Number(response.paid_amount) === Number(body.amount) &&
        Number(response.balance_due) === 0 &&
        String(response.request_id || '') === String(body.request_id || '') &&
        Number(response.amount) === Number(body.amount) &&
        String(response.payment_method || '').toLowerCase() === String(body.payment_method || '').toLowerCase() &&
        outbox.UUID_RE.test(String(response.payment_id || ''));
    }

    async function dispatch(localOrderId, onAttemptCounted) {
      const id = String(localOrderId || '').trim();
      if (!id) throw fail('A local POS order ID is required.', 'POS_OUTBOX_STORE_ORDER_ID_REQUIRED', 400);
      let state = await store.read(id);
      const initial = state?.order;
      if (!isRecord(initial) ||
          String(initial.orderSource || '').toUpperCase() !== 'POS' ||
          String(initial.fulfillmentType || '').trim().toLowerCase() !== 'dine-in' ||
          !initial.serverOrderId ||
          initial.localDineInClosedPendingSync !== true ||
          !initial.pendingPayment) {
        return { handled: false, notEligible: true, sent: 0 };
      }
      const pendingAppends = Array.isArray(initial.pendingDineInAppends) ? initial.pendingDineInAppends : [];
      if (pendingAppends.length || initial.pendingDineInAppend) {
        return { handled: false, notEligible: true, sent: 0 };
      }
      if (String(initial.syncStatus || '').toLowerCase() === 'needs_review') {
        return { handled: false, needsReview: true, sent: 0 };
      }

      await store.ensureEnvelope(id);
      state = await store.read(id);
      const order = state?.order;
      const envelope = outbox.normalizeEnvelope(state?.queue);
      const operation = envelope.operations[0] || null;
      if (!operation) {
        throw fail('The locally paid Dine-in check has no immutable settlement operation in its outbox.', 'POS_OUTBOX_DINEIN_SETTLE_OPERATION_MISSING', 409);
      }
      if (operation.state === 'needs_review') {
        return { handled: false, needsReview: true, sent: 0 };
      }
      if (operation.kind !== 'dinein_settle') {
        throw fail('A different POS operation is ahead of the Dine-in settlement. It must be acknowledged first.', 'POS_OUTBOX_DINEIN_SETTLE_SEQUENCE_CONFLICT', 409);
      }
      const payment = validateLocalOrder(order, operation);
      const prepared = buildRequest(operation);
      let request = operation.request;
      if (request) {
        if (!outbox.sameOperationPayload(request, prepared)) {
          throw fail('The frozen Dine-in settlement request differs from its original payment/order identity. Keep it for Manager review.', 'POS_OUTBOX_LOCAL_CONTENT_DRIFT', 409);
        }
      } else {
        const attached = await store.attachRequest(id, operation.operationId, prepared);
        request = attached.operation?.request;
      }
      if (!isRecord(request) || !request.body ||
          outbox.stableStringify(request) !== outbox.stableStringify(operation.request || request)) {
        throw fail('The exact Dine-in settlement request was not durably prepared before dispatch.', 'POS_OUTBOX_REQUEST_UNPREPARED', 409);
      }

      state = await store.read(id);
      const currentOrder = state?.order;
      const currentEnvelope = outbox.normalizeEnvelope(state?.queue);
      const currentOperation = outbox.selectNextOperation(currentEnvelope);
      if (!isRecord(currentOrder) || !currentOperation ||
          currentOperation.operationId !== operation.operationId ||
          !outbox.sameOperationPayload(currentOperation.request, request)) {
        throw fail('The first Dine-in settlement changed after its exact request was prepared.', 'POS_OUTBOX_LOCAL_CONTENT_DRIFT', 409);
      }
      validateLocalOrder(currentOrder, currentOperation);

      const attemptedAt = now();
      const attemptedAtIso = attemptedAt instanceof Date ? attemptedAt.toISOString() : new Date(attemptedAt).toISOString();
      const updated = await store.updateOperation(id, operation.operationId, {
        state: 'syncing',
        attempts: (Number(operation.attempts) || 0) + 1,
        nextAttemptAt: 0,
        lastAttemptAt: attemptedAtIso,
        lastError: ''
      }, {
        syncStatus: 'syncing',
        syncAttempts: (Number(currentOrder.syncAttempts) || 0) + 1,
        lastSyncAttemptAt: attemptedAtIso,
        lastSyncError: '',
        nextSyncAt: 0
      });
      if (typeof onAttemptCounted === 'function') onAttemptCounted();
      const dispatchable = outbox.selectNextOperation(updated.queue);
      if (!dispatchable?.request || dispatchable.operationId !== operation.operationId) {
        throw fail('The first Dine-in settlement was not dispatchable after request preparation.', 'POS_OUTBOX_REQUEST_UNPREPARED', 409);
      }

      const response = await sendRequest(dispatchable.request);
      if (!exactPaymentResponse(dispatchable.request, response)) {
        throw fail('Production did not confirm this exact Dine-in order, unchanged revision and payment ledger entry. The same payment request remains queued; do not collect again.', 'POS_DINE_IN_PAYMENT_ACK_MISMATCH', 503);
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
            acknowledged.kind !== 'dinein_settle' ||
            acknowledged.operationId !== operation.operationId ||
            !outbox.sameOperationPayload(acknowledged.request, dispatchable.request)) {
          throw fail('The Dine-in settlement acknowledgement does not match the same frozen request.', 'POS_DINE_IN_PAYMENT_ACK_MISMATCH', 503);
        }
        validateLocalOrder(latestOrder, acknowledged);
        const paid = acknowledgeLocalPayment(latestOrder, {
          ...response,
          payment_method_summary: response.payment_method_summary || response.payment_method
        }, dispatchable.request.body);
        if (!paid) {
          throw fail('Production confirmed the payment but the saved local payment could not be matched. Preserve the same request for Manager review.', 'POS_DINE_IN_PAYMENT_ACK_MISMATCH', 503);
        }
        paid.serverOrderId = response.order_id;
        paid.serverLocalOrderId = response.local_order_id;
        paid.serverLocalRevision = Number(response.local_revision);
        paid.serverStatus = 'completed';
        paid.serverPaymentStatus = 'paid';
        paid.serverPaidAmount = Number(response.paid_amount);
        paid.serverBalanceDue = 0;
        paid.syncStatus = 'synced';
        paid.syncAttempts = 0;
        paid.lastSyncError = '';
        paid.nextSyncAt = 0;
        paid.lastSyncAttemptAt = attemptedAtIso;
        const completedAt = now();
        paid.syncedAt = completedAt instanceof Date ? completedAt.toISOString() : new Date(completedAt).toISOString();
        return paid;
      });
      return {
        handled: true,
        sent: 1,
        response,
        order: committed.order,
        queue: committed.queue,
        acknowledgedOperation: committed.acknowledgedOperation
      };
    }

    return Object.freeze({ dispatch });
  }

  function createDeliveryCollectDispatcher(options) {
    const config = options || {};
    const outbox = config.outbox;
    const store = config.store;
    const sendRequest = config.sendRequest;
    const now = typeof config.now === 'function' ? config.now : () => new Date();

    if (!outbox || typeof outbox.normalizeEnvelope !== 'function' ||
        typeof outbox.selectNextOperation !== 'function' ||
        typeof outbox.stableStringify !== 'function' ||
        !store || typeof store.read !== 'function' ||
        typeof store.ensureEnvelope !== 'function' ||
        typeof store.attachRequest !== 'function' ||
        typeof store.updateOperation !== 'function' ||
        typeof store.acknowledgeOperation !== 'function' ||
        typeof sendRequest !== 'function') {
      throw fail('The Delivery collection outbox dispatcher dependencies are incomplete.', 'POS_OUTBOX_DISPATCH_CONFIG_INVALID');
    }

    function paymentFor(order) {
      const payment = order?.pendingPayment || {};
      return {
        request_id: String(payment.requestId || payment.request_id || '').trim(),
        amount: Number(payment.amount),
        payment_method: paymentMethod(payment)
      };
    }

    function validateLocalOrder(order, operation) {
      const payment = paymentFor(order);
      const expected = operation?.payload?.payment;
      const balance = Number(order?.serverBalanceDue);
      const serverPaymentStatus = String(order?.serverPaymentStatus || 'unpaid').trim().toLowerCase();
      if (!isRecord(order) ||
          String(order.orderSource || '').toUpperCase() !== 'POS' ||
          String(order.fulfillmentType || '').trim().toLowerCase() !== 'delivery' ||
          !outbox.UUID_RE.test(String(order.serverOrderId || '')) ||
          !outbox.UUID_RE.test(String(order.syncOrderId || '')) ||
          String(order.serverStatus || '').trim().toLowerCase() !== 'delivered' ||
          String(order.status || '').trim().toLowerCase() !== 'delivered' ||
          !['unpaid','partially_paid'].includes(serverPaymentStatus) ||
          !Number.isFinite(balance) || balance <= 0 ||
          !outbox.UUID_RE.test(payment.request_id) ||
          !Number.isFinite(payment.amount) || payment.amount <= 0 ||
          Math.round(payment.amount * 100) !== payment.amount * 100 ||
          payment.amount !== balance ||
          !['cash','card','bank','wallet','other'].includes(payment.payment_method) ||
          !isRecord(expected) ||
          payment.request_id !== String(expected.request_id || '') ||
          payment.amount !== Number(expected.amount) ||
          payment.payment_method !== String(expected.payment_method || '').toLowerCase() ||
          operation.kind !== 'delivery_collect' ||
          operation.operationId !== payment.request_id ||
          String(operation.localOrderId || '') !== String(order.localOrderId || '') ||
          String(operation.syncOrderId || '') !== String(order.syncOrderId || '') ||
          String(operation.payload.orderId || '') !== String(order.serverOrderId || '') ||
          String(operation.payload.localOrderId || '') !== String(order.localOrderId || '') ||
          String(operation.payload.syncOrderId || '') !== String(order.syncOrderId || '') ||
          operation.baseRevision !== null || operation.targetRevision !== null) {
        throw fail('The saved Delivery payment no longer matches its exact Delivered Production order and outstanding balance. Keep the same payment request for Manager review.', 'POS_OUTBOX_DELIVERY_COLLECT_LOCAL_MISMATCH', 409);
      }
      return payment;
    }

    function buildRequest(operation) {
      const payment = operation?.payload?.payment || {};
      return {
        endpoint: 'flame-chick-order-api',
        method: 'POST',
        query: null,
        body: {
          action: 'collect_payment',
          order_id: String(operation.payload.orderId || ''),
          amount: Number(payment.amount),
          payment_method: String(payment.payment_method || '').toLowerCase(),
          request_id: String(payment.request_id || '')
        }
      };
    }

    function exactPaymentResponse(request, response) {
      const body = request?.body || {};
      return isRecord(response) &&
        response.ok === true &&
        String(response.order_id || '') === String(body.order_id || '') &&
        String(response.request_id || '') === String(body.request_id || '') &&
        Number(response.amount) === Number(body.amount) &&
        String(response.payment_method || '').toLowerCase() === String(body.payment_method || '').toLowerCase() &&
        outbox.UUID_RE.test(String(response.payment_id || '')) &&
        response.completed === true &&
        String(response.order_status || '').toLowerCase() === 'completed' &&
        String(response.payment_status || '').toLowerCase() === 'paid' &&
        Number(response.balance_due) === 0 &&
        Number.isFinite(Number(response.paid_amount)) &&
        Number(response.paid_amount) >= Number(body.amount);
    }

    async function dispatch(localOrderId, onAttemptCounted) {
      const id = String(localOrderId || '').trim();
      if (!id) throw fail('A local POS order ID is required.', 'POS_OUTBOX_STORE_ORDER_ID_REQUIRED', 400);
      let state = await store.read(id);
      let order = state?.order;
      if (!isRecord(order) ||
          String(order.orderSource || '').toUpperCase() !== 'POS' ||
          String(order.fulfillmentType || '').trim().toLowerCase() !== 'delivery' ||
          !order.serverOrderId || !order.pendingPayment) {
        return { handled: false, notEligible: true, sent: 0 };
      }
      if (String(order.syncStatus || '').toLowerCase() === 'needs_review') {
        return { handled: false, needsReview: true, sent: 0 };
      }

      await store.ensureEnvelope(id);
      state = await store.read(id);
      order = state?.order;
      const envelope = outbox.normalizeEnvelope(state?.queue);
      const operation = envelope.operations[0] || null;
      if (!operation) {
        throw fail('The locally queued Delivery payment has no immutable collection operation.', 'POS_OUTBOX_DELIVERY_COLLECT_OPERATION_MISSING', 409);
      }
      if (operation.state === 'needs_review') return { handled: false, needsReview: true, sent: 0 };
      if (operation.kind !== 'delivery_collect') {
        return { handled: false, blocked: true, sent: 0 };
      }

      validateLocalOrder(order, operation);
      let request = operation.request;
      let requestFingerprint = operation.requestFingerprint;
      if (!request) {
        const prepared = buildRequest(operation);
        const attached = await store.attachRequest(id, operation.operationId, prepared);
        request = attached.operation?.request;
        requestFingerprint = attached.operation?.requestFingerprint;
      }
      if (!isRecord(request) || !isRecord(request.body) ||
          request.endpoint !== 'flame-chick-order-api' ||
          String(request.method || '').toUpperCase() !== 'POST' ||
          request.query !== null ||
          request.body.action !== 'collect_payment' ||
          String(request.body.order_id || '') !== String(operation.payload.orderId || '') ||
          String(request.body.request_id || '') !== operation.operationId ||
          !requestFingerprint ||
          requestFingerprint !== outbox.stableStringify(request)) {
        throw fail('The exact Delivery collection request was not durably prepared for retry.', 'POS_OUTBOX_REQUEST_UNPREPARED', 409);
      }

      state = await store.read(id);
      const latest = state?.order;
      const latestEnvelope = outbox.normalizeEnvelope(state?.queue);
      const latestOperation = outbox.selectNextOperation(latestEnvelope);
      if (!isRecord(latest) || !latestOperation ||
          latestOperation.operationId !== operation.operationId ||
          !outbox.sameOperationPayload(latestOperation.request, request)) {
        throw fail('The first Delivery collection operation changed after its request was prepared.', 'POS_OUTBOX_LOCAL_CONTENT_DRIFT', 409);
      }
      validateLocalOrder(latest, latestOperation);

      const attemptedAt = now();
      const attemptedAtIso = attemptedAt instanceof Date ? attemptedAt.toISOString() : new Date(attemptedAt).toISOString();
      const updated = await store.updateOperation(id, operation.operationId, {
        state: 'syncing',
        attempts: (Number(operation.attempts) || 0) + 1,
        nextAttemptAt: 0,
        lastAttemptAt: attemptedAtIso,
        lastError: ''
      }, {
        syncStatus: 'syncing',
        syncAttempts: (Number(latest.syncAttempts) || 0) + 1,
        lastSyncAttemptAt: attemptedAtIso,
        lastSyncError: '',
        nextSyncAt: 0
      });
      if (typeof onAttemptCounted === 'function') onAttemptCounted();
      const dispatchable = outbox.selectNextOperation(updated.queue);
      if (!dispatchable?.request || dispatchable.operationId !== operation.operationId) {
        throw fail('The first Delivery collection operation was not dispatchable after request preparation.', 'POS_OUTBOX_REQUEST_UNPREPARED', 409);
      }

      const response = await sendRequest(dispatchable.request);
      if (!exactPaymentResponse(dispatchable.request, response)) {
        throw fail('Production did not confirm this exact Delivered order and payment ledger entry. The same request remains queued; do not collect again.', 'POS_DELIVERY_PAYMENT_ACK_MISMATCH', 503);
      }

      const acknowledgement = {
        operationId: operation.operationId,
        sequence: operation.sequence,
        localOrderId: operation.localOrderId,
        syncOrderId: operation.syncOrderId
      };
      const committed = await store.acknowledgeOperation(id, acknowledgement, (latestOrder, acknowledged) => {
        if (!isRecord(latestOrder) ||
            acknowledged.kind !== 'delivery_collect' ||
            acknowledged.operationId !== operation.operationId ||
            !outbox.sameOperationPayload(acknowledged.request, dispatchable.request)) {
          throw fail('The Delivery collection acknowledgement does not match the same frozen payment request.', 'POS_DELIVERY_PAYMENT_ACK_MISMATCH', 503);
        }
        validateLocalOrder(latestOrder, acknowledged);
        const completedAt = now();
        const completedIso = completedAt instanceof Date ? completedAt.toISOString() : new Date(completedAt).toISOString();
        return {
          ...latestOrder,
          pendingPayment: null,
          status: 'Completed',
          paymentStatus: 'Paid',
          paidAmount: Number(response.paid_amount) || 0,
          balanceDue: 0,
          serverStatus: 'completed',
          serverPaymentStatus: 'paid',
          serverPaidAmount: Number(response.paid_amount) || 0,
          serverBalanceDue: 0,
          paymentMethodSummary: response.payment_method_summary || response.payment_method,
          syncStatus: 'synced',
          syncAttempts: 0,
          lastSyncError: '',
          nextSyncAt: 0,
          lastSyncAttemptAt: attemptedAtIso,
          syncedAt: completedIso
        };
      });
      return {
        handled: true,
        sent: 1,
        response,
        order: committed.order,
        queue: committed.queue,
        acknowledgedOperation: committed.acknowledgedOperation
      };
    }

    return Object.freeze({ dispatch });
  }

  return Object.freeze({ createTakeawayCreateDispatcher, createDeliveryCreateDispatcher, createDeliveryCollectDispatcher, createDineInCreateDispatcher, createDineInAppendDispatcher, createDineInSettleDispatcher });
});
