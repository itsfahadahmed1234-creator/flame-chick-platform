const assert = require('node:assert/strict');
const test = require('node:test');
const Outbox = require('../order-outbox.js');
const Store = require('../order-outbox-store.js');

const SYNC_ID = 'a1000000-0000-4000-8000-000000000001';
const SERVER_ID = 'a2000000-0000-4000-8000-000000000001';
const CREATE_ID = SYNC_ID;
const APPEND_1 = 'a3000000-0000-4000-8000-000000000001';
const APPEND_2 = 'a3000000-0000-4000-8000-000000000002';
const SETTLE_ID = 'a4000000-0000-4000-8000-000000000001';

function clone(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }

// A small asynchronous IndexedDB transaction model. Reads and writes are
// queued as IDB requests, and staged writes become visible only on commit.
class FakeTransaction {
  constructor(database, names, mode) {
    this.database = database;
    this.names = names;
    this.mode = mode;
    this.error = null;
    this.oncomplete = null;
    this.onerror = null;
    this.onabort = null;
    this.pending = 0;
    this.scheduledCommit = false;
    this.done = false;
    this.aborted = false;
    this.views = new Map();
    for (const name of names) this.views.set(name, new Map(database.data.get(name) || []));
  }
  objectStore(name) {
    if (!this.views.has(name)) throw new Error('NotFoundError: store is outside this transaction');
    const tx = this;
    const keyPath = this.database.keyPaths.get(name) || 'localOrderId';
    return {
      get(key) {
        return tx.request(() => clone(tx.views.get(name).get(key)));
      },
      put(value) {
        if (tx.mode !== 'readwrite') throw new Error('ReadOnlyError');
        const copy = clone(value);
        return tx.request(() => {
          const key = copy && copy[keyPath];
          if (key === undefined || key === null) throw new Error('DataError: key path missing');
          tx.views.get(name).set(key, copy);
          return key;
        });
      },
      delete(key) {
        if (tx.mode !== 'readwrite') throw new Error('ReadOnlyError');
        return tx.request(() => { tx.views.get(name).delete(key); return undefined; });
      }
    };
  }
  request(action) {
    const request = { result: undefined, error: null, onsuccess: null, onerror: null };
    this.pending += 1;
    queueMicrotask(() => {
      if (this.aborted || this.done) return;
      try {
        request.result = action();
        if (typeof request.onsuccess === 'function') request.onsuccess({ target: request });
      } catch (error) {
        request.error = error;
        this.abort(error);
        if (typeof request.onerror === 'function') request.onerror({ target: request });
      }
      this.pending -= 1;
      this.maybeCommit();
    });
    return request;
  }
  abort(error) {
    if (this.done || this.aborted) return;
    this.aborted = true;
    this.error = error || new Error('The transaction was aborted.');
    queueMicrotask(() => {
      if (typeof this.onerror === 'function') this.onerror({ target: this });
      if (typeof this.onabort === 'function') this.onabort({ target: this });
    });
  }
  maybeCommit() {
    if (this.pending !== 0 || this.scheduledCommit || this.done || this.aborted) return;
    this.scheduledCommit = true;
    queueMicrotask(() => {
      this.scheduledCommit = false;
      if (this.pending !== 0 || this.done || this.aborted) return;
      this.done = true;
      if (this.database.abortNextCommit) {
        this.database.abortNextCommit = false;
        this.error = new Error('simulated IndexedDB commit interruption');
        this.aborted = true;
        if (typeof this.onerror === 'function') this.onerror({ target: this });
        if (typeof this.onabort === 'function') this.onabort({ target: this });
        return;
      }
      for (const [name, view] of this.views) this.database.data.set(name, new Map(view));
      if (typeof this.oncomplete === 'function') this.oncomplete({ target: this });
    });
  }
}

class FakeDatabase {
  constructor(seed = {}) {
    this.data = new Map([
      ['orders', new Map(Object.entries(seed.orders || {}).map(([key, value]) => [key, clone(value)]))],
      ['queue', new Map(Object.entries(seed.queue || {}).map(([key, value]) => [key, clone(value)]))]
    ]);
    this.keyPaths = new Map([['orders', 'localOrderId'], ['queue', 'localOrderId']]);
    this.abortNextCommit = false;
    this.transactions = [];
  }
  transaction(names, mode) {
    assert.deepEqual(Array.from(names), ['orders', 'queue']);
    assert.ok(mode === 'readonly' || mode === 'readwrite');
    const tx = new FakeTransaction(this, Array.from(names), mode);
    this.transactions.push(tx);
    return tx;
  }
  get(store, id) { return clone(this.data.get(store).get(id)); }
}

