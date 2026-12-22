const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const Outbox = require('../order-outbox.js');
const Dispatch = require('../order-outbox-dispatch.js');
const SyncV3 = require('../sync-v3.js');
const SyncCoordinator = require('../sync-coordinator.js');
const OfflineQueue = require('../dinein-offline-queue.js');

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

  const createDispatcher = options.dispatcherFactory || Dispatch.createTakeawayCreateDispatcher;
  const dispatcher = createDispatcher({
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
    setOrder(value) { order = JSON.parse(JSON.stringify(value)); },
    get ackCalls() { return ackCalls; },
    get sendCalls() { return sendCalls; },
    get buildCalls() { return buildCalls; },
    get attemptCounted() { return attemptCounted; },
    markAttemptCounted() { attemptCounted++; },
    setResponse(value) { response = value; }
  };
}


function legacyDelivery(overrides = {}) {
  return legacyTakeaway({
    fulfillmentType: 'Delivery',
    customerName: 'Delivery Customer',
    address: 'Street 10, Block B',
    area: 'Comsats University',
    areaId: 'area-comsats',
    deliveryFee: 50,
    total: 649,
    ...overrides
  });
}

function buildDeliveryPayload(order) {
  return {
    ...buildPayload(order),
    fulfillment_type: 'delivery',
    proposed_payment_method: String(order.proposedPaymentMethod || order.paymentMethod || 'COD').trim().toLowerCase(),
    delivery: {
      selection_type: 'listed_area',
      area_id: order.areaId,
      other_locality: null,
      address: order.address,
      instructions: String(order.deliveryInstructions || ''),
      free_delivery: order.deliveryFeeWaived === true
    }
  };
}

test('Delivery create uses its own frozen outbox route and confirms the exact Delivery response', async () => {
  const response = {
    ok: true,
    order_id: ORDER_ID,
    order_number: 'FC-DELIVERY-1',
    local_order_id: SYNC_ID,
    local_revision: 1,
    fulfillment_type: 'delivery',
    status: 'new',
    payment_status: 'unpaid',
    total: 649,
    paid_amount: 0,
    balance_due: 649
  };
  const order = legacyDelivery();
  const harness = createHarness(order, {
    dispatcherFactory: Dispatch.createDeliveryCreateDispatcher,
    buildSyncPayload: buildDeliveryPayload,
    response
  });
  const result = await harness.dispatcher.dispatch(LOCAL_ID, () => harness.markAttemptCounted());
  assert.equal(result.handled, true);
  assert.equal(harness.sendCalls.length, 1);
  assert.equal(harness.sendCalls[0].body.fulfillment_type, 'delivery');
  assert.equal(harness.sendCalls[0].body.delivery.address, order.address);
  assert.equal(harness.sendCalls[0].body.delivery.area_id, order.areaId);
  assert.equal(harness.sendCalls[0].body.delivery.selection_type, 'listed_area');
  assert.equal(harness.sendCalls[0].body.proposed_payment_method, 'cod');
  assert.equal(harness.sendCalls[0].body.payment, undefined);
  assert.equal(harness.ackCalls, 1);
  assert.equal(harness.envelope.operations.length, 0);
  assert.equal(harness.envelope.lastAcknowledgedSequence, 1);
  assert.equal(harness.order.serverOrderId, ORDER_ID);
  assert.equal(harness.order.syncStatus, 'synced');
});

test('Delivery create rejects payment before Rider Delivered instead of embedding it in the create request', () => {
  const order = legacyDelivery({
    pendingPayment: { requestId: PAYMENT_ID, amount: 649, method: 'cash' }
  });
  assert.throws(
    () => Outbox.wrapLegacyQueueRow(order),
    { code: 'POS_OUTBOX_DELIVERY_CREATE_PAYMENT_FORBIDDEN' }
  );
});

test('the Delivery dispatcher does not accept Takeaway or Dine-in local orders', async () => {
  const harness = createHarness(legacyTakeaway(), {
    dispatcherFactory: Dispatch.createDeliveryCreateDispatcher
  });
  const result = await harness.dispatcher.dispatch(LOCAL_ID);
  assert.equal(result.handled, false);
  assert.equal(result.notEligible, true);
  assert.equal(harness.sendCalls.length, 0);
  assert.equal(harness.ackCalls, 0);
});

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
  assert.equal(harness.buildCalls, 0,
    'an already-frozen request is validated against its saved local snapshot without repricing against the current catalog');
  assert.equal(harness.ackCalls, 1);
});

