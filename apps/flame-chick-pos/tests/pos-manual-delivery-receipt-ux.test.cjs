'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const syncV3Source = fs.readFileSync(path.join(__dirname, '..', 'sync-v3.js'), 'utf8');

function functionSource(name, nextMarker) {
  const start = source.indexOf('async function ' + name + '(');
  assert.notEqual(start, -1, 'function ' + name + ' must exist');
  const end = source.indexOf(nextMarker, start);
  assert.notEqual(end, -1, 'end marker for ' + name + ' must exist');
  return source.slice(start, end).trim();
}

function regularFunctionSource(name, nextMarker) {
  const asyncStart = source.indexOf('async function ' + name + '(');
  const start = asyncStart !== -1 ? asyncStart : source.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, 'function ' + name + ' must exist');
  const end = source.indexOf(nextMarker, start);
  assert.notEqual(end, -1, 'end marker for ' + name + ' must exist');
  return source.slice(start, end).trim();
}

function makeButton(innerHTML) {
  const attributes = new Map();
  const classes = new Set();
  return {
    innerHTML,
    disabled: false,
    attributes,
    classes,
    classList: {
      add(value) { classes.add(value); },
      remove(value) { classes.delete(value); },
      contains(value) { return classes.has(value); }
    },
    setAttribute(name, value) { attributes.set(name, value); },
    removeAttribute(name) { attributes.delete(name); },
    hasAttribute(name) { return attributes.has(name); }
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function loadGuard(button, orderType = 'Delivery') {
  const sandbox = {
    orderActionInProgress: false,
    $: (id) => id === 'placeBtn' || id === 'printThermalBtn' ? button : ({ value: orderType }),
    showToast() {},
    console: { error() {} }
  };
  vm.createContext(sandbox);
  vm.runInContext(functionSource('guardedOrderAction', '\n\nfunction setupCashierControls'), sandbox);
  return sandbox;
}

test('rapid Place Order clicks share one submission, show a spinner immediately, and restore markup after success', async () => {
  const button = makeButton('PLACE ORDER');
  const sandbox = loadGuard(button);
  const pending = deferred();
  let submitCalls = 0;
  const submit = () => { submitCalls += 1; return pending.promise; };

  const first = sandbox.guardedOrderAction('placeBtn', submit);
  const second = sandbox.guardedOrderAction('placeBtn', submit);

  assert.equal(submitCalls, 1, 'only one manual order submission may start');
  assert.equal(button.disabled, true);
  assert.equal(button.hasAttribute('aria-busy'), true);
  assert.equal(button.classList.contains('is-loading'), true);
  assert.match(button.innerHTML, /button-spinner/);
  assert.match(button.innerHTML, /PLACING ORDER/);

  pending.resolve(true);
  await Promise.all([first, second]);

  assert.equal(button.disabled, false);
  assert.equal(button.innerHTML, 'PLACE ORDER');
  assert.equal(button.hasAttribute('aria-busy'), false);
  assert.equal(button.classList.contains('is-loading'), false);
});

test('Place Order button is restored after a handled submission failure and can be retried', async () => {
  const button = makeButton('PLACE ORDER');
  const sandbox = loadGuard(button);
  let calls = 0;

  const failed = await sandbox.guardedOrderAction('placeBtn', async () => {
    calls += 1;
    throw new Error('mock order submission failed');
  });

  assert.equal(failed, false);
  assert.equal(button.disabled, false);
  assert.equal(button.innerHTML, 'PLACE ORDER');
  assert.equal(button.hasAttribute('aria-busy'), false);

  const retried = await sandbox.guardedOrderAction('placeBtn', async () => {
    calls += 1;
    return 'retry-ok';
  });
  assert.equal(retried, 'retry-ok');
  assert.equal(calls, 2);
});

test('non-editable receipt closes only after the mocked QZ print promise confirms success', async () => {
  const status = { textContent: 'Ready', classList: { add(value) { this.error = value; } } };
  const pending = deferred();
  let closeCalls = 0;
  let printCalls = 0;
  const sandbox = {
    $: (id) => id === 'receiptStatusText' ? status : null,
    printThermalReceipt: async () => { printCalls += 1; return pending.promise; },
    closeModal: (id) => { assert.equal(id, 'receiptModal'); closeCalls += 1; },
    setReceiptPrintError: (message) => { status.textContent = 'PRINT NOT CONFIRMED · ' + message; },
    lastReceiptPrintError: '',
    showToast() {}
  };
  vm.createContext(sandbox);
  vm.runInContext(functionSource('printReceiptFromModal', '\nfunction openLocalReceipt'), sandbox);

  const result = sandbox.printReceiptFromModal({ localOrderId: 'LOCAL-MOCK' });
  await Promise.resolve();
  assert.equal(printCalls, 1);
  assert.equal(closeCalls, 0, 'popup must remain open while printing is pending');

  pending.resolve(true);
  assert.equal(await result, true);
  assert.equal(closeCalls, 1, 'successful print closes the popup exactly once');
});

test('failed or cancelled receipt printing leaves the popup open and permits a deliberate retry', async () => {
  const status = { textContent: 'Ready', classList: { add(value) { this.error = value; } } };
  let closeCalls = 0;
  let printCalls = 0;
  const sandbox = {
    $: (id) => id === 'receiptStatusText' ? status : null,
    printThermalReceipt: async () => {
      printCalls += 1;
      if (printCalls === 1) throw new Error('mock QZ print cancelled');
      return true;
    },
    closeModal: () => { closeCalls += 1; },
    setReceiptPrintError: (message) => { status.textContent = 'PRINT NOT CONFIRMED · ' + message; },
    lastReceiptPrintError: '',
    showToast() {}
  };
  vm.createContext(sandbox);
  vm.runInContext(functionSource('printReceiptFromModal', '\nfunction openLocalReceipt'), sandbox);

  assert.equal(await sandbox.printReceiptFromModal({ localOrderId: 'LOCAL-MOCK' }), false);
  assert.equal(closeCalls, 0);
  assert.match(status.textContent, /mock QZ print cancelled/);

  assert.equal(await sandbox.printReceiptFromModal({ localOrderId: 'LOCAL-MOCK' }), true);
  assert.equal(printCalls, 2);
  assert.equal(closeCalls, 1);
});

test('rapid receipt-print clicks invoke one mocked print request and restore the print button', async () => {
  const button = makeButton('Print Thermal Receipt');
  const sandbox = loadGuard(button);
  const pending = deferred();
  let calls = 0;
  const print = () => { calls += 1; return pending.promise; };

  const first = sandbox.guardedOrderAction('printThermalBtn', print);
  const second = sandbox.guardedOrderAction('printThermalBtn', print);
  assert.equal(calls, 1);
  assert.equal(button.disabled, true);

  pending.resolve(true);
  await Promise.all([first, second]);
  assert.equal(button.disabled, false);
});

test('print preview stays open while pending, closes on confirmation, and remains retryable after failure', async () => {
  const button = makeButton('Print');
  const status = { textContent: 'Ready', classList: { remove() {}, add(value) { this.error = value; } } };
  const pending = deferred();
  let closeCalls = 0;
  let calls = 0;
  const sandbox = {
    printPreviewInProgress: false,
    $: (id) => id === 'printPreviewConfirmBtn' ? button : status,
    _pendingPrintOrder: { localOrderId: 'MOCK' },
    doPrintOrder: () => { calls += 1; return pending.promise; },
    closeModal: (id) => { assert.equal(id, 'printPreviewModal'); closeCalls += 1; },
    setReceiptPrintError: (message) => { status.textContent = 'PRINT NOT CONFIRMED · ' + message; },
    lastReceiptPrintError: '',
    showToast() {}
  };
  vm.createContext(sandbox);
  vm.runInContext(functionSource('confirmPrintPreview', '\nasync function doPrintOrder'), sandbox);

  const first = sandbox.confirmPrintPreview();
  const second = sandbox.confirmPrintPreview();
  assert.equal(calls, 1, 'a second rapid click must not dispatch another print');
  assert.equal(button.disabled, true);
  assert.equal(closeCalls, 0);

  pending.resolve(true);
  assert.equal(await first, true);
  assert.equal(await second, false);
  assert.equal(closeCalls, 1);
  assert.equal(button.disabled, false);

  sandbox._pendingPrintOrder = { localOrderId: 'MOCK-RETRY' };
  sandbox.doPrintOrder = async () => false;
  assert.equal(await sandbox.confirmPrintPreview(), false);
  assert.equal(closeCalls, 1, 'failed/cancelled print leaves the preview open');
  assert.match(status.textContent, /PRINT NOT CONFIRMED/);
  assert.equal(button.disabled, false);
});


function extractSyncFunction(startMarker, endMarker, text = source) {
  const start = text.indexOf(startMarker);
  assert.notEqual(start, -1, 'source marker must exist: ' + startMarker);
  const end = text.indexOf(endMarker, start);
  assert.notEqual(end, -1, 'end marker must exist: ' + endMarker);
  return text.slice(start, end).trim();
}

test('Not Listed Area and Locality fields align their contents at the top of the same grid row', () => {
  assert.match(source, /\.customer-mini #areaField,\.customer-mini #deliveryLocalityField\{align-content:start\}/);
  assert.match(source, /\.customer-mini\{display:grid;grid-template-columns:1fr 1fr/);
  assert.match(source, /id="areaField"/);
  assert.match(source, /id="deliveryLocalityField"/);
});

test('Order History is moved out of the top navigation and remains available in System', () => {
  const nav = source.match(/<nav class="top-nav"[\s\S]*?<\/nav>/);
  assert.ok(nav, 'main navigation exists');
  assert.doesNotMatch(nav[0], /History|navHistory/);
  assert.match(source, /id="historyBtn"[^>]*>Order History<\/button>/);
  assert.doesNotMatch(source, /\$\('navHistory'\)/);
});

test('category/subcategory navigation rerenders the menu without rebuilding the cart', () => {
  const menuOnly = extractSyncFunction('function renderMenuOnly(){', '\nfunction render(){');
  assert.match(menuOnly, /renderCategoryBar\(\);[\s\S]*renderSubcategoryBar\(\);[\s\S]*renderMenu\(\);/);
  assert.doesNotMatch(menuOnly, /renderCart\(/);
  const category = extractSyncFunction("bar.querySelectorAll('[data-category-id]')", '\n}\nfunction renderSubcategoryBar');
  const subcategory = extractSyncFunction("bar.querySelectorAll('[data-subcategory-id]')", '\n}\nfunction posImageUrl');
  assert.match(category, /renderMenuOnly\(\)/);
  assert.match(subcategory, /renderMenuOnly\(\)/);
  assert.doesNotMatch(category, /render\(\)/);
  assert.doesNotMatch(subcategory, /render\(\)/);
  assert.match(source, /const addedKey=lastAddedCartKey;\s*lastAddedCartKey='';/);
});

test('quantity edits animate the changed line once and removing a line clears the marker', () => {
  const fn = extractSyncFunction('function changeQty(i,op){', '\n\nasync function loadTables');
  const sandbox = { cart: [{ key: 'line-A', quantity: 1 }], lastAddedCartKey: '', renderCart() {} };
  vm.createContext(sandbox);
  vm.runInContext(fn, sandbox);
  sandbox.changeQty(0, '+');
  assert.equal(sandbox.cart[0].quantity, 2);
  assert.equal(sandbox.lastAddedCartKey, 'line-A');
  sandbox.lastAddedCartKey = '';
  sandbox.changeQty(0, '-');
  assert.equal(sandbox.cart[0].quantity, 1);
  assert.equal(sandbox.lastAddedCartKey, 'line-A');
  sandbox.changeQty(0, 'x');
  assert.equal(sandbox.cart.length, 0);
  assert.equal(sandbox.lastAddedCartKey, '');
});

test('Free Delivery can waive only a known configured fee and retains its original amount', () => {
  const fn = extractSyncFunction('function calculatePosDeliveryFee(', '\nfunction updateOrderFieldsByType');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(fn, sandbox);
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.calculatePosDeliveryFee(100, false))), {
    deliveryFee: 100, deliveryFeeWaived: false, deliveryFeeBeforeWaiver: null
  });
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.calculatePosDeliveryFee(100, true))), {
    deliveryFee: 0, deliveryFeeWaived: true, deliveryFeeBeforeWaiver: 100
  });
  assert.equal(sandbox.calculatePosDeliveryFee(null, true).deliveryFee, null);
  assert.equal(sandbox.calculatePosDeliveryFee(undefined, true).deliveryFeeWaived, false);
  assert.match(source, /configuredDeliveryFee===null/);
  assert.match(source, /id="freeDeliveryCheckbox"/);
  assert.match(source, /deliveryFeeWaived=deliveryFeeWaived;order\.deliveryFeeBeforeWaiver=deliveryFeeBeforeWaiver/);
});