function baseOrder(overrides = {}) {
  return {
    orderSource: 'POS',
    localOrderId: 'LOCAL-OUTBOX-001',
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

function linkedDineIn(overrides = {}) {
  return baseOrder({
    fulfillmentType: 'Dine-in',
    serverOrderId: SERVER_ID,
    serverLocalOrderId: SYNC_ID,
    serverLocalRevision: 5,
    localRevision: 5,
    paymentStatus: 'Unpaid',
    status: 'Open',
    syncStatus: 'synced',
    tableId: 'table-4',
    tableNumber: 'Table 4',
    ...overrides
  });
}

function appendOperation(id, baseRevision, targetRevision) {
  return {
    operationId: id,
    kind: 'dinein_append',
    baseRevision,
    targetRevision,
    payload: {
      requestId: id,
      baseServerRevision: baseRevision,
      localRevision: targetRevision,
      items: [{ productId: 'product-new', variantId: 'variant-new', quantity: 1 }],
      fullItems: [{ productId: 'product-existing' }, { productId: 'product-new' }]
    },
    createdAt: '2026-12-13T08:00:00.000Z'
  };
}

function createStore(db) {
  return Store.createOrderOutboxStore({ db, stores: { orders: 'orders', queue: 'queue' }, outbox: Outbox });
}

test('receipt persistence atomically writes the order and a stable create operation', async () => {
  const draft = baseOrder({ checkoutPending: true, status: 'Pending', syncStatus: 'pending', receiptConfirmedAt: null });
  const confirmed = { ...draft, checkoutPending: false, receiptConfirmedAt: '2026-12-14T08:00:00.000Z' };
  const db = new FakeDatabase({ orders: { [draft.localOrderId]: draft } });
  const store = createStore(db);
  const result = await store.persistOrderAndQueue(confirmed, true);
  const order = db.get('orders', draft.localOrderId);
  const queue = db.get('queue', draft.localOrderId);
  assert.deepEqual(order, confirmed);
  assert.equal(queue.outboxSchemaVersion, 1);
  assert.equal(queue.operations.length, 1);
  assert.equal(queue.operations[0].operationId, SYNC_ID);
  assert.equal(queue.operations[0].kind, 'create_order');
  assert.equal(queue.operations[0].payload.order.total, 599);
  assert.equal(result.queue.operations[0].payloadFingerprint, queue.operations[0].payloadFingerprint);
  assert.equal(db.transactions.at(-1).mode, 'readwrite');
});


test('initial Dine-in create acknowledgement atomically advances the watermark and queues the additive paid tail', async () => {
  const baseline = baseOrder({
    fulfillmentType: 'Dine-in',
    status: 'Open',
    tableId: 'table-4',
    tableNumber: 'Table 4',
    localRevision: 1
  });
  const fullItems = [
    ...clone(baseline.items),
    { productId: 'product-added', variantId: 'variant-added', quantity: 1, price: 101 }
  ];
  const latest = {
    ...baseline,
    localRevision: 2,
    subtotal: 700,
    total: 700,
    items: fullItems,
    initialDineInSyncSnapshot: clone(baseline),
    status: 'Completed',
    paymentStatus: 'Paid',
    paidAmount: 700,
    balanceDue: 0,
    localDineInPaidAmount: 700,
    localDineInClosedPendingSync: true,
    localDineInPaymentSyncState: 'pending',
    pendingPayment: { requestId: SETTLE_ID, amount: 700, method: 'cash' }
  };
  const db = new FakeDatabase({
    orders: { [latest.localOrderId]: latest },
    queue: { [latest.localOrderId]: latest }
  });
  const store = createStore(db);
  await store.ensureEnvelope(latest.localOrderId);
  const prepared = await store.attachRequest(latest.localOrderId, SYNC_ID, {
    endpoint: 'flame-chick-order-api',
    method: 'POST',
    query: null,
    body: {
      action: 'sync_pos_order',
      local_order_id: SYNC_ID,
      local_revision: 1,
      publication_id: 'publication-47',
      version_id: 'version-47',
      fulfillment_type: 'dine_in',
      customer: { name: 'POS customer', phone: null },
      notes: '',
      table_reference: 'table-4',
      table_label: 'Table 4',
      items: [{ kind: 'product', product_id: 'product-1', product_variant_id: 'variant-1', quantity: 1, modifiers: [] }]
    }
  });
  assert.equal(prepared.operation.kind, 'create_order');
  assert.equal(prepared.operation.targetRevision, 1);
  const appendRow = {
    requestId: APPEND_1,
    baseServerRevision: 1,
    localRevision: 2,
    items: [{ productId: 'product-added', variantId: 'variant-added', quantity: 1, price: 101 }],
    fullItems,
    fullOrderSnapshot: {
      ...baseline,
      localRevision: 2,
      items: fullItems
    },
    createdAt: '2026-12-15T09:04:00.000Z'
  };
  const acknowledgement = {
    operationId: SYNC_ID,
    sequence: 1,
    localOrderId: latest.localOrderId,
    syncOrderId: SYNC_ID,
    localRevision: 1
  };
  const applyAck = (current, acknowledged) => {
    assert.equal(acknowledged.kind, 'create_order');
    return {
      ...current,
      serverOrderId: SERVER_ID,
      serverLocalOrderId: SYNC_ID,
      serverLocalRevision: 1,
      localRevision: 2,
      pendingDineInAppends: [appendRow],
      syncStatus: 'pending'
    };
  };
  db.abortNextCommit = true;
  await assert.rejects(store.acknowledgeOperation(latest.localOrderId, acknowledgement, applyAck),
    /simulated IndexedDB commit interruption/);
  assert.equal(db.get('orders', latest.localOrderId).serverOrderId, undefined);
  assert.equal(db.get('queue', latest.localOrderId).operations[0].kind, 'create_order');
  assert.equal(db.get('queue', latest.localOrderId).lastAcknowledgedSequence, 0);

  const committed = await store.acknowledgeOperation(latest.localOrderId, acknowledgement, applyAck);
  assert.equal(committed.order.serverOrderId, SERVER_ID);
  assert.equal(committed.queue.lastAcknowledgedSequence, 1);
  assert.equal(committed.queue.lastAcknowledgedOperationId, SYNC_ID);
  assert.equal(committed.queue.operations.length, 1);
  assert.equal(committed.queue.operations[0].kind, 'dinein_append');
  assert.equal(committed.queue.operations[0].operationId, APPEND_1);
  assert.equal(committed.queue.operations[0].sequence, 2);
  assert.equal(committed.queue.operations[0].baseRevision, 1);
  assert.equal(committed.queue.operations[0].targetRevision, 2);
  assert.deepEqual(committed.queue.operations[0].payload.payment, {
    request_id: SETTLE_ID,
    amount: 700,
    payment_method: 'cash'
  });
});


test('payment taken after the frozen initial Dine-in create becomes a same-revision settlement in the acknowledgement transaction', async () => {
  const baseline = baseOrder({
    fulfillmentType: 'Dine-in',
    status: 'Open',
    tableId: 'table-4',
    tableNumber: 'Table 4',
    localRevision: 1
  });
  const db = new FakeDatabase({
    orders: { [baseline.localOrderId]: baseline },
    queue: { [baseline.localOrderId]: baseline }
  });
  const store = createStore(db);
  await store.ensureEnvelope(baseline.localOrderId);
  const prepared = await store.attachRequest(baseline.localOrderId, SYNC_ID, {
    endpoint: 'flame-chick-order-api',
    method: 'POST',
    query: null,
    body: {
      action: 'sync_pos_order',
      local_order_id: SYNC_ID,
      local_revision: 1,
      publication_id: 'publication-47',
      version_id: 'version-47',
      fulfillment_type: 'dine_in',
      customer: { name: 'POS customer', phone: null },
      notes: '',
      table_reference: 'table-4',
      table_label: 'Table 4',
      items: [{ kind: 'product', product_id: 'product-1', product_variant_id: 'variant-1', quantity: 1, modifiers: [] }]
    }
  });
  assert.equal(prepared.operation.request.body.payment, undefined);
  const paidLocally = {
    ...baseline,
    status: 'Completed',
    paymentStatus: 'Paid',
    paidAmount: 599,
    balanceDue: 0,
    localDineInPaidAmount: 599,
    localDineInClosedPendingSync: true,
    localDineInPaymentSyncState: 'pending',
    pendingPayment: { requestId: SETTLE_ID, amount: 599, method: 'cash' }
  };
  await store.persistOrderAndQueue(paidLocally, true);
  const committed = await store.acknowledgeOperation(baseline.localOrderId, {
    operationId: SYNC_ID,
    sequence: 1,
    localOrderId: baseline.localOrderId,
    syncOrderId: SYNC_ID,
    localRevision: 1
  }, (current, acknowledged) => {
    assert.equal(acknowledged.kind, 'create_order');
    return {
      ...current,
      serverOrderId: SERVER_ID,
      serverLocalOrderId: SYNC_ID,
      serverLocalRevision: 1,
      localRevision: 1,
      syncStatus: 'pending'
    };
  });
  assert.equal(committed.queue.lastAcknowledgedSequence, 1);
  assert.equal(committed.queue.operations.length, 1);
  assert.equal(committed.queue.operations[0].kind, 'dinein_settle');
  assert.equal(committed.queue.operations[0].operationId, SETTLE_ID);
  assert.equal(committed.queue.operations[0].baseRevision, 1);
  assert.equal(committed.queue.operations[0].targetRevision, 1);
  assert.deepEqual(committed.queue.operations[0].payload.payment, {
    request_id: SETTLE_ID,
    amount: 599,
    payment_method: 'cash'
  });
});

test('receipt confirmation atomically persists a Delivery create without a premature payment', async () => {
  const delivery = baseOrder({
    fulfillmentType: 'Delivery',
    address: 'Street 10, Block B',
    area: 'Comsats University',
    areaId: 'area-comsats',
    deliveryAreaId: 'area-comsats',
    deliveryFee: 50,
    proposedPaymentMethod: 'cod'
  });
  const db = new FakeDatabase({ orders: { [delivery.localOrderId]: delivery } });
  const store = createStore(db);
  const result = await store.persistOrderAndQueue(delivery, true);
  const saved = db.get('orders', delivery.localOrderId);
  const queued = db.get('queue', delivery.localOrderId);
  assert.equal(saved.localOrderId, delivery.localOrderId);
  assert.equal(saved.syncOrderId, delivery.syncOrderId);
  assert.equal(saved.fulfillmentType, 'Delivery');
  assert.equal(saved.address, delivery.address);
  assert.equal(saved.deliveryAreaId, delivery.deliveryAreaId);
  assert.equal(saved.proposedPaymentMethod, 'cod');
  assert.equal(Object.hasOwn(saved, 'pendingPayment'), false,
    'an unpaid Delivery order has no pending POS-side collection payment');
  assert.equal(queued.outboxSchemaVersion, 1);
  assert.equal(queued.operations.length, 1);
  assert.equal(queued.operations[0].kind, 'create_order');
  assert.equal(queued.operations[0].operationId, SYNC_ID);
  assert.equal(queued.operations[0].payload.order.fulfillmentType, 'Delivery');
  assert.equal(queued.operations[0].payload.payment, undefined);
  assert.equal(result.queue.operations[0].sequence, 1);
  assert.equal(db.transactions.at(-1).mode, 'readwrite');
});

test('a transaction abort after staging both stores commits neither order nor outbox', async () => {
  const order = baseOrder();
  const oldOrder = { ...order, customerName: 'Before' };
  const oldQueue = { ...oldOrder, syncStatus: 'failed', lastSyncError: 'offline' };
  const db = new FakeDatabase({ orders: { [order.localOrderId]: oldOrder }, queue: { [order.localOrderId]: oldQueue } });
  const store = createStore(db);
  db.abortNextCommit = true;
  await assert.rejects(store.persistOrderAndQueue({ ...order, customerName: 'After' }, true), /simulated IndexedDB commit interruption/);
  assert.deepEqual(db.get('orders', order.localOrderId), oldOrder);
  assert.deepEqual(db.get('queue', order.localOrderId), oldQueue);
});

test('legacy conversion is atomic and preserves Dine-in append IDs, revisions and immutable payloads', async () => {
  const order = linkedDineIn({
    localRevision: 6,
    pendingDineInAppends: [{
      requestId: APPEND_1,
      baseServerRevision: 5,
      localRevision: 6,
      items: [{ productId: 'product-new', variantId: 'variant-new', quantity: 1 }],
      fullItems: [{ productId: 'product-existing' }, { productId: 'product-new' }],
      fullOrderSnapshot: { localRevision: 6, items: [{ productId: 'product-new' }] },
      createdAt: '2026-12-13T08:00:00.000Z'
    }]
  });
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order }, queue: { [order.localOrderId]: order } });
  const store = createStore(db);
  const envelope = await store.ensureEnvelope(order.localOrderId);
  assert.equal(envelope.operations.length, 1);
  assert.equal(envelope.operations[0].operationId, APPEND_1);
  assert.equal(envelope.operations[0].baseRevision, 5);
  assert.equal(envelope.operations[0].targetRevision, 6);
  assert.deepEqual(envelope.operations[0].payload.fullOrderSnapshot, order.pendingDineInAppends[0].fullOrderSnapshot);
  assert.equal(db.get('queue', order.localOrderId).outboxSchemaVersion, 1);
});

test('out-of-policy Needs Review legacy rows are not auto-converted or reinterpreted', async () => {
  const order = baseOrder({ syncStatus: 'needs_review', lastSyncError: 'revision conflict' });
  const legacyQueue = { ...order };
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order }, queue: { [order.localOrderId]: legacyQueue } });
  const store = createStore(db);
  await assert.rejects(store.ensureEnvelope(order.localOrderId), { code: 'POS_OUTBOX_NEEDS_REVIEW_PROTECTED' });
  assert.deepEqual(db.get('queue', order.localOrderId), legacyQueue);
  const updated = { ...order, lastSyncError: 'preserved for manager review' };
  await store.persistOrderAndQueue(updated, true);
  assert.equal(db.get('queue', order.localOrderId).outboxSchemaVersion, undefined);
  assert.equal(db.get('queue', order.localOrderId).syncStatus, 'needs_review');
  assert.equal(db.get('queue', order.localOrderId).lastSyncError, 'preserved for manager review');
});

test('versioned queue mirror updates preserve immutable operations and the acknowledgement watermark', async () => {
  const order = linkedDineIn();
  const existing = {
    ...order,
    outboxSchemaVersion: 1,
    operations: [],
    lastAcknowledgedSequence: 8,
    lastAcknowledgedOperationId: 'a4000000-0000-4000-8000-000000000008'
  };
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order }, queue: { [order.localOrderId]: existing } });
  const store = createStore(db);
  await store.persistOrderAndQueue({ ...order, customerName: 'Updated label', syncAttempts: 4 }, true);
  const saved = db.get('queue', order.localOrderId);
  assert.equal(saved.customerName, 'Updated label');
  assert.equal(saved.syncAttempts, 4);
  assert.deepEqual(saved.operations, []);
  assert.equal(saved.lastAcknowledgedSequence, 8);
  assert.equal(saved.lastAcknowledgedOperationId, existing.lastAcknowledgedOperationId);
});

test('new operations append after the last acknowledged sequence and retries with the same ID are idempotent', async () => {
  const order = linkedDineIn();
  const emptyEnvelope = {
    ...order,
    outboxSchemaVersion: 1,
    operations: [],
    lastAcknowledgedSequence: 1,
    lastAcknowledgedOperationId: CREATE_ID
  };
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order }, queue: { [order.localOrderId]: emptyEnvelope } });
  const store = createStore(db);
  const nextOrder = { ...order, localRevision: 6, pendingDineInAppends: [{ requestId: APPEND_1 }] };
  const first = await store.appendOperation(order.localOrderId, nextOrder, appendOperation(APPEND_1, 5, 6));
  assert.equal(first.queue.operations[0].sequence, 2);
  assert.equal(first.queue.lastAcknowledgedSequence, 1);
  const retried = await store.appendOperation(order.localOrderId, nextOrder, appendOperation(APPEND_1, 5, 6));
  assert.deepEqual(retried.queue.operations.map(operation => operation.operationId), [APPEND_1]);
  assert.equal(db.get('queue', order.localOrderId).operations.length, 1);
  assert.equal(db.get('queue', order.localOrderId).operations[0].operationId, APPEND_1);
});

test('retry metadata may change but retry identity, payload and fingerprint stay exact', async () => {
  const order = linkedDineIn();
  const envelope = {
    ...order,
    outboxSchemaVersion: 1,
    operations: [],
    lastAcknowledgedSequence: 1,
    lastAcknowledgedOperationId: CREATE_ID
  };
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order }, queue: { [order.localOrderId]: envelope } });
  const store = createStore(db);
  await store.appendOperation(order.localOrderId, { ...order, localRevision: 6 }, appendOperation(APPEND_1, 5, 6));
  await store.attachRequest(order.localOrderId, APPEND_1, {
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
  const before = db.get('queue', order.localOrderId).operations[0];
  await store.updateOperation(order.localOrderId, APPEND_1, {
    state: 'failed', attempts: 2, nextAttemptAt: 123456789,
    lastAttemptAt: '2026-12-14T08:01:00.000Z', lastError: 'temporary network interruption'
  }, { syncStatus: 'failed', syncAttempts: 2 });
  const after = db.get('queue', order.localOrderId).operations[0];
  assert.equal(after.operationId, before.operationId);
  assert.equal(after.payloadFingerprint, before.payloadFingerprint);
  assert.deepEqual(after.payload, before.payload);
  assert.equal(after.attempts, 2);
  assert.equal(Outbox.selectNextOperation(db.get('queue', order.localOrderId)).operationId, APPEND_1);
});

