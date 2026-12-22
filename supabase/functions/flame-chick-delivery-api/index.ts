import { send as sendWebPush, vapidPublicKey } from "jsr:@daaku/webpush@0.2.0";
// Flame Chick delivery dispatch API v1.
// Separate function for Flame Chick rider dispatch and delivery lifecycle.
// All writes go through service-role-only public.flame_chick_manage_delivery(jsonb).
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const staffProjectionCache=new Map<string,{expiresAt:number;value:{restaurantId:string;roleRows:Record<string,unknown>[];branches:Record<string,unknown>[]}}>();
const deliveryExpirySweepByBranch=new Map<string,number>();
const deliveryExpirySweepInFlight=new Map<string,ReturnType<typeof callServiceRpc>>();

function readKeyMap(name: string): Record<string, string> {
  const raw = Deno.env.get(name);
  if (!raw) return {};
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

const PUBLISHABLE_KEY_MAP = readKeyMap("SUPABASE_PUBLISHABLE_KEYS");
const SECRET_KEY_MAP = readKeyMap("SUPABASE_SECRET_KEYS");
const PUBLIC_KEYS = [
  "sb_publishable_89MQIj_drF15IrF05ZLt0w_txUjPMxy",
  ...Object.values(PUBLISHABLE_KEY_MAP),
  Deno.env.get("SUPABASE_ANON_KEY") ?? "",
].map(String).filter(Boolean);
const SERVICE_KEY = String(
  SECRET_KEY_MAP.default ??
  Object.values(SECRET_KEY_MAP)[0] ??
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
  ""
);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "apikey, authorization, x-client-info, content-type",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
};

