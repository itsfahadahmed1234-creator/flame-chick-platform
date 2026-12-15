const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const Outbox = require('../order-outbox.js');
const Dispatch = require('../order-outbox-dispatch.js');
const SyncV3 = require('../sync-v3.js');
const SyncCoordinator = require('../sync-coordinator.js');

const SYNC_ID = 'a3000000-0000-4000-8000-000000000001';
const LOCAL_ID = 'LOCAL-TAKEAWAY-OUTBOX-001';
const PAYMENT_ID = 'a4000000-0000-4000-8000-000000000001';
const ORDER_ID = 'a5000000-0000-4000-8000-000000000001';
const PAYMENT_LEDGER_ID = 'a6000000-0000-4000-8000-000000000001';

function legacyTakeaway(overrides = {}) {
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
    lastSyncAttemptAt: '',
    createdAt: '2026-12-15T08:00:00.000Z',
    receiptConfirmedAt: '2026-12-15T08:01:00.000Z',
    catalogPublicationId: 'publication-47',
    catalogVersion: 47,
    customerName: 'Takeaway Customer',
    phone: '03001234567',
    notes: '',
    total: 599,
    items: [{ productId: 'product-1', variantId: 'variant-1', quantity: 1, modifiers: [] }],
    ...overrides
  };
}

function buildPayload(order) {
  const payload = {
    action: 'sync_pos_order',
    local_order_id: order.syncOrderId,
    local_revision: order.localRevision,
    publication_id: order.catalogPublicationId,
    version_id: 'version-47',
    fulfillment_type: 'pickup',
    customer: { name: order.customerName, phone: order.phone || null },
    notes: order.notes || '',
    items: (order.items || []).map(line => ({
      kind: 'product',
      product_id: line.productId,
      product_variant_id: line.variantId,
      quantity: line.quantity,
      modifiers: []
    }))
  };
  if (order.pendingPayment) {
    payload.payment = {
      request_id: order.pendingPayment.requestId,
      amount: order.pendingPayment.amount,
      payment_method: order.pendingPayment.method
    };
  }
  return payload;
}

