const assert = require('node:assert/strict');
const test = require('node:test');
const { createSyncCoordinator, paymentIntentAcknowledged, canClearSyncQueue } = require('../sync-coordinator.js');
function deferred() {
  let resolve;
  const promise = new Promise(res => { resolve = res; });
  return { promise, resolve };
}
test('concurrent request waits for the follow-up sync pass', async () => {
  const started=deferred(),release=deferred(),calls=[];
  const coordinator=createSyncCoordinator(async()=>{
    calls.push(calls.length+1);
    if(calls.length===1){started.resolve();await release.promise;}
    return calls.length;
  });
  const first=coordinator.request();
  await started.promise;
  const second=coordinator.request();
  let resolved=false;second.then(()=>{resolved=true;});
  assert.equal(coordinator.isRunning(),true);
  release.resolve();
  const [a,b]=await Promise.all([first,second]);
  assert.deepEqual(calls,[1,2]);
  assert.equal(a,2);assert.equal(b,2);assert.equal(resolved,true);
  assert.equal(coordinator.isRunning(),false);
});
test('multiple concurrent requests coalesce into one follow-up pass',async()=>{
  const started=deferred(),release=deferred();let calls=0;
  const coordinator=createSyncCoordinator(async()=>{
    calls+=1;if(calls===1){started.resolve();await release.promise;}
  });
  const first=coordinator.request();
  await started.promise;
  const others=[coordinator.request(),coordinator.request(),coordinator.request()];
  release.resolve();
  await Promise.all([first,...others]);
  assert.equal(calls,2);
});
test('a queued follow-up runs after an in-flight pass fails',async()=>{
  const started=deferred(),release=deferred();let calls=0;
  const coordinator=createSyncCoordinator(async()=>{
    calls+=1;if(calls===1){started.resolve();await release.promise;throw new Error('transient sync failure');}
  });
  const first=coordinator.request();
  await started.promise;
  const retry=coordinator.request();
  release.resolve();
  await Promise.all([first,retry]);
  assert.equal(calls,2);assert.equal(coordinator.isRunning(),false);
});
test('an unqueued failure rejects and releases the coordinator for future retries',async()=>{
  const coordinator=createSyncCoordinator(async()=>{throw new Error('unexpected sync failure');});
  await assert.rejects(coordinator.request(),/unexpected sync failure/);
  assert.equal(coordinator.isRunning(),false);
});

const ORDER_ID='99000000-0000-4000-8000-000000000001';
const PAYMENT_ID='aa000000-0000-4000-8000-000000000001';
const paymentRequest={request_id:PAYMENT_ID,amount:599,payment_method:'cash'};
const unpaidAck={
  local_order_id:ORDER_ID,local_revision:7,status:'served',
  payment_status:'unpaid',balance_due:599
};
const paidAck={
  local_order_id:ORDER_ID,local_revision:7,status:'completed',
  payment_status:'paid',paid_amount:599,balance_due:0
};

test('an older unpaid order acknowledgement cannot clear a payment queued in flight',()=>{
  const request={local_order_id:ORDER_ID,local_revision:7};
  const latest={
    localOrderId:'LOCAL-1',localRevision:7,
    pendingPayment:{requestId:PAYMENT_ID,amount:599,method:'cash'}
  };
  assert.equal(canClearSyncQueue(request,latest,unpaidAck),false);
  assert.equal(paymentIntentAcknowledged(request.payment,latest.pendingPayment,unpaidAck),false);
});

test('an exact full-paid Production acknowledgement clears the matching payment intent',()=>{
  const request={local_order_id:ORDER_ID,local_revision:7,payment:paymentRequest};
  const latest={
    localOrderId:'LOCAL-1',localRevision:7,
    pendingPayment:{requestId:PAYMENT_ID,amount:599,method:'cash'}
  };
  assert.equal(paymentIntentAcknowledged(request.payment,latest.pendingPayment,paidAck),true);
  assert.equal(canClearSyncQueue(request,latest,paidAck),true);
});

test('a payment acknowledgement with a different request ID or amount cannot clear the queued intent',()=>{
  const request={local_order_id:ORDER_ID,local_revision:7,payment:paymentRequest};
  const latest={
    localOrderId:'LOCAL-1',localRevision:7,
    pendingPayment:{requestId:'bb000000-0000-4000-8000-000000000001',amount:599,method:'cash'}
  };
  assert.equal(canClearSyncQueue(request,latest,paidAck),false);
  latest.pendingPayment={requestId:PAYMENT_ID,amount:600,method:'cash'};
  assert.equal(canClearSyncQueue(request,latest,paidAck),false);
});

test('a matching payment intent stays queued unless Production confirms completed and zero balance',()=>{
  const request={local_order_id:ORDER_ID,local_revision:7,payment:paymentRequest};
  const latest={
    localOrderId:'LOCAL-1',localRevision:7,
    pendingPayment:{requestId:PAYMENT_ID,amount:599,method:'cash'}
  };
  assert.equal(canClearSyncQueue(request,latest,unpaidAck),false);
  assert.equal(canClearSyncQueue(request,latest,{...paidAck,balance_due:1}),false);
  assert.equal(canClearSyncQueue(request,latest,{...paidAck,status:'served'}),false);
});

test('ordinary order sync without a payment intent can clear on the exact order revision',()=>{
  const request={local_order_id:ORDER_ID,local_revision:7};
  const latest={localOrderId:'LOCAL-1',localRevision:7};
  assert.equal(canClearSyncQueue(request,latest,unpaidAck),true);
  assert.equal(canClearSyncQueue(request,{...latest,localRevision:8},unpaidAck),false);
});