function response(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

async function verifyStaffUser(token: string, apiKey: string): Promise<{ id: string } | null> {
  if (!token || !apiKey || !SUPABASE_URL) return null;
  const res = await fetch(SUPABASE_URL + "/auth/v1/user", {
    method: "GET",
    headers: { apikey: apiKey, Authorization: "Bearer " + token, Accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) return null;
  const user = await res.json();
  return isObject(user) && typeof user.id === "string" ? { id: user.id } : null;
}

async function readAsService(path: string) {
  const res = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    method: "GET",
    headers: { apikey: SERVICE_KEY, Authorization: "Bearer " + SERVICE_KEY, Accept: "application/json" },
    cache: "no-store",
  });
  const raw = await res.text();
  let data: unknown;
  try { data = raw ? JSON.parse(raw) : []; } catch { data = []; }
  if (!res.ok) {
    const err = isObject(data) ? data : {};
    return {
      ok: false as const,
      status: res.status === 401 ? 401 : res.status === 403 ? 403 : 500,
      body: {
        ok: false,
        error: {
          code: res.status === 401 ? "SESSION_EXPIRED" : res.status === 403 ? "DELIVERY_ACCESS_DENIED" : "DELIVERY_READ_FAILED",
          message: String(err.message ?? "Unable to read Flame Chick delivery data."),
        },
      },
    };
  }
  return { ok: true as const, data };
}

async function setRiderPresence(userId: string, branchId: string, online: boolean, updatePreference = false) {
  const now = new Date().toISOString();
  const taskQuery = new URLSearchParams();
  taskQuery.set("select", "id,delivery_assignments!inner(id,status,rider_user_id,is_current)");
  taskQuery.set("branch_id", "eq." + branchId);
  taskQuery.set("delivery_assignments.rider_user_id", "eq." + userId);
  taskQuery.set("delivery_assignments.is_current", "eq.true");
  taskQuery.set("delivery_assignments.status", "in.(accepted,out_for_delivery,failed)");
  taskQuery.set("status", "in.(accepted,out_for_delivery,failed)");
  taskQuery.set("return_confirmed_at", "is.null");
  taskQuery.set("limit", "1");
  // These read-only inputs are independent; fetch them concurrently and keep
  // the same fail-closed checks and existing update semantics.
  const [activeTasks,profileBefore] = await Promise.all([
    readAsService("delivery_tasks?" + taskQuery.toString()),
    readAsService("rider_profiles?select=accepting_jobs&user_id=eq." + userId + "&branch_id=eq." + branchId + "&is_active=eq.true&limit=1"),
  ]);
  if (!activeTasks.ok) return { ok:false as const, status:activeTasks.status, message:"Could not verify your active delivery." };
  const busy = Array.isArray(activeTasks.data) && activeTasks.data.length > 0;
  if (!profileBefore.ok || !Array.isArray(profileBefore.data) || profileBefore.data.length !== 1) return { ok:false as const, status:409, message:"Your active rider profile was not found for this branch." };
  const acceptingJobs = updatePreference ? online : profileBefore.data[0].accepting_jobs !== false;
  const availability = busy ? "busy" : online && acceptingJobs ? "available" : "offline";
  const profileQuery = new URLSearchParams();
  profileQuery.set("user_id", "eq." + userId);
  profileQuery.set("branch_id", "eq." + branchId);
  profileQuery.set("is_active", "eq.true");
  profileQuery.set("availability_status", "neq.suspended");
  const update = await fetch(SUPABASE_URL + "/rest/v1/rider_profiles?" + profileQuery.toString(), {
    method: "PATCH",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: "Bearer " + SERVICE_KEY,
      "Content-Type": "application/json",
      Accept: "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify({ availability_status:availability, accepting_jobs:acceptingJobs, last_seen_at:now, updated_at:now }),
    cache: "no-store",
  });
  const raw = await update.text();
  let data: unknown = [];
  try { data = raw ? JSON.parse(raw) : []; } catch { data = []; }
  if (!update.ok) {
    const err = isObject(data) ? data : {};
    return { ok:false as const, status:update.status, message:String(err.message ?? "Could not update rider presence.") };
  }
  if (!Array.isArray(data) || data.length !== 1) {
    return { ok:false as const, status:409, message:"Your active rider profile was not found for this branch." };
  }
  return { ok:true as const, availability_status:availability, accepting_jobs:acceptingJobs, last_seen_at:now };
}

async function readRiderState(userId: string, branchId: string) {
  const query = new URLSearchParams();
  query.set("select",
    "id,status,recipient_name_snapshot,recipient_phone_snapshot,address_snapshot,area_name_snapshot,delivery_fee_snapshot,delivery_instructions_snapshot,dispatch_started_at,assigned_at,picked_up_at,out_for_delivery_at,delivered_at,failed_at,failure_reason,return_reported_at,return_confirmed_at,orders!inner(id,order_number,status,fulfillment_type,total,payment_status,customer_name,customer_phone,delivery_address,delivery_instructions,order_items(id,line_number,quantity,product_name_snapshot,variant_label_snapshot,deal_title_snapshot,line_total,item_notes,order_item_modifiers(id,modifier_group_name_snapshot,modifier_name_snapshot,quantity,total_price_snapshot))),delivery_assignments!inner(id,rider_user_id,status,is_current,assigned_at,accepted_at,picked_up_at,delivered_at,created_at)");
  query.set("branch_id", "eq." + branchId);
  query.set("delivery_assignments.rider_user_id", "eq." + userId);
  query.set("delivery_assignments.is_current", "eq.true");
  query.set("delivery_assignments.status", "in.(accepted,out_for_delivery,failed)");
  query.set("return_confirmed_at", "is.null");
  query.set("status", "in.(accepted,out_for_delivery,failed)");
  query.set("orders.fulfillment_type", "eq.delivery");
  query.set("order", "created_at.asc");

  const offersQuery = new URLSearchParams();
  offersQuery.set("select", "id,delivery_task_id,offer_round,offered_at,expires_at,delivery_tasks!inner(id,status,branch_id,area_name_snapshot,delivery_fee_snapshot,orders!inner(order_number,status))");
  offersQuery.set("rider_user_id", "eq." + userId);
  offersQuery.set("status", "eq.offered");
  offersQuery.set("expires_at", "gt." + new Date().toISOString());
  offersQuery.set("delivery_tasks.status", "eq.offering");
  offersQuery.set("delivery_tasks.branch_id", "eq." + branchId);
  offersQuery.set("delivery_tasks.orders.status", "eq.ready");

  const profileQuery = new URLSearchParams();
  profileQuery.set("select", "user_id,branch_id,rider_code,display_name,phone,availability_status,accepting_jobs,last_seen_at,is_active");
  profileQuery.set("user_id", "eq." + userId);
  profileQuery.set("branch_id", "eq." + branchId);
  profileQuery.set("is_active", "eq.true");
  profileQuery.set("limit", "2");

  const [tasksResult, offersResult, profileResult] = await Promise.all([
    readAsService("delivery_tasks?" + query.toString()),
    readAsService("delivery_task_offers?" + offersQuery.toString()),
    readAsService("rider_profiles?" + profileQuery.toString()),
  ]);
  if (!tasksResult.ok) return tasksResult;
  if (!offersResult.ok) return offersResult;
  if (!profileResult.ok) return profileResult;
  if (!Array.isArray(profileResult.data) || profileResult.data.length !== 1) {
    return { ok:false as const, status:403, body:{ ok:false, error:{ code:"RIDER_PROFILE_REQUIRED", message:"Your active rider profile is missing for this branch." } } };
  }
  return {
    ok:true as const,
    data:Array.isArray(tasksResult.data) ? tasksResult.data : [],
    offers:Array.isArray(offersResult.data) ? offersResult.data : [],
    profile:profileResult.data[0],
  };
}

function withRiderState(data: unknown, state: Awaited<ReturnType<typeof readRiderState>>) {
  const payload:Record<string,unknown> = isObject(data) ? { ...data } : { result:data };
  if (state.ok) {
    payload.rider_state = { data:state.data, offers:state.offers, profile:state.profile };
  } else {
    // The state-changing operation already succeeded. Let the client fall back
    // to the authenticated GET rather than presenting a successful mutation as failed.
    payload.rider_refresh_required = true;
  }
  return payload;
}

const PUBLIC_DELIVERY_ERROR_CODES = new Set([
  "DELIVERY_REQUEST_INVALID",
  "DELIVERY_ACTION_INVALID",
  "DELIVERY_ARGUMENT_REQUIRED",
  "DELIVERY_TASK_NOT_FOUND",
  "DELIVERY_ORDER_NOT_FOUND",
  "DELIVERY_STAFF_ROLE_REQUIRED",
  "RIDER_ID_REQUIRED",
  "DELIVERY_NOT_AWAITING_ASSIGNMENT",
  "DELIVERY_TASK_ALREADY_ASSIGNED",
  "RIDER_NOT_ACTIVE_FOR_BRANCH",
  "RIDER_NOT_AVAILABLE",
  "DELIVERY_OFFER_ROUND_LIMIT",
  "RIDER_ROLE_REQUIRED",
  "RIDER_PROFILE_REQUIRED",
  "RIDER_NOT_CURRENTLY_ASSIGNED",
  "DELIVERY_PICKUP_STATE_INVALID",
  "DELIVERY_DELIVERED_STATE_INVALID",
  "DELIVERY_REJECT_STATE_INVALID",
  "DELIVERY_REASON_TOO_LONG",
  "DELIVERY_FAILURE_STATE_INVALID",
  "DELIVERY_MANUAL_START_STATE_INVALID",
  "DELIVERY_MANUAL_DELIVERED_STATE_INVALID",
  "DELIVERY_MANUAL_TAKEOVER_REQUIRED",
  "DELIVERY_RETURN_REPORT_STATE_INVALID",
  "RETURN_CONFIRMATION_STAFF_REQUIRED",
  "RETURN_CONFIRMATION_STATE_INVALID",
  "RETURN_ASSIGNMENT_NOT_FOUND",
]);

async function callDeliveryRpc(payload: Record<string, unknown>) {
  const res = await fetch(SUPABASE_URL + "/rest/v1/rpc/flame_chick_manage_delivery", {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: "Bearer " + SERVICE_KEY,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ p_payload: payload }),
    cache: "no-store",
  });
  const raw = await res.text();
  let data: unknown = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = { message: raw.slice(0, 500) }; }
  if (!res.ok || (isObject(data) && data.ok === false)) {
    const outer = isObject(data) && isObject(data.error) ? data.error : data;
    const err = isObject(outer) ? outer : {};
    const message = String(err.message ?? err.details ?? ("Delivery action failed (" + res.status + ")."));
    const code = String(err.code ?? "");
    const status = code === "P0002" || code.endsWith("_NOT_FOUND") ? 404 :
      code === "23505" || code === "OFFER_EXPIRED" || code.endsWith("_ALREADY_ASSIGNED") ||
      code.endsWith("_ALREADY_RESOLVED") || code.endsWith("_STATE_INVALID") ||
      code === "RIDER_NOT_AVAILABLE" || code === "DELIVERY_NOT_AWAITING_ASSIGNMENT" ||
      code === "DELIVERY_MANUAL_TAKEOVER_REQUIRED" ? 409 :
      code === "42501" || code.endsWith("_ROLE_REQUIRED") || code.endsWith("_ACCESS_DENIED") ? 403 :
      code === "22023" || code === "22P02" || code.endsWith("_INVALID") ||
      code.endsWith("_REQUIRED") || code.endsWith("_TOO_LONG") ? 400 : 500;
    return {
      ok: false as const,
      status,
      body: {
        ok: false,
        error: {
          // Preserve only known, deliberately user-safe database business errors.
          // SQLSTATE/PostgREST and unexpected failures remain sanitized.
          code: PUBLIC_DELIVERY_ERROR_CODES.has(code) ? code : "DELIVERY_API_ERROR",
          message: PUBLIC_DELIVERY_ERROR_CODES.has(code) ? message : "The delivery action could not be completed.",
        },
      },
    };
  }
  return { ok: true as const, data };
}