test('lost local acknowledgement commit leaves the same operation queued for exact replay', async () => {
  const order = linkedDineIn();
  const envelope = Outbox.appendOperation({
    ...order,
    outboxSchemaVersion: 1,
    operations: [],
    lastAcknowledgedSequence: 1,
    lastAcknowledgedOperationId: CREATE_ID
  }, appendOperation(APPEND_1, 5, 6));
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order }, queue: { [order.localOrderId]: envelope } });
  const store = createStore(db);
  await store.attachRequest(order.localOrderId, APPEND_1, {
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
  const ack = {
    operationId: APPEND_1,
    sequence: 2,
    localOrderId: order.localOrderId,
    syncOrderId: SYNC_ID,
    localRevision: 6
  };
  db.abortNextCommit = true;
  await assert.rejects(
    store.acknowledgeOperation(order.localOrderId, ack, { serverLocalRevision: 6, syncStatus: 'synced' }),
    /simulated IndexedDB commit interruption/
  );
  const afterAbort = await store.read(order.localOrderId);
  assert.equal(afterAbort.queue.operations[0].operationId, APPEND_1);
  assert.equal(afterAbort.queue.operations[0].payloadFingerprint, envelope.operations[0].payloadFingerprint);
  assert.equal(afterAbort.order.serverLocalRevision, 5);

  const saved = await store.acknowledgeOperation(order.localOrderId, ack, { serverLocalRevision: 6, syncStatus: 'synced' });
  assert.equal(saved.queue.operations.length, 0);
  assert.equal(saved.queue.lastAcknowledgedSequence, 2);
  assert.equal(saved.queue.lastAcknowledgedOperationId, APPEND_1);
  assert.equal(saved.order.serverLocalRevision, 6);

  const thirdOrder = { ...saved.order, localRevision: 7 };
  const third = await store.appendOperation(order.localOrderId, thirdOrder, appendOperation(APPEND_2, 6, 7));
  assert.equal(third.queue.operations[0].sequence, 3);
  assert.equal(third.queue.lastAcknowledgedSequence, 2);
});

test('an acknowledgement mismatch never clears or advances an operation', async () => {
  const order = linkedDineIn();
  const envelope = Outbox.appendOperation({
    ...order,
    outboxSchemaVersion: 1,
    operations: [],
    lastAcknowledgedSequence: 1,
    lastAcknowledgedOperationId: CREATE_ID
  }, appendOperation(APPEND_1, 5, 6));
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order }, queue: { [order.localOrderId]: envelope } });
  const store = createStore(db);
  await assert.rejects(store.acknowledgeOperation(order.localOrderId, {
    operationId: APPEND_2, sequence: 2, localOrderId: order.localOrderId,
    syncOrderId: SYNC_ID, localRevision: 6
  }), { code: 'POS_OUTBOX_ACK_MISMATCH' });
  assert.equal(db.get('queue', order.localOrderId).operations[0].operationId, APPEND_1);
  assert.equal(db.get('queue', order.localOrderId).lastAcknowledgedSequence, 1);
});

test('legacy pending create cannot be removed before an operation acknowledgement', async () => {
  const order = baseOrder();
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order }, queue: { [order.localOrderId]: order } });
  const store = createStore(db);
  await assert.rejects(store.persistOrderAndQueue({ ...order, syncStatus: 'synced' }, false), {
    code: 'POS_OUTBOX_PENDING_OPERATION_DELETE'
  });
  assert.equal(db.get('queue', order.localOrderId).outboxSchemaVersion, undefined,
    'the transaction abort leaves the original legacy queue row untouched');
  assert.equal(db.get('orders', order.localOrderId).syncStatus, 'pending');
});

test('legacy queue with no operation is promoted to an empty envelope rather than losing its sequence history', async () => {
  const order = linkedDineIn();
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order }, queue: { [order.localOrderId]: order } });
  const store = createStore(db);
  await store.persistOrderAndQueue({ ...order, syncStatus: 'synced' }, false);
  const saved = db.get('queue', order.localOrderId);
  assert.equal(saved.outboxSchemaVersion, 1);
  assert.deepEqual(saved.operations, []);
  assert.equal(saved.lastAcknowledgedSequence, 0);
  assert.equal(db.get('orders', order.localOrderId).syncStatus, 'synced');
});

test('Needs Review legacy rows are protected from queue deletion even when the order snapshot is Dine-in', async () => {
  const order = linkedDineIn({ syncStatus: 'needs_review', lastSyncError: 'review required' });
  const legacyQueue = { ...order };
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order }, queue: { [order.localOrderId]: legacyQueue } });
  const store = createStore(db);
  await assert.rejects(store.persistOrderAndQueue({ ...order, syncStatus: 'synced' }, false), {
    code: 'POS_OUTBOX_NEEDS_REVIEW_PROTECTED'
  });
  assert.deepEqual(db.get('queue', order.localOrderId), legacyQueue);
});

test('Needs Review Dine-in orders without queue rows are not promoted into initial create operations', async () => {
  const order = linkedDineIn({ serverOrderId: undefined, serverLocalRevision: undefined, syncStatus: 'needs_review' });
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order } });
  const store = createStore(db);
  await store.persistOrderAndQueue(order, true);
  const queue = db.get('queue', order.localOrderId);
  assert.equal(queue.outboxSchemaVersion, undefined);
  assert.equal(queue.syncStatus, 'needs_review');
  assert.equal(queue.operations, undefined);
});

test('ensureEnvelope refuses to invent an outbox row for an orphan local order', async () => {
  const order = baseOrder({ checkoutPending: false, receiptConfirmedAt: '2026-12-14T08:00:00.000Z' });
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order } });
  const store = createStore(db);
  await assert.rejects(store.ensureEnvelope(order.localOrderId), { code: 'POS_OUTBOX_QUEUE_ROW_MISSING' });
  assert.equal(db.get('queue', order.localOrderId), undefined);
});

test('queue identity mismatch aborts without overwriting either local record', async () => {
  const order = baseOrder();
  const mismatchedQueue = { ...order, syncOrderId: 'a9000000-0000-4000-8000-000000000009' };
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order }, queue: { [order.localOrderId]: mismatchedQueue } });
  const store = createStore(db);
  await assert.rejects(store.persistOrderAndQueue({ ...order, customerName: 'Changed' }, true), {
    code: 'POS_OUTBOX_ORDER_IDENTITY_MISMATCH'
  });
  assert.deepEqual(db.get('orders', order.localOrderId), order);
  assert.deepEqual(db.get('queue', order.localOrderId), mismatchedQueue);
});

test('malformed versioned rows cannot be normalized as an empty queue', async () => {
  const order = linkedDineIn();
  const malformed = { ...order, outboxSchemaVersion: 1, lastAcknowledgedSequence: 0 };
  delete malformed.operations;
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order }, queue: { [order.localOrderId]: malformed } });
  const store = createStore(db);
  await assert.rejects(store.ensureEnvelope(order.localOrderId), { code: 'POS_OUTBOX_ENVELOPE_INVALID' });
  assert.deepEqual(db.get('queue', order.localOrderId), malformed);
});