test('an accepted create with a lost response retries the exact frozen request without re-reading the current catalog', async () => {
  let attempts = 0;
  const response = {
    ok: true,
    order_id: ORDER_ID,
    order_number: 'FC-TAKEAWAY-REPLAY',
    local_order_id: SYNC_ID,
    local_revision: 1,
    fulfillment_type: 'pickup',
    status: 'new',
    payment_status: 'unpaid',
    total: 599,
    paid_amount: 0,
    balance_due: 599
  };
  const harness = createHarness(legacyTakeaway(), {
    sendRequest: async () => {
      attempts += 1;
      if (attempts === 1) throw Object.assign(new Error('response lost after server accepted the request'), { name: 'TypeError' });
      return response;
    }
  });
  const frozen = Outbox.attachRequest(harness.envelope, SYNC_ID, {
    endpoint: 'flame-chick-order-api',
    method: 'POST',
    query: null,
    body: buildPayload(legacyTakeaway())
  });
  harness.setEnvelope(frozen);

  await assert.rejects(harness.dispatcher.dispatch(LOCAL_ID), { name: 'TypeError' });
  const savedRequest = harness.envelope.operations[0].request;
  assert.ok(savedRequest, 'the exact request must remain durable after a lost response');

  const retried = await harness.dispatcher.dispatch(LOCAL_ID);
  assert.equal(retried.handled, true);
  assert.equal(attempts, 2);
  assert.deepEqual(harness.sendCalls[0], harness.sendCalls[1]);
  assert.deepEqual(harness.sendCalls[1], savedRequest);
  assert.equal(harness.buildCalls, 0, 'retry must not rebuild an accepted request against a newer catalog');
  assert.equal(harness.ackCalls, 1);
  assert.equal(harness.envelope.operations.length, 0);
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
  const original = legacyTakeaway();
  const other = createHarness(original);
  const prepared = Outbox.attachRequest(other.envelope, SYNC_ID, {
    endpoint: 'flame-chick-order-api',
    method: 'POST',
    query: null,
    body: buildPayload(original)
  });
  other.setEnvelope(prepared);
  other.setOrder({ ...original, notes: 'changed after the frozen receipt' });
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
  assert.match(html,/createDeliveryCreateDispatcher/);
  assert.match(html,/deliveryCreateDispatcher\.dispatch\(order\.localOrderId/);
  assert.equal(typeof Dispatch.createDeliveryCreateDispatcher,'function');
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
  assert.ok(helper.includes('posOrderOutboxStore.persistOrderAndQueue(order,queued,{preserveLegacy:true})'));
  assert.ok(!helper.includes('get(STORES.queue'));
  assert.ok(helper.includes('transaction.objectStore(STORES.orders).put(order)'),
    'the compatibility fallback remains available before the adapter is initialized');
});

let harnessSendCounter = 0;


const DINEIN_SYNC_ID = 'a7000000-0000-4000-8000-000000000001';
const DINEIN_SERVER_ID = 'a8000000-0000-4000-8000-000000000001';
const DINEIN_LOCAL_ID = 'LOCAL-DINEIN-OUTBOX-001';
const DINEIN_APPEND_1 = 'a9000000-0000-4000-8000-000000000001';
const DINEIN_APPEND_2 = 'a9000000-0000-4000-8000-000000000002';
const DINEIN_PAYMENT_ID = 'aa000000-0000-4000-8000-000000000001';
const DINEIN_PAYMENT_LEDGER_ID = 'ab000000-0000-4000-8000-000000000001';

function dineInAppendRow(requestId, baseRevision, suffix, order) {
  const targetRevision = baseRevision + 1;
  const fullItems = [
    { productId: 'product-existing', variantId: 'variant-existing', quantity: 1, price: 400 },
    { productId: 'product-' + suffix, variantId: 'variant-' + suffix, quantity: 1, price: 300 }
  ];
  const fullOrderSnapshot = {
    orderSource: 'POS',
    localOrderId: DINEIN_LOCAL_ID,
    syncOrderId: DINEIN_SYNC_ID,
    serverOrderId: DINEIN_SERVER_ID,
    serverLocalOrderId: DINEIN_SYNC_ID,
    serverLocalRevision: baseRevision,
    localRevision: targetRevision,
    fulfillmentType: 'Dine-in',
    customerName: 'Dine-in Customer',
    phone: '',
    notes: '',
    tableId: 'table-4',
    tableNumber: 'Table 4',
    catalogPublicationId: 'publication-47',
    catalogVersion: 47,
    total: 700,
    subtotal: 700,
    items: cloneForTest(fullItems),
    createdAt: '2026-12-15T09:00:00.000Z'
  };
  return {
    requestId,
    baseServerRevision: baseRevision,
    localRevision: targetRevision,
    items: [{ productId: 'product-' + suffix, variantId: 'variant-' + suffix, quantity: 1, price: 300 }],
    fullItems,
    fullOrderSnapshot,
    createdAt: '2026-12-15T09:01:00.000Z'
  };
}
function cloneForTest(value) { return JSON.parse(JSON.stringify(value)); }

function dineInOrder(overrides = {}) {
  const append = dineInAppendRow(DINEIN_APPEND_1, 5, 'new-1');
  const items = cloneForTest(append.fullItems);
  return {
    orderSource: 'POS',
    localOrderId: DINEIN_LOCAL_ID,
    syncOrderId: DINEIN_SYNC_ID,
    serverOrderId: DINEIN_SERVER_ID,
    serverOrderNumber: 'FC-DINEIN-1',
    serverLocalOrderId: DINEIN_SYNC_ID,
    serverLocalRevision: 5,
    localRevision: 6,
    fulfillmentType: 'Dine-in',
    checkoutPending: false,
    status: 'Open',
    syncStatus: 'pending',
    syncAttempts: 0,
    lastSyncError: '',
    nextSyncAt: 0,
    createdAt: '2026-12-15T09:00:00.000Z',
    updatedAt: '2026-12-15T09:01:00.000Z',
    catalogPublicationId: 'publication-47',
    catalogVersion: 47,
    customerName: 'Dine-in Customer',
    phone: '',
    notes: '',
    tableId: 'table-4',
    tableNumber: 'Table 4',
    subtotal: 700,
    total: 700,
    paymentStatus: 'Unpaid',
    paidAmount: 0,
    balanceDue: 700,
    items,
    pendingDineInAppends: [append],
    ...overrides
  };
}

function buildDineInPayload(order) {
  const payload = {
    action: 'sync_pos_order',
    local_order_id: order.syncOrderId,
    local_revision: order.localRevision,
    publication_id: order.catalogPublicationId,
    version_id: 'version-47',
    fulfillment_type: 'dine_in',
    customer: { name: order.customerName, phone: order.phone || null },
    notes: order.notes || '',
    table_reference: order.tableId,
    table_label: order.tableNumber,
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

function createDineInHarness(initialOrder, options = {}) {
  let order = cloneForTest(initialOrder);
  let queue = Outbox.wrapLegacyQueueRow(initialOrder);
  const sends = [];
  const store = {
    async ensureEnvelope(localOrderId) {
      assert.equal(localOrderId, DINEIN_LOCAL_ID);
      if (!(Number(queue.outboxSchemaVersion) > 0)) queue = Outbox.wrapLegacyQueueRow(queue);
      return queue;
    },
    async read(localOrderId) {
      assert.equal(localOrderId, DINEIN_LOCAL_ID);
      return { order: cloneForTest(order), queue: cloneForTest(queue) };
    },
    async attachRequest(localOrderId, operationId, request) {
      queue = Outbox.attachRequest(queue, operationId, request);
      const operation = queue.operations.find(row => row.operationId === operationId);
      return { order: cloneForTest(order), queue: cloneForTest(queue), operation: cloneForTest(operation) };
    },
    async updateOperation(localOrderId, operationId, changes, orderChanges) {
      queue = Outbox.updateOperation(queue, operationId, changes);
      order = { ...order, ...cloneForTest(orderChanges || {}) };
      return { order: cloneForTest(order), queue: cloneForTest(queue) };
    },
    async acknowledgeOperation(localOrderId, acknowledgement, orderUpdater) {
      const acknowledged = cloneForTest(queue.operations[0]);
      queue = Outbox.acknowledgeOperation(queue, acknowledgement);
      const nextOrder = typeof orderUpdater === 'function'
        ? orderUpdater(cloneForTest(order), acknowledged)
        : { ...order, ...cloneForTest(orderUpdater || {}) };
      if (nextOrder && typeof nextOrder.then === 'function') throw new Error('async updater is not supported in this harness');
      order = cloneForTest(nextOrder);
      return { order: cloneForTest(order), queue: cloneForTest(queue), acknowledgedOperation: acknowledged };
    }
  };
  const dispatcher = Dispatch.createDineInAppendDispatcher({
    outbox: Outbox,
    store,
    buildSyncPayload: (...args) => options.buildSyncPayload
      ? options.buildSyncPayload(...args)
      : buildDineInPayload(...args),
    syncPayloadContentSignature: SyncV3.syncPayloadContentSignature,
    sendRequest: async request => {
      sends.push(cloneForTest(request));
      if (options.onSend) await options.onSend(request, {
        get order() { return cloneForTest(order); },
        set order(value) { order = cloneForTest(value); },
        get queue() { return cloneForTest(queue); },
        set queue(value) { queue = cloneForTest(value); },
        appendTail(row) {
          order = {
            ...order,
            localRevision: row.localRevision,
            items: cloneForTest(row.fullItems),
            pendingDineInAppends: [...order.pendingDineInAppends, cloneForTest(row)]
          };
          queue = Outbox.appendOperation(queue, {
            operationId: row.requestId,
            kind: 'dinein_append',
            baseRevision: row.baseServerRevision,
            targetRevision: row.localRevision,
            payload: row,
            createdAt: row.createdAt
          });
        }
      });
      if (options.sendRequest) return options.sendRequest(request, sends.length);
      return cloneForTest(options.response || {
        ok: true,
        order_id: DINEIN_SERVER_ID,
        order_number: 'FC-DINEIN-1',
        local_order_id: DINEIN_SYNC_ID,
        local_revision: Number(request.body.local_revision),
        fulfillment_type: 'dine_in',
        amendment_request_id: request.body.amendment_request_id,
        status: 'new',
        payment_status: 'unpaid',
        total: 700,
        paid_amount: 0,
        balance_due: 700
      });
    },
    acknowledgementMatches: SyncV3.acknowledgementMatches,
    normalizeAppendQueue: OfflineQueue.normalizeAppendQueue,
    acknowledgeAppend: OfflineQueue.acknowledgeAppend,
    acknowledgeLocalPayment: OfflineQueue.acknowledgeLocalPayment,
    applyServerState: (latest, response) => ({
      ...latest,
      serverOrderId: response.order_id,
      serverOrderNumber: response.order_number || latest.serverOrderNumber || '',
      serverLocalOrderId: response.local_order_id,
      serverLocalRevision: Number(response.local_revision),
      serverStatus: String(response.status || '').toLowerCase(),
      serverPaymentStatus: String(response.payment_status || 'unpaid').toLowerCase(),
      serverPaidAmount: Number(response.paid_amount) || 0,
      serverBalanceDue: Number(response.balance_due) || 0,
      ...(latest.localDineInClosedPendingSync ? {
        status: 'Completed', paymentStatus: 'Paid', paidAmount: Number(latest.localDineInPaidAmount) || 0, balanceDue: 0
      } : {}),
      syncAttempts: 0,
      lastSyncError: '',
      nextSyncAt: 0
    }),
    snapshot: options.snapshot || { schemaVersion: 3, publicationId: 'publication-47', versionId: 'version-47' },
    resolveSnapshot: options.resolveSnapshot,
    branchId: 'branch-1',
    buildOptions: {},
    now: () => new Date('2026-12-15T09:05:00.000Z')
  });
  return {
    dispatcher, store, sends,
    get order() { return cloneForTest(order); },
    get queue() { return cloneForTest(queue); },
    appendTail(row) {
      order = {
        ...order,
        localRevision: row.localRevision,
        items: cloneForTest(row.fullItems),
        pendingDineInAppends: [...order.pendingDineInAppends, cloneForTest(row)]
      };
      queue = Outbox.appendOperation(queue, {
        operationId: row.requestId,
        kind: 'dinein_append',
        baseRevision: row.baseServerRevision,
        targetRevision: row.localRevision,
        payload: row,
        createdAt: row.createdAt
      });
    }
  };
}


function initialDineInCreateOrder(overrides = {}) {
  const base = {
    orderSource: 'POS',
    localOrderId: 'LOCAL-DINEIN-CREATE-001',
    syncOrderId: 'a7000000-0000-4000-8000-000000000001',
    localRevision: 1,
    fulfillmentType: 'Dine-in',
    checkoutPending: false,
    status: 'Open',
    syncStatus: 'pending',
    syncAttempts: 0,
    lastSyncError: '',
    nextSyncAt: 0,
    createdAt: '2026-12-15T09:00:00.000Z',
    updatedAt: '2026-12-15T09:00:00.000Z',
    catalogPublicationId: 'publication-47',
    catalogVersion: 47,
    customerName: 'Initial Dine-in Customer',
    phone: '',
    notes: '',
    tableId: 'table-4',
    tableNumber: 'Table 4',
    subtotal: 400,
    total: 400,
    paymentStatus: 'Unpaid',
    paidAmount: 0,
    balanceDue: 400,
    items: [{ productId: 'product-base', variantId: 'variant-base', quantity: 1, price: 400 }]
  };
  const merged = { ...base, ...overrides };
  if (!Object.prototype.hasOwnProperty.call(overrides, 'initialDineInSyncSnapshot')) {
    merged.initialDineInSyncSnapshot = cloneForTest(base);
  }
  return merged;
}

function createDineInCreateHarness(initialOrder, options = {}) {
  let order = cloneForTest(initialOrder);
  let queue = cloneForTest(initialOrder);
  const sends = [];
  let buildCalls = 0;
  let response = options.response || null;
  const store = {
    async read(localOrderId) {
      assert.equal(localOrderId, initialOrder.localOrderId);
      return { order: cloneForTest(order), queue: cloneForTest(queue) };
    },
    async persistOrderAndQueue(nextOrder, queued, persistOptions) {
      order = cloneForTest(nextOrder);
      if (queued !== false) {
        if (persistOptions?.preserveLegacy && !(Number(queue.outboxSchemaVersion) > 0)) queue = cloneForTest(nextOrder);
        else queue = Outbox.wrapLegacyQueueRow(nextOrder);
      }
      return { order: cloneForTest(order), queue: cloneForTest(queue) };
    },
    async ensureEnvelope(localOrderId) {
      assert.equal(localOrderId, initialOrder.localOrderId);
      if (!(Number(queue.outboxSchemaVersion) > 0)) queue = Outbox.wrapLegacyQueueRow(queue);
      return { order: cloneForTest(order), queue: cloneForTest(queue) };
    },
    async attachRequest(localOrderId, operationId, request) {
      queue = Outbox.attachRequest(queue, operationId, request);
      return { order: cloneForTest(order), queue: cloneForTest(queue), operation: cloneForTest(queue.operations[0]) };
    },
    async updateOperation(localOrderId, operationId, changes, orderChanges) {
      queue = Outbox.updateOperation(queue, operationId, changes);
      order = { ...order, ...cloneForTest(orderChanges || {}) };
      return { order: cloneForTest(order), queue: cloneForTest(queue) };
    },
    async acknowledgeOperation(localOrderId, acknowledgement, updater) {
      const acknowledged = cloneForTest(queue.operations[0]);
      queue = Outbox.acknowledgeOperation(queue, acknowledgement);
      order = cloneForTest(typeof updater === 'function' ? updater(cloneForTest(order), acknowledged) : { ...order, ...cloneForTest(updater || {}) });
      return { order: cloneForTest(order), queue: cloneForTest(queue), acknowledgedOperation: acknowledged };
    }
  };
  const dispatcher = Dispatch.createDineInCreateDispatcher({
    outbox: Outbox,
    store,
    readOrder: async localOrderId => {
      assert.equal(localOrderId, initialOrder.localOrderId);
      return cloneForTest(order);
    },
    buildSyncPayload: (...args) => { buildCalls++; return buildDineInPayload(...args); },
    syncPayloadContentSignature: SyncV3.syncPayloadContentSignature,
    sendRequest: async request => {
      sends.push(cloneForTest(request));
      if (options.onSend) await options.onSend(request, {
        get order() { return cloneForTest(order); },
        set order(value) { order = cloneForTest(value); }
      });
      if (options.sendRequest) return options.sendRequest(request, response);
      return cloneForTest(response || {
        ok: true,
        order_id: DINEIN_SERVER_ID,
        order_number: 'FC-DINEIN-CREATE-1',
        local_order_id: initialOrder.syncOrderId,
        local_revision: Number(request.body.local_revision),
        fulfillment_type: 'dine_in',
        status: 'new',
        payment_status: 'unpaid',
        total: 400,
        paid_amount: 0,
        balance_due: 400
      });
    },
    acknowledgementMatches: SyncV3.acknowledgementMatches,
    paymentIntentAcknowledged: SyncCoordinator.paymentIntentAcknowledged,
    acknowledgeLocalPayment: OfflineQueue.acknowledgeLocalPayment,
    getInitialDineInCoreChanges: OfflineQueue.getInitialDineInCoreChanges,
    buildDineInAppendItems: OfflineQueue.buildDineInAppendItemsFromRemote,
    enqueueAppend: OfflineQueue.enqueueAppend,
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
      status: latest.localDineInClosedPendingSync === true
        ? 'Completed' : (String(server.status || '').toLowerCase() === 'completed' ? 'Completed' : 'Open'),
      paymentStatus: latest.localDineInClosedPendingSync === true
        ? 'Paid' : (String(server.payment_status || 'unpaid').toLowerCase() === 'paid' ? 'Paid' : 'Unpaid'),
      paidAmount: latest.localDineInClosedPendingSync === true
        ? Number(latest.localDineInPaidAmount || latest.paidAmount) : (Number(server.paid_amount) || 0),
      balanceDue: latest.localDineInClosedPendingSync === true ? 0 : (Number(server.balance_due) || 0),
      checkoutPending: false,
      syncAttempts: 0,
      lastSyncError: '',
      nextSyncAt: 0,
      syncedAt: '2026-12-15T09:05:00.000Z'
    }),
    snapshot: { schemaVersion: 3, publicationId: 'publication-47', versionId: 'version-47' },
    resolveSnapshot: options.resolveSnapshot,
    branchId: 'branch-1',
    buildOptions: {},
    createAppendRequestId: () => DINEIN_APPEND_2,
    now: () => new Date('2026-12-15T09:05:00.000Z')
  });
  return {
    dispatcher, store, sends,
    get order() { return cloneForTest(order); },
    get queue() { return cloneForTest(queue); },
    get buildCalls() { return buildCalls; },
    setOrder(value) { order = cloneForTest(value); }
  };
}


function localFirstClosedDineIn(overrides = {}) {
  return initialDineInCreateOrder({
    initialDineInSyncSnapshot: null,
    dineInLifecycleVersion: 2,
    dineInBranchId: 'branch-1',
    status: 'Completed',
    checkoutPending: false,
    syncStatus: 'pending',
    paymentStatus: 'Paid',
    paidAmount: 400,
    balanceDue: 0,
    localDineInPaidAmount: 400,
    localDineInClosedPendingSync: true,
    localDineInPaymentSyncState: 'pending',
    pendingPayment: { requestId: PAYMENT_ID, amount: 400, method: 'cash' },
    ...overrides
  });
}

test('local-first Dine-in prepare freezes one full-payment create request without sending it', async () => {
  const pinnedSnapshot = {
    schemaVersion: 3, publicationId: 'publication-47', publicationNumber: 47
  };
  let resolvedOrder = null;
  const order = localFirstClosedDineIn();
  const harness = createDineInCreateHarness(order, {
    resolveSnapshot: async source => {
      resolvedOrder = cloneForTest(source);
      return pinnedSnapshot;
    }
  });
  const prepared = await harness.dispatcher.prepare(order.localOrderId);
  assert.equal(prepared.prepared, true);
  assert.equal(harness.sends.length, 0, 'prepare must not issue a network request');
  assert.equal(harness.queue.operations.length, 1);
  const operation = harness.queue.operations[0];
  assert.equal(operation.kind, 'create_order');
  assert.equal(operation.operationId, order.syncOrderId);
  assert.equal(operation.targetRevision, order.localRevision);
  assert.equal(operation.payload.payment.request_id, PAYMENT_ID);
  assert.equal(operation.request.body.action, 'sync_pos_order');
  assert.equal(operation.request.body.fulfillment_type, 'dine_in');
  assert.equal(operation.request.body.payment.request_id, PAYMENT_ID);
  assert.equal(operation.request.body.payment.amount, 400);
  assert.equal(operation.requestFingerprint, Outbox.stableStringify(operation.request));
  assert.equal(resolvedOrder.catalogPublicationId, 'publication-47');
});

test('local-first Dine-in dispatch reuses the request frozen at local checkout', async () => {
  const order = localFirstClosedDineIn();
  const harness = createDineInCreateHarness(order, {
    resolveSnapshot: async () => ({
      schemaVersion: 3, publicationId: 'publication-47', publicationNumber: 47
    }),
    response: {
      ok: true,
      order_id: DINEIN_SERVER_ID,
      order_number: 'FC-DINEIN-V2-1',
      local_order_id: order.syncOrderId,
      local_revision: 1,
      fulfillment_type: 'dine_in',
      status: 'completed',
      payment_status: 'paid',
      total: 400,
      paid_amount: 400,
      balance_due: 0,
      request_id: PAYMENT_ID,
      amount: 400,
      payment_method: 'cash',
      payment_id: PAYMENT_LEDGER_ID
    }
  });
  const prepared = await harness.dispatcher.prepare(order.localOrderId);
  const frozen = cloneForTest(prepared.request);
  const result = await harness.dispatcher.dispatch(order.localOrderId);
  assert.equal(result.handled, true);
  assert.equal(harness.sends.length, 1);
  assert.deepEqual(harness.sends[0], frozen);
  assert.equal(harness.sends[0].body.payment.request_id, PAYMENT_ID);
  assert.equal(harness.order.serverOrderId, DINEIN_SERVER_ID);
  assert.equal(harness.order.localDineInPaymentSyncState, 'confirmed');
  assert.equal(harness.order.pendingPayment, undefined);
  assert.equal(harness.order.syncStatus, 'synced');
});


test('local-first Dine-in refuses preparation under a different authorised branch', async () => {
  const order = localFirstClosedDineIn({ dineInBranchId: 'branch-2' });
  const harness = createDineInCreateHarness(order, {
    resolveSnapshot: async () => ({
      schemaVersion: 3, publicationId: 'publication-47', publicationNumber: 47
    })
  });
  await assert.rejects(
    () => harness.dispatcher.prepare(order.localOrderId),
    error => error.code === 'POS_OUTBOX_DINEIN_BRANCH_MISMATCH'
  );
  assert.equal(harness.sends.length, 0);
  assert.equal(harness.order.pendingPayment.requestId, PAYMENT_ID);
  assert.equal(harness.queue.operations.length, 1);
  assert.equal(harness.queue.operations[0].request, null);
});

test('local-first Dine-in refuses to freeze when its original catalog snapshot is missing', async () => {
  const order = localFirstClosedDineIn();
  const harness = createDineInCreateHarness(order, {
    resolveSnapshot: async () => null
  });
  await assert.rejects(
    () => harness.dispatcher.prepare(order.localOrderId),
    error => error.code === 'POS_OUTBOX_DINEIN_CATALOG_SNAPSHOT_MISSING'
  );
  assert.equal(harness.sends.length, 0);
  assert.equal(harness.order.pendingPayment.requestId, PAYMENT_ID);
  assert.equal(harness.queue.operations.length, 1);
  assert.equal(harness.queue.operations[0].request, null);
});

test('legacy Scheduled Dine-in create is preserved for Manager review and never sent', async () => {
  const order = initialDineInCreateOrder({
    status: 'Scheduled',
    arrivalTime: '2026-12-16T12:00:00.000Z',
    prepareAt: '2026-12-16T11:30:00.000Z',
    kitchenTiming: 'schedule'
  });
  const harness = createDineInCreateHarness(order);
  await assert.rejects(
    () => harness.dispatcher.dispatch(order.localOrderId),
    error => error.code === 'POS_OUTBOX_DINEIN_SCHEDULED_UNSUPPORTED'
  );
  assert.equal(harness.sends.length, 0);
  assert.equal(harness.order.status, 'Scheduled');
  assert.equal(harness.queue.operations.length, 1);
  assert.equal(harness.queue.operations[0].state, 'pending');
  assert.equal(harness.queue.operations[0].request, null);
});

test('initial Dine-in create freezes the original snapshot and acknowledges the exact Production revision', async () => {
  const order = initialDineInCreateOrder();
  const harness = createDineInCreateHarness(order);
  const result = await harness.dispatcher.dispatch(order.localOrderId);
  assert.equal(result.handled, true);
  assert.equal(harness.sends.length, 1);
  assert.equal(harness.sends[0].body.fulfillment_type, 'dine_in');
  assert.equal(harness.sends[0].body.local_order_id, order.syncOrderId);
  assert.equal(harness.sends[0].body.local_revision, 1);
  assert.deepEqual(harness.sends[0].body.items, buildDineInPayload(order).items);
  assert.equal(harness.queue.operations.length, 0);
  assert.equal(harness.queue.lastAcknowledgedSequence, 1);
  assert.equal(harness.queue.lastAcknowledgedOperationId, order.syncOrderId);
  assert.equal(harness.order.serverOrderId, DINEIN_SERVER_ID);
  assert.equal(harness.order.serverLocalRevision, 1);
  assert.equal(harness.order.syncStatus, 'synced');
});

test('initial Dine-in create sends the original revision, then turns later offline additions into one append revision', async () => {
  const order = initialDineInCreateOrder();
  const added = { productId: 'product-added', variantId: 'variant-added', quantity: 1, price: 300 };
  const harness = createDineInCreateHarness(order, {
    onSend: async (_request, context) => {
      context.order = {
        ...context.order,
        localRevision: 2,
        items: [...context.order.items, added],
        subtotal: 700,
        total: 700,
        status: 'Completed',
        paymentStatus: 'Paid',
        paidAmount: 700,
        balanceDue: 0,
        localDineInPaidAmount: 700,
        localDineInClosedPendingSync: true,
        localDineInPaymentSyncState: 'pending',
        pendingPayment: { requestId: PAYMENT_ID, amount: 700, method: 'cash' }
      };
    }
  });
  const result = await harness.dispatcher.dispatch(order.localOrderId);
  assert.equal(result.handled, true);
  assert.equal(harness.sends[0].body.local_revision, 1);
  assert.equal(harness.sends[0].body.payment, undefined,
    'the current offline payment must not be applied to the older create snapshot');
  assert.deepEqual(harness.sends[0].body.items, buildDineInPayload(order).items);
  assert.equal(harness.order.serverOrderId, DINEIN_SERVER_ID);
  assert.equal(harness.order.serverLocalRevision, 1);
  assert.equal(harness.order.localRevision, 2);
  assert.deepEqual(harness.order.pendingDineInAppends[0].items, [added]);
  assert.equal(harness.order.pendingDineInAppends[0].baseServerRevision, 1);
  assert.equal(harness.order.pendingDineInAppends[0].localRevision, 2);
  assert.equal(harness.order.syncStatus, 'pending');
});


test('initial Dine-in snapshot remains the create revision when additions were saved before the first online sync', async () => {
  const base = initialDineInCreateOrder();
  const added = { productId: 'product-added-before-sync', variantId: 'variant-added-before-sync', quantity: 1, price: 150 };
  const order = {
    ...base,
    localRevision: 2,
    items: [...base.items, added],
    subtotal: 550,
    total: 550
  };
  const harness = createDineInCreateHarness(order);
  const result = await harness.dispatcher.dispatch(order.localOrderId);
  assert.equal(result.handled, true);
  assert.equal(harness.sends[0].body.local_revision, 1);
  assert.equal(harness.sends[0].body.items.length, 1);
  assert.equal(harness.order.serverLocalRevision, 1);
  assert.equal(harness.order.pendingDineInAppends[0].baseServerRevision, 1);
  assert.equal(harness.order.pendingDineInAppends[0].localRevision, 2);
  assert.deepEqual(harness.order.pendingDineInAppends[0].items, [added]);
});

test('initial Dine-in create retry reuses the exact frozen request after a network interruption', async () => {
  let interrupted = true;
  const order = initialDineInCreateOrder();
  const harness = createDineInCreateHarness(order, {
    sendRequest: async request => {
      if (interrupted) {
        interrupted = false;
        throw Object.assign(new Error('network interruption'), { name: 'TypeError' });
      }
      return {
        ok: true,
        order_id: DINEIN_SERVER_ID,
        local_order_id: order.syncOrderId,
        local_revision: 1,
        fulfillment_type: 'dine_in',
        status: 'new',
        payment_status: 'unpaid',
        total: 400,
        paid_amount: 0,
        balance_due: 400
      };
    }
  });
  await assert.rejects(harness.dispatcher.dispatch(order.localOrderId), { name: 'TypeError' });
  const frozen = cloneForTest(harness.queue.operations[0].request);
  const result = await harness.dispatcher.dispatch(order.localOrderId);
  assert.equal(result.handled, true);
  assert.deepEqual(harness.sends[0], frozen);
  assert.deepEqual(harness.sends[1], frozen);
  assert.equal(harness.queue.lastAcknowledgedOperationId, order.syncOrderId);
});

test('initial Dine-in create rejects non-additive table changes before any network send', async () => {
  const order = initialDineInCreateOrder();
  const harness = createDineInCreateHarness(order);
  harness.setOrder({ ...order, tableId: 'table-5', tableNumber: 'Table 5' });
  await assert.rejects(harness.dispatcher.dispatch(order.localOrderId), {
    code: 'POS_OUTBOX_DINEIN_CREATE_CORE_DRIFT'
  });
  assert.equal(harness.sends.length, 0);
});

test('initial Dine-in create can carry the exact local full-payment request when no newer items exist', async () => {
  const order = initialDineInCreateOrder({
    status: 'Completed',
    paymentStatus: 'Paid',
    paidAmount: 400,
    balanceDue: 0,
    localDineInPaidAmount: 400,
    localDineInClosedPendingSync: true,
    localDineInPaymentSyncState: 'pending',
    pendingPayment: { requestId: PAYMENT_ID, amount: 400, method: 'cash' }
  });
  const harness = createDineInCreateHarness(order, {
    response: {
      ok: true,
      order_id: DINEIN_SERVER_ID,
      order_number: 'FC-DINEIN-CREATE-1',
      local_order_id: order.syncOrderId,
      local_revision: 1,
      fulfillment_type: 'dine_in',
      status: 'completed',
      payment_status: 'paid',
      total: 400,
      paid_amount: 400,
      balance_due: 0,
      request_id: PAYMENT_ID,
      amount: 400,
      payment_method: 'cash',
      payment_id: PAYMENT_LEDGER_ID
    }
  });
  const result = await harness.dispatcher.dispatch(order.localOrderId);
  assert.equal(result.handled, true);
  assert.equal(harness.sends[0].body.payment.request_id, PAYMENT_ID);
  assert.equal(harness.order.localDineInPaymentSyncState, 'confirmed');
  assert.equal(harness.order.pendingPayment, undefined);
  assert.equal(harness.order.syncStatus, 'synced');
});

test('local-first Dine-in append prices from its pinned catalog after the current menu changes', async () => {
  const order = dineInOrder();
  order.dineInLifecycleVersion = 2;
  order.dineInBranchId = 'branch-1';
  order.catalogLeaseToken = 'signed-lease-for-publication-47';
  order.pendingDineInAppends[0].fullOrderSnapshot.dineInLifecycleVersion = 2;
  order.pendingDineInAppends[0].fullOrderSnapshot.dineInBranchId = 'branch-1';
  order.pendingDineInAppends[0].fullOrderSnapshot.catalogLeaseToken = order.catalogLeaseToken;

  const currentSnapshot = {
    schemaVersion: 3, publicationId: 'publication-48', publicationNumber: 48,
    versionId: 'version-48', productPrice: 999
  };
  const pinnedSnapshot = {
    schemaVersion: 3, publicationId: 'publication-47', publicationNumber: 47,
    versionId: 'version-47', productPrice: 400
  };
  const resolved = [];
  const used = [];
  const harness = createDineInHarness(order, {
    snapshot: currentSnapshot,
    resolveSnapshot: async source => {
      resolved.push(source.catalogPublicationId);
      return pinnedSnapshot;
    },
    buildSyncPayload: (source, snapshot) => {
      used.push(snapshot);
      return {
        ...buildDineInPayload(source),
        ...(source.dineInLifecycleVersion === 2 ? {
          dine_in_lifecycle_version: 2,
          catalog_lease_token: source.catalogLeaseToken
        } : {}),
        pricedAgainstPublication: snapshot.publicationId,
        pinnedUnitPrice: snapshot.productPrice
      };
    }
  });
  const result = await harness.dispatcher.dispatch(DINEIN_LOCAL_ID);
  assert.equal(result.handled, true);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0], 'publication-47');
  assert.ok(used.length >= 2);
  assert.ok(used.every(snapshot => snapshot === pinnedSnapshot));
  assert.equal(used.some(snapshot => snapshot === currentSnapshot), false);
  assert.equal(harness.sends[0].body.pricedAgainstPublication, 'publication-47');
  assert.equal(harness.sends[0].body.pinnedUnitPrice, 400);
  assert.equal(harness.sends[0].body.catalog_lease_token, order.catalogLeaseToken,
    'the original signed lease remains attached to the order while its price comes from the pinned publication');
});

