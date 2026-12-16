const assert = require('node:assert/strict');
const test = require('node:test');
const Outbox = require('../order-outbox.js');

const SYNC_ID = '91000000-0000-4000-8000-000000000001';
const LOCAL_ID = 'LOCAL-20261213-ORDER-001';
const CREATE_ID = SYNC_ID;
const APPEND_1 = '92000000-0000-4000-8000-000000000001';
const APPEND_2 = '92000000-0000-4000-8000-000000000002';
const PAYMENT_ID = '93000000-0000-4000-8000-000000000001';

function legacyOrder(overrides = {}) {
  return {
    orderSource: 'POS',
    localOrderId: LOCAL_ID,
    syncOrderId: SYNC_ID,
    localRevision: 1,
    fulfillmentType: 'Takeaway',
    checkoutPending: false,
    status: 'Pending',
    syncStatus: 'pending',
    syncAttempts: 0,
    lastSyncError: '',
    nextSyncAt: 0,
    createdAt: '2026-12-13T07:00:00.000Z',
    receiptConfirmedAt: '2026-12-13T07:01:00.000Z',
    catalogPublicationId: 'publication-47',
    catalogVersion: 47,
    total: 599,
    items: [{ productId: 'product-1', variantId: 'variant-1', quantity: 1, price: 599 }],
    ...overrides
  };
}

function append(requestId, baseServerRevision, localRevision, suffix) {
  return {
    requestId,
    baseServerRevision,
    localRevision,
    items: [{ productId: 'product-' + suffix, variantId: 'variant-' + suffix, quantity: 1 }],
    fullItems: [
      { productId: 'product-existing', variantId: 'variant-existing', quantity: 1 },
      { productId: 'product-' + suffix, variantId: 'variant-' + suffix, quantity: 1 }
    ],
    fullOrderSnapshot: { localRevision, items: [{ productId: 'product-' + suffix }] },
    createdAt: '2026-12-13T07:0' + suffix + ':00.000Z'
  };
}

function linkedDineIn(overrides = {}) {
  return legacyOrder({
    fulfillmentType: 'dine-in',
    checkoutPending: false,
    serverOrderId: '94000000-0000-4000-8000-000000000001',
    serverLocalOrderId: SYNC_ID,
    serverLocalRevision: 5,
    localRevision: 5,
    tableId: 'table-4',
    tableNumber: 'Table 4',
    pendingDineInAppends: undefined,
    pendingPayment: undefined,
    ...overrides
  });
}

test('canonical JSON fingerprints ignore object key order but preserve array order', () => {
  assert.equal(
    Outbox.stableStringify({ z: 1, a: { y: 2, x: 3 } }),
    Outbox.stableStringify({ a: { x: 3, y: 2 }, z: 1 })
  );
  assert.notEqual(
    Outbox.stableStringify([{ id: 1 }, { id: 2 }]),
    Outbox.stableStringify([{ id: 2 }, { id: 1 }])
  );
});

test('createOperation validates identity, kind, sequence and immutable payload fingerprint', () => {
  const operation = Outbox.createOperation({
    operationId: CREATE_ID,
    localOrderId: LOCAL_ID,
    syncOrderId: SYNC_ID,
    sequence: 1,
    kind: 'create_order',
    baseRevision: null,
    targetRevision: 1,
    payload: { order: { total: 599, items: [{ id: 'p1' }] } }
  });
  assert.equal(operation.payloadFingerprint, Outbox.stableStringify(operation.payload));
  assert.equal(operation.state, 'pending');
  assert.equal(operation.createdAt, null, 'pure helper does not synthesize a timestamp');
  assert.equal(operation.attempts, 0);
  assert.throws(() => Outbox.createOperation({ ...operation, operationId: 'not-a-uuid' }), { code: 'POS_OUTBOX_OPERATION_ID_INVALID' });
  assert.throws(() => Outbox.createOperation({ ...operation, kind: 'replace_order' }), { code: 'POS_OUTBOX_OPERATION_KIND_INVALID' });
  assert.throws(() => Outbox.createOperation({ ...operation, sequence: 0 }), { code: 'POS_OUTBOX_SEQUENCE_INVALID' });
  assert.throws(() => Outbox.createOperation({ ...operation, payload: { order: { total: 600 } } }), { code: 'POS_OUTBOX_PAYLOAD_CONFLICT' });
});