test('pending operations cannot be deleted, while empty envelopes remain as sequence watermarks', async () => {
  const order = linkedDineIn();
  const envelope = Outbox.appendOperation({
    ...order,
    outboxSchemaVersion: 1,
    operations: [],
    lastAcknowledgedSequence: 1,
    lastAcknowledgedOperationId: CREATE_ID
  }, appendOperation(APPEND_1, 5, 6));
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order }, queue: { [order.localOrderId]: envelope } });
  const store = createStore(db);
  await assert.rejects(store.persistOrderAndQueue({ ...order, syncStatus: 'synced' }, false), {
    code: 'POS_OUTBOX_PENDING_OPERATION_DELETE'
  });
  assert.equal(db.get('queue', order.localOrderId).operations.length, 1);

  const prepared = Outbox.attachRequest(envelope, APPEND_1, {
    endpoint: 'flame-chick-order-api',
    method: 'POST',
    query: null,
    body: {
      action: 'sync_pos_order', local_order_id: SYNC_ID, local_revision: 6,
      fulfillment_type: 'dine_in', items: [{ kind: 'product', quantity: 1 }],
      amendment_mode: 'append', base_server_revision: 5,
      amendment_request_id: APPEND_1, full_order_items: [{ kind: 'product', quantity: 2 }]
    }
  });
  const acked = Outbox.acknowledgeOperation(prepared, {
    operationId: APPEND_1, sequence: 2, localOrderId: order.localOrderId,
    syncOrderId: SYNC_ID, localRevision: 6
  });
  db.data.get('queue').set(order.localOrderId, acked);
  await store.persistOrderAndQueue({ ...order, localRevision: 6, syncStatus: 'synced' }, false);
  const saved = db.get('queue', order.localOrderId);
  assert.equal(saved.operations.length, 0);
  assert.equal(saved.lastAcknowledgedSequence, 2);
});

test('the exact V3 HTTP request is transactionally persisted before an operation becomes dispatchable', async () => {
  const order = baseOrder();
  const db = new FakeDatabase({
    orders: { [order.localOrderId]: order },
    queue: { [order.localOrderId]: order }
  });
  const store = createStore(db);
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
  const result = await store.attachRequest(order.localOrderId, SYNC_ID, request);
  const savedQueue = db.get('queue', order.localOrderId);
  assert.equal(db.get('orders', order.localOrderId).syncOrderId, SYNC_ID);
  assert.deepEqual(savedQueue.operations[0].request, request);
  assert.equal(savedQueue.operations[0].requestFingerprint, Outbox.stableStringify(request));
  assert.equal(Outbox.selectNextOperation(savedQueue).operationId, SYNC_ID);
  assert.equal(result.operation.operationId, SYNC_ID);
  assert.equal(db.transactions.at(-1).mode, 'readwrite');
});

test('prepared requests are idempotent, but a replacement body under the same operation ID aborts', async () => {
  const order = baseOrder();
  const db = new FakeDatabase({
    orders: { [order.localOrderId]: order },
    queue: { [order.localOrderId]: order }
  });
  const store = createStore(db);
  const request = {
    endpoint: 'flame-chick-order-api', method: 'POST', query: null,
    body: {
      action: 'sync_pos_order', local_order_id: SYNC_ID, local_revision: 1,
      publication_id: 'publication-47', version_id: 'version-47',
      fulfillment_type: 'pickup', customer: { name: 'POS customer', phone: null },
      notes: '', items: [{ kind: 'product', quantity: 1 }]
    }
  };
  const first = await store.attachRequest(order.localOrderId, SYNC_ID, request);
  const same = await store.attachRequest(order.localOrderId, SYNC_ID, request);
  assert.deepEqual(same.queue.operations[0].request, first.queue.operations[0].request);
  await assert.rejects(store.attachRequest(order.localOrderId, SYNC_ID, {
    ...request, body: { ...request.body, notes: 'different immutable body' }
  }), { code: 'POS_OUTBOX_REQUEST_CONFLICT' });
  assert.deepEqual(db.get('queue', order.localOrderId).operations[0].request, request);
});

test('an IndexedDB abort while attaching a request leaves the operation unprepared and non-dispatchable', async () => {
  const order = baseOrder();
  const db = new FakeDatabase({
    orders: { [order.localOrderId]: order },
    queue: { [order.localOrderId]: order }
  });
  const store = createStore(db);
  const request = {
    endpoint: 'flame-chick-order-api', method: 'POST', query: null,
    body: {
      action: 'sync_pos_order', local_order_id: SYNC_ID, local_revision: 1,
      publication_id: 'publication-47', version_id: 'version-47',
      fulfillment_type: 'pickup', customer: { name: 'POS customer', phone: null },
      notes: '', items: [{ kind: 'product', quantity: 1 }]
    }
  };
  db.abortNextCommit = true;
  await assert.rejects(store.attachRequest(order.localOrderId, SYNC_ID, request), /simulated IndexedDB commit interruption/);
  const saved = db.get('queue', order.localOrderId);
  assert.equal(saved.outboxSchemaVersion, undefined, 'aborted lazy conversion is not partially committed');
  assert.equal(Outbox.selectNextOperation(Outbox.wrapLegacyQueueRow(saved)), null);
});

test('a later Dine-in append cannot be prepared before the first append is acknowledged', async () => {
  const order = linkedDineIn({
    localRevision: 7,
    pendingDineInAppends: [
      {
        requestId: APPEND_1, baseServerRevision: 5, localRevision: 6,
        items: [{ productId: 'new-1', variantId: 'new-1', quantity: 1 }],
        fullItems: [{ productId: 'old' }, { productId: 'new-1' }],
        fullOrderSnapshot: { items: [{ productId: 'old' }, { productId: 'new-1' }], localRevision: 6 },
        createdAt: '2026-12-13T08:00:00.000Z'
      },
      {
        requestId: APPEND_2, baseServerRevision: 6, localRevision: 7,
        items: [{ productId: 'new-2', variantId: 'new-2', quantity: 1 }],
        fullItems: [{ productId: 'old' }, { productId: 'new-1' }, { productId: 'new-2' }],
        fullOrderSnapshot: { items: [{ productId: 'old' }, { productId: 'new-1' }, { productId: 'new-2' }], localRevision: 7 },
        createdAt: '2026-12-13T08:01:00.000Z'
      }
    ]
  });
  const db = new FakeDatabase({
    orders: { [order.localOrderId]: order },
    queue: { [order.localOrderId]: order }
  });
  const store = createStore(db);
  await assert.rejects(store.attachRequest(order.localOrderId, APPEND_2, {
    endpoint: 'flame-chick-order-api', method: 'POST', query: null,
    body: {
      action: 'sync_pos_order', local_order_id: SYNC_ID, local_revision: 7,
      fulfillment_type: 'dine_in', items: [{ kind: 'product', quantity: 1 }],
      amendment_mode: 'append', base_server_revision: 6,
      amendment_request_id: APPEND_2, full_order_items: [{ kind: 'product', quantity: 3 }]
    }
  }), { code: 'POS_OUTBOX_REQUEST_NOT_HEAD' });
  assert.equal(db.get('queue', order.localOrderId).outboxSchemaVersion, undefined);
});

test('runtime preserveLegacy option updates a legacy Dine-in row without converting its queue format', async () => {
  const order = linkedDineIn({
    localRevision: 6,
    syncStatus: 'failed',
    lastSyncError: 'temporary network failure',
    pendingDineInAppends: [{
      requestId: APPEND_1,
      baseServerRevision: 5,
      localRevision: 6,
      items: [{ productId: 'product-new', variantId: 'variant-new', quantity: 1 }],
      fullItems: [{ productId: 'product-existing' }, { productId: 'product-new' }],
      createdAt: '2026-12-15T08:00:00.000Z'
    }]
  });
  const originalQueue = { ...order, legacyQueueMarker: 'keep-dinein-legacy-dispatcher' };
  const db = new FakeDatabase({
    orders: { [order.localOrderId]: order },
    queue: { [order.localOrderId]: originalQueue }
  });
  const store = createStore(db);
  const changed = {
    ...order,
    syncStatus: 'syncing',
    lastSyncError: '',
    legacyRuntimeMarker: 'updated'
  };
  await store.persistOrderAndQueue(changed, true, { preserveLegacy: true });
  const queue = db.get('queue', order.localOrderId);
  assert.equal(queue.outboxSchemaVersion, undefined);
  assert.equal(queue.operations, undefined);
  assert.equal(queue.legacyQueueMarker, 'keep-dinein-legacy-dispatcher');
  assert.equal(queue.legacyRuntimeMarker, 'updated');
  assert.equal(queue.syncStatus, 'syncing');
  assert.equal(db.get('orders', order.localOrderId).syncStatus, 'syncing');
});