test('Dine-in append freezes the exact V3 amendment request and atomically acknowledges its watermark', async () => {
  const harness = createDineInHarness(dineInOrder());
  const result = await harness.dispatcher.dispatch(DINEIN_LOCAL_ID);
  assert.equal(result.handled, true);
  assert.equal(result.sent, 1);
  assert.equal(harness.sends.length, 1);
  const body = harness.sends[0].body;
  assert.equal(body.amendment_mode, 'append');
  assert.equal(body.base_server_revision, 5);
  assert.equal(body.amendment_request_id, DINEIN_APPEND_1);
  assert.equal(body.local_revision, 6);
  assert.equal(body.local_order_id, DINEIN_SYNC_ID);
  assert.equal(body.fulfillment_type, 'dine_in');
  assert.deepEqual(body.full_order_items, buildDineInPayload({
    ...dineInOrder().pendingDineInAppends[0].fullOrderSnapshot,
    items: dineInOrder().pendingDineInAppends[0].fullItems
  }).items);
  assert.equal(harness.queue.operations.length, 0);
  assert.equal(harness.queue.lastAcknowledgedSequence, 1);
  assert.equal(harness.queue.lastAcknowledgedOperationId, DINEIN_APPEND_1);
  assert.equal(harness.order.serverLocalRevision, 6);
  assert.equal(harness.order.pendingDineInAppends, undefined);
  assert.equal(harness.order.syncStatus, 'synced');
  assert.equal(harness.order.lastCommittedDineInAppend.requestId, DINEIN_APPEND_1);
  assert.equal(harness.order.lastCommittedDineInAppend.outboxRequest.body.amendment_request_id, DINEIN_APPEND_1);
});