test('new pending Website orders are announced once; POS and advanced Website orders remain silent', () => {
  const fn = extractSyncFunction('function collectNewWebsiteOrderNotifications(', '\nfunction consumeNewWebsiteOrderNotifications');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(fn, sandbox);
  const first = sandbox.collectNewWebsiteOrderNotifications([
    { OrderID: 'old-web', OrderSource: 'website', Status: 'Pending' },
    { OrderID: 'pos-order', OrderSource: 'pos', Status: 'Pending' }
  ], [], false);
  assert.deepEqual(Array.from(first.newIds), []);
  const second = sandbox.collectNewWebsiteOrderNotifications([
    { OrderID: 'old-web', OrderSource: 'website', Status: 'Pending' },
    { OrderID: 'new-web', OrderSource: 'website', Status: 'Pending' },
    { OrderID: 'pos-new', OrderSource: 'pos', Status: 'Pending' },
    { OrderID: 'accepted-web', OrderSource: 'website', Status: 'Accepted' }
  ], Array.from(first.seenIds), true);
  assert.deepEqual(Array.from(second.newIds), ['new-web']);
  const repeated = sandbox.collectNewWebsiteOrderNotifications([
    { OrderID: 'new-web', OrderSource: 'website', Status: 'Pending' }
  ], Array.from(second.seenIds), true);
  assert.deepEqual(Array.from(repeated.newIds), []);
});

