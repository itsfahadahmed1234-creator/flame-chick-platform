const assert = require('node:assert/strict');
const test = require('node:test');
const { createSyncCoordinator } = require('../sync-coordinator.js');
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