test('Dine-in append retry reuses the exact frozen request after a network interruption', async () => {
  let failFirst = true;
  const harness = createDineInHarness(dineInOrder(), {
    sendRequest: async request => {
      if (failFirst) { failFirst = false; throw Object.assign(new Error('network interruption'), { name: 'TypeError' }); }
      return {
        ok: true, order_id: DINEIN_SERVER_ID, local_order_id: DINEIN_SYNC_ID,
        local_revision: request.body.local_revision, fulfillment_type: 'dine_in',
        amendment_request_id: request.body.amendment_request_id, status: 'new',
        payment_status: 'unpaid', total: 700, paid_amount: 0, balance_due: 700
      };
    }
  });
  await assert.rejects(harness.dispatcher.dispatch(DINEIN_LOCAL_ID), { name: 'TypeError' });
  const frozen = harness.queue.operations[0].request;
  assert.ok(frozen);
  const result = await harness.dispatcher.dispatch(DINEIN_LOCAL_ID);
  assert.equal(result.handled, true);
  assert.deepEqual(harness.sends[0], harness.sends[1]);
  assert.deepEqual(harness.sends[1], frozen);
});

test('wrong Dine-in amendment correlation preserves the frozen operation for retry/review', async () => {
  const harness = createDineInHarness(dineInOrder(), {
    response: {
      ok: true, order_id: DINEIN_SERVER_ID, local_order_id: DINEIN_SYNC_ID,
      local_revision: 6, fulfillment_type: 'dine_in',
      amendment_request_id: DINEIN_APPEND_2, status: 'new',
      payment_status: 'unpaid', total: 700, paid_amount: 0, balance_due: 700
    }
  });
  await assert.rejects(harness.dispatcher.dispatch(DINEIN_LOCAL_ID), {
    code: 'POS_DINE_IN_APPEND_ACK_MISMATCH'
  });
  assert.equal(harness.queue.operations.length, 1);
  assert.equal(harness.queue.operations[0].operationId, DINEIN_APPEND_1);
  assert.ok(harness.queue.operations[0].request);
});