test('legacy Takeaway queue snapshot wraps as a create operation with the existing order ID', () => {
  const row = legacyOrder({ fulfillmentType: 'Takeaway' });
  const envelope = Outbox.wrapLegacyQueueRow(row);
  assert.equal(envelope.outboxSchemaVersion, 1);
  assert.equal(envelope.operations.length, 1);
  const operation = envelope.operations[0];
  assert.equal(operation.operationId, SYNC_ID);
  assert.equal(operation.syncOrderId, SYNC_ID);
  assert.equal(operation.localOrderId, LOCAL_ID);
  assert.equal(operation.kind, 'create_order');
  assert.equal(operation.sequence, 1);
  assert.equal(operation.targetRevision, 1);
  assert.equal(operation.payload.order.total, 599);
  assert.equal(operation.payload.order.items[0].productId, 'product-1');
  assert.equal(operation.payloadFingerprint, Outbox.stableStringify(operation.payload));
});


test('unlinked Delivery create cannot contain cashier collection payment before Rider Delivered', () => {
  const delivery = legacyOrder({
    fulfillmentType: 'Delivery',
    pendingPayment: { requestId: PAYMENT_ID, amount: 599, method: 'cash' }
  });
  assert.throws(() => Outbox.wrapLegacyQueueRow(delivery), {
    code: 'POS_OUTBOX_DELIVERY_CREATE_PAYMENT_FORBIDDEN'
  });
});

test('legacy converter rejects unknown fulfillment types instead of guessing an order contract', () => {
  assert.throws(() => Outbox.wrapLegacyQueueRow(legacyOrder({ fulfillmentType: 'shipping' })), {
    code: 'POS_OUTBOX_FULFILLMENT_INVALID'
  });
});

test('legacy Takeaway and Delivery drafts cannot be promoted into create operations', () => {
  assert.throws(() => Outbox.wrapLegacyQueueRow(legacyOrder({ checkoutPending: true })), {
    code: 'POS_OUTBOX_UNCONFIRMED_CREATE'
  });
  assert.throws(() => Outbox.wrapLegacyQueueRow(legacyOrder({ status: 'Cancelled' })), {
    code: 'POS_OUTBOX_UNCONFIRMED_CREATE'
  });
  assert.throws(() => Outbox.wrapLegacyQueueRow(legacyOrder({ syncStatus: 'needs_review' })), {
    code: 'POS_OUTBOX_UNCONFIRMED_CREATE'
  });
});

test('create operation payload excludes mutable queue metadata and duplicates pending payment', () => {
  const row = legacyOrder({
    syncAttempts: 3,
    lastSyncError: '',
    nextSyncAt: 1234,
    lastSyncAttemptAt: '2026-12-13T07:03:00.000Z',
    pendingPayment: { requestId: PAYMENT_ID, amount: 599, method: 'cash' }
  });
  const operation = Outbox.wrapLegacyQueueRow(row).operations[0];
  assert.equal(operation.payload.order.syncStatus, undefined);
  assert.equal(operation.payload.order.syncAttempts, undefined);
  assert.equal(operation.payload.order.lastSyncError, undefined);
  assert.equal(operation.payload.order.pendingPayment, undefined);
  assert.deepEqual(operation.payload.payment, {
    request_id: PAYMENT_ID, amount: 599, payment_method: 'cash'
  });
});