test('online order sound is configurable in System and delayed until browser audio unlocks', () => {
  assert.match(source, /id="onlineOrderSoundEnabled"/);
  assert.match(source, /id="onlineOrderSoundTestBtn"/);
  assert.match(source, /pendingWebsiteOrderSoundCount/);
  assert.match(source, /flushPendingWebsiteOrderSound/);
  assert.match(source, /consumeNewWebsiteOrderNotifications\(\[\.\.\.freshOrders\.values\(\)\]\)/);
  assert.match(source, /POS_ORDER_SOUND_PREF_KEY/);
});

test('unified POS sync includes Free Delivery for listed and Not Listed selections', () => {
  assert.match(syncV3Source, /selection_type: 'not_listed'[\s\S]{0,240}free_delivery: identity\.deliveryFeeWaived === true/);
  assert.match(syncV3Source, /instructions: String\(identity\.deliveryInstructions \|\| ''\)\.trim\(\),\s*free_delivery: identity\.deliveryFeeWaived === true/);
  assert.match(syncV3Source, /raw\.delivery_fee_waived===true/);
  assert.match(syncV3Source, /raw\.delivery_fee_before_waiver/);
});


test('Delivery Place Order saves an editable draft without queueing or synchronizing it', () => {
  const save = functionSource('saveLocalOrder', '\nasync function reconcileLocalOrderOnServer');
  const persistedAt = save.indexOf('await put(STORES.orders,order);');
  const branchStart = save.lastIndexOf("if(type==='Delivery'){");
  assert.notEqual(branchStart, -1, 'Delivery draft branch exists after local persistence');
  const branchEnd = save.indexOf('\n  }', branchStart);
  assert.notEqual(branchEnd, -1, 'Delivery draft branch has a closing block');
  const branch = save.slice(branchStart, branchEnd);
  assert.match(branch, /openLocalReceipt\(order,\{editable:true\}\)/);
  assert.doesNotMatch(branch, /STORES\.queue|syncPending\(/);
  assert.match(source, /DRAFT · Not sent to Online Orders/);
  assert.match(source, /id="cancelDraftBtn"/);
});


test('persistPosOrderAndQueue commits order and outbox together or commits neither on transaction abort', async () => {
  const records = new Map();
  let abortNext = false;
  let transactionCount = 0;
  const sandbox = {
    STORES: { orders: 'orders', queue: 'queue' },
    queueMicrotask,
    get: async () => null,
    posOrderOutboxStore: null,
    db: {
      transaction(stores, mode) {
        transactionCount += 1;
        assert.deepEqual(Array.from(stores), ['orders', 'queue']);
        assert.equal(mode, 'readwrite');
        const staged = [];
        const tx = {
          error: new Error('mock IndexedDB transaction aborted'),
          objectStore(store) {
            return {
              put(value) { staged.push(() => records.set(store + ':' + value.localOrderId, value)); },
              delete(key) { staged.push(() => records.delete(store + ':' + key)); }
            };
          }
        };
        queueMicrotask(() => {
          if (abortNext) {
            abortNext = false;
            if (tx.onabort) tx.onabort();
            return;
          }
          for (const apply of staged) apply();
          if (tx.oncomplete) tx.oncomplete();
        });
        return tx;
      }
    }
  };
  vm.createContext(sandbox);
  const helper = regularFunctionSource('persistPosOrderAndQueue', '\n\nconst ONLINE_ORDER_MAX_AGE_DAYS');
  vm.runInContext(helper, sandbox);

  const committed = { localOrderId: 'LOCAL-ATOMIC-COMMIT', status: 'Pending' };
  await sandbox.persistPosOrderAndQueue(committed, true);
  assert.equal(transactionCount, 1);
  assert.equal(records.get('orders:LOCAL-ATOMIC-COMMIT'), committed);
  assert.equal(records.get('queue:LOCAL-ATOMIC-COMMIT'), committed);

  const aborted = { localOrderId: 'LOCAL-ATOMIC-ABORT', status: 'Pending' };
  abortNext = true;
  await assert.rejects(sandbox.persistPosOrderAndQueue(aborted, true), /mock IndexedDB transaction aborted/);
  assert.equal(transactionCount, 2);
  assert.equal(records.has('orders:LOCAL-ATOMIC-ABORT'), false);
  assert.equal(records.has('queue:LOCAL-ATOMIC-ABORT'), false);
});

test('final receipt confirmation commits and syncs a Delivery draft before attempting to print', async () => {
  const events = [];
  const records = new Map([
    ['orders:LOCAL-DRAFT', {
      localOrderId: 'LOCAL-DRAFT',
      fulfillmentType: 'Delivery',
      checkoutPending: true,
      paymentStatus: 'Unpaid',
      status: 'Pending',
      syncStatus: 'pending',
      total: 900
    }]
  ]);
  const sandbox = {
    STORES: { orders: 'orders', queue: 'queue' },
    window: { editingLocalOrderId: 'LOCAL-DRAFT' },
    receiptEditContext: { localOrderId: 'LOCAL-DRAFT' },
    orderActionInProgress: false,
    get: async (store, id) => records.get(store + ':' + id) || null,
    put: async (store, value) => { records.set(store + ':' + value.localOrderId, value); events.push('put:' + store); },
    persistPosOrderAndQueue: async (value, queued = true) => {
      events.push('atomic-order-outbox-commit');
      records.set('orders:' + value.localOrderId, value);
      if (queued) records.set('queue:' + value.localOrderId, value);
      else records.delete('queue:' + value.localOrderId);
    },
    del: async (store, id) => { records.delete(store + ':' + id); events.push('del:' + store); },
    navigator: { onLine: true },
    flameChickStaffSession: { access_token: 'mock-staff-token' },
    syncPending: async () => { events.push('sync'); },
    openLocalReceipt: (order, options) => events.push('receipt:' + String(options.editable)),
    updateSyncBox: async () => { events.push('sync-box'); },
    resetNewOrderMode: () => { sandbox.receiptEditContext = null; events.push('reset'); },
    printThermalReceipt: async () => { events.push('print'); return false; },
    setReceiptPrintError: (message) => { events.push('print-error:' + message); },
    closeModal: () => events.push('close'),
    showToast: message => events.push('toast:' + message),
    lastReceiptPrintError: '',
    console: { warn() {} }
  };
  vm.createContext(sandbox);
  vm.runInContext(functionSource('finalizeReceiptOrder', '\nasync function printThermalReceipt'), sandbox);

  const result = await sandbox.finalizeReceiptOrder({ localOrderId: 'LOCAL-DRAFT' });
  const saved = records.get('orders:LOCAL-DRAFT');
  assert.equal(result, false, 'an unconfirmed print remains retryable');
  assert.equal(saved.checkoutPending, false, 'the explicit final action commits the draft');
  assert.equal(saved.syncStatus, 'pending');
  assert.equal(saved.status, 'Pending');
  assert.equal(saved.paymentStatus, 'Unpaid');
  assert.ok(records.has('queue:LOCAL-DRAFT'), 'the committed order is durably queued');
  assert.ok(events.indexOf('atomic-order-outbox-commit') >= 0 &&
    events.indexOf('atomic-order-outbox-commit') < events.indexOf('sync') &&
    events.indexOf('atomic-order-outbox-commit') < events.indexOf('print'),
    'the atomic order/outbox transaction must complete before sync or printing');
  assert.equal(events.some(event => event === 'put:orders' || event === 'put:queue'), false,
    'final receipt confirmation must not use split store writes');
  assert.equal(sandbox.receiptEditContext, null, 'the committed receipt is no longer editable');
  assert.ok(events.includes('receipt:false'), 'the receipt switches to print-only mode');
  assert.ok(!events.includes('close'), 'a failed/cancelled print keeps the receipt open for retry');
});

test('Cancel Draft deletes only a confirmed, unqueued, uncommitted local draft', async () => {
  const events = [];
  const records = new Map([
    ['orders:LOCAL-CANCEL', {
      localOrderId: 'LOCAL-CANCEL',
      fulfillmentType: 'Delivery',
      checkoutPending: true
    }]
  ]);
  const sandbox = {
    STORES: { orders: 'orders', queue: 'queue' },
    window: { editingLocalOrderId: 'LOCAL-CANCEL', confirm: () => true },
    receiptEditContext: { localOrderId: 'LOCAL-CANCEL' },
    get: async (store, id) => records.get(store + ':' + id) || null,
    del: async (store, id) => { records.delete(store + ':' + id); events.push('delete:' + store); },
    closeModal: id => events.push('close:' + id),
    resetNewOrderMode: () => events.push('reset'),
    updateSyncBox: async () => events.push('update'),
    showToast: message => events.push('toast:' + message),
    openLocalReceipt: (order, options) => events.push('readonly:' + String(options.editable))
  };
  vm.createContext(sandbox);
  vm.runInContext(functionSource('cancelReceiptDraft', '\nasync function handleReceiptClose'), sandbox);

  assert.equal(await sandbox.cancelReceiptDraft(), true);
  assert.equal(records.has('orders:LOCAL-CANCEL'), false);
  assert.equal(records.has('queue:LOCAL-CANCEL'), false, 'the function never deletes a queue entry');
  assert.ok(events.includes('close:receiptModal'));
  assert.ok(events.includes('reset'));
});

test('Cancel Draft refuses to remove a queued or already-committed order', async () => {
  for (const [label, order, queued] of [
    ['queued', { localOrderId: 'LOCAL-GUARD', checkoutPending: true }, true],
    ['committed', { localOrderId: 'LOCAL-GUARD', checkoutPending: false, serverOrderId: 'PROD-1' }, false]
  ]) {
    const events = [];
    const records = new Map([['orders:LOCAL-GUARD', order]]);
    if (queued) records.set('queue:LOCAL-GUARD', order);
    const sandbox = {
      STORES: { orders: 'orders', queue: 'queue' },
      window: { editingLocalOrderId: 'LOCAL-GUARD', confirm: () => true },
      receiptEditContext: { localOrderId: 'LOCAL-GUARD' },
      get: async (store, id) => records.get(store + ':' + id) || null,
      del: async (store, id) => records.delete(store + ':' + id),
      closeModal() {},
      resetNewOrderMode() {},
      updateSyncBox: async () => {},
      showToast: message => events.push(message),
      openLocalReceipt: (current, options) => events.push('readonly:' + String(options.editable))
    };
    vm.createContext(sandbox);
    vm.runInContext(functionSource('cancelReceiptDraft', '\nasync function handleReceiptClose'), sandbox);
    assert.equal(await sandbox.cancelReceiptDraft(), false, label);
    assert.equal(records.has('orders:LOCAL-GUARD'), true, label + ' order remains intact');
    assert.equal(events.includes('readonly:false'), true, label + ' receipt becomes print-only');
  }
});

test('returning from the receipt to edit is blocked once the order is committed or queued', () => {
  const fn = functionSource('returnReceiptToOrder', '\nfunction flameChickBuildPosDeliveryOrderPayload');
  assert.match(fn, /order\.checkoutPending!==true/);
  assert.match(fn, /get\(STORES\.queue,order\.localOrderId\)/);
});


test('existing Dine-in table receipts remain editable and cannot be discarded as Delivery/Takeaway drafts', () => {
  const openStart = source.indexOf('function openLocalReceipt(order,options={}){');
  const openEnd = source.indexOf('\nasync function cancelReceiptDraft', openStart);
  assert.ok(openStart >= 0 && openEnd > openStart, 'receipt rendering function exists');
  const open = source.slice(openStart, openEnd);
  assert.match(open, /const isDineIn=String\(order\.fulfillmentType\|\|''\)\.toLowerCase\(\)==='dine-in'/);
  assert.match(open, /const isEditable=options\.editable&&\(isDineIn\|\|isDraft\)/);
  assert.match(open, /cancelDraftBtn'\)\.style\.display=options\.editable&&isDraft/);
  const back = functionSource('returnReceiptToOrder', '\nfunction flameChickBuildPosDeliveryOrderPayload');
  assert.match(back, /if\(!isDineIn&&\(order\.serverOrderId\|\|order\.checkoutPending!==true\|\|queued\)\)/);
});


test('legacy orphan-outbox recovery accepts only a proven confirmed pending Takeaway or Delivery receipt', () => {
  const helper = regularFunctionSource('isRecoverableConfirmedLocalReceiptOutboxGap', 'const ONLINE_ORDER_MAX_AGE_DAYS');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(helper, sandbox);
  const valid = {
    localOrderId: 'LOCAL-20261213000100-01234567',
    syncOrderId: 'e1111111-1111-4111-8111-111111111117',
    orderSource: 'POS',
    fulfillmentType: 'Delivery',
    checkoutPending: false,
    status: 'Pending',
    syncStatus: 'pending',
    localRevision: 1,
    catalogPublicationId: 'pub-test-47',
    catalogVersion: 47,
    total: 850,
    items: [{ productId: 'product-1', quantity: 1 }],
    lastSyncError: ''
  };
  assert.equal(sandbox.isRecoverableConfirmedLocalReceiptOutboxGap(valid), true);
  assert.equal(sandbox.isRecoverableConfirmedLocalReceiptOutboxGap({ ...valid, fulfillmentType: 'Takeaway' }), true);
  assert.equal(sandbox.isRecoverableConfirmedLocalReceiptOutboxGap({ ...valid, checkoutPending: true }), false, 'draft remains editable and is never requeued');
  assert.equal(sandbox.isRecoverableConfirmedLocalReceiptOutboxGap({ ...valid, serverOrderId: 'PROD-1' }), false, 'server-linked order is already accepted');
  assert.equal(sandbox.isRecoverableConfirmedLocalReceiptOutboxGap({ ...valid, syncStatus: 'synced' }), false);
  assert.equal(sandbox.isRecoverableConfirmedLocalReceiptOutboxGap({ ...valid, syncStatus: 'needs_review' }), false);
  assert.equal(sandbox.isRecoverableConfirmedLocalReceiptOutboxGap({ ...valid, status: 'Cancelled' }), false);
  assert.equal(sandbox.isRecoverableConfirmedLocalReceiptOutboxGap({ ...valid, fulfillmentType: 'Dine-in' }), false);
  assert.equal(sandbox.isRecoverableConfirmedLocalReceiptOutboxGap({ ...valid, orderSource: 'Website' }), false);
  assert.equal(sandbox.isRecoverableConfirmedLocalReceiptOutboxGap({ ...valid, syncOrderId: 'not-a-uuid' }), false);
  assert.equal(sandbox.isRecoverableConfirmedLocalReceiptOutboxGap({ ...valid, localRevision: 0 }), false);
  assert.equal(sandbox.isRecoverableConfirmedLocalReceiptOutboxGap({ ...valid, items: [] }), false);
  assert.equal(sandbox.isRecoverableConfirmedLocalReceiptOutboxGap({ ...valid, catalogPublicationId: '' }), false);
  assert.equal(sandbox.isRecoverableConfirmedLocalReceiptOutboxGap({ ...valid, catalogVersion: 0 }), false);
  assert.equal(sandbox.isRecoverableConfirmedLocalReceiptOutboxGap({ ...valid, lastSyncError: 'POS_ORDER_REVISION_CONFLICT' }), false);
});



test('Delivery form restores manual charge entry while removing only the Area / Mohalla helper copy', () => {
  assert.doesNotMatch(source, /deliveryAreaHint/, 'the helper copy and its dynamic updater are removed');
  assert.match(source, /id="manualDeliveryChargeField"/, 'the manual per-order fee field remains available');
  assert.match(source, /id="manualDeliveryCharge"/, 'the cashier can enter a per-order fee');
  assert.doesNotMatch(source, /Optional\\. Replaces the selected area's fee for this order only\\. It does not change the area setting\\./, 'the explanatory copy beneath Manual Delivery Charge is hidden');
  assert.match(source, /Manual Delivery Charge \(Rs\.\)/);
  assert.match(source, /Delivery Charges \(Manual\)/, 'the receipt identifies an overridden charge');

  const areaField = source.match(/<div class="field" id="areaField"[\s\S]*?<\/div>/);
  assert.ok(areaField, 'delivery area selector remains available');
  assert.doesNotMatch(areaField[0], /<small/, 'no helper text is shown beneath Area / Mohalla');

  const parser = regularFunctionSource('readManualDeliveryCharge', '\nfunction updateFreeDeliveryControl');
  const values = { manualDeliveryCharge: { value: '' } };
  const parserSandbox = { $: id => values[id] || null };
  vm.createContext(parserSandbox);
  vm.runInContext(parser, parserSandbox);
  assert.deepEqual(JSON.parse(JSON.stringify(parserSandbox.readManualDeliveryCharge())), {
    provided: false, valid: true, value: null
  });
  values.manualDeliveryCharge.value = '125.50';
  assert.deepEqual(JSON.parse(JSON.stringify(parserSandbox.readManualDeliveryCharge())), {
    provided: true, valid: true, value: 125.5
  });
  values.manualDeliveryCharge.value = '0';
  assert.deepEqual(JSON.parse(JSON.stringify(parserSandbox.readManualDeliveryCharge())), {
    provided: true, valid: true, value: 0
  });
  values.manualDeliveryCharge.value = '12.345';
  assert.equal(parserSandbox.readManualDeliveryCharge().valid, false, 'precision is limited to two decimal places');

  const feeFunction = regularFunctionSource('calculatePosDeliveryFee', '\nfunction updateOrderFieldsByType');
  const feeSandbox = {};
  vm.createContext(feeSandbox);
  vm.runInContext(feeFunction, feeSandbox);
  assert.deepEqual(JSON.parse(JSON.stringify(feeSandbox.calculatePosDeliveryFee(180, false))), {
    deliveryFee: 180, deliveryFeeWaived: false, deliveryFeeBeforeWaiver: null
  });
  assert.deepEqual(JSON.parse(JSON.stringify(feeSandbox.calculatePosDeliveryFee(180, false, 125.5))), {
    deliveryFee: 125.5, deliveryFeeWaived: false, deliveryFeeBeforeWaiver: null
  });
  assert.deepEqual(JSON.parse(JSON.stringify(feeSandbox.calculatePosDeliveryFee(180, false, 0))), {
    deliveryFee: 0, deliveryFeeWaived: false, deliveryFeeBeforeWaiver: null
  });
  assert.deepEqual(JSON.parse(JSON.stringify(feeSandbox.calculatePosDeliveryFee(180, true))), {
    deliveryFee: 0, deliveryFeeWaived: true, deliveryFeeBeforeWaiver: 180
  });

  const save = functionSource('saveLocalOrder', '\nasync function reconcileLocalOrderOnServer');
  assert.match(save, /readManualDeliveryCharge\(\)/);
  assert.match(save, /const manualDeliveryCharge=type==='Delivery'&&manualDeliveryInput\.provided\?manualDeliveryInput\.value:null;/);
  assert.match(source, /manualDeliveryCharge:\(o\.manualDeliveryCharge/,
    'the manual amount remains in the POS sync projection');
  assert.match(save, /hasSavedAreaFeeSnapshot/,
    'editing an existing order retains its original configured-area fee snapshot');
});