test('Dine-in append dispatcher refuses a changed table/core snapshot before sending', async () => {
  const changed = dineInOrder({ tableId: 'table-5', tableNumber: 'Table 5' });
  const harness = createDineInHarness(changed);
  await assert.rejects(harness.dispatcher.dispatch(DINEIN_LOCAL_ID), {
    code: 'POS_OUTBOX_DINEIN_APPEND_CORE_DRIFT'
  });
  assert.equal(harness.sends.length, 0);
  assert.equal(harness.queue.operations.length, 1);
  assert.equal(harness.queue.operations[0].operationId, DINEIN_APPEND_1);
});

test('Dine-in append dispatcher preserves a new offline tail while earlier append is in flight', async () => {
  const second = dineInAppendRow(DINEIN_APPEND_2, 6, 'new-2');
  const harness = createDineInHarness(dineInOrder(), {
    onSend: async (_request, state) => {
      if (harnessSendCounter++ === 0) state.appendTail(second);
    },
    sendRequest: async request => ({
      ok: true, order_id: DINEIN_SERVER_ID, local_order_id: DINEIN_SYNC_ID,
      local_revision: request.body.local_revision, fulfillment_type: 'dine_in',
      amendment_request_id: request.body.amendment_request_id, status: 'new',
      payment_status: 'unpaid', total: 700, paid_amount: 0, balance_due: 700
    })
  });
  const result = await harness.dispatcher.dispatch(DINEIN_LOCAL_ID);
  assert.equal(result.sent, 2);
  assert.equal(harness.sends.length, 2);
  assert.deepEqual(harness.sends.map(request => request.body.amendment_request_id), [DINEIN_APPEND_1, DINEIN_APPEND_2]);
  assert.deepEqual(harness.sends.map(request => request.body.base_server_revision), [5, 6]);
  assert.equal(harness.order.serverLocalRevision, 7);
  assert.equal(harness.order.pendingDineInAppends, undefined);
  assert.equal(harness.queue.lastAcknowledgedSequence, 2);
});

test('Dine-in append dispatcher rejects non-Dine-in orders without a send', async () => {
  const order = dineInOrder({ fulfillmentType: 'Takeaway', pendingDineInAppends: [] });
  const harness = createDineInHarness(order);
  const result = await harness.dispatcher.dispatch(DINEIN_LOCAL_ID);
  assert.equal(result.handled, false);
  assert.equal(result.notEligible, true);
  assert.equal(harness.sends.length, 0);
});

test('Dine-in append dispatcher rejects unlinked Dine-in orders without a send', async () => {
  const order = dineInOrder({
    serverOrderId: '',
    serverLocalOrderId: '',
    pendingDineInAppends: []
  });
  const harness = createDineInHarness(order);
  const result = await harness.dispatcher.dispatch(DINEIN_LOCAL_ID);
  assert.equal(result.handled, false);
  assert.equal(result.notEligible, true);
  assert.equal(harness.sends.length, 0);
});

