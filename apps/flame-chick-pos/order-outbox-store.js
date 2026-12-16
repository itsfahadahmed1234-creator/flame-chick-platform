/* Flame Chick POS transactional IndexedDB adapter for per-order outboxes.
 * It owns atomic local order/queue transactions; operation dispatch is scoped
 * by separate, operation-specific dispatchers.
 */
(function(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.FlameChickPosOrderOutboxStore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';

  function fail(message, code) {
    const error = new Error(message);
    error.code = code || 'POS_OUTBOX_STORE_ERROR';
    error.status = 409;
    return error;
  }
  function isRecord(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }
  function clone(value) {
    if (value === undefined) return undefined;
    try { return JSON.parse(JSON.stringify(value)); }
    catch (_) { throw fail('The local POS order/outbox record is not safely serializable.', 'POS_OUTBOX_STORE_SERIALIZATION_FAILED'); }
  }
  function isVersioned(row, outbox) {
    return isRecord(row) && Number(row.outboxSchemaVersion || 0) === Number(outbox.VERSION);
  }
  function isNeedsReview(...records) {
    return records.some(record => String(record?.syncStatus || '').toLowerCase() === 'needs_review');
  }
  function stripEnvelopeFields(value) {
    const result = clone(value);
    ['outboxSchemaVersion','operations','lastAcknowledgedSequence','lastAcknowledgedOperationId']
      .forEach(key => delete result[key]);
    return result;
  }
  function assertOrderIdentity(order, localOrderId, outbox) {
    if (!isRecord(order) || String(order.localOrderId || '') !== localOrderId) {
      throw fail('The local POS order identity does not match the requested outbox transaction.', 'POS_OUTBOX_ORDER_IDENTITY_MISMATCH');
    }
    if (String(order.orderSource || '').trim().toUpperCase() !== 'POS' ||
        !outbox.UUID_RE.test(String(order.syncOrderId || ''))) {
      throw fail('The local POS order is missing its stable synchronization identity.', 'POS_OUTBOX_ORDER_IDENTITY_INVALID');
    }
  }
  function assertLegacyOrderIdentity(order, localOrderId) {
    if (!isRecord(order) || String(order.localOrderId || '') !== localOrderId ||
        String(order.orderSource || '').trim().toUpperCase() !== 'POS') {
      throw fail('The legacy local POS order identity is invalid.', 'POS_OUTBOX_ORDER_IDENTITY_MISMATCH');
    }
  }
  function assertLegacyQueueMatchesOrder(queueRow, order, localOrderId) {
    if (!isRecord(queueRow) || String(queueRow.localOrderId || '') !== localOrderId ||
        String(queueRow.orderSource || '').trim().toUpperCase() !== 'POS') {
      throw fail('The legacy POS order and queue row have different local identities.', 'POS_OUTBOX_ORDER_IDENTITY_MISMATCH');
    }
    const queueSyncId = String(queueRow.syncOrderId || '').trim();
    const orderSyncId = String(order.syncOrderId || '').trim();
    if (queueSyncId && orderSyncId && queueSyncId !== orderSyncId) {
      throw fail('The legacy POS order and queue row have different synchronization identities.', 'POS_OUTBOX_ORDER_IDENTITY_MISMATCH');
    }
  }
  function assertQueueMatchesOrder(queueRow, order, localOrderId, outbox) {
    if (!isRecord(queueRow) || String(queueRow.localOrderId || '') !== localOrderId ||
        String(queueRow.syncOrderId || '') !== String(order.syncOrderId || '')) {
      throw fail('The local POS order and queue row have different immutable identities.', 'POS_OUTBOX_ORDER_IDENTITY_MISMATCH');
    }
    if (String(queueRow.orderSource || '').trim().toUpperCase() !== 'POS' ||
        !outbox.UUID_RE.test(String(queueRow.syncOrderId || ''))) {
      throw fail('The existing POS queue row has no safe stable identity.', 'POS_OUTBOX_ORDER_IDENTITY_INVALID');
    }
  }
  function mergeOrderMirror(envelope, order, localOrderId, outbox) {
    assertOrderIdentity(order, localOrderId, outbox);
    if (String(envelope.localOrderId || '') !== localOrderId ||
        String(envelope.syncOrderId || '') !== String(order.syncOrderId || '')) {
      throw fail('The POS order update cannot change the outbox order identity.', 'POS_OUTBOX_ORDER_IDENTITY_MISMATCH');
    }
    const mirror = stripEnvelopeFields(order);
    const merged = {
      ...clone(envelope),
      ...mirror,
      outboxSchemaVersion: envelope.outboxSchemaVersion,
      operations: clone(envelope.operations),
      lastAcknowledgedSequence: envelope.lastAcknowledgedSequence,
      lastAcknowledgedOperationId: envelope.lastAcknowledgedOperationId
    };
    return outbox.normalizeEnvelope(merged);
  }
  function mergeLegacyMirror(queueRow, order, localOrderId, outbox, allowIncompleteIdentity) {
    if (allowIncompleteIdentity) assertLegacyQueueMatchesOrder(queueRow, order, localOrderId);
    else assertQueueMatchesOrder(queueRow, order, localOrderId, outbox);
    return { ...clone(queueRow), ...stripEnvelopeFields(order) };
  }

  function reconcileDineInAppendOperations(envelope, order, outbox) {
    const fulfillment = String(order?.fulfillmentType || '').trim().toLowerCase();
    if (fulfillment !== 'dine-in' || !order?.serverOrderId) return envelope;
    const rows = Array.isArray(order.pendingDineInAppends) ? clone(order.pendingDineInAppends) : [];
    const existing = envelope.operations || [];
    const appendOperations = existing.filter(operation => operation.kind === 'dinein_append');
    if (!rows.length) {
      if (appendOperations.length) {
        throw fail('A versioned Dine-in append has no matching pending local revision. The operation was preserved for Manager review.', 'POS_OUTBOX_DINEIN_APPEND_ROW_MISSING');
      }
      if (order.localDineInClosedPendingSync === true && isRecord(order.pendingPayment)) {
        if (!outbox.UUID_RE.test(String(order.serverOrderId || '')) ||
            !outbox.UUID_RE.test(String(order.syncOrderId || '')) ||
            String(order.serverLocalOrderId || '') !== String(order.syncOrderId || '')) {
          throw fail('A Dine-in settlement has no exact linked Production order identity.', 'POS_OUTBOX_DINEIN_SETTLE_IDENTITY_INVALID');
        }
        const revision = Number(order.serverLocalRevision);
        if (!Number.isSafeInteger(revision) || revision < 1 ||
            Number(order.localRevision) !== revision) {
          throw fail('A Dine-in payment-only settlement must use the exact unchanged Production content revision.', 'POS_OUTBOX_DINEIN_SETTLE_REVISION_INVALID');
        }
        const requestId = String(order.pendingPayment.requestId || order.pendingPayment.request_id || '');
        const amount = Number(order.pendingPayment.amount);
        const method = String(order.pendingPayment.method || order.pendingPayment.payment_method || '').trim().toLowerCase();
        const localPaidAmount = Number(order.localDineInPaidAmount ?? order.paidAmount);
        if (!outbox.UUID_RE.test(requestId) || !Number.isFinite(amount) || amount <= 0 ||
            Math.round(amount * 100) !== amount * 100 ||
            amount !== Number(order.total) || localPaidAmount !== amount ||
            Number(order.paidAmount) !== amount || Number(order.balanceDue) !== 0 ||
            String(order.paymentStatus || '').trim().toLowerCase() !== 'paid' ||
            String(order.status || '').trim().toLowerCase() !== 'completed' ||
            !['cash','card','bank','wallet','other'].includes(method)) {
          throw fail('The local Dine-in paid state does not match its exact full-balance settlement request.', 'POS_OUTBOX_DINEIN_SETTLE_PAYMENT_INVALID');
        }
        const payload = {
          orderId: String(order.serverOrderId),
          localOrderId: String(order.localOrderId),
          syncOrderId: String(order.syncOrderId),
          localRevision: revision,
          payment: { request_id: requestId, amount, payment_method: method }
        };
        if (existing.length) {
          if (existing.length !== 1 || existing[0].kind !== 'dinein_settle' ||
              existing[0].operationId !== requestId ||
              Number(existing[0].baseRevision) !== revision ||
              Number(existing[0].targetRevision) !== revision ||
              !outbox.sameOperationPayload(existing[0].payload, payload)) {
            throw fail('The saved Dine-in settlement differs from the immutable queued financial operation. Preserve it for Manager review.', 'POS_OUTBOX_DINEIN_SETTLE_MISMATCH');
          }
          return envelope;
        }
        return outbox.appendOperation(envelope, {
          operationId: requestId,
          kind: 'dinein_settle',
          baseRevision: revision,
          targetRevision: revision,
          payload,
          createdAt: order.localDineInPaidAt || order.updatedAt || order.createdAt
        });
      }
      if (existing.length && existing.some(operation => operation.kind === 'dinein_settle')) {
        throw fail('A queued Dine-in settlement has no matching saved local payment intent.', 'POS_OUTBOX_DINEIN_SETTLE_PAYMENT_MISSING');
      }
      return envelope;
    }
    if (existing.length !== appendOperations.length) {
      throw fail('A Dine-in append cannot be mixed with an unrelated pending order command.', 'POS_OUTBOX_DINEIN_APPEND_SEQUENCE_CONFLICT');
    }
    if (!outbox.UUID_RE.test(String(order.serverOrderId || '')) ||
        (order.serverLocalOrderId && String(order.serverLocalOrderId) !== String(order.syncOrderId))) {
      throw fail('The linked Dine-in check has an invalid immutable Production identity.', 'POS_OUTBOX_DINEIN_APPEND_IDENTITY_INVALID');
    }
    let expectedBase = Number(order.serverLocalRevision);
    if (!Number.isSafeInteger(expectedBase) || expectedBase < 1) {
      throw fail('The linked Dine-in check has no valid Production revision.', 'POS_OUTBOX_DINEIN_APPEND_REVISION_INVALID');
    }
    const coreFields = [
      'tableId','tableNumber','customerName','phone','notes','discount',
      'catalogPublicationId','catalogVersion'
    ];
    const normalizeCoreValue = (field, value) => {
      if (field === 'discount' || field === 'catalogVersion') {
        const number = Number(value ?? 0);
        return Number.isFinite(number) ? number : null;
      }
      const text = String(value ?? '').trim();
      return field === 'catalogPublicationId' ? text.toLowerCase() : text;
    };
    for (const row of rows) {
      const baseRevision = Number(row?.baseServerRevision);
      const targetRevision = Number(row?.localRevision);
      if (!outbox.UUID_RE.test(String(row?.requestId || '')) ||
          !Number.isSafeInteger(baseRevision) || baseRevision !== expectedBase ||
          !Number.isSafeInteger(targetRevision) || targetRevision !== baseRevision + 1 ||
          !Array.isArray(row?.items) || !row.items.length ||
          !Array.isArray(row?.fullItems) || !row.fullItems.length ||
          !isRecord(row?.fullOrderSnapshot) ||
          Number(row.fullOrderSnapshot.localRevision) !== targetRevision ||
          !Array.isArray(row.fullOrderSnapshot.items) ||
          outbox.stableStringify(row.fullItems) !== outbox.stableStringify(row.fullOrderSnapshot.items)) {
        throw fail('A saved Dine-in append is incomplete or has a broken revision chain. No operation was sent.', 'POS_OUTBOX_DINEIN_APPEND_REVISION_INVALID');
      }
      const changedCoreFields = coreFields.filter(field =>
        outbox.stableStringify(normalizeCoreValue(field, order[field])) !==
        outbox.stableStringify(normalizeCoreValue(field, row.fullOrderSnapshot[field]))
      );
      if (changedCoreFields.length) {
        throw fail('A non-additive Dine-in field changed after an immutable append was saved (' +
          changedCoreFields.join(', ') + '). Table transfer or core edits are not part of the append command; preserve it for Manager review.',
          'POS_OUTBOX_DINEIN_APPEND_CORE_DRIFT');
      }
      expectedBase = targetRevision;
    }
    if (Number(order.localRevision) !== expectedBase) {
      throw fail('The current Dine-in order revision does not match the end of its saved append queue.', 'POS_OUTBOX_DINEIN_APPEND_REVISION_CONFLICT');
    }
    if (appendOperations.length > rows.length) {
      throw fail('The Dine-in operation queue contains an append with no matching local revision.', 'POS_OUTBOX_DINEIN_APPEND_ROW_MISSING');
    }
    for (let index = 0; index < appendOperations.length; index++) {
      const operation = appendOperations[index];
      const row = rows[index];
      if (operation.operationId !== row.requestId ||
          operation.baseRevision !== Number(row.baseServerRevision) ||
          operation.targetRevision !== Number(row.localRevision)) {
        throw fail('The versioned Dine-in operation queue does not match the saved append revision order.', 'POS_OUTBOX_DINEIN_APPEND_SEQUENCE_CONFLICT');
      }
      const payloadWithoutPayment = clone(operation.payload);
      delete payloadWithoutPayment.payment;
      if (!outbox.sameOperationPayload(payloadWithoutPayment, row)) {
        throw fail('The immutable Dine-in operation payload differs from its saved append snapshot.', 'POS_OUTBOX_DINEIN_APPEND_PAYLOAD_MISMATCH');
      }
      if (operation.payload.payment) {
        const payment = operation.payload.payment;
        const pending = order.pendingPayment || {};
        const requestId = String(pending.requestId || pending.request_id || '');
        const method = String(pending.method || pending.payment_method || '').trim().toLowerCase();
        if (index !== rows.length - 1 ||
            requestId !== String(payment.request_id || '') ||
            Number(pending.amount) !== Number(payment.amount) ||
            method !== String(payment.payment_method || '').toLowerCase()) {
          throw fail('An attached Dine-in payment no longer matches the final saved append. Preserve it for Manager review.', 'POS_OUTBOX_DINEIN_APPEND_PAYMENT_MISMATCH');
        }
      }
    }
    let pendingAppendPayment = null;
    if (order.localDineInClosedPendingSync === true && isRecord(order.pendingPayment)) {
      const pending = order.pendingPayment;
      const requestId = String(pending.requestId || pending.request_id || '');
      const amount = Number(pending.amount);
      const method = String(pending.method || pending.payment_method || '').trim().toLowerCase();
      if (!outbox.UUID_RE.test(requestId) || !Number.isFinite(amount) || amount <= 0 ||
          Math.round(amount * 100) !== amount * 100 || amount !== Number(order.total) ||
          amount !== Number(order.localDineInPaidAmount ?? order.paidAmount) ||
          amount !== Number(order.paidAmount) || Number(order.balanceDue) !== 0 ||
          String(order.paymentStatus || '').trim().toLowerCase() !== 'paid' ||
          String(order.status || '').trim().toLowerCase() !== 'completed' ||
          !['cash','card','bank','wallet','other'].includes(method)) {
        throw fail('A locally closed Dine-in table has an invalid full-balance payment for its final append.', 'POS_OUTBOX_DINEIN_APPEND_PAYMENT_INVALID');
      }
      pendingAppendPayment = { request_id: requestId, amount, payment_method: method };
    }
    let next = envelope;
    for (let index = appendOperations.length; index < rows.length; index++) {
      const row = rows[index];
      const payload = clone(row);
      // Payment is coupled to the last not-yet-created append at the same
      // transaction boundary. If the final append operation already exists,
      // it is immutable and the payment will use the dedicated settlement
      // route after that append is acknowledged.
      if (pendingAppendPayment && index === rows.length - 1) {
        payload.payment = clone(pendingAppendPayment);
      }
      next = outbox.appendOperation(next, {
        operationId: row.requestId,
        kind: 'dinein_append',
        baseRevision: row.baseServerRevision,
        targetRevision: row.localRevision,
        payload,
        createdAt: row.createdAt
      });
    }
    return next;
  }

  function createOrderOutboxStore(options) {
    const config = options || {};
    const db = config.db;
    const stores = config.stores || {};
    const outbox = config.outbox;
    const orderStoreName = String(stores.orders || 'orders');
    const queueStoreName = String(stores.queue || 'queue');
    if (!db || typeof db.transaction !== 'function') throw fail('An IndexedDB database handle is required.', 'POS_OUTBOX_STORE_DB_REQUIRED');
    if (!outbox || typeof outbox.normalizeEnvelope !== 'function' ||
        typeof outbox.wrapLegacyQueueRow !== 'function' ||
        typeof outbox.appendOperation !== 'function' ||
        typeof outbox.updateOperation !== 'function' ||
        typeof outbox.attachRequest !== 'function' ||
        typeof outbox.acknowledgeOperation !== 'function') {
      throw fail('The pure POS order-outbox contract is required.', 'POS_OUTBOX_STORE_CONTRACT_REQUIRED');
    }

    // All work inside apply() is synchronous. IndexedDB transactions can become
    // inactive across an await, so this adapter deliberately uses request event
    // callbacks and resolves only after transaction.oncomplete.
    function transact(localOrderId, mode, apply) {
      const id = String(localOrderId || '').trim();
      if (!id) return Promise.reject(fail('A local POS order ID is required.', 'POS_OUTBOX_STORE_ORDER_ID_REQUIRED'));
      return new Promise((resolve, reject) => {
        let transaction;
        let failure = null;
        let result;
        let settled = false;
        const rejectOnce = error => {
          if (settled) return;
          settled = true;
          reject(error || fail('The local POS order/outbox transaction failed.'));
        };
        const abort = error => {
          if (!failure) failure = error || fail('The local POS order/outbox transaction was aborted.');
          try {
            if (transaction) transaction.abort();
            else rejectOnce(failure);
          } catch (_) {
            rejectOnce(failure);
          }
        };
        try {
          transaction = db.transaction([orderStoreName, queueStoreName], mode);
          transaction.onerror = () => {
            if (!failure) failure = transaction.error || fail('The local POS order/outbox transaction failed.');
          };
          transaction.onabort = () => rejectOnce(failure || transaction.error || fail('The local POS order/outbox transaction was aborted.'));
          transaction.oncomplete = () => {
            if (failure) rejectOnce(failure);
            else if (!settled) { settled = true; resolve(result); }
          };
          const orderStore = transaction.objectStore(orderStoreName);
          const queueStore = transaction.objectStore(queueStoreName);
          const orderRequest = orderStore.get(id);
          const queueRequest = queueStore.get(id);
          let orderReady = false;
          let queueReady = false;
          let applied = false;
          const applyWhenReady = () => {
            if (!orderReady || !queueReady || applied) return;
            applied = true;
            try {
              result = apply({
                localOrderId: id,
                order: orderRequest.result,
                queue: queueRequest.result,
                orderStore,
                queueStore,
                transaction
              });
              if (result && typeof result.then === 'function') {
                throw fail('IndexedDB adapter callbacks must remain synchronous inside a transaction.', 'POS_OUTBOX_STORE_ASYNC_TRANSACTION_CALLBACK');
              }
            } catch (error) {
              abort(error);
            }
          };
          orderRequest.onsuccess = () => { orderReady = true; applyWhenReady(); };
          queueRequest.onsuccess = () => { queueReady = true; applyWhenReady(); };
          orderRequest.onerror = () => abort(orderRequest.error || fail('Could not read the local POS order.'));
          queueRequest.onerror = () => abort(queueRequest.error || fail('Could not read the local POS queue row.'));
        } catch (error) {
          abort(error);
        }
      });
    }

    function convertExistingQueue(queueRow, order, localOrderId) {
      assertQueueMatchesOrder(queueRow, order, localOrderId, outbox);
      if (!isVersioned(queueRow, outbox) && isNeedsReview(queueRow, order)) {
        throw fail('A legacy Needs Review row must be reconciled before it can enter the versioned outbox.', 'POS_OUTBOX_NEEDS_REVIEW_PROTECTED');
      }
      return outbox.normalizeEnvelope(queueRow);
    }

    function persistOrderAndQueue(order, queued, options) {
      const shouldQueue = queued !== false;
      const preserveLegacy = options?.preserveLegacy === true;
      const localOrderId = String(order?.localOrderId || '').trim();
      if (!localOrderId) return Promise.reject(fail('A local POS order ID is required.', 'POS_OUTBOX_STORE_ORDER_ID_REQUIRED'));
      return transact(localOrderId, 'readwrite', context => {
        const hasVersionedQueue = !!(context.queue && Number(context.queue.outboxSchemaVersion || 0) > 0);
        if (preserveLegacy && !hasVersionedQueue) assertLegacyOrderIdentity(order, localOrderId);
        else assertOrderIdentity(order, localOrderId, outbox);
        const nextOrder = clone(order);
        if (preserveLegacy && !hasVersionedQueue && context.queue &&
            !String(nextOrder.syncOrderId || '').trim() &&
            String(context.queue.syncOrderId || '').trim()) {
          // A stable ID found only on the legacy queue mirror is still the
          // same per-order identity. Carry it back to the order projection
          // rather than erasing it during a partial legacy upgrade.
          nextOrder.syncOrderId = String(context.queue.syncOrderId).trim();
        }
        let nextQueue = null;
        if (shouldQueue) {
          if (context.queue) {
            if (preserveLegacy && !hasVersionedQueue) assertLegacyQueueMatchesOrder(context.queue, nextOrder, localOrderId);
            else assertQueueMatchesOrder(context.queue, nextOrder, localOrderId, outbox);
            if (hasVersionedQueue) {
              let envelope = outbox.normalizeEnvelope(context.queue);
              envelope = reconcileDineInAppendOperations(envelope, nextOrder, outbox);
              nextQueue = mergeOrderMirror(envelope, nextOrder, localOrderId, outbox);
            } else if (preserveLegacy || isNeedsReview(context.queue, context.order, nextOrder)) {
              // The POS runtime can opt to keep legacy operation types on their
              // legacy dispatcher. The format decision happens inside this
              // same IndexedDB transaction, avoiding a read-then-write race.
              // Historical review rows are never reinterpreted as operations.
              nextQueue = mergeLegacyMirror(context.queue, nextOrder, localOrderId, outbox, preserveLegacy);
            } else {
              const envelope = outbox.normalizeEnvelope(context.queue);
              nextQueue = mergeOrderMirror(envelope, nextOrder, localOrderId, outbox);
            }
          } else if (preserveLegacy) {
            nextQueue = clone(nextOrder);
          } else {
            if (isNeedsReview(nextOrder)) {
              nextQueue = clone(nextOrder);
            } else {
              const envelope = outbox.wrapLegacyQueueRow(nextOrder);
              nextQueue = mergeOrderMirror(envelope, nextOrder, localOrderId, outbox);
            }
          }
        } else if (context.queue) {
          if (preserveLegacy && !hasVersionedQueue) assertLegacyQueueMatchesOrder(context.queue, nextOrder, localOrderId);
          else assertQueueMatchesOrder(context.queue, nextOrder, localOrderId, outbox);
          if (isNeedsReview(context.queue, context.order, nextOrder)) {
            throw fail('A Needs Review queue row cannot be deleted or reinterpreted by the outbox adapter.', 'POS_OUTBOX_NEEDS_REVIEW_PROTECTED');
          }
          if (preserveLegacy && !hasVersionedQueue) {
            // Preserve the exact pre-outbox delete behavior for legacy rows
            // without ever deleting a versioned operation or watermark.
            nextQueue = null;
          } else {
            // Convert legacy rows before deciding whether a queue entry is safe
            // to retire. A legacy create/append/payment is still unacknowledged
            // work even though it has no versioned operations[] field yet.
            const envelope = outbox.normalizeEnvelope(context.queue);
            if (envelope.operations.length) {
              throw fail('A queue row with unacknowledged operations cannot be deleted.', 'POS_OUTBOX_PENDING_OPERATION_DELETE');
            }
            // Keep an empty versioned envelope as the per-order sequence
            // watermark, including for legacy rows that normalize to no pending
            // command. Later commands must not restart at sequence one.
            nextQueue = mergeOrderMirror(envelope, nextOrder, localOrderId, outbox);
          }
        }
        context.orderStore.put(nextOrder);
        if (shouldQueue || nextQueue) context.queueStore.put(nextQueue);
        else context.queueStore.delete(localOrderId);
        return { order: nextOrder, queue: nextQueue };
      });
    }

    function ensureEnvelope(localOrderId) {
      return transact(localOrderId, 'readwrite', context => {
        if (!context.order) throw fail('The local POS order was not found.', 'POS_OUTBOX_ORDER_NOT_FOUND');
        if (!context.queue) {
          throw fail('There is no saved queue row to convert. Orphan recovery must use the separate receipt-confirmation evidence check.', 'POS_OUTBOX_QUEUE_ROW_MISSING');
        }
        assertOrderIdentity(context.order, context.localOrderId, outbox);
        assertQueueMatchesOrder(context.queue, context.order, context.localOrderId, outbox);
        if (!isVersioned(context.queue, outbox) && isNeedsReview(context.queue, context.order)) {
          throw fail('A legacy Needs Review row must be reconciled before it can enter the versioned outbox.', 'POS_OUTBOX_NEEDS_REVIEW_PROTECTED');
        }
        const envelope = outbox.normalizeEnvelope(context.queue);
        context.queueStore.put(envelope);
        return envelope;
      });
    }

    function appendOperation(localOrderId, nextOrder, operation) {
      return transact(localOrderId, 'readwrite', context => {
        if (!context.order) throw fail('The local POS order was not found.', 'POS_OUTBOX_ORDER_NOT_FOUND');
        assertOrderIdentity(context.order, context.localOrderId, outbox);
        assertOrderIdentity(nextOrder, context.localOrderId, outbox);
        if (String(nextOrder.syncOrderId) !== String(context.order.syncOrderId)) {
          throw fail('An outbox operation cannot change the stable POS order identity.', 'POS_OUTBOX_ORDER_IDENTITY_MISMATCH');
        }
        if (operation?.localOrderId && String(operation.localOrderId) !== context.localOrderId) {
          throw fail('The new operation belongs to a different local order.', 'POS_OUTBOX_ORDER_IDENTITY_MISMATCH');
        }
        if (operation?.syncOrderId && String(operation.syncOrderId) !== String(context.order.syncOrderId)) {
          throw fail('The new operation belongs to a different synchronization identity.', 'POS_OUTBOX_ORDER_IDENTITY_MISMATCH');
        }
        if (!context.queue && isNeedsReview(context.order)) {
          throw fail('A Needs Review order cannot be promoted into a new outbox operation.', 'POS_OUTBOX_NEEDS_REVIEW_PROTECTED');
        }
        const envelope = context.queue
          ? convertExistingQueue(context.queue, context.order, context.localOrderId)
          : outbox.wrapLegacyQueueRow(context.order);
        const existing = envelope.operations.find(item => item.operationId === String(operation?.operationId || ''));
        let nextEnvelope = envelope;
        if (existing) {
          const expected = outbox.createOperation({
            ...operation,
            localOrderId: context.localOrderId,
            syncOrderId: context.order.syncOrderId,
            sequence: existing.sequence
          });
          if (existing.kind !== expected.kind ||
              existing.baseRevision !== expected.baseRevision ||
              existing.targetRevision !== expected.targetRevision ||
              existing.payloadFingerprint !== expected.payloadFingerprint) {
            throw fail('The existing POS operation ID is already attached to different payment or order details.', 'POS_OUTBOX_OPERATION_PAYLOAD_CONFLICT');
          }
        } else {
          nextEnvelope = outbox.appendOperation(envelope, operation);
        }
        const nextQueue = mergeOrderMirror(nextEnvelope, nextOrder, localOrderId, outbox);
        context.orderStore.put(clone(nextOrder));
        context.queueStore.put(nextQueue);
        const appendedOperation = nextQueue.operations.find(item => item.operationId === String(operation?.operationId || ''));
        return { order: clone(nextOrder), queue: nextQueue, operation: appendedOperation };
      });
    }

    function updateOperation(localOrderId, operationId, changes, orderChanges) {
      return transact(localOrderId, 'readwrite', context => {
        if (!context.order || !context.queue) throw fail('The local POS order/outbox row was not found.', 'POS_OUTBOX_QUEUE_ROW_MISSING');
        assertOrderIdentity(context.order, context.localOrderId, outbox);
        const envelope = convertExistingQueue(context.queue, context.order, context.localOrderId);
        const nextEnvelope = outbox.updateOperation(envelope, operationId, changes);
        const nextOrder = { ...clone(context.order), ...clone(orderChanges || {}) };
        const nextQueue = mergeOrderMirror(nextEnvelope, nextOrder, localOrderId, outbox);
        context.orderStore.put(nextOrder);
        context.queueStore.put(nextQueue);
        return { order: nextOrder, queue: nextQueue };
      });
    }

    function attachRequest(localOrderId, operationId, request) {
      return transact(localOrderId, 'readwrite', context => {
        if (!context.order || !context.queue) {
          throw fail('The local POS order/outbox row was not found.', 'POS_OUTBOX_QUEUE_ROW_MISSING');
        }
        assertOrderIdentity(context.order, context.localOrderId, outbox);
        const envelope = convertExistingQueue(context.queue, context.order, context.localOrderId);
        const prepared = outbox.attachRequest(envelope, operationId, request);
        const nextQueue = mergeOrderMirror(prepared, context.order, localOrderId, outbox);
        // The exact HTTP body is committed to IndexedDB before the caller may
        // submit it. Repeating this method with the same descriptor is safe;
        // replacing a prepared descriptor under the same request ID is not.
        context.queueStore.put(nextQueue);
        return {
          order: clone(context.order),
          queue: nextQueue,
          operation: nextQueue.operations[0] ? clone(nextQueue.operations[0]) : null
        };
      });
    }

    function acknowledgeOperation(localOrderId, acknowledgement, orderChanges) {
      return transact(localOrderId, 'readwrite', context => {
        if (!context.order || !context.queue) throw fail('The local POS order/outbox row was not found.', 'POS_OUTBOX_QUEUE_ROW_MISSING');
        assertOrderIdentity(context.order, context.localOrderId, outbox);
        const envelope = convertExistingQueue(context.queue, context.order, context.localOrderId);
        const acknowledged = envelope.operations[0] ? clone(envelope.operations[0]) : null;
        const nextEnvelope = outbox.acknowledgeOperation(envelope, acknowledgement);
        let nextOrder;
        if (typeof orderChanges === 'function') {
          nextOrder = orderChanges(clone(context.order), clone(acknowledged));
          if (nextOrder && typeof nextOrder.then === 'function') {
            throw fail('The acknowledgement order updater must be synchronous inside the IndexedDB transaction.', 'POS_OUTBOX_STORE_ASYNC_ORDER_UPDATER');
          }
          if (!isRecord(nextOrder)) {
            throw fail('The acknowledgement order updater must return a complete order projection.', 'POS_OUTBOX_STORE_ORDER_UPDATER_INVALID');
          }
          nextOrder = clone(nextOrder);
        } else {
          nextOrder = { ...clone(context.order), ...clone(orderChanges || {}) };
        }
        assertOrderIdentity(nextOrder, localOrderId, outbox);
        // A create acknowledgement can atomically establish the Production
        // identity and expose append/payment work that accumulated locally
        // while the original request was in flight. Reconcile those Dine-in
        // operations before either store is committed, never in a later
        // read/write transaction with a crash window.
        const reconciledEnvelope = reconcileDineInAppendOperations(nextEnvelope, nextOrder, outbox);
        const nextQueue = mergeOrderMirror(reconciledEnvelope, nextOrder, localOrderId, outbox);
        context.orderStore.put(nextOrder);
        // Deliberately retain an empty envelope; its acknowledgement watermark
        // is needed when a later local action appends the next operation.
        context.queueStore.put(nextQueue);
        return { order: nextOrder, queue: nextQueue, acknowledgedOperation: acknowledged };
      });
    }

    function read(localOrderId) {
      return transact(localOrderId, 'readonly', context => ({
        order: clone(context.order || null),
        queue: clone(context.queue || null)
      }));
    }

    return Object.freeze({
      persistOrderAndQueue,
      ensureEnvelope,
      appendOperation,
      updateOperation,
      attachRequest,
      acknowledgeOperation,
      read
    });
  }

  return Object.freeze({ createOrderOutboxStore });
});