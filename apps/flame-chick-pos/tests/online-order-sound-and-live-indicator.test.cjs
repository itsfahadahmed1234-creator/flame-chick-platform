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

test('Online Orders uses a compact top-right status light and icon refresh control', () => {
  assert.match(source, /id="inboxLiveStatus" data-state="unknown"/);
  assert.match(source, /id="refreshInboxBtn"[^>]*aria-label="Refresh online orders"/);
  assert.match(source, /class="refresh-glyph" aria-hidden="true">↻/);
  assert.match(source, /\.inbox-live\[data-state="connected"\] \.mini-dot\{background:#16a34a/);
  assert.match(source, /\.inbox-live\[data-state="refreshing"\].*background:#eab308/);
  assert.match(source, /\.inbox-live\[data-state="offline"\].*background:#dc2626/);
  assert.match(source, /\.orders-tools\{display:flex;align-items:center;justify-content:flex-end/);
  assert.doesNotMatch(source, /Realtime active · event-driven updates/);
  assert.doesNotMatch(source, /Connected · manual refresh available/);
});

test('Online Orders header height is reclaimed for the three desktop columns', () => {
  assert.match(source, /\.orders-header\{align-items:center;gap:8px;margin-bottom:6px\}/);
  assert.match(source, /\.kanban-col\{height:calc\(100dvh - 132px\);max-height:calc\(100dvh - 132px\)\}/);
  assert.match(source, /\.kanban-col\{height:calc\(100dvh - 140px\);max-height:calc\(100dvh - 140px\)\}/);
  assert.match(source, /@media\(max-width:600px\)[\s\S]*?\.orders-page\{padding-top:8px\}/);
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
