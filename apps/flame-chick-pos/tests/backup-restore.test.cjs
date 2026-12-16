const assert=require('node:assert/strict');
const test=require('node:test');
const Outbox=require('../order-outbox.js');
const Backup=require('../backup-restore.js');
const DEFS=[['menu','ID'],['categories','ID'],['orders','localOrderId'],['queue','localOrderId'],['statusQueue','key'],['settings','key'],['deliveryAreas','ID'],['tables','id'],['catalog','key']];
const NAMES=DEFS.map(([name])=>name);
const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
class FakeTransaction{
  constructor(db,names,mode){
    this.db=db;this.mode=mode;this.pending=0;this.done=false;this.aborted=false;this.scheduled=false;this.error=null;
    this.views=new Map(names.map(name=>[name,new Map([...(db.data.get(name)||new Map()).entries()].map(([key,value])=>[key,clone(value)]))]));
  }
  objectStore(name){
    if(!this.views.has(name))throw new Error('store not included');
    const tx=this,view=this.views.get(name),keyPath=this.db.keyPaths.get(name);
    return {
      clear(){if(tx.mode!=='readwrite')throw new Error('ReadOnlyError');return tx.request(()=>view.clear());},
      put(value){if(tx.mode!=='readwrite')throw new Error('ReadOnlyError');const copy=clone(value);return tx.request(()=>{const key=copy&&copy[keyPath];if(key===undefined||key===null)throw new Error('DataError');view.set(key,copy);return key;});},
      getAll(){return tx.request(()=>[...view.values()].map(clone));}
    };
  }
  request(action){
    const request={result:undefined,error:null,onsuccess:null,onerror:null};this.pending++;
    queueMicrotask(()=>{
      if(this.done||this.aborted)return;
      try{request.result=action();request.onsuccess?.({target:request});}
      catch(error){request.error=error;this.abort(error);request.onerror?.({target:request});}
      this.pending--;this.maybeCommit();
    });return request;
  }
  abort(error){
    if(this.done||this.aborted)return;this.aborted=true;this.error=error||new Error('aborted');
    queueMicrotask(()=>{this.onerror?.({target:this});this.onabort?.({target:this});});
  }
  maybeCommit(){
    if(this.pending||this.scheduled||this.done||this.aborted)return;
    this.scheduled=true;queueMicrotask(()=>{
      this.scheduled=false;if(this.pending||this.done||this.aborted)return;this.done=true;
      if(this.db.abortNextCommit){this.db.abortNextCommit=false;this.aborted=true;this.error=new Error('simulated IndexedDB commit interruption');this.onerror?.({target:this});this.onabort?.({target:this});return;}
      for(const [name,view] of this.views)this.db.data.set(name,new Map(view));
      this.oncomplete?.({target:this});
    });
  }
}
class FakeDatabase{
  constructor(){
    this.data=new Map(NAMES.map(name=>[name,new Map()]));
    this.keyPaths=new Map(DEFS.map(([name,keyPath])=>[name,keyPath]));this.transactions=[];this.abortNextCommit=false;
  }
  transaction(names,mode){assert.deepEqual(Array.from(names),NAMES);const tx=new FakeTransaction(this,Array.from(names),mode);this.transactions.push(tx);return tx;}
  seed(records){for(const [name,rows] of Object.entries(records)){const keyPath=this.keyPaths.get(name),target=this.data.get(name);for(const row of rows)target.set(row[keyPath],clone(row));}}
}
function order(){return {orderSource:'POS',localOrderId:'LOCAL-BACKUP-1',syncOrderId:'a1000000-0000-4000-8000-000000000091',fulfillmentType:'Takeaway',localRevision:1,status:'Pending',checkoutPending:false,syncStatus:'pending',receiptConfirmedAt:'2026-12-15T09:00:00.000Z',items:[{productId:'p1',variantId:'v1',quantity:1}],total:100};}
function makeBackup(){
  const savedOrder=order();let queue=Outbox.wrapLegacyQueueRow(savedOrder);
  queue=Outbox.updateOperation(queue,savedOrder.syncOrderId,{state:'needs_review'});queue.syncStatus='needs_review';queue.lastSyncError='Preserve manager review';
  return {format:Backup.FORMAT,exportedAt:'2026-12-16T09:00:00.000Z',menu:[{ID:'new-menu'}],categories:[{ID:'new-category'}],orders:[savedOrder],queue:[queue],statusQueue:[{key:'new-status',orderId:'remote-1',status:'ready'}],settings:[{key:'new-setting',value:1}],deliveryAreas:[{ID:'new-area'}],tables:[{id:'T-9'}],catalog:[{key:'snapshot',value:{schemaVersion:3}}]};
}
function createStore(db){return Backup.createBackupRestoreStore({db,stores:Object.fromEntries(NAMES.map(name=>[name,name])),outbox:Outbox});}
function comparable(snapshot){return Object.fromEntries(DEFS.map(([field])=>[field,snapshot[field]]));}
test('backup snapshot and nine-store restore are atomic and preserve Needs Review outbox data',async()=>{
  const db=new FakeDatabase();
  db.seed({menu:[{ID:'old-menu'}],categories:[{ID:'old-category'}],orders:[{localOrderId:'LOCAL-OLD'}],queue:[{localOrderId:'LOCAL-OLD'}],statusQueue:[{key:'old-status'}],settings:[{key:'old-setting'}],deliveryAreas:[{ID:'old-area'}],tables:[{id:'T-OLD'}],catalog:[{key:'old-catalog'}]});
  const store=createStore(db),before=await store.snapshot();assert.equal(before.format,Backup.FORMAT);
  for(const [field] of DEFS)assert.equal(before[field].length,1,field+' missing from snapshot');
  const backup=makeBackup(),writesBefore=db.transactions.length;
  await assert.rejects(store.restore({...backup,orders:[{orderSource:'POS'}]}),/localOrderId/);
  await assert.rejects(store.restore({...backup,menu:[{ID:'dup'},{ID:'dup'}]}),/Duplicate ID/);
  await assert.rejects(store.restore({...backup,queue:[{...backup.queue[0],outboxSchemaVersion:2}]}),/Unsupported POS outbox version/);
  await assert.rejects(store.restore({...backup,queue:[{...backup.queue[0],localOrderId:'ORPHAN'}]}),/no matching local order/);
  assert.equal(db.transactions.length,writesBefore,'Invalid backup must not open a write transaction.');
  assert.deepEqual(comparable(await store.snapshot()),comparable(before));
  db.abortNextCommit=true;
  await assert.rejects(store.restore(backup),/simulated IndexedDB commit interruption/);
  assert.deepEqual(comparable(await store.snapshot()),comparable(before),'Aborted restore must roll back every store.');
  const result=await store.restore(backup);assert.equal(result.restored,true);
  assert.deepEqual(result.counts,{menu:1,categories:1,orders:1,queue:1,statusQueue:1,settings:1,deliveryAreas:1,tables:1,catalog:1});
  const restored=await store.snapshot();assert.deepEqual(comparable(restored),comparable(backup));
  assert.equal(restored.queue[0].operations[0].state,'needs_review');
  assert.equal(restored.queue[0].lastAcknowledgedSequence,backup.queue[0].lastAcknowledgedSequence);
});
test('incomplete backup is rejected without changing the local database',async()=>{
  const db=new FakeDatabase();db.seed({orders:[{localOrderId:'LOCAL-SAFE'}],queue:[{localOrderId:'LOCAL-SAFE'}]});
  const store=createStore(db),before=await store.snapshot(),bad=makeBackup();delete bad.queue;
  await assert.rejects(store.restore(bad),/queue must be an array/);
  assert.deepEqual(comparable(await store.snapshot()),comparable(before));
});