async function callServiceRpc(name: string, args: Record<string, unknown> = {}) {
  const res = await fetch(SUPABASE_URL + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: "Bearer " + SERVICE_KEY, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(args),
    cache: "no-store",
  });
  const raw = await res.text();
  let data: unknown = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  if (!res.ok || (isObject(data) && data.ok === false)) {
    const outer = isObject(data) && isObject(data.error) ? data.error : data;
    const err = isObject(outer) ? outer : {};
    const message = String(err.message ?? err.details ?? "A delivery operation failed.");
    const code = String(err.code ?? "");
    const status = code === "P0002" || code.endsWith("_NOT_FOUND") ? 404 :
      code === "23505" || code === "OFFER_EXPIRED" || code.endsWith("_ALREADY_RESOLVED") ||
      code.endsWith("_STATE_INVALID") || code === "RIDER_NOT_AVAILABLE" ? 409 :
      code === "42501" || code.endsWith("_ROLE_REQUIRED") || code.endsWith("_ACCESS_DENIED") ? 403 :
      code === "22023" || code === "22P02" || code.endsWith("_INVALID") ||
      code.endsWith("_REQUIRED") || code.endsWith("_TOO_LONG") ? 400 : 500;
    return { ok:false as const, status, message, data };
  }
  return { ok:true as const, data };
}

async function readStaffContextProjection(userId:string):Promise<{restaurantId:string;roleRows:Record<string,unknown>[];branches:Record<string,unknown>[]} | null> {
  const cached=staffProjectionCache.get(userId);
  if(cached&&cached.expiresAt>Date.now())return cached.value;
  if(cached)staffProjectionCache.delete(userId);
  const result=await callServiceRpc("flame_chick_get_staff_context",{p_user_id:userId});
  if(!result.ok||!isObject(result.data)||typeof result.data.restaurant_id!=="string")return null;
  const restaurantId=result.data.restaurant_id;
  const roleRows=Array.isArray(result.data.role_rows)?result.data.role_rows.filter((row):row is Record<string,unknown> =>
    isObject(row)&&row.restaurant_id===restaurantId&&typeof row.role_key==="string"&&row.is_active===true&&
    (row.branch_id===null||typeof row.branch_id==="string")
  ): [];
  const branches=Array.isArray(result.data.branches)?result.data.branches.filter((row):row is Record<string,unknown> =>
    isObject(row)&&typeof row.id==="string"&&row.is_active===true
  ): [];
  if(!roleRows.length||!branches.length)return null;
  const value={restaurantId,roleRows,branches};
  staffProjectionCache.set(userId,{expiresAt:Date.now()+15_000,value});
  if(staffProjectionCache.size>128)staffProjectionCache.delete(staffProjectionCache.keys().next().value as string);
  return value;
}

async function resolveDispatchContext(userId: string): Promise<{
  ok: true; role: string; branchId: string;
} | { ok: false }> {
  const projection=await readStaffContextProjection(userId);
  if(!projection)return {ok:false};
  const roleRows=projection.roleRows.filter(row=>
    ["owner","admin","manager","cashier"].includes(String(row.role_key))&&row.is_active===true&&
    (row.branch_id===null||typeof row.branch_id==="string")
  );
  const branches=projection.branches;
  const globalRoles = roleRows.filter(row=>row.branch_id===null);
  const scopedRoles = roleRows.filter(row=>typeof row.branch_id==="string" && branches.some(branch=>branch.id===row.branch_id));
  const distinctScopedBranches = [...new Set(scopedRoles.map(row=>String(row.branch_id)))];
  const scopedRoleKeys = [...new Set(scopedRoles.map(row=>String(row.role_key)))];
  if (globalRoles.length && (globalRoles.length!==1 || roleRows.some(row=>row.branch_id!==null))) return { ok:false };
  if (!globalRoles.length && (distinctScopedBranches.length!==1 || scopedRoleKeys.length!==1)) return { ok:false };
  if (globalRoles.length && branches.length!==1) return { ok:false };
  const usable=[...globalRoles,...scopedRoles];
  if (!usable.length) return { ok:false };
  const priority:Record<string,number>={owner:1,admin:2,manager:3,cashier:4};
  usable.sort((a,b)=>(priority[String(a.role_key)]??99)-(priority[String(b.role_key)]??99));
  const selected=usable[0];
  const branchId=typeof selected.branch_id==="string"?selected.branch_id:String(branches[0].id);
  if (!branches.some(branch=>branch.id===branchId)) return { ok:false };
  return {ok:true,role:String(selected.role_key),branchId};
}