test('legacy Delivery receipt create preserves the stable identity and receipt snapshot', () => {
  const row = legacyOrder({
    fulfillmentType: 'Delivery',
    deliveryAreaId: 'area-1',
    deliveryFee: 100,
    total: 699,
    items: [{ productId: 'product-1', variantId: 'variant-1', quantity: 1, price: 599 }]
  });
  const envelope = Outbox.wrapLegacyQueueRow(row);
  assert.equal(envelope.operations.length, 1);
  assert.equal(envelope.operations[0].kind, 'create_order');
  assert.equal(envelope.operations[0].operationId, SYNC_ID);
  assert.equal(envelope.operations[0].payload.order.deliveryAreaId, 'area-1');
  assert.equal(envelope.operations[0].payload.order.deliveryFee, 100);
  assert.equal(envelope.operations[0].payload.order.total, 699);
});

test('legacy Dine-in append conversion preserves every existing request ID, revision and snapshot', () => {
  const row = linkedDineIn({
    localRevision: 7,
    serverLocalRevision: 5,
    pendingDineInAppends: [
      append(APPEND_1, 5, 6, 1),
      append(APPEND_2, 6, 7, 2)
    ]
  });
  const envelope = Outbox.wrapLegacyQueueRow(row);
  assert.deepEqual(envelope.operations.map(op => op.kind), ['dinein_append', 'dinein_append']);
  assert.deepEqual(envelope.operations.map(op => op.operationId), [APPEND_1, APPEND_2]);
  assert.deepEqual(envelope.operations.map(op => op.sequence), [1, 2]);
  assert.deepEqual(envelope.operations.map(op => op.baseRevision), [5, 6]);
  assert.deepEqual(envelope.operations.map(op => op.targetRevision), [6, 7]);
  assert.deepEqual(envelope.operations[0].payload.items, row.pendingDineInAppends[0].items);
  assert.deepEqual(envelope.operations[1].payload.fullOrderSnapshot, row.pendingDineInAppends[1].fullOrderSnapshot);
});


test('legacy Dine-in append conversion rejects revision gaps and a stale local revision', () => {
  const base = linkedDineIn({
    localRevision: 7,
    serverLocalRevision: 5,
    pendingDineInAppends: [
      append(APPEND_1, 5, 6, 1),
      append(APPEND_2, 8, 9, 2)
    ]
  });
  assert.throws(() => Outbox.wrapLegacyQueueRow(base), {
    code: 'POS_OUTBOX_LEGACY_APPEND_REVISION_CONFLICT'
  });
  assert.throws(() => Outbox.wrapLegacyQueueRow({
    ...base,
    pendingDineInAppends: [append(APPEND_1, 5, 6, 1)],
    localRevision: 7
  }), { code: 'POS_OUTBOX_LEGACY_APPEND_REVISION_CONFLICT' });
});

test('operation kinds enforce their content-revision semantics', () => {
  const base = {
    operationId: APPEND_1, localOrderId: LOCAL_ID, syncOrderId: SYNC_ID,
    sequence: 1, payload: { payment: { request_id: PAYMENT_ID } }
  };
  assert.throws(() => Outbox.createOperation({
    ...base, kind: 'create_order', baseRevision: 1, targetRevision: 2
  }), { code: 'POS_OUTBOX_REVISION_INVALID' });
  assert.throws(() => Outbox.createOperation({
    ...base, kind: 'dinein_append', baseRevision: 2, targetRevision: 2
  }), { code: 'POS_OUTBOX_REVISION_INVALID' });
  assert.throws(() => Outbox.createOperation({
    ...base, kind: 'dinein_settle', baseRevision: 2, targetRevision: 3
  }), { code: 'POS_OUTBOX_REVISION_INVALID' });
  assert.throws(() => Outbox.createOperation({
    ...base, kind: 'delivery_collect', baseRevision: 2, targetRevision: 2
  }), { code: 'POS_OUTBOX_REVISION_INVALID' });
});

