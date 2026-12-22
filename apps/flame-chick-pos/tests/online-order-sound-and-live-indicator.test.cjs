'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function extractFunction(name) {
  const marker = `function ${name}(`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `missing ${name}`);
  const open = source.indexOf('{', start);
  let depth = 0, quote = '', escaped = false;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`unterminated ${name}`);
}

function makeAudioContext() {
  const oscillators = [], gains = [];
  const ctx = {
    state: 'running', currentTime: 5, destination: {},
    createOscillator() {
      const node = {
        type: '',
        frequency: {
          events: [],
          setValueAtTime(value, time) { this.events.push({value,time}); }
        },
        starts: [], stops: [],
        connect(target) { this.target = target; },
        start(time) { this.starts.push(time); },
        stop(time) { this.stops.push(time); }
      };
      oscillators.push(node);
      return node;
    },
    createGain() {
      const events = [];
      const param = {
        setValueAtTime(value,time){events.push({kind:'set',value,time});},
        linearRampToValueAtTime(value,time){events.push({kind:'linear',value,time});},
        exponentialRampToValueAtTime(value,time){events.push({kind:'exponential',value,time});}
      };
      const node = {gain:param,events,connect(target){this.target=target;}};
      gains.push(node);
      return node;
    },
    oscillators, gains
  };
  return ctx;
}

test('new arrival sound is a longer rising three-note chime with bell harmonics', () => {
  const ctx = makeAudioContext();
  const sandbox = { onlineOrderAudioContext: ctx, Math, Number };
  vm.runInNewContext(`${extractFunction('playOnlineOrderSoundNow')}\nplayOnlineOrderSoundNow(1);`, sandbox);
  assert.equal(ctx.oscillators.length, 6, 'three main notes plus three octave harmonics');
  const fundamentals = ctx.oscillators.filter((_, index) => index % 2 === 0)
    .map(node => node.frequency.events[0].value);
  assert.deepEqual(fundamentals, [659.25, 783.99, 1046.5]);
  const starts = ctx.oscillators.filter((_, index) => index % 2 === 0).map(node => node.starts[0]);
  assert.ok(starts[0] < starts[1] && starts[1] < starts[2], 'notes rise in sequence');
  const end = Math.max(...ctx.oscillators.map(node => node.stops[0]));
  assert.ok(end - ctx.currentTime > 1.1, 'arrival phrase must be noticeably longer than the old 0.30s beep');
  assert.ok(ctx.gains.some(node => node.events.some(event => event.kind === 'linear' && event.value > 0.02)),
    'bell partials must be audible');
});

test('arrival chime stays silent unless the audio context is running', () => {
  const ctx = makeAudioContext();
  ctx.state = 'suspended';
  const sandbox = { onlineOrderAudioContext: ctx, Math, Number };
  const result = vm.runInNewContext(`${extractFunction('playOnlineOrderSoundNow')}\nplayOnlineOrderSoundNow(1);`, sandbox);
  assert.equal(result, false);
  assert.equal(ctx.oscillators.length, 0);
});

test('Online Orders status and refresh controls live directly beneath the existing top Online indicator', () => {
  const header = source.slice(source.indexOf('<header class="top">'), source.indexOf('</header>'));
  const page = source.slice(source.indexOf('<section id="ordersPage"'), source.indexOf('<section id="historyPage"'));
  assert.ok(header.includes('class="network-status"'));
  assert.ok(header.includes('id="statusDot"'));
  assert.ok(header.includes('id="statusText"'));
  assert.ok(header.includes('class="status-stack"'));
  assert.ok(header.includes('id="inboxLiveStatus" data-state="unknown"'));
  assert.ok(header.includes('id="inboxLiveText"'));
  assert.ok(header.includes('id="refreshInboxBtn"'));
  assert.ok(header.includes('class="refresh-glyph" aria-hidden="true">↻'));
  assert.equal(page.includes('ordersMeta'), false);
  assert.ok(page.includes('id="kanban" class="kanban"'));
  assert.equal(page.includes('orders-toolbar-row'), false);
  assert.equal(page.includes('inboxLiveStatus'), false);
  assert.ok(source.includes('.status-stack .orders-tools{'));
  assert.ok(source.includes('.inbox-live[data-state="connected"] .mini-dot{background:#16a34a'));
  assert.ok(source.includes('.inbox-live[data-state="refreshing"] .mini-dot,.inbox-live[data-state="fallback"] .mini-dot{background:#eab308'));
  assert.ok(source.includes('.inbox-live[data-state="offline"] .mini-dot,.inbox-live[data-state="error"] .mini-dot{background:#dc2626'));
  assert.equal(source.includes('Realtime active · event-driven updates'), false);
  assert.equal(source.includes('Connected · manual refresh available'), false);
});

test('Online Orders has no active-order summary wording anywhere in its page or code', () => {
  const page = source.slice(source.indexOf('<section id="ordersPage"'), source.indexOf('<section id="historyPage"'));
  assert.equal(page.includes('ordersMeta'), false);
  assert.equal(page.includes('active Flame Chick orders'), false);
  assert.equal(page.includes('live updates'), false);
  assert.equal(source.includes("ordersMeta"), false);
  assert.ok(page.includes('id="kanban" class="kanban"'));
  assert.ok(source.includes('id="inboxLiveStatus"'));
  assert.ok(source.includes('id="refreshInboxBtn"'));
});