async function isActiveRider(userId: string) {
  const projection=await readStaffContextProjection(userId);
  if(!projection)return { ok:false as const,status:503,body:{ok:false,error:{code:"RIDER_CONTEXT_UNAVAILABLE",message:"Flame Chick Rider context is unavailable."}}};
  const riderRoles=projection.roleRows.filter(row=>row.restaurant_id===projection.restaurantId&&row.role_key==="rider"&&row.is_active===true&&typeof row.branch_id==="string");
  const riderBranches = [...new Set(riderRoles.map((row) => String(row.branch_id)))];
  if (!riderRoles.length) {
    return { ok:false as const, status:403, body:{ ok:false, error:{ code:"RIDER_ROLE_REQUIRED", message:"This account does not have an active Flame Chick rider role." } } };
  }
  if (riderBranches.length !== 1) {
    return { ok:false as const, status:403, body:{ ok:false, error:{ code:"RIDER_BRANCH_SELECTION_REQUIRED", message:"Your rider account is assigned to multiple branches. Ask the administrator to configure a single Rider branch before signing in." } } };
  }
  const riderRole = riderRoles[0];
  const riderBranchId = typeof riderRole.branch_id === "string" ? riderRole.branch_id : "";
  if (!riderBranchId) {
    return { ok:false as const, status:403, body:{ ok:false, error:{ code:"RIDER_ROLE_REQUIRED", message:"This account does not have an active Flame Chick rider role for a branch." } } };
  }
  const profileQuery = new URLSearchParams();
  profileQuery.set("select", "user_id,branch_id,is_active");
  profileQuery.set("user_id", "eq." + userId);
  profileQuery.set("branch_id", "eq." + riderBranchId);
  profileQuery.set("is_active", "eq.true");
  const profileResult = await readAsService("rider_profiles?" + profileQuery.toString());
  if (!profileResult.ok) return { ok:false as const, status:profileResult.status, body:profileResult.body };
  const profiles = Array.isArray(profileResult.data) ? profileResult.data : [];
  if (!profiles.some((row) => isObject(row) && row.user_id === userId && row.branch_id === riderBranchId && row.is_active === true)) {
    return { ok:false as const, status:403, body:{ ok:false, error:{ code:"RIDER_PROFILE_REQUIRED", message:"Your active rider profile is missing for this branch." } } };
  }
  return { ok:true as const, branchId:riderBranchId, restaurantId:projection.restaurantId };
}

type RiderPushSettings = {
  privateKey: JsonWebKey;
  publicKey: string;
  encryptionKey: Uint8Array;
  subject: string;
};

type RiderPushQueueRow = {
  id: string;
  recipient_user_id: string;
  branch_id: string;
  restaurant_id: string;
  payload_safe: Record<string, unknown>;
  attempts: number;
  offer_expires_at: string;
};

let riderPushSettingsPromise: Promise<RiderPushSettings | null> | null = null;
let riderPushDrainPromise: Promise<void> | null = null;

function decodeBase64(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function encodeBytea(value: Uint8Array): string {
  return "\\x" + Array.from(value, byte => byte.toString(16).padStart(2, "0")).join("");
}

function decodeBytea(value: unknown): Uint8Array {
  if (typeof value !== "string" || !value.startsWith("\\x")) throw new Error("PUSH_CIPHERTEXT_INVALID");
  const hex = value.slice(2);
  if (!hex.length || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) throw new Error("PUSH_CIPHERTEXT_INVALID");
  return Uint8Array.from(hex.match(/.{2}/g) ?? [], pair => Number.parseInt(pair, 16));
}

function copyToArrayBuffer(value: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(value.byteLength);
  new Uint8Array(buffer).set(value);
  return buffer;
}

function isAllowedPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const allowedHost =
      host === "fcm.googleapis.com" ||
      host === "updates.push.services.mozilla.com" ||
      host === "push.services.mozilla.com" ||
      host.endsWith(".push.services.mozilla.com") ||
      host === "wns.windows.com" ||
      host.endsWith(".wns.windows.com") ||
      host === "notify.windows.com" ||
      host.endsWith(".notify.windows.com") ||
      host === "web.push.apple.com" ||
      host.endsWith(".push.apple.com");
    return url.protocol === "https:" && (url.port === "" || url.port === "443") &&
      !url.username && !url.password && allowedHost;
  } catch {
    return false;
  }
}

function validRiderPushSubscription(value: unknown): value is {
  endpoint: string;
  keys: { p256dh: string; auth: string };
} {
  if (!isObject(value) || !isAllowedPushEndpoint(value.endpoint) || !isObject(value.keys)) return false;
  return typeof value.keys.p256dh === "string" && value.keys.p256dh.length >= 32 &&
    value.keys.p256dh.length <= 256 && /^[A-Za-z0-9_-]+$/.test(value.keys.p256dh) &&
    typeof value.keys.auth === "string" && value.keys.auth.length >= 16 &&
    value.keys.auth.length <= 256 && /^[A-Za-z0-9_-]+$/.test(value.keys.auth);
}

async function getRiderPushSettings(): Promise<RiderPushSettings | null> {
  if (riderPushSettingsPromise) return riderPushSettingsPromise;
  riderPushSettingsPromise = (async () => {
    const privateRaw = Deno.env.get("FLAME_CHICK_PUSH_VAPID_PRIVATE_KEY") ?? "";
    const encryptionRaw = Deno.env.get("FLAME_CHICK_PUSH_ENCRYPTION_KEY") ?? "";
    const subject = Deno.env.get("FLAME_CHICK_PUSH_VAPID_SUBJECT") ?? "";
    if (!privateRaw || !encryptionRaw || !/^(https:\/\/|mailto:)/i.test(subject)) return null;
    try {
      const privateKey = JSON.parse(privateRaw) as JsonWebKey;
      if (privateKey.kty !== "EC" || privateKey.crv !== "P-256" ||
          typeof privateKey.d !== "string" || typeof privateKey.x !== "string" || typeof privateKey.y !== "string") return null;
      const encryptionKey = decodeBase64(encryptionRaw);
      if (encryptionKey.length !== 32) return null;
      const publicKey = await vapidPublicKey(privateKey);
      if (!/^[A-Za-z0-9_-]{80,100}$/.test(publicKey)) return null;
      return { privateKey, publicKey, encryptionKey, subject };
    } catch {
      return null;
    }
  })();
  const settings = await riderPushSettingsPromise;
  // Do not pin a missing/invalid configuration for the lifetime of a warm
  // isolate; an operator can add the required secrets without waiting for
  // every existing isolate to be recycled.
  if (!settings) riderPushSettingsPromise = null;
  return settings;
}

