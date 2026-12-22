/* Atomic local POS backup snapshot and restore. */
(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.FlameChickPosBackupRestoreStore=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const FORMAT='FLAME-CHICK-POS-backup-v1';
  const DEFINITIONS=[
    {field:'menu',store:'menu',keyPath:'ID'},{field:'categories',store:'categories',keyPath:'ID'},
    {field:'orders',store:'orders',keyPath:'localOrderId'},{field:'queue',store:'queue',keyPath:'localOrderId'},
    {field:'statusQueue',store:'statusQueue',keyPath:'key'},{field:'settings',store:'settings',keyPath:'key'},
    {field:'deliveryAreas',store:'deliveryAreas',keyPath:'ID'},{field:'tables',store:'tables',keyPath:'id'},
    {field:'catalog',store:'catalog',keyPath:'key'}
  ];
  function fail(message,code){const error=new Error(message);error.code=code||'POS_BACKUP_RESTORE_INVALID';return error;}
  function isRecord(value){return !!value&&typeof value==='object'&&!Array.isArray(value);}
  function clone(value){try{return JSON.parse(JSON.stringify(value));}catch(_){throw fail('Backup data cannot be safely serialized.','POS_BACKUP_DATA_NOT_SERIALIZABLE');}}
  function validKey(value){return (typeof value==='string'&&value.trim().length>0)||(typeof value==='number'&&Number.isFinite(value));}
  function createBackupRestoreStore(options){
    const config=options||{},db=config.db,stores=config.stores||{},outbox=config.outbox;
    if(!db||typeof db.transaction!=='function')throw fail('The local POS database is not ready.','POS_BACKUP_DATABASE_REQUIRED');
    const defs=DEFINITIONS.map(item=>({field:item.field,store:String(stores[item.store]||item.store),keyPath:item.keyPath}));
    const names=defs.map(item=>item.store);
    if(names.some(name=>!name.trim())||new Set(names).size!==names.length)throw fail('Invalid POS backup store mapping.','POS_BACKUP_STORE_MAPPING_INVALID');

    function validateBackup(data){
      if(!isRecord(data)||data.format!==FORMAT)throw fail('Invalid Flame Chick backup file.','POS_BACKUP_FORMAT_INVALID');
      const backup={format:FORMAT,exportedAt:data.exportedAt==null?'':String(data.exportedAt)};
      for(const def of defs){
        if(!Array.isArray(data[def.field]))throw fail('The backup is incomplete: '+def.field+' must be an array. No local data was changed.','POS_BACKUP_STORE_MISSING');
        const seen=new Set();
        backup[def.field]=data[def.field].map((row,index)=>{
          if(!isRecord(row))throw fail('Invalid '+def.field+' row at position '+(index+1)+'.','POS_BACKUP_ROW_INVALID');
          const copy=clone(row),key=copy[def.keyPath];
          if(!validKey(key))throw fail('Backup '+def.field+' row has no valid '+def.keyPath+'.','POS_BACKUP_PRIMARY_KEY_INVALID');
          const token=typeof key+':'+String(key);
          if(seen.has(token))throw fail('Duplicate '+def.keyPath+' in '+def.field+'.','POS_BACKUP_DUPLICATE_PRIMARY_KEY');
          seen.add(token);
          if(def.field==='queue'&&copy.outboxSchemaVersion!==undefined&&copy.outboxSchemaVersion!==null&&copy.outboxSchemaVersion!==''){
            const version=Number(copy.outboxSchemaVersion);
            if(!Number.isSafeInteger(version)||version<0)throw fail('Invalid POS outbox schema version.','POS_BACKUP_OUTBOX_VERSION_INVALID');
            if(version>0){
              if(!outbox||typeof outbox.normalizeEnvelope!=='function'||version!==Number(outbox.VERSION))throw fail('Unsupported POS outbox version. Keep the current local data unchanged.','POS_BACKUP_OUTBOX_VERSION_UNSUPPORTED');
              outbox.normalizeEnvelope(copy);
            }
          }
          return copy;
        });
      }
      const ordersById=new Map(backup.orders.map(order=>[String(order.localOrderId),order]));
      for(const queue of backup.queue){
        const order=ordersById.get(String(queue.localOrderId));
        if(!order)throw fail('A sync queue row has no matching local order. No local data was changed.','POS_BACKUP_QUEUE_ORDER_MISSING');
        if(Number(queue.outboxSchemaVersion||0)>0&&
          (!String(queue.syncOrderId||'').trim()||String(queue.syncOrderId)!==String(order.syncOrderId||'')||
           String(order.orderSource||'').trim().toUpperCase()!=='POS')){
          throw fail('The POS outbox identity does not match its local order.','POS_BACKUP_QUEUE_IDENTITY_MISMATCH');
        }
      }
      return backup;
    }

    function snapshot(){
      return new Promise((resolve,reject)=>{
        let transaction,failure=null,settled=false,readCount=0;
        const payload={format:FORMAT,exportedAt:new Date().toISOString()};
        const rejectOnce=error=>{if(settled)return;settled=true;reject(error||fail('Could not read POS backup.'));};
        const abort=error=>{
          if(!failure)failure=error||fail('Backup snapshot interrupted.');
          try{if(transaction)transaction.abort();else rejectOnce(failure);}catch(_){rejectOnce(failure);}
        };
        try{
          transaction=db.transaction(names,'readonly');
          transaction.onerror=()=>{if(!failure)failure=transaction.error||fail('Backup snapshot failed.');};
          transaction.onabort=()=>rejectOnce(failure||transaction.error||fail('Backup snapshot interrupted.'));
          transaction.oncomplete=()=>{
            if(failure)return rejectOnce(failure);
            if(readCount!==defs.length)return rejectOnce(fail('Backup did not read every local store.'));
            if(!settled){settled=true;resolve(payload);}
          };
          for(const def of defs){
            const request=transaction.objectStore(def.store).getAll();
            request.onsuccess=()=>{try{payload[def.field]=(request.result||[]).map(clone);readCount++;}catch(error){abort(error);}};
            request.onerror=()=>abort(request.error||fail('Could not read local '+def.field+'.'));
          }
        }catch(error){rejectOnce(error);try{transaction?.abort();}catch(_){}}
      });
    }

    function restore(data){
      let backup;
      try{backup=validateBackup(data);}catch(error){return Promise.reject(error);}
      return new Promise((resolve,reject)=>{
        let transaction,failure=null,settled=false;
        const rejectOnce=error=>{if(settled)return;settled=true;reject(error||fail('POS backup restore interrupted.'));};
        const abort=error=>{
          if(!failure)failure=error||fail('POS backup restore interrupted.');
          try{if(transaction)transaction.abort();else rejectOnce(failure);}catch(_){rejectOnce(failure);}
        };
        try{
          transaction=db.transaction(names,'readwrite');
          transaction.onerror=()=>{if(!failure)failure=transaction.error||fail('Backup restore failed.');};
          transaction.onabort=()=>rejectOnce(failure||transaction.error||fail('Backup restore interrupted.'));
          transaction.oncomplete=()=>{
            if(failure)return rejectOnce(failure);
            if(!settled){settled=true;const counts={};for(const def of defs)counts[def.field]=backup[def.field].length;resolve({restored:true,counts});}
          };
          // Queue all clears and puts synchronously: one transaction commits
          // the whole replacement or rolls it back in full.
          for(const def of defs){
            const objectStore=transaction.objectStore(def.store);
            const clearRequest=objectStore.clear();
            clearRequest.onerror=()=>abort(clearRequest.error||fail('Could not clear local '+def.field+'.'));
            for(const row of backup[def.field]){
              const putRequest=objectStore.put(clone(row));
              putRequest.onerror=()=>abort(putRequest.error||fail('Could not restore local '+def.field+'.'));
            }
          }
        }catch(error){abort(error);}
      });
    }
    return Object.freeze({format:FORMAT,storeNames:Object.freeze(names.slice()),validateBackup,snapshot,restore});
  }
  return Object.freeze({FORMAT,createBackupRestoreStore});
});
