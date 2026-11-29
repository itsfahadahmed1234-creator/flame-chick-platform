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