async function encryptRiderPushValue(value: string, encryptionKey: Uint8Array, associatedData: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", copyToArrayBuffer(encryptionKey), { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = new TextEncoder().encode(associatedData);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData },
    key,
    new TextEncoder().encode(value),
  ));
  const packed = new Uint8Array(iv.length + ciphertext.length);
  packed.set(iv, 0);
  packed.set(ciphertext, iv.length);
  return encodeBytea(packed);
}

async function decryptRiderPushValue(value: unknown, encryptionKey: Uint8Array, associatedData: string): Promise<string> {
  const packed = decodeBytea(value);
  if (packed.length < 28) throw new Error("PUSH_CIPHERTEXT_INVALID");
  const iv = packed.slice(0, 12);
  const ciphertext = packed.slice(12);
  const additionalData = new TextEncoder().encode(associatedData);
  const key = await crypto.subtle.importKey("raw", copyToArrayBuffer(encryptionKey), { name: "AES-GCM" }, false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData }, key, ciphertext);
  return new TextDecoder().decode(plaintext);
}

async function hashRiderPushEndpoint(endpoint: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)));
  return encodeBytea(digest);
}

async function writeAsService(path: string, method: "POST" | "PATCH", value: Record<string, unknown>, prefer = "return=minimal") {
  const res = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    method,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: "Bearer " + SERVICE_KEY,
      "Content-Type": "application/json",
      Accept: "application/json",
      Prefer: prefer,
    },
    body: JSON.stringify(value),
    cache: "no-store",
  });
  const raw = await res.text();
  let data: unknown = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  if (!res.ok) {
    return { ok: false as const, status: res.status, data };
  }
  return { ok: true as const, data };
}

async function saveRiderPushSubscription(
  userId: string,
  branchId: string,
  restaurantId: string,
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  encryptionKey: Uint8Array,
  userAgent: string,
) {
  const endpointHash = await hashRiderPushEndpoint(subscription.endpoint);
  const context = restaurantId + ":" + branchId + ":" + userId;
  const [endpointCiphertext, p256dhCiphertext, authCiphertext] = await Promise.all([
    encryptRiderPushValue(subscription.endpoint, encryptionKey, context + ":endpoint"),
    encryptRiderPushValue(subscription.keys.p256dh, encryptionKey, context + ":p256dh"),
    encryptRiderPushValue(subscription.keys.auth, encryptionKey, context + ":auth"),
  ]);
  const path = "rider_push_subscriptions?on_conflict=rider_user_id,endpoint_hash";
  return await writeAsService(path, "POST", {
    restaurant_id: restaurantId,
    branch_id: branchId,
    rider_user_id: userId,
    endpoint_hash: endpointHash,
    endpoint_ciphertext: endpointCiphertext,
    p256dh_ciphertext: p256dhCiphertext,
    auth_ciphertext: authCiphertext,
    user_agent: userAgent.slice(0, 500),
    is_active: true,
    last_seen_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }, "resolution=merge-duplicates,return=minimal");
}

async function deactivateRiderPushSubscription(
  userId: string,
  branchId: string,
  restaurantId: string,
  endpoint: string,
) {
  if (!isAllowedPushEndpoint(endpoint)) return { ok: false as const, status: 400 };
  const endpointHash = await hashRiderPushEndpoint(endpoint);
  const query = new URLSearchParams();
  query.set("rider_user_id", "eq." + userId);
  query.set("branch_id", "eq." + branchId);
  query.set("restaurant_id", "eq." + restaurantId);
  query.set("endpoint_hash", "eq." + endpointHash);
  return await writeAsService("rider_push_subscriptions?" + query.toString(), "PATCH", {
    is_active: false,
    updated_at: new Date().toISOString(),
  });
}

async function markRiderPushSubscription(
  subscriptionId: string,
  changes: Record<string, unknown>,
) {
  const query = new URLSearchParams();
  query.set("id", "eq." + subscriptionId);
  return await writeAsService("rider_push_subscriptions?" + query.toString(), "PATCH", {
    ...changes,
    updated_at: new Date().toISOString(),
  });
}

async function finishRiderPushOutbox(
  id: string,
  status: "delivered" | "retry" | "dead_letter",
  lastErrorCode: string | null = null,
  nextAttemptAt: string | null = null,
) {
  return await callServiceRpc("flame_chick_finish_rider_push_outbox", {
    p_id: id,
    p_status: status,
    p_next_attempt_at: nextAttemptAt,
    p_last_error_code: lastErrorCode,
  });
}