test('legacy Dine-in payment-only intent becomes a settlement operation at the saved revision', () => {
  const row = linkedDineIn({
    pendingPayment: { requestId: PAYMENT_ID, amount: 599, method: 'cash', createdAt: '2026-12-13T07:04:00.000Z' },
    localDineInClosedPendingSync: true,
    localDineInPaidAmount: 599
  });
  const envelope = Outbox.wrapLegacyQueueRow(row);
  assert.equal(envelope.operations.length, 1);
  const operation = envelope.operations[0];
  assert.equal(operation.kind, 'dinein_settle');
  assert.equal(operation.operationId, PAYMENT_ID);
  assert.equal(operation.baseRevision, 5);
  assert.equal(operation.targetRevision, 5);
  assert.deepEqual(operation.payload.payment, {
    request_id: PAYMENT_ID, amount: 599, payment_method: 'cash'
  });
  assert.equal(operation.payload.orderId, row.serverOrderId);
});

test('legacy append-plus-payment remains one final append operation and preserves payment identity', () => {
  const row = linkedDineIn({
    localRevision: 6,
    serverLocalRevision: 5,
    pendingDineInAppends: [append(APPEND_1, 5, 6, 1)],
    pendingPayment: { requestId: PAYMENT_ID, amount: 799, method: 'bank' }
  });
  const envelope = Outbox.wrapLegacyQueueRow(row);
  assert.equal(envelope.operations.length, 1);
  const operation = envelope.operations[0];
  assert.equal(operation.kind, 'dinein_append');
  assert.equal(operation.operationId, APPEND_1);
  assert.deepEqual(operation.payload.payment, {
    request_id: PAYMENT_ID, amount: 799, payment_method: 'bank'
  });
});


test('Dine-in settlement refuses a missing server revision and malformed payment identity', () => {
  assert.throws(() => Outbox.wrapLegacyQueueRow(linkedDineIn({
    serverLocalRevision: null,
    pendingPayment: { requestId: PAYMENT_ID, amount: 599, method: 'cash' }
  })), { code: 'POS_OUTBOX_REVISION_INVALID' });
  assert.throws(() => Outbox.wrapLegacyQueueRow(linkedDineIn({
    pendingPayment: { requestId: 'not-a-uuid', amount: 599, method: 'cash' }
  })), { code: 'POS_OUTBOX_PAYMENT_ID_INVALID' });
  assert.throws(() => Outbox.wrapLegacyQueueRow(linkedDineIn({
    pendingPayment: { requestId: PAYMENT_ID, amount: 0, method: 'cash' }
  })), { code: 'POS_OUTBOX_PAYMENT_AMOUNT_INVALID' });
});

test('Delivery collection cannot be sequenced before Rider Delivered', () => {
  const row = legacyOrder({
    fulfillmentType: 'Delivery',
    serverOrderId: '94000000-0000-4000-8000-000000000006',
    serverLocalRevision: 3,
    localRevision: 3,
    status: 'Preparing',
    pendingPayment: { requestId: PAYMENT_ID, amount: 699, method: 'cash' }
  });
  assert.throws(() => Outbox.wrapLegacyQueueRow(row), {
    code: 'POS_OUTBOX_DELIVERY_NOT_DELIVERED'
  });
});

test('legacy Delivery collection remains a Delivery-only operation after server order exists', () => {
  const row = legacyOrder({
    fulfillmentType: 'Delivery',
    serverOrderId: '94000000-0000-4000-8000-000000000002',
    serverLocalRevision: 3,
    localRevision: 3,
    status: 'Delivered',
    paymentStatus: 'Paid',
    pendingPayment: { requestId: PAYMENT_ID, amount: 699, method: 'cash' }
  });
  const envelope = Outbox.wrapLegacyQueueRow(row);
  assert.equal(envelope.operations.length, 1);
  assert.equal(envelope.operations[0].kind, 'delivery_collect');
  assert.equal(envelope.operations[0].operationId, PAYMENT_ID);
  assert.deepEqual(envelope.operations[0].payload.payment, {
    request_id: PAYMENT_ID, amount: 699, payment_method: 'cash'
  });
});

