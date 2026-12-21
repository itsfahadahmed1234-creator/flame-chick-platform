'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function schedulerSource() {
  const start = source.indexOf('let flameChickRealtimePendingOrders=false,flameChickRealtimePendingDelivery=false;');
  assert.notEqual(start, -1, 'scoped POS Realtime scheduler state must exist');
  const end = source.indexOf('async function loadDeliveryDispatch(){', start);
  assert.notEqual(end, -1, 'scoped POS Realtime scheduler must have an end marker');
  return source.slice(start, end);
}

function makeScheduler() {
  const timers = new Map();
  let nextTimerId = 1;
  const calls = { orders: 0, delivery: 0, refreshDispatch: [] };
  const sandbox = {
    navigator: { onLine: true },
    flameChickStaffSession: { access_token: 'mock-session' },
    flameChickRealtimeRefreshRunning: false,
    flameChickRealtimeRefreshQueued: false,
    flameChickRealtimeRefreshDebounce: null,
    flameChickRealtimePendingOrders: false,
    flameChickRealtimePendingDelivery: false,
    clearTimeout(id) { timers.delete(id); },
    setTimeout(callback) {
      const id = nextTimerId++;
      timers.set(id, callback);
      return id;
    },
    console: { warn() {} },
    async loadDeliveryDispatch() { calls.delivery += 1; },
    async loadInitialOnlineInbox(options={}) {
      calls.orders += 1;
      calls.refreshDispatch.push(options.refreshDispatch!==false);
      if(options.refreshDispatch!==false)await sandbox.loadDeliveryDispatch();
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(schedulerSource(), sandbox);
  return {
    calls,
    async flush() {
      const entry = timers.entries().next().value;
      assert.ok(entry, 'a scheduled refresh callback must exist');
      timers.delete(entry[0]);
      await entry[1]();
    },
    schedule: (scope) => sandbox.scheduleFlameChickRealtimeRefresh(scope)
  };
}

test('POS order and delivery Realtime events request only their required refresh path', async () => {
  const order = makeScheduler();
  order.schedule('orders');
  await order.flush();
  assert.deepEqual(order.calls, { orders: 1, delivery: 0, refreshDispatch: [false] });

  const delivery = makeScheduler();
  delivery.schedule('delivery');
  await delivery.flush();
  assert.deepEqual(delivery.calls, { orders: 0, delivery: 1, refreshDispatch: [] });
});

test('POS coalesces order and delivery events into one inbox/dispatch refresh', async () => {
  const scheduler = makeScheduler();
  scheduler.schedule('orders');
  scheduler.schedule('delivery');
  await scheduler.flush();
  assert.deepEqual(scheduler.calls, { orders: 1, delivery: 1, refreshDispatch: [true] });
});

test('POS Realtime listeners distinguish order changes from delivery changes', () => {
  assert.match(source, /channel\\.on\\('broadcast',\\{event:'orders_changed'\\},\\(\\)=>scheduleFlameChickRealtimeRefresh\\('orders'\\)\\)/);
  assert.match(source, /channel\\.on\\('broadcast',\\{event:'delivery_changed'\\},\\(\\)=>scheduleFlameChickRealtimeRefresh\\('delivery'\\)\\)/);
});

test('POS refresh scheduler coalesces events that arrive during an in-flight refresh', async () => {
  const scheduler = makeScheduler();
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const runningSource = schedulerSource();
  const sandbox = {
    navigator: { onLine: true },
    flameChickStaffSession: { access_token: 'mock-session' },
    flameChickRealtimeRefreshRunning: false,
    flameChickRealtimeRefreshQueued: false,
    flameChickRealtimeRefreshDebounce: null,
    flameChickRealtimePendingOrders: false,
    flameChickRealtimePendingDelivery: false,
    clearTimeout() {},
    setTimeout(callback) { return callback; },
    console: { warn() {} },
    async loadInitialOnlineInbox() { await pending; },
    async loadDeliveryDispatch() {}
  };
  vm.createContext(sandbox);
  vm.runInContext(runningSource, sandbox);
  sandbox.flameChickRealtimeRefreshRunning = true;
  sandbox.scheduleFlameChickRealtimeRefresh('orders');
  assert.equal(sandbox.flameChickRealtimeRefreshQueued, true);
  assert.equal(sandbox.flameChickRealtimePendingOrders, true);
  release();
  assert.ok(scheduler);
});

test('POS refresh scheduler scopes delivery reads separately from order reads', () => {
  const scheduler = schedulerSource();
  assert.match(scheduler,/if\\(refreshOrders\\)await loadInitialOnlineInbox\\(\\{refreshDispatch:refreshDelivery\\}\\)/);
  assert.match(scheduler,/else if\\(refreshDelivery\\)\\{/);
  assert.doesNotMatch(scheduler,/await loadInitialOnlineInbox\\(\\);\\s*await loadDeliveryDispatch\\(\\)/);
});

test('POS keeps the 120-second healthy safety refresh and one-minute Realtime fallback', () => {
  assert.match(source, /flameChickRealtimeRefreshTimer=setInterval\\([\\s\\S]{0,260}?\\},120000\\)/);
  assert.match(source, /flameChickRealtimeRefreshTimer=setInterval\\([\\s\\S]{0,260}?\\},FLAME_CHICK_REALTIME_FALLBACK_REFRESH_MS\\)/);
  assert.match(source,/FLAME_CHICK_REALTIME_FALLBACK_REFRESH_MS=60000/);
});