async function drainRiderPushOutbox(retryDepth = 0): Promise<void> {
  const settings = await getRiderPushSettings();
  if (!settings) return;
  const claimed = await callServiceRpc("flame_chick_claim_rider_push_outbox", { p_limit: 8 });
  if (!claimed.ok || !Array.isArray(claimed.data)) return;

  let retryScheduled = false;
  for (const rawRow of claimed.data) {
    if (!isObject(rawRow) || typeof rawRow.id !== "string" ||
        typeof rawRow.recipient_user_id !== "string" || typeof rawRow.branch_id !== "string" ||
        typeof rawRow.restaurant_id !== "string" || typeof rawRow.offer_expires_at !== "string" ||
        !Number.isFinite(Date.parse(rawRow.offer_expires_at)) || !isObject(rawRow.payload_safe)) continue;
    const row = rawRow as unknown as RiderPushQueueRow;
    const remainingTtlSeconds = Math.floor((Date.parse(row.offer_expires_at) - Date.now()) / 1000);
    if (remainingTtlSeconds <= 0) {
      await finishRiderPushOutbox(row.id, "dead_letter", "OFFER_EXPIRED_BEFORE_SEND");
      continue;
    }
    const pushTtlSeconds = Math.max(1, Math.min(120, remainingTtlSeconds));
    const offerId = String(row.payload_safe.offer_id ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(offerId)) {
      await finishRiderPushOutbox(row.id, "dead_letter", "OFFER_ID_INVALID");
      continue;
    }

    const query = new URLSearchParams();
    query.set("select", "id,restaurant_id,branch_id,rider_user_id,endpoint_ciphertext,p256dh_ciphertext,auth_ciphertext");
    query.set("restaurant_id", "eq." + row.restaurant_id);
    query.set("branch_id", "eq." + row.branch_id);
    query.set("rider_user_id", "eq." + row.recipient_user_id);
    query.set("is_active", "eq.true");
    const subscriptions = await readAsService("rider_push_subscriptions?" + query.toString());
    if (!subscriptions.ok || !Array.isArray(subscriptions.data)) {
      const retryAt = new Date(Date.now() + 3_000).toISOString();
      await finishRiderPushOutbox(row.id, row.attempts >= 5 ? "dead_letter" : "retry", "SUBSCRIPTION_READ_FAILED", retryAt);
      if (row.attempts < 5) retryScheduled = true;
      continue;
    }
    if (subscriptions.data.length === 0) {
      await finishRiderPushOutbox(row.id, "delivered", "NO_ACTIVE_SUBSCRIPTION");
      continue;
    }

    let sent = false;
    let temporaryFailure = false;
    for (const rawSubscription of subscriptions.data) {
      if (!isObject(rawSubscription) || typeof rawSubscription.id !== "string") continue;
      const subscriptionId = rawSubscription.id;
      try {
        if (rawSubscription.restaurant_id !== row.restaurant_id ||
            rawSubscription.branch_id !== row.branch_id ||
            rawSubscription.rider_user_id !== row.recipient_user_id) {
          throw new Error("PUSH_SUBSCRIPTION_SCOPE_INVALID");
        }
        const context = row.restaurant_id + ":" + row.branch_id + ":" + row.recipient_user_id;
        const endpoint = await decryptRiderPushValue(rawSubscription.endpoint_ciphertext, settings.encryptionKey, context + ":endpoint");
        const p256dh = await decryptRiderPushValue(rawSubscription.p256dh_ciphertext, settings.encryptionKey, context + ":p256dh");
        const auth = await decryptRiderPushValue(rawSubscription.auth_ciphertext, settings.encryptionKey, context + ":auth");
        if (!isAllowedPushEndpoint(endpoint)) throw new Error("PUSH_ENDPOINT_INVALID");
        await sendWebPush(
          { endpoint, keys: { p256dh, auth } },
          JSON.stringify({ version: 1, offer_id: offerId }),
          {
            vapid: settings.privateKey,
            subscriber: settings.subject,
            ttl: pushTtlSeconds,
            urgency: "high",
            topic: offerId.replaceAll("-", "").slice(0, 32),
          },
        );
        sent = true;
        await markRiderPushSubscription(subscriptionId, { last_seen_at: new Date().toISOString(), last_success_at: new Date().toISOString() });
      } catch (error) {
        const statusCode = Number((error as { statusCode?: number })?.statusCode ?? 0);
        const errorName = String((error as { name?: string })?.name ?? "");
        const errorMessage = error instanceof Error ? error.message : "";
        const permanent = (error as { permanent?: boolean })?.permanent === true ||
          statusCode === 404 || statusCode === 410 ||
          errorMessage === "PUSH_CIPHERTEXT_INVALID" ||
          errorMessage === "PUSH_ENDPOINT_INVALID" ||
          errorMessage === "PUSH_SUBSCRIPTION_SCOPE_INVALID" ||
          errorName === "OperationError"; 
        if (permanent) {
          await markRiderPushSubscription(subscriptionId, { is_active: false });
        } else {
          temporaryFailure = true;
        }
      }
    }

    // Fan-out is complete only when every active device either accepted the
    // push or was permanently invalidated. A successful device must not mask
    // a temporary failure on another device registered to the same Rider.
    if (temporaryFailure && row.attempts < 5) {
      const retryAt = new Date(Date.now() + 3_000).toISOString();
      await finishRiderPushOutbox(row.id, "retry", "PUSH_SEND_FAILED", retryAt);
      retryScheduled = true;
    } else if (sent) {
      await finishRiderPushOutbox(row.id, "delivered");
    } else if (temporaryFailure) {
      await finishRiderPushOutbox(row.id, "dead_letter", "PUSH_SEND_FAILED");
    } else {
      await finishRiderPushOutbox(row.id, "delivered", "NO_VALID_SUBSCRIPTION");
    }
  }

  // Retry transient provider/database failures within the same Edge Function
  // invocation. This avoids a second invocation for normal short outages.
  if (retryScheduled && retryDepth < 2) {
    await new Promise(resolve => setTimeout(resolve, 3_200));
    await drainRiderPushOutbox(retryDepth + 1);
  }
}

function scheduleRiderPushDispatch(): void {
  if (riderPushDrainPromise) return;
  const task = drainRiderPushOutbox()
    .catch(() => undefined)
    .finally(() => { riderPushDrainPromise = null; });
  riderPushDrainPromise = task;
  const runtime = (globalThis as typeof globalThis & {
    EdgeRuntime?: { waitUntil: (promise: Promise<unknown>) => void };
  }).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(task);
  else void task;
}