test('appendOperation assigns the next per-order sequence and rejects duplicate operation IDs', () => {
  let envelope = Outbox.wrapLegacyQueueRow(legacyOrder());
  envelope = Outbox.appendOperation(envelope, {
    operationId: APPEND_1,
    kind: 'status_command',
    baseRevision: 1,
    targetRevision: 2,
    payload: { command: 'accepted' }
  });
  assert.equal(envelope.operations.length, 2);
  assert.equal(envelope.operations[1].sequence, 2);
  assert.throws(() => Outbox.appendOperation(envelope, {
    operationId: APPEND_1, kind: 'status_command',
    baseRevision: 2, targetRevision: 3, payload: { command: 'ready' }
  }), { code: 'POS_OUTBOX_DUPLICATE_OPERATION' });
});

test('updateOperation changes retry metadata without changing operation payload or fingerprint', () => {
  const envelope = Outbox.wrapLegacyQueueRow(legacyOrder());
  const original = envelope.operations[0];
  const updated = Outbox.updateOperation(envelope, original.operationId, {
    state: 'failed', attempts: 2, nextAttemptAt: 123456789,
    lastAttemptAt: '2026-12-13T07:05:00.000Z', lastError: 'temporary network failure'
  });
  assert.equal(updated.operations[0].state, 'failed');
  assert.equal(updated.operations[0].attempts, 2);
  assert.equal(updated.operations[0].nextAttemptAt, 123456789);
  assert.equal(updated.operations[0].payloadFingerprint, original.payloadFingerprint);
  assert.deepEqual(updated.operations[0].payload, original.payload);
});

test('selectNextOperation never skips the first operation for a later sequence', () => {
  const row = legacyOrder({
    fulfillmentType: 'dine-in',
    checkoutPending: false,
    serverOrderId: '94000000-0000-4000-8000-000000000003',
    serverLocalRevision: 5,
    localRevision: 7,
    pendingDineInAppends: [append(APPEND_1, 5, 6, 1), append(APPEND_2, 6, 7, 2)]
  });
  const envelope = Outbox.wrapLegacyQueueRow(row);
  assert.equal(Outbox.selectNextOperation(envelope), null,
    'a legacy operation is not dispatchable until its exact V3 request has been frozen');
  const prepared = Outbox.attachRequest(envelope, APPEND_1, {
    endpoint: 'flame-chick-order-api',
    method: 'POST',
    query: null,
    body: {
      action: 'sync_pos_order',
      local_order_id: SYNC_ID,
      local_revision: 6,
      fulfillment_type: 'dine_in',
      items: [{ kind: 'product', quantity: 1 }],
      amendment_mode: 'append',
      base_server_revision: 5,
      amendment_request_id: APPEND_1,
      full_order_items: [{ kind: 'product', quantity: 2 }]
    }
  });
  assert.equal(Outbox.selectNextOperation(prepared).operationId, APPEND_1);
  const failed = Outbox.updateOperation(prepared, APPEND_1, { state: 'failed', attempts: 1 });
  assert.deepEqual(failed.operations[0].request, prepared.operations[0].request,
    'retry-state updates must preserve the exact frozen request');
  assert.equal(failed.operations[0].requestFingerprint, prepared.operations[0].requestFingerprint,
    'retry-state updates must preserve the frozen request fingerprint');
  assert.equal(Outbox.selectNextOperation(failed).operationId, APPEND_1, 'a retry can only retry the prepared first operation');
  const review = Outbox.updateOperation(failed, APPEND_1, { state: 'needs_review', attempts: 1 });
  assert.equal(Outbox.selectNextOperation(review), null, 'Manager Review blocks the later operation');
});