test('Dine-in append with an attached payment requires exact append and full-payment acknowledgement', async () => {
  const paymentOrder = dineInOrder({
    pendingPayment: { requestId: DINEIN_PAYMENT_ID, amount: 700, method: 'cash' },
    localDineInClosedPendingSync: true,
    localDineInPaidAmount: 700,
    status: 'Completed',
    paymentStatus: 'Paid',
    paidAmount: 700,
    balanceDue: 0
  });
  const harness = createDineInHarness(paymentOrder, {
    response: {
      ok: true, order_id: DINEIN_SERVER_ID, local_order_id: DINEIN_SYNC_ID,
      local_revision: 6, fulfillment_type: 'dine_in',
      amendment_request_id: DINEIN_APPEND_1, status: 'completed',
      payment_status: 'paid', total: 700, paid_amount: 700, balance_due: 0,
      request_id: DINEIN_PAYMENT_ID, amount: 700, payment_method: 'cash',
      payment_id: DINEIN_PAYMENT_LEDGER_ID
    }
  });
  const result = await harness.dispatcher.dispatch(DINEIN_LOCAL_ID);
  assert.equal(result.handled, true);
  assert.equal(harness.sends[0].body.payment.request_id, DINEIN_PAYMENT_ID);
  assert.equal(harness.order.localDineInClosedPendingSync, false);
  assert.equal(harness.order.pendingPayment, undefined);
  assert.equal(harness.order.paymentStatus, 'Paid');
  assert.equal(harness.queue.operations.length, 0);
});


function dineInSettlementOrder(overrides = {}) {
  return {
    ...dineInOrder(),
    serverLocalRevision: 5,
    localRevision: 5,
    status: 'Completed',
    paymentStatus: 'Paid',
    paidAmount: 700,
    balanceDue: 0,
    total: 700,
    localDineInPaidAmount: 700,
    localDineInClosedPendingSync: true,
    localDineInPaymentSyncState: 'pending',
    localDineInPaidAt: '2026-12-15T10:00:00.000Z',
    pendingPayment: { requestId: DINEIN_PAYMENT_ID, amount: 700, method: 'cash' },
    pendingDineInAppends: undefined,
    ...overrides
  };
}

function createDineInSettleHarness(initialOrder, options = {}) {
  let order = cloneForTest(initialOrder);
  let queue = Outbox.wrapLegacyQueueRow(initialOrder);
  const sends = [];
  const store = {
    async ensureEnvelope(localOrderId) {
      assert.equal(localOrderId, DINEIN_LOCAL_ID);
      if (!(Number(queue.outboxSchemaVersion) > 0)) queue = Outbox.wrapLegacyQueueRow(queue);
      return queue;
    },
    async read(localOrderId) {
      assert.equal(localOrderId, DINEIN_LOCAL_ID);
      return { order: cloneForTest(order), queue: cloneForTest(queue) };
    },
    async attachRequest(localOrderId, operationId, request) {
      queue = Outbox.attachRequest(queue, operationId, request);
      const operation = queue.operations.find(row => row.operationId === operationId);
      return { order: cloneForTest(order), queue: cloneForTest(queue), operation: cloneForTest(operation) };
    },
    async updateOperation(localOrderId, operationId, changes, orderChanges) {
      queue = Outbox.updateOperation(queue, operationId, changes);
      order = { ...order, ...cloneForTest(orderChanges || {}) };
      return { order: cloneForTest(order), queue: cloneForTest(queue) };
    },
    async acknowledgeOperation(localOrderId, acknowledgement, orderUpdater) {
      const acknowledged = cloneForTest(queue.operations[0]);
      queue = Outbox.acknowledgeOperation(queue, acknowledgement);
      const nextOrder = typeof orderUpdater === 'function'
        ? orderUpdater(cloneForTest(order), acknowledged)
        : { ...order, ...cloneForTest(orderUpdater || {}) };
      if (nextOrder && typeof nextOrder.then === 'function') throw new Error('async updater is not supported in this harness');
      order = cloneForTest(nextOrder);
      return { order: cloneForTest(order), queue: cloneForTest(queue), acknowledgedOperation: acknowledged };
    }
  };
  const dispatcher = Dispatch.createDineInSettleDispatcher({
    outbox: Outbox,
    store,
    sendRequest: async request => {
      sends.push(cloneForTest(request));
      if (options.sendRequest) return options.sendRequest(request, sends.length);
      return cloneForTest(options.response || {
        ok: true,
        already_processed: false,
        order_id: DINEIN_SERVER_ID,
        local_order_id: DINEIN_SYNC_ID,
        local_revision: 5,
        fulfillment_type: 'dine_in',
        status: 'completed',
        payment_status: 'paid',
        total: 700,
        paid_amount: 700,
        balance_due: 0,
        request_id: DINEIN_PAYMENT_ID,
        amount: 700,
        payment_method: 'cash',
        payment_method_summary: 'cash',
        payment_id: DINEIN_PAYMENT_LEDGER_ID
      });
    },
    acknowledgementMatches: SyncV3.acknowledgementMatches,
    acknowledgeLocalPayment: OfflineQueue.acknowledgeLocalPayment,
    now: () => new Date('2026-12-15T10:05:00.000Z')
  });
  return {
    dispatcher, store, sends,
    get order() { return cloneForTest(order); },
    get queue() { return cloneForTest(queue); }
  };
}

test('Dine-in payment-only settlement freezes the dedicated request and atomically acknowledges local payment', async () => {
  const harness = createDineInSettleHarness(dineInSettlementOrder());
  const result = await harness.dispatcher.dispatch(DINEIN_LOCAL_ID);
  assert.equal(result.handled, true);
  assert.equal(result.sent, 1);
  assert.equal(harness.sends.length, 1);
  const body = harness.sends[0].body;
  assert.equal(body.action, 'settle_dinein_payment');
  assert.equal(body.order_id, DINEIN_SERVER_ID);
  assert.equal(body.local_order_id, DINEIN_SYNC_ID);
  assert.equal(body.local_revision, 5);
  assert.equal(body.request_id, DINEIN_PAYMENT_ID);
  assert.equal(body.amount, 700);
  assert.equal(body.payment_method, 'cash');
  assert.equal(Object.hasOwn(body, 'items'), false);
  assert.equal(Object.hasOwn(body, 'full_order_items'), false);
  assert.equal(Object.hasOwn(body, 'amendment_mode'), false);
  assert.equal(harness.queue.operations.length, 0);
  assert.equal(harness.queue.lastAcknowledgedSequence, 1);
  assert.equal(harness.queue.lastAcknowledgedOperationId, DINEIN_PAYMENT_ID);
  assert.equal(harness.order.localDineInClosedPendingSync, false);
  assert.equal(harness.order.localDineInPaymentSyncState, 'confirmed');
  assert.equal(harness.order.pendingPayment, undefined);
  assert.equal(harness.order.paymentStatus, 'Paid');
  assert.equal(harness.order.serverPaymentStatus, 'paid');
  assert.equal(harness.order.syncStatus, 'synced');
});

test('Dine-in payment-only retry reuses the same frozen settlement request after network interruption', async () => {
  let failFirst = true;
  const harness = createDineInSettleHarness(dineInSettlementOrder(), {
    sendRequest: async request => {
      if (failFirst) { failFirst = false; throw Object.assign(new Error('network interruption'), { name: 'TypeError' }); }
      return {
        ok: true,
        order_id: DINEIN_SERVER_ID,
        local_order_id: DINEIN_SYNC_ID,
        local_revision: 5,
        fulfillment_type: 'dine_in',
        status: 'completed',
        payment_status: 'paid',
        total: 700,
        paid_amount: 700,
        balance_due: 0,
        request_id: DINEIN_PAYMENT_ID,
        amount: 700,
        payment_method: 'cash',
        payment_method_summary: 'cash',
        payment_id: DINEIN_PAYMENT_LEDGER_ID
      };
    }
  });
  await assert.rejects(harness.dispatcher.dispatch(DINEIN_LOCAL_ID), { name: 'TypeError' });
  const frozen = harness.queue.operations[0].request;
  assert.ok(frozen);
  const result = await harness.dispatcher.dispatch(DINEIN_LOCAL_ID);
  assert.equal(result.handled, true);
  assert.deepEqual(harness.sends[0], harness.sends[1]);
  assert.deepEqual(harness.sends[1], frozen);
});

