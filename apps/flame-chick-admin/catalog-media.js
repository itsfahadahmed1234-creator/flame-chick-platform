/* Authenticated Admin catalog media client. Storage RLS is the authorization boundary. */
(function(root,factory){
  "use strict";
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  if(root)root.FlameChickAdminCatalogMedia=api;
})(typeof window!=="undefined"?window:typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";

  const MAX_BYTES=5*1024*1024;
  const TYPES=Object.freeze({
    "image/jpeg":{extension:"jpg",signature:"jpeg"},
    "image/png":{extension:"png",signature:"png"},
    "image/webp":{extension:"webp",signature:"webp"}
  });
  const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const CATALOG_KIND_RE=/^(products|categories|deals)$/;

  function fail(message,name="MediaStorageError",details={}){
    const error=new Error(message);
    error.name=name;
    Object.assign(error,details);
    return error;
  }
  function encodePath(path){
    return String(path).split("/").map(segment=>encodeURIComponent(segment)).join("/");
  }
  function isManagedPath(path){
    return typeof path==="string"&&/^(products|categories|deals)\/[0-9a-f-]{36}\/[A-Za-z0-9][A-Za-z0-9._-]{0,180}\.(jpg|jpeg|png|webp)$/i.test(path);
  }
  function isTarget(kind,id){
    return CATALOG_KIND_RE.test(String(kind||""))&&UUID_RE.test(String(id||""));
  }
  async function fileFingerprint(file){
    const cryptoApi=typeof globalThis!=="undefined"?globalThis.crypto:null;
    if(!cryptoApi||!cryptoApi.subtle||typeof cryptoApi.subtle.digest!=="function"||typeof file.arrayBuffer!=="function")
      throw fail("Secure file fingerprinting is unavailable in this browser. Image upload is disabled.","MediaFileValidationError");
    const digest=await cryptoApi.subtle.digest("SHA-256",await file.arrayBuffer());
    return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
  }
  async function inspectImageFile(file){
    if(!file||typeof file!=="object"||!Number.isSafeInteger(file.size)||file.size<1)
      throw fail("Choose a non-empty image file.","MediaFileValidationError");
    const type=TYPES[file.type];
    if(!type)throw fail("Choose a JPG, PNG or WebP image.","MediaFileValidationError");
    if(file.size>MAX_BYTES)throw fail("Image must be 5 MB or smaller.","MediaFileValidationError");
    if(typeof file.slice!=="function")throw fail("This browser cannot verify the image file signature.","MediaFileValidationError");
    const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
    const jpeg=bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
    const png=bytes.length>=8&&bytes[0]===0x89&&bytes[1]===0x50&&bytes[2]===0x4e&&bytes[3]===0x47&&
      bytes[4]===0x0d&&bytes[5]===0x0a&&bytes[6]===0x1a&&bytes[7]===0x0a;
    const webp=bytes.length>=12&&bytes[0]===0x52&&bytes[1]===0x49&&bytes[2]===0x46&&bytes[3]===0x46&&
      bytes[8]===0x57&&bytes[9]===0x45&&bytes[10]===0x42&&bytes[11]===0x50;
    if((type.signature==="jpeg"&&!jpeg)||(type.signature==="png"&&!png)||(type.signature==="webp"&&!webp))
      throw fail("The file contents do not match the selected image type.","MediaFileValidationError");
    return {extension:type.extension,mimeType:file.type,size:file.size,fingerprint:await fileFingerprint(file)};
  }
  async function readJson(response){
    const raw=await response.text();
    let data={};
    try{data=raw?JSON.parse(raw):{};}catch{}
    return {raw,data};
  }

  function createRecoveryStore(storage,key,userId,cleanupStorage=storage){
    if(!storage||typeof storage.getItem!=="function"||typeof storage.setItem!=="function"||typeof storage.removeItem!=="function")
      throw new TypeError("A persistent media recovery store is required.");
    if(typeof key!=="string"||!key||!UUID_RE.test(String(userId||"")))
      throw new TypeError("Media recovery identity is invalid.");
    const MAX_RECORDS=10,MAX_TOTAL_BYTES=65536,CLEANUP_LIMIT=100;
    const cleanupKey=key+":failed-upload-cleanup:"+userId;
    if(!cleanupStorage||typeof cleanupStorage.getItem!=="function"||typeof cleanupStorage.setItem!=="function"||typeof cleanupStorage.removeItem!=="function")
      throw new TypeError("A persistent failed-upload cleanup store is required.");
    function validate(record){
      const actionByKind={products:"catalog_product_upsert",categories:"catalog_category_upsert",deals:"catalog_deal_upsert"};
      const previous=record&&record.payload&&record.payload.image_previous_path;
      const previousValid=previous==null||
        (isManagedPath(previous)&&previous.startsWith(record.kind+"/"+record.entity_id+"/"));
      const productFieldsValid=record&&record.kind!=="products"||
        (record&&record.payload&&record.payload.image_extension===record.extension&&
         record.payload.image_published===true&&
         record.payload.image_previous_extension===(previous?String(previous).split(".").pop().toLowerCase():null));
      if(!record||typeof record!=="object"||Array.isArray(record)||record.version!==1||
         record.user_id!==userId||!isTarget(record.kind,record.entity_id)||!isManagedPath(record.path)||
         !record.path.startsWith(record.kind+"/"+record.entity_id+"/")||
         !["uploading","uploaded","linking","committed_unverified","cleanup_required","published"].includes(record.stage)||
         record.action!==actionByKind[record.kind]||
         !record.payload||typeof record.payload!=="object"||Array.isArray(record.payload)||
         record.payload.id!==record.entity_id||record.payload.image_current_path!==record.path||
         !previousValid||!productFieldsValid||
         !Number.isSafeInteger(record.created_at)||record.created_at<0||
         !TYPES[record.mimeType]||TYPES[record.mimeType].extension!==record.extension||
         typeof record.fingerprint!=="string"||!/^[0-9a-f]{64}$/.test(record.fingerprint)||
         !Number.isSafeInteger(record.size)||record.size<1||record.size>MAX_BYTES||
         (record.draft_revision!==undefined&&(!Number.isSafeInteger(record.draft_revision)||record.draft_revision<0))||
         ((record.catalog_request_id!==undefined||record.catalog_expected_revision!==undefined)&&
          (!UUID_RE.test(String(record.catalog_request_id||""))||
           !Number.isSafeInteger(record.catalog_expected_revision)||record.catalog_expected_revision<0))||
         ((record.publish_request_id!==undefined||record.publish_expected_revision!==undefined||
           record.published_revision!==undefined||record.publication_number!==undefined)&&
          (!UUID_RE.test(String(record.publish_request_id||""))||
           !Number.isSafeInteger(record.publish_expected_revision)||record.publish_expected_revision<0||
           (record.draft_revision!==undefined&&record.publish_expected_revision!==record.draft_revision)))||
         (record.stage==="published"&&
          (record.published_revision!==record.publish_expected_revision||
           !Number.isSafeInteger(record.publication_number)||record.publication_number<1)))
        throw fail("The saved image recovery record is invalid. Keep this operation and reconcile it before retrying the same item.","MediaRecoveryRecordError");
      const encoded=JSON.stringify(record);
      if(new TextEncoder().encode(encoded).byteLength>16384)
        throw fail("The saved image recovery record exceeds its safe size limit.","MediaRecoveryRecordError");
      return record;
    }
    function readAll(){
      const raw=storage.getItem(key);
      if(raw==null)return [];
      let value;
      try{value=JSON.parse(raw);}catch{
        throw fail("The saved image recovery records cannot be read. No new image operation will be started.","MediaRecoveryRecordError");
      }
      // Backward compatibility: earlier releases stored one object rather than an array.
      const rows=Array.isArray(value)?value:(value&&typeof value==="object"?[value]:null);
      if(!rows||rows.length>MAX_RECORDS)
        throw fail("The saved image recovery list is invalid or exceeds its safe operation limit.","MediaRecoveryRecordError");
      const validated=rows.map(validate);
      const paths=new Set(),entities=new Set();
      for(const row of validated){
        if(paths.has(row.path))throw fail("The saved image recovery list contains a duplicate Storage path.","MediaRecoveryRecordError");
        paths.add(row.path);
        if(entities.has(row.kind+":"+row.entity_id))
          throw fail("This catalog item already has a pending image operation. Resolve that item before starting another image change.","MediaRecoveryRecordError");
        entities.add(row.kind+":"+row.entity_id);
      }
      return validated.sort((a,b)=>a.created_at-b.created_at);
    }
    function read(){return readAll()[0]||null;}
    function persist(records){
      const encoded=JSON.stringify(records);
      if(new TextEncoder().encode(encoded).byteLength>MAX_TOTAL_BYTES)
        throw fail("The pending image recovery list is too large. Resolve an existing operation before adding another.","MediaRecoveryRecordError");
      if(records.length)storage.setItem(key,encoded);
      else storage.removeItem(key);
      if(storage.getItem(key)!==(records.length?encoded:null))
        throw fail("Could not verify the image recovery list was saved. No new image upload was started.","MediaRecoveryRecordError");
    }
    function write(record){
      const valid=validate(record),records=readAll(),index=records.findIndex(item=>item.path===valid.path);
      const sameEntity=records.findIndex(item=>item.kind===valid.kind&&item.entity_id===valid.entity_id&&item.path!==valid.path);
      if(sameEntity>=0)
        throw fail("This catalog item already has a pending image operation. Retry or reconcile that image before replacing it again.","MediaRecoveryRecordError");
      if(index<0&&records.length>=MAX_RECORDS)
        throw fail("There are too many interrupted image uploads. Retry or reconcile one before starting another.","MediaRecoveryRecordError");
      if(index<0)records.push(valid);else records[index]=valid;
      persist(records);
      return valid;
    }
    function clear(path){
      const records=readAll(),index=records.findIndex(item=>item.path===path);
      if(index<0){
        if(records.length)throw fail("A different image recovery record is stored; it was not removed.","MediaRecoveryRecordError");
        return;
      }
      records.splice(index,1);
      persist(records);
    }
    function readCleanup(){
      const raw=cleanupStorage.getItem(cleanupKey);
      if(raw==null)return [];
      let rows;
      try{rows=JSON.parse(raw);}catch{
        throw fail("The automatic image cleanup queue cannot be read.","MediaCleanupQueueError");
      }
      if(!Array.isArray(rows)||rows.length>CLEANUP_LIMIT)
        throw fail("The automatic image cleanup queue is invalid or too large.","MediaCleanupQueueError");
      const seen=new Set();
      return rows.map(row=>{
        if(!row||typeof row!=="object"||!isManagedPath(row.path)||
           !Number.isSafeInteger(row.retry_at)||row.retry_at<0||seen.has(row.path))
          throw fail("The automatic image cleanup queue contains an invalid task.","MediaCleanupQueueError");
        seen.add(row.path);
        return {path:row.path,retry_at:row.retry_at};
      }).sort((a,b)=>a.retry_at-b.retry_at);
    }
    function persistCleanup(rows){
      const encoded=JSON.stringify(rows);
      cleanupStorage.setItem(cleanupKey,encoded);
      if(cleanupStorage.getItem(cleanupKey)!==encoded)
        throw fail("The automatic image cleanup task could not be saved.","MediaCleanupQueueError");
    }
    function scheduleCleanup(path,retryAt=Date.now()+15000){
      if(!isManagedPath(path)||!Number.isSafeInteger(retryAt)||retryAt<0)
        throw fail("Refusing to queue an invalid failed-image cleanup path.","MediaPathValidationError");
      const rows=readCleanup(),index=rows.findIndex(row=>row.path===path);
      if(index>=0)rows[index]={path,retry_at:Math.max(rows[index].retry_at,retryAt)};
      else{
        if(rows.length>=CLEANUP_LIMIT)
          throw fail("The automatic image cleanup queue is full.","MediaCleanupQueueError");
        rows.push({path,retry_at:retryAt});
      }
      persistCleanup(rows);
      return true;
    }
    function clearCleanup(path){
      if(!isManagedPath(path))throw fail("Refusing to clear an invalid failed-image cleanup path.","MediaPathValidationError");
      const rows=readCleanup(),remaining=rows.filter(row=>row.path!==path);
      if(remaining.length===rows.length)return;
      if(remaining.length)persistCleanup(remaining);
      else{
        cleanupStorage.removeItem(cleanupKey);
        if(cleanupStorage.getItem(cleanupKey)!=null)
          throw fail("The completed image cleanup task could not be cleared.","MediaCleanupQueueError");
      }
    }
    return Object.freeze({read,readAll,write,clear,readCleanup,scheduleCleanup,clearCleanup});
  }

  function createClient(options={}){
    const baseUrl=String(options.supabaseUrl||"").replace(/\/$/,"");
    const bucket=String(options.bucket||"");
    const apiKey=String(options.apiKey||"");
    const getAccessToken=options.getAccessToken;
    const refreshSession=options.refreshSession;
    const requestResponse=options.requestResponse;
    const createUuid=options.createUuid;
    const fetchImpl=options.fetchImpl||fetch;
    const timeoutMs=Number.isSafeInteger(options.timeoutMs)&&options.timeoutMs>0?options.timeoutMs:12000;
    if(!/^https:\/\//i.test(baseUrl)||!bucket||!apiKey||typeof getAccessToken!=="function"||
       typeof requestResponse!=="function"||typeof createUuid!=="function")
      throw new TypeError("Catalog media client configuration is incomplete.");

    async function send(url,requestOptions){
      async function once(){
        const token=await getAccessToken();
        if(typeof token!=="string"||!token)throw fail("Your signed-in session is unavailable. Sign in again.","MediaAuthError");
        return requestResponse(url,{
          ...requestOptions,
          headers:{apikey:apiKey,Authorization:"Bearer "+token,...(requestOptions.headers||{})},
          cache:"no-store"
        },timeoutMs,fetchImpl);
      }
      let response=await once();
      if(response.status===401){
        if(typeof refreshSession!=="function")throw fail("Your session expired. Sign in again.","MediaAuthError",{status:401});
        await refreshSession();
        response=await once();
      }
      return response;
    }
    async function info(path){
      const response=await send(baseUrl+"/storage/v1/object/info/"+encodeURIComponent(bucket)+"/"+encodePath(path),{method:"GET"});
      if(response.status===404)return null;
      const parsed=await readJson(response);
      if(!response.ok)throw fail(parsed.data.message||parsed.data.error||"Could not verify the uploaded image ("+response.status+").","MediaStorageError",{status:response.status});
      const row=parsed.data||{};
      const metadata=row.metadata&&typeof row.metadata==="object"?row.metadata:{};
      const size=Number(row.size??metadata.size??metadata.contentLength);
      const mimeType=String(row.mimetype??row.contentType??row.content_type??metadata.mimetype??"");
      if(!Number.isSafeInteger(size)||!mimeType)
        throw fail("Storage returned incomplete image metadata. The upload was not attached to the catalog.","MediaUploadUncertainError",{path,uncertain:true});
      return {size,mimeType};
    }
    async function remove(path){
      if(!isManagedPath(path))throw fail("Refusing to remove an unmanaged media path.","MediaPathValidationError");
      const response=await send(baseUrl+"/storage/v1/object/"+encodeURIComponent(bucket),{
        method:"DELETE",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({prefixes:[path]})
      });
      const parsed=await readJson(response);
      if(!response.ok)throw fail(parsed.data.message||parsed.data.error||"Uploaded image cleanup failed ("+response.status+").","MediaStorageError",{status:response.status,path});
      return true;
    }
    async function prepareUpload(kind,id,file){
      if(!isTarget(kind,id))throw fail("The selected catalog item has an invalid identity.","MediaPathValidationError");
      const inspected=await inspectImageFile(file);
      const fileId=createUuid();
      if(!UUID_RE.test(String(fileId||"")))throw fail("Secure image identifiers are unavailable.","MediaPathValidationError");
      const path=kind+"/"+id+"/"+fileId+"."+inspected.extension;
      return Object.freeze({kind,id,path,extension:inspected.extension,mimeType:inspected.mimeType,size:inspected.size,fingerprint:inspected.fingerprint});
    }
    async function uploadPrepared(plan,file){
      if(!plan||!isTarget(plan.kind,plan.id)||!isManagedPath(plan.path)||
         !plan.path.startsWith(plan.kind+"/"+plan.id+"/"))
        throw fail("The pending image path is invalid.","MediaPathValidationError");
      const inspected=await inspectImageFile(file);
      if(inspected.extension!==plan.extension||inspected.mimeType!==plan.mimeType||inspected.size!==plan.size||inspected.fingerprint!==plan.fingerprint)
        throw fail("The selected image no longer matches the reserved upload.","MediaFileValidationError");
      const responseUrl=baseUrl+"/storage/v1/object/"+encodeURIComponent(bucket)+"/"+encodePath(plan.path);
      try{
        let response=null,uploadFailure=null;
        try{
          response=await send(responseUrl,{
            method:"POST",
            headers:{
              "Content-Type":inspected.mimeType,
              "cache-control":"31536000",
              "x-upsert":"false"
            },
            body:file
          });
        }catch(error){uploadFailure=error;}
        if(response&&!response.ok){
          const parsed=await readJson(response);
          const status=Number(response.status);
          if(status<500&&![408,425,429].includes(status))
            throw fail(parsed.data.message||parsed.data.error||"Image upload was rejected ("+status+").","MediaStorageError",{status,path:plan.path});
          uploadFailure=fail("The Storage upload response was uncertain ("+status+").","MediaUploadUncertainError",{status,path:plan.path,uncertain:true});
        }
        let stored;
        try{stored=await info(plan.path);}
        catch(error){
          throw fail("The image upload could not be verified. It was not attached to the catalog.","MediaUploadUncertainError",{path:plan.path,uncertain:true,cause:error});
        }
        if(!stored){
          if(uploadFailure)throw fail("The image upload did not complete; no catalog metadata was changed.","MediaStorageError",{path:plan.path,cause:uploadFailure});
          throw fail("Storage did not return a verifiable image object. No catalog metadata was changed.","MediaUploadUncertainError",{path:plan.path,uncertain:true});
        }
        if(stored.size!==inspected.size||stored.mimeType!==inspected.mimeType)
          throw fail("The uploaded object did not match the original file size and MIME type.","MediaUploadValidationError",{path:plan.path});
        return {path:plan.path,extension:plan.extension,mimeType:plan.mimeType,size:plan.size,fingerprint:plan.fingerprint};
      }catch(error){
        // Each attempt owns a fresh UUID path; cleanup never touches the current
        // image or backup path stored on the catalog item.
        try{
          await remove(plan.path);
          error.cleanupAttempted=true;
          error.cleanupComplete=true;
        }catch(cleanupError){
          error.cleanupAttempted=true;
          error.cleanupComplete=false;
          error.cleanupError=cleanupError;
          error.cleanupPath=plan.path;
        }
        throw error;
      }
    }
    async function upload(kind,id,file){
      const plan=await prepareUpload(kind,id,file);
      return uploadPrepared(plan,file);
    }
    function publicUrl(path){
      if(!isManagedPath(path))return null;
      return baseUrl+"/storage/v1/object/public/"+encodeURIComponent(bucket)+"/"+encodePath(path);
    }
    return Object.freeze({upload,prepareUpload,uploadPrepared,remove,publicUrl,info});
  }

  return Object.freeze({MAX_BYTES,TYPES,isManagedPath,isTarget,inspectImageFile,createRecoveryStore,createClient});
});