test('runtime preserveLegacy option creates raw queue rows for legacy receipt and recovery flows', async () => {
  const order = baseOrder({
    fulfillmentType: 'Delivery',
    syncStatus: 'pending',
    checkoutPending: false
  });
  const db = new FakeDatabase({ orders: { [order.localOrderId]: order } });
  const store = createStore(db);
  const result = await store.persistOrderAndQueue(order, true, { preserveLegacy: true });
  const queue = db.get('queue', order.localOrderId);
  assert.equal(queue.outboxSchemaVersion, undefined);
  assert.equal(queue.operations, undefined);
  assert.deepEqual(queue, order);
  assert.deepEqual(result.queue, order);
});

test('runtime preserveLegacy option keeps versioned Takeaway operations and watermark inside the same transaction', async () => {
  const order = baseOrder({ syncStatus: 'failed', lastSyncError: 'retry' });
  const envelope = Outbox.appendOperation({
    ...order,
    outboxSchemaVersion: 1,
    operations: [],
    lastAcknowledgedSequence: 3,
    lastAcknowledgedOperationId: 'a3000000-0000-4000-8000-000000000003'
  }, {
    operationId: APPEND_1,
    kind: 'create_order',
    baseRevision: null,
    targetRevision: 1,
    payload: { order: { ...order } }
  });
  const db = new FakeDatabase({
    orders: { [order.localOrderId]: order },
    queue: { [order.localOrderId]: envelope }
  });
  const store = createStore(db);
  const result = await store.persistOrderAndQueue({
    ...order,
    syncStatus: 'syncing',
    lastSyncError: '',
    syncAttempts: 2
  }, true, { preserveLegacy: true });
  assert.equal(result.queue.outboxSchemaVersion, 1);
  assert.equal(result.queue.lastAcknowledgedSequence, 3);
  assert.equal(result.queue.lastAcknowledgedOperationId, 'a3000000-0000-4000-8000-000000000003');
  assert.equal(result.queue.operations[0].operationId, APPEND_1);
  assert.equal(result.queue.operations[0].kind, 'create_order');
  assert.equal(db.transactions.at(-1).mode, 'readwrite');
});

test('runtime preserveLegacy queue deletion keeps legacy compatibility while still protecting Needs Review', async () => {
  const order = baseOrder({ syncStatus: 'failed' });
  const legacyQueue = { ...order };
  const db = new FakeDatabase({
    orders: { [order.localOrderId]: order },
    queue: { [order.localOrderId]: legacyQueue }
  });
  const store = createStore(db);
  await store.persistOrderAndQueue({ ...order, syncStatus: 'synced' }, false, { preserveLegacy: true });
  assert.equal(db.get('queue', order.localOrderId), undefined);
  assert.equal(db.get('orders', order.localOrderId).syncStatus, 'synced');

  const review = baseOrder({ syncStatus: 'needs_review', lastSyncError: 'manual review' });
  const reviewDb = new FakeDatabase({
    orders: { [review.localOrderId]: review },
    queue: { [review.localOrderId]: { ...review } }
  });
  const reviewStore = createStore(reviewDb);
  await assert.rejects(
    reviewStore.persistOrderAndQueue({ ...review, syncStatus: 'synced' }, false, { preserveLegacy: true }),
    { code: 'POS_OUTBOX_NEEDS_REVIEW_PROTECTED' }
  );
  assert.equal(reviewDb.get('queue', review.localOrderId).syncStatus, 'needs_review');
});

test('runtime preserveLegacy option continues saving pre-migration POS rows without a sync UUID', async () => {
  const order = baseOrder({ fulfillmentType: 'Dine-in' });
  delete order.syncOrderId;
  const legacyQueue = { ...order, legacyMarker: 'old-row' };
  const db = new FakeDatabase({
    orders: { [order.localOrderId]: order },
    queue: { [order.localOrderId]: legacyQueue }
  });
  const store = createStore(db);
  const updated = { ...order, status: 'Open', syncStatus: 'failed', lastSyncError: 'offline' };
  await store.persistOrderAndQueue(updated, true, { preserveLegacy: true });
  const saved = db.get('queue', order.localOrderId);
  assert.equal(saved.outboxSchemaVersion, undefined);
  assert.equal(saved.syncOrderId, undefined);
  assert.equal(saved.legacyMarker, 'old-row');
  assert.equal(saved.status, 'Open');
  assert.equal(db.get('orders', order.localOrderId).syncOrderId, undefined);
});

test('runtime preserveLegacy still rejects conflicting non-empty sync IDs between legacy order and queue', async () => {
  const order = baseOrder();
  const legacyQueue = {
    ...order,
    syncOrderId: 'a9000000-0000-4000-8000-000000000009'
  };
  const db = new FakeDatabase({
    orders: { [order.localOrderId]: order },
    queue: { [order.localOrderId]: legacyQueue }
  });
  const store = createStore(db);
  await assert.rejects(
    store.persistOrderAndQueue({ ...order, customerName: 'Must not overwrite' }, true, { preserveLegacy: true }),
    { code: 'POS_OUTBOX_ORDER_IDENTITY_MISMATCH' }
  );
  assert.deepEqual(db.get('orders', order.localOrderId), order);
  assert.deepEqual(db.get('queue', order.localOrderId), legacyQueue);
});

test('legacy persistence recovers a stable sync UUID present only on the queue mirror', async () => {
  const order = baseOrder();
  delete order.syncOrderId;
  const legacyQueue = {
    ...order,
    syncOrderId: SYNC_ID,
    legacyMarker: 'queue-has-stable-identity'
  };
  const db = new FakeDatabase({
    orders: { [order.localOrderId]: order },
    queue: { [order.localOrderId]: legacyQueue }
  });
  const store = createStore(db);
  await store.persistOrderAndQueue({
    ...order,
    syncStatus: 'failed',
    lastSyncError: 'temporary failure'
  }, true, { preserveLegacy: true });
  assert.equal(db.get('orders', order.localOrderId).syncOrderId, SYNC_ID);
  assert.equal(db.get('queue', order.localOrderId).syncOrderId, SYNC_ID);
  assert.equal(db.get('queue', order.localOrderId).legacyMarker, 'queue-has-stable-identity');
  assert.equal(db.get('queue', order.localOrderId).outboxSchemaVersion, undefined);
});


function dineInAppendRow(requestId, baseRevision, suffix) {
  const targetRevision = baseRevision + 1;
  const fullItems = [
    { productId: 'product-existing', variantId: 'variant-existing', quantity: 1 },
    { productId: 'product-' + suffix, variantId: 'variant-' + suffix, quantity: 1 }
  ];
  return {
    requestId,
    baseServerRevision: baseRevision,
    localRevision: targetRevision,
    items: [{ productId: 'product-' + suffix, variantId: 'variant-' + suffix, quantity: 1 }],
    fullItems,
    fullOrderSnapshot: {
      localRevision: targetRevision,
      tableId: 'table-4',
      tableNumber: 'Table 4',
      customerName: '',
      phone: '',
      notes: '',
      discount: 0,
      catalogPublicationId: 'publication-47',
      catalogVersion: 47,
      items: clone(fullItems)
    },
    createdAt: '2026-12-15T08:00:00.000Z'
  };
}