test('acknowledgeOperation removes only the exact first operation and advances its sequence', () => {
  const row = legacyOrder({
    fulfillmentType: 'dine-in',
    checkoutPending: false,
    serverOrderId: '94000000-0000-4000-8000-000000000004',
    serverLocalRevision: 5,
    localRevision: 7,
    pendingDineInAppends: [append(APPEND_1, 5, 6, 1), append(APPEND_2, 6, 7, 2)]
  });
  const legacyEnvelope = Outbox.wrapLegacyQueueRow(row);
  const unpreparedFirst = legacyEnvelope.operations[0];
  const ack = {
    operationId: unpreparedFirst.operationId,
    sequence: unpreparedFirst.sequence,
    localOrderId: unpreparedFirst.localOrderId,
    syncOrderId: unpreparedFirst.syncOrderId,
    localRevision: unpreparedFirst.targetRevision
  };
  assert.throws(() => Outbox.acknowledgeOperation(legacyEnvelope, ack), {
    code: 'POS_OUTBOX_ACK_UNPREPARED'
  });
  const envelope = Outbox.attachRequest(legacyEnvelope, APPEND_1, {
    endpoint: 'flame-chick-order-api',
    method: 'POST',
    query: null,
    body: {
      action: 'sync_pos_order',
      local_order_id: SYNC_ID,
      local_revision: 6,
      fulfillment_type: 'dine_in',
      items: [{ kind: 'product', quantity: 1 }],
      amendment_mode: 'append',
      base_server_revision: 5,
      amendment_request_id: APPEND_1,
      full_order_items: [{ kind: 'product', quantity: 2 }]
    }
  });
  const first = envelope.operations[0];
  const ackPrepared = {
    operationId: first.operationId,
    sequence: first.sequence,
    localOrderId: first.localOrderId,
    syncOrderId: first.syncOrderId,
    localRevision: first.targetRevision
  };
  assert.throws(() => Outbox.acknowledgeOperation(envelope, { ...ackPrepared, operationId: APPEND_2 }), { code: 'POS_OUTBOX_ACK_MISMATCH' });
  const acknowledged = Outbox.acknowledgeOperation(envelope, ackPrepared);
  assert.equal(acknowledged.operations.length, 1);
  assert.equal(acknowledged.operations[0].operationId, APPEND_2);
  assert.equal(acknowledged.lastAcknowledgedSequence, 1);
  assert.equal(acknowledged.lastAcknowledgedOperationId, APPEND_1);
  assert.throws(() => Outbox.acknowledgeOperation(acknowledged, { ...ackPrepared, sequence: 1 }), { code: 'POS_OUTBOX_ACK_MISMATCH' });
});

test('normalizeEnvelope rejects sequence gaps and cross-order operation attachment', () => {
  const envelope = Outbox.wrapLegacyQueueRow(legacyOrder({
    fulfillmentType: 'dine-in',
    serverOrderId: '94000000-0000-4000-8000-000000000005',
    serverLocalRevision: 5,
    localRevision: 6,
    pendingDineInAppends: [append(APPEND_1, 5, 6, 1)]
  }));
  assert.throws(() => Outbox.normalizeEnvelope({
    ...envelope,
    operations: [{ ...envelope.operations[0], sequence: 2 }]
  }), { code: 'POS_OUTBOX_SEQUENCE_INVALID' });
  assert.throws(() => Outbox.normalizeEnvelope({
    ...envelope,
    operations: [{ ...envelope.operations[0], localOrderId: 'OTHER-ORDER' }]
  }), { code: 'POS_OUTBOX_ORDER_IDENTITY_MISMATCH' });
});

test('sameOperationPayload compares semantic JSON rather than key insertion order', () => {
  assert.equal(Outbox.sameOperationPayload({ amount: 10, method: 'cash' }, { method: 'cash', amount: 10 }), true);
  assert.equal(Outbox.sameOperationPayload({ amount: 10 }, { amount: 11 }), false);
});