export async function handleDeliveryApiRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: CORS_HEADERS });
  if (!SUPABASE_URL || !SERVICE_KEY || PUBLIC_KEYS.length === 0) {
    return response({ ok: false, error: { code: "CONFIG_MISSING", message: "The Flame Chick delivery API is not configured." } }, 503);
  }

  const apiKey = req.headers.get("apikey") ?? "";
  if (!PUBLIC_KEYS.includes(apiKey)) {
    return response({ ok: false, error: { code: "API_KEY_INVALID", message: "A valid Flame Chick publishable API key is required." } }, 401);
  }

  const authorization = req.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  const user = await verifyStaffUser(token, apiKey);
  if (!user) return response({ ok: false, error: { code: "STAFF_AUTH_REQUIRED", message: "Sign in with an Flame Chick staff account to access delivery dispatch." } }, 401);

  if (req.method === "GET") {
    const url = new URL(req.url);
    const view = (url.searchParams.get("view") ?? "dispatch").toLowerCase();

    if (view === "profile") {
      const riderScope = await isActiveRider(user.id);
      if (!riderScope.ok) return response(riderScope.body, riderScope.status);
      const profileQuery = new URLSearchParams();
      profileQuery.set("select", "user_id,branch_id,rider_code,display_name,phone,availability_status,accepting_jobs,last_seen_at,is_active");
      profileQuery.set("user_id", "eq." + user.id);
      profileQuery.set("branch_id", "eq." + riderScope.branchId);
      profileQuery.set("is_active", "eq.true");
      profileQuery.set("limit", "2");
      const profile = await readAsService("rider_profiles?" + profileQuery.toString());
      if (!profile.ok) return response(profile.body, profile.status);
      if (!Array.isArray(profile.data) || profile.data.length !== 1) {
        return response({ ok:false, error:{ code:"RIDER_PROFILE_REQUIRED", message:"Your active rider profile is missing for this branch." } },403);
      }
      return response({ ok:true, profile:profile.data[0] });
    }

    if (view === "rider") {
      const riderScope = await isActiveRider(user.id);
      if (!riderScope.ok) return response(riderScope.body, riderScope.status);
      const state = await readRiderState(user.id, riderScope.branchId);
      if (!state.ok) return response(state.body, state.status);
      scheduleRiderPushDispatch();
      return response({ ok:true, view:"rider", data:state.data, offers:state.offers, profile:state.profile });
    }

    if (view === "push-config") {
      const riderScope = await isActiveRider(user.id);
      if (!riderScope.ok) return response(riderScope.body, riderScope.status);
      const settings = await getRiderPushSettings();
      if (!settings) {
        return response({ ok:false, error:{ code:"PUSH_NOT_CONFIGURED", message:"Rider notifications are not configured yet. Keep Rider open and connected for new offers." } },503);
      }
      return response({ ok:true, vapid_public_key:settings.publicKey });
    }
    if (view !== "dispatch") {
      return response({ ok: false, error: { code: "DELIVERY_VIEW_INVALID", message: "Choose dispatch or rider." } }, 400);
    }

    const staffContext = await resolveDispatchContext(user.id);
    if (!staffContext.ok) return response({ok:false,error:{code:"DISPATCH_ROLE_OR_BRANCH_REQUIRED",message:"An active Flame Chick Admin, Owner, Manager or Cashier role for one branch is required."}},403);
    const requestedBranch = (url.searchParams.get("branch_id") ?? "").trim();
    if (requestedBranch && requestedBranch !== staffContext.branchId) {
      return response({ok:false,error:{code:"BRANCH_ACCESS_DENIED",message:"You cannot access dispatch data for another branch."}},403);
    }
    const branchId = staffContext.branchId;
    // The server command retains the three-minute offer deadline. Coalesce concurrent
    // refreshes per branch; no background timer or expiry semantics are changed.
    const expiryNow=Date.now();
    const lastSweep=deliveryExpirySweepByBranch.get(branchId)||0;
    if(expiryNow-lastSweep>=15_000){
      let sweep=deliveryExpirySweepInFlight.get(branchId);
      if(!sweep){sweep=callServiceRpc("flame_chick_expire_delivery_offers",{p_branch_id:branchId,p_batch_limit:100});deliveryExpirySweepInFlight.set(branchId,sweep);}
      const expiry=await sweep;
      if(deliveryExpirySweepInFlight.get(branchId)===sweep)deliveryExpirySweepInFlight.delete(branchId);
      if(!expiry.ok)return response({ok:false,error:{code:"DELIVERY_EXPIRY_SWEEP_FAILED",message:"Could not refresh expired rider offers. Please retry."}},503);
      deliveryExpirySweepByBranch.set(branchId,Date.now());
    }

    const taskQuery = new URLSearchParams();
    taskQuery.set("select",
      "id,order_id,branch_id,status,recipient_name_snapshot,recipient_phone_snapshot,address_snapshot,area_name_snapshot,delivery_fee_snapshot,delivery_instructions_snapshot,dispatch_started_at,assigned_at,picked_up_at,out_for_delivery_at,delivered_at,failed_at,failure_reason,return_reported_at,return_confirmed_at,created_at,orders!inner(id,order_number,status,fulfillment_type,total,payment_status,customer_name,customer_phone,delivery_address,delivery_instructions,order_items(id,line_number,quantity,product_name_snapshot,variant_label_snapshot,deal_title_snapshot,line_total,item_notes,order_item_modifiers(id,modifier_group_name_snapshot,modifier_name_snapshot,quantity,total_price_snapshot))),delivery_assignments(id,rider_user_id,status,is_current,assigned_at,accepted_at,picked_up_at,delivered_at,created_at,ended_at,end_reason)");
    taskQuery.set("branch_id", "eq." + branchId);
    taskQuery.set("status", "in.(dispatch_pending,offering,accepted,out_for_delivery,failed)");
    taskQuery.set("orders.fulfillment_type", "eq.delivery");
    taskQuery.set("order", "created_at.asc");
    taskQuery.set("limit", "100");

    const riderQuery = new URLSearchParams();
    riderQuery.set("select", "user_id,rider_code,display_name,phone,availability_status,accepting_jobs,last_seen_at,is_active");
    riderQuery.set("branch_id", "eq." + branchId);
    riderQuery.set("is_active", "eq.true");
    riderQuery.set("order", "display_name.asc");

    const [tasks, riders] = await Promise.all([
      readAsService("delivery_tasks?" + taskQuery.toString()),
      readAsService("rider_profiles?" + riderQuery.toString()),
    ]);
    if (!tasks.ok) return response(tasks.body, tasks.status);
    if (!riders.ok) return response(riders.body, riders.status);
    scheduleRiderPushDispatch();
    return response({ ok: true, view: "dispatch", data: { tasks: tasks.data, riders: riders.data } });
  }

  if (req.method !== "POST") return response({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "GET or POST only." } }, 405);

  let body: unknown;
  try {
    const raw = await req.text();
    if (raw.length > 16000) return response({ ok: false, error: { code: "REQUEST_TOO_LARGE", message: "The delivery request is too large." } }, 413);
    body = JSON.parse(raw);
  } catch {
    return response({ ok: false, error: { code: "INVALID_JSON", message: "Request body must contain valid JSON." } }, 400);
  }
  if (!isObject(body)) return response({ ok: false, error: { code: "INVALID_REQUEST", message: "Request body must be a JSON object." } }, 400);

  const action = String(body.action ?? "").toLowerCase();
  if (action === "presence") {
    const riderScope = await isActiveRider(user.id);
    if (!riderScope.ok) return response(riderScope.body, riderScope.status);
    const online = body.online !== false;
    const result = await setRiderPresence(user.id, riderScope.branchId, online, body.update_preference === true);
    if (!result.ok) return response({ ok:false, error:{ code:"RIDER_PRESENCE_UPDATE_FAILED", message:result.message } },result.status);
    return response({ ok:true, online, accepting_jobs:result.accepting_jobs, availability_status:result.availability_status, last_seen_at:result.last_seen_at });
  }

  if (action === "sync") {
    const riderScope = await isActiveRider(user.id);
    if (!riderScope.ok) return response(riderScope.body, riderScope.status);
    // Sync refreshes last_seen_at using server time but never changes the
    // Rider's saved accepting_jobs preference.
    const online = body.online !== false;
    const presence = await setRiderPresence(user.id, riderScope.branchId, online, false);
    if (!presence.ok) return response({ ok:false, error:{ code:"RIDER_SYNC_FAILED", message:presence.message } },presence.status);
    const state = await readRiderState(user.id, riderScope.branchId);
    if (!state.ok) return response(state.body, state.status);
    scheduleRiderPushDispatch();
    return response({
      ok:true, view:"rider", data:state.data, offers:state.offers, profile:state.profile,
      online, accepting_jobs:presence.accepting_jobs,
      availability_status:presence.availability_status, last_seen_at:presence.last_seen_at,
    });
  }

  if (action === "accept_offer" || action === "decline_offer") {
    const riderScope = await isActiveRider(user.id);
    if (!riderScope.ok) return response(riderScope.body, riderScope.status);
    const offerId = String(body.offer_id ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(offerId)) {
      return response({ ok:false, error:{ code:"OFFER_ID_INVALID", message:"A valid delivery offer id is required." } },400);
    }
    const rpcName = action === "accept_offer" ? "flame_chick_accept_delivery_offer" : "flame_chick_decline_delivery_offer";
    const args:Record<string,unknown> = { p_offer_id:offerId, p_rider_user_id:user.id };
    if(action === "decline_offer") args.p_reason = body.reason ?? null;
    const requestId = typeof body.request_id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.request_id)
      ? body.request_id : crypto.randomUUID();
    args.p_request_id = requestId;
    const result = await callServiceRpc(rpcName,args);
    if(!result.ok) return response({ ok:false, error:{ code:"DELIVERY_OFFER_ACTION_FAILED", message:result.message.split(":").slice(1).join(":").trim() || "This delivery offer is no longer available." } },result.status);
    const riderState = await readRiderState(user.id, riderScope.branchId);
    scheduleRiderPushDispatch();
    return response(withRiderState(result.data, riderState),200);
  }

  if (action === "push_subscribe" || action === "push_unsubscribe") {
    const riderScope = await isActiveRider(user.id);
    if (!riderScope.ok) return response(riderScope.body, riderScope.status);
    if (action === "push_unsubscribe") {
      const endpoint = String(body.endpoint ?? (isObject(body.subscription) ? body.subscription.endpoint ?? "" : ""));
      if (!isAllowedPushEndpoint(endpoint)) {
        return response({ ok:false, error:{ code:"PUSH_ENDPOINT_INVALID", message:"The browser push subscription is invalid." } },400);
      }
      const result = await deactivateRiderPushSubscription(user.id, riderScope.branchId, riderScope.restaurantId, endpoint);
      if (!result.ok) return response({ ok:false, error:{ code:"PUSH_UNSUBSCRIBE_FAILED", message:"Your notification subscription could not be updated. Please retry." } },503);
      return response({ ok:true, enabled:false });
    }
    const settings = await getRiderPushSettings();
    if (!settings) {
      return response({ ok:false, error:{ code:"PUSH_NOT_CONFIGURED", message:"Rider notifications are not configured yet. Keep Rider open and connected for new offers." } },503);
    }
    if (!validRiderPushSubscription(body.subscription)) {
      return response({ ok:false, error:{ code:"PUSH_SUBSCRIPTION_INVALID", message:"The browser did not provide a valid push subscription." } },400);
    }
    const result = await saveRiderPushSubscription(
      user.id,
      riderScope.branchId,
      riderScope.restaurantId,
      body.subscription,
      settings.encryptionKey,
      req.headers.get("user-agent") ?? "",
    );
    if (!result.ok) {
      return response({ ok:false, error:{ code:"PUSH_SUBSCRIBE_FAILED", message:"Your notification subscription could not be saved. Please retry." } },503);
    }
    scheduleRiderPushDispatch();
    return response({ ok:true, enabled:true });
  }


  const allowed = new Set(["assign", "picked_up", "delivered", "reject", "failed", "return_reported", "confirm_return", "manual_start", "manual_delivered"]);
  if (!allowed.has(action)) {
    return response({ ok: false, error: { code: "DELIVERY_ACTION_INVALID", message: "Supported actions: assign, accept_offer, decline_offer, picked_up, delivered, reject, failed, return_reported, confirm_return, manual_start, manual_delivered." } }, 400);
  }
  const payload: Record<string, unknown> = {
    action,
    delivery_task_id: body.delivery_task_id,
    actor_user_id: user.id,
  };
  if (action === "assign") payload.rider_user_id = body.rider_user_id;
  if (["reject", "failed", "manual_start", "manual_delivered"].includes(action)) payload.reason = body.reason ?? null;
  payload.request_id = typeof body.request_id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.request_id)
    ? body.request_id : crypto.randomUUID();

  const result = await callDeliveryRpc(payload);
  if (!result.ok) return response(result.body, result.status);
  scheduleRiderPushDispatch();
  if (["picked_up", "delivered", "reject", "failed", "return_reported"].includes(action)) {
    const riderScope = await isActiveRider(user.id);
    if (riderScope.ok) {
      let riderPresenceRefreshFailed = false;
      // Completing or releasing a delivery must recalculate availability after
      // the task leaves the Rider's active queue. Preserve the saved preference.
      if (action === "delivered" || action === "reject") {
        try {
          const presence = await setRiderPresence(user.id, riderScope.branchId, true, false);
          riderPresenceRefreshFailed = !presence.ok;
        } catch {
          riderPresenceRefreshFailed = true;
        }
      }
      const riderState = await readRiderState(user.id, riderScope.branchId);
      const payload = withRiderState(result.data, riderState);
      if (riderPresenceRefreshFailed) payload.rider_presence_refresh_required = true;
      return response(payload,200);
    }
  }
  return response(result.data, 200);
}

if (import.meta.main) {
  Deno.serve(handleDeliveryApiRequest);
}
