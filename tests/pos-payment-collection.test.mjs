import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import payment from '../apps/flame-chick-pos/payment-collection.js';

const posHtml = readFileSync(new URL('../apps/flame-chick-pos/index.html', import.meta.url), 'utf8');

const ORDER='99000000-0000-4000-8000-000000000001';
const REQUEST='aa000000-0000-4000-8000-000000000001';
const OTHER_REQUEST='bb000000-0000-4000-8000-000000000001';

test('offers exactly COD, Card and Online/bank transfer',()=>{
  assert.deepEqual(payment.METHODS.map(x=>x.label),['COD','Card','Online/bank transfer']);
  assert.deepEqual(payment.METHODS.map(x=>x.value),['cash','card','bank']);
});

test('maps UI collection labels to database payment method values',()=>{
  assert.equal(payment.normalizeMethod('COD'),'cash');
  assert.equal(payment.normalizeMethod('Card'),'card');
  assert.equal(payment.normalizeMethod('Online/bank transfer'),'bank');
  assert.equal(payment.normalizeMethod('wallet'),null);
  assert.equal(payment.methodLabel('bank'),'Online/bank transfer');
});

test('creates a full-balance idempotent collection request without accepting a partial amount',()=>{
  assert.deepEqual(payment.createFullBalanceRequest({
    orderId:ORDER,requestId:REQUEST,balance:1250,method:'COD'
  }),{
    action:'collect_payment',order_id:ORDER,amount:1250,payment_method:'cash',request_id:REQUEST
  });
  assert.throws(()=>payment.createFullBalanceRequest({
    orderId:ORDER,requestId:REQUEST,balance:0,method:'cash'
  }));
  assert.throws(()=>payment.createFullBalanceRequest({
    orderId:ORDER,requestId:REQUEST,balance:1250,method:'wallet'
  }));
  assert.throws(()=>payment.createFullBalanceRequest({
    orderId:'bad',requestId:REQUEST,balance:1250,method:'card'
  }));
});

test('a new queued payment preserves the server order revision and identity',()=>{
  const order={localOrderId:'LOCAL-1',syncOrderId:ORDER,localRevision:7,total:599,status:'Open'};
  const next=payment.attachPendingPayment(order,{
    requestId:REQUEST,amount:599,method:'Online',createdAt:'2026-11-27T02:00:00.000Z'
  });
  assert.equal(next.localOrderId,'LOCAL-1');
  assert.equal(next.syncOrderId,ORDER);
  assert.equal(next.localRevision,7);
  assert.deepEqual(next.pendingPayment,{
    requestId:REQUEST,amount:599,method:'bank',createdAt:'2026-11-27T02:00:00.000Z'
  });
  assert.equal(Object.hasOwn(order,'pendingPayment'),false);
  assert.equal(order.localRevision,7);
});

test('a retry reuses the immutable payment ID and rejects changed amount or method',()=>{
  const order={
    syncOrderId:ORDER,localRevision:8,total:599,
    pendingPayment:{requestId:REQUEST,amount:599,method:'bank',createdAt:'2026-11-27T02:00:00.000Z'}
  };
  const retry=payment.attachPendingPayment(order,{
    requestId:OTHER_REQUEST,amount:599,method:'bank'
  });
  assert.equal(retry.pendingPayment.requestId,REQUEST);
  assert.equal(retry.localRevision,8);
  assert.deepEqual(retry.pendingPayment,order.pendingPayment);
  assert.throws(()=>payment.attachPendingPayment(order,{requestId:REQUEST,amount:600,method:'bank'}),/different payment details/);
  assert.throws(()=>payment.attachPendingPayment(order,{requestId:REQUEST,amount:599,method:'cash'}),/different payment details/);
});



test('Delivery collection UI requires the exact server payment acknowledgement before closing',()=>{
  const start=posHtml.indexOf('async function submitOrderPaymentCollection');
  const end=posHtml.indexOf('\nasync function confirmDeliveryReturn',start);
  assert.ok(start>=0&&end>start,'Could not locate the Delivery collection handler.');
  const handler=posHtml.slice(start,end);
  for(const marker of [
    'result.order_id!==state.orderId',
    'result.request_id!==state.requestId',
    'Number(result.amount)!==amount',
    "String(result.payment_method||'').toLowerCase()!==method",
    "paymentIdPattern.test(String(result.payment_id||''))",
    "result.completed!==true",
    "String(result.order_status||'').toLowerCase()!=='completed'",
    "String(result.payment_status||'').toLowerCase()!=='paid'",
    'Number(result.balance_due)!==0'
  ]) assert.ok(handler.includes(marker),'Missing exact Delivery acknowledgement check: '+marker);
});


test('Website Takeaway moves to Handover after Ready and collects payment before History',()=>{
  const boardStart=posHtml.indexOf('function renderKanban()');
  const cardStart=posHtml.indexOf('function renderOrderCard(o)',boardStart);
  const cardEnd=posHtml.indexOf('function openOrderDetails(',cardStart);
  assert.ok(boardStart>=0&&cardStart>boardStart&&cardEnd>cardStart);
  const board=posHtml.slice(boardStart,cardStart);
  const card=posHtml.slice(cardStart,cardEnd);
  assert.ok(board.includes("['Out for Delivery / Handover','out']"));
  assert.ok(board.includes("(st==='Accepted'&&isTakeaway)"));
  assert.ok(board.includes("(st==='Ready'&&isTakeaway)"));
  assert.ok(card.includes('>Handover</button>'));
  assert.ok(card.includes("Ready · Awaiting Handover"));
  const openStart=posHtml.indexOf('async function openPaymentCollection');
  const submitStart=posHtml.indexOf('async function submitOrderPaymentCollection',openStart);
  const submitEnd=posHtml.indexOf('\nasync function confirmDeliveryReturn',submitStart);
  const paymentUi=posHtml.slice(openStart,submitEnd);
  assert.ok(paymentUi.includes("fulfillment==='takeaway'"));
  assert.ok(paymentUi.includes("order?.Status==='Ready'"));
  assert.ok(paymentUi.includes('Confirm Handover & Collect Payment'));
  assert.ok(paymentUi.includes('order has been handed to the customer'));
  assert.ok(paymentUi.includes("const expectedFulfillment=fulfillment==='takeaway'?'pickup':fulfillment;"));
  assert.ok(paymentUi.includes("String(result.fulfillment_type||'').toLowerCase()!==expectedFulfillment"));
  assert.ok(paymentUi.includes("result.completed!==true"));
  assert.ok(paymentUi.includes("String(result.order_status||'').toLowerCase()!=='completed'"));
});