test('create request descriptor freezes the exact Order API V3 body and remains immutable', () => {
  const envelope = Outbox.wrapLegacyQueueRow(legacyOrder());
  const request = {
    endpoint: 'flame-chick-order-api',
    method: 'POST',
    query: null,
    body: {
      action: 'sync_pos_order',
      local_order_id: SYNC_ID,
      local_revision: 1,
      publication_id: 'publication-47',
      version_id: 'version-47',
      fulfillment_type: 'pickup',
      customer: { name: 'POS customer', phone: null },
      notes: '',
      items: [{ kind: 'product', product_id: 'product-1', product_variant_id: 'variant-1', quantity: 1, modifiers: [] }]
    }
  };
  const prepared = Outbox.attachRequest(envelope, SYNC_ID, request);
  const operation = Outbox.selectNextOperation(prepared);
  assert.equal(operation.request.endpoint, 'flame-chick-order-api');
  assert.equal(operation.request.method, 'POST');
  assert.equal(operation.request.query, null);
  assert.deepEqual(operation.request.body, request.body);
  assert.equal(operation.requestFingerprint, Outbox.stableStringify(operation.request));
  request.body.notes = 'mutated after attach';
  assert.equal(operation.request.body.notes, '', 'the outbox owns a cloned immutable request body');
  assert.deepEqual(Outbox.attachRequest(prepared, SYNC_ID, operation.request), prepared,
    'repeating the exact prepared request is idempotent');
  assert.throws(() => Outbox.attachRequest(prepared, SYNC_ID, {
    ...operation.request,
    body: { ...operation.request.body, notes: 'different request' }
  }), { code: 'POS_OUTBOX_REQUEST_CONFLICT' });
});

test('frozen request descriptor rejects route drift, query parameters and credentials', () => {
  const envelope = Outbox.wrapLegacyQueueRow(legacyOrder());
  const valid = {
    endpoint: 'flame-chick-order-api',
    method: 'POST',
    query: null,
    body: {
      action: 'sync_pos_order', local_order_id: SYNC_ID, local_revision: 1,
      publication_id: 'publication-47', version_id: 'version-47',
      fulfillment_type: 'pickup', customer: { name: 'POS customer', phone: null },
      notes: '', items: [{ kind: 'product', quantity: 1 }]
    }
  };
  assert.throws(() => Outbox.attachRequest(envelope, SYNC_ID, { ...valid, endpoint: 'flame-chick-delivery-api' }), {
    code: 'POS_OUTBOX_REQUEST_INVALID'
  });
  assert.throws(() => Outbox.attachRequest(envelope, SYNC_ID, { ...valid, query: { action: 'sync_pos_order' } }), {
    code: 'POS_OUTBOX_REQUEST_INVALID'
  });
  assert.throws(() => Outbox.attachRequest(envelope, SYNC_ID, { ...valid, headers: { Authorization: 'Bearer secret' } }), {
    code: 'POS_OUTBOX_REQUEST_INVALID'
  });
  assert.throws(() => Outbox.attachRequest(envelope, SYNC_ID, {
    ...valid, body: { ...valid.body, local_revision: 2 }
  }), { code: 'POS_OUTBOX_REQUEST_MISMATCH' });
});

test('Dine-in append-plus-payment request preserves exact append and payment identities', () => {
  const row = linkedDineIn({
    localRevision: 6,
    serverLocalRevision: 5,
    pendingDineInAppends: [append(APPEND_1, 5, 6, 1)],
    pendingPayment: { requestId: PAYMENT_ID, amount: 799, method: 'bank' }
  });
  const envelope = Outbox.wrapLegacyQueueRow(row);
  const prepared = Outbox.attachRequest(envelope, APPEND_1, {
    endpoint: 'flame-chick-order-api',
    method: 'POST',
    query: null,
    body: {
      action: 'sync_pos_order',
      local_order_id: SYNC_ID,
      local_revision: 6,
      fulfillment_type: 'dine_in',
      items: [{ kind: 'product', quantity: 1 }],
      amendment_mode: 'append',
      base_server_revision: 5,
      amendment_request_id: APPEND_1,
      full_order_items: [{ kind: 'product', quantity: 2 }],
      payment: { request_id: PAYMENT_ID, amount: 799, payment_method: 'bank' }
    }
  });
  const operation = Outbox.selectNextOperation(prepared);
  assert.equal(operation.operationId, APPEND_1);
  assert.equal(operation.request.body.amendment_request_id, APPEND_1);
  assert.deepEqual(operation.request.body.payment, {
    request_id: PAYMENT_ID, amount: 799, payment_method: 'bank'
  });
});