function createHarness(initialOrder, options = {}) {
  let order = JSON.parse(JSON.stringify(initialOrder));
  let envelope = Outbox.wrapLegacyQueueRow(initialOrder);
  let ackCalls = 0;
  let sendCalls = [];
  let buildCalls = 0;
  let attemptCounted = 0;
  let response = options.response || {
    ok: true,
    order_id: ORDER_ID,
    order_number: 'FC-TAKEAWAY-1',
    local_order_id: SYNC_ID,
    local_revision: 1,
    fulfillment_type: 'pickup',
    status: 'new',
    payment_status: 'unpaid',
    total: 599,
    paid_amount: 0,
    balance_due: 599
  };

  const store = {
    async ensureEnvelope(localOrderId) {
      assert.equal(localOrderId, LOCAL_ID);
      return { order: JSON.parse(JSON.stringify(order)), queue: envelope };
    },
    async attachRequest(localOrderId, operationId, request) {
      assert.equal(localOrderId, LOCAL_ID);
      envelope = Outbox.attachRequest(envelope, operationId, request);
      return { order: JSON.parse(JSON.stringify(order)), queue: envelope, operation: envelope.operations[0] };
    },
    async updateOperation(localOrderId, operationId, changes, orderChanges) {
      assert.equal(localOrderId, LOCAL_ID);
      envelope = Outbox.updateOperation(envelope, operationId, changes);
      order = { ...order, ...JSON.parse(JSON.stringify(orderChanges || {})) };
      return { order: JSON.parse(JSON.stringify(order)), queue: envelope };
    },
    async acknowledgeOperation(localOrderId, acknowledgement, orderChanges) {
      assert.equal(localOrderId, LOCAL_ID);
      ackCalls++;
      envelope = Outbox.acknowledgeOperation(envelope, acknowledgement);
      order = { ...order, ...JSON.parse(JSON.stringify(orderChanges || {})) };
      return {
        order: JSON.parse(JSON.stringify(order)),
        queue: envelope,
        acknowledgedOperation: envelope.operations.length ? null : { operationId: acknowledgement.operationId }
      };
    }
  };

  const dispatcher = Dispatch.createTakeawayCreateDispatcher({
    outbox: Outbox,
    store,
    readOrder: async localOrderId => {
      assert.equal(localOrderId, LOCAL_ID);
      return JSON.parse(JSON.stringify(order));
    },
    buildSyncPayload: (...args) => {
      buildCalls++;
      return (options.buildSyncPayload || buildPayload)(...args);
    },
    syncPayloadContentSignature: SyncV3.syncPayloadContentSignature,
    sendRequest: async request => {
      sendCalls.push(JSON.parse(JSON.stringify(request)));
      if (options.sendRequest) return options.sendRequest(request, response);
      return JSON.parse(JSON.stringify(response));
    },
    acknowledgementMatches: SyncV3.acknowledgementMatches,
    paymentIntentAcknowledged: SyncCoordinator.paymentIntentAcknowledged,
    applyServerState: (latest, server) => ({
      ...latest,
      serverOrderId: server.order_id,
      serverOrderNumber: server.order_number || '',
      serverLocalOrderId: server.local_order_id,
      serverLocalRevision: Number(server.local_revision),
      serverStatus: String(server.status || '').toLowerCase(),
      serverPaymentStatus: String(server.payment_status || 'unpaid').toLowerCase(),
      serverPaidAmount: Number(server.paid_amount) || 0,
      serverBalanceDue: Number(server.balance_due) || 0,
      status: server.status === 'completed' ? 'Completed' : 'Pending',
      paymentStatus: server.payment_status === 'paid' ? 'Paid' : 'Unpaid',
      paidAmount: Number(server.paid_amount) || 0,
      balanceDue: Number(server.balance_due) || 0,
      checkoutPending: false,
      syncAttempts: 0,
      lastSyncError: '',
      nextSyncAt: 0,
      syncedAt: '2026-12-15T08:02:00.000Z'
    }),
    snapshot: { schemaVersion: 3, publicationId: 'publication-47', versionId: 'version-47' },
    branchId: 'branch-1',
    buildOptions: {},
    now: () => new Date('2026-12-15T08:02:00.000Z')
  });

  return {
    dispatcher,
    store,
    get order() { return JSON.parse(JSON.stringify(order)); },
    get envelope() { return envelope; },
    setEnvelope(value) { envelope = value; },
    get ackCalls() { return ackCalls; },
    get sendCalls() { return sendCalls; },
    get buildCalls() { return buildCalls; },
    get attemptCounted() { return attemptCounted; },
    markAttemptCounted() { attemptCounted++; },
    setResponse(value) { response = value; }
  };
}

test('Takeaway create freezes and sends the exact V3 body before atomically acknowledging it', async () => {
  const harness = createHarness(legacyTakeaway());
  const result = await harness.dispatcher.dispatch(LOCAL_ID, () => harness.markAttemptCounted());

  assert.equal(result.handled, true);
  assert.equal(harness.attemptCounted, 1);
  assert.equal(harness.sendCalls.length, 1);
  assert.equal(harness.sendCalls[0].endpoint, 'flame-chick-order-api');
  assert.equal(harness.sendCalls[0].method, 'POST');
  assert.equal(harness.sendCalls[0].query, null);
  assert.deepEqual(harness.sendCalls[0].body.items, [{
    kind: 'product',
    product_id: 'product-1',
    product_variant_id: 'variant-1',
    quantity: 1,
    modifiers: []
  }]);
  assert.equal(harness.ackCalls, 1);
  assert.equal(harness.envelope.operations.length, 0);
  assert.equal(harness.envelope.lastAcknowledgedSequence, 1);
  assert.equal(harness.envelope.lastAcknowledgedOperationId, SYNC_ID);
  assert.equal(harness.order.serverOrderId, ORDER_ID);
  assert.equal(harness.order.syncStatus, 'synced');
  assert.equal(harness.order.checkoutPending, false);
});

