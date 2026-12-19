/* Flame Chick POS per-order durable operation envelope.
 * Pure helpers only: IndexedDB transactions and network dispatch live elsewhere.
 * Legacy queue and Dine-in request identities are preserved during conversion.
 */
(function(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.FlameChickPosOrderOutbox = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';

  const VERSION = 1;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const KINDS = Object.freeze([
    'create_order',
    'dinein_append',
    'dinein_settle',
    'delivery_collect',
    'status_command'
  ]);
  const STATES = Object.freeze(['pending', 'syncing', 'failed', 'needs_review']);

  function fail(message, code) {
    const error = new Error(message);
    error.code = code || 'POS_OUTBOX_INVALID';
    return error;
  }
  function isRecord(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }
  function clone(value) {
    if (value === undefined) return undefined;
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (_) {
      throw fail('The POS outbox payload must contain only serializable data.', 'POS_OUTBOX_PAYLOAD_INVALID');
    }
  }
  function stableStringify(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
    const keys = Object.keys(value).sort();
    return '{' + keys.map(key => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}';
  }
  function normalizeRevision(value, label, nullable) {
    if (value === null || value === undefined) {
      if (nullable) return null;
      throw fail('The POS outbox ' + label + ' is required.');
    }
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number < 1) {
      throw fail('The POS outbox ' + label + ' is invalid.');
    }
    return number;
  }
  function normalizeRequestDescriptor(value, operation) {
    if (!isRecord(value)) {
      throw fail('A frozen POS network request descriptor is required.', 'POS_OUTBOX_REQUEST_INVALID');
    }
    const allowedKeys = new Set(['endpoint', 'method', 'query', 'body']);
    if (Object.keys(value).some(key => !allowedKeys.has(key))) {
      throw fail('A POS request descriptor cannot contain credentials, headers or transport-only fields.', 'POS_OUTBOX_REQUEST_INVALID');
    }
    const endpoint = String(value.endpoint || '').trim();
    const method = String(value.method || '').trim().toUpperCase();
    if (endpoint !== 'flame-chick-order-api' || method !== 'POST' ||
        (value.query !== undefined && value.query !== null &&
         (!isRecord(value.query) || Object.keys(value.query).length > 0)) ||
        !isRecord(value.body)) {
      throw fail('The frozen request must target the authenticated Order API POST route with no query parameters.', 'POS_OUTBOX_REQUEST_INVALID');
    }
    const body = clone(value.body);
    const samePayment = (expected, actual) => {
      if (!expected) return actual == null;
      return isRecord(actual) &&
        String(actual.request_id || '') === String(expected.request_id || '') &&
        Number(actual.amount) === Number(expected.amount) &&
        String(actual.payment_method || '').toLowerCase() === String(expected.payment_method || '').toLowerCase();
    };
    if (operation.kind === 'create_order') {
      if (body.action !== 'sync_pos_order' ||
          String(body.local_order_id || '') !== operation.syncOrderId ||
          Number(body.local_revision) !== operation.targetRevision ||
          !Array.isArray(body.items) || !body.items.length ||
          !isRecord(body.customer) ||
          !String(body.publication_id || '').trim() ||
          !String(body.version_id || '').trim() ||
          !['delivery', 'pickup', 'dine_in'].includes(String(body.fulfillment_type || '').toLowerCase()) ||
          body.amendment_mode != null ||
          !samePayment(operation.payload.payment, body.payment)) {
        throw fail('The frozen create request does not match its local order identity, revision, V3 body or payment intent.', 'POS_OUTBOX_REQUEST_MISMATCH');
      }
    } else if (operation.kind === 'dinein_append') {
      if (body.action !== 'sync_pos_order' ||
          String(body.local_order_id || '') !== operation.syncOrderId ||
          Number(body.local_revision) !== operation.targetRevision ||
          String(body.fulfillment_type || '').toLowerCase() !== 'dine_in' ||
          body.amendment_mode !== 'append' ||
          Number(body.base_server_revision) !== operation.baseRevision ||
          String(body.amendment_request_id || '') !== operation.operationId ||
          !Array.isArray(body.items) || !body.items.length ||
          !Array.isArray(body.full_order_items) ||
          !samePayment(operation.payload.payment, body.payment)) {
        throw fail('The frozen Dine-in append request does not match its exact order, revision, append ID or payment intent.', 'POS_OUTBOX_REQUEST_MISMATCH');
      }
    } else if (operation.kind === 'dinein_settle') {
      const expectedPayment = operation.payload.payment;
      if (!isRecord(expectedPayment) ||
          body.action !== 'settle_dinein_payment' ||
          String(body.order_id || '') !== String(operation.payload.orderId || '') ||
          String(body.local_order_id || '') !== operation.syncOrderId ||
          Number(body.local_revision) !== operation.targetRevision ||
          String(body.request_id || '') !== String(expectedPayment.request_id || '') ||
          Number(body.amount) !== Number(expectedPayment.amount) ||
          String(body.payment_method || '').toLowerCase() !== String(expectedPayment.payment_method || '').toLowerCase()) {
        throw fail('The frozen Dine-in settlement request does not match its exact order, revision or payment intent.', 'POS_OUTBOX_REQUEST_MISMATCH');
      }
    } else if (operation.kind === 'delivery_collect') {
      const expectedPayment = operation.payload.payment;
      if (!isRecord(expectedPayment) ||
          body.action !== 'collect_payment' ||
          String(body.order_id || '') !== String(operation.payload.orderId || '') ||
          !UUID_RE.test(String(body.order_id || '')) ||
          String(body.request_id || '') !== String(expectedPayment.request_id || '') ||
          Number(body.amount) !== Number(expectedPayment.amount) ||
          String(body.payment_method || '').toLowerCase() !== String(expectedPayment.payment_method || '').toLowerCase() ||
          !Number.isFinite(Number(body.amount)) || Number(body.amount) <= 0 ||
          !['cash','card','bank','wallet','other'].includes(String(body.payment_method || '').toLowerCase())) {
        throw fail('The frozen Delivery collection request does not match its exact Production order and payment intent.', 'POS_OUTBOX_REQUEST_MISMATCH');
      }
    } else {
      throw fail('This POS operation has no approved network route yet and cannot be dispatched.', 'POS_OUTBOX_OPERATION_ROUTE_UNDEFINED');
    }
    return { endpoint, method, query: null, body };
  }

  function createOperation(input) {
    if (!isRecord(input)) throw fail('A POS outbox operation is required.');
    const operationId = String(input.operationId || '').trim();
    const localOrderId = String(input.localOrderId || '').trim();
    const syncOrderId = String(input.syncOrderId || '').trim();
    const kind = String(input.kind || '').trim();
    const sequence = Number(input.sequence);
    if (!UUID_RE.test(operationId)) throw fail('The POS operation ID must be a stable UUID.', 'POS_OUTBOX_OPERATION_ID_INVALID');
    if (!localOrderId || !UUID_RE.test(syncOrderId)) throw fail('The POS operation order identity is invalid.', 'POS_OUTBOX_ORDER_IDENTITY_INVALID');
    if (!KINDS.includes(kind)) throw fail('The POS operation type is not supported.', 'POS_OUTBOX_OPERATION_KIND_INVALID');
    if (!Number.isSafeInteger(sequence) || sequence < 1) throw fail('The POS operation sequence is invalid.', 'POS_OUTBOX_SEQUENCE_INVALID');
    if (!isRecord(input.payload)) throw fail('The POS operation must preserve an object payload.', 'POS_OUTBOX_PAYLOAD_INVALID');
    const payload = clone(input.payload);
    const fingerprint = stableStringify(payload);
    if (input.payloadFingerprint && String(input.payloadFingerprint) !== fingerprint) {
      throw fail('The POS operation payload changed under its existing operation ID.', 'POS_OUTBOX_PAYLOAD_CONFLICT');
    }
    const state = String(input.state || 'pending').trim().toLowerCase();
    if (!STATES.includes(state)) throw fail('The POS operation state is invalid.', 'POS_OUTBOX_STATE_INVALID');
    const baseRevision = normalizeRevision(input.baseRevision, 'base revision', true);
    const targetRevision = normalizeRevision(input.targetRevision, 'target revision', true);
    if (kind === 'create_order' && (baseRevision !== null || targetRevision === null)) {
      throw fail('A create operation needs an initial target revision and no base revision.', 'POS_OUTBOX_REVISION_INVALID');
    }
    if (kind === 'dinein_append' &&
        (baseRevision === null || targetRevision === null || targetRevision <= baseRevision)) {
      throw fail('A Dine-in append must advance from its exact base revision.', 'POS_OUTBOX_REVISION_INVALID');
    }
    if (kind === 'dinein_settle' &&
        (baseRevision === null || targetRevision === null || targetRevision !== baseRevision)) {
      throw fail('Dine-in payment-only settlement must preserve the exact order-content revision.', 'POS_OUTBOX_REVISION_INVALID');
    }
    if (kind === 'delivery_collect' && (baseRevision !== null || targetRevision !== null)) {
      throw fail('Delivery collection is a financial operation and must not invent an order-content revision.', 'POS_OUTBOX_REVISION_INVALID');
    }
    const attempts = Number(input.attempts ?? 0);
    const nextAttemptAt = Number(input.nextAttemptAt ?? 0);
    if (!Number.isSafeInteger(attempts) || attempts < 0 || !Number.isFinite(nextAttemptAt) || nextAttemptAt < 0) {
      throw fail('The POS operation retry metadata is invalid.', 'POS_OUTBOX_RETRY_STATE_INVALID');
    }
    const operation = {
      operationId, localOrderId, syncOrderId, sequence, kind,
      baseRevision, targetRevision, payload, payloadFingerprint: fingerprint,
      state, attempts, nextAttemptAt,
      createdAt: input.createdAt ? String(input.createdAt) : null,
      lastAttemptAt: input.lastAttemptAt ? String(input.lastAttemptAt) : null,
      lastError: input.lastError ? String(input.lastError) : ''
    };
    const request = input.request == null ? null : normalizeRequestDescriptor(input.request, operation);
    const requestFingerprint = request ? stableStringify(request) : null;
    if ((input.requestFingerprint != null && String(input.requestFingerprint) !== requestFingerprint) ||
        (!request && input.requestFingerprint != null)) {
      throw fail('The frozen network request changed under its existing POS operation ID.', 'POS_OUTBOX_REQUEST_CONFLICT');
    }
    return { ...operation, request, requestFingerprint };
  }
  function cloneProjection(order) {
    const projection = clone(order);
    [
      'outboxSchemaVersion','operations','lastAcknowledgedSequence',
      'lastAcknowledgedOperationId','receiptOutboxRecoveredAt',
      'syncStatus','syncAttempts','lastSyncError','nextSyncAt',
      'lastSyncAttemptAt','syncedAt','receiptConfirmedAt',
      'pendingDineInAppend','pendingDineInAppends','pendingPayment',
      'lastCommittedDineInAppend','localDineInClosedPendingSync',
      'localDineInPaymentSyncState','localDineInPaidAmount','localDineInPaidAt'
    ].forEach(key => delete projection[key]);
    return projection;
  }
  function paymentMethod(payment) {
    return String(payment?.method || payment?.payment_method || '').trim().toLowerCase();
  }
  function paymentPayload(payment) {
    if (!isRecord(payment)) return null;
    const requestId = String(payment.requestId || payment.request_id || '').trim();
    const amount = Number(payment.amount);
    const method = paymentMethod(payment);
    if (!UUID_RE.test(requestId)) {
      throw fail('The saved payment request must retain a stable UUID.', 'POS_OUTBOX_PAYMENT_ID_INVALID');
    }
    if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) !== amount * 100) {
      throw fail('The saved payment amount must be positive and have at most two decimal places.', 'POS_OUTBOX_PAYMENT_AMOUNT_INVALID');
    }
    if (!['cash','card','bank','wallet','other'].includes(method)) {
      throw fail('The saved payment method is not supported.', 'POS_OUTBOX_PAYMENT_METHOD_INVALID');
    }
    return { request_id: requestId, amount, payment_method: method };
  }
  function legacyOperation(input) {
    return createOperation(input);
  }
  function wrapLegacyQueueRow(row) {
    if (!isRecord(row)) throw fail('A legacy POS queue row is required.');
    const localOrderId = String(row.localOrderId || '').trim();
    const syncOrderId = String(row.syncOrderId || '').trim();
    if (String(row.orderSource || '').trim().toUpperCase() !== 'POS' ||
        !localOrderId || !UUID_RE.test(syncOrderId)) {
      throw fail('The legacy POS queue row has no safe stable order identity.', 'POS_OUTBOX_LEGACY_IDENTITY_INVALID');
    }
    const order = cloneProjection(row);
    const fulfillment = String(row.fulfillmentType || '').trim().toLowerCase().replace(/[_ ]/g, '-');
    if (!['dine-in','delivery','takeaway','pickup'].includes(fulfillment)) {
      throw fail('The legacy POS order has an unsupported fulfillment type.', 'POS_OUTBOX_FULFILLMENT_INVALID');
    }
    const isDineIn = fulfillment === 'dine-in';
    const isDelivery = fulfillment === 'delivery';
    const localRevision = normalizeRevision(row.localRevision, 'local revision', false);
    const serverRevision = Number.isSafeInteger(Number(row.serverLocalRevision)) && Number(row.serverLocalRevision) > 0
      ? Number(row.serverLocalRevision) : null;
    const operations = [];
    let sequence = 1;
    const payment = paymentPayload(row.pendingPayment);

    if (!row.serverOrderId) {
      if (!isDineIn && (
        row.checkoutPending !== false ||
        String(row.status || '').trim().toLowerCase() !== 'pending' ||
        !['pending','failed','syncing'].includes(String(row.syncStatus || '').trim().toLowerCase())
      )) {
        throw fail('Only a receipt-confirmed pending Takeaway or Delivery order can become a create operation.', 'POS_OUTBOX_UNCONFIRMED_CREATE');
      }
      // A first Dine-in create is based on the original snapshot, not the
      // mutable current table projection. Local additions made while the
      // initial create is unresolved are appended only after this exact
      // baseline create has been acknowledged.
      const initialSnapshot = isDineIn && isRecord(row.initialDineInSyncSnapshot)
        ? cloneProjection(row.initialDineInSyncSnapshot)
        : order;
      delete initialSnapshot.initialDineInSyncSnapshot;
      const createRevision = isDineIn
        ? normalizeRevision(initialSnapshot.localRevision, 'initial Dine-in create revision', false)
        : localRevision;
      if (isDineIn && createRevision > localRevision) {
        throw fail('The original Dine-in create snapshot is newer than the current local order.', 'POS_OUTBOX_DINEIN_CREATE_REVISION_INVALID');
      }
      if (isDelivery && payment) {
        throw fail('A POS Delivery create must remain unpaid until Rider Delivered; collect its balance through the existing Online Orders workflow.',
          'POS_OUTBOX_DELIVERY_CREATE_PAYMENT_FORBIDDEN');
      }
      // A locally collected payment belongs on the initial create only when
      // that create snapshot still represents the entire current table. If
      // later items exist, payment is attached to the final append instead.
      const createPayment = payment && (!isDineIn ||
        (row.localDineInClosedPendingSync === true && createRevision === localRevision))
        ? payment : null;
      const payload = { order: initialSnapshot };
      if (createPayment) payload.payment = createPayment;
      operations.push(legacyOperation({
        operationId: syncOrderId, localOrderId, syncOrderId, sequence: sequence++,
        kind: 'create_order', baseRevision: null, targetRevision: createRevision,
        payload, createdAt: row.receiptConfirmedAt || initialSnapshot.createdAt || row.createdAt
      }));
    }

    const appendRows = Array.isArray(row.pendingDineInAppends) ? row.pendingDineInAppends : [];
    if (appendRows.length && (!isDineIn || !row.serverOrderId || serverRevision === null)) {
      throw fail('Legacy Dine-in append commands must be attached to a revisioned server Dine-in order.', 'POS_OUTBOX_LEGACY_APPEND_INVALID');
    }
    let expectedAppendBase = serverRevision;
    for (let appendIndex = 0; appendIndex < appendRows.length; appendIndex++) {
      const append = appendRows[appendIndex];
      const appendPayload = clone(append);
      if (payment && appendIndex === appendRows.length - 1) appendPayload.payment = clone(payment);
      const baseRevision = normalizeRevision(append.baseServerRevision, 'Dine-in append base revision', false);
      const targetRevision = normalizeRevision(append.localRevision, 'Dine-in append target revision', false);
      if (baseRevision !== expectedAppendBase || targetRevision <= baseRevision) {
        throw fail('The legacy Dine-in append sequence has a gap or revision mismatch.', 'POS_OUTBOX_LEGACY_APPEND_REVISION_CONFLICT');
      }
      expectedAppendBase = targetRevision;
      const operationId = String(append.requestId || '');
      operations.push(legacyOperation({
        operationId, localOrderId, syncOrderId, sequence: sequence++,
        kind: 'dinein_append', baseRevision, targetRevision,
        payload: appendPayload, createdAt: append.createdAt || row.createdAt
      }));
    }
    if (appendRows.length && expectedAppendBase !== localRevision) {
      throw fail('The local Dine-in revision does not match the end of its pending append queue.', 'POS_OUTBOX_LEGACY_APPEND_REVISION_CONFLICT');
    }

    if (payment && row.serverOrderId && !appendRows.length) {
      let kind = null;
      let targetRevision = null;
      if (isDineIn) {
        if (serverRevision === null) {
          throw fail('A linked Dine-in settlement must retain the exact Production revision.', 'POS_OUTBOX_REVISION_INVALID');
        }
        kind = 'dinein_settle';
        targetRevision = serverRevision;
      } else if (isDelivery) {
        if (String(row.status || '').trim().toLowerCase() !== 'delivered') {
          throw fail('Delivery payment collection cannot be queued before Rider Delivered.', 'POS_OUTBOX_DELIVERY_NOT_DELIVERED');
        }
        kind = 'delivery_collect';
      } else {
        throw fail('This linked fulfillment type has no supported payment-only operation.', 'POS_OUTBOX_PAYMENT_KIND_UNSUPPORTED');
      }
      const requestId = payment.request_id;
      operations.push(legacyOperation({
        operationId: requestId, localOrderId, syncOrderId, sequence: sequence++,
        kind, baseRevision: targetRevision, targetRevision,
        payload: {
          orderId: String(row.serverOrderId),
          localOrderId,
          syncOrderId,
          localRevision: targetRevision,
          payment
        },
        createdAt: row.localDineInPaidAt || row.updatedAt || row.createdAt
      }));
    } else if (payment && row.serverOrderId && appendRows.length) {
      const lastIndex = operations.length - 1;
      const last = operations[lastIndex];
      const payload = { ...last.payload, payment };
      const { payloadFingerprint: _previousFingerprint, ...unfingerprinted } = last;
      operations[lastIndex] = legacyOperation({ ...unfingerprinted, payload });
    }

    return {
      ...clone(row),
      outboxSchemaVersion: VERSION,
      operations,
      lastAcknowledgedSequence: 0,
      lastAcknowledgedOperationId: null
    };
  }
  function normalizeEnvelope(row) {
    if (!isRecord(row)) throw fail('A POS outbox row is required.');
    if (Number(row.outboxSchemaVersion || 0) !== VERSION) return wrapLegacyQueueRow(row);
    const localOrderId = String(row.localOrderId || '').trim();
    const syncOrderId = String(row.syncOrderId || '').trim();
    if (!localOrderId || !UUID_RE.test(syncOrderId) || String(row.orderSource || '').trim().toUpperCase() !== 'POS') {
      throw fail('The POS outbox row identity is invalid.', 'POS_OUTBOX_ORDER_IDENTITY_INVALID');
    }
    if (!Array.isArray(row.operations)) {
      throw fail('A versioned POS outbox must contain its operations array.', 'POS_OUTBOX_ENVELOPE_INVALID');
    }
    if (row.lastAcknowledgedSequence === undefined || row.lastAcknowledgedSequence === null) {
      throw fail('The POS outbox acknowledged sequence is required.', 'POS_OUTBOX_SEQUENCE_INVALID');
    }
    const lastAcknowledgedSequence = Number(row.lastAcknowledgedSequence);
    if (!Number.isSafeInteger(lastAcknowledgedSequence) || lastAcknowledgedSequence < 0) {
      throw fail('The POS outbox acknowledged sequence is invalid.', 'POS_OUTBOX_SEQUENCE_INVALID');
    }
    const lastAcknowledgedOperationId = row.lastAcknowledgedOperationId == null
      ? null : String(row.lastAcknowledgedOperationId);
    if ((lastAcknowledgedSequence === 0 && lastAcknowledgedOperationId !== null) ||
        (lastAcknowledgedSequence > 0 && !UUID_RE.test(lastAcknowledgedOperationId || ''))) {
      throw fail('The POS outbox acknowledgement watermark is inconsistent.', 'POS_OUTBOX_SEQUENCE_INVALID');
    }
    const operations = row.operations.map(createOperation);
    let expectedSequence = lastAcknowledgedSequence + 1;
    const seenIds = new Set();
    for (const operation of operations) {
      if (operation.localOrderId !== localOrderId || operation.syncOrderId !== syncOrderId) {
        throw fail('An operation is attached to a different local order.', 'POS_OUTBOX_ORDER_IDENTITY_MISMATCH');
      }
      if (operation.sequence !== expectedSequence++) {
        throw fail('The POS outbox operation sequence contains a gap or reordering.', 'POS_OUTBOX_SEQUENCE_INVALID');
      }
      if (seenIds.has(operation.operationId) || operation.operationId === lastAcknowledgedOperationId) {
        throw fail('A POS operation ID appears more than once in the outbox history.', 'POS_OUTBOX_DUPLICATE_OPERATION');
      }
      seenIds.add(operation.operationId);
    }
    return {
      ...clone(row),
      outboxSchemaVersion: VERSION,
      operations,
      lastAcknowledgedSequence,
      lastAcknowledgedOperationId
    };
  }
  function appendOperation(row, input) {
    const envelope = normalizeEnvelope(row);
    const operation = createOperation({
      ...input,
      localOrderId: envelope.localOrderId,
      syncOrderId: envelope.syncOrderId,
      sequence: envelope.lastAcknowledgedSequence + envelope.operations.length + 1,
      state: 'pending', attempts: 0, nextAttemptAt: 0
    });
    if (envelope.operations.some(item => item.operationId === operation.operationId) ||
        envelope.lastAcknowledgedOperationId === operation.operationId) {
      throw fail('The POS operation ID has already been used for this order.', 'POS_OUTBOX_DUPLICATE_OPERATION');
    }
    return { ...envelope, operations: [...envelope.operations, operation] };
  }
  function updateOperation(row, operationId, changes) {
    const envelope = normalizeEnvelope(row);
    if (!isRecord(changes) || !STATES.includes(String(changes.state || ''))) {
      throw fail('A valid POS operation state update is required.', 'POS_OUTBOX_STATE_INVALID');
    }
    const index = envelope.operations.findIndex(item => item.operationId === String(operationId || ''));
    if (index < 0) throw fail('The POS operation was not found.', 'POS_OUTBOX_OPERATION_NOT_FOUND');
    const current = envelope.operations[index];
    const next = createOperation({
      ...current,
      state: changes.state,
      attempts: changes.attempts ?? current.attempts,
      nextAttemptAt: changes.nextAttemptAt ?? current.nextAttemptAt,
      lastAttemptAt: changes.lastAttemptAt ?? current.lastAttemptAt,
      lastError: changes.lastError ?? current.lastError,
      request: current.request,
      requestFingerprint: current.requestFingerprint
    });
    const operations = envelope.operations.slice();
    operations[index] = next;
    return { ...envelope, operations };
  }
  function attachRequest(row, operationId, request) {
    const envelope = normalizeEnvelope(row);
    const first = envelope.operations[0];
    if (!first) throw fail('There is no pending POS operation to prepare.', 'POS_OUTBOX_OPERATION_NOT_FOUND');
    if (first.state === 'needs_review' || String(operationId || '') !== first.operationId) {
      throw fail('Only the first non-review POS operation can be prepared for dispatch.', 'POS_OUTBOX_REQUEST_NOT_HEAD');
    }
    const prepared = createOperation({ ...first, request });
    if (first.request) {
      if (first.requestFingerprint !== prepared.requestFingerprint ||
          !sameOperationPayload(first.request, prepared.request)) {
        throw fail('A prepared POS request cannot be replaced under the same operation ID.', 'POS_OUTBOX_REQUEST_CONFLICT');
      }
      return envelope;
    }
    return { ...envelope, operations: [prepared, ...envelope.operations.slice(1)] };
  }
  function selectNextOperation(row) {
    const envelope = normalizeEnvelope(row);
    const first = envelope.operations[0];
    if (!first || first.state === 'needs_review' || !first.request ||
        !first.requestFingerprint || first.requestFingerprint !== stableStringify(first.request)) return null;
    return clone(first);
  }
  function acknowledgeOperation(row, acknowledgement) {
    const envelope = normalizeEnvelope(row);
    if (!isRecord(acknowledgement)) throw fail('A POS operation acknowledgement is required.');
    const first = envelope.operations[0];
    if (!first) throw fail('There is no pending POS operation to acknowledge.', 'POS_OUTBOX_OPERATION_NOT_FOUND');
    if (first.state === 'needs_review' ||
        String(acknowledgement.operationId || '') !== first.operationId ||
        Number(acknowledgement.sequence) !== first.sequence ||
        String(acknowledgement.localOrderId || '') !== first.localOrderId ||
        String(acknowledgement.syncOrderId || '') !== first.syncOrderId ||
        (first.targetRevision !== null && Number(acknowledgement.localRevision) !== first.targetRevision)) {
      throw fail('Production acknowledged a different POS operation. Keep the operation queued for Manager review.', 'POS_OUTBOX_ACK_MISMATCH');
    }
    if (!first.request || !first.requestFingerprint ||
        first.requestFingerprint !== stableStringify(first.request)) {
      throw fail('An operation cannot be acknowledged until its exact HTTP request was durably prepared.', 'POS_OUTBOX_ACK_UNPREPARED');
    }
    return {
      ...envelope,
      operations: envelope.operations.slice(1),
      lastAcknowledgedSequence: first.sequence,
      lastAcknowledgedOperationId: first.operationId
    };
  }
  function sameOperationPayload(left, right) {
    if (!isRecord(left) || !isRecord(right)) return false;
    return stableStringify(left) === stableStringify(right);
  }

  return Object.freeze({
    VERSION, UUID_RE, KINDS, STATES,
    stableStringify, createOperation, wrapLegacyQueueRow, normalizeEnvelope,
    appendOperation, updateOperation, attachRequest, selectNextOperation, acknowledgeOperation, sameOperationPayload
  });
});