function locallyPaidDineIn(overrides = {}) {
  return linkedDineIn({
    localRevision: 6,
    serverLocalRevision: 6,
    status: 'Completed',
    paymentStatus: 'Paid',
    paidAmount: 599,
    balanceDue: 0,
    total: 599,
    localDineInPaidAmount: 599,
    localDineInClosedPendingSync: true,
    localDineInPaymentSyncState: 'pending',
    localDineInPaidAt: '2026-12-15T10:00:00.000Z',
    pendingPayment: { requestId: SETTLE_ID, amount: 599, method: 'cash' },
    ...overrides
  });
}

test('versioned Dine-in envelope creates a payment-only settlement after its acknowledged append watermark', async () => {
  const openOrder = linkedDineIn({ localRevision: 6, serverLocalRevision: 6 });
  let envelope = Outbox.wrapLegacyQueueRow(openOrder);
  envelope = Outbox.appendOperation(envelope, {
    operationId: APPEND_2,
    kind: 'dinein_append',
    baseRevision: 5,
    targetRevision: 6,
    payload: {
      requestId: APPEND_2,
      baseServerRevision: 5,
      localRevision: 6,
      items: [{ productId: 'product-new', variantId: 'variant-new', quantity: 1 }],
      fullItems: [{ productId: 'product-existing' }, { productId: 'product-new' }]
    }
  });
  envelope = Outbox.attachRequest(envelope, APPEND_2, {
    endpoint: 'flame-chick-order-api',
    method: 'POST',
    query: null,
    body: {
      action: 'sync_pos_order',
      local_order_id: SYNC_ID,
      local_revision: 6,
      fulfillment_type: 'dine_in',
      amendment_mode: 'append',
      base_server_revision: 5,
      amendment_request_id: APPEND_2,
      items: [{ kind: 'product', product_id: 'product-new', product_variant_id: 'variant-new', quantity: 1, modifiers: [] }],
      full_order_items: [
        { kind: 'product', product_id: 'product-existing' },
        { kind: 'product', product_id: 'product-new' }
      ]
    }
  });
  envelope = Outbox.acknowledgeOperation(envelope, {
    operationId: APPEND_2,
    sequence: 1,
    localOrderId: openOrder.localOrderId,
    syncOrderId: openOrder.syncOrderId,
    localRevision: 6
  });
  assert.equal(envelope.operations.length, 0);
  assert.equal(envelope.lastAcknowledgedSequence, 1);

  const paid = locallyPaidDineIn();
  const db = new FakeDatabase({
    orders: { [paid.localOrderId]: openOrder },
    queue: { [paid.localOrderId]: envelope }
  });
  const store = createStore(db);
  const result = await store.persistOrderAndQueue(paid, true);
  assert.equal(result.queue.operations.length, 1);
  assert.equal(result.queue.operations[0].kind, 'dinein_settle');
  assert.equal(result.queue.operations[0].operationId, SETTLE_ID);
  assert.equal(result.queue.operations[0].sequence, 2);
  assert.equal(result.queue.operations[0].baseRevision, 6);
  assert.equal(result.queue.operations[0].targetRevision, 6);
  assert.deepEqual(result.queue.operations[0].payload, {
    orderId: SERVER_ID,
    localOrderId: paid.localOrderId,
    syncOrderId: SYNC_ID,
    localRevision: 6,
    payment: { request_id: SETTLE_ID, amount: 599, payment_method: 'cash' }
  });
  assert.equal(result.order.localDineInClosedPendingSync, true);
  assert.equal(db.get('queue', paid.localOrderId).lastAcknowledgedSequence, 1);
});

test('versioned Dine-in settlement rejects a changed local amount without mutating either store', async () => {
  const openOrder = linkedDineIn({ localRevision: 6, serverLocalRevision: 6 });
  const envelope = Outbox.wrapLegacyQueueRow(openOrder);
  const paid = locallyPaidDineIn({ pendingPayment: { requestId: SETTLE_ID, amount: 500, method: 'cash' } });
  const db = new FakeDatabase({
    orders: { [paid.localOrderId]: openOrder },
    queue: { [paid.localOrderId]: envelope }
  });
  const store = createStore(db);
  await assert.rejects(store.persistOrderAndQueue(paid, true), {
    code: 'POS_OUTBOX_DINEIN_SETTLE_PAYMENT_INVALID',
    status: 409
  });
  assert.deepEqual(db.get('orders', paid.localOrderId), openOrder);
  assert.deepEqual(db.get('queue', paid.localOrderId), envelope);
});

test('versioned Dine-in queue persists a newly saved tail append as the next immutable operation', async () => {
  const first = dineInAppendRow(APPEND_1, 5, 'new-1');
  const order = linkedDineIn({ localRevision: 6, pendingDineInAppends: [first] });
  const envelope = Outbox.wrapLegacyQueueRow(order);
  const db = new FakeDatabase({
    orders: { [order.localOrderId]: order },
    queue: { [order.localOrderId]: envelope }
  });
  const store = createStore(db);
  const tail = dineInAppendRow(APPEND_2, 6, 'new-2');
  const updated = {
    ...order,
    localRevision: 7,
    pendingDineInAppends: [first, tail],
    items: [{ productId: 'product-existing' }, { productId: 'product-new-1' }, { productId: 'product-new-2' }]
  };
  const result = await store.persistOrderAndQueue(updated, true, { preserveLegacy: true });
  assert.deepEqual(result.queue.operations.map(row => row.operationId), [APPEND_1, APPEND_2]);
  assert.deepEqual(result.queue.operations.map(row => row.sequence), [1, 2]);
  assert.deepEqual(result.queue.operations[1].payload, tail);
  const repeated = await store.persistOrderAndQueue(updated, true, { preserveLegacy: true });
  assert.deepEqual(repeated.queue.operations.map(row => row.operationId), [APPEND_1, APPEND_2]);
  assert.equal(db.get('queue', order.localOrderId).operations.length, 2);
});

test('versioned Dine-in append reconciliation rejects a non-additive table change without overwriting either store', async () => {
  const first = dineInAppendRow(APPEND_1, 5, 'new-1');
  const order = linkedDineIn({ localRevision: 6, pendingDineInAppends: [first] });
  const envelope = Outbox.wrapLegacyQueueRow(order);
  const db = new FakeDatabase({
    orders: { [order.localOrderId]: order },
    queue: { [order.localOrderId]: envelope }
  });
  const store = createStore(db);
  const changed = { ...order, tableId: 'table-5', tableNumber: 'Table 5' };
  await assert.rejects(store.persistOrderAndQueue(changed, true, { preserveLegacy: true }), {
    code: 'POS_OUTBOX_DINEIN_APPEND_CORE_DRIFT'
  });
  assert.deepEqual(db.get('orders', order.localOrderId), order);
  assert.deepEqual(db.get('queue', order.localOrderId), envelope);
});