test('a retry reuses the previously frozen request without rebuilding or changing its body', async () => {
  const harness = createHarness(legacyTakeaway());
  const firstEnvelope = Outbox.attachRequest(harness.envelope, SYNC_ID, {
    endpoint: 'flame-chick-order-api',
    method: 'POST',
    query: null,
    body: buildPayload(legacyTakeaway())
  });
  harness.setEnvelope(firstEnvelope);
  const result = await harness.dispatcher.dispatch(LOCAL_ID, () => harness.markAttemptCounted());

  assert.equal(result.handled, true);
  assert.equal(harness.sendCalls.length, 1);
  assert.deepEqual(harness.sendCalls[0], {
    endpoint: 'flame-chick-order-api',
    method: 'POST',
    query: null,
    body: buildPayload(legacyTakeaway())
  });
  assert.equal(harness.buildCalls, 2,
    'pre-send and post-send drift checks rebuild comparison payloads, while the HTTP request itself remains the frozen descriptor');
  assert.equal(harness.ackCalls, 1);
});

test('Takeaway create with payment requires exact payment request, amount, method and ledger identity', async () => {
  const order = legacyTakeaway({
    pendingPayment: { requestId: PAYMENT_ID, amount: 599, method: 'cash' }
  });
  const harness = createHarness(order, {
    response: {
      ok: true,
      order_id: ORDER_ID,
      order_number: 'FC-TAKEAWAY-2',
      local_order_id: SYNC_ID,
      local_revision: 1,
      fulfillment_type: 'pickup',
      status: 'completed',
      payment_status: 'paid',
      total: 599,
      paid_amount: 599,
      balance_due: 0,
      request_id: PAYMENT_ID,
      amount: 599,
      payment_method: 'cash',
      payment_id: PAYMENT_LEDGER_ID
    }
  });
  const result = await harness.dispatcher.dispatch(LOCAL_ID);

  assert.equal(result.handled, true);
  assert.equal(harness.sendCalls[0].body.payment.request_id, PAYMENT_ID);
  assert.equal(harness.order.pendingPayment, null);
  assert.equal(harness.order.paymentStatus, 'Paid');
  assert.equal(harness.envelope.operations.length, 0);
});

test('wrong payment acknowledgement never consumes the frozen Takeaway create', async () => {
  const order = legacyTakeaway({
    pendingPayment: { requestId: PAYMENT_ID, amount: 599, method: 'cash' }
  });
  const harness = createHarness(order, {
    response: {
      ok: true,
      order_id: ORDER_ID,
      local_order_id: SYNC_ID,
      local_revision: 1,
      fulfillment_type: 'pickup',
      status: 'completed',
      payment_status: 'paid',
      total: 599,
      paid_amount: 599,
      balance_due: 0,
      request_id: 'a4000000-0000-4000-8000-000000000099',
      amount: 599,
      payment_method: 'cash',
      payment_id: PAYMENT_LEDGER_ID
    }
  });
  await assert.rejects(harness.dispatcher.dispatch(LOCAL_ID), { code: 'POS_PAYMENT_ACK_MISMATCH' });
  assert.equal(harness.ackCalls, 0);
  assert.equal(harness.envelope.operations.length, 1);
  assert.ok(harness.envelope.operations[0].request);
});

test('same-revision local content drift blocks send and preserves the original request', async () => {
  const harness = createHarness(legacyTakeaway());
  harness.store.readOrderForTest = true;
  const originalEnsure = harness.store.ensureEnvelope;
  harness.store.ensureEnvelope = async localOrderId => {
    const result = await originalEnsure(localOrderId);
    return result;
  };
  const originalRead = harness.dispatcher;
  assert.ok(originalRead);
  const other = createHarness(legacyTakeaway({ notes: 'changed after the frozen receipt' }));
  const prepared = Outbox.attachRequest(other.envelope, SYNC_ID, {
    endpoint: 'flame-chick-order-api',
    method: 'POST',
    query: null,
    body: buildPayload(legacyTakeaway())
  });
  other.store.ensureEnvelope = async () => ({ order: other.order, queue: prepared });
  await assert.rejects(other.dispatcher.dispatch(LOCAL_ID), { code: 'POS_OUTBOX_LOCAL_CONTENT_DRIFT' });
  assert.equal(other.sendCalls.length, 0);
  assert.equal(other.ackCalls, 0);
  assert.equal(other.envelope.operations.length, 1);
});