test('wrong Dine-in settlement identity or payment correlation never clears the local payment', async () => {
  const harness = createDineInSettleHarness(dineInSettlementOrder(), {
    response: {
      ok: true,
      order_id: DINEIN_SERVER_ID,
      local_order_id: DINEIN_SYNC_ID,
      local_revision: 5,
      fulfillment_type: 'dine_in',
      status: 'completed',
      payment_status: 'paid',
      total: 700,
      paid_amount: 700,
      balance_due: 0,
      request_id: 'ac000000-0000-4000-8000-000000000001',
      amount: 700,
      payment_method: 'cash',
      payment_id: DINEIN_PAYMENT_LEDGER_ID
    }
  });
  await assert.rejects(harness.dispatcher.dispatch(DINEIN_LOCAL_ID), {
    code: 'POS_DINE_IN_PAYMENT_ACK_MISMATCH'
  });
  assert.equal(harness.queue.operations.length, 1);
  assert.equal(harness.queue.operations[0].operationId, DINEIN_PAYMENT_ID);
  assert.ok(harness.queue.operations[0].request);
  assert.equal(harness.order.localDineInClosedPendingSync, true);
  assert.equal(harness.order.pendingPayment.requestId, DINEIN_PAYMENT_ID);
});

test('Dine-in payment-only dispatcher refuses revision drift and append queues', async () => {
  const changedRevision = createDineInSettleHarness(dineInSettlementOrder({ localRevision: 6 }));
  await assert.rejects(changedRevision.dispatcher.dispatch(DINEIN_LOCAL_ID), {
    code: 'POS_OUTBOX_DINEIN_SETTLE_LOCAL_MISMATCH'
  });
  assert.equal(changedRevision.sends.length, 0);

  const appendPending = createDineInSettleHarness(dineInSettlementOrder({
    localRevision: 6,
    pendingDineInAppends: [dineInAppendRow(DINEIN_APPEND_1, 5, 'new-1')]
  }));
  const result = await appendPending.dispatcher.dispatch(DINEIN_LOCAL_ID);
  assert.equal(result.notEligible, true);
  assert.equal(appendPending.sends.length, 0);
});



test('legacy status queue compaction and acknowledgement are atomic per intent', () => {
  const appRoot = path.resolve(__dirname, '..');
  const html = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf8');
  assert.equal(html.split('async function compactStatusQueue(').length - 1, 1,
    'only one status queue compaction implementation should exist');
  const compactStart = html.indexOf('async function compactStatusQueue(');
  const compactEnd = html.indexOf('async function loadStatusOverrides(', compactStart);
  const compact = html.slice(compactStart, compactEnd);
  assert.ok(compact.includes("db.transaction([STORES.statusQueue],'readwrite')"));
  assert.ok(compact.includes('store.getAll()'));
  assert.ok(compact.includes('store.clear()'));
  assert.ok(compact.includes('store.put(clean)'));
  assert.ok(!compact.includes('await all(STORES.statusQueue)'));
  assert.ok(!compact.includes('await del(STORES.statusQueue'));
  const ackStart = html.indexOf('async function acknowledgeStatusQueueIntent(');
  const ackEnd = html.indexOf('async function syncStatusUpdates(', ackStart);
  const acknowledge = html.slice(ackStart, ackEnd);
  assert.ok(acknowledge.includes("db.transaction([STORES.statusQueue],'readwrite')"));
  assert.ok(acknowledge.includes('store.get(key)'));
  assert.ok(acknowledge.includes('currentIntent!==expectedIntent||currentStatus!==expectedStatus'));
  assert.ok(acknowledge.includes('store.delete(key)'));
  const syncStart = html.indexOf('async function syncStatusUpdates(');
  const syncEnd = html.indexOf('function showPage(', syncStart);
  const sync = html.slice(syncStart, syncEnd);
  assert.ok(sync.includes('acknowledgeStatusQueueIntent(orderKey,sentIntent,sentStatus)'));
  assert.ok(!sync.includes('await del(STORES.statusQueue,orderKey)'));
});


test('Dine-in table transfer cannot mutate a Production-linked or frozen initial create', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const start = html.indexOf('async function transferActiveDineCheckToTable(');
  const end = html.indexOf('async function ', start + 20);
  assert.ok(start >= 0 && end > start, 'table transfer function must exist');
  const body = html.slice(start, end);
  const productionGuard = body.indexOf('if(order.serverOrderId||order.serverLocalOrderId)');
  const queueRead = body.indexOf('const transferQueue=await get(STORES.queue,order.localOrderId)');
  const frozenGuard = body.indexOf('if(hasVersionedCreatePending||createSyncInFlight)');
  const tableMutation = body.indexOf('order.tableId=target.id');
  assert.ok(productionGuard > 0 && queueRead > productionGuard && frozenGuard > queueRead,
    'Production identity and prepared-create checks must run before rebase or local changes');
  assert.ok(tableMutation > frozenGuard,
    'A table mutation must only happen after the transfer safety guards pass');
  assert.ok(body.includes('rebaseInitialDineInTable'),
    'The safe pre-create local rebase path should remain available');
});


const DELIVERY_LOCAL_ID='LOCAL-DELIVERY-COLLECT-001';
const DELIVERY_SYNC_ID='a8000000-0000-4000-8000-000000000001';
const DELIVERY_SERVER_ID='a9000000-0000-4000-8000-000000000001';
const DELIVERY_PAYMENT_ID='aa000000-0000-4000-8000-000000000001';
const DELIVERY_LEDGER_ID='ab000000-0000-4000-8000-000000000001';

function deliveryCollectionOrder(overrides = {}) {
  return {
    orderSource:'POS',
    localOrderId:DELIVERY_LOCAL_ID,
    localRevision:1,
    syncOrderId:DELIVERY_SYNC_ID,
    serverOrderId:DELIVERY_SERVER_ID,
    serverOrderNumber:'FC-DELIVERY-COLLECT-1',
    fulfillmentType:'Delivery',
    status:'Delivered',
    serverStatus:'delivered',
    serverPaymentStatus:'unpaid',
    serverPaidAmount:0,
    serverBalanceDue:50,
    total:150,
    balanceDue:50,
    paymentStatus:'Unpaid',
    paidAmount:0,
    pendingPayment:{requestId:DELIVERY_PAYMENT_ID,amount:50,method:'bank'},
    syncStatus:'pending',
    syncAttempts:0,
    lastSyncError:'',
    nextSyncAt:0,
    createdAt:'2026-12-16T09:00:00.000Z',
    updatedAt:'2026-12-16T09:10:00.000Z',
    ...overrides
  };
}

function createDeliveryCollectHarness(initialOrder, options = {}) {
  let order=cloneForTest(initialOrder);
  let queue=Outbox.wrapLegacyQueueRow(initialOrder);
  const sends=[];
  const store={
    async ensureEnvelope(localOrderId){
      assert.equal(localOrderId,DELIVERY_LOCAL_ID);
      if(!(Number(queue.outboxSchemaVersion)>0))queue=Outbox.wrapLegacyQueueRow(queue);
      return {order:cloneForTest(order),queue:cloneForTest(queue)};
    },
    async read(localOrderId){
      assert.equal(localOrderId,DELIVERY_LOCAL_ID);
      return {order:cloneForTest(order),queue:cloneForTest(queue)};
    },
    async attachRequest(localOrderId,operationId,request){
      queue=Outbox.attachRequest(queue,operationId,request);
      const operation=queue.operations.find(row=>row.operationId===operationId);
      return {order:cloneForTest(order),queue:cloneForTest(queue),operation:cloneForTest(operation)};
    },
    async updateOperation(localOrderId,operationId,changes,orderChanges){
      queue=Outbox.updateOperation(queue,operationId,changes);
      order={...order,...cloneForTest(orderChanges||{})};
      return {order:cloneForTest(order),queue:cloneForTest(queue)};
    },
    async acknowledgeOperation(localOrderId,acknowledgement,orderUpdater){
      const acknowledged=cloneForTest(queue.operations[0]);
      queue=Outbox.acknowledgeOperation(queue,acknowledgement);
      const nextOrder=typeof orderUpdater==='function'
        ?orderUpdater(cloneForTest(order),acknowledged)
        :{...order,...cloneForTest(orderUpdater||{})};
      order=cloneForTest(nextOrder);
      return {order:cloneForTest(order),queue:cloneForTest(queue),acknowledgedOperation:acknowledged};
    }
  };
  const dispatcher=Dispatch.createDeliveryCollectDispatcher({
    outbox:Outbox,
    store,
    sendRequest:async request=>{
      sends.push(cloneForTest(request));
      if(options.sendRequest)return options.sendRequest(request,sends.length);
      return cloneForTest(options.response||{
        ok:true,already_processed:false,
        order_id:DELIVERY_SERVER_ID,
        request_id:DELIVERY_PAYMENT_ID,
        amount:50,
        payment_method:'bank',
        payment_id:DELIVERY_LEDGER_ID,
        order_status:'completed',
        payment_status:'paid',
        paid_amount:150,
        balance_due:0,
        payment_method_summary:'mixed',
        completed:true
      });
    },
    now:()=>new Date('2026-12-16T09:12:00.000Z')
  });
  return {
    dispatcher,store,sends,
    get order(){return cloneForTest(order);},
    get queue(){return cloneForTest(queue);},
    setOrder(value){order=cloneForTest(value);}
  };
}

