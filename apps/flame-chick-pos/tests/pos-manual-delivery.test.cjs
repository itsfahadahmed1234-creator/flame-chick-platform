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

function loadAction(overrides = {}) {
  const calls = { requests: [], refreshes: 0, toasts: [], confirms: [] };
  const sandbox = {
    manualDeliveryActionInProgress: false,
    confirm(message) { calls.confirms.push(message); return true; },
    async flameChickDeliveryRequest(method, query, body) {
      calls.requests.push({ method, query, body });
      return { ok: true };
    },
    scheduleFlameChickRealtimeRefresh(scope) {
      assert.equal(scope, 'all');
      calls.refreshes += 1;
    },
    showToast(message) { calls.toasts.push(message); },
    ...overrides
  };
  vm.createContext(sandbox);
  vm.runInContext(
    functionSource('performManualDeliveryAction', '\nasync function confirmDeliveryReturn'),
    sandbox
  );
  return { sandbox, calls };
}

const taskId = 'dd000000-0000-4000-8000-000000000099';

test('POS exposes manual start and manual delivered controls for authorized staff delivery states', () => {
  assert.match(source, /data-manual-start=/);
  assert.match(source, /data-manual-delivered=/);
  assert.match(source, /Switch to Manual Delivery/);
  assert.match(source, /Start Manual Delivery/);
  assert.match(source, /Mark Delivered/);
  assert.match(source, /\['owner','admin','manager','cashier'\]\.includes\(role\)/);
  assert.match(source, /data-collect-payment=/);
});

test('manual takeover requires an explicit confirmation and sends staff action to the delivery API', async () => {
  const { sandbox, calls } = loadAction();
  const button = {
    disabled: false,
    attributes: new Map(),
    setAttribute(name, value) { this.attributes.set(name, value); },
    removeAttribute(name) { this.attributes.delete(name); }
  };

  await sandbox.performManualDeliveryAction(taskId, 'manual_start', button);

  assert.equal(calls.confirms.length, 1);
  assert.match(calls.confirms[0], /pending rider offer will be withdrawn/i);
  assert.match(calls.confirms[0], /current rider assignment will be ended/i);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.requests[0])), {
    method: 'POST',
    query: null,
    body: {
      action: 'manual_start',
      delivery_task_id: taskId,
      reason: 'Staff took over delivery from the POS.'
    }
  });
  assert.equal(calls.refreshes, 1);
  assert.equal(button.disabled, false);
});

test('manual completion asks staff to confirm customer handover before marking Delivered', async () => {
  const { sandbox, calls } = loadAction();
  const button = { disabled: false, attributes: new Map(), setAttribute() {}, removeAttribute() {} };

  await sandbox.performManualDeliveryAction(taskId, 'manual_delivered', button);

  assert.match(calls.confirms[0], /customer has physically received the order/i);
  assert.equal(calls.requests[0].body.action, 'manual_delivered');
  assert.equal(calls.requests[0].body.delivery_task_id, taskId);
  assert.match(calls.requests[0].body.reason, /customer handover/i);
  assert.equal(calls.refreshes, 1);
});

test('manual delivery rejects malformed task ids before any API request', async () => {
  const { sandbox, calls } = loadAction();
  await sandbox.performManualDeliveryAction('not-a-uuid', 'manual_start', null);
  assert.equal(calls.confirms.length, 0);
  assert.equal(calls.requests.length, 0);
  assert.equal(calls.toasts.length, 1);
});

test('manual delivery serializes duplicate button clicks while a request is in flight', async () => {
  let resolveRequest;
  const pending = new Promise(resolve => { resolveRequest = resolve; });
  const { sandbox, calls } = loadAction({
    flameChickDeliveryRequest: async (method, query, body) => {
      calls.requests.push({ method, query, body });
      return pending;
    }
  });
  const button = { disabled: false, setAttribute() {}, removeAttribute() {} };
  const first = sandbox.performManualDeliveryAction(taskId, 'manual_start', button);
  const second = sandbox.performManualDeliveryAction(taskId, 'manual_start', button);
  assert.equal(calls.requests.length, 1, 'only one delivery command can be in flight');
  resolveRequest({ ok: true });
  await Promise.all([first, second]);
  assert.equal(calls.requests.length, 1);
});

