'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function functionSource(name, nextMarker) {
  const start = source.indexOf('async function ' + name + '(');
  assert.notEqual(start, -1, 'function ' + name + ' must exist');
  const end = source.indexOf(nextMarker, start);
  assert.notEqual(end, -1, 'end marker for ' + name + ' must exist');
  return source.slice(start, end).trim();
}

const taskId = 'dd000000-0000-4000-8000-000000000099';
const orderId = 'online-order-1';

function loadAction(options = {}) {
  const calls = { requests: [], refreshes: 0, renders: [], toasts: [], confirms: [] };
  const order = options.order || { Status: 'Ready' };
  const task = options.task || {
    id: taskId,
    status: 'dispatch_pending',
    delivery_assignments: []
  };
  const deliveryTasksByOrder = new Map([[orderId, task]]);
  const inboxOrders = new Map([[orderId, order]]);
  const sandbox = {
    manualDeliveryActionInProgress: false,
    manualDeliveryActionOrderId: '',
    deliveryTasksByOrder,
    inboxOrders,
    confirm(message) { calls.confirms.push(message); return true; },
    async flameChickDeliveryRequest(method, query, body) {
      if (options.request) return options.request(method, query, body);
      calls.requests.push({ method, query, body });
      return { ok: true };
    },
    scheduleFlameChickRealtimeRefresh(scope) {
      assert.equal(scope, 'all');
      calls.refreshes += 1;
    },
    renderKanban() {
      calls.renders.push({
        orderStatus: order.Status,
        taskStatus: deliveryTasksByOrder.get(orderId)?.status
      });
    },
    showToast(message) { calls.toasts.push(message); }
  };
  vm.createContext(sandbox);
  vm.runInContext(
    functionSource('performManualDeliveryAction', '\nasync function confirmDeliveryReturn'),
    sandbox
  );
  return { sandbox, calls, order, task };
}

test('Online Orders uses simple Out for Delivery and Delivered controls for authorized staff', () => {
  assert.match(source, /data-delivery-out=/);
  assert.match(source, /data-delivery-delivered=/);
  assert.match(source, />Out for Delivery<\/button>/);
  assert.match(source, />Delivered<\/button>/);
  assert.match(source, /\['owner','admin','manager','cashier'\]\.includes\(role\)/);
  assert.match(source, /data-collect-payment=/);
  assert.doesNotMatch(source, /Start Manual Delivery|Switch to Manual Delivery|data-manual-start=/);

  const handler = functionSource('performManualDeliveryAction', '\nasync function confirmDeliveryReturn');
  assert.doesNotMatch(handler, /confirm\s*\(/);
});

test('Out for Delivery updates the board before the API responds and does not ask for confirmation', async () => {
  let resolveRequest;
  const pending = new Promise(resolve => { resolveRequest = resolve; });
  const { sandbox, calls, order } = loadAction({
    request: async (method, query, body) => {
      calls.requests.push({ method, query, body });
      return pending;
    }
  });

  const operation = sandbox.performManualDeliveryAction(taskId, 'manual_start', null);

  assert.equal(order.Status, 'Out for Delivery');
  assert.equal(sandbox.deliveryTasksByOrder.get(orderId).status, 'out_for_delivery');
  assert.equal(sandbox.manualDeliveryActionOrderId, orderId);
  assert.equal(calls.renders.length, 1);
  assert.equal(calls.confirms.length, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.requests[0])), {
    method: 'POST',
    query: null,
    body: {
      action: 'manual_start',
      delivery_task_id: taskId,
      reason: 'Staff moved the order to Out for Delivery from the POS.'
    }
  });

  resolveRequest({ ok: true });
  await operation;
  assert.equal(sandbox.manualDeliveryActionOrderId, '');
  assert.equal(calls.renders.length, 2);
  assert.equal(calls.refreshes, 1);
  assert.match(calls.toasts[0], /Out for Delivery/);
});

test('Out for Delivery immediately releases the current rider in the local board view', async () => {
  const { sandbox } = loadAction({
    task: {
      id: taskId,
      status: 'accepted',
      delivery_assignments: [{
        rider_user_id: 'rider-1',
        status: 'accepted',
        is_current: true
      }]
    },
    order: { Status: 'Ready' }
  });

  const operation = sandbox.performManualDeliveryAction(taskId, 'manual_start', null);
  const updated = sandbox.deliveryTasksByOrder.get(orderId);
  assert.equal(updated.status, 'out_for_delivery');
  assert.equal(updated.delivery_assignments[0].is_current, false);
  assert.equal(updated.delivery_assignments[0].status, 'reassigned');
  await operation;
});