test('Delivery collection freezes the full-balance request and atomically acknowledges the payment ledger',async()=>{
  const harness=createDeliveryCollectHarness(deliveryCollectionOrder());
  const result=await harness.dispatcher.dispatch(DELIVERY_LOCAL_ID);
  assert.equal(result.handled,true);
  assert.equal(result.sent,1);
  assert.equal(harness.sends.length,1);
  assert.deepEqual(harness.sends[0].body,{
    action:'collect_payment',
    order_id:DELIVERY_SERVER_ID,
    amount:50,
    payment_method:'bank',
    request_id:DELIVERY_PAYMENT_ID
  });
  assert.equal(harness.queue.operations.length,0);
  assert.equal(harness.queue.lastAcknowledgedSequence,1);
  assert.equal(harness.queue.lastAcknowledgedOperationId,DELIVERY_PAYMENT_ID);
  assert.equal(harness.order.pendingPayment,null);
  assert.equal(harness.order.serverStatus,'completed');
  assert.equal(harness.order.serverPaymentStatus,'paid');
  assert.equal(harness.order.serverPaidAmount,150);
  assert.equal(harness.order.serverBalanceDue,0);
  assert.equal(harness.order.status,'Completed');
  assert.equal(harness.order.paymentStatus,'Paid');
  assert.equal(harness.order.syncStatus,'synced');
});

test('Delivery collection lost acknowledgement survives reload and retries the same frozen payment request',async()=>{
  let failFirst=true;
  const harness=createDeliveryCollectHarness(deliveryCollectionOrder(),{
    sendRequest:async()=>{
      if(failFirst){failFirst=false;throw Object.assign(new Error('network interruption after server accepted payment'),{name:'TypeError'});}
      return {
        ok:true,already_processed:true,
        order_id:DELIVERY_SERVER_ID,request_id:DELIVERY_PAYMENT_ID,
        amount:50,payment_method:'bank',payment_id:DELIVERY_LEDGER_ID,
        order_status:'completed',payment_status:'paid',paid_amount:150,
        balance_due:0,payment_method_summary:'mixed',completed:true
      };
    }
  });
  await assert.rejects(harness.dispatcher.dispatch(DELIVERY_LOCAL_ID),{name:'TypeError'});
  const frozen=harness.queue.operations[0].request;
  assert.ok(frozen);
  const retry=await harness.dispatcher.dispatch(DELIVERY_LOCAL_ID);
  assert.equal(retry.handled,true);
  assert.equal(harness.sends.length,2);
  assert.deepEqual(harness.sends[0],harness.sends[1]);
  assert.deepEqual(harness.sends[1],frozen);
  assert.equal(harness.queue.lastAcknowledgedOperationId,DELIVERY_PAYMENT_ID);
  assert.equal(harness.order.pendingPayment,null);
});

test('wrong Delivery payment acknowledgement cannot clear the saved payment operation',async()=>{
  const harness=createDeliveryCollectHarness(deliveryCollectionOrder(),{
    response:{
      ok:true,order_id:DELIVERY_SERVER_ID,
      request_id:'ac000000-0000-4000-8000-000000000001',
      amount:50,payment_method:'bank',payment_id:DELIVERY_LEDGER_ID,
      order_status:'completed',payment_status:'paid',paid_amount:150,
      balance_due:0,completed:true
    }
  });
  await assert.rejects(harness.dispatcher.dispatch(DELIVERY_LOCAL_ID),{code:'POS_DELIVERY_PAYMENT_ACK_MISMATCH'});
  assert.equal(harness.queue.operations.length,1);
  assert.equal(harness.queue.operations[0].operationId,DELIVERY_PAYMENT_ID);
  assert.ok(harness.queue.operations[0].request);
  assert.equal(harness.order.pendingPayment.requestId,DELIVERY_PAYMENT_ID);
  assert.equal(harness.order.syncStatus,'syncing');
});

test('Delivery collection is refused when Delivered status or the saved balance drifts before dispatch',async()=>{
  const beforeDelivered=createDeliveryCollectHarness(deliveryCollectionOrder());
  beforeDelivered.setOrder({...beforeDelivered.order,status:'Pending',serverStatus:'new'});
  await assert.rejects(beforeDelivered.dispatcher.dispatch(DELIVERY_LOCAL_ID),{code:'POS_OUTBOX_DELIVERY_COLLECT_LOCAL_MISMATCH'});
  assert.equal(beforeDelivered.sends.length,0);
  assert.equal(beforeDelivered.queue.operations[0].operationId,DELIVERY_PAYMENT_ID);

  const changedBalance=createDeliveryCollectHarness(deliveryCollectionOrder());
  changedBalance.setOrder({...changedBalance.order,serverBalanceDue:75});
  await assert.rejects(changedBalance.dispatcher.dispatch(DELIVERY_LOCAL_ID),{code:'POS_OUTBOX_DELIVERY_COLLECT_LOCAL_MISMATCH'});
  assert.equal(changedBalance.sends.length,0);
  assert.equal(changedBalance.queue.operations[0].operationId,DELIVERY_PAYMENT_ID);
});


test('POS Delivery cashier collection commits a durable outbox request while Website orders keep their direct flow',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
  const findStart=html.indexOf('async function findLocalPosDeliveryOrder(');
  const openStart=html.indexOf('async function openPaymentCollection(',findStart);
  const submitStart=html.indexOf('async function submitOrderPaymentCollection(',openStart);
  const returnStart=html.indexOf('async function confirmDeliveryReturn(',submitStart);
  assert.ok(findStart>=0&&openStart>findStart&&submitStart>openStart&&returnStart>submitStart);
  const lookup=html.slice(findStart,openStart);
  const open=html.slice(openStart,submitStart);
  const submit=html.slice(submitStart,returnStart);
  assert.match(lookup,/orderSource\|\|''\)\.toUpperCase\(\)==='POS'/);
  assert.match(lookup,/serverOrderId\|\|''\)===key/);
  assert.match(open,/pending\?\.requestId/);
  assert.match(open,/localOrderId:local\?\.localOrderId/);
  assert.match(open,/sent:Boolean\(pending\)/);
  assert.ok(submit.indexOf('posOrderOutboxStore.appendOperation(')>0,
    'the POS payment intent and durable operation must be saved before synchronization');
  assert.ok(submit.indexOf('window.FlameChickPosOrderOutbox.createOperation(')<
    submit.indexOf('posOrderOutboxStore.appendOperation('));
  assert.ok(submit.indexOf('await posOrderOutboxStore.appendOperation(')<
    submit.indexOf('const result=await syncPending()'));
  assert.match(submit,/pendingPayment:savedPayment/);
  assert.match(submit,/state\.posLocal&&state\.localOrderId/);
  assert.match(submit,/pendingPayment==null/);
  assert.match(submit,/action:'collect_payment'/,
    'the Website-origin fallback retains the existing Order API collection route');
  assert.match(submit,/Website-origin Delivery orders have no POS receipt/);
  const syncStart=html.indexOf('async function syncPendingUnifiedPosOrderPass(){');
  const syncEnd=html.indexOf('async function syncPendingUnifiedPosOrders()',syncStart);
  const sync=html.slice(syncStart,syncEnd);
  const collectionDispatch=sync.indexOf('if(isDelivery&&order.serverOrderId&&order.pendingPayment)');
  const catalogCheck=sync.indexOf('Number(order.catalogVersion)!==Number(catalogSnapshot?.publicationNumber)');
  assert.ok(collectionDispatch>0&&catalogCheck>collectionDispatch,
    'post-Delivered payment replay must run before catalog-version checks');
  assert.match(sync,/deliveryCollectionQueueIds/);
  assert.match(sync,/if\(!catalogReady\)/,
    'a pending financial acknowledgement remains retryable even when the menu snapshot is unavailable');
});


test('POS Delivery payment modal restores its durable request and never starts a second payment ID',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
  const openStart=html.indexOf('async function openPaymentCollection(');
  const submitStart=html.indexOf('async function submitOrderPaymentCollection(',openStart);
  const end=html.indexOf('async function confirmDeliveryReturn(',submitStart);
  const open=html.slice(openStart,submitStart);
  const submit=html.slice(submitStart,end);
  assert.ok(openStart>=0&&submitStart>openStart&&end>submitStart);
  assert.ok(open.includes('pendingRequestId||crypto.randomUUID()'));
  assert.ok(open.includes('sent:Boolean(pending)'));
  assert.ok(submit.includes('state.posLocal&&state.localOrderId'));
  assert.ok(submit.includes('posOrderOutboxStore.appendOperation('));
  assert.ok(submit.includes('operationId:state.requestId'));
  assert.ok(submit.includes('kind:\'delivery_collect\''));
  assert.ok(submit.includes('request_id:state.requestId'));
  assert.ok(submit.includes('await syncPending()'));
  assert.ok(submit.indexOf('posOrderOutboxStore.appendOperation(')<submit.indexOf('await syncPending()'));
  assert.ok(submit.includes('Website-origin Delivery orders have no POS receipt/outbox row'));
  assert.ok(submit.includes('flameChickOrderRequest(\'POST\',null,paymentRequest)'),
    'non-POS Website orders keep the existing direct payment route');
});