test('a non-Takeaway create is not dispatched by the Takeaway-only migration', async () => {
  const harness = createHarness(legacyTakeaway({ fulfillmentType: 'Dine-in' }));
  const result = await harness.dispatcher.dispatch(LOCAL_ID);
  assert.equal(result.handled, false);
  assert.equal(result.notEligible, true);
  assert.equal(harness.sendCalls.length, 0);
  assert.equal(harness.ackCalls, 0);
});

test('POS runtime imports and Cloudflare allowlist packages all outbox modules', () => {
  const appRoot = path.resolve(__dirname, '..');
  const html = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf8');
  const build = fs.readFileSync(path.join(appRoot, 'scripts/build-cloudflare.mjs'), 'utf8');
  for (const file of ['order-outbox.js', 'order-outbox-store.js', 'order-outbox-dispatch.js']) {
    assert.match(html, new RegExp('<script src="./' + file + '"></script>'));
    assert.match(build, new RegExp("'" + file + "'"));
    assert.ok(fs.statSync(path.join(appRoot, file)).isFile(), file + ' must exist as a public POS asset');
  }
});

test('manual retry preserves versioned outbox rows and does not reset Manager Review', () => {
  const appRoot = path.resolve(__dirname, '..');
  const html = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf8');
  const start = html.indexOf('async function retryLocalOrderSync(');
  const end = html.indexOf('\nfunction historyOrderSource(', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const retry = html.slice(start, end);
  assert.match(retry, /String\(order\.syncStatus\|\|''\)\.toLowerCase\(\)==='needs_review'/);
  assert.match(retry, /queued\.operations\[0\]\?\.state==='needs_review'/);
  assert.match(retry, /await persistPosOrderAndQueue\(order,true\)/);
  assert.doesNotMatch(retry, /put\(STORES\.queue/);
});

test('legacy already-paid recovery cannot clear a versioned outbox operation', () => {
  const appRoot = path.resolve(__dirname, '..');
  const html = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf8');
  const recovery = html.indexOf("if(error?.code==='POS_ORDER_NO_LONGER_EDITABLE'&&!versionedOutboxRow)");
  const syncError = html.indexOf('let syncError=error;', recovery);
  assert.notEqual(recovery, -1, 'the legacy reconciliation must be guarded by the queue format');
  assert.notEqual(syncError, -1);
  const catchBlock = html.slice(html.lastIndexOf('}catch(error){', recovery), syncError);
  assert.match(catchBlock, /const catchQueueRow=await get\(STORES\.queue,candidate\.id\)/);
  assert.match(catchBlock, /versionedOutboxRow=!!\(catchQueueRow&&Number\(catchQueueRow\.outboxSchemaVersion\)>0/);
  assert.match(catchBlock, /POS_ORDER_NO_LONGER_EDITABLE'&&!versionedOutboxRow/);
  const queueReuse = html.indexOf('const queueRow=catchQueueRow;', syncError);
  assert.ok(queueReuse > syncError, 'the same versioned queue row must be reused by the final adapter-aware error update');
});

test('shared POS persistence chooses legacy or versioned format inside the adapter transaction', () => {
  const appRoot = path.resolve(__dirname, '..');
  const html = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf8');
  const start = html.indexOf('async function persistPosOrderAndQueue(');
  const end = html.indexOf('\n\n\nfunction isRecoverableConfirmedLocalReceiptOutboxGap(', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const helper = html.slice(start, end);
  assert.match(helper, /posOrderOutboxStore\\.persistOrderAndQueue\\(order,queued,\\{preserveLegacy:true\\}\\)/);
  assert.doesNotMatch(helper, /get\\(STORES\\.queue/);
  assert.match(helper, /transaction\\.objectStore\\(STORES\\.orders\\)\\.put\\(order\\)/,
    'the compatibility fallback remains available before the adapter is initialized');
});

