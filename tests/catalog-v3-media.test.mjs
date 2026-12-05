import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import media from '../apps/flame-chick-admin/catalog-media.js';

const ENTITY_ID='11111111-1111-4111-8111-111111111111';
const USER_ID='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_USER_ID='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const UUID='22222222-2222-4222-8222-222222222222';

function imageFile(bytes,type='image/jpeg'){
  const data=Uint8Array.from(bytes);
  return {
    size:data.byteLength,
    type,
    name:'test-image',
    slice(start,end){
      const part=data.slice(start,end);
      return {arrayBuffer:async()=>part.buffer.slice(part.byteOffset,part.byteOffset+part.byteLength)};
    },
    arrayBuffer:async()=>data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)
  };
}
function memoryStorage(){
  const values=new Map();
  return {
    getItem:key=>values.has(key)?values.get(key):null,
    setItem:(key,value)=>values.set(key,String(value)),
    removeItem:key=>values.delete(key),
    values
  };
}
function fakeResponse(data,status=200){
  return new Response(data==null?'':JSON.stringify(data),{
    status,
    headers:{'content-type':'application/json'}
  });
}
function mockClient(options={}){
  const objects=new Map(),calls=[],tokens=[];
  let postCount=0,unauthorizedUsed=false,refreshCount=0;
  const tokenProvider=async()=>{const value='token-'+(tokens.length+1);tokens.push(value);return value;};
  const fetchImpl=async(url,request)=>{
    calls.push({url,method:request.method,headers:request.headers});
    if(request.method==='POST'&&url.includes('/storage/v1/object/')){
      postCount++;
      const path=decodeURIComponent(url.split('/storage/v1/object/flame-chick-media/')[1]||'');
      if(options.rejectUpload){
        if(options.storeBeforeReject)objects.set(path,{size:request.body.size,mimeType:request.headers['Content-Type']});
        return fakeResponse({message:'upload rejected'},options.rejectUpload);
      }
      if(options.ambiguousUpload){
        objects.set(path,{size:request.body.size,mimeType:request.headers['Content-Type']});
        throw new Error('connection reset after upload');
      }
      if(options.noObjectAfterUpload)return fakeResponse({Key:path});
      objects.set(path,{size:request.body.size,mimeType:request.headers['Content-Type']});
      return fakeResponse({Key:path});
    }
    if(request.method==='GET'&&url.includes('/storage/v1/object/info/')){
      const path=decodeURIComponent(url.split('/storage/v1/object/info/flame-chick-media/')[1]||'');
      if(options.infoError)return fakeResponse({message:'info denied'},options.infoError);
      const stored=objects.get(path);
      if(!stored)return fakeResponse({message:'not found'},404);
      return fakeResponse({size:options.reportSize??stored.size,mimetype:options.reportMime??stored.mimeType});
    }
    if(request.method==='DELETE'&&url.endsWith('/storage/v1/object/flame-chick-media')){
      if(options.rejectDelete)return fakeResponse({message:'delete temporarily unavailable'},options.rejectDelete);
      const body=JSON.parse(request.body);
      body.prefixes.forEach(path=>objects.delete(path));
      return fakeResponse([]);
    }
    return fakeResponse({message:'unexpected request'},500);
  };
  const requestResponse=async(url,request,timeout,impl)=>{
    if(options.unauthorizedOnce&&request.method==='POST'&&!unauthorizedUsed){
      unauthorizedUsed=true;
      return fakeResponse({message:'expired'},401);
    }
    return impl(url,request);
  };
  const client=media.createClient({
    supabaseUrl:'https://example.supabase.co',
    bucket:'flame-chick-media',
    apiKey:'publishable-key',
    getAccessToken:tokenProvider,
    refreshSession:async()=>{refreshCount++;},
    requestResponse,
    createUuid:()=>options.uuidSequence?options.uuidSequence.shift():UUID,
    fetchImpl,
    timeoutMs:12000
  });
  return {client,objects,calls,tokens,options,getPostCount:()=>postCount,getRefreshCount:()=>refreshCount};
}

test('managed paths are restricted to supported media folders and filenames',()=>{
  assert.equal(media.isManagedPath('products/'+ENTITY_ID+'/asset.jpg'),true);
  assert.equal(media.isManagedPath('categories/'+ENTITY_ID+'/asset.webp'),true);
  assert.equal(media.isManagedPath('deals/'+ENTITY_ID+'/asset.png'),true);
  assert.equal(media.isManagedPath('categories/'+ENTITY_ID+'/../asset.jpg'),false);
  assert.equal(media.isManagedPath('products/'+ENTITY_ID+'/asset.gif'),false);
  assert.equal(media.isManagedPath('site/'+ENTITY_ID+'/asset.jpg'),false);
  assert.equal(media.isTarget('products',ENTITY_ID),true);
  assert.equal(media.isTarget('subcategories',ENTITY_ID),false);
});

