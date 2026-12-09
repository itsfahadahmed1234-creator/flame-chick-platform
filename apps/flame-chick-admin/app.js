(() => {
"use strict";
const C=window.FLAME_CHICK_CONFIG, $=id=>document.getElementById(id);
const S={session:null,user:null,role:null,restaurant:null,branch:null,orders:[],products:[],variants:[],categories:[],subcategories:[],deals:[],dealComponents:[],drinkOptions:[],areas:[],settings:[],staffMembers:[],staffAudit:[],staffBranches:[],catalogRevision:0,menuWorkspace:null,menuMounted:false,catalogRecoveryUser:null,catalogMediaClient:null,catalogMediaRecoveryStore:null,catalogMediaRecoveryUser:null,catalogLastReconciliation:null,range:"today",dashboardData:null,dashboardBusy:false,dashboardMonth:new Intl.DateTimeFormat("en-CA",{timeZone:C.timezone,year:"numeric",month:"2-digit"}).format(new Date()),rushRange:"today",rushMonth:new Intl.DateTimeFormat("en-CA",{timeZone:C.timezone,year:"numeric",month:"2-digit"}).format(new Date())};
const roles=["owner","admin"], labels={new:"New",accepted:"Accepted",preparing:"Preparing",ready:"Ready",out_for_delivery:"On delivery",delivered:"Delivered",collected:"Collected",served:"Served",completed:"Completed",rejected:"Rejected",cancelled:"Cancelled"};
const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const cash=n=>new Intl.NumberFormat("en-PK",{style:"currency",currency:"PKR",maximumFractionDigits:0}).format(Number(n)||0);
const parts=d=>{let p={};new Intl.DateTimeFormat("en-CA",{timeZone:C.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d).forEach(x=>p[x.type]=x.value);return p.year+"-"+p.month+"-"+p.day;};
const hour=d=>Number(new Intl.DateTimeFormat("en-GB",{timeZone:C.timezone,hour:"2-digit",hourCycle:"h23"}).format(d));
const time=d=>new Intl.DateTimeFormat("en-PK",{timeZone:C.timezone,hour:"2-digit",minute:"2-digit"}).format(d);
const ago=d=>{let m=Math.max(0,Math.floor((Date.now()-new Date(d).getTime())/60000));return m<60?m+"m ago":Math.floor(m/60)+"h "+m%60+"m ago";};
const toast=(msg,bad)=>{let e=document.createElement("div");e.className="toast"+(bad?" error":"");e.textContent=msg;$("toastRoot").appendChild(e);setTimeout(()=>e.remove(),3500);};
const readSession=()=>{try{return JSON.parse(sessionStorage.getItem(C.sessionStorageKey)||"null");}catch{return null;}};
const saveSession=s=>{S.session=s;sessionStorage.setItem(C.sessionStorageKey,JSON.stringify(s));};
const clearSession=()=>{
 S.session=null;sessionStorage.removeItem(C.sessionStorageKey);
 S.menuWorkspace=null;S.menuMounted=false;S.catalogRecoveryUser=null;
 S.catalogMediaClient=null;S.catalogMediaRecoveryStore=null;S.catalogMediaRecoveryUser=null;
 S.catalogLastReconciliation=null;

};
const headers=()=>({apikey:C.publishableKey,...(S.session&&S.session.access_token?{Authorization:"Bearer "+S.session.access_token}:{}),"Content-Type":"application/json"});
const pendingCatalogStore=(()=>{try{return window.FlameChickAdminConnection.createPendingMutationStore(sessionStorage,C.sessionStorageKey+":catalog-pending");}catch(error){return null;}})();
const REQUEST_TIMEOUT_MS=12000;
async function fetchBounded(url,options={},timeoutMs=REQUEST_TIMEOUT_MS){
 return window.FlameChickAdminConnection.requestResponse(url,options,timeoutMs,fetch);
}
async function authPost(path,body){let r=await fetchBounded(C.supabaseUrl+"/auth/v1/"+path,{method:"POST",headers:{apikey:C.publishableKey,"Content-Type":"application/json"},body:JSON.stringify(body)});let d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.msg||d.message||d.error_description||"Authentication failed.");return d;}
const refresh=window.FlameChickAdminConnection.createSingleFlight(async()=>{
 if(!S.session||!S.session.refresh_token)throw Error("Session expired. Please sign in again.");
 const token=S.session.refresh_token;
 const x=await authPost("token?grant_type=refresh_token",{refresh_token:token});
 saveSession(Object.assign({},x,{expires_at:Date.now()+Number(x.expires_in||3600)*1000}));
});
async function getUser(){
 if(!S.session)S.session=readSession();if(!S.session||!S.session.access_token)throw Error("Please sign in.");
 if(S.session.expires_at&&Date.now()>Number(S.session.expires_at)-60000)await refresh();
 let r=await fetchBounded(C.supabaseUrl+"/auth/v1/user",{headers:headers(),cache:"no-store"});
 if(r.status===401){await refresh();r=await fetchBounded(C.supabaseUrl+"/auth/v1/user",{headers:headers(),cache:"no-store"});}
 let u=await r.json().catch(()=>({}));if(!r.ok||!u.id)throw Error("Sign-in expired. Please sign in again.");S.user=u;return u;
}
async function db(path,opt){if(S.session&&S.session.expires_at&&Date.now()>Number(S.session.expires_at)-60000)await refresh();let h=headers();if(opt&&opt.prefer)h.Prefer=opt.prefer;let r=await fetch(C.supabaseUrl+"/rest/v1/"+path,{method:opt&&opt.method||"GET",headers:h,body:opt&&opt.body?JSON.stringify(opt.body):undefined,cache:"no-store"});let raw=await r.text(),d=null;try{d=raw?JSON.parse(raw):null;}catch{d=raw;}if(!r.ok){if(r.status===401){clearSession();throw Error("Session expired. Sign in again.");}throw Error(d&&d.message||"Database request failed ("+r.status+").");}return d;}

function showAuth(show){$("authView").hidden=!show;$("appView").hidden=show;}
async function logout(){try{if(S.session)await fetch(C.supabaseUrl+"/auth/v1/logout",{method:"POST",headers:headers()});}catch{}clearSession();showAuth(true);$("loginError").textContent="";}
function tenantGate(){
 document.querySelectorAll(".page").forEach(x=>x.hidden=true);
 let g=$("tenantGate");if(!g){g=document.createElement("section");g.id="tenantGate";g.className="page";g.innerHTML='<div class="tenant-gate surface"><div class="tenant-gate-icon">!</div><span class="eyebrow">TENANT SETUP REQUIRED</span><h2 id="tenantTitle"></h2><p id="tenantText"></p><button id="tenantLogout" class="btn btn-outline">Sign out</button></div>';$("appView").querySelector(".main-area").appendChild(g);$("tenantLogout").onclick=logout;}
 $("tenantTitle").textContent="Flame Chick is not yet provisioned in this database";
 $("tenantText").textContent="Your account is authenticated, but no active Flame Chick restaurant record was found in this demo database. The Admin panel has stopped before loading or changing records. Check the Flame Chick restaurant setup and assigned staff role, then sign in again.";
 g.hidden=false;$("pageTitle").textContent="Setup required";$("crumb").textContent="SETUP";
}
async function bootstrap(){
 const u=await getUser(),context=await staffApi("GET");
 if(!context||context.ok!==true||!["admin","owner"].includes(context.actor_role))throw Error("This account does not have active Flame Chick Admin or Owner access.");
 S.user=u;S.role=context.actor_role;S.restaurant=context.restaurant||null;
 S.staffBranches=Array.isArray(context.branches)?context.branches:[];
 S.staffMembers=Array.isArray(context.staff)?context.staff:[];
 S.staffInvitations=Array.isArray(context.invitations)?context.invitations:[];
 S.staffAudit=Array.isArray(context.audit)?context.audit:[];
 S.branch=S.staffBranches.find(x=>x.is_active&&String(x.branch_code||"").toLowerCase()==="main")||S.staffBranches.find(x=>x.is_active)||null;
 $("userName").textContent=(S.staffMembers.find(m=>m.user_id===u.id)?.display_name)||u.email||"Signed-in user";
 $("userRole").textContent=staffRoleLabel(S.role);
 $("userAvatar").textContent=(u.email||"FC").slice(0,2).toUpperCase();
 $("profileBadge").textContent=(u.email||"FC").slice(0,2).toUpperCase();
 showAuth(false);
 document.querySelectorAll(".nav-item[data-page]").forEach(button=>{
  const allowed=["dashboard","staff","delivery","menu"].includes(button.dataset.page);
  button.disabled=!allowed;
  if(!allowed){button.title="This module will be enabled after its secure production API is completed.";button.setAttribute("aria-disabled","true");}
 });
 const old=$("tenantGate");if(old)old.remove();
 nav("dashboard");
}

async function staffApi(method,query,body){
 if(!S.session||!S.session.access_token)throw Error("Your session has expired. Sign in again.");
 if(S.session.expires_at&&Date.now()>Number(S.session.expires_at)-60000)await refresh();
 const send=()=>fetchBounded(C.supabaseUrl+"/functions/v1/flame-chick-staff-admin",{method,headers:{apikey:C.publishableKey,Authorization:"Bearer "+S.session.access_token,"Content-Type":"application/json"},body:method==="GET"?undefined:JSON.stringify(body||{}),cache:"no-store"});
 let response=await send();
 if(response.status===401){await refresh();response=await send();}
 if(response.status===401){clearSession();showAuth(true);throw Error("Your session expired. Sign in again.");}
 let data;
 try{data=await response.json();}
 catch(cause){const error=new Error("The Staff Admin response was not valid JSON.");error.name="HttpResponseParseError";error.cause=cause;throw error;}
 if(!response.ok){const failure=new Error(data&&data.error&&data.error.message||"Staff request failed ("+response.status+").");failure.name="HttpRequestError";failure.status=response.status;failure.code=data&&data.error&&data.error.code||null;throw failure;}
 if(!data||typeof data!=="object"||Array.isArray(data)) {const error=new Error("The Staff Admin response has an invalid shape.");error.name="HttpResponseParseError";throw error;}
 if(data.ok===false){const error=new Error(data.error&&data.error.message||"Staff request failed ("+response.status+").");error.name="CatalogCommandRejectedError";error.code=data.error&&data.error.code;throw error;}
 return data;
}
function pendingCatalogMutationForUser(){
 if(!pendingCatalogStore)throw Error("Secure persistent storage is unavailable. Catalog saves are disabled to prevent losing an uncertain request.");
 const record=pendingCatalogStore.read();
 if(record&&record.user_id!==S.user.id)throw Error("A previous catalog save belongs to another signed-in account. Sign in with that account to reconcile it; no new save will be sent.");
 return record;
}
function catalogMutationFingerprint(action,payload){return JSON.stringify({action,payload});}
async function catalogRequest(action,payload,isMutation,mutationOptions={}){
 let body,record=null;
 if(isMutation){
  const fingerprint=catalogMutationFingerprint(action,payload);
  const requestedRevision=Number.isSafeInteger(mutationOptions.expectedRevision)?mutationOptions.expectedRevision:S.catalogRevision;
  const requestedId=typeof mutationOptions.requestId==="string"&&mutationOptions.requestId?mutationOptions.requestId:null;
  record=pendingCatalogMutationForUser();
  if(record&&record.fingerprint!==fingerprint)throw Error("A previous save has an uncertain result. Retry that exact save first; do not submit different edits until it is reconciled.");
  if(record&&requestedId&&record.body.request_id!==requestedId)throw Error("A different catalog request is awaiting reconciliation. Retry that exact request before continuing.");
  if(record&&Number.isSafeInteger(mutationOptions.expectedRevision)&&record.body.expected_revision!==requestedRevision)throw Error("The pending catalog request belongs to a different draft revision. Reconcile that exact request before continuing.");
  body=record?record.body:{action,payload,expected_revision:requestedRevision,request_id:requestedId||window.FlameChickAdminConnection.createUuid()};
  if(!record){
   record={version:1,user_id:S.user.id,fingerprint,created_at:Date.now(),body};
   pendingCatalogStore.write(record);
  }
 }else body=Object.assign({action},payload||{});
 let response;
 try{
  response=isMutation
   ?await window.FlameChickAdminConnection.sendWithOneRetry((sameBody)=>staffApi("POST",null,sameBody),body)
   :await staffApi("POST",null,body);
 }catch(error){
  if(isMutation&&window.FlameChickAdminConnection.isDefinitelyRejected(error)){
   pendingCatalogStore.clear(body.request_id);
  }
  throw error;
 }
 const result=response&&response.result;
 if(isMutation){
  if(!result||typeof result!=="object"||Array.isArray(result)||result.ok!==true||
     result.request_id!==body.request_id||!Number.isSafeInteger(result.draft_revision)||result.draft_revision<0){
   const error=new Error("The catalog save response could not be verified. Its recovery record has been retained; retry the exact save to reconcile it.");
   error.name="CatalogResponseContractError";
   throw error;
  }
  pendingCatalogStore.clear(body.request_id);
 }else if(!result||typeof result!=="object"||Array.isArray(result)||result.ok===false){
  throw Error(result&&result.error&&result.error.message||"Catalog V3 request failed.");
 }
 if(Number.isSafeInteger(result.draft_revision))S.catalogRevision=Math.max(S.catalogRevision||0,result.draft_revision);
 return result;
}
async function reconcilePendingCatalogMutation(){
 const record=pendingCatalogMutationForUser();
 if(!record&&S.catalogRecoveryUser===S.user.id)return;
 if(record){
  const response=await window.FlameChickAdminConnection.sendWithOneRetry(
   sameBody=>staffApi("POST",null,sameBody),record.body);
  const result=response&&response.result;
  if(!result||typeof result!=="object"||Array.isArray(result)||result.ok!==true||
     result.request_id!==record.body.request_id||!Number.isSafeInteger(result.draft_revision)||result.draft_revision<0){
   const error=new Error("The previous catalog save response could not be verified. Its recovery record has been retained; reopen Catalog to retry reconciliation.");
   error.name="CatalogResponseContractError";
   throw error;
  }
  S.catalogLastReconciliation={action:record.body.action,payload:record.body.payload,result};
  pendingCatalogStore.clear(record.body.request_id);
  if(Number.isSafeInteger(result.draft_revision))S.catalogRevision=Math.max(S.catalogRevision||0,result.draft_revision);
  toast("A previous catalog save was safely reconciled.");
 }
 S.catalogRecoveryUser=S.user.id;
}
function catalogMediaOptions(){
 const factory=window.FlameChickAdminCatalogMedia;
 if(!factory||typeof factory.createClient!=="function"||typeof factory.createRecoveryStore!=="function")
  throw Error("The authenticated catalog image service is unavailable. Catalog image changes are disabled.");
 if(!S.catalogMediaClient){
  S.catalogMediaClient=factory.createClient({
   supabaseUrl:C.supabaseUrl,
   bucket:C.mediaBucket,
   apiKey:C.publishableKey,
   getAccessToken:async()=>{
    if(!S.session||!S.session.access_token)throw Error("Your signed-in session is unavailable. Sign in again.");
    return S.session.access_token;
   },
   refreshSession:refresh,
   requestResponse:window.FlameChickAdminConnection.requestResponse,
   createUuid:window.FlameChickAdminConnection.createUuid,
   fetchImpl:fetch,
   timeoutMs:REQUEST_TIMEOUT_MS
  });
 }
 if(!S.catalogMediaRecoveryStore||S.catalogMediaRecoveryUser!==S.user.id){
  let cleanupStorage=sessionStorage;
  try{if(window.localStorage)cleanupStorage=window.localStorage;}catch{}
  S.catalogMediaRecoveryStore=factory.createRecoveryStore(
   sessionStorage,C.sessionStorageKey+":catalog-media-pending",S.user.id,cleanupStorage
  );
  S.catalogMediaRecoveryUser=S.user.id;
 }
 return {client:S.catalogMediaClient,recoveryStore:S.catalogMediaRecoveryStore,
  userId:S.user.id,reconciliation:S.catalogLastReconciliation,
  createRequestId:()=>window.FlameChickAdminConnection.createUuid(),
  getPendingMutation:()=>{
   const pending=pendingCatalogMutationForUser();
   return pending?pending.body:null;
  }};
}
async function openMenuEditor(){
 await reconcilePendingCatalogMutation();
 const mediaOptions=catalogMediaOptions();
 const root=$("primaryCatalogRoot");
 if(!root)throw Error("Primary menu editor root is missing.");
 if(!window.FlameChickAdminPrimaryCatalog||typeof window.FlameChickAdminPrimaryCatalog.createWorkspace!=="function")
  throw Error("The primary menu editor is unavailable.");
 if(!S.menuWorkspace)S.menuWorkspace=window.FlameChickAdminPrimaryCatalog.createWorkspace();
 if(!S.menuMounted){
  await S.menuWorkspace.mount(root,catalogRequest,mediaOptions,"products");
  S.menuMounted=true;
  S.catalogLastReconciliation=null;
 }else{
  const changed=S.menuWorkspace.showPage(root,"products");
  if(changed)await S.menuWorkspace.refresh();
 }
}
function staffRoleLabel(role){return ({owner:"Owner",admin:"Admin",manager:"Manager",cashier:"Cashier",rider:"Rider"})[role]||role;}
function staffRequestId(){return window.FlameChickAdminConnection.createUuid();}
function staffBranchIds(roleKey){
 if(["admin","owner"].includes(roleKey))return [];
 const main=S.staffBranches.filter(b=>b.is_active&&String(b.branch_code||"").toLowerCase()==="main");
 if(main.length!==1||!main[0].id)throw Error("The active Main branch is not configured exactly once. Ask an administrator to check branch setup.");
 return [main[0].id];
}
function syncStaffBranchControl(){
 const global=["admin","owner"].includes($("staffRoleSelect").value);
 $("staffBranchHint").textContent=global?"Admin and Owner access applies across the whole restaurant.":"Main branch is assigned automatically. No branch selection is needed.";
 $("staffBranchLabel").textContent=global?"Branch scope: Restaurant-wide":"Branch scope: Main (automatic)";
}
function renderStaff(){
 const branches=new Map(S.staffBranches.map(b=>[b.id,b.name+(b.branch_code?" · "+b.branch_code:"")]));
 const activeMembers=S.staffMembers.filter(m=>m.is_active===true);
 const inactiveMembers=S.staffMembers.filter(m=>m.is_active!==true);
 const renderRows=(members,inactive)=>members.length?members.map(m=>{
  const global=["admin","owner"].includes(m.role_key),self=m.user_id===S.user.id;
  const scope=global?"All branches":branches.get(m.branch_id)||"Branch unavailable";
  const operational=["manager","cashier","rider"].includes(m.role_key);
  const permitted=S.role==="admin"||(S.role==="owner"&&operational);
  const canChange=!inactive&&m.is_active&&!self&&m.role_key!=="admin"&&permitted;
  const canDeactivate=!inactive&&m.is_active&&!self&&m.role_key!=="admin"&&permitted;
  const canReset=!inactive&&m.is_active&&!self&&m.role_key!=="admin"&&m.email_confirmed===true&&permitted;
  const roleChoices=S.role==="admin"?["owner","manager","cashier","rider"]:["manager","cashier","rider"];
  const roleOptions=roleChoices.map(role=>'<option value="'+role+'"'+(role===m.role_key?' selected':'')+'>'+esc(staffRoleLabel(role))+'</option>').join("");
  const roleControl=canChange?'<div class="staff-role-change"><select aria-label="New role for '+esc(m.display_name||m.email||"staff member")+'" data-staff-next-role="'+esc(m.role_id)+'">'+roleOptions+'</select><button class="action-link" data-staff-change="'+esc(m.role_id)+'">Change role</button></div>':"";
  const resetControl=canReset?'<button class="action-link" data-staff-reset="'+esc(m.role_id)+'">Reset password</button>':"";
  const deactivateControl=canDeactivate?'<button class="action-link danger-link" data-staff-deactivate="'+esc(m.role_id)+'">Deactivate</button>':"";
  const actions=inactive?'<span class="muted">Inactive</span>':self?'<span class="muted">Your own role</span>':(roleControl+resetControl+deactivateControl||'<span class="muted">Protected role</span>');
  const stateDetails=inactive
   ?[m.disabled_at?"Deactivated "+new Intl.DateTimeFormat("en-PK",{timeZone:C.timezone,dateStyle:"medium",timeStyle:"short"}).format(new Date(m.disabled_at)):"Inactive role",m.disabled_reason?"Reason: "+m.disabled_reason:""].filter(Boolean).join(" · ")
   :((m.email_confirmed?"Email confirmed":"Email not confirmed")+(m.last_sign_in_at?" · Last sign-in "+time(new Date(m.last_sign_in_at)):""));
  return '<tr><td><div class="order-code">'+esc(m.display_name||"Team member")+'</div><div class="order-name">'+esc(m.email||"No email")+'</div>'+(m.phone?'<small class="subtle-line">'+esc(m.phone)+'</small>':"")+'</td><td><span class="role-pill role-'+esc(m.role_key)+'">'+esc(staffRoleLabel(m.role_key))+'</span></td><td>'+esc(scope)+'</td><td><span class="state-text '+(inactive?"bad":"good")+'">'+(inactive?"Inactive":"Active")+'</span><small class="subtle-line">'+esc(stateDetails)+'</small></td><td class="right staff-actions">'+actions+'</td></tr>';
 }).join(""):'<tr><td colspan="5" class="empty-cell">'+(inactive?"No inactive role records.":"No active staff roles yet.")+'</td></tr>';
 const body=$("staffTable"),inactiveBody=$("inactiveStaffTable");
 if(!body)return;
 body.innerHTML=renderRows(activeMembers,false);
 if(inactiveBody)inactiveBody.innerHTML=renderRows(inactiveMembers,true);
 const inactiveToggle=$("toggleInactiveRoles"),inactivePanel=$("inactiveRolesPanel");
 if(inactiveToggle&&inactivePanel){
  inactiveToggle.hidden=inactiveMembers.length===0;
  if(!inactiveMembers.length)inactivePanel.hidden=true;
  inactiveToggle.textContent=(inactivePanel.hidden?"Show":"Hide")+" inactive roles ("+inactiveMembers.length+")";
  inactiveToggle.setAttribute("aria-expanded",String(!inactivePanel.hidden));
 }
 body.querySelectorAll("[data-staff-change]").forEach(button=>button.onclick=async()=>{
  const roleId=button.dataset.staffChange;
  const member=S.staffMembers.find(x=>x.role_id===roleId);
  const select=Array.from(body.querySelectorAll("[data-staff-next-role]")).find(x=>x.dataset.staffNextRole===roleId);
  if(!member||!select)return;
  const new_role_key=select.value;
  const reason=window.prompt("Reason for changing "+(member.display_name||member.email)+" from "+staffRoleLabel(member.role_key)+" to "+staffRoleLabel(new_role_key)+":");
  if(reason===null)return;
  if(!reason.trim()){toast("A reason is required.",true);return;}
  if(!window.confirm("Change this staff member's role? The change is recorded in the staff audit history."))return;
  button.disabled=true;select.disabled=true;
  try{
   await staffApi("POST",null,{action:"change_role",role_id:roleId,new_role_key,reason:reason.trim(),request_id:staffRequestId()});
   toast("Staff role changed and audited.");
   await loadStaff();
  }catch(error){toast(error.message,true);button.disabled=false;select.disabled=false;}
 });
 body.querySelectorAll("[data-staff-reset]").forEach(button=>button.onclick=async()=>{
  const member=S.staffMembers.find(x=>x.role_id===button.dataset.staffReset);
  if(!member||member.is_active!==true||member.email_confirmed!==true)return;
  if(!window.confirm("Generate a one-time password reset link for "+(member.display_name||member.email)+"? No email will be sent. The link will be shown once; share it only with this staff member."))return;
  button.disabled=true;
  try{
   const result=await staffApi("POST",null,{action:"generate_password_reset",role_id:member.role_id});
   if(!result||typeof result.reset_link!=="string")throw new Error("Supabase did not return a verified password reset link.");
   const resetUrl=new URL(result.reset_link);
   if(resetUrl.origin!==new URL(C.supabaseUrl).origin||resetUrl.pathname!=="/auth/v1/verify"||resetUrl.searchParams.get("type")!=="recovery"||!resetUrl.searchParams.has("token"))throw new Error("The returned reset link did not pass the browser-side verification check.");
   $("staffPasswordResetIdentity").textContent=(member.display_name||"Staff member")+" · "+member.email+" · "+staffRoleLabel(member.role_key);
   $("staffPasswordResetLink").value=result.reset_link;
   $("staffPasswordResetCopyStatus").textContent="No email sent. Give this one-time link directly to the named staff member.";
   $("staffPasswordResetDialog").showModal();
   toast("One-time password reset link generated. No email was sent.");
  }catch(error){toast(error.message,true);}
  finally{button.disabled=false;}
 });
 body.querySelectorAll("[data-staff-deactivate]").forEach(button=>button.onclick=async()=>{
  const m=S.staffMembers.find(x=>x.role_id===button.dataset.staffDeactivate);if(!m)return;
  const reason=window.prompt("Reason for deactivating "+(m.display_name||m.email)+" as "+staffRoleLabel(m.role_key)+":");
  if(reason===null)return;if(!reason.trim()){toast("A reason is required.",true);return;}
  if(!window.confirm("Deactivate this role? The account and order history will be kept. This action cannot be reversed from the Admin panel."))return;
  button.disabled=true;
  try{await staffApi("POST",null,{action:"deactivate_role",role_id:m.role_id,reason:reason.trim(),request_id:staffRequestId()});toast("Role deactivated and audited.");await loadStaff();}
  catch(e){toast(e.message,true);button.disabled=false;}
 });
 const inv=$("staffInvitations");
 if(inv){
  inv.innerHTML=S.staffInvitations.length?S.staffInvitations.map(i=>{
   const scope=["admin","owner"].includes(i.role_key)?"All branches":(i.branches||[]).map(b=>b.name).join(", ");
   const legacy=i.identity_attested_at==null;
   const stateLabel=legacy
    ?(i.status==="sent"?"Legacy email invitation sent":i.status==="pending"?"Legacy invitation pending":i.status)
    :(i.status==="sent"?"Private setup link issued":i.status==="pending"?"Preparing private setup":i.status==="failed"?"Private setup failed":i.status);
   const retry=legacy&&i.status==="failed"&&i.auth_user_id?'<button class="action-link" data-invite-retry="'+esc(i.id)+'">Retry legacy finalize</button>':"";
   const canCancel=S.role==="admin"||(S.role==="owner"&&["manager","cashier","rider"].includes(i.role_key));
   const cancel=canCancel&&["pending","sent","failed"].includes(i.status)?'<button class="action-link danger-link" data-invite-cancel="'+esc(i.id)+'">Cancel</button>':"";
   const detail=legacy
    ?'<small class="subtle-line">Created by the previous email-invitation flow. Do not reuse; cancel and recreate with private setup.</small>'
    :(i.status==="failed"
      ?'<small class="subtle-line">No setup link is available. Cancel this request and create a new one.</small>'
      :'<small class="subtle-line">No email was sent. Give the one-time setup link only to the verified staff member.</small>');
   return '<tr><td><div class="order-code">'+esc(i.display_name||i.email)+'</div><div class="order-name">'+esc(i.email)+'</div></td><td>'+esc(staffRoleLabel(i.role_key))+'</td><td>'+esc(scope||"—")+'</td><td>'+esc(stateLabel)+detail+'<small class="subtle-line">Request expires '+esc(new Date(i.expires_at).toLocaleDateString("en-PK"))+'</small></td><td class="right staff-actions">'+retry+cancel+'</td></tr>';
  }).join(""):'<tr><td colspan="5" class="empty-cell">No pending staff setup requests.</td></tr>';
  inv.querySelectorAll("[data-invite-cancel]").forEach(button=>button.onclick=async()=>{if(!confirm("Cancel this invitation?"))return;button.disabled=true;try{await staffApi("POST",null,{action:"cancel_invitation",invitation_id:button.dataset.inviteCancel});toast("Invitation cancelled.");await loadStaff();}catch(e){toast(e.message,true);button.disabled=false;}});
  inv.querySelectorAll("[data-invite-retry]").forEach(button=>button.onclick=async()=>{button.disabled=true;try{await staffApi("POST",null,{action:"retry_finalize",invitation_id:button.dataset.inviteRetry});toast("Invitation finalization recovered.");await loadStaff();}catch(e){toast(e.message,true);button.disabled=false;}});
 }
 const audit=$("staffAudit");
 if(audit)audit.innerHTML=S.staffAudit.length?S.staffAudit.slice(0,40).map(a=>{
  const person=S.staffMembers.find(x=>x.user_id===a.target_user_id);
  return '<div class="staff-audit-row"><div><b>'+esc(a.action)+'</b><span>'+esc(person?.display_name||String(a.target_user_id||"Team member").slice(0,8))+' · '+esc(a.old_role_key?staffRoleLabel(a.old_role_key)+" → ":"")+esc(staffRoleLabel(a.new_role_key||""))+'</span>'+(a.reason?'<small>'+esc(a.reason)+'</small>':"")+'</div><small>'+esc(new Intl.DateTimeFormat("en-PK",{timeZone:C.timezone,dateStyle:"medium",timeStyle:"short"}).format(new Date(a.occurred_at)))+'</small></div>';
 }).join(""):'<div class="empty-state">No staff activity recorded yet.</div>';
 $("staffPageNote").textContent="Only active roles appear in the main staff list. Inactive roles remain available in the separate list and staff activity history. Password reset links are generated privately; no emails are sent.";
}
async function loadStaff(){
 const data=await staffApi("GET");
 S.staffMembers=Array.isArray(data.staff)?data.staff:[];
 S.staffInvitations=Array.isArray(data.invitations)?data.invitations:[];
 S.staffAudit=Array.isArray(data.audit)?data.audit:[];
 S.staffBranches=Array.isArray(data.branches)?data.branches:[];
 syncStaffBranchControl();
 renderStaff();
}
function openStaffDialog(){
 const dlg=$("staffDialog"),form=$("staffForm");if(!dlg||!form)return;
 form.reset();
 $("staffDialogTitle").textContent="Add staff member";
 $("staffFullName").value="";
 $("staffEmail").value="";
 $("staffPhone").value="";
 const roleChoices=S.role==="admin"?["owner","manager","cashier","rider"]:["manager","cashier","rider"];
 $("staffRoleSelect").innerHTML=roleChoices.map(role=>'<option value="'+role+'">'+esc(staffRoleLabel(role))+'</option>').join("");
 $("staffRoleSelect").value="cashier";
 $("staffIdentityAttestation").checked=false;
 $("staffRoleSelect").disabled=false;
 $("staffEmail").readOnly=false;
 $("staffFullName").readOnly=false;
 $("staffPhone").readOnly=false;
 $("staffDialogSave").textContent="Create setup link";
 $("staffFormError").textContent="";
 dlg.dataset.mode="create";
 syncStaffBranchControl();
 dlg.showModal();
}
async function saveStaffForm(e){
 e.preventDefault();
 const btn=$("staffDialogSave");
 const display_name=$("staffFullName").value.trim();
 const email=$("staffEmail").value.trim().toLowerCase();
 const phone=$("staffPhone").value.trim();
 const role_key=$("staffRoleSelect").value;
 const reason="Identity verified in person; private setup link approved";
 let branch_ids;
 try{branch_ids=staffBranchIds(role_key);}
 catch(error){$("staffFormError").textContent=error.message;return;}
 if(!display_name||!email){$("staffFormError").textContent="Enter a name and valid email.";return;}
 if(!$("staffIdentityAttestation").checked){$("staffFormError").textContent="Verify the person's identity and confirm the exact email address before issuing the private link.";return;}
 btn.disabled=true;btn.textContent="Preparing secure link…";$("staffFormError").textContent="";
 try{
  const result=await staffApi("POST",null,{
   action:"create_staff",display_name,email,phone:phone||null,role_key,branch_ids,reason,
   identity_attested:true,request_id:staffRequestId()
  });
  if(!result||typeof result.setup_link!=="string"||!result.setup_link.startsWith("https://")){
   throw new Error("The staff account was prepared but no verifiable setup link was returned. Check Staff setup requests before retrying.");
  }
  $("staffDialog").close();
  $("staffSetupIdentity").textContent=display_name+" · "+email+" · "+staffRoleLabel(role_key);
  $("staffSetupLink").value=result.setup_link;
  $("staffSetupCopyStatus").textContent=result.expires_at
   ?"No email sent. Request expires "+new Date(result.expires_at).toLocaleString("en-PK")+"."
   :"No email sent. Hand this link directly to the verified staff member.";
  $("staffSetupDialog").showModal();
  toast("Private setup link created. No email was sent.");
  await loadStaff().catch(error=>toast("The private setup link was issued, but the staff list could not refresh: "+error.message,true));
 }catch(error){$("staffFormError").textContent=error.message;toast(error.message,true);}
 finally{btn.disabled=false;btn.textContent="Create setup link";}
}

function nav(p){
 if(S.menuMounted&&S.menuWorkspace&&!S.menuWorkspace.canSwitch(p==="menu"?"products":p)){
  toast("Save or close the current menu editor before leaving this section; unsaved changes have been preserved.",true);
  return;
 }
 document.querySelectorAll(".nav-item").forEach(x=>x.classList.toggle("active",x.dataset.page===p));
 document.querySelectorAll(".page").forEach(x=>x.hidden=x.id!=="page-"+p);
 $("pageTitle").textContent=({dashboard:"Dashboard",menu:"Menu",delivery:"Delivery areas",staff:"Staff & riders"})[p]||"Dashboard";
 $("crumb").textContent=p.toUpperCase();
 if(p==="menu")openMenuEditor().catch(e=>toast(e.message,true));
 if(p==="staff")loadStaff().catch(e=>toast(e.message,true));
 if(p==="delivery")loadDeliveryConfig().catch(e=>toast(e.message,true));
 if(p==="dashboard")loadDashboard().catch(()=>{});
}
async function deliveryConfigCommand(action,payload){
 const result=await db("rpc/flame_chick_delivery_configuration_command",{method:"POST",body:{p_action:action,p_payload:payload}});
 if(!result||result.ok!==true)throw Error("Delivery configuration could not be saved.");
 return result;
}
async function loadDeliveryConfig(){
 const result=await deliveryConfigCommand("list",{branch_id:S.branch.id});
 S.areas=Array.isArray(result.areas)?result.areas:[];
 S.deliveryDefaultFee=result.not_listed_delivery_fee==null?null:Number(result.not_listed_delivery_fee);
 renderAreas();
}
function renderDefaultDeliveryFee(){
 const input=$("defaultDeliveryFeeInput"),status=$("defaultDeliveryFeeStatus");
 if(!input)return;
 input.value=S.deliveryDefaultFee==null?"":String(S.deliveryDefaultFee);
 if(status)status.textContent=S.deliveryDefaultFee==null?"Not configured. Set a fee before taking Not Listed delivery orders.":"Current Not Listed default fee: "+cash(S.deliveryDefaultFee);
}
async function saveDefaultDeliveryFee(){
 const input=$("defaultDeliveryFeeInput"),button=$("saveDefaultDeliveryFeeButton"),value=Number(input.value);
 if(input.value.trim()===""||!Number.isFinite(value)||value<0)throw Error("Enter a valid non-negative default delivery fee.");
 if(button){button.disabled=true;button.textContent="Saving…";}
 try{await deliveryConfigCommand("default_fee_set",{branch_id:S.branch.id,delivery_fee:value});await loadDeliveryConfig();toast("Not Listed default fee saved.");}
 finally{if(button){button.disabled=false;button.textContent="Save default fee";}}
}
function renderAreaRows(areas,mode,emptyMessage){
 if(!areas.length)return '<div class="surface empty-state">'+esc(emptyMessage)+'</div>';
 return areas.map(a=>{
  const status=mode==="deleted"?"Deleted / archived":mode==="deactivated"?"Deactivated":"Active";
  const statusClass=mode==="active"?"good":"bad";
  const actions=mode==="active"
   ?'<button type="button" class="action-link" data-edit-area="'+esc(a.id)+'">Edit</button><button type="button" class="action-link" data-deactivate-area="'+esc(a.id)+'">Deactivate</button><button type="button" class="action-link danger-link" data-area-archive="'+esc(a.id)+'">Delete</button>'
   :mode==="deactivated"
    ?'<button type="button" class="action-link" data-edit-area="'+esc(a.id)+'">Edit</button><button type="button" class="action-link" data-reactivate-area="'+esc(a.id)+'">Reactivate</button><button type="button" class="action-link danger-link" data-area-archive="'+esc(a.id)+'">Delete</button>'
    :'<button type="button" class="action-link" data-edit-area="'+esc(a.id)+'">Edit</button><button type="button" class="action-link" data-area-restore="'+esc(a.id)+'">Restore</button>';
  return '<div class="area-row"><div class="deal-mark">⌁</div><div class="area-copy"><b>'+esc(a.name)+'</b><small>Order '+esc(a.sort_order)+'</small></div><div class="area-fee">'+cash(a.delivery_fee)+'</div><span class="state-text '+statusClass+'">'+status+'</span><div class="area-actions">'+actions+'</div></div>';
 }).join("");
}
function bindAreaActions(root){
 if(!root)return;
 root.querySelectorAll("[data-edit-area]").forEach(b=>b.onclick=()=>editArea(b.dataset.editArea));
 root.querySelectorAll("[data-deactivate-area]").forEach(b=>b.onclick=()=>setAreaActive(b.dataset.deactivateArea,false,b));
 root.querySelectorAll("[data-reactivate-area]").forEach(b=>b.onclick=()=>setAreaActive(b.dataset.reactivateArea,true,b));
 root.querySelectorAll("[data-area-archive]").forEach(b=>b.onclick=()=>setAreaArchived(b.dataset.areaArchive,true,b));
 root.querySelectorAll("[data-area-restore]").forEach(b=>b.onclick=()=>setAreaArchived(b.dataset.areaRestore,false,b));
}
function renderAreas(){
 const active=S.areas.filter(a=>a.is_archived!==true&&a.is_active===true);
 const deactivated=S.areas.filter(a=>a.is_archived!==true&&a.is_active!==true);
 const deleted=S.areas.filter(a=>a.is_archived===true);
 const activeList=$("areasList"),deactivatedList=$("deactivatedAreasList"),deletedList=$("deletedAreasList");
 if(activeList){activeList.innerHTML=renderAreaRows(active,"active","No active delivery areas. Add an area or reactivate one below.");bindAreaActions(activeList);}
 if(deactivatedList){deactivatedList.innerHTML=renderAreaRows(deactivated,"deactivated","No deactivated delivery areas.");bindAreaActions(deactivatedList);}
 if(deletedList){deletedList.innerHTML=renderAreaRows(deleted,"deleted","No deleted delivery areas.");bindAreaActions(deletedList);}
 const toggle=$("toggleDeletedAreas"),panel=$("deletedAreasPanel");
 if(toggle&&panel){
  toggle.hidden=deleted.length===0;
  if(!deleted.length)panel.hidden=true;
  const updateToggle=()=>{toggle.textContent=(panel.hidden?"Show":"Hide")+" deleted delivery areas ("+deleted.length+")";toggle.setAttribute("aria-expanded",String(!panel.hidden));};
  toggle.onclick=()=>{panel.hidden=!panel.hidden;updateToggle();};
  updateToggle();
 }
 renderDefaultDeliveryFee();
}

function localDayShift(day,delta){const d=new Date(String(day)+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+Number(delta||0));return d.toISOString().slice(0,10);}
function localMonthShift(month,delta){const [y,m]=String(month).split("-").map(Number),d=new Date(Date.UTC(y,m-1+Number(delta||0),1));return d.toISOString().slice(0,7);}
function karachiMidnight(day){return new Date(String(day)+"T00:00:00+05:00").toISOString();}
function dateRangeFor(choice,monthChoice){
 const today=parts(new Date()),tomorrow=localDayShift(today,1);let start=today,end=tomorrow,ps=localDayShift(today,-1),pe=today,label="Today";
 if(["7","14","30"].includes(choice)){const days=Number(choice);start=localDayShift(today,-days+1);ps=localDayShift(start,-days);pe=start;label="Last "+days+" days";}
 else if(choice==="this_month"){start=today.slice(0,8)+"01";const p=localMonthShift(today.slice(0,7),-1);ps=p+"-01";pe=start;label="This month";}
 else if(choice==="previous_month"){const p=localMonthShift(today.slice(0,7),-1),pp=localMonthShift(today.slice(0,7),-2);start=p+"-01";end=today.slice(0,8)+"01";ps=pp+"-01";pe=start;label="Previous month";}
 else if(choice==="month"){const m=monthChoice||today.slice(0,7);start=m+"-01";end=localMonthShift(m,1)+"-01";ps=localMonthShift(m,-1)+"-01";pe=start;label=new Intl.DateTimeFormat("en-PK",{month:"long",year:"numeric",timeZone:C.timezone}).format(new Date(m+"-01T12:00:00+05:00"));if(m===today.slice(0,7))end=tomorrow;}
 else if(choice==="yesterday"){start=localDayShift(today,-1);end=today;ps=localDayShift(start,-1);pe=start;label="Yesterday";}
 return{start:karachiMidnight(start),end:karachiMidnight(end),previousStart:karachiMidnight(ps),previousEnd:karachiMidnight(pe),label};
}
function currentWeekRange(){const today=parts(new Date()),d=new Date(today+"T12:00:00Z"),dow=d.getUTCDay(),offset=dow===0?6:dow-1,start=localDayShift(today,-offset),end=localDayShift(start,7),prev=localDayShift(start,-7);return{start:karachiMidnight(start),end:karachiMidnight(end),previousStart:karachiMidnight(prev),previousEnd:karachiMidnight(start)};}
async function loadDashboard(){
 if(!S.branch||S.dashboardBusy)return;S.dashboardBusy=true;
 try{
  const today=parts(new Date()),period=dateRangeFor(S.range,S.dashboardMonth),week=currentWeekRange(),rush=dateRangeFor(S.rushRange,S.rushMonth);
  const body={p_branch_id:S.branch.id,p_today_start:karachiMidnight(today),p_today_end:karachiMidnight(localDayShift(today,1)),p_period_start:period.start,p_period_end:period.end,p_previous_period_start:period.previousStart,p_previous_period_end:period.previousEnd,p_week_start:week.start,p_week_end:week.end,p_previous_week_start:week.previousStart,p_previous_week_end:week.previousEnd,p_rush_start:rush.start,p_rush_end:rush.end,p_include_period_history:S.range!=="today"};
  const response=await staffApi("POST",null,{action:"dashboard_summary",payload:body});if(!response||response.ok!==true||!response.dashboard)throw Error("Dashboard response was incomplete.");S.dashboardData=response.dashboard;renderDashboard();
 }catch(e){if($("dashboardUpdated"))$("dashboardUpdated").textContent="Could not refresh";if(!S.dashboardData)toast("Dashboard: "+e.message,true);}
 finally{S.dashboardBusy=false;}
}
function percentChange(c,p){c=Number(c)||0;p=Number(p)||0;if(!p)return c?"+100%":"0%";const v=(c-p)/Math.abs(p)*100;return(v>0?"+":"")+v.toFixed(1)+"%";}
function fulfilmentLabel(v){return({delivery:"Delivery",pickup:"Takeaway",takeaway:"Takeaway",dine_in:"Dine-in","dine-in":"Dine-in"})[v]||String(v||"Other");}
function renderDashboard(){
 const d=S.dashboardData;if(!d)return;const t=d.today||{},p=d.period||{},pp=d.previous_period||{},w=d.week||{},pw=d.previous_week||{},hasHistory=!!(d.week&&d.previous_week),set=(id,v)=>{const el=$(id);if(el)el.textContent=v;},num=(o,k)=>Number(o&&o[k])||0,fmt=new Intl.DateTimeFormat("en-PK",{timeZone:C.timezone,hour:"numeric",minute:"2-digit"});
 ["weeklyHistoryHeading","weeklyHistoryMetrics","weeklyComparisonCard"].forEach(id=>{const el=$(id);if(el)el.hidden=!hasHistory;});
 set("historyLoadHint",hasHistory?"Historical summaries loaded for "+dateRangeFor(S.range,S.dashboardMonth).label+".":"Today only · choose 7, 14, 30 days or a month to load historical comparisons.");
 set("greeting","Today at "+(S.branch.name||"Flame Chick"));set("todayLabel",new Intl.DateTimeFormat("en-PK",{timeZone:C.timezone,weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(new Date())+" · "+(S.branch.name||"Main branch"));set("dashboardUpdated","Updated "+fmt.format(new Date(d.updated_at||Date.now())));
 const count=num(t,"orders");set("todayOrders",count);set("todayOrdersCaption",count+" orders today");set("todaySales",cash(t.sales));set("todayDelivery",num(t,"delivery"));set("todayDeliveryCaption",num(t,"delivery")+" of "+count+" orders");set("todayTakeaway",num(t,"takeaway"));set("todayTakeawayCaption",num(t,"takeaway")+" of "+count+" orders");set("todayDineIn",num(t,"dine_in"));set("todayDineInCaption",num(t,"dine_in")+" of "+count+" orders");
 set("statusCaption",count+" orders today");set("statusTotal",count+" ORDERS");
 const prep=num(t.status||{},"accepted")+num(t.status||{},"preparing"),sv={new:num(t.status||{},"new"),preparing:prep,ready:num(t.status||{},"ready"),out_for_delivery:num(t.status||{},"out_for_delivery"),completed:["delivered","collected","served","completed"].reduce((a,k)=>a+num(t.status||{},k),0),cancelled_rejected:num(t.status||{},"cancelled")+num(t.status||{},"rejected")},mx=Math.max(1,...Object.values(sv));
 const rows=[["new","Pending","Waiting to be accepted"],["preparing","Preparing","Being prepared in the kitchen"],["ready","Ready","Waiting for collection or dispatch"],["out_for_delivery","Out for Delivery","Dispatched to customer"],["completed","Completed","Delivered, collected or served"],["cancelled_rejected","Cancelled / rejected","Not included in order value"]];
 $("statusBreakdown").innerHTML=rows.map(([k,l,desc])=>'<div class="dashboard-status-row"><div class="dashboard-status-copy"><b>'+l+'</b><small>'+desc+'</small></div><div class="status-track"><div class="status-fill" style="width:'+(sv[k]/mx*100)+'%"></div></div><strong>'+sv[k]+'</strong></div>').join("");
 const mix=[["Delivery",num(t,"delivery")],["Takeaway",num(t,"takeaway")],["Dine-in",num(t,"dine_in")]];
 $("todayMix").innerHTML=mix.map(([l,v])=>'<div class="mix-row"><div><b>'+l+'</b><span>'+v+'</span></div><div class="mix-track"><i style="width:'+(count?v/count*100:0)+'%"></i></div><small>'+(count?Math.round(v/count*100):0)+'%</small></div>').join("");
 const range=dateRangeFor(S.range,S.dashboardMonth);set("salesRangeCaption",range.label);set("periodSales",cash(p.sales));set("periodOrders",num(p,"orders"));const days=p.daily||[];set("periodAverage",cash(days.length?days.reduce((a,x)=>a+num(x,"sales"),0)/days.length:0));
 const best=days.reduce((a,x)=>num(x,"sales")>num(a||{},"sales")?x:a,null);set("periodBestDay",best&&num(best,"sales")?new Intl.DateTimeFormat("en-PK",{timeZone:C.timezone,weekday:"short"}).format(new Date(best.day+"T12:00:00+05:00"))+" · "+cash(best.sales):"—");
 if(hasHistory){const pct=percentChange(p.sales,pp.sales);set("periodComparison",pct+" vs previous period");$("periodComparison").className="period-change "+(pct.startsWith("-")?"negative":"positive");}
 else{set("periodComparison","History not loaded");$("periodComparison").className="period-change";}
 const max=Math.max(1,...days.map(x=>num(x,"sales")));$("trendChart").innerHTML=days.map(x=>{const dt=new Date(x.day+"T12:00:00+05:00"),lab=new Intl.DateTimeFormat("en-PK",{timeZone:C.timezone,day:"numeric",month:days.length>14?"numeric":"short"}).format(dt);return'<div class="trend-col" title="'+esc(lab+" · "+cash(x.sales)+" · "+x.orders+" orders")+'"><span class="trend-value">'+(num(x,"sales")?cash(x.sales):"")+'</span><div class="trend-bar-track"><div class="trend-bar" style="height:'+Math.max(2,num(x,"sales")/max*100)+'%"></div></div><span class="trend-day">'+esc(lab)+'</span></div>';}).join("")||'<div class="empty-state">No orders in this period.</div>';
 const wk=new Date(w.start||Date.now()),we=new Date(new Date(w.end||Date.now()).getTime()-86400000);set("weekCaption",new Intl.DateTimeFormat("en-PK",{timeZone:C.timezone,day:"numeric",month:"short"}).format(wk)+" – "+new Intl.DateTimeFormat("en-PK",{timeZone:C.timezone,day:"numeric",month:"short"}).format(we));set("weekOrders",num(w,"orders"));set("weekSales",cash(w.sales));set("weekAov",cash(w.average_order_value));set("weekDelivery",num(w,"delivery"));set("weekDeliveryCaption",num(w,"delivery")+" of "+num(w,"orders"));set("weekTakeaway",num(w,"takeaway"));set("weekTakeawayCaption",num(w,"takeaway")+" of "+num(w,"orders"));set("weekDineIn",num(w,"dine_in"));set("weekDineInCaption",num(w,"dine_in")+" of "+num(w,"orders"));
 const comps=[["Sales",w.sales,pw.sales,true],["Orders",w.orders,pw.orders,false],["Avg order value",w.average_order_value,pw.average_order_value,true]];$("weekComparison").innerHTML=comps.map(([l,c,pr,m])=>'<div class="comparison-row"><span>'+l+'</span><b>'+(m?cash(c):Number(c)||0)+'</b><span class="comparison-versus">vs '+(m?cash(pr):Number(pr)||0)+'</span><strong class="'+(percentChange(c,pr).startsWith("-")?"negative":"positive")+'">'+percentChange(c,pr)+'</strong></div>').join("");
 const recent=d.recent_orders||[];$("recentOrders").innerHTML=recent.map(o=>'<tr><td><div class="order-code">'+esc(o.order_number)+'</div></td><td><div class="order-name">'+esc(o.customer_name||"Customer")+'</div></td><td>'+esc(fulfilmentLabel(o.fulfillment_type))+'</td><td><b>'+cash(o.total)+'</b></td><td><span class="status-chip '+esc(o.status)+'">'+esc(labels[o.status]||o.status)+'</span></td><td>'+esc(time(new Date(o.placed_at)))+'</td></tr>').join("")||'<tr><td colspan="6" class="empty-cell">No orders placed yet.</td></tr>';
 const latest=recent[0];$("latestOrder").innerHTML=latest?'<div class="latest-order-copy"><small>JUST PLACED</small><b>'+esc(latest.order_number)+' · '+esc(latest.customer_name||"Customer")+'</b><span>'+esc(fulfilmentLabel(latest.fulfillment_type))+' · '+esc(time(new Date(latest.placed_at)))+' ('+esc(ago(latest.placed_at))+')</span></div><div class="latest-order-side"><b>'+cash(latest.total)+'</b><span class="status-chip '+esc(latest.status)+'">'+esc(labels[latest.status]||latest.status)+'</span></div>':'<div class="empty-state">No orders yet.</div>';
 const att=d.attention_orders||[],activeCount=num(d,"attention_count");set("watchCount",activeCount);set("attentionCount",activeCount);$("watchList").innerHTML=att.map(o=>'<div class="watch-item"><div class="watch-main"><b>'+esc(o.order_number)+' · '+esc(o.customer_name||"Customer")+'</b><span>'+esc(fulfilmentLabel(o.fulfillment_type))+' · '+esc(labels[o.status]||o.status)+'</span></div><span class="watch-age">'+num(o,"age_minutes")+'m</span></div>').join("")||'<div class="empty-state">No delayed orders need attention.</div>';
 renderRushHours();
}
function renderRushHours(){
 const rows=S.dashboardData&&S.dashboardData.rush_hours||[];
 const hourLabel=h=>String(h%12||12)+(h<12?" AM":" PM");
 const max=Math.max(1,...rows.map(x=>Number(x.orders)||0));
 const sorted=rows.slice().sort((a,b)=>Number(b.orders)-Number(a.orders));
 let bestWindow={orders:0,start:11,end:16};
 for(let i=0;i<=rows.length-5;i++){
   const sum=rows.slice(i,i+5).reduce((s,x)=>s+Number(x.orders||0),0);
   if(sum>bestWindow.orders)bestWindow={orders:sum,start:Number(rows[i].hour),end:Number(rows[i+4].hour)+1};
 }
 const total=rows.reduce((s,x)=>s+Number(x.orders||0),0);
 const sales=rows.reduce((s,x)=>s+Number(x.sales||0),0);
 const busy=sorted[0],second=sorted[1];
 const captions={today:"Today",yesterday:"Yesterday","7":"Last 7 days",this_month:"This month",previous_month:"Previous month",month:S.rushMonth};
 $("rushCaption").textContent="Orders by hour · 11 AM → 12 AM · "+(captions[S.rushRange]||"Today");
 $("rushSummary").innerHTML=`
   <div><small>BUSIEST HOUR</small><b>${busy&&Number(busy.orders)?hourLabel(Number(busy.hour)):"—"}</b><span>${busy?Number(busy.orders)+" orders":"No orders yet"}</span></div>
   <div><small>SECOND BUSIEST</small><b>${second&&Number(second.orders)?hourLabel(Number(second.hour)):"—"}</b><span>${second?Number(second.orders)+" orders":"—"}</span></div>
   <div><small>TOP 5-HOUR WINDOW</small><b>${hourLabel(bestWindow.start)} – ${hourLabel(bestWindow.end%24)}</b><span>${bestWindow.orders} orders</span></div>
   <div><small>PERIOD TOTAL</small><b>${total} orders</b><span>${cash(sales)} order value</span></div>`;
 $("rushChart").innerHTML=rows.map(x=>'<div class="rush-bar-col" title="'+esc(hourLabel(Number(x.hour))+" · "+x.orders+" orders · "+cash(x.sales))+'"><span>'+Number(x.orders||0)+'</span><div class="rush-bar-track"><i style="height:'+Math.max(2,Number(x.orders||0)/max*100)+'%"></i></div><small>'+esc(hourLabel(Number(x.hour)))+'</small></div>').join("");
 $("rushFoot").textContent=total?total+" orders in selected period · hover a bar for order value.":"No orders in the selected hourly period.";
}


function openEditor(title,eyebrow,html,save,refreshAfterSave=()=>{}){
 $("editorTitle").textContent=title;$("editorEyebrow").textContent=eyebrow;$("editorBody").innerHTML=html;let dlg=$("editorDialog"),form=$("editorForm");
 form.onsubmit=async e=>{e.preventDefault();let b=$("saveEditor");b.disabled=true;b.textContent="Saving…";try{await save(new FormData(form));dlg.close();await refreshAfterSave();toast("Changes saved to Flame Chick.");}catch(err){toast(err.message,true);}finally{b.disabled=false;b.textContent="Save changes";}};
 dlg.showModal();
}
function closeEditor(){if($("editorDialog").open)$("editorDialog").close();}
function editArea(id){
 const area=S.areas.find(x=>x.id===id);
 const archived=!!(area&&area.is_archived===true);
 const activeControl='<label class="check-row"><input type="checkbox" name="active" '+(area&&area.is_active?"checked":"")+(archived?" disabled":"")+'> Accept deliveries here</label>';
 const archiveNote=archived?'<p class="muted full-field">This area is archived. Its saved Active or Deactivated status is retained until you restore it.</p>':"";
 const html='<div class="form-grid"><label>Area name<input name="name" required maxlength="120" value="'+esc(area?area.name:"")+'"></label><label>Urdu name<input name="name_ur" dir="rtl" value="'+esc(area?area.name_ur||"": "")+'"></label><label>Delivery fee (PKR)<input name="fee" type="number" min="0" step="0.01" required value="'+(area?area.delivery_fee:0)+'"></label><label>Sort order<input name="sort" type="number" min="0" value="'+(area?area.sort_order:0)+'"></label>'+activeControl+archiveNote+'</div>';
 openEditor(area?"Edit delivery area":"Add delivery area","DELIVERY COVERAGE",html,async fd=>{
  const payload={branch_id:S.branch.id,area_id:area?area.id:null,name:String(fd.get("name")||"").trim(),name_ur:String(fd.get("name_ur")||"").trim()||null,delivery_fee:Number(fd.get("fee")),sort_order:Number(fd.get("sort")||0),is_active:archived?area.is_active:fd.has("active")};
  if(!payload.name||!Number.isFinite(payload.delivery_fee)||payload.delivery_fee<0)throw Error("Enter a valid area name and fee.");
  await deliveryConfigCommand("area_upsert",payload);
 },loadDeliveryConfig);
}
async function setAreaActive(id,nextActive,button){
 const area=S.areas.find(item=>item.id===id);
 if(!area||!S.branch||area.is_archived===true||area.is_active===nextActive)return;
 const prompt=nextActive
  ?'Reactivate “'+area.name+'”? It will return to Active delivery areas and become available at checkout again.'
  :'Temporarily deactivate “'+area.name+'”? It will move to the Deactivated delivery areas section and stop appearing at checkout. You can reactivate it later.';
 if(!window.confirm(prompt))return;
 const previous=button?button.textContent:"";
 if(button){button.disabled=true;button.textContent=nextActive?"Reactivating…":"Deactivating…";}
 try{
  await deliveryConfigCommand("area_upsert",{branch_id:S.branch.id,area_id:area.id,name:area.name,name_ur:area.name_ur||null,delivery_fee:Number(area.delivery_fee),sort_order:Number(area.sort_order)||0,is_active:nextActive});
  try{await loadDeliveryConfig();toast(nextActive?"Delivery area reactivated.":"Delivery area deactivated.");}
  catch(error){toast("The area status was saved, but the list could not refresh. Reopen Delivery areas to verify.",true);}
 }catch(error){toast(error.message,true);}
 finally{if(button){button.disabled=false;button.textContent=previous;}}
}
async function setAreaArchived(id,archived,button){
 const area=S.areas.find(item=>item.id===id);
 if(!area||!S.branch||area.is_archived===archived)return;
 const prompt=archived
  ?'Move “'+area.name+'” to Deleted delivery areas? This is a reversible archive, not permanent deletion. The area will be hidden from checkout, and its record and historical order links will be preserved.'
  :'Restore “'+area.name+'” from Deleted delivery areas? It will return to Active or Deactivated delivery areas according to its saved delivery-acceptance setting.';
 if(!window.confirm(prompt))return;
 const previous=button?button.textContent:"";
 if(button){button.disabled=true;button.textContent=archived?"Archiving…":"Restoring…";}
 try{
  await deliveryConfigCommand("area_archive_set",{branch_id:S.branch.id,area_id:area.id,is_archived:archived});
  try{await loadDeliveryConfig();toast(archived?"Delivery area moved to Deleted delivery areas.":"Delivery area restored.");}
  catch(error){toast("The archive status was saved, but the list could not refresh. Reopen Delivery areas to verify.",true);}
 }catch(error){toast(error.message,true);}
 finally{if(button){button.disabled=false;button.textContent=previous;}}
}

function clearStaffSetupDialog(){
 const link=$("staffSetupLink");
 if(link)link.value="";
 const identity=$("staffSetupIdentity"),status=$("staffSetupCopyStatus");
 if(identity)identity.textContent="";
 if(status)status.textContent="";
}
function closeStaffSetupDialog(){
 const dialog=$("staffSetupDialog");
 if(dialog&&dialog.open)dialog.close();
}
async function copyStaffSetupLink(){
 const link=$("staffSetupLink"),status=$("staffSetupCopyStatus"),button=$("staffSetupCopyButton");
 if(!link||!link.value)return;
 button.disabled=true;
 try{
  if(navigator.clipboard&&window.isSecureContext){
   await navigator.clipboard.writeText(link.value);
   status.textContent="Copied. Share it privately with the named staff member only.";
  }else{
   link.focus();link.select();
   status.textContent="Link selected. Press Ctrl+C to copy, then share it privately with the named staff member only.";
  }
 }catch(error){
  link.focus();link.select();
  status.textContent="Link selected. Press Ctrl+C to copy, then share it privately with the named staff member only.";
 }finally{button.disabled=false;}
}

function clearStaffPasswordResetDialog(){
 const link=$("staffPasswordResetLink");
 if(link)link.value="";
 const identity=$("staffPasswordResetIdentity"),status=$("staffPasswordResetCopyStatus");
 if(identity)identity.textContent="";
 if(status)status.textContent="";
}
function closeStaffPasswordResetDialog(){
 const dialog=$("staffPasswordResetDialog");
 if(dialog&&dialog.open)dialog.close();
}
async function copyStaffPasswordResetLink(){
 const link=$("staffPasswordResetLink"),status=$("staffPasswordResetCopyStatus"),button=$("staffPasswordResetCopyButton");
 if(!link||!link.value)return;
 button.disabled=true;
 try{
  if(navigator.clipboard&&window.isSecureContext){
   await navigator.clipboard.writeText(link.value);
   status.textContent="Copied. Share this link privately with the named staff member only.";
  }else{
   link.focus();link.select();
   status.textContent="Link selected. Press Ctrl+C to copy, then share it privately with the named staff member only.";
  }
 }catch(error){
  link.focus();link.select();
  status.textContent="Link selected. Press Ctrl+C to copy, then share it privately with the named staff member only.";
 }finally{button.disabled=false;}
}

function wire(){
 $("loginForm").onsubmit=async e=>{e.preventDefault();let b=$("loginButton");b.disabled=true;b.textContent="Signing in…";$("loginError").textContent="";try{let s=await authPost("token?grant_type=password",{email:$("email").value.trim(),password:$("password").value});saveSession(Object.assign({},s,{expires_at:Date.now()+Number(s.expires_in||3600)*1000}));await bootstrap();}catch(err){$("loginError").textContent=err.message;clearSession();showAuth(true);}finally{b.disabled=false;b.innerHTML='Sign in <span>→</span>';};};
 $("logoutButton").onclick=logout;
 document.querySelectorAll(".nav-item").forEach(b=>b.onclick=()=>nav(b.dataset.page));
 $("refreshButton").onclick=async()=>{let b=$("refreshButton");b.disabled=true;try{await loadStaff();toast("Staff records refreshed.");}catch(e){toast(e.message,true);}finally{b.disabled=false;}};
 $("rangeSwitch").querySelectorAll("button").forEach(b=>b.onclick=()=>{S.range=b.dataset.range;$("rangeSwitch").querySelectorAll("button").forEach(x=>x.classList.toggle("selected",x===b));const m=$("dashboardMonth");m.hidden=S.range!=="month";if(S.range==="month")m.value=S.dashboardMonth;loadDashboard().catch(()=>{});});
  $("dashboardMonth").onchange=()=>{S.dashboardMonth=$("dashboardMonth").value||S.dashboardMonth;loadDashboard().catch(()=>{});};
  $("rushRangeSwitch").querySelectorAll("button").forEach(b=>b.onclick=()=>{S.rushRange=b.dataset.rush;$("rushRangeSwitch").querySelectorAll("button").forEach(x=>x.classList.toggle("selected",x===b));const m=$("rushMonth");m.hidden=S.rushRange!=="month";if(S.rushRange==="month")m.value=S.rushMonth;loadDashboard().catch(()=>{});});
  $("rushMonth").onchange=()=>{S.rushMonth=$("rushMonth").value||S.rushMonth;loadDashboard().catch(()=>{});};
 $("addAreaButton").onclick=()=>editArea(null);
 $("saveDefaultDeliveryFeeButton").onclick=()=>saveDefaultDeliveryFee().catch(err=>toast(err.message,true));
 $("inviteStaffButton").onclick=()=>openStaffDialog();
 $("staffForm").onsubmit=e=>saveStaffForm(e);$("staffRoleSelect").onchange=syncStaffBranchControl;
 $("staffDialogClose").onclick=()=>$("staffDialog").close();
 $("staffDialogCancel").onclick=()=>$("staffDialog").close();
 $("staffSetupClose").onclick=closeStaffSetupDialog;
 $("staffSetupCloseSecondary").onclick=closeStaffSetupDialog;
 $("staffSetupCopyButton").onclick=()=>copyStaffSetupLink();
 $("staffSetupDialog").addEventListener("close",clearStaffSetupDialog);
 $("toggleInactiveRoles").onclick=()=>{
  const panel=$("inactiveRolesPanel"),button=$("toggleInactiveRoles");
  panel.hidden=!panel.hidden;
  button.setAttribute("aria-expanded",String(!panel.hidden));
  button.textContent=(panel.hidden?"Show":"Hide")+" inactive roles ("+S.staffMembers.filter(m=>m.is_active!==true).length+")";
 };
 $("staffPasswordResetClose").onclick=closeStaffPasswordResetDialog;
 $("staffPasswordResetCloseSecondary").onclick=closeStaffPasswordResetDialog;
 $("staffPasswordResetCopyButton").onclick=()=>copyStaffPasswordResetLink();
 $("staffPasswordResetDialog").addEventListener("close",clearStaffPasswordResetDialog);

 $("closeEditor").onclick=()=>{if($("editorDialog").open)$("editorDialog").close();};$("cancelEditor").onclick=()=>{if($("editorDialog").open)$("editorDialog").close();};
}
async function init(){wire();let saved=readSession();if(saved&&saved.access_token){saveSession(saved);showAuth(false);try{await bootstrap();}catch(e){clearSession();showAuth(true);$("loginError").textContent=e.message;}}else showAuth(true);}
init();
})();