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

test('Online Orders removes the boxed title strip and places status controls in a right-aligned toolbar', () => {
  const section = source.slice(source.indexOf('<section id="ordersPage"'), source.indexOf('<section id="historyPage"'));
  assert.ok(section.includes('class="orders-toolbar-row"'));
  assert.ok(section.includes('id="inboxLiveStatus" data-state="unknown"'));
  assert.ok(section.includes('id="refreshInboxBtn"'));
  assert.ok(section.includes('class="refresh-glyph" aria-hidden="true">↻'));
  assert.ok(section.includes('id="ordersMeta" class="orders-meta-live-region"'));
  assert.equal(section.includes('<h2>Online Orders'), false);
  assert.equal(section.includes('class="orders-header"'), false);
  assert.ok(source.includes('.orders-page .orders-toolbar-row{'));
  assert.ok(source.includes('.inbox-live[data-state="connected"] .mini-dot{background:#16a34a'));
  assert.ok(source.includes('.inbox-live[data-state="refreshing"] .mini-dot,.inbox-live[data-state="fallback"] .mini-dot{background:#eab308'));
  assert.ok(source.includes('.inbox-live[data-state="offline"] .mini-dot,.inbox-live[data-state="error"] .mini-dot{background:#dc2626'));
  assert.ok(source.includes('.orders-page .orders-tools{'));
  assert.equal(source.includes('Realtime active · event-driven updates'), false);
  assert.equal(source.includes('Connected · manual refresh available'), false);
});

test('the existing top navigation height is unchanged while order columns move upward', () => {
  assert.ok(source.includes('.top{height:68px'));
  assert.ok(source.includes('.orders-page .orders-toolbar-row{'));
  assert.ok(source.includes('height:30px;'));
  assert.ok(source.includes('.orders-page .kanban-col{'));
  assert.ok(source.includes('height:calc(100dvh - 112px)'));
  assert.ok(source.includes('height:calc(100dvh - 110px)'));
  assert.ok(source.includes('height:28px;'));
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
