/* First incremental POS outbox dispatcher: initial Takeaway creates only.
 * This module is not a generic dispatcher. Dine-in commands and Delivery
 * collection stay on their separately audited paths until their own migration.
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
      if (operation.payload.payment) delete nextOrder.pendingPayment;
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

  return Object.freeze({ createTakeawayCreateDispatcher });
});