test('Delivered updates the board immediately and preserves the existing payment collection step', async () => {
  const { sandbox, calls, order } = loadAction({
    task: { id: taskId, status: 'out_for_delivery', delivery_assignments: [] },
    order: { Status: 'Out for Delivery' }
  });

  await sandbox.performManualDeliveryAction(taskId, 'manual_delivered', null);

  assert.equal(order.Status, 'Delivered');
  assert.equal(sandbox.deliveryTasksByOrder.get(orderId).status, 'delivered');
  assert.equal(calls.requests[0].body.action, 'manual_delivered');
  assert.equal(calls.requests[0].body.delivery_task_id, taskId);
  assert.match(calls.requests[0].body.reason, /customer handover/i);
  assert.equal(calls.confirms.length, 0);
  assert.equal(calls.refreshes, 1);
});

test('failed delivery update restores the previous board state', async () => {
  const { sandbox, calls, order } = loadAction({
    request: async (method, query, body) => {
      calls.requests.push({ method, query, body });
      throw new Error('server rejected transition');
    }
  });

  await sandbox.performManualDeliveryAction(taskId, 'manual_start', null);

  assert.equal(order.Status, 'Ready');
  assert.equal(sandbox.deliveryTasksByOrder.get(orderId).status, 'dispatch_pending');
  assert.equal(sandbox.manualDeliveryActionOrderId, '');
  assert.equal(calls.refreshes, 1);
  assert.match(calls.toasts[0], /server rejected transition/);
});

test('malformed delivery task ids are rejected before any API request', async () => {
  const { sandbox, calls } = loadAction();
  await sandbox.performManualDeliveryAction('not-a-uuid', 'manual_start', null);
  assert.equal(calls.requests.length, 0);
  assert.equal(calls.toasts.length, 1);
});

test('delivery commands remain single-flight while an update is in progress', async () => {
  let resolveRequest;
  const pending = new Promise(resolve => { resolveRequest = resolve; });
  const { sandbox, calls } = loadAction({
    request: async (method, query, body) => {
      calls.requests.push({ method, query, body });
      return pending;
    }
  });

  const first = sandbox.performManualDeliveryAction(taskId, 'manual_start', null);
  const second = sandbox.performManualDeliveryAction(taskId, 'manual_start', null);
  assert.equal(calls.requests.length, 1, 'only one delivery command can be in flight');
  resolveRequest({ ok: true });
  await Promise.all([first, second]);
  assert.equal(calls.requests.length, 1);
});

test('Collect Payment opens before local lookup and does not wait for another inbox network refresh', () => {
  const start = source.indexOf('async function openPaymentCollection(orderId){');
  const end = source.indexOf('\nasync function submitOrderPaymentCollection(){', start);
  assert.ok(start >= 0 && end > start);
  const opener = source.slice(start, end);
  assert.doesNotMatch(opener, /await loadInitialOnlineInbox/);
  assert.ok(
    opener.indexOf("openModal('paymentCollectionModal')") < opener.indexOf('await findLocalPosDeliveryOrder'),
    'payment modal should become visible before the IndexedDB identity check completes'
  );
  assert.match(source, /if\(!state\|\|state\.loading\)return;/);
});

test('Sign out is inside System, not in the main navigation bar', () => {
  const headerStart = source.indexOf('<header class="top">');
  const headerEnd = source.indexOf('</header>', headerStart);
  const systemStart = source.indexOf('id="systemModal"');
  const staffButton = source.indexOf('id="staffLoginBtn"');
  assert.ok(headerStart >= 0 && headerEnd > headerStart && systemStart > headerEnd);
  assert.ok(staffButton > systemStart);
  assert.doesNotMatch(source.slice(headerStart, headerEnd), /id="staffLoginBtn"/);
});

test('Dine-in orders accept an empty customer name and save a walk-in fallback', () => {
  const saveStart = source.indexOf('async function saveLocalOrder(){');
  const saveEnd = source.indexOf('\nasync function reconcileLocalOrderOnServer(', saveStart);
  assert.ok(saveStart >= 0 && saveEnd > saveStart);
  const save = source.slice(saveStart, saveEnd);
  assert.match(save, /const customerName=.*Walk-in Customer/);
  assert.match(save, /if\(type!=='Dine-in'&&!customerName\)/);
  assert.match(save, /customerName,phone,address:''/);
});