test('file validation checks MIME, signature, empty data and the 5 MiB cap',async()=>{
  const inspected=await media.inspectImageFile(imageFile([0xff,0xd8,0xff,0x00]));
  assert.equal(inspected.extension,'jpg');
  assert.equal(inspected.mimeType,'image/jpeg');
  assert.equal(inspected.size,4);
  assert.match(inspected.fingerprint,/^[0-9a-f]{64}$/);
  await assert.rejects(()=>media.inspectImageFile(imageFile([0x00,0x00,0x00],'image/jpeg')),/contents do not match/);
  await assert.rejects(()=>media.inspectImageFile(imageFile([0xff,0xd8,0xff],'image/gif')),/JPG, PNG or WebP/);
  const tooLarge={size:5*1024*1024+1,type:'image/jpeg',slice(){throw new Error('must not inspect large file');}};
  await assert.rejects(()=>media.inspectImageFile(tooLarge),/5 MB or smaller/);
  await assert.rejects(()=>media.inspectImageFile(imageFile([])),/non-empty/);
});

test('upload uses a fresh UUID path and verifies exact Storage size and MIME',async()=>{
  const mock=mockClient();
  const file=imageFile([0xff,0xd8,0xff,0x01]);
  const result=await mock.client.upload('products',ENTITY_ID,file);
  assert.equal(result.path,'products/'+ENTITY_ID+'/'+UUID+'.jpg');
  assert.equal(result.size,file.size);
  assert.equal(result.mimeType,'image/jpeg');
  assert.match(result.fingerprint,/^[0-9a-f]{64}$/);
  assert.equal(mock.objects.size,1);
  assert.equal(mock.calls.some(call=>call.method==='POST'&&call.headers['x-upsert']==='false'),true);
  assert.equal(mock.calls.some(call=>call.method==='GET'&&call.url.includes('/object/info/')),true);
  assert.ok(mock.calls.every(call=>call.headers.apikey==='publishable-key'));
  assert.ok(mock.calls.every(call=>call.headers.Authorization.startsWith('Bearer token-')));
  assert.equal(mock.calls.some(call=>String(call.headers.Authorization).includes('service_role')),false);
});

test('a resumed upload rejects a different file even when MIME type and size match',async()=>{
  const mock=mockClient();
  const original=imageFile([0xff,0xd8,0xff,0x01]);
  const plan=await mock.client.prepareUpload('products',ENTITY_ID,original);
  const different=imageFile([0xff,0xd8,0xff,0x02]);
  await assert.rejects(()=>mock.client.uploadPrepared(plan,different),error=>{
    assert.equal(error.name,'MediaFileValidationError');
    return true;
  });
  assert.equal(mock.getPostCount(),0);
  assert.equal(mock.objects.size,0);
});

test('ambiguous upload response reconciles by checking the exact object before failing',async()=>{
  const mock=mockClient({ambiguousUpload:true});
  const result=await mock.client.upload('categories',ENTITY_ID,imageFile([0xff,0xd8,0xff,0x04]));
  assert.equal(result.path,'categories/'+ENTITY_ID+'/'+UUID+'.jpg');
  assert.equal(mock.objects.size,1);
  assert.equal(mock.getPostCount(),1);
});