test('versioned Dine-in append reconciliation rejects a mismatched existing immutable payload', async () => {
  const first = dineInAppendRow(APPEND_1, 5, 'new-1');
  const order = linkedDineIn({ localRevision: 6, pendingDineInAppends: [first] });
  const envelope = Outbox.wrapLegacyQueueRow(order);
  envelope.operations[0].payload.items[0].productId = 'different-product';
  envelope.operations[0].payloadFingerprint = Outbox.stableStringify(envelope.operations[0].payload);
  const db = new FakeDatabase({
    orders: { [order.localOrderId]: order },
    queue: { [order.localOrderId]: envelope }
  });
  const store = createStore(db);
  await assert.rejects(store.persistOrderAndQueue(order, true, { preserveLegacy: true }), {
    code: 'POS_OUTBOX_DINEIN_APPEND_PAYLOAD_MISMATCH'
  });
  assert.equal(db.get('queue', order.localOrderId).operations[0].payload.items[0].productId, 'different-product');
});

test('acknowledgement updater preserves a new Dine-in tail append in the same transaction', async () => {
  const first = dineInAppendRow(APPEND_1, 5, 'new-1');
  const order = linkedDineIn({ localRevision: 6, pendingDineInAppends: [first] });
  const envelope = Outbox.wrapLegacyQueueRow(order);
  const db = new FakeDatabase({
    orders: { [order.localOrderId]: order },
    queue: { [order.localOrderId]: envelope }
  });
  const store = createStore(db);
  const request = {
    endpoint: 'flame-chick-order-api', method: 'POST', query: null,
    body: {
      action: 'sync_pos_order', local_order_id: SYNC_ID, local_revision: 6,
      publication_id: 'publication-47', version_id: 'version-47',
      fulfillment_type: 'dine_in', customer: { name: 'POS customer', phone: null },
      notes: '', items: [{ kind: 'product', quantity: 1 }],
      amendment_mode: 'append', base_server_revision: 5,
      amendment_request_id: APPEND_1, full_order_items: [{ kind: 'product', quantity: 2 }]
    }
  };
  await store.attachRequest(order.localOrderId, APPEND_1, request);
  const tail = dineInAppendRow(APPEND_2, 6, 'new-2');
  const latest = {
    ...order, localRevision: 7, pendingDineInAppends: [first, tail],
    items: [{ productId: 'product-existing' }, { productId: 'product-new-1' }, { productId: 'product-new-2' }]
  };
  await store.persistOrderAndQueue(latest, true, { preserveLegacy: true });
  const committed = await store.acknowledgeOperation(order.localOrderId, {
    operationId: APPEND_1, sequence: 1, localOrderId: order.localOrderId,
    syncOrderId: SYNC_ID, localRevision: 6
  }, (currentOrder, acknowledged) => {
    assert.equal(acknowledged.operationId, APPEND_1);
    assert.equal(currentOrder.pendingDineInAppends.length, 2);
    return {
      ...currentOrder,
      serverLocalRevision: 6,
      pendingDineInAppends: currentOrder.pendingDineInAppends.slice(1)
    };
  });
  assert.equal(committed.order.pendingDineInAppends.length, 1);
  assert.equal(committed.order.pendingDineInAppends[0].requestId, APPEND_2);
  assert.equal(committed.order.serverLocalRevision, 6);
  assert.deepEqual(committed.queue.operations.map(row => row.operationId), [APPEND_2]);
  assert.equal(committed.queue.lastAcknowledgedSequence, 1);
  assert.equal(db.get('orders', order.localOrderId).pendingDineInAppends[0].requestId, APPEND_2);
});

test('asynchronous acknowledgement updater aborts without changing the order or queue', async () => {
  const first = dineInAppendRow(APPEND_1, 5, 'new-1');
  const order = linkedDineIn({ localRevision: 6, pendingDineInAppends: [first] });
  const envelope = Outbox.wrapLegacyQueueRow(order);
  const db = new FakeDatabase({
    orders: { [order.localOrderId]: order },
    queue: { [order.localOrderId]: envelope }
  });
  const store = createStore(db);
  await store.attachRequest(order.localOrderId, APPEND_1, {
    endpoint: 'flame-chick-order-api', method: 'POST', query: null,
    body: {
      action: 'sync_pos_order', local_order_id: SYNC_ID, local_revision: 6,
      publication_id: 'publication-47', version_id: 'version-47',
      fulfillment_type: 'dine_in', customer: { name: 'POS customer', phone: null },
      notes: '', items: [{ kind: 'product', quantity: 1 }],
      amendment_mode: 'append', base_server_revision: 5,
      amendment_request_id: APPEND_1, full_order_items: [{ kind: 'product', quantity: 2 }]
    }
  });
  await assert.rejects(store.acknowledgeOperation(order.localOrderId, {
    operationId: APPEND_1, sequence: 1, localOrderId: order.localOrderId,
    syncOrderId: SYNC_ID, localRevision: 6
  }, async currentOrder => ({ ...currentOrder, status: 'Completed' })), {
    code: 'POS_OUTBOX_STORE_ASYNC_ORDER_UPDATER'
  });
  assert.deepEqual(db.get('orders', order.localOrderId), order);
  assert.equal(db.get('queue', order.localOrderId).operations[0].operationId, APPEND_1);
});



test('Delivery collection enqueue is atomic and idempotent for the same payment request ID', async () => {
  const requestId='a5000000-0000-4000-8000-000000000001';
  const serverOrderId='a6000000-0000-4000-8000-000000000001';
  const order=baseOrder({
    fulfillmentType:'Delivery',
    serverOrderId,
    serverLocalOrderId:SYNC_ID,
    status:'Pending',
    syncStatus:'synced',
    serverStatus:'new',
    serverPaymentStatus:'unpaid',
    serverBalanceDue:50
  });
  const db=new FakeDatabase({
    orders:{[order.localOrderId]:order},
    queue:{[order.localOrderId]:order}
  });
  const store=createStore(db);
  const saved={
    ...order,
    status:'Delivered',
    serverStatus:'delivered',
    serverBalanceDue:50,
    pendingPayment:{requestId,amount:50,method:'bank'},
    syncStatus:'pending'
  };
  const operation={
    operationId:requestId,
    kind:'delivery_collect',
    baseRevision:null,
    targetRevision:null,
    payload:{
      orderId:serverOrderId,
      localOrderId:order.localOrderId,
      syncOrderId:SYNC_ID,
      localRevision:null,
      payment:{request_id:requestId,amount:50,payment_method:'bank'}
    },
    createdAt:'2026-12-16T10:00:00.000Z'
  };
  const first=await store.appendOperation(order.localOrderId,saved,operation);
  assert.equal(first.queue.operations.length,1);
  assert.equal(first.queue.operations[0].kind,'delivery_collect');
  assert.equal(first.queue.operations[0].operationId,requestId);
  assert.equal(db.get('orders',order.localOrderId).pendingPayment.requestId,requestId);
  assert.equal(db.get('queue',order.localOrderId).operations.length,1);

  const second=await store.appendOperation(order.localOrderId,saved,operation);
  assert.equal(second.queue.operations.length,1,'retrying the same UI submission must not append a duplicate payment operation');
  assert.equal(second.queue.operations[0].operationId,requestId);
  assert.equal(db.get('queue',order.localOrderId).operations.length,1);

  const changed={
    ...operation,
    payload:{
      ...operation.payload,
      payment:{request_id:requestId,amount:75,payment_method:'bank'}
    }
  };
  await assert.rejects(store.appendOperation(order.localOrderId,{...saved,serverBalanceDue:75,pendingPayment:{requestId,amount:75,method:'bank'}},changed),{
    code:'POS_OUTBOX_OPERATION_PAYLOAD_CONFLICT'
  });
  assert.equal(db.get('orders',order.localOrderId).pendingPayment.amount,50);
  assert.equal(db.get('queue',order.localOrderId).operations[0].payload.payment.amount,50);
});