test('Dine-in payment-only request must preserve the dedicated settlement route and payment identity', () => {
  const row = linkedDineIn({
    pendingPayment: { requestId: PAYMENT_ID, amount: 599, method: 'cash' }
  });
  const envelope = Outbox.wrapLegacyQueueRow(row);
  const request = {
    endpoint: 'flame-chick-order-api',
    method: 'POST',
    query: null,
    body: {
      action: 'settle_dinein_payment',
      order_id: row.serverOrderId,
      local_order_id: SYNC_ID,
      local_revision: 5,
      request_id: PAYMENT_ID,
      amount: 599,
      payment_method: 'cash'
    }
  };
  const prepared = Outbox.attachRequest(envelope, PAYMENT_ID, request);
  assert.equal(Outbox.selectNextOperation(prepared).request.body.action, 'settle_dinein_payment');
  assert.throws(() => Outbox.attachRequest(envelope, PAYMENT_ID, {
    ...request, body: { ...request.body, local_revision: 4 }
  }), { code: 'POS_OUTBOX_REQUEST_MISMATCH' });
});

test('Delivery collection has an exact frozen route while undefined status commands remain blocked', () => {
  const delivery = legacyOrder({
    fulfillmentType: 'Delivery',
    serverOrderId: '94000000-0000-4000-8000-000000000008',
    status: 'Delivered',
    pendingPayment: { requestId: PAYMENT_ID, amount: 699, method: 'cash' }
  });
  const envelope = Outbox.wrapLegacyQueueRow(delivery);
  const operation = envelope.operations[0];
  assert.equal(operation.kind, 'delivery_collect');
  assert.equal(operation.operationId, PAYMENT_ID);
  assert.equal(operation.baseRevision, null);
  assert.equal(operation.targetRevision, null);
  const frozen = Outbox.attachRequest(envelope, PAYMENT_ID, {
    endpoint: 'flame-chick-order-api', method: 'POST', query: null,
    body: {
      action: 'collect_payment',
      order_id: delivery.serverOrderId,
      amount: 699,
      payment_method: 'cash',
      request_id: PAYMENT_ID
    }
  });
  assert.equal(Outbox.selectNextOperation(frozen).request.body.request_id, PAYMENT_ID);
  assert.throws(() => Outbox.attachRequest(envelope, PAYMENT_ID, {
    endpoint: 'flame-chick-order-api', method: 'POST', query: null,
    body: {
      action: 'collect_payment',
      order_id: delivery.serverOrderId,
      amount: 700,
      payment_method: 'cash',
      request_id: PAYMENT_ID
    }
  }), { code: 'POS_OUTBOX_REQUEST_MISMATCH' });

  const status = Outbox.createOperation({
    operationId: '95000000-0000-4000-8000-000000000008',
    localOrderId: delivery.localOrderId,
    syncOrderId: delivery.syncOrderId,
    sequence: 2,
    kind: 'status_command',
    baseRevision: null,
    targetRevision: null,
    payload: { orderId: delivery.serverOrderId, status: 'cancelled' }
  });
  const withStatus = Outbox.appendOperation(frozen, status);
  assert.throws(() => Outbox.attachRequest(withStatus, status.operationId, {
    endpoint: 'flame-chick-order-api', method: 'POST', query: null,
    body: { action: 'cancel', order_id: delivery.serverOrderId }
  }), { code: 'POS_OUTBOX_OPERATION_ROUTE_UNDEFINED' });
});