test('the existing navigation height is unchanged and desktop columns fill the available page height', () => {
  assert.ok(source.includes('--header-h:68px;'));
  assert.ok(source.includes('.top{'));
  assert.ok(source.includes('height:var(--header-h);min-height:var(--header-h)'));
  assert.ok(source.includes('.orders-page{'));
  assert.ok(source.includes('height:calc(100dvh - var(--header-h))!important'));
  assert.ok(source.includes('.orders-page .kanban{'));
  assert.ok(source.includes('.orders-page .kanban-col{'));
  assert.ok(source.includes('height:100%!important;'));
  assert.ok(source.includes('@media(max-width:900px)'));
  assert.ok(source.includes('height:70vh!important;'));
});


test('POS offers a schedule-only override only when the deal remains available at the branch', () => {
  const helper = extractFunction('posDealScheduleOverrideAvailable');
  const roleState = {flameChickStaffProfile:{role:'cashier'}};
  const result = vm.runInNewContext(helper + `
    ({
      outside: posDealScheduleOverrideAvailable({branchAvailable:true,scheduleValid:true,scheduleAvailable:false,scheduleSource:'global',scheduleSetId:'a1000000-0000-4000-8000-000000000001'}),
      branchOff: posDealScheduleOverrideAvailable({branchAvailable:false,scheduleValid:true,scheduleAvailable:false,scheduleSource:'global',scheduleSetId:'a1000000-0000-4000-8000-000000000001'}),
      invalidSchedule: posDealScheduleOverrideAvailable({branchAvailable:true,scheduleValid:false,scheduleAvailable:false,scheduleSource:'global',scheduleSetId:'a1000000-0000-4000-8000-000000000001'}),
      withinHours: posDealScheduleOverrideAvailable({branchAvailable:true,scheduleValid:true,scheduleAvailable:true,scheduleSource:'global',scheduleSetId:'a1000000-0000-4000-8000-000000000001'})
    });
  `, roleState);
  const managerResult = vm.runInNewContext(helper + `posDealScheduleOverrideAvailable({branchAvailable:true,scheduleValid:true,scheduleAvailable:false,scheduleSource:'global',scheduleSetId:'a1000000-0000-4000-8000-000000000001'});`, {flameChickStaffProfile:{role:'manager'}});
  assert.deepEqual({...result}, {outside:true,branchOff:false,invalidSchedule:false,withinHours:false});
  assert.equal(managerResult,true);
  assert.ok(source.includes('Outside Flame Hour · POS only'));
  assert.ok(source.includes('This deal is outside its scheduled hours. An authorized manager, cashier, owner or admin can still add it; Website ordering remains time-restricted.'));
  assert.ok(source.includes('const orderable=deal.BranchAvailable===true&&(deal.available===true||outsideHours)'));
});

test('connection indicator has distinct states and the refresh control exposes busy state', () => {
  const statusFn = extractFunction('setOnlineInboxStatus');
  const busyFn = extractFunction('setInboxRefreshBusy');
  const root = {dataset:{},setAttribute(name,value){this[name]=value;}};
  const label = {textContent:''};
  const button = {classList:{toggle(name,value){this[name]=value;}},setAttribute(name,value){this[name]=value;}};
  const elements = {inboxLiveStatus:root,inboxLiveText:label,refreshInboxBtn:button};
  const context = {$:(id)=>elements[id]};
  vm.createContext(context);
  vm.runInContext(`${statusFn}\n${busyFn}\nsetOnlineInboxStatus('connected','Live','Realtime connected');\nsetInboxRefreshBusy(true);`, context);
  assert.equal(root.dataset.state, 'connected');
  assert.equal(label.textContent, 'Live');
  assert.equal(root.title, 'Realtime connected');
  assert.equal(button.disabled, true);
  assert.equal(button.classList['is-refreshing'], true);
  assert.equal(button['aria-busy'], 'true');
});


test('Online Orders inbox includes Website Takeaway without duplicating POS Takeaway', () => {
  const classifier = extractFunction('isWebsiteOrder') + '\\n' + extractFunction('isOnlineInboxOrder');
  const result = vm.runInNewContext(classifier + `
    ({
      websitePickup: isOnlineInboxOrder({OrderID:'w1',FulfillmentType:'pickup',OrderSource:'website'}),
      websiteTakeaway: isOnlineInboxOrder({OrderID:'w2',FulfillmentType:'takeaway',OrderSource:'website'}),
      websiteDelivery: isOnlineInboxOrder({OrderID:'w3',FulfillmentType:'delivery',OrderSource:'website'}),
      posDelivery: isOnlineInboxOrder({OrderID:'p1',FulfillmentType:'delivery',OrderSource:'pos'}),
      posPickup: isOnlineInboxOrder({OrderID:'p2',FulfillmentType:'pickup',OrderSource:'pos'})
    });
  `);
  assert.deepEqual({...result}, {
    websitePickup:true, websiteTakeaway:true, websiteDelivery:true,
    posDelivery:true, posPickup:false
  });
  assert.ok(source.includes("source:'website',fulfillment_type:'pickup'"));
  assert.ok(source.includes("fulfillment_type:'delivery'"));
});
