const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const http = require('node:http');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    'google-chrome',
    'google-chrome-stable',
    'chromium',
    'chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ].filter(Boolean);
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ['--version'], { encoding: 'utf8', stdio: 'ignore' });
    if (probe.status === 0) return candidate;
  }
  throw new Error('A native Chromium/Chrome executable is required for the browser IndexedDB acceptance test.');
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function connectCdp(url) {
  if (typeof WebSocket !== 'function') {
    throw new Error('Node.js WebSocket support is required for the Chromium CDP test.');
  }
  const socket = new WebSocket(url);
  const pending = new Map();
  let nextId = 0;
  let closed = false;

  socket.addEventListener('message', event => {
    let message;
    try { message = JSON.parse(String(event.data)); }
    catch (_) { return; }
    if (!message.id || !pending.has(message.id)) return;
    const waiter = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message || 'Chromium DevTools command failed.'));
    else waiter.resolve(message.result || {});
  });
  socket.addEventListener('close', () => {
    closed = true;
    for (const waiter of pending.values()) waiter.reject(new Error('Chromium DevTools connection closed.'));
    pending.clear();
  });

  const ready = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('Could not connect to Chromium DevTools.')), { once: true });
  });

  return {
    ready,
    close: () => socket.close(),
    send(method, params = {}, sessionId) {
      if (closed) return Promise.reject(new Error('Chromium DevTools connection is closed.'));
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        const message = { id, method, params };
        if (sessionId) message.sessionId = sessionId;
        socket.send(JSON.stringify(message));
      });
    }
  };
}

test('native Chromium IndexedDB commits, aborts and survives a database reopen with exact frozen requests', async () => {
  const chrome = findChrome();
  const profile = mkdtempSync(join(tmpdir(), 'flame-chick-pos-idb-'));
  const activePortFile = join(profile, 'DevToolsActivePort');
  const server = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><title>Flame Chick IndexedDB acceptance</title>');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const httpPort = server.address().port;
  const chromeProcess = spawn(chrome, [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profile,
    'about:blank'
  ], { stdio: 'ignore' });

  let cdp;
  try {
    let port = 0;
    let browserPath = '';
    const deadline = Date.now() + 25000;
    while (Date.now() < deadline) {
      if (chromeProcess.exitCode !== null) throw new Error('Chromium exited before enabling its DevTools endpoint.');
      try {
        const lines = readFileSync(activePortFile, 'utf8').trim().split(/\r?\n/);
        port = Number(lines[0]);
        browserPath = lines[1] || '';
        if (Number.isInteger(port) && port > 0 && browserPath.startsWith('/devtools/browser/')) break;
      } catch (_) {}
      await delay(100);
    }
    assert.ok(port > 0 && browserPath, 'Chromium did not expose DevToolsActivePort.');
    cdp = connectCdp('ws://127.0.0.1:' + port + browserPath);
    await cdp.ready;
    const target = await cdp.send('Target.createTarget', { url: 'http://127.0.0.1:' + httpPort + '/index.html' });
    const attached = await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
    const sessionId = attached.sessionId;
    await cdp.send('Runtime.enable', {}, sessionId);

    const outboxSource = readFileSync(join(__dirname, '..', 'order-outbox.js'), 'utf8');
    const storeSource = readFileSync(join(__dirname, '..', 'order-outbox-store.js'), 'utf8');
    const dispatchSource = readFileSync(join(__dirname, '..', 'order-outbox-dispatch.js'), 'utf8');
    const offlineQueueSource = readFileSync(join(__dirname, '..', 'dinein-offline-queue.js'), 'utf8');
    const paymentCollectionSource = readFileSync(join(__dirname, '..', 'payment-collection.js'), 'utf8');
    const backupRestoreSource = readFileSync(join(__dirname, '..', 'backup-restore.js'), 'utf8');
    const loaded = await cdp.send('Runtime.evaluate', {
      expression: outboxSource + '\n' + storeSource + '\n' + dispatchSource + '\n' + offlineQueueSource + '\n' + paymentCollectionSource + '\n' + backupRestoreSource + '\ntrue',
      returnByValue: true
    }, sessionId);
    assert.equal(loaded.result?.value, true, 'The production outbox modules must load in the real browser.');

    const browserResult = await cdp.send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: String.raw`(async () => {
        const check = (condition, message) => { if (!condition) throw new Error(message); };
        const dbName = 'flame-chick-pos-native-outbox-acceptance';
        const openDatabase = () => new Promise((resolve, reject) => {
          const request = indexedDB.open(dbName, 1);
          request.onupgradeneeded = () => {
            request.result.createObjectStore('orders', { keyPath: 'localOrderId' });
            request.result.createObjectStore('queue', { keyPath: 'localOrderId' });
          };
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error || new Error('IndexedDB open failed.'));
        });
        const transactionDone = transaction => new Promise((resolve, reject) => {
          transaction.oncomplete = resolve;
          transaction.onabort = () => reject(transaction.error || new Error('IndexedDB seed transaction aborted.'));
          transaction.onerror = () => reject(transaction.error || new Error('IndexedDB seed transaction failed.'));
        });
        const seed = async (db, order) => {
          const transaction = db.transaction(['orders', 'queue'], 'readwrite');
          transaction.objectStore('orders').put(order);
          transaction.objectStore('queue').put(order);
          await transactionDone(transaction);
        };
        const order = (localOrderId, syncOrderId) => ({
          localOrderId, syncOrderId, orderSource: 'POS',
          fulfillmentType: 'Takeaway', localRevision: 1,
          items: [{ productId: 'product-1', variantId: 'variant-1', quantity: 1 }],
          customerName: 'Browser acceptance', status: 'Pending',
          checkoutPending: false, syncStatus: 'pending',
          receiptConfirmedAt: '2026-12-15T10:00:00.000Z',
          createdAt: '2026-12-15T10:00:00.000Z'
        });
        const requestFor = (syncOrderId, revision) => ({
          endpoint: 'flame-chick-order-api',
          method: 'POST',
          query: null,
          body: {
            action: 'sync_pos_order',
            local_order_id: syncOrderId,
            local_revision: revision,
            publication_id: 'publication-browser-test',
            version_id: 'version-browser-test',
            fulfillment_type: 'pickup',
            customer: { name: 'Browser acceptance', phone: null },
            notes: '',
            items: [{ kind: 'product', product_id: 'product-1', product_variant_id: 'variant-1', quantity: 1, modifiers: [] }]
          }
        });

        const Outbox = globalThis.FlameChickPosOrderOutbox;
        const StoreModule = globalThis.FlameChickPosOrderOutboxStore;
        const OfflineQueue = globalThis.FlameChickPosDineInOfflineQueue;
        const PaymentCollection = globalThis.FlameChickPosPaymentCollection;
        check(Outbox && StoreModule && OfflineQueue && PaymentCollection, 'The actual POS outbox, payment and Dine-in modules did not register in Chromium.');
        const localId1 = 'LOCAL-NATIVE-OUTBOX-1';
        const syncId1 = 'a1000000-0000-4000-8000-000000000001';
        let db = await openDatabase();
        await seed(db, order(localId1, syncId1));

        let store = StoreModule.createOrderOutboxStore({
          db, stores: { orders: 'orders', queue: 'queue' }, outbox: Outbox
        });
        const exactRequest = requestFor(syncId1, 1);
        const prepared = await store.attachRequest(localId1, syncId1, exactRequest);
        check(prepared.operation.requestFingerprint === Outbox.stableStringify(exactRequest),
          'The exact request fingerprint was not persisted.');
        check(Outbox.selectNextOperation(prepared.queue)?.operationId === syncId1,
          'The operation did not become dispatchable after the transaction committed.');

        db.close();
        db = await openDatabase();
        store = StoreModule.createOrderOutboxStore({
          db, stores: { orders: 'orders', queue: 'queue' }, outbox: Outbox
        });
        const reloaded = await store.read(localId1);
        check(JSON.stringify(reloaded.queue.operations[0].request) === JSON.stringify(exactRequest),
          'The immutable request body did not survive a real database close/reopen.');
        const ack = await store.acknowledgeOperation(localId1, {
          operationId: syncId1, sequence: 1, localOrderId: localId1,
          syncOrderId: syncId1, localRevision: 1
        }, {
          serverOrderId: 'a2000000-0000-4000-8000-000000000001',
          serverLocalRevision: 1, syncStatus: 'synced'
        });
        check(ack.queue.operations.length === 0 &&
          ack.queue.lastAcknowledgedSequence === 1 &&
          ack.queue.lastAcknowledgedOperationId === syncId1,
          'The exact acknowledgement did not atomically advance the watermark.');

        db.close();
        db = await openDatabase();
        store = StoreModule.createOrderOutboxStore({
          db, stores: { orders: 'orders', queue: 'queue' }, outbox: Outbox
        });
        const watermark = await store.read(localId1);
        check(watermark.queue.operations.length === 0 &&
          watermark.queue.lastAcknowledgedSequence === 1 &&
          watermark.order.serverLocalRevision === 1,
          'The order projection and acknowledgement watermark did not survive database reopen.');

        const localId2 = 'LOCAL-NATIVE-OUTBOX-2';
        const syncId2 = 'a1000000-0000-4000-8000-000000000002';
        await seed(db, order(localId2, syncId2));
        let aborted = false;
        try {
          await store.attachRequest(localId2, syncId2, requestFor(syncId2, 2));
        } catch (error) {
          aborted = error?.code === 'POS_OUTBOX_REQUEST_MISMATCH';
        }
        check(aborted, 'A request with a different local revision must abort the IndexedDB transaction.');
        const afterAbort = await store.read(localId2);
        check(afterAbort.queue.outboxSchemaVersion === undefined &&
          afterAbort.queue.operations === undefined &&
          afterAbort.order.syncStatus === 'pending',
          'An aborted request preparation partially committed its queue/order changes.');

        // Exercise the real Takeaway dispatcher against native IndexedDB.
        // sendRequest below is deliberately a local mock and never calls Production.
        const localId3 = 'LOCAL-NATIVE-TAKEAWAY-3';
        const syncId3 = 'a1000000-0000-4000-8000-000000000003';
        const takeaway = {
          ...order(localId3, syncId3),
          fulfillmentType: 'Takeaway',
          status: 'Pending',
          syncStatus: 'pending',
          checkoutPending: false,
          customerName: 'Native Takeaway',
          phone: '03001234567',
          notes: 'frozen receipt',
          total: 599,
          catalogPublicationId: 'publication-browser-test',
          catalogVersion: 47
        };
        await store.persistOrderAndQueue(takeaway, true);
        let mockSends = 0;
        const dispatch = globalThis.FlameChickPosOrderOutboxDispatch.createTakeawayCreateDispatcher({
          outbox: Outbox,
          store,
          readOrder: async localOrderId => (await store.read(localOrderId)).order,
          buildSyncPayload: (savedOrder) => ({
            action: 'sync_pos_order',
            local_order_id: savedOrder.syncOrderId,
            local_revision: savedOrder.localRevision,
            publication_id: savedOrder.catalogPublicationId,
            version_id: 'version-browser-test',
            fulfillment_type: 'pickup',
            customer: { name: savedOrder.customerName, phone: savedOrder.phone || null },
            notes: savedOrder.notes || '',
            items: [{ kind: 'product', product_id: 'product-1', product_variant_id: 'variant-1', quantity: 1, modifiers: [] }]
          }),
          syncPayloadContentSignature: payload => {
            const copy = { ...payload };
            delete copy.action; delete copy.local_order_id; delete copy.local_revision; delete copy.payment;
            return JSON.stringify(copy);
          },
          sendRequest: async request => {
            mockSends++;
            check(request.endpoint === 'flame-chick-order-api' && request.method === 'POST',
              'The Takeaway dispatcher sent an unexpected route/method.');
            return {
              ok: true,
              order_id: 'a2000000-0000-4000-8000-000000000003',
              order_number: 'FC-NATIVE-TAKEAWAY',
              local_order_id: syncId3,
              local_revision: 1,
              fulfillment_type: 'pickup',
              status: 'new',
              payment_status: 'unpaid',
              total: 599,
              paid_amount: 0,
              balance_due: 599
            };
          },
          acknowledgementMatches: (request, response) => response.ok === true &&
            response.local_order_id === request.local_order_id &&
            Number(response.local_revision) === Number(request.local_revision) &&
            Outbox.UUID_RE.test(String(response.order_id || '')),
          paymentIntentAcknowledged: () => true,
          applyServerState: (savedOrder, response) => ({
            ...savedOrder,
            serverOrderId: response.order_id,
            serverOrderNumber: response.order_number,
            serverLocalOrderId: response.local_order_id,
            serverLocalRevision: response.local_revision,
            serverStatus: response.status,
            serverPaymentStatus: response.payment_status,
            serverPaidAmount: response.paid_amount,
            serverBalanceDue: response.balance_due,
            status: 'Pending',
            checkoutPending: false,
            syncStatus: 'synced'
          }),
          snapshot: { schemaVersion: 3, publicationId: 'publication-browser-test', versionId: 'version-browser-test' },
          branchId: 'branch-browser-test',
          buildOptions: {},
          now: () => new Date('2026-12-15T10:05:00.000Z')
        });
        const takeawayResult = await dispatch.dispatch(localId3);
        check(takeawayResult.handled === true && mockSends === 1,
          'The Takeaway dispatcher did not make exactly one mock request and complete.');
        check(takeawayResult.order.serverOrderId === 'a2000000-0000-4000-8000-000000000003' &&
          takeawayResult.order.syncStatus === 'synced',
          'The Takeaway server projection did not commit with the acknowledgement.');
        const takeawayPersisted = await store.read(localId3);
        check(takeawayPersisted.queue.operations.length === 0 &&
          takeawayPersisted.queue.lastAcknowledgedSequence === 1 &&
          takeawayPersisted.queue.lastAcknowledgedOperationId === syncId3 &&
          takeawayPersisted.order.serverOrderId === 'a2000000-0000-4000-8000-000000000003',
          'The real Takeaway dispatcher did not atomically persist order acknowledgement and sequence watermark.');


        // Exercise the Delivery create dispatcher against native IndexedDB.
        // The server response is mocked; no Production request is possible.
        const localIdDelivery = 'LOCAL-NATIVE-DELIVERY-3';
        const syncIdDelivery = 'a1000000-0000-4000-8000-000000000013';
        const deliveryAreaId = 'a3000000-0000-4000-8000-000000000013';
        const deliveryOrder = {
          ...order(localIdDelivery, syncIdDelivery),
          fulfillmentType: 'Delivery',
          status: 'Pending',
          syncStatus: 'pending',
          checkoutPending: false,
          customerName: 'Native Delivery',
          phone: '03001234567',
          address: '100 QA Road, Karachi',
          area: 'Native QA Area',
          areaId: deliveryAreaId,
          deliveryAreaId,
          deliveryInstructions: 'Ring the bell',
          proposedPaymentMethod: 'cod',
          catalogPublicationId: 'publication-browser-test',
          catalogVersion: 47,
          total: 650
        };
        await store.persistOrderAndQueue(deliveryOrder, true);
        let deliverySends = 0;
        const deliveryDispatch = globalThis.FlameChickPosOrderOutboxDispatch.createDeliveryCreateDispatcher({
          outbox: Outbox,
          store,
          readOrder: async localOrderId => (await store.read(localOrderId)).order,
          buildSyncPayload: savedOrder => ({
            action: 'sync_pos_order',
            local_order_id: savedOrder.syncOrderId,
            local_revision: savedOrder.localRevision,
            publication_id: savedOrder.catalogPublicationId,
            version_id: 'version-browser-test',
            fulfillment_type: 'delivery',
            customer: { name: savedOrder.customerName, phone: savedOrder.phone || null },
            notes: savedOrder.notes || '',
            proposed_payment_method: 'cod',
            delivery: {
              selection_type: 'listed_area',
              area_id: savedOrder.deliveryAreaId,
              other_locality: null,
              address: savedOrder.address,
              instructions: savedOrder.deliveryInstructions,
              free_delivery: false
            },
            items: [{ kind: 'product', product_id: 'product-1', product_variant_id: 'variant-1', quantity: 1, modifiers: [] }]
          }),
          syncPayloadContentSignature: payload => {
            const copy = { ...payload };
            delete copy.action; delete copy.local_order_id; delete copy.local_revision; delete copy.payment;
            return JSON.stringify(copy);
          },
          sendRequest: async request => {
            deliverySends++;
            check(request.endpoint === 'flame-chick-order-api' &&
              request.body.fulfillment_type === 'delivery' &&
              request.body.delivery.selection_type === 'listed_area' &&
              request.body.delivery.area_id === deliveryAreaId &&
              request.body.delivery.address === deliveryOrder.address &&
              request.body.payment === undefined,
              'The native Delivery dispatcher did not send the server-authoritative Delivery create shape.');
            return {
              ok: true,
              order_id: 'a2000000-0000-4000-8000-000000000013',
              order_number: 'FC-NATIVE-DELIVERY',
              local_order_id: syncIdDelivery,
              local_revision: 1,
              fulfillment_type: 'delivery',
              status: 'new',
              payment_status: 'unpaid',
              total: 650,
              paid_amount: 0,
              balance_due: 650
            };
          },
          acknowledgementMatches: (request, response) => response.ok === true &&
            response.local_order_id === request.local_order_id &&
            Number(response.local_revision) === Number(request.local_revision) &&
            Outbox.UUID_RE.test(String(response.order_id || '')),
          paymentIntentAcknowledged: () => true,
          applyServerState: (savedOrder, response) => ({
            ...savedOrder,
            serverOrderId: response.order_id,
            serverOrderNumber: response.order_number,
            serverLocalOrderId: response.local_order_id,
            serverLocalRevision: response.local_revision,
            serverStatus: response.status,
            serverPaymentStatus: response.payment_status,
            serverPaidAmount: response.paid_amount,
            serverBalanceDue: response.balance_due,
            status: 'Pending',
            checkoutPending: false,
            syncStatus: 'synced'
          }),
          snapshot: { schemaVersion: 3, publicationId: 'publication-browser-test', versionId: 'version-browser-test' },
          branchId: 'branch-browser-test',
          buildOptions: {},
          now: () => new Date('2026-12-15T10:05:30.000Z')
        });
        const deliveryResult = await deliveryDispatch.dispatch(localIdDelivery);
        check(deliveryResult.handled === true && deliverySends === 1,
          'The native Delivery dispatcher did not make exactly one mocked request.');
        const deliveryPersisted = await store.read(localIdDelivery);
        check(deliveryPersisted.queue.operations.length === 0 &&
          deliveryPersisted.queue.lastAcknowledgedSequence === 1 &&
          deliveryPersisted.queue.lastAcknowledgedOperationId === syncIdDelivery &&
          deliveryPersisted.order.serverOrderId === 'a2000000-0000-4000-8000-000000000013' &&
          deliveryPersisted.order.syncStatus === 'synced',
          'The native Delivery create acknowledgement and order projection were not committed atomically.');

        // Exercise POS Delivery payment collection after Rider Delivered.
        // The payment request must survive a real IndexedDB close/reopen before
        // the mocked Production payment acknowledgement is applied.
        const deliveryPaymentRequestId='a7000000-0000-4000-8000-000000000013';
        const deliveryPaymentLedgerId='a8000000-0000-4000-8000-000000000013';
        const deliveryPaymentOrder={
          ...deliveryPersisted.order,
          status:'Delivered',
          serverStatus:'delivered',
          serverPaymentStatus:'unpaid',
          serverPaidAmount:600,
          serverBalanceDue:50,
          balanceDue:50,
          pendingPayment:{requestId:deliveryPaymentRequestId,amount:50,method:'cash'},
          syncStatus:'pending'
        };
        const deliveryCollectOperation=Outbox.createOperation({
          operationId:deliveryPaymentRequestId,
          localOrderId:localIdDelivery,
          syncOrderId:syncIdDelivery,
          sequence:2,
          kind:'delivery_collect',
          baseRevision:null,
          targetRevision:null,
          payload:{
            orderId:'a2000000-0000-4000-8000-000000000013',
            localOrderId:localIdDelivery,
            syncOrderId:syncIdDelivery,
            localRevision:null,
            payment:{request_id:deliveryPaymentRequestId,amount:50,payment_method:'cash'}
          },
          createdAt:'2026-12-15T10:05:35.000Z'
        });
        const deliveryPaymentQueued=await store.appendOperation(localIdDelivery,deliveryPaymentOrder,deliveryCollectOperation);
        check(deliveryPaymentQueued.queue.operations.length===1&&
          deliveryPaymentQueued.queue.operations[0].kind==='delivery_collect'&&
          deliveryPaymentQueued.queue.operations[0].operationId===deliveryPaymentRequestId&&
          deliveryPaymentQueued.order.pendingPayment.requestId===deliveryPaymentRequestId,
          'The POS Delivery payment intent and outbox operation were not stored atomically.');

        db.close();
        db=await openDatabase();
        store=StoreModule.createOrderOutboxStore({
          db,stores:{orders:'orders',queue:'queue'},outbox:Outbox
        });
        const deliveryPaymentReloaded=await store.read(localIdDelivery);
        check(deliveryPaymentReloaded.queue.operations.length===1&&
          deliveryPaymentReloaded.queue.lastAcknowledgedSequence===1&&
          deliveryPaymentReloaded.queue.operations[0].operationId===deliveryPaymentRequestId&&
          deliveryPaymentReloaded.order.pendingPayment.requestId===deliveryPaymentRequestId,
          'The pending Delivery payment request did not survive a native IndexedDB close/reopen.');

        let deliveryCollectionSends=0;
        const deliveryCollectDispatch=globalThis.FlameChickPosOrderOutboxDispatch.createDeliveryCollectDispatcher({
          outbox:Outbox,
          store,
          sendRequest:async request=>{
            deliveryCollectionSends++;
            check(request.endpoint==='flame-chick-order-api'&&
              request.method==='POST'&&
              request.body.action==='collect_payment'&&
              request.body.order_id==='a2000000-0000-4000-8000-000000000013'&&
              request.body.request_id===deliveryPaymentRequestId&&
              Number(request.body.amount)===50&&
              request.body.payment_method==='cash',
              'The native Delivery payment dispatcher did not send the exact frozen payment request.');
            return {
              ok:true,already_processed:true,
              order_id:'a2000000-0000-4000-8000-000000000013',
              request_id:deliveryPaymentRequestId,
              amount:50,
              payment_method:'cash',
              payment_id:deliveryPaymentLedgerId,
              order_status:'completed',
              payment_status:'paid',
              paid_amount:650,
              balance_due:0,
              payment_method_summary:'mixed',
              completed:true
            };
          },
          now:()=>new Date('2026-12-15T10:05:40.000Z')
        });
        const deliveryCollectResult=await deliveryCollectDispatch.dispatch(localIdDelivery);
        check(deliveryCollectResult.handled===true&&deliveryCollectionSends===1,
          'The native Delivery collection dispatcher did not complete exactly one mocked payment acknowledgement.');
        const deliveryPaymentAcknowledged=await store.read(localIdDelivery);
        check(deliveryPaymentAcknowledged.queue.operations.length===0&&
          deliveryPaymentAcknowledged.queue.lastAcknowledgedSequence===2&&
          deliveryPaymentAcknowledged.queue.lastAcknowledgedOperationId===deliveryPaymentRequestId&&
          deliveryPaymentAcknowledged.order.pendingPayment==null&&
          deliveryPaymentAcknowledged.order.serverStatus==='completed'&&
          deliveryPaymentAcknowledged.order.serverPaymentStatus==='paid'&&
          deliveryPaymentAcknowledged.order.serverPaidAmount===650&&
          deliveryPaymentAcknowledged.order.serverBalanceDue===0&&
          deliveryPaymentAcknowledged.order.status==='Completed'&&
          deliveryPaymentAcknowledged.order.syncStatus==='synced',
          'The exact Delivery payment acknowledgement did not atomically commit the order and outbox watermark.');

        // Exercise the initial Dine-in create and its offline additions.
        // The first network response is mocked; follow-on append is persisted
        // in the same IndexedDB acknowledgement transaction.
        const localIdCreate = 'LOCAL-NATIVE-DINEIN-CREATE-5';
        const syncIdCreate = 'a1000000-0000-4000-8000-000000000015';
        const appendIdCreate = 'a3000000-0000-4000-8000-000000000015';
        const originalDineItems = [
          { productId: 'product-base', variantId: 'variant-base', quantity: 1, price: 400, modifiers: [], note: '' }
        ];
        const addedDineItem = {
          productId: 'product-added', variantId: 'variant-added', quantity: 1, price: 300, modifiers: [], note: ''
        };
        const initialDineSnapshot = {
          ...order(localIdCreate, syncIdCreate),
          fulfillmentType: 'Dine-in',
          localRevision: 1,
          status: 'Open',
          syncStatus: 'pending',
          customerName: 'Native Dine-in Create',
          phone: '',
          notes: '',
          tableId: 'table-5',
          tableNumber: 'Table 5',
          catalogPublicationId: 'publication-browser-test',
          catalogVersion: 47,
          subtotal: 400,
          total: 400,
          items: originalDineItems
        };
        const dineCreateOrder = {
          ...initialDineSnapshot,
          localRevision: 2,
          subtotal: 700,
          total: 700,
          items: [...originalDineItems, addedDineItem],
          initialDineInSyncSnapshot: JSON.parse(JSON.stringify(initialDineSnapshot))
        };
        await store.persistOrderAndQueue(dineCreateOrder, true);
        let dineCreateSends = 0;
        const buildInitialDinePayload = savedOrder => ({
          action: 'sync_pos_order',
          local_order_id: savedOrder.syncOrderId,
          local_revision: savedOrder.localRevision,
          publication_id: savedOrder.catalogPublicationId,
          version_id: 'version-browser-test',
          fulfillment_type: 'dine_in',
          customer: { name: savedOrder.customerName, phone: savedOrder.phone || null },
          notes: savedOrder.notes || '',
          table_reference: savedOrder.tableId,
          table_label_snapshot: savedOrder.tableNumber,
          items: (savedOrder.items || []).map(line => ({
            kind: 'product',
            product_id: line.productId,
            product_variant_id: line.variantId,
            quantity: line.quantity,
            modifiers: []
          }))
        });
        const dineCreateDispatch = globalThis.FlameChickPosOrderOutboxDispatch.createDineInCreateDispatcher({
          outbox: Outbox,
          store,
          readOrder: async localOrderId => (await store.read(localOrderId)).order,
          buildSyncPayload: buildInitialDinePayload,
          syncPayloadContentSignature: payload => {
            const copy = { ...payload };
            delete copy.action; delete copy.local_order_id; delete copy.local_revision; delete copy.payment;
            return JSON.stringify(copy);
          },
          sendRequest: async request => {
            dineCreateSends++;
            check(request.body.local_revision === 1 &&
              request.body.fulfillment_type === 'dine_in' &&
              request.body.items.length === 1 &&
              request.body.items[0].product_id === 'product-base',
              'The initial Dine-in dispatcher did not send only the original saved snapshot.');
            return {
              ok: true,
              order_id: 'a2000000-0000-4000-8000-000000000015',
              order_number: 'FC-NATIVE-DINEIN-CREATE',
              local_order_id: syncIdCreate,
              local_revision: 1,
              fulfillment_type: 'dine_in',
              status: 'new',
              payment_status: 'unpaid',
              total: 400,
              paid_amount: 0,
              balance_due: 400
            };
          },
          acknowledgementMatches: (request, response) => response.ok === true &&
            response.local_order_id === request.local_order_id &&
            Number(response.local_revision) === Number(request.local_revision) &&
            Outbox.UUID_RE.test(String(response.order_id || '')),
          paymentIntentAcknowledged: () => true,
          acknowledgeLocalPayment: OfflineQueue.acknowledgeLocalPayment,
          getInitialDineInCoreChanges: OfflineQueue.getInitialDineInCoreChanges,
          buildDineInAppendItems: OfflineQueue.buildDineInAppendItemsFromRemote,
          enqueueAppend: OfflineQueue.enqueueAppend,
          applyServerState: (savedOrder, response) => ({
            ...savedOrder,
            serverOrderId: response.order_id,
            serverOrderNumber: response.order_number,
            serverLocalOrderId: response.local_order_id,
            serverLocalRevision: response.local_revision,
            serverStatus: response.status,
            serverPaymentStatus: response.payment_status,
            serverPaidAmount: response.paid_amount,
            serverBalanceDue: response.balance_due,
            status: 'Open',
            paymentStatus: 'Unpaid',
            paidAmount: 0,
            balanceDue: 400,
            checkoutPending: false,
            syncStatus: 'pending'
          }),
          snapshot: { schemaVersion: 3, publicationId: 'publication-browser-test', versionId: 'version-browser-test' },
          branchId: 'branch-browser-test',
          buildOptions: {},
          createAppendRequestId: () => appendIdCreate,
          now: () => new Date('2026-12-15T10:05:45.000Z')
        });
        const dineCreateResult = await dineCreateDispatch.dispatch(localIdCreate);
        check(dineCreateResult.handled === true && dineCreateSends === 1,
          'The native initial Dine-in create dispatcher did not complete exactly one mocked create.');
        const dineCreatePersisted = await store.read(localIdCreate);
        check(dineCreatePersisted.queue.lastAcknowledgedSequence === 1 &&
          dineCreatePersisted.queue.lastAcknowledgedOperationId === syncIdCreate &&
          dineCreatePersisted.queue.operations.length === 1 &&
          dineCreatePersisted.queue.operations[0].kind === 'dinein_append' &&
          dineCreatePersisted.queue.operations[0].operationId === appendIdCreate &&
          dineCreatePersisted.queue.operations[0].sequence === 2 &&
          dineCreatePersisted.queue.operations[0].baseRevision === 1 &&
          dineCreatePersisted.queue.operations[0].targetRevision === 2 &&
          dineCreatePersisted.order.serverLocalRevision === 1 &&
          dineCreatePersisted.order.localRevision === 2,
          'The initial Dine-in create acknowledgement did not atomically expose the next append after its create watermark.');

        // Exercise the Dine-in append dispatcher against native IndexedDB.
        // The request sender below is a local mock; it cannot reach Production.
        const localId4 = 'LOCAL-NATIVE-DINEIN-4';
        const syncId4 = 'a1000000-0000-4000-8000-000000000004';
        const serverId4 = 'a2000000-0000-4000-8000-000000000004';
        const appendId4 = 'a3000000-0000-4000-8000-000000000004';
        const dineItems = [
          { productId: 'product-existing', variantId: 'variant-existing', quantity: 1, price: 400 },
          { productId: 'product-new', variantId: 'variant-new', quantity: 1, price: 300 }
        ];
        let dineIn = {
          ...order(localId4, syncId4),
          fulfillmentType: 'Dine-in',
          localRevision: 6,
          serverOrderId: serverId4,
          serverLocalOrderId: syncId4,
          serverLocalRevision: 5,
          customerName: 'Native Dine-in',
          phone: '',
          notes: '',
          tableId: 'table-4',
          tableNumber: 'Table 4',
          catalogPublicationId: 'publication-browser-test',
          catalogVersion: 47,
          subtotal: 700,
          total: 700,
          paymentStatus: 'Unpaid',
          paidAmount: 0,
          balanceDue: 700,
          status: 'Open',
          syncStatus: 'pending',
          items: dineItems
        };
        dineIn = OfflineQueue.enqueueAppend(dineIn, {
          baseServerRevision: 5,
          localRevision: 6,
          requestId: appendId4,
          items: [dineItems[1]],
          fullItems: dineItems,
          createdAt: '2026-12-15T10:06:00.000Z'
        });
        await store.persistOrderAndQueue(dineIn, true);
        const buildDineInPayload = savedOrder => {
          const payload = {
            action: 'sync_pos_order',
            local_order_id: savedOrder.syncOrderId,
            local_revision: savedOrder.localRevision,
            publication_id: savedOrder.catalogPublicationId,
            version_id: 'version-browser-test',
            fulfillment_type: 'dine_in',
            customer: { name: savedOrder.customerName, phone: savedOrder.phone || null },
            notes: savedOrder.notes || '',
            table_reference: savedOrder.tableId,
            table_label: savedOrder.tableNumber,
            items: (savedOrder.items || []).map(line => ({
              kind: 'product',
              product_id: line.productId,
              product_variant_id: line.variantId,
              quantity: line.quantity,
              modifiers: []
            }))
          };
          if (savedOrder.pendingPayment) {
            payload.payment = {
              request_id: savedOrder.pendingPayment.requestId,
              amount: savedOrder.pendingPayment.amount,
              payment_method: savedOrder.pendingPayment.method
            };
          }
          return payload;
        };
        let dineInSends = 0;
        const dineInDispatch = globalThis.FlameChickPosOrderOutboxDispatch.createDineInAppendDispatcher({
          outbox: Outbox,
          store,
          buildSyncPayload: buildDineInPayload,
          syncPayloadContentSignature: payload => {
            const copy = { ...payload };
            delete copy.action; delete copy.local_order_id; delete copy.local_revision; delete copy.payment;
            return JSON.stringify(copy);
          },
          sendRequest: async request => {
            dineInSends++;
            check(request.body.amendment_mode === 'append' &&
              request.body.amendment_request_id === appendId4 &&
              request.body.base_server_revision === 5 &&
              request.body.local_revision === 6,
              'The native Dine-in dispatcher did not send the exact append request.');
            return {
              ok: true,
              order_id: serverId4,
              order_number: 'FC-NATIVE-DINEIN',
              local_order_id: syncId4,
              local_revision: 6,
              fulfillment_type: 'dine_in',
              amendment_request_id: appendId4,
              status: 'new',
              payment_status: 'unpaid',
              total: 700,
              paid_amount: 0,
              balance_due: 700
            };
          },
          acknowledgementMatches: (request, response) => response.ok === true &&
            response.local_order_id === request.local_order_id &&
            Number(response.local_revision) === Number(request.local_revision) &&
            Outbox.UUID_RE.test(String(response.order_id || '')),
          normalizeAppendQueue: OfflineQueue.normalizeAppendQueue,
          acknowledgeAppend: OfflineQueue.acknowledgeAppend,
          acknowledgeLocalPayment: OfflineQueue.acknowledgeLocalPayment,
          applyServerState: (savedOrder, response) => ({
            ...savedOrder,
            serverOrderId: response.order_id,
            serverOrderNumber: response.order_number,
            serverLocalOrderId: response.local_order_id,
            serverLocalRevision: response.local_revision,
            serverStatus: response.status,
            serverPaymentStatus: response.payment_status,
            serverPaidAmount: response.paid_amount,
            serverBalanceDue: response.balance_due,
            status: 'Open',
            syncStatus: 'synced'
          }),
          snapshot: { schemaVersion: 3, publicationId: 'publication-browser-test', versionId: 'version-browser-test' },
          branchId: 'branch-browser-test',
          buildOptions: {},
          now: () => new Date('2026-12-15T10:07:00.000Z')
        });
        const dineInResult = await dineInDispatch.dispatch(localId4);
        check(dineInResult.handled === true && dineInSends === 1,
          'The Dine-in append dispatcher did not complete exactly one mock request.');
        const dineInPersisted = await store.read(localId4);
        check(dineInPersisted.queue.operations.length === 0 &&
          dineInPersisted.queue.lastAcknowledgedSequence === 1 &&
          dineInPersisted.queue.lastAcknowledgedOperationId === appendId4 &&
          dineInPersisted.order.serverLocalRevision === 6 &&
          dineInPersisted.order.pendingDineInAppends === undefined,
          'The real Dine-in dispatcher did not atomically commit its append projection and outbox watermark.');

        // A later payment-only table close must append after the preserved
        // acknowledgement watermark and use only the dedicated settle action.
        const paymentRequestId = 'a4000000-0000-4000-8000-000000000004';
        const paymentLedgerId = 'a5000000-0000-4000-8000-000000000004';
        const paidDineIn = {
          ...dineInPersisted.order,
          status: 'Completed',
          paymentStatus: 'Paid',
          paidAmount: 700,
          balanceDue: 0,
          total: 700,
          localDineInPaidAmount: 700,
          localDineInClosedPendingSync: true,
          localDineInPaymentSyncState: 'pending',
          localDineInPaidAt: '2026-12-15T10:08:00.000Z',
          pendingPayment: { requestId: paymentRequestId, amount: 700, method: 'cash' },
          syncStatus: 'pending'
        };
        await store.persistOrderAndQueue(paidDineIn, true);
        const settleDispatcher = globalThis.FlameChickPosOrderOutboxDispatch.createDineInSettleDispatcher({
          outbox: Outbox,
          store,
          sendRequest: async request => {
            check(request.body.action === 'settle_dinein_payment' &&
              request.body.order_id === serverId4 &&
              request.body.local_order_id === syncId4 &&
              request.body.local_revision === 6 &&
              request.body.request_id === paymentRequestId &&
              request.body.amount === 700 &&
              request.body.payment_method === 'cash' &&
              !Object.hasOwn(request.body, 'items') &&
              !Object.hasOwn(request.body, 'full_order_items'),
              'The native settlement dispatcher did not send only the exact payment-only request.');
            return {
              ok: true,
              already_processed: false,
              order_id: serverId4,
              local_order_id: syncId4,
              local_revision: 6,
              fulfillment_type: 'dine_in',
              status: 'completed',
              payment_status: 'paid',
              total: 700,
              paid_amount: 700,
              balance_due: 0,
              request_id: paymentRequestId,
              amount: 700,
              payment_method: 'cash',
              payment_method_summary: 'cash',
              payment_id: paymentLedgerId
            };
          },
          acknowledgementMatches: (request, response) => response.ok === true &&
            response.local_order_id === request.local_order_id &&
            Number(response.local_revision) === Number(request.local_revision) &&
            Outbox.UUID_RE.test(String(response.order_id || '')),
          acknowledgeLocalPayment: OfflineQueue.acknowledgeLocalPayment,
          now: () => new Date('2026-12-15T10:09:00.000Z')
        });
        const settleResult = await settleDispatcher.dispatch(localId4);
        check(settleResult.handled === true && settleResult.sent === 1,
          'The native Dine-in payment-only dispatcher did not finish its mocked settlement.');
        const settledPersisted = await store.read(localId4);
        check(settledPersisted.queue.operations.length === 0 &&
          settledPersisted.queue.lastAcknowledgedSequence === 2 &&
          settledPersisted.queue.lastAcknowledgedOperationId === paymentRequestId &&
          settledPersisted.order.localDineInClosedPendingSync === false &&
          settledPersisted.order.pendingPayment === undefined &&
          settledPersisted.order.serverLocalRevision === 6,
          'The native settlement dispatcher did not atomically preserve and advance the existing sequence watermark.');


        // Exercise the actual V2 local-first lifecycle using the real IndexedDB adapter.
        // Open saves and additions must stay local with no outbox row; only final paid closure
        // creates one immutable create_order command. The network is mocked throughout.
        const v2LocalOrderId='LOCAL-NATIVE-DINEIN-V2-1';
        const v2SyncOrderId='a9100000-0000-4000-8000-000000000001';
        const v2PaymentRequestId='a9200000-0000-4000-8000-000000000001';
        const v2PaymentLedgerId='a9300000-0000-4000-8000-000000000001';
        const v2CatalogSnapshot={
          schemaVersion:3,
          publicationId:'publication-v2-browser-test',
          publicationNumber:48
        };
        const v2BaseItem={
          productId:'v2-product-base',variantId:'v2-variant-base',
          quantity:1,price:400,modifiers:[],note:''
        };
        const v2AddedItem={
          productId:'v2-product-added',variantId:'v2-variant-added',
          quantity:1,price:300,modifiers:[],note:''
        };
        const v2OpenOrder={
          ...order(v2LocalOrderId,v2SyncOrderId),
          fulfillmentType:'Dine-in',
          dineInLifecycleVersion:2,
          dineInBranchId:'branch-browser-test',
          dineInCatalogSnapshotKey:'snapshot-publication-v2-48',
          localRevision:1,
          status:'Open',
          checkoutPending:false,
          syncStatus:'local_only',
          customerName:'Native V2 Dine-in',
          phone:'',
          notes:'local-first browser acceptance',
          tableId:'table-v2-native',
          tableNumber:'Table V2 Native',
          catalogPublicationId:v2CatalogSnapshot.publicationId,
          catalogVersion:v2CatalogSnapshot.publicationNumber,
          subtotal:400,
          discount:0,
          total:400,
          paymentStatus:'Unpaid',
          paidAmount:0,
          balanceDue:400,
          items:[v2BaseItem]
        };
        await store.persistOrderAndQueue(v2OpenOrder,false,{preserveLegacy:true});
        let v2State=await store.read(v2LocalOrderId);
        check(!!v2State.order&&!v2State.queue&&v2State.order.syncStatus==='local_only',
          'An open V2 Dine-in check must persist locally without creating a Production outbox command.');

        const v2EditedOrder={
          ...v2State.order,
          localRevision:2,
          updatedAt:'2026-12-19T10:00:00.000Z',
          items:[v2BaseItem,v2AddedItem],
          subtotal:700,
          total:700,
          balanceDue:700
        };
        await store.persistOrderAndQueue(v2EditedOrder,false,{preserveLegacy:true});
        v2State=await store.read(v2LocalOrderId);
        check(!v2State.queue&&v2State.order.items.length===2&&
          v2State.order.localRevision===2&&v2State.order.total===700,
          'V2 item additions must remain in the local order and must not enqueue or dispatch an append.');

        const v2WithPayment=PaymentCollection.attachPendingPayment(v2State.order,{
          requestId:v2PaymentRequestId,
          amount:700,
          method:'Cash',
          createdAt:'2026-12-19T10:01:00.000Z'
        });
        const v2ClosedOrder={
          ...OfflineQueue.markLocalPaid(v2WithPayment),
          dineInLifecycleVersion:2,
          dineInBranchId:'branch-browser-test',
          localDineInPaidAt:'2026-12-19T10:01:00.000Z',
          syncStatus:'pending'
        };
        await store.persistOrderAndQueue(v2ClosedOrder,true,{preserveLegacy:true});
        v2State=await store.read(v2LocalOrderId);
        check(v2State.order.localDineInClosedPendingSync===true&&
          v2State.order.paymentStatus==='Paid'&&v2State.order.status==='Completed'&&
          v2State.queue&&v2State.queue.operations===undefined,
          'Local payment closure must atomically persist the paid order and a recoverable legacy-compatible queue row.');

        const v2FrozenRequests=[];
        let v2SendAttempts=0;
        const v2CreateDispatcher=globalThis.FlameChickPosOrderOutboxDispatch.createDineInCreateDispatcher({
          outbox:Outbox,
          store,
          readOrder:async localOrderId=>(await store.read(localOrderId)).order,
          buildSyncPayload:(savedOrder,snapshot,branchId)=>{
            check(branchId==='branch-browser-test'&&
              snapshot.publicationId===v2CatalogSnapshot.publicationId&&
              snapshot.publicationNumber===v2CatalogSnapshot.publicationNumber,
              'V2 create did not use its original branch and pinned catalog snapshot.');
            const body={
              action:'sync_pos_order',
              local_order_id:savedOrder.syncOrderId,
              local_revision:savedOrder.localRevision,
              publication_id:snapshot.publicationId,
              version_id:'version-v2-browser-test',
              fulfillment_type:'dine_in',
              customer:{name:savedOrder.customerName,phone:savedOrder.phone||null},
              notes:savedOrder.notes||'',
              table_reference:savedOrder.tableId,
              table_label_snapshot:savedOrder.tableNumber,
              items:(savedOrder.items||[]).map(item=>({
                kind:'product',
                product_id:item.productId,
                product_variant_id:item.variantId,
                quantity:item.quantity,
                modifiers:[]
              }))
            };
            if(savedOrder.pendingPayment){
              body.payment={
                request_id:savedOrder.pendingPayment.requestId,
                amount:Number(savedOrder.pendingPayment.amount),
                payment_method:String(savedOrder.pendingPayment.method).toLowerCase()
              };
            }
            return body;
          },
          syncPayloadContentSignature:payload=>{
            const copy={...payload};
            delete copy.action;
            delete copy.local_order_id;
            delete copy.local_revision;
            delete copy.payment;
            return JSON.stringify(copy);
          },
          sendRequest:async request=>{
            v2SendAttempts++;
            v2FrozenRequests.push(JSON.parse(JSON.stringify(request)));
            check(request.endpoint==='flame-chick-order-api'&&
              request.method==='POST'&&
              request.body.action==='sync_pos_order'&&
              request.body.local_order_id===v2SyncOrderId&&
              request.body.local_revision===2&&
              request.body.fulfillment_type==='dine_in'&&
              request.body.table_reference==='table-v2-native'&&
              request.body.table_label_snapshot==='Table V2 Native'&&
              request.body.items.length===2&&
              request.body.payment.request_id===v2PaymentRequestId&&
              Number(request.body.payment.amount)===700&&
              request.body.payment.payment_method==='cash',
              'V2 must send one final full-cart create with the exact table and payment details.');
            if(v2SendAttempts===1)throw new TypeError('Failed to fetch');
            return {
              ok:true,
              order_id:'a9400000-0000-4000-8000-000000000001',
              order_number:'FC-NATIVE-DINEIN-V2-1',
              local_order_id:v2SyncOrderId,
              local_revision:2,
              fulfillment_type:'dine_in',
              status:'completed',
              payment_status:'paid',
              subtotal:700,
              total:700,
              paid_amount:700,
              balance_due:0,
              currency_code:'PKR',
              payment_method_summary:'cash',
              request_id:v2PaymentRequestId,
              amount:700,
              payment_method:'cash',
              payment_id:v2PaymentLedgerId
            };
          },
          acknowledgementMatches:(request,response)=>response.ok===true&&
            response.local_order_id===request.local_order_id&&
            Number(response.local_revision)===Number(request.local_revision)&&
            Outbox.UUID_RE.test(String(response.order_id||'')),
          paymentIntentAcknowledged:(requestPayment,pendingPayment,response)=>
            requestPayment.request_id===pendingPayment.requestId&&
            Number(requestPayment.amount)===Number(pendingPayment.amount)&&
            requestPayment.payment_method===pendingPayment.method&&
            response.request_id===requestPayment.request_id&&
            Number(response.amount)===Number(requestPayment.amount)&&
            response.payment_method===requestPayment.payment_method,
          acknowledgeLocalPayment:OfflineQueue.acknowledgeLocalPayment,
          getInitialDineInCoreChanges:OfflineQueue.getInitialDineInCoreChanges,
          buildDineInAppendItems:OfflineQueue.buildDineInAppendItemsFromRemote,
          enqueueAppend:OfflineQueue.enqueueAppend,
          applyServerState:(savedOrder,response)=>({
            ...savedOrder,
            serverOrderId:response.order_id,
            serverOrderNumber:response.order_number,
            serverLocalOrderId:response.local_order_id,
            serverLocalRevision:response.local_revision,
            serverStatus:response.status,
            serverPaymentStatus:response.payment_status,
            serverPaidAmount:response.paid_amount,
            serverBalanceDue:response.balance_due,
            status:'Completed',
            paymentStatus:'Paid',
            paidAmount:response.paid_amount,
            balanceDue:0,
            checkoutPending:false,
            syncStatus:'pending'
          }),
          snapshot:{schemaVersion:3,publicationId:v2CatalogSnapshot.publicationId,publicationNumber:48},
          resolveSnapshot:async()=>v2CatalogSnapshot,
          branchId:'branch-browser-test',
          buildOptions:{},
          now:()=>new Date('2026-12-19T10:02:00.000Z')
        });
        const v2Prepared=await v2CreateDispatcher.prepare(v2LocalOrderId);
        check(v2Prepared.prepared===true&&v2SendAttempts===0&&
          v2Prepared.request.body.items.length===2&&
          v2Prepared.request.body.payment.request_id===v2PaymentRequestId,
          'V2 prepare must freeze the final order and payment without sending it.');
        v2State=await store.read(v2LocalOrderId);
        check(v2State.queue.outboxSchemaVersion===Outbox.VERSION&&
          v2State.queue.operations.length===1&&
          v2State.queue.operations[0].kind==='create_order'&&
          v2State.queue.operations[0].operationId===v2SyncOrderId&&
          v2State.queue.operations[0].requestFingerprint===Outbox.stableStringify(v2Prepared.request),
          'V2 final checkout must create exactly one durable frozen create operation.');

        let v2FirstAttemptFailed=false;
        try{
          await v2CreateDispatcher.dispatch(v2LocalOrderId);
        }catch(error){
          v2FirstAttemptFailed=error instanceof TypeError;
        }
        check(v2FirstAttemptFailed&&v2SendAttempts===1,
          'The native V2 retry test did not simulate the expected lost network acknowledgement.');
        const v2AfterFailure=await store.read(v2LocalOrderId);
        check(v2AfterFailure.queue.operations.length===1&&
          v2AfterFailure.queue.operations[0].state==='syncing'&&
          JSON.stringify(v2AfterFailure.queue.operations[0].request)===JSON.stringify(v2Prepared.request)&&
          v2AfterFailure.order.pendingPayment.requestId===v2PaymentRequestId&&
          v2AfterFailure.order.localDineInClosedPendingSync===true,
          'A lost acknowledgement must preserve the original request, payment intent and local table release.');

        const v2DispatchResult=await v2CreateDispatcher.dispatch(v2LocalOrderId);
        check(v2DispatchResult.handled===true&&v2SendAttempts===2&&
          JSON.stringify(v2FrozenRequests[0])===JSON.stringify(v2FrozenRequests[1])&&
          JSON.stringify(v2FrozenRequests[1])===JSON.stringify(v2Prepared.request),
          'V2 network retry must resend the byte-equivalent frozen request, never rebuild or recollect payment.');
        const v2Acknowledged=await store.read(v2LocalOrderId);
        check(v2Acknowledged.queue.operations.length===0&&
          v2Acknowledged.queue.lastAcknowledgedSequence===1&&
          v2Acknowledged.queue.lastAcknowledgedOperationId===v2SyncOrderId&&
          v2Acknowledged.order.serverOrderId==='a9400000-0000-4000-8000-000000000001'&&
          v2Acknowledged.order.serverLocalRevision===2&&
          v2Acknowledged.order.localDineInClosedPendingSync===false&&
          v2Acknowledged.order.pendingPayment===undefined&&
          v2Acknowledged.order.localDineInPaymentSyncState==='confirmed'&&
          v2Acknowledged.order.status==='Completed'&&
          v2Acknowledged.order.paymentStatus==='Paid'&&
          v2Acknowledged.order.paidAmount===700&&
          v2Acknowledged.order.balanceDue===0&&
          v2Acknowledged.order.tableId==='table-v2-native'&&
          v2Acknowledged.order.syncStatus==='synced',
          'The exact V2 Production acknowledgement must atomically confirm payment and preserve closed table history.');

        const restoreDbName='flame-chick-pos-native-backup-restore-acceptance';
        const restoreDefs=[
          {field:'menu',name:'menu',keyPath:'ID'},{field:'categories',name:'categories',keyPath:'ID'},
          {field:'orders',name:'orders',keyPath:'localOrderId'},{field:'queue',name:'queue',keyPath:'localOrderId'},
          {field:'statusQueue',name:'statusQueue',keyPath:'key'},{field:'settings',name:'settings',keyPath:'key'},
          {field:'deliveryAreas',name:'deliveryAreas',keyPath:'ID'},{field:'tables',name:'tables',keyPath:'id'},
          {field:'catalog',name:'catalog',keyPath:'key'}
        ];
        const restoreNames=restoreDefs.map(item=>item.name);
        const restoreDb=await new Promise((resolve,reject)=>{
          const request=indexedDB.open(restoreDbName,1);
          request.onupgradeneeded=()=>{for(const item of restoreDefs)request.result.createObjectStore(item.name,{keyPath:item.keyPath});};
          request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error||new Error('Backup IndexedDB open failed.'));
        });
        const oldRows={menu:[{ID:'old-menu'}],categories:[{ID:'old-category'}],orders:[{localOrderId:'LOCAL-OLD'}],
          queue:[{localOrderId:'LOCAL-OLD'}],statusQueue:[{key:'old-status'}],settings:[{key:'old-setting'}],
          deliveryAreas:[{ID:'old-area'}],tables:[{id:'T-OLD'}],catalog:[{key:'old-catalog'}]};
        const seedRestore=restoreDb.transaction(restoreNames,'readwrite');
        for(const item of restoreDefs)for(const row of oldRows[item.field])seedRestore.objectStore(item.name).put(row);
        await transactionDone(seedRestore);
        const BackupRestore=globalThis.FlameChickPosBackupRestoreStore;check(!!BackupRestore,'Backup helper failed to load.');
        const restoreOrder={orderSource:'POS',localOrderId:'LOCAL-BACKUP-NATIVE',syncOrderId:'a1000000-0000-4000-8000-000000000091',
          fulfillmentType:'Takeaway',localRevision:1,status:'Pending',checkoutPending:false,syncStatus:'pending',
          receiptConfirmedAt:'2026-12-15T09:00:00.000Z',items:[{productId:'p1',variantId:'v1',quantity:1}],total:100};
        let restoreQueue=Outbox.wrapLegacyQueueRow(restoreOrder);
        restoreQueue=Outbox.updateOperation(restoreQueue,restoreOrder.syncOrderId,{state:'needs_review'});
        restoreQueue.syncStatus='needs_review';restoreQueue.lastSyncError='Preserve manager review';
        const restorePayload={format:BackupRestore.FORMAT,exportedAt:'2026-12-16T09:00:00.000Z',
          menu:[{ID:'new-menu'}],categories:[{ID:'new-category'}],orders:[restoreOrder],queue:[restoreQueue],
          statusQueue:[{key:'new-status',orderId:'remote-1',status:'ready'}],settings:[{key:'new-setting',value:1}],
          deliveryAreas:[{ID:'new-area'}],tables:[{id:'T-9'}],catalog:[{key:'snapshot',value:{schemaVersion:3}}]};
        const backupStore=BackupRestore.createBackupRestoreStore({db:restoreDb,
          stores:{settings:'settings',menu:'menu',categories:'categories',deliveryAreas:'deliveryAreas',
            orders:'orders',queue:'queue',statusQueue:'statusQueue',tables:'tables',catalog:'catalog'},outbox:Outbox});
        const fields=restoreDefs.map(item=>item.field);
        const comparable=snapshot=>JSON.stringify(Object.fromEntries(fields.map(field=>[field,snapshot[field]])));
        const beforeRestore=await backupStore.snapshot();
        check(fields.every(field=>Array.isArray(beforeRestore[field])&&beforeRestore[field].length===1),'Snapshot missed a local store.');
        let invalidRejected=false;
        try{await backupStore.restore({...restorePayload,orders:[{orderSource:'POS'}]});}catch(_){invalidRejected=true;}
        check(invalidRejected&&comparable(await backupStore.snapshot())===comparable(beforeRestore),'Invalid restore changed local data.');
        const abortingDb={transaction(names,mode){
          const transaction=restoreDb.transaction(names,mode);
          return new Proxy(transaction,{get(target,property){
            if(property==='objectStore')return name=>{
              const objectStore=target.objectStore(name);
              return {clear:()=>objectStore.clear(),getAll:()=>objectStore.getAll(),put:value=>{
                const request=objectStore.put(value);
                if(name==='orders'&&value.localOrderId===restoreOrder.localOrderId)request.addEventListener('success',()=>{try{target.abort();}catch(_){}},{once:true});
                return request;
              }};
            };
            const value=Reflect.get(target,property,target);return typeof value==='function'?value.bind(target):value;
          },set(target,property,value){target[property]=value;return true;}});
        }};
        const abortStore=BackupRestore.createBackupRestoreStore({db:abortingDb,
          stores:{settings:'settings',menu:'menu',categories:'categories',deliveryAreas:'deliveryAreas',
            orders:'orders',queue:'queue',statusQueue:'statusQueue',tables:'tables',catalog:'catalog'},outbox:Outbox});
        let restoreAborted=false;try{await abortStore.restore(restorePayload);}catch(_){restoreAborted=true;}
        check(restoreAborted&&comparable(await backupStore.snapshot())===comparable(beforeRestore),'Native IDB abort did not roll back the restore.');
        await backupStore.restore(restorePayload);
        const afterRestore=await backupStore.snapshot();
        check(comparable(afterRestore)===comparable(restorePayload),'Restore did not replace all nine stores.');
        check(afterRestore.queue[0].operations[0].state==='needs_review'&&
          afterRestore.queue[0].lastAcknowledgedSequence===restoreQueue.lastAcknowledgedSequence,'Needs Review or watermark was changed.');
        restoreDb.close();
        await new Promise((resolve,reject)=>{
          const deletion=indexedDB.deleteDatabase(restoreDbName);deletion.onsuccess=resolve;
          deletion.onerror=()=>reject(deletion.error||new Error('Restore test DB cleanup failed.'));
          deletion.onblocked=()=>reject(new Error('Restore test DB deletion blocked.'));
        });
        db.close();
        await new Promise((resolve, reject) => {
          const deletion = indexedDB.deleteDatabase(dbName);
          deletion.onsuccess = resolve;
          deletion.onerror = () => reject(deletion.error || new Error('IndexedDB test database cleanup failed.'));
          deletion.onblocked = () => reject(new Error('IndexedDB test database deletion was blocked.'));
        });
        return {
          requestSurvivedReopen: true,
          acknowledgementWatermarkSurvivedReopen: true,
          invalidRequestTransactionAborted: true,
          dineInAppendAcknowledgementPersisted: true,
          dineInSettlementAcknowledgementPersisted: true,
          deliveryCreateAcknowledgementPersisted: true,
          deliveryCollectionSurvivedReopen: true,
          deliveryCollectionAcknowledgementPersisted: true,
          dineInCreateAppendHandoffPersisted: true,
          v2OpenAndAdditionSavesRemainLocal: true,
          v2FinalPaidCreateFrozenBeforeSend: true,
          v2LostAcknowledgementRetriesIdenticalRequest: true,
          v2ExactPaymentAcknowledgementReleasesOutbox: true,
          backupSnapshotIncludesAllStores: true,
          backupValidationPreventsEarlyWrites: true,
          backupRestoreAbortRollsBackAllStores: true,
          backupRestorePreservesReviewOutbox: true
        };
      })()`
    }, sessionId);

    if (browserResult.exceptionDetails) {
      throw new Error(browserResult.exceptionDetails.exception?.description ||
        browserResult.exceptionDetails.text || 'The native IndexedDB browser test failed.');
    }
    assert.deepEqual(browserResult.result?.value, {
      requestSurvivedReopen: true,
      acknowledgementWatermarkSurvivedReopen: true,
      invalidRequestTransactionAborted: true,
      dineInAppendAcknowledgementPersisted: true,
      dineInSettlementAcknowledgementPersisted: true,
      deliveryCreateAcknowledgementPersisted: true,
      deliveryCollectionSurvivedReopen: true,
      deliveryCollectionAcknowledgementPersisted: true,
      dineInCreateAppendHandoffPersisted: true,
      v2OpenAndAdditionSavesRemainLocal: true,
      v2FinalPaidCreateFrozenBeforeSend: true,
      v2LostAcknowledgementRetriesIdenticalRequest: true,
      v2ExactPaymentAcknowledgementReleasesOutbox: true,
      backupSnapshotIncludesAllStores: true,
      backupValidationPreventsEarlyWrites: true,
      backupRestoreAbortRollsBackAllStores: true,
      backupRestorePreservesReviewOutbox: true
    });
  } finally {
    try { cdp?.close(); } catch (_) {}
    try { chromeProcess.kill('SIGTERM'); } catch (_) {}
    try { server.close(); } catch (_) {}
    try { rmSync(profile, { recursive: true, force: true }); } catch (_) {}
  }
});