test('an upload missing after an ambiguous response is not attached and its unique path is cleaned',async()=>{
  const mock=mockClient({noObjectAfterUpload:true});
  await assert.rejects(()=>mock.client.upload('deals',ENTITY_ID,imageFile([0xff,0xd8,0xff,0x05])),error=>{
    assert.equal(error.name,'MediaUploadUncertainError');
    assert.equal(error.uncertain,true);
    assert.match(error.path,/^deals\//);
    assert.equal(error.cleanupComplete,true);
    return true;
  });
  assert.equal(mock.objects.size,0);
  assert.equal(mock.calls.some(call=>call.method==='DELETE'),true);
});
test('a Storage object with mismatched metadata is removed through Storage API',async()=>{
  const mock=mockClient({reportMime:'image/png'});
  await assert.rejects(()=>mock.client.upload('products',ENTITY_ID,imageFile([0xff,0xd8,0xff,0x06])),error=>{
    assert.equal(error.name,'MediaUploadValidationError');
    return true;
  });
  assert.equal(mock.objects.size,0);
  assert.equal(mock.calls.some(call=>call.method==='DELETE'),true);
});

test('a definite upload rejection cleans only its reserved path and leaves catalog images untouched',async()=>{
  const mock=mockClient({rejectUpload:413});
  await assert.rejects(()=>mock.client.upload('products',ENTITY_ID,imageFile([0xff,0xd8,0xff,0x07])),error=>{
    assert.equal(error.name,'MediaStorageError');
    assert.equal(error.status,413);
    assert.equal(error.cleanupComplete,true);
    return true;
  });
  assert.equal(mock.objects.size,0);
  assert.equal(mock.calls.some(call=>call.method==='DELETE'),true);
});
test('a failed attempt releases the product so a fresh image uses a new Storage path',async()=>{
  const nextUuid='33333333-3333-4333-8333-333333333333';
  const mock=mockClient({rejectUpload:413,uuidSequence:[UUID,nextUuid]});
  const originalPath='products/'+ENTITY_ID+'/'+UUID+'.jpg';
  await assert.rejects(()=>mock.client.upload('products',ENTITY_ID,imageFile([0xff,0xd8,0xff,0x09])));
  assert.equal(mock.objects.has(originalPath),false);
  mock.options.rejectUpload=0;
  const replacement=await mock.client.upload('products',ENTITY_ID,imageFile([0xff,0xd8,0xff,0x0a]));
  assert.equal(replacement.path,'products/'+ENTITY_ID+'/'+nextUuid+'.jpg');
  assert.notEqual(replacement.path,originalPath);
  assert.equal(mock.objects.size,1);
});

test('an object accepted just before a rejected upload response is deleted by exact-path cleanup',async()=>{
  const mock=mockClient({rejectUpload:413,storeBeforeReject:true});
  await assert.rejects(()=>mock.client.upload('products',ENTITY_ID,imageFile([0xff,0xd8,0xff,0x12])),error=>{
    assert.equal(error.cleanupComplete,true);
    assert.equal(mock.objects.has('products/'+ENTITY_ID+'/'+UUID+'.jpg'),false);
    return true;
  });
  assert.equal(mock.objects.size,0);
  assert.equal(mock.calls.filter(call=>call.method==='DELETE').length,1);
});

test('when Storage rejects cleanup, its orphan path is kept in the hidden queue, not the active image queue',async()=>{
  const mock=mockClient({rejectUpload:413,storeBeforeReject:true,rejectDelete:503});
  const path='products/'+ENTITY_ID+'/'+UUID+'.jpg';
  await assert.rejects(()=>mock.client.upload('products',ENTITY_ID,imageFile([0xff,0xd8,0xff,0x13])),error=>{
    assert.equal(error.cleanupComplete,false);
    return true;
  });
  assert.equal(mock.objects.has(path),true);
  const session=memoryStorage(),local=memoryStorage();
  const store=media.createRecoveryStore(session,'pending-media',USER_ID,local);
  store.scheduleCleanup(path,1200);
  assert.deepEqual(store.readAll(),[]);
  assert.deepEqual(store.readCleanup(),[{path,retry_at:1200}]);
  mock.options.rejectDelete=0;
  await mock.client.remove(path);
  store.clearCleanup(path);
  assert.equal(mock.objects.has(path),false);
  assert.deepEqual(store.readCleanup(),[]);
});

test('failed cleanup has a validated independent queue, not an active image reservation',async()=>{
  const mock=mockClient({rejectUpload:413,rejectDelete:503});
  const path='products/'+ENTITY_ID+'/'+UUID+'.jpg';
  await assert.rejects(()=>mock.client.upload('products',ENTITY_ID,imageFile([0xff,0xd8,0xff,0x0b])),error=>{
    assert.equal(error.cleanupComplete,false);
    assert.equal(error.cleanupPath,path);
    assert.ok(error.cleanupError);
    return true;
  });
  const local=memoryStorage(),session=memoryStorage();
  const store=media.createRecoveryStore(session,'pending-media',USER_ID,local);
  store.scheduleCleanup(path,1234);
  assert.deepEqual(store.readCleanup(),[{path,retry_at:1234}]);
  store.clearCleanup(path);
  assert.deepEqual(store.readCleanup(),[]);
  assert.equal(store.readAll().length,0);
});

test('expired session refreshes once and retries the authenticated Storage request',async()=>{
  const mock=mockClient({unauthorizedOnce:true});
  const result=await mock.client.upload('deals',ENTITY_ID,imageFile([0xff,0xd8,0xff,0x08]));
  assert.equal(result.path,'deals/'+ENTITY_ID+'/'+UUID+'.jpg');
  assert.equal(mock.getRefreshCount(),1);
  assert.equal(mock.calls.filter(call=>call.method==='POST').length,1);
});

test('user-bound recovery records validate the entity path, stage and account',()=>{
  const storage=memoryStorage();
  const store=media.createRecoveryStore(storage,'pending-media',USER_ID);
  const record={
    version:1,user_id:USER_ID,kind:'products',entity_id:ENTITY_ID,
    path:'products/'+ENTITY_ID+'/'+UUID+'.jpg',
    extension:'jpg',mimeType:'image/jpeg',size:4,fingerprint:'a'.repeat(64),
    action:'catalog_product_upsert',
    payload:{id:ENTITY_ID,image_current_path:'products/'+ENTITY_ID+'/'+UUID+'.jpg',image_previous_path:null,
      image_extension:'jpg',image_previous_extension:null,image_published:true},
    stage:'uploaded',created_at:Date.now()
  };
  store.write(record);
  assert.deepEqual(store.read(),record);
  assert.throws(()=>media.createRecoveryStore(storage,'pending-media',OTHER_USER_ID).read(),/invalid/);
  assert.throws(()=>store.write({...record,path:'products/'+ENTITY_ID+'/../bad.jpg'}),/invalid/);
  assert.throws(()=>store.write({...record,stage:'delete_everything'}),/invalid/);
  assert.throws(()=>store.write({...record,action:'catalog_category_upsert'}),/invalid/);
  assert.throws(()=>store.write({...record,payload:{...record.payload,id:OTHER_USER_ID}}),/invalid/);
  assert.throws(()=>store.write({...record,payload:{...record.payload,image_published:false}}),/invalid/);
  assert.doesNotThrow(()=>store.write({...record,stage:'committed_unverified'}));
  const published={
    ...record,
    stage:'published',
    catalog_request_id:UUID,
    catalog_expected_revision:122,
    draft_revision:123,
    publish_request_id:UUID,
    publish_expected_revision:123,
    published_revision:123,
    publication_number:3
  };
  assert.doesNotThrow(()=>store.write(published));
  assert.throws(()=>store.write({...published,publish_request_id:'not-a-uuid'}),/invalid/);
  assert.throws(()=>store.write({...published,published_revision:124}),/invalid/);
  assert.throws(()=>store.write({...published,draft_revision:122}),/invalid/);
  assert.throws(()=>store.write({...published,catalog_request_id:'bad'}),/invalid/);
  assert.throws(()=>store.write({...published,publication_number:0}),/invalid/);
  store.clear(record.path);
  assert.equal(store.read(),null);
});

test('media recovery store keeps multiple pending uploads independent and clears only the selected path',()=>{
  const storage=memoryStorage();
  const store=media.createRecoveryStore(storage,'pending-media',USER_ID);
  const first={
    version:1,user_id:USER_ID,kind:'products',entity_id:ENTITY_ID,
    path:'products/'+ENTITY_ID+'/'+UUID+'.jpg',
    extension:'jpg',mimeType:'image/jpeg',size:4,fingerprint:'a'.repeat(64),
    action:'catalog_product_upsert',
    payload:{id:ENTITY_ID,image_current_path:'products/'+ENTITY_ID+'/'+UUID+'.jpg',image_previous_path:null,
      image_extension:'jpg',image_previous_extension:null,image_published:true},
    stage:'uploading',created_at:100
  };
  const secondId='33333333-3333-4333-8333-333333333333';
  const secondPath='products/'+secondId+'/44444444-4444-4444-8444-444444444444.webp';
  const second={
    ...first,entity_id:secondId,path:secondPath,extension:'webp',mimeType:'image/webp',
    fingerprint:'b'.repeat(64),created_at:200,
    payload:{...first.payload,id:secondId,image_current_path:secondPath,image_extension:'webp'}
  };
  store.write(first);
  store.write(second);
  assert.equal(store.readAll().length,2);
  assert.deepEqual(store.readAll().map(item=>item.path),[first.path,second.path]);
  const replacementPath='products/'+ENTITY_ID+'/55555555-5555-4555-8555-555555555555.jpg';
  assert.throws(()=>store.write({...first,path:replacementPath,payload:{...first.payload,image_current_path:replacementPath}}),/already has a pending image operation/i);
  store.clear(first.path);
  assert.deepEqual(store.readAll(),[second]);
  assert.equal(store.read().path,second.path);
  store.clear(second.path);
  assert.deepEqual(store.readAll(),[]);
  assert.equal(storage.getItem('pending-media'),null);
});

test('media recovery store reads a legacy single-object record and upgrades it when another item is added',()=>{
  const storage=memoryStorage();
  const store=media.createRecoveryStore(storage,'pending-media',USER_ID);
  const first={
    version:1,user_id:USER_ID,kind:'products',entity_id:ENTITY_ID,
    path:'products/'+ENTITY_ID+'/'+UUID+'.jpg',
    extension:'jpg',mimeType:'image/jpeg',size:4,fingerprint:'c'.repeat(64),
    action:'catalog_product_upsert',
    payload:{id:ENTITY_ID,image_current_path:'products/'+ENTITY_ID+'/'+UUID+'.jpg',image_previous_path:null,
      image_extension:'jpg',image_previous_extension:null,image_published:true},
    stage:'uploading',created_at:300
  };
  storage.setItem('pending-media',JSON.stringify(first));
  assert.deepEqual(store.readAll(),[first]);
  const secondId='66666666-6666-4666-8666-666666666666';
  const secondPath='products/'+secondId+'/77777777-7777-4777-8777-777777777777.png';
  store.write({...first,entity_id:secondId,path:secondPath,extension:'png',mimeType:'image/png',
    payload:{...first.payload,id:secondId,image_current_path:secondPath,image_extension:'png'},created_at:301});
  assert.ok(Array.isArray(JSON.parse(storage.getItem('pending-media'))));
  assert.equal(store.readAll().length,2);
});

test('failed-image cleanup tasks are user-scoped and independent from active catalog recovery',()=>{
  const session=memoryStorage(),local=memoryStorage();
  const store=media.createRecoveryStore(session,'pending-media',USER_ID,local);
  const path='products/'+ENTITY_ID+'/'+UUID+'.jpg';
  store.scheduleCleanup(path,9000);
  assert.deepEqual(store.readCleanup(),[{path,retry_at:9000}]);
  const other=media.createRecoveryStore(session,'pending-media',OTHER_USER_ID,local);
  assert.deepEqual(other.readCleanup(),[]);
  assert.throws(()=>store.scheduleCleanup('../unsafe',9000),/invalid failed-image cleanup path/i);
  store.clearCleanup(path);
  assert.deepEqual(store.readCleanup(),[]);
  assert.equal(store.readAll().length,0);
});

test('media recovery store refuses to clear a different operation',()=>{
  const storage=memoryStorage();
  const store=media.createRecoveryStore(storage,'pending-media',USER_ID);
  const record={
    version:1,user_id:USER_ID,kind:'deals',entity_id:ENTITY_ID,
    path:'deals/'+ENTITY_ID+'/'+UUID+'.png',
    extension:'png',mimeType:'image/png',size:4,fingerprint:'b'.repeat(64),
    action:'catalog_deal_upsert',payload:{id:ENTITY_ID,image_current_path:'deals/'+ENTITY_ID+'/'+UUID+'.png',image_previous_path:null},
    stage:'linking',created_at:Date.now()
  };
  store.write(record);
  assert.throws(()=>store.clear('deals/'+ENTITY_ID+'/different.png'),/different image recovery record/);
  assert.equal(store.read().path,record.path);
});

test('Primary Menu editor uses the shared secure catalog media service',async()=>{
  const source=await readFile(new URL('../apps/flame-chick-admin/primary-catalog-admin.js',import.meta.url),'utf8');
  const app=await readFile(new URL('../apps/flame-chick-admin/app.js',import.meta.url),'utf8');
  const html=await readFile(new URL('../apps/flame-chick-admin/index.html',import.meta.url),'utf8');
  assert.match(source,/mediaEditor\('products'/);
  assert.match(source,/mediaEditor\('categories'/);
  assert.match(source,/mediaEditor\('deals'/);
  assert.match(source,/write\(mediaAction\(kind\),payload\)/);
  assert.doesNotMatch(source,/resumePendingUpload|data-media-resume-upload/);
  assert.match(source,/committed_unverified/);
  assert.match(source,/getPendingMutation/);
  assert.match(source,/No Storage object was deleted/);
  assert.doesNotMatch(source,/\/rest\/v1\/|\.from\(['"]storage['"]\)/);
  assert.match(app,/catalogMediaOptions/);
  assert.match(app,/catalog-media-pending/);
  assert.equal((html.match(/catalog-media\.js/g)||[]).length,1);
  assert.equal((html.match(/primary-catalog-admin\.js/g)||[]).length,1);
  assert.equal((html.match(/catalog-v3-admin\.js/g)||[]).length,0);
  assert.ok(html.indexOf('connection-helpers.js')<html.indexOf('catalog-media.js'));
  assert.ok(html.indexOf('catalog-media.js')<html.indexOf('primary-catalog-admin.js'));
});
