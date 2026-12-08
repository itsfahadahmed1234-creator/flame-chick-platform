// Flame Chick Staff Admin API — Batch 4.
import { getStaffSetupRedirect, getStaffPasswordResetRedirect, isAllowedRequestOrigin, isSafeInviteRedirect, isSafePasswordResetRedirect, parseStaffAdminOrigins, staffCorsHeaders } from "./origin-policy.mjs";
import { buildCatalogRpcCall } from "./catalog-actions.mjs";
import { buildDashboardRpcCall } from "./dashboard-actions.mjs";
import { staffRpcErrorMessage } from "./invitation-error-messages.mjs";
const SUPABASE_URL=(Deno.env.get("SUPABASE_URL")??"").replace(/\/+$/,"");
function readKey(jsonName:string,fallback:string[]):string{
 try{const x=JSON.parse(Deno.env.get(jsonName)??"{}");const v=x?.default;if(typeof v==="string"&&v)return Deno.env.get(v)??v;}catch{}
 for(const n of fallback){const v=Deno.env.get(n);if(v)return v;}return "";
}
const PUBLIC_KEY=readKey("SUPABASE_PUBLISHABLE_KEYS",["SUPABASE_PUBLISHABLE_KEY","SUPABASE_ANON_KEY"]);
const SECRET_KEY=readKey("SUPABASE_SECRET_KEYS",["SUPABASE_SECRET_KEY","SUPABASE_SERVICE_ROLE_KEY"]);
let ORIGINS: Set<string> = new Set();
let ORIGIN_CONFIG_VALID = false;
try {
 ORIGINS = parseStaffAdminOrigins(Deno.env.get("FLAME_CHICK_STAFF_ADMIN_ALLOWED_ORIGINS") ?? "");
 ORIGIN_CONFIG_VALID = true;
} catch {
 // Fail closed without logging the environment value.
 ORIGINS = new Set();
}
type Obj=Record<string,unknown>;
class ApiError extends Error{constructor(public code:string,public status:number,message:string){super(message);}}
const obj=(x:unknown):x is Obj=>!!x&&typeof x==="object"&&!Array.isArray(x);
function response(body:Obj,status:number,origin:string|null):Response{
 const h=new Headers(staffCorsHeaders(origin,ORIGINS));
 // Staff lists and one-time setup links must never be cached by browsers or intermediaries.
 h.set("Cache-Control","no-store");
 h.set("Pragma","no-cache");
 return new Response(JSON.stringify(body),{status,headers:h});
}
function fail(e:unknown,origin:string|null):Response{
 if(e instanceof ApiError)return response({ok:false,error:{code:e.code,message:e.message}},e.status,origin);
 return response({ok:false,error:{code:"STAFF_API_ERROR",message:"The staff request could not be completed."}},500,origin);
}
function parse(s:string):unknown{try{return JSON.parse(s);}catch{return null;}}
async function body(r:Response):Promise<unknown>{const s=await r.text();return s?parse(s):null;}
function rpcErr(x:unknown):ApiError{
 const v=obj(x)?x:{};
 const raw=String(v.message??v.details??"");
 const code=raw.split(":")[0].trim().match(/^[A-Z0-9_]{3,80}$/)?.[0]??"STAFF_COMMAND_FAILED";
 const status=/FORBIDDEN|DENIED|AUTH_REQUIRED/.test(code)?403:/NOT_FOUND/.test(code)?404:/INVALID|REQUIRED|PROTECTED|CONFLICT|EXPIRED|UNAVAILABLE|ALREADY|VALIDATION/.test(code)?400:500;
 return new ApiError(code,status,staffRpcErrorMessage(code,v.details));
}
function token(req:Request):string{const h=req.headers.get("authorization")??"";return h.startsWith("Bearer ")?h.slice(7).trim():"";}
// supabase/config.toml keeps verify_jwt=true for this function. The Edge Gateway
// validates the user JWT before the handler runs; the command RPC independently
// derives auth.uid() and checks the active Admin/Owner role. Do not make a second
// /auth/v1/user round trip here.
async function userRpc(t:string,action:string,payload:Obj={}):Promise<unknown>{
 const r=await fetch(SUPABASE_URL+"/rest/v1/rpc/flame_chick_staff_admin_command",{method:"POST",headers:{apikey:PUBLIC_KEY,Authorization:"Bearer "+t,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_payload:payload}),cache:"no-store"});
 const x=await body(r);if(!r.ok)throw rpcErr(x);return x;
}
async function catalogRpc(t:string,call:{rpc:string;args:Obj}):Promise<unknown>{
 const r=await fetch(SUPABASE_URL+"/rest/v1/rpc/"+call.rpc,{method:"POST",headers:{apikey:PUBLIC_KEY,Authorization:"Bearer "+t,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(call.args),cache:"no-store"});
 const x=await body(r);if(!r.ok)throw rpcErr(x);return x;
}
async function catalogAction(t:string,b:Obj):Promise<Obj>{
 let call:{rpc:string;args:Obj;kind:string};
 try{call=buildCatalogRpcCall(b);}catch(e){
  if(e instanceof Error&&e.name==="CatalogRequestError")throw new ApiError("CATALOG_REQUEST_INVALID",400,"The catalog request is invalid.");
  throw e;
 }
 return{ok:true,result:await catalogRpc(t,call)};
}
async function dashboardSummary(t:string,b:Obj):Promise<Obj>{
 let call:{rpc:string;args:Obj};
 try{call=buildDashboardRpcCall(b);}catch(e){
  if(e instanceof Error&&e.name==="DashboardRequestError")throw new ApiError("DASHBOARD_REQUEST_INVALID",400,"The dashboard request is invalid.");
  throw e;
 }
 const r=await fetch(SUPABASE_URL+"/rest/v1/rpc/"+call.rpc,{method:"POST",headers:{apikey:PUBLIC_KEY,Authorization:"Bearer "+t,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(call.args),cache:"no-store"});
 const x=await body(r);if(!r.ok)throw rpcErr(x);
 return{ok:true,dashboard:x};
}
async function systemRpc(action:string,payload:Obj):Promise<unknown>{
 if(!SECRET_KEY)throw new ApiError("STAFF_ADMIN_NOT_CONFIGURED",503,"Staff invitations are not configured.");
 const r=await fetch(SUPABASE_URL+"/rest/v1/rpc/flame_chick_staff_admin_system_command",{method:"POST",headers:{apikey:SECRET_KEY,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({p_action:action,p_payload:payload}),cache:"no-store"});
 const x=await body(r);if(!r.ok)throw rpcErr(x);return x;
}
async function authAdminRequest(path:string,method:"GET"|"PUT"|"POST"="GET",payload?:Obj):Promise<unknown>{
 if(!SECRET_KEY)throw new ApiError("STAFF_ADMIN_NOT_CONFIGURED",503,"Staff account administration is not configured.");
 const r=await fetch(SUPABASE_URL+path,{method,headers:{apikey:SECRET_KEY,Accept:"application/json",...(payload?{"Content-Type":"application/json"}:{})},...(payload?{body:JSON.stringify(payload)}:{}),cache:"no-store"});
 const x=await body(r);
 if(!r.ok)throw new ApiError("STAFF_AUTH_ADMIN_REQUEST_FAILED",502,"Supabase Auth could not complete the protected staff-account request.");
 return x;
}
async function findExistingAuthUser(email:string):Promise<Obj|null>{
 const target=email.trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)||target.length>254)throw new ApiError("STAFF_EMAIL_INVALID",400,"The invitation email address is invalid.");
 for(let page=1;page<=10;page++){
  const raw=await authAdminRequest("/auth/v1/admin/users?page="+page+"&per_page=1000");
  if(!obj(raw)||!Array.isArray(raw.users))throw new ApiError("STAFF_AUTH_ADMIN_RESPONSE_INVALID",502,"Supabase Auth returned an invalid user list. No email-confirmation change was made.");
  const found=raw.users.find((candidate)=>obj(candidate)&&typeof candidate.email==="string"&&candidate.email.trim().toLowerCase()===target&&candidate.deleted_at==null&&candidate.is_anonymous!==true);
  if(obj(found)&&typeof found.id==="string")return found;
  if(raw.users.length<1000)return null;
 }
 throw new ApiError("STAFF_AUTH_USER_LOOKUP_LIMIT",503,"The existing Auth account could not be located within the safe lookup limit. No email-confirmation change was made.");
}
async function attestInvitation(t:string,invitationId:string):Promise<unknown>{
 const r=await fetch(SUPABASE_URL+"/rest/v1/rpc/flame_chick_staff_attest_invitation",{
  method:"POST",
  headers:{apikey:PUBLIC_KEY,Authorization:"Bearer "+t,"Content-Type":"application/json",Accept:"application/json"},
  body:JSON.stringify({p_invitation_id:invitationId}),
  cache:"no-store"
 });
 const x=await body(r);if(!r.ok)throw rpcErr(x);return x;
}
async function changeStaffRole(t:string,b:Obj):Promise<Obj>{
 if(Object.keys(b).some(key=>!["action","role_id","new_role_key","reason","request_id"].includes(key)))
  throw new ApiError("STAFF_ROLE_CHANGE_REQUEST_INVALID",400,"The role-change request contains unsupported fields.");
 const roleId=String(b.role_id??"").trim();
 const nextRole=String(b.new_role_key??"").trim().toLowerCase();
 const reason=String(b.reason??"").trim();
 const requestId=String(b.request_id??"").trim();
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 if(!uuid.test(roleId)||!uuid.test(requestId)||!["owner","manager","cashier","rider"].includes(nextRole)||reason.length<1||reason.length>500)
  throw new ApiError("STAFF_ROLE_CHANGE_REQUEST_INVALID",400,"Choose a permitted role and provide a reason.");
 const r=await fetch(SUPABASE_URL+"/rest/v1/rpc/flame_chick_staff_change_role",{
  method:"POST",
  headers:{apikey:PUBLIC_KEY,Authorization:"Bearer "+t,"Content-Type":"application/json",Accept:"application/json"},
  body:JSON.stringify({p_role_id:roleId,p_new_role_key:nextRole,p_reason:reason,p_request_id:requestId}),
  cache:"no-store"
 });
 const x=await body(r);if(!r.ok)throw rpcErr(x);
 return{ok:true,result:x};
}
function authLinkIsSafe(actionLink:string,redirect:string,type:string,reset=false):boolean{
 try{
  const link=new URL(actionLink);
  const authOrigin=new URL(SUPABASE_URL).origin;
  const requestedRedirect=link.searchParams.get("redirect_to")||"";
  const safeRedirect=reset
   ?isSafePasswordResetRedirect(redirect,ORIGINS)
   :isSafeInviteRedirect(redirect,ORIGINS);
  return link.origin===authOrigin
   && link.pathname==="/auth/v1/verify"
   && link.searchParams.has("token")
   && link.searchParams.get("type")===type
   && requestedRedirect===redirect
   && safeRedirect;
 }catch{return false;}
}
async function confirmAttestedExistingEmail(email:string,userId:string):Promise<void>{
 const updated=await authAdminRequest(
  "/auth/v1/admin/users/"+encodeURIComponent(userId),
  "PUT",
  {email_confirm:true}
 );
 const updatedUser=obj(updated)&&obj(updated.user)?updated.user:updated;
 let verified=obj(updatedUser)
  &&updatedUser.id===userId
  &&typeof updatedUser.email==="string"
  &&updatedUser.email.trim().toLowerCase()===email
  &&typeof updatedUser.email_confirmed_at==="string"
  &&updatedUser.email_confirmed_at.length>0;
 if(!verified){
  const readBack=await findExistingAuthUser(email);
  verified=!!readBack
   &&readBack.id===userId
   &&typeof readBack.email==="string"
   &&readBack.email.trim().toLowerCase()===email
   &&typeof readBack.email_confirmed_at==="string"
   &&readBack.email_confirmed_at.length>0;
 }
 if(!verified)throw new ApiError(
  "STAFF_EMAIL_ATTESTATION_UNVERIFIED",502,
  "Supabase Auth did not confirm the exact email address after the recorded in-person identity attestation. No setup link was issued."
 );
}

async function generatePasswordReset(t:string,b:Obj):Promise<Obj>{
 if(Object.keys(b).some(key=>!["action","role_id"].includes(key)))
  throw new ApiError("STAFF_PASSWORD_RESET_REQUEST_INVALID",400,"The password reset request contains unsupported fields.");
 const roleId=String(b.role_id??"").trim();
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 if(!uuid.test(roleId))throw new ApiError("STAFF_PASSWORD_RESET_ROLE_REQUIRED",400,"Select a valid active staff role.");
 const context=await userRpc(t,"list",{});
 if(!obj(context)||!["admin","owner"].includes(String(context.actor_role))||!Array.isArray(context.staff))
  throw new ApiError("STAFF_ADMIN_FORBIDDEN",403,"Only an active Admin or Owner can request permitted staff password resets.");
 const target=context.staff.find(member=>obj(member)&&member.role_id===roleId&&member.is_active===true);
 if(!obj(target)||target.profile_active!==true)
  throw new ApiError("STAFF_PASSWORD_RESET_TARGET_NOT_ACTIVE",404,"The selected staff role is no longer active. Refresh the staff list.");
 const targetRole=String(target.role_key??"").toLowerCase();
 const operational=["manager","cashier","rider"].includes(targetRole);
 if(targetRole==="admin"||(!operational&&targetRole!=="owner")||
    (String(context.actor_role)==="owner"&&!operational))
  throw new ApiError("STAFF_PASSWORD_RESET_ROLE_FORBIDDEN",403,"Your role cannot reset the password for this staff account.");
 // Resolve the caller through Supabase Auth rather than trusting a client-supplied actor ID.
 const actorResponse=await fetch(SUPABASE_URL+"/auth/v1/user",{
  method:"GET",headers:{apikey:PUBLIC_KEY,Authorization:"Bearer "+t,Accept:"application/json"},cache:"no-store"
 });
 const actor=await body(actorResponse);
 if(!actorResponse.ok||!obj(actor)||typeof actor.id!=="string")
  throw new ApiError("STAFF_PASSWORD_RESET_ACTOR_UNVERIFIED",401,"The signed-in staff identity could not be verified.");
 const email=String(target.email??"").trim().toLowerCase();
 const userId=String(target.user_id??"").trim();
 if(!uuid.test(userId)||!email)
  throw new ApiError("STAFF_PASSWORD_RESET_TARGET_INVALID",409,"The active staff record has no verifiable Auth identity.");
 if(userId===actor.id)
  throw new ApiError("STAFF_PASSWORD_RESET_SELF_DENIED",403,"Staff members cannot generate a reset link for their own account.");
 const existing=await findExistingAuthUser(email);
 if(!existing||existing.id!==userId||typeof existing.email!=="string"||existing.email.trim().toLowerCase()!==email||existing.deleted_at!=null)
  throw new ApiError("STAFF_PASSWORD_RESET_AUTH_IDENTITY_MISMATCH",409,"The selected staff email no longer matches its active Auth account.");
 if(typeof existing.email_confirmed_at!=="string"||!existing.email_confirmed_at)
  throw new ApiError("STAFF_PASSWORD_RESET_EMAIL_UNCONFIRMED",409,"This staff account's email is not confirmed, so a recovery link cannot be issued safely.");
 const redirect=getStaffPasswordResetRedirect();
 if(!isSafePasswordResetRedirect(redirect,ORIGINS))
  throw new ApiError("STAFF_PASSWORD_RESET_REDIRECT_NOT_CONFIGURED",503,"The secure password reset destination is not configured.");
 const generated=await authAdminRequest("/auth/v1/admin/generate_link","POST",{
  type:"recovery",email,redirect_to:redirect
 });
 const responseObject=obj(generated)?generated:{};
 const properties=obj(responseObject.properties)?responseObject.properties:{};
 const generatedUser=obj(responseObject.user)?responseObject.user:{};
 const actionLink=String(properties.action_link??responseObject.action_link??"");
 const generatedUserId=typeof generatedUser.id==="string"?generatedUser.id:userId;
 if(generatedUserId!==userId||!authLinkIsSafe(actionLink,redirect,"recovery",true))
  throw new ApiError("STAFF_PASSWORD_RESET_LINK_INVALID",502,"Supabase Auth did not return a valid one-time password reset link for the selected staff account.");
 return{
  ok:true,email,display_name:String(target.display_name??""),role_key:targetRole,
  reset_link:actionLink,
  message:"No email was sent. Give the one-time recovery link privately to the selected staff member."
 };
}

async function createStaff(t:string,b:Obj):Promise<Obj>{
 if(Object.keys(b).some(key=>!["action","email","display_name","phone","role_key","branch_ids","reason","request_id","identity_attested"].includes(key)))
  throw new ApiError("STAFF_CREATE_REQUEST_INVALID",400,"The staff request contains unsupported fields.");
 const email=String(b.email??"").trim().toLowerCase();
 const name=String(b.display_name??"").trim();
 const phone=b.phone==null||String(b.phone).trim()===""?null:String(b.phone).trim();
 const role=String(b.role_key??"").trim().toLowerCase();
 const requestId=String(b.request_id??"").trim();
 const reason=String(b.reason??"Staff identity verified for private setup").trim();
 const branches=Array.isArray(b.branch_ids)?b.branch_ids:[];
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 if(!uuid.test(requestId))throw new ApiError("STAFF_REQUEST_ID_REQUIRED",400,"A valid request ID is required for safe retries.");
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)
  throw new ApiError("STAFF_EMAIL_INVALID",400,"Enter a valid email address.");
 if(!name||name.length>120)throw new ApiError("STAFF_NAME_REQUIRED",400,"Enter the staff member's name.");
 if(phone&&(phone.length<7||phone.length>32))throw new ApiError("STAFF_PHONE_INVALID",400,"Enter a valid phone number or leave it blank.");
 if(!["owner","manager","cashier","rider"].includes(role))
  throw new ApiError("STAFF_ROLE_INVALID",400,"Choose Owner, Manager, Cashier or Rider.");
 if(b.identity_attested!==true)
  throw new ApiError("STAFF_IDENTITY_ATTESTATION_REQUIRED",400,"Confirm that you have verified the intended staff member in person and will give them the setup link privately.");
 if(!SECRET_KEY)throw new ApiError("STAFF_ADMIN_NOT_CONFIGURED",503,"Staff account setup is not configured.");

 let redirect:string;
 try{redirect=getStaffSetupRedirect(role);}catch{
  throw new ApiError("STAFF_ROLE_INVALID",400,"Choose a supported staff setup role.");
 }
 if(!isSafeInviteRedirect(redirect,ORIGINS))
  throw new ApiError("STAFF_SETUP_REDIRECT_NOT_CONFIGURED",503,"The secure setup destination is not configured.");

 const context=await userRpc(t,"list",{});
 if(!obj(context)||!["admin","owner"].includes(String(context.actor_role))||!Array.isArray(context.staff))
  throw new ApiError("STAFF_ADMIN_FORBIDDEN",403,"Only an active Admin or Owner can create permitted staff accounts.");
 if(String(context.actor_role)==="owner"&&!["manager","cashier","rider"].includes(role))
  throw new ApiError("STAFF_OWNER_OPERATIONAL_ROLES_ONLY",403,"Owners can create Managers, Cashiers and Riders only.");
 if(role==="owner"&&String(context.actor_role)!=="admin")
  throw new ApiError("STAFF_OWNER_CREATION_ADMIN_ONLY",403,"Only the Admin can create an Owner.");

 const existingStaff=context.staff.find((member)=>obj(member)
  &&typeof member.email==="string"
  &&member.email.trim().toLowerCase()===email
  &&member.is_active===true);
 if(existingStaff)
  throw new ApiError("STAFF_ACCOUNT_ALREADY_ACTIVE",409,"This email already has active Flame Chick staff access. Use Change role on the existing staff record.");

 const begun=await userRpc(t,"begin_invitation",{
  email,display_name:name,phone,role_key:role,branch_ids:branches,request_id:requestId,
  reason:reason||"Staff identity verified for private setup"
 });
 if(!obj(begun)||typeof begun.invitation_id!=="string")
  throw new ApiError("STAFF_INVITATION_CREATE_FAILED",500,"The staff setup could not be prepared.");
 const invitationId=begun.invitation_id;
 if(String(begun.status??"")==="accepted")
  return{ok:true,invitation_id:invitationId,status:"accepted",already_active:true};

 // Persist the operator's explicit identity attestation before any Auth identity
 // or setup token is created. This action is tied to the authenticated issuer.
 await attestInvitation(t,invitationId);

 const existing=await findExistingAuthUser(email);
 const existingUserId=existing&&typeof existing.id==="string"?existing.id:null;
 // Only the email-specific confirmation timestamp authorizes the recovery path.
 // A phone confirmation must never be treated as proof of email ownership.
 const emailConfirmed=!!existing
  &&typeof existing.email_confirmed_at==="string"
  &&existing.email_confirmed_at.length>0;
 // The operator attestation is recorded before this point. For an existing
 // unconfirmed identity, verify that exact Auth user and explicitly confirm only
 // after the Admin/Owner has attested in-person email access. This does not send
 // a confirmation email. A brand-new identity is created only by the invite link.
 if(existing&&!emailConfirmed){
  try{
   await confirmAttestedExistingEmail(email,existingUserId!);
  }catch(error){
   try{
    await systemRpc("fail_invitation",{
     invitation_id:invitationId,
     auth_user_id:existingUserId!,
     failure_code:"AUTH_FINALIZATION_FAILED"
    });
   }catch{}
   throw error;
  }
 }
 const linkType=existing?"recovery":"invite";
 let generated:unknown;
 try{
  generated=await authAdminRequest("/auth/v1/admin/generate_link","POST",{
   type:linkType,
   email,
   data:{display_name:name,...(phone?{phone}:{})},
   redirect_to:redirect
  });
 }catch(error){
  let recoveredId:string|null=existingUserId;
  try{
   const recovered=await findExistingAuthUser(email);
   if(recovered&&typeof recovered.id==="string")recoveredId=recovered.id;
  }catch{}
  try{
   await systemRpc("fail_invitation",{
    invitation_id:invitationId,
    ...(recoveredId?{auth_user_id:recoveredId}:{}),
    failure_code:recoveredId?"AUTH_FINALIZATION_FAILED":"AUTH_PROVIDER_ERROR"
   });
  }catch{}
  throw error;
 }

 const generatedObject=obj(generated)?generated:{};
 const properties=obj(generatedObject.properties)?generatedObject.properties:{};
 const actionLink=String(properties.action_link??generatedObject.action_link??"");
 const generatedUser=obj(generatedObject.user)?generatedObject.user:{};
 const generatedUserId=typeof generatedUser.id==="string"?generatedUser.id:existingUserId;
 if(!generatedUserId||!authLinkIsSafe(actionLink,redirect,linkType)){
  let recoveredId=generatedUserId;
  try{
   const recovered=await findExistingAuthUser(email);
   if(recovered&&typeof recovered.id==="string")recoveredId=recovered.id;
  }catch{}
  try{
   await systemRpc("fail_invitation",{
    invitation_id:invitationId,
    ...(recoveredId?{auth_user_id:recoveredId}:{}),
    failure_code:recoveredId?"AUTH_FINALIZATION_FAILED":"AUTH_PROVIDER_ERROR"
   });
  }catch{}
  throw new ApiError("STAFF_SETUP_LINK_INVALID",502,"Supabase Auth did not return a valid one-time setup link. No link was displayed; retry from Staff & Riders.");
 }

 try{
  await systemRpc("complete_invitation",{invitation_id:invitationId,auth_user_id:generatedUserId});
 }catch{
  try{
   await systemRpc("fail_invitation",{
    invitation_id:invitationId,
    auth_user_id:generatedUserId,
    failure_code:"AUTH_FINALIZATION_FAILED"
   });
  }catch{}
  throw new ApiError("STAFF_SETUP_FINALIZATION_PENDING",503,"The Auth identity exists, but staff setup is not finalized. Retry from Staff & Riders before sharing any link.");
 }

 return{
  ok:true,
  invitation_id:invitationId,
  status:"setup_ready",
  email,
  display_name:name,
  role_key:role,
  setup_link:actionLink,
  setup_link_type:linkType,
  expires_at:obj(begun)&&typeof begun.expires_at==="string"?begun.expires_at:null,
  message:"No email was sent. Give this one-time link privately to the verified staff member."
};
}
async function post(req:Request,t:string,origin:string|null):Promise<Obj>{
 const raw=await req.text();const rawBytes=new TextEncoder().encode(raw).byteLength;
 if(rawBytes>262144)throw new ApiError("REQUEST_TOO_LARGE",413,"The request is too large.");
 const b=parse(raw);if(!obj(b))throw new ApiError("INVALID_JSON",400,"A valid JSON object is required.");
 const a=String(b.action??"").trim().toLowerCase();
 if(a.startsWith("catalog_"))return await catalogAction(t,b);
 if(rawBytes>16000)throw new ApiError("REQUEST_TOO_LARGE",413,"The staff request is too large.");
 if(a==="dashboard_summary")return await dashboardSummary(t,b);
 if(a==="invite"||a==="create_staff")return await createStaff(t,b);
 if(a==="confirm_existing_email")throw new ApiError("STAFF_LEGACY_EMAIL_CONFIRMATION_DISABLED",409,"Manual email confirmation is disabled. Use the private one-time setup flow.");
 if(a==="change_role")return await changeStaffRole(t,b);
 if(a==="generate_password_reset")return await generatePasswordReset(t,b);
 if(a==="accept_invitation")return{ok:true,result:await userRpc(t,a,{})};
 if(a==="retry_finalize"){
  const id=String(b.invitation_id??"");const pending=await userRpc(t,a,{invitation_id:id});
  if(!obj(pending)||typeof pending.auth_user_id!=="string"){if(obj(pending)&&pending.already_finalized===true)return{ok:true,result:pending};throw new ApiError("STAFF_FINALIZE_NOT_AVAILABLE",400,"This invitation is not ready for finalization.");}
  return{ok:true,result:await systemRpc("complete_invitation",{invitation_id:id,auth_user_id:pending.auth_user_id})};
 }
 if(["assign_role","deactivate_role","cancel_invitation"].includes(a)){const p:Obj={...b};delete p.action;return{ok:true,result:await userRpc(t,a,p)};}
 throw new ApiError("STAFF_ACTION_INVALID",400,"Choose a supported Staff Admin action.");
}
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin");
 if(!isAllowedRequestOrigin(origin,ORIGINS))return response({ok:false,error:{code:"ORIGIN_NOT_ALLOWED",message:"This application origin is not allowed."}},403,null);
 if(req.method==="OPTIONS"){if(!origin||!ORIGINS.has(origin))return response({ok:false,error:{code:"ORIGIN_NOT_ALLOWED",message:"This origin is not allowed."}},403,null);return response({ok:true},200,origin);}
 try{
  if(!ORIGIN_CONFIG_VALID)throw new ApiError("STAFF_ADMIN_ORIGIN_NOT_CONFIGURED",503,"Staff Admin origin settings are not configured safely.");
  if(!SUPABASE_URL||!PUBLIC_KEY)throw new ApiError("STAFF_ADMIN_NOT_CONFIGURED",503,"Staff Admin is not configured.");
  if(req.method!=="GET"&&req.method!=="POST")throw new ApiError("METHOD_NOT_ALLOWED",405,"Use GET or POST.");
  const t=token(req);if(!t)throw new ApiError("STAFF_AUTH_REQUIRED",401,"Sign in with your Flame Chick staff account.");
  if(req.method==="GET"){const x=await userRpc(t,"list",{});return response(obj(x)?x:{ok:true,result:x},200,origin);}
  return response(await post(req,t,origin),200,origin);
 }catch(e){return fail(e,origin);}
});
