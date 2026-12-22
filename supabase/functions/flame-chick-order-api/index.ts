import "./catalog-v3.js";
import "./catalog-v3-deal-view.js";
import { calculateWebsiteOrder } from "./flame-chick-order-pricing.mjs";
import {
  createWebsiteOrderQuoteToken,
  verifyWebsiteOrderQuoteToken,
} from "./website-order-quote-token.mjs";
import {
  createPosCatalogLeaseToken,
  verifyPosCatalogLeaseToken,
} from "./pos-catalog-lease-token.mjs";

// Flame Chick order API v1.
// Guest website order creation plus authenticated staff POS status controls.
// All order writes are executed through service-role-only PostgreSQL RPCs.
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";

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
const WEBSITE_QUOTE_SECRET = Deno.env.get("FLAME_CHICK_WEBSITE_QUOTE_HMAC_SECRET") ?? "";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "apikey, authorization, x-client-info, content-type",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
};

function response(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, ...extraHeaders, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function rpcErrorStatus(code: string, message: string): number {
  if (code === "23505" || message.startsWith("IDEMPOTENCY_KEY_REUSED")) return 409;
  if (code === "P0002" || message.startsWith("ORDER_NOT_FOUND") || message.startsWith("FLAME_CHICK_BRANCH_NOT_FOUND")) return 404;
  if (code === "42501" || message.startsWith("STAFF_AUTH_REQUIRED") || message.startsWith("STAFF_ROLE_REQUIRED")) return 403;
  if (code === "22023" || code === "22P02") return 400;
  return 500;
}

function safeErrorCode(message: string): string {
  const first = String(message || "").split(":")[0].trim();
  return /^[A-Z0-9_]{3,64}$/.test(first) ? first : "ORDER_API_ERROR";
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

const FLAME_CHICK_MAIN_BRANCH_ID = Deno.env.get("FLAME_CHICK_MAIN_BRANCH_ID") ?? "";

async function readAsService(path: string): Promise<{ ok: true; data: unknown } | { ok: false; status: number; data: unknown }> {
  const res = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    method: "GET",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: "Bearer " + SERVICE_KEY,
      Accept: "application/json",
    },
    cache: "no-store",
  });
  const raw = await res.text();
  let data: unknown;
  try { data = raw ? JSON.parse(raw) : []; } catch { data = []; }
  return res.ok ? { ok: true, data } : { ok: false, status: res.status, data };
}


function shouldAttemptCommittedPosSyncReplay(prepared: {status:number;body:Record<string,unknown>}): boolean {
  const error=isObject(prepared.body.error)?prepared.body.error:{};
  const code=String(error.code??"");
  return new Set([
    "CATALOG_PUBLICATION_CHANGED",
    "CATALOG_PUBLICATION_UNAVAILABLE",
    "CATALOG_RUNTIME_UNAVAILABLE",
    "CATALOG_SNAPSHOT_UNAVAILABLE",
    "BRANCH_FULFILMENT_UNAVAILABLE",
    "PRODUCT_UNAVAILABLE",
    "DEAL_UNAVAILABLE",
    "DEAL_VARIANT_UNAVAILABLE",
    "POS_BRANCH_NOT_IN_CATALOG",
    "POS_ORDER_REVISION_CONFLICT",
    "POS_DELIVERY_FEE_CHANGED",
    "POS_DELIVERY_AREA_UNAVAILABLE",
    "POS_DEFAULT_DELIVERY_FEE_UNCONFIGURED",
    "DELIVERY_CONFIGURATION_UNAVAILABLE",
    "POS_RESTAURANT_CONFIGURATION_INVALID"
  ]).has(code);
}


async function lookupCommittedPosSyncReplay(
  body: Record<string,unknown>,
  context: StaffContext
): Promise<{ok:true;found:false}|{ok:true;found:true;body:Record<string,unknown>}|{ok:false;status:number;body:Record<string,unknown>}> {
  const localOrderId=typeof body.local_order_id==="string"?body.local_order_id.trim():"";
  const revision=body.local_revision;
  const fulfillmentType=String(body.fulfillment_type??"").trim().toLowerCase();
  if(!POS_ID_RE.test(localOrderId)||!Number.isSafeInteger(revision)||Number(revision)<1||
     !["delivery","pickup","dine_in"].includes(fulfillmentType)) return {ok:true,found:false};

  const clientRequestHash=await sha256Hex(stableJson(body));
  if(!/^[0-9a-f]{64}$/.test(clientRequestHash)){
    return {ok:false,status:503,body:{ok:false,error:{code:"POS_SYNC_REPLAY_HASH_FAILED",message:"The original POS request could not be verified for a safe retry."}}};
  }

  const query=new URLSearchParams();
  query.set("select","id,order_number,local_order_id,local_revision,fulfillment_type,status,payment_status,subtotal,delivery_fee,delivery_fee_waived,delivery_fee_before_waiver,delivery_fee_manual_override,delivery_fee_configured_area_snapshot,total,paid_amount,balance_due,currency_code,created_at,pos_client_request_hash");
  query.set("restaurant_id","eq."+context.restaurant_id);
  query.set("branch_id","eq."+context.branch_id);
  query.set("source","eq.pos");
  query.set("local_order_id","eq."+localOrderId);
  query.set("limit","2");
  const result=await readAsService("orders?"+query.toString());
  if(!result.ok||!Array.isArray(result.data)){
    return {ok:false,status:503,body:{ok:false,error:{code:"POS_SYNC_REPLAY_LOOKUP_UNAVAILABLE",message:"Production could not verify whether this exact POS request was already accepted. The saved order is preserved; retry synchronization when the database connection is available."}}};
  }
  const rows=result.data.filter(isObject);
  if(rows.length===0) return {ok:true,found:false};
  if(rows.length!==1){
    return {ok:false,status:503,body:{ok:false,error:{code:"POS_SYNC_REPLAY_IDENTITY_AMBIGUOUS",message:"Production returned more than one order for this POS identity. The saved request was not acknowledged."}}};
  }
  const order=rows[0];
  if(Number(order.local_revision)!==Number(revision)) return {ok:true,found:false};
  if(String(order.fulfillment_type||"").toLowerCase()!==fulfillmentType||
     String(order.local_order_id||"")!==localOrderId){
    return {ok:false,status:409,body:{ok:false,error:{code:"POS_ORDER_IDENTITY_CONFLICT",message:"This local POS order ID is linked to a different Production order or fulfilment type."}}};
  }

  const savedHash=typeof order.pos_client_request_hash==="string"?order.pos_client_request_hash:"";
  if(!/^[0-9a-f]{64}$/.test(savedHash)) return {ok:true,found:false};
  if(savedHash!==clientRequestHash){
    return {ok:false,status:409,body:{ok:false,error:{code:"POS_ORDER_REVISION_CONFLICT",message:"This revision was already accepted with different request details. The original saved operation has been preserved for Manager review."}}};
  }

  let amendmentRequestId:string|null=null;
  if(String(body.amendment_mode||"replace").trim().toLowerCase()==="append"){
    amendmentRequestId=typeof body.amendment_request_id==="string"?body.amendment_request_id.trim():"";
    if(!POS_ID_RE.test(amendmentRequestId)){
      return {ok:false,status:503,body:{ok:false,error:{code:"POS_SYNC_REPLAY_APPEND_ACK_MISSING",message:"The saved Dine-in append request is missing its original acknowledgement identity."}}};
    }
    const historyQuery=new URLSearchParams();
    historyQuery.set("select","request_id,metadata");
    historyQuery.set("order_id","eq."+String(order.id));
    historyQuery.set("request_id","eq."+amendmentRequestId);
    historyQuery.set("action","eq.pos_dine_in_items_added");
    historyQuery.set("limit","2");
    const history=await readAsService("order_status_history?"+historyQuery.toString());
    const historyRows=history.ok&&Array.isArray(history.data)?history.data.filter(isObject):[];
    const historyMetadata=historyRows.length===1&&isObject(historyRows[0].metadata)?historyRows[0].metadata:{};
    if(historyRows.length!==1||
       String(historyRows[0].request_id||"")!==amendmentRequestId||
       String(historyMetadata.local_order_id||"")!==localOrderId||
       Number(historyMetadata.local_revision)!==Number(revision)||
       Number(historyMetadata.base_server_revision)!==Number(body.base_server_revision)){
      return {ok:false,status:503,body:{ok:false,error:{code:"POS_SYNC_REPLAY_APPEND_ACK_MISSING",message:"Production has the saved revision but could not verify its exact Dine-in append acknowledgement. The operation remains queued."}}};
    }
  }

  let payment:Record<string,unknown>|null=null;
  if(isObject(body.payment)){
    const requestId=typeof body.payment.request_id==="string"?body.payment.request_id.trim():"";
    const amount=body.payment.amount;
    const method=typeof body.payment.payment_method==="string"?body.payment.payment_method.trim().toLowerCase():"";
    if(!POS_ID_RE.test(requestId)||typeof amount!=="number"||!Number.isFinite(amount)||amount<=0||
       !["cash","card","bank","wallet","other"].includes(method)){
      return {ok:false,status:503,body:{ok:false,error:{code:"POS_SYNC_REPLAY_PAYMENT_INVALID",message:"The saved payment operation could not be verified for an exact retry."}}};
    }
    const paymentQuery=new URLSearchParams();
    paymentQuery.set("select","id,amount,payment_method,status,idempotency_key");
    paymentQuery.set("order_id","eq."+String(order.id));
    paymentQuery.set("idempotency_key","eq."+requestId);
    paymentQuery.set("limit","2");
    const payments=await readAsService("payments?"+paymentQuery.toString());
    const rows=payments.ok&&Array.isArray(payments.data)?payments.data.filter(isObject):[];
    if(rows.length!==1||String(rows[0].status||"").toLowerCase()!=="succeeded"||
       Number(rows[0].amount)!==amount||
       String(rows[0].payment_method||"").toLowerCase()!==method||
       !POS_ID_RE.test(String(rows[0].id||""))){
      return {ok:false,status:503,body:{ok:false,error:{code:"POS_SYNC_REPLAY_PAYMENT_ACK_MISSING",message:"Production could not verify the exact payment ledger entry attached to this POS request. Do not collect payment again; the operation remains queued."}}};
    }
    payment={
      payment_id:rows[0].id,
      request_id:requestId,
      amount:Number(rows[0].amount),
      payment_method:String(rows[0].payment_method).toLowerCase()
    };
  }

  const responseBody:Record<string,unknown>={
    ok:true,
    already_processed:true,
    stale_revision:false,
    order_id:order.id,
    order_number:order.order_number,
    local_order_id:order.local_order_id,
    local_revision:Number(order.local_revision),
    status:order.status,
    payment_status:order.payment_status,
    fulfillment_type:order.fulfillment_type,
    subtotal:Number(order.subtotal),
    delivery_fee:Number(order.delivery_fee),
    delivery_fee_waived:order.delivery_fee_waived===true,
    delivery_fee_before_waiver:order.delivery_fee_before_waiver??null,
    delivery_fee_manual_override:order.delivery_fee_manual_override??null,
    delivery_fee_configured_area_snapshot:order.delivery_fee_configured_area_snapshot??null,
    total:Number(order.total),
    paid_amount:Number(order.paid_amount),
    balance_due:Number(order.balance_due),
    currency_code:order.currency_code,
    created_at:order.created_at,
    ...(amendmentRequestId?{amendment_request_id:amendmentRequestId}:{}),
    ...(payment||{})
  };
  return {ok:true,found:true,body:responseBody};
}


type V3CatalogContract = {
  validateSnapshot(snapshot: unknown): { ok: boolean; code?: string; message?: string };
  isBranchOrderingEnabled(snapshot: unknown, branchId: string, fulfillmentType: string): boolean;
  minorUnits(value: unknown): number | null;
  resolveProductAvailability(snapshot: unknown, branchId: string, productId: string): boolean;
  resolveVariantAvailability(snapshot: unknown, branchId: string, productId: string, variantId: string): boolean;
};
type V3DealView = {
  buildDealViewModel(snapshot: unknown, context: Record<string, unknown>, contract: V3CatalogContract): any;
  buildProductModifierGroups(snapshot: unknown, productId: string, variantId: string, contract: V3CatalogContract, options?: Record<string, unknown>): any[];
  validateModifierSelections(groups: any[], selections: Record<string, string[]>): any;
  validateDealSelections(variant: any, selections: Record<string, Array<{componentOptionId: string; quantity: number}>>): any;
};
const V3_RUNTIME = globalThis as unknown as {
  FlameChickCatalogV3?: V3CatalogContract;
  FlameChickCatalogV3DealView?: V3DealView;
};

function websiteError(code: string, message: string, status = 400) {
  return { ok:false as const, status, body:{ok:false,error:{code,message}} };
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, value => value.toString(16).padStart(2,"0")).join("");
}

function logWebsiteOrderStageFailure(stage: string, requestId: string, error: unknown): void {
  const errorName = error instanceof Error && error.name ? error.name.slice(0, 64) : "NonError";
  console.error("[website-order-stage-failure]", JSON.stringify({
    stage,
    request_id: requestId,
    error_name: errorName
  }));
}

function logWebsiteOrderDecision(
  stage: string,
  requestId: string,
  details: Record<string, string | number | boolean>
): void {
  console.error("[website-order-stage-failure]", JSON.stringify({
    stage,
    request_id: requestId,
    ...details
  }));
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return toHex(new Uint8Array(digest));
}

function normalizeCustomerPhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let digits = value.replace(/\D/g,"");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0") && digits.length >= 10 && digits.length <= 12) {
    digits = "92" + digits.slice(1);
  } else if (digits.length === 10 && digits.startsWith("3")) {
    digits = "92" + digits;
  }
  if (digits.length < 8 || digits.length > 15) return null;
  return "+" + digits;
}

async function hmacPhoneDigest(normalizedPhone: string): Promise<string | null> {
  // Derive a purpose-specific phone-digest key from the existing server-only
  // service credential. HKDF keeps this key separate from the credential's
  // other uses and removes the fragile extra Edge Function secret dependency.
  const masterSecret = SERVICE_KEY;
  const encoder = new TextEncoder();
  const masterBytes = encoder.encode(masterSecret);
  if (masterBytes.byteLength < 32) return null;
  const masterKey = await crypto.subtle.importKey(
    "raw", masterBytes, "HKDF", false, ["deriveKey"]
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode("flame-chick/production/privacy/v1"),
      info: encoder.encode("website-order-phone-digest"),
    },
    masterKey,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign"]
  );
  const signed = await crypto.subtle.sign(
    "HMAC", key, encoder.encode(normalizedPhone)
  );
  return toHex(new Uint8Array(signed));
}

async function readPublishedV3Catalog(expectedPublicationId?: string): Promise<
  {ok:true;snapshot:Record<string,unknown>;supersededAt:string|null} |
  {ok:false;status:number;body:Record<string,unknown>}
> {
  const contract = V3_RUNTIME.FlameChickCatalogV3;
  if (!SUPABASE_URL || !SERVICE_KEY || !contract) {
    return websiteError("CATALOG_RUNTIME_UNAVAILABLE","The published menu is not available.",503);
  }

  const requestedPublicationId=String(expectedPublicationId||"").trim();
  const readHistorical=!!requestedPublicationId;
  if(readHistorical&&!POS_ID_RE.test(requestedPublicationId)){
    return websiteError("POS_CATALOG_PUBLICATION_ID_INVALID","The original POS catalog publication ID is invalid.",400);
  }

  // Website quote/checkout continues to read the current publication. Authenticated
  // POS sync supplies its saved immutable publication ID and must receive that exact
  // historical snapshot; never silently substitute the current menu.
  const endpoint = new URL(
    readHistorical
      ? "/rest/v1/rpc/flame_chick_catalog_public_read_version"
      : "/rest/v1/rpc/flame_chick_catalog_public_read",
    SUPABASE_URL
  );
  const requestBody=readHistorical
    ? {p_restaurant_slug:"flame-chick",p_publication_id:requestedPublicationId}
    : {p_restaurant_slug:"flame-chick"};
  const res = await fetch(endpoint,{
    method:"POST",
    headers:{
      apikey:SERVICE_KEY,
      Authorization:"Bearer "+SERVICE_KEY,
      "Content-Type":"application/json",
      Accept:"application/json"
    },
    body:JSON.stringify(requestBody),
    cache:"no-store"
  });
  const raw = await res.text();
  let data: unknown = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  if (!res.ok || !isObject(data)) {
    return websiteError(
      readHistorical?"POS_CATALOG_PUBLICATION_READ_FAILED":"CATALOG_READ_FAILED",
      readHistorical
        ? "The original published menu could not be verified. Keep the POS order queued for retry or Manager review."
        : "The published menu could not be verified. Please try again.",
      503
    );
  }
  if (data.published !== true || !isObject(data.snapshot)) {
    return readHistorical
      ? websiteError("POS_CATALOG_PUBLICATION_UNAVAILABLE","The exact menu publication used by this POS order is not available. No replacement menu was used.",409)
      : websiteError("CATALOG_UNPUBLISHED","The Flame Chick menu is not currently published.",503);
  }
  if (
    typeof data.publicationId !== "string" ||
    !Number.isSafeInteger(data.publicationNumber) ||
    data.schemaVersion !== 3 ||
    typeof data.snapshotSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(data.snapshotSha256) ||
    typeof data.databaseNow !== "string" ||
    !Number.isFinite(Date.parse(data.databaseNow)) ||
    !Number.isFinite(Date.parse(String(data.publishedAt||""))) ||
    (readHistorical&&!Object.prototype.hasOwnProperty.call(data,"supersededAt")) ||
    (data.supersededAt!==undefined&&data.supersededAt!==null&&
      (typeof data.supersededAt!=="string"||!Number.isFinite(Date.parse(data.supersededAt))||
       Date.parse(data.supersededAt)<=Date.parse(String(data.publishedAt||""))))
  ) {
    return websiteError("CATALOG_METADATA_INVALID","The published menu metadata could not be verified.",503);
  }
  if(readHistorical&&data.publicationId!==requestedPublicationId){
    return websiteError("POS_CATALOG_PUBLICATION_MISMATCH","The catalog service did not return the exact publication requested by this POS order.",409);
  }
  const snapshot = {
    ...data.snapshot,
    versionId:"sha256:"+data.snapshotSha256,
    publicationId:data.publicationId,
    publicationNumber:data.publicationNumber,
    draftRevision:data.draftRevision,
    pricingEngineVersion:data.pricingEngineVersion,
    snapshotSha256:data.snapshotSha256,
    publishedAt:data.publishedAt,
    databaseNow:data.databaseNow
  } as Record<string,unknown>;
  const checked = contract.validateSnapshot(snapshot);
  if (!checked || checked.ok !== true) {
    return websiteError("CATALOG_INVALID","The published menu failed validation. Online ordering is temporarily unavailable.",503);
  }
  // Keep the next-publication boundary outside the strict V3 snapshot contract.
  // Pricing helpers may validate the snapshot again, so transport metadata
  // must remain a sibling value rather than an added snapshot property.
  return {
    ok:true,
    snapshot,
    supersededAt:readHistorical?(data.supersededAt??null):null
  };
}

let flameChickRestaurantCache:{expiresAt:number;value:{id:string;currencyCode:string;timezone:string}}|null=null;
async function readFlameChickRestaurant(): Promise<{id:string;currencyCode:string;timezone:string}|null> {
  if(flameChickRestaurantCache&&flameChickRestaurantCache.expiresAt>Date.now())return flameChickRestaurantCache.value;
  const query = new URLSearchParams();
  query.set("select","id,currency_code,timezone");
  query.set("slug","eq.flame-chick");
  query.set("is_active","eq.true");
  query.set("limit","1");
  const result = await readAsService("restaurants?"+query.toString());
  if(!result.ok||!Array.isArray(result.data)||result.data.length!==1)return null;
  const row = result.data[0];
  if(!isObject(row)||typeof row.id!=="string"||typeof row.currency_code!=="string"||typeof row.timezone!=="string")return null;
  const value={id:row.id,currencyCode:row.currency_code,timezone:row.timezone};
  flameChickRestaurantCache={expiresAt:Date.now()+15_000,value};
  return value;
}

async function readActiveWebsiteBranches(restaurantId:string, branchId?:string): Promise<{ok:true;branches:Array<Record<string,unknown>>}|{ok:false}> {
  const query = new URLSearchParams();
  query.set("select","id,branch_code,name,is_active,website_ordering_enabled,website_delivery_enabled,website_pickup_enabled");
  query.set("restaurant_id","eq."+restaurantId);
  query.set("is_active","eq.true");
  query.set("website_ordering_enabled","eq.true");
  if(branchId)query.set("id","eq."+branchId);
  query.set("order","branch_code.asc");
  query.set("limit","20");
  const result = await readAsService("branches?"+query.toString());
  if(!result.ok||!Array.isArray(result.data))return {ok:false};
  return {ok:true,branches:result.data.filter(isObject)};
}

async function readBranchDeliveryConfiguration(
  restaurantId: string,
  branchId: string
): Promise<{ok:true;areas:Array<Record<string,unknown>>;notListedFee:number|null}|{ok:false}> {
  const query = new URLSearchParams();
  query.set("select","id,name,name_ur,delivery_fee,sort_order");
  query.set("restaurant_id","eq."+restaurantId);
  query.set("branch_id","eq."+branchId);
  query.set("is_active","eq.true");
  query.set("order","sort_order.asc,name.asc");
  query.set("limit","100");
  const areas = await readAsService("delivery_areas?"+query.toString());
  if (!areas.ok || !Array.isArray(areas.data)) return {ok:false};
  const settingsQuery = new URLSearchParams();
  settingsQuery.set("select","not_listed_delivery_fee");
  settingsQuery.set("restaurant_id","eq."+restaurantId);
  settingsQuery.set("branch_id","eq."+branchId);
  settingsQuery.set("limit","1");
  const settings = await readAsService("branch_delivery_settings?"+settingsQuery.toString());
  if (!settings.ok || !Array.isArray(settings.data)) return {ok:false};
  const rawFee = isObject(settings.data[0]) ? settings.data[0].not_listed_delivery_fee : null;
  const parsedFee = rawFee === null || rawFee === undefined ? null : Number(rawFee);
  if (parsedFee !== null && (!Number.isFinite(parsedFee) || parsedFee < 0)) return {ok:false};
  return {ok:true,areas:areas.data.filter(isObject),notListedFee:parsedFee};
}

type WebsiteOrderQuote = {
  canonical: Record<string,unknown>;
  presentation: Record<string,unknown>;
  databaseNow: string;
};

async function buildWebsiteOrderQuote(body: Record<string,unknown>): Promise<
  {ok:true;quote:WebsiteOrderQuote} |
  {ok:false;status:number;body:Record<string,unknown>}
> {
  const catalog = await readPublishedV3Catalog();
  if (!catalog.ok) return catalog;
  const snapshot = catalog.snapshot;
  const contract = V3_RUNTIME.FlameChickCatalogV3;
  const dealView = V3_RUNTIME.FlameChickCatalogV3DealView;
  if (!contract || !dealView) return websiteError("CATALOG_RUNTIME_UNAVAILABLE","The trusted menu validator is unavailable.",503);

  const publicationId = typeof body.publication_id === "string" ? body.publication_id : body.publicationId;
  const versionId = typeof body.version_id === "string" ? body.version_id : body.versionId;
  const branchId = typeof body.branch_id === "string" ? body.branch_id : body.branchId;
  const fulfillmentType = typeof body.fulfillment_type === "string" ? body.fulfillment_type : body.fulfilmentType;
  if(typeof branchId!=="string"||!/^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(branchId)){
    return websiteError("BRANCH_NOT_FOUND","Choose a valid Flame Chick branch.",400);
  }
  const restaurant = await readFlameChickRestaurant();
  if(!restaurant)return websiteError("RESTAURANT_UNAVAILABLE","Flame Chick is not accepting online orders.",503);
  const branchRead = await readActiveWebsiteBranches(restaurant.id,branchId);
  if(!branchRead.ok)return websiteError("BRANCH_CONFIGURATION_UNAVAILABLE","Branch ordering configuration could not be verified.",503);
  const branchConfiguration = branchRead.branches[0];
  if(!branchConfiguration)return websiteError("BRANCH_FULFILMENT_UNAVAILABLE","The selected branch is not accepting website orders.",409);
  const snapshotBranches = Array.isArray(snapshot.branches)?snapshot.branches:[];
  const selectedSnapshotBranch = snapshotBranches.find((row:any)=>row&&row.branchId===branchId);
  if(!selectedSnapshotBranch)return websiteError("BRANCH_NOT_FOUND","Choose a valid published Flame Chick branch.",400);
  const pricingSnapshot = {
    ...snapshot,
    branches:snapshotBranches.map((row:any)=>row&&row.branchId===branchId?{
      ...row,
      websiteOrderingEnabled:branchConfiguration.website_ordering_enabled===true,
      websiteDeliveryEnabled:branchConfiguration.website_delivery_enabled===true,
      websitePickupEnabled:branchConfiguration.website_pickup_enabled===true
    }:row)
  };

  const sourceCustomer = isObject(body.customer) ? body.customer : {};
  const customerName = typeof sourceCustomer.name === "string" ? sourceCustomer.name.trim() : "";
  const customerPhone = normalizeCustomerPhone(sourceCustomer.phone);
  const customerEmail = typeof sourceCustomer.email === "string" ? sourceCustomer.email.trim().toLowerCase() : null;
  if (!customerName || customerName.length > 160 || !customerPhone ||
      (customerEmail && (customerEmail.length>254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(customerEmail)))) {
    return websiteError("CUSTOMER_DETAILS_INVALID","Enter a valid customer name and phone number.");
  }

  const snapshotSettings=isObject(snapshot.settings)?snapshot.settings:{};
  if(snapshotSettings.currency_code!==restaurant.currencyCode){
    return websiteError("CATALOG_CURRENCY_MISMATCH","The published menu currency does not match the active restaurant currency.",503);
  }
  const pricingRequest = {
    schemaVersion:3,
    publicationId,
    versionId,
    branchId,
    fulfilmentType:fulfillmentType,
    customer:{name:customerName,phone:customerPhone,email:customerEmail},
    notes:typeof body.notes === "string" ? body.notes.trim() : null,
    items:body.items
  };
  const priced = calculateWebsiteOrder(pricingSnapshot,pricingRequest,{contract,dealView,databaseNow:snapshot.databaseNow});
  if (!isObject(priced)) {
    return websiteError("ORDER_QUOTE_INVALID","The selected menu items could not be validated.",400);
  }
  if (priced.ok !== true) {
    const err: Record<string,unknown> = isObject(priced.error) ? priced.error : {};
    const code = String(err.code ?? "ORDER_QUOTE_INVALID");
    const status = code === "CATALOG_PUBLICATION_CHANGED" ? 409 :
      ["BRANCH_FULFILMENT_UNAVAILABLE","PRODUCT_UNAVAILABLE","DEAL_UNAVAILABLE","DEAL_VARIANT_UNAVAILABLE"].includes(code) ? 409 : 400;
    return websiteError(code,String(err.message ?? "The selected menu items could not be validated."),status);
  }
  if (!isObject(priced.data)) {
    return websiteError("ORDER_QUOTE_INVALID","The published menu could not be priced safely.",503);
  }

  const branch = {
    branchId,
    name:String(branchConfiguration.name??selectedSnapshotBranch.name??""),
    branchCode:String(branchConfiguration.branch_code??selectedSnapshotBranch.branchCode??"")
  };
  const restaurantId = restaurant.id;

  const deliveryRaw: Record<string,unknown>|null = isObject(body.delivery) ? body.delivery : null;
  let deliveryFee = 0;
  let delivery: Record<string,unknown>|null = null;
  let publicAreas: Array<Record<string,unknown>> = [];
  let notListedDeliveryFee: number|null = null;
  if (fulfillmentType === "delivery") {
    if (!deliveryRaw) return websiteError("DELIVERY_DETAILS_REQUIRED","Enter your delivery address and choose a delivery area.");
    const config = await readBranchDeliveryConfiguration(restaurantId,branchId as string);
    if (!config.ok) return websiteError("DELIVERY_CONFIGURATION_UNAVAILABLE","Delivery areas could not be loaded for this branch.",503);
    publicAreas = config.areas;
    notListedDeliveryFee = config.notListedFee;
    const selectionType = String(deliveryRaw.selection_type ?? deliveryRaw.selectionType ?? "").trim();
    const address = typeof deliveryRaw.address === "string" ? deliveryRaw.address.trim() : "";
    const instructions = typeof deliveryRaw.instructions === "string" ? deliveryRaw.instructions.trim() : "";
    if (address.length < 5 || address.length > 1000 || instructions.length > 500) {
      return websiteError("DELIVERY_ADDRESS_INVALID","Enter a complete delivery address.");
    }
    let areaId: string|null = null;
    let areaName: string;
    let otherLocality: string|null = null;
    if (selectionType === "listed_area") {
      const candidate = typeof deliveryRaw.area_id === "string" ? deliveryRaw.area_id : deliveryRaw.areaId;
      if (typeof candidate !== "string") return websiteError("DELIVERY_AREA_REQUIRED","Choose a delivery area from this branch.");
      const area = publicAreas.find(row => row.id === candidate);
      if (!area) return websiteError("DELIVERY_AREA_UNAVAILABLE","This delivery area is not currently available.",409);
      areaId = String(area.id);
      areaName = String(area.name);
      deliveryFee = Number(area.delivery_fee);
      if (!Number.isFinite(deliveryFee) || deliveryFee < 0) return websiteError("DELIVERY_FEE_INVALID","The delivery fee is not configured correctly.",503);
    } else if (selectionType === "not_listed") {
      otherLocality = typeof deliveryRaw.other_locality === "string" ? deliveryRaw.other_locality.trim() :
        typeof deliveryRaw.otherLocality === "string" ? deliveryRaw.otherLocality.trim() : "";
      if (!otherLocality || otherLocality.length>120) return websiteError("DELIVERY_LOCALITY_REQUIRED","Enter your locality for a Not Listed delivery.");
      if (notListedDeliveryFee === null) return websiteError("DELIVERY_DEFAULT_FEE_UNCONFIGURED","Not Listed delivery is not configured. Choose a listed area.",409);
      areaName = "Not Listed / Other";
      deliveryFee = notListedDeliveryFee;
    } else {
      return websiteError("DELIVERY_AREA_SELECTION_INVALID","Choose a listed area or Not Listed / Other.");
    }
    delivery = {
      selection_type:selectionType,
      area_id:areaId,
      area_name_snapshot:areaName,
      other_locality:otherLocality,
      address,
      instructions:instructions || null
    };
  } else if (fulfillmentType === "pickup") {
    if (deliveryRaw && Object.keys(deliveryRaw).length) {
      return websiteError("PICKUP_DELIVERY_FIELDS_INVALID","Pickup orders cannot include delivery details.");
    }
  } else {
    return websiteError("FULFILMENT_INVALID","Choose Delivery or Pickup.");
  }

  const subtotal = Number(priced.data.subtotal);
  const total = subtotal + deliveryFee;
  if (!Number.isFinite(subtotal)||subtotal<0||!Number.isFinite(total)||total>9999999999.99) {
    return websiteError("ORDER_TOTAL_INVALID","The order total exceeds the supported amount.");
  }
  const canonical = {
    source:"website",
    schema_version:3,
    publication_id:snapshot.publicationId,
    catalog_publication_id:snapshot.publicationId,
    catalog_version:snapshot.publicationNumber,
    version_id:snapshot.versionId,
    branch_id:branchId,
    fulfillment_type:fulfillmentType,
    currency_code:restaurant.currencyCode,
    customer_name:customerName,
    customer_phone:customerPhone,
    customer_email:customerEmail,
    notes:typeof body.notes === "string" ? body.notes.trim() || null : null,
    subtotal,
    discount_amount:0,
    delivery_fee:deliveryFee,
    total,
    delivery,
    items:priced.data.items
  };
  const presentation = {
    publicationId:snapshot.publicationId,
    publicationNumber:snapshot.publicationNumber,
    versionId:snapshot.versionId,
    branch:{id:branchId,name:branch.name,branchCode:branch.branchCode},
    fulfillmentType,
    currencyCode:restaurant.currencyCode,
    items:priced.data.items,
    subtotal,
    deliveryFee,
    total,
    delivery,
    deliveryAreas:publicAreas.map(row=>({
      id:row.id,name:row.name,nameUr:row.name_ur??null,deliveryFee:Number(row.delivery_fee)
    })),
    notListedDeliveryFee
  };
  return {ok:true,quote:{canonical,presentation,databaseNow:String(snapshot.databaseNow)}};
}


function stableJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (isObject(value)) return "{" + Object.keys(value).sort().map(key =>
    JSON.stringify(key) + ":" + stableJson(value[key])
  ).join(",") + "}";
  return JSON.stringify(value) ?? "null";
}

function websiteRequestFingerprint(body: Record<string,unknown>, normalizedPhone: string): Record<string,unknown> {
  const customer = isObject(body.customer) ? body.customer : {};
  return {
    schema_version:3,
    publication_id:body.publication_id ?? body.publicationId ?? null,
    version_id:body.version_id ?? body.versionId ?? null,
    branch_id:body.branch_id ?? body.branchId ?? null,
    fulfillment_type:body.fulfillment_type ?? body.fulfilmentType ?? null,
    customer:{
      name:typeof customer.name==="string" ? customer.name.trim() : "",
      phone:normalizedPhone,
      email:typeof customer.email==="string" ? customer.email.trim().toLowerCase() || null : null
    },
    notes:typeof body.notes==="string" ? body.notes.trim() || null : null,
    items:body.items,
    delivery:body.delivery ?? null
  };
}

async function lookupWebsiteOrderRetry(
  branchId: string,
  requestId: string,
  requestHash: string
): Promise<{ok:true;found:boolean;data?:Record<string,unknown>}|{ok:false;status:number;body:Record<string,unknown>}> {
  const result = await callRpc("flame_chick_get_website_order_by_idempotency",{
    branch_id:branchId,idempotency_key:requestId,request_hash:requestHash
  });
  if(!result.ok) return {ok:false,status:503,body:{ok:false,error:{code:"WEBSITE_ORDER_RETRY_LOOKUP_FAILED",message:"The existing checkout result could not be verified safely. Please retry shortly."}}};
  if(!isObject(result.data)||result.data.ok!==true){
    const error = isObject(result.data)&&isObject(result.data.error)?result.data.error:{};
    const code = String(error.code??"WEBSITE_ORDER_RETRY_LOOKUP_FAILED");
    return {ok:false,status:code==="WEBSITE_ORDER_IDEMPOTENCY_CONFLICT"?409:400,body:{ok:false,error:{code,message:String(error.message??"The checkout retry could not be verified.")}}};
  }
  return {ok:true,found:result.data.found===true,data:result.data};
}

async function buildWebsiteContext(): Promise<
  {ok:true;data:Record<string,unknown>}|{ok:false;status:number;body:Record<string,unknown>}
> {
  const catalog = await readPublishedV3Catalog();
  if(!catalog.ok)return catalog;
  const snapshot = catalog.snapshot;
  const restaurant=await readFlameChickRestaurant();
  if(!restaurant)return websiteError("RESTAURANT_UNAVAILABLE","Flame Chick is not accepting online orders.",503);
  const branchRead=await readActiveWebsiteBranches(restaurant.id);
  if(!branchRead.ok)return websiteError("BRANCH_CONFIGURATION_UNAVAILABLE","Branch ordering options could not be loaded.",503);
  const branches: Array<Record<string,unknown>> = [];
  for(const branch of branchRead.branches){
    const branchId = typeof branch.id==="string"?branch.id:"";
    if(!branchId)continue;
    const config = await readBranchDeliveryConfiguration(restaurant.id,branchId);
    if(!config.ok)return websiteError("DELIVERY_CONFIGURATION_UNAVAILABLE","Branch ordering options could not be loaded.",503);
    branches.push({
      id:branchId,
      name:typeof branch.name==="string"?branch.name:"",
      branchCode:typeof branch.branch_code==="string"?branch.branch_code:"",
      websiteDeliveryEnabled:branch.website_delivery_enabled===true,
      websitePickupEnabled:branch.website_pickup_enabled===true,
      deliveryAreas:config.areas.map(row=>({
        id:row.id,name:row.name,nameUr:row.name_ur??null,deliveryFee:Number(row.delivery_fee)
      })),
      notListedDeliveryFee:config.notListedFee
    });
  }
  const settings=isObject(snapshot.settings)?snapshot.settings:{};
  return {ok:true,data:{
    schemaVersion:3,
    publicationId:snapshot.publicationId,
    publicationNumber:snapshot.publicationNumber,
    versionId:snapshot.versionId,
    databaseNow:snapshot.databaseNow,
    currencyCode:settings.currency_code??null,
    branches
  }};
}

type StaffContext = {
  user_id: string;
  role: string;
  branch_id: string;
  restaurant_id: string;
  roles: Array<{ role: string; branch_id: string | null }>;
};

const STAFF_CONTEXT_CACHE_TTL_MS=15_000;
const staffContextCache=new Map<string,{expiresAt:number;value:StaffContext}>();
async function resolveStaffContext(userId: string): Promise<StaffContext | null> {
  if (!userId || !SUPABASE_URL || !SERVICE_KEY) return null;
  const cached=staffContextCache.get(userId);
  if(cached&&cached.expiresAt>Date.now())return cached.value;
  if(cached)staffContextCache.delete(userId);

  // Auth user validation remains per request. This private RPC returns the
  // restaurant, active role rows and active branches in one PostgREST call.
  const projectionResponse=await fetch(SUPABASE_URL+"/rest/v1/rpc/flame_chick_get_staff_context",{
    method:"POST",
    headers:{apikey:SERVICE_KEY,Authorization:"Bearer "+SERVICE_KEY,"Content-Type":"application/json",Accept:"application/json"},
    body:JSON.stringify({p_user_id:userId}),
    cache:"no-store",
  });
  if(!projectionResponse.ok)return null;
  const projection:unknown=await projectionResponse.json().catch(()=>null);
  if(!isObject(projection)||typeof projection.restaurant_id!=="string")return null;
  const restaurantId=projection.restaurant_id;
  const roleRows=Array.isArray(projection.role_rows)?projection.role_rows.filter((row):row is Record<string,unknown> =>
    isObject(row)&&row.restaurant_id===restaurantId&&typeof row.role_key==="string"&&
    ["owner","admin","manager","cashier","rider"].includes(row.role_key)&&row.is_active===true&&
    (row.branch_id===null||typeof row.branch_id==="string")
  ): [];
  const branches=Array.isArray(projection.branches)?projection.branches.filter((row):row is Record<string,unknown> =>
    isObject(row)&&typeof row.id==="string"&&row.is_active===true
  ): [];
  if(!roleRows.length||!branches.length)return null;

  const globalRoles=roleRows.filter(row=>row.branch_id===null);
  const branchScopedRoles=roleRows.filter(row=>typeof row.branch_id==="string");
  const validBranchRoles=branchScopedRoles.filter(row=>branches.some(branch=>branch.id===row.branch_id));
  const scopedBranchIds=[...new Set(validBranchRoles.map(row=>String(row.branch_id)))];
  const scopedRoleKeys=[...new Set(validBranchRoles.map(row=>String(row.role_key)))];
  if(globalRoles.length&&(globalRoles.length!==1||branchScopedRoles.length>0))return null;
  if(!globalRoles.length&&(scopedBranchIds.length!==1||scopedRoleKeys.length!==1))return null;
  const usableRoles=[...globalRoles,...validBranchRoles];
  if(!usableRoles.length)return null;

  // This first release is single-branch. Refuse to guess if a global role would
  // need to choose between multiple active branches.
  if(globalRoles.length&&branches.length!==1)return null;
  const priority:Record<string,number>={owner:1,admin:2,manager:3,cashier:4,rider:5};
  usableRoles.sort((a,b)=>(priority[String(a.role_key)]??99)-(priority[String(b.role_key)]??99));
  const selected=usableRoles[0];
  const branchId=typeof selected.branch_id==="string"?selected.branch_id:String(branches[0].id);
  if(!branches.some(branch=>branch.id===branchId))return null;

  const context:StaffContext={
    user_id:userId,
    role:String(selected.role_key),
    branch_id:branchId,
    restaurant_id:restaurantId,
    roles:usableRoles.map(row=>({role:String(row.role_key),branch_id:typeof row.branch_id==="string"?row.branch_id:null})),
  };
  staffContextCache.set(userId,{expiresAt:Date.now()+STAFF_CONTEXT_CACHE_TTL_MS,value:context});
  if(staffContextCache.size>128)staffContextCache.delete(staffContextCache.keys().next().value as string);
  return context;
}

async function verifyStaffRole(
  userId: string,
  _token: string,
  _apiKey: string,
  allowedRoles: string[],
): Promise<boolean> {
  const context = await resolveStaffContext(userId);
  return !!context && allowedRoles.includes(context.role);
}

function getClientIp(req: Request): string {
  // Best-effort secondary signal only. Do not trust X-Forwarded-For from browser clients.
  const candidate = (req.headers.get("cf-connecting-ip") ?? "").trim();
  return candidate.length <= 45 && /^[0-9a-fA-F:.]+$/.test(candidate) ? candidate : "";
}

async function callRpc(name: "flame_chick_create_order" | "flame_chick_create_website_order" | "flame_chick_get_website_order_by_idempotency" | "flame_chick_update_order_status" | "flame_chick_check_website_order_rate_limit" | "flame_chick_collect_order_payment" | "flame_chick_sync_pos_order" | "flame_chick_pos_settle_dinein_payment", payload: Record<string, unknown>) {
  const res = await fetch(SUPABASE_URL + "/rest/v1/rpc/" + name, {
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
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { message: text.slice(0, 500) }; }
  if (!res.ok) {
    const err = isObject(data) ? data : {};
    const message = String(err.message ?? err.details ?? ("Database request failed (" + res.status + ")"));
    const code = String(err.code ?? "");
    return {
      ok: false as const,
      status: rpcErrorStatus(code, message),
      body: { ok: false, error: { code: safeErrorCode(message), message: message.split(":").slice(1).join(":").trim() || "The order request could not be completed." } },
    };
  }
  return { ok: true as const, data };
}

async function readOrderBoard(board: string, limit: number, branchId: string, filters: { orderId?: string; localOrderId?: string; source?: string; fulfillmentType?: string } = {}) {
  const allowedBoards: Record<string, string[]> = {
    orders: ["new", "accepted"],
    preparing: ["preparing", "ready"],
    open_dinein: ["new", "accepted", "preparing", "ready", "served"],
    out_for_delivery: ["out_for_delivery"],
    active: ["new", "accepted", "preparing", "ready", "out_for_delivery", "delivered"],
    all: ["new", "accepted", "preparing", "ready", "out_for_delivery", "delivered", "collected", "served", "completed", "rejected", "cancelled", "returned"],
  };
  const statuses = allowedBoards[board];
  if (!statuses) {
    return { ok: false as const, status: 400, body: { ok: false, error: { code: "BOARD_INVALID", message: "Choose orders, preparing, out_for_delivery, active or all." } } };
  }

  const query = new URLSearchParams();
  query.set(
    "select",
    "id,branch_id,order_number,local_order_id,local_revision,source,source_reference,fulfillment_type,status,customer_name,customer_phone,customer_email,delivery_address,delivery_area_id,delivery_area_name_snapshot,delivery_area_fee_snapshot,delivery_fee_waived,delivery_fee_before_waiver,delivery_fee_manual_override,delivery_fee_configured_area_snapshot,delivery_instructions,table_reference,table_label_snapshot,subtotal,discount_amount,delivery_fee,total,paid_amount,balance_due,currency_code,payment_status,payment_method_summary,proposed_payment_method,notes,internal_notes,catalog_publication_id,catalog_version,placed_at,created_at,updated_at,accepted_at,preparing_at,ready_at,out_for_delivery_at,delivered_at,collected_at,served_at,completed_at,rejected_at,cancelled_at,rejection_reason,cancellation_reason,cashier_id,pos_device_id,register_session_id,last_status_changed_by,last_status_actor_type,last_status_change_reason,order_items(id,line_number,product_id,product_variant_id,deal_id,quantity,product_name_snapshot,variant_label_snapshot,deal_title_snapshot,unit_price_snapshot,discount_amount,line_total,item_notes,item_snapshot,order_item_modifiers(id,order_item_component_id,modifier_group_id,modifier_id,quantity,modifier_group_name_snapshot,modifier_name_snapshot,unit_price_snapshot,total_price_snapshot,modifier_snapshot),order_item_components(id,deal_component_id,component_type,selected_product_id,selected_variant_id,selected_drink_option_id,quantity,name_snapshot,variant_snapshot,volume_snapshot,unit_price_snapshot,component_snapshot,order_item_modifiers(id,modifier_group_id,modifier_id,quantity,modifier_group_name_snapshot,modifier_name_snapshot,unit_price_snapshot,total_price_snapshot,modifier_snapshot))),delivery_tasks(id,status,recipient_name_snapshot,recipient_phone_snapshot,address_snapshot,area_name_snapshot,delivery_fee_snapshot,delivery_instructions_snapshot,dispatch_started_at,assigned_at,picked_up_at,out_for_delivery_at,delivered_at,failed_at,failure_reason)"
  );
  query.set("branch_id", "eq." + branchId);
  query.set("status", "in.(" + statuses.join(",") + ")");
  if (filters.orderId) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(filters.orderId)) {
      return { ok:false as const, status:400, body:{ok:false,error:{code:"ORDER_ID_INVALID",message:"A valid order id is required."}} };
    }
    query.set("id", "eq." + filters.orderId);
  }
  if (filters.localOrderId) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(filters.localOrderId)) {
      return { ok:false as const, status:400, body:{ok:false,error:{code:"LOCAL_ORDER_ID_INVALID",message:"A valid POS local order ID is required."}} };
    }
    query.set("local_order_id", "eq." + filters.localOrderId);
  }
  if (filters.source && ["website","pos","whatsapp","phone","third_party","manual","other"].includes(filters.source)) {
    query.set("source", "eq." + filters.source);
  }
  if (filters.fulfillmentType && ["delivery","pickup","dine_in"].includes(filters.fulfillmentType)) {
    query.set("fulfillment_type", "eq." + filters.fulfillmentType);
  }
  if(board==="open_dinein"&&(filters.source!=="pos"||filters.fulfillmentType!=="dine_in")){
    return {ok:false as const,status:400,body:{ok:false,error:{code:"DINE_IN_BOARD_FILTER_REQUIRED",message:"The active Dine-in board requires the POS source and Dine-in fulfilment."}}};
  }
  query.set("order", "created_at.desc");
  query.set("limit", String(Math.max(1, Math.min(limit, 100))));
  const result = await readAsService("orders?" + query.toString());
  if (!result.ok) {
    const err = isObject(result.data) ? result.data : {};
    const msg = String(err.message ?? ("Unable to load Flame Chick orders (" + result.status + ")."));
    return { ok:false as const, status:500, body:{ok:false,error:{code:"ORDER_READ_FAILED",message:msg}} };
  }
  return { ok:true as const, data:result.data };
}
 
async function readOrderHistory(branchId:string,limit:number,filters:{source?:string;cancelled?:boolean;beforeCreatedAt?:string;beforeId?:string}={}) {
  const pageSize=Math.max(1,Math.min(Math.trunc(limit)||15,15));
  const query=new URLSearchParams();
  // Summary only: no item/modifier/component/task nesting on a History list request.
  query.set("select","id,branch_id,order_number,local_order_id,local_revision,source,fulfillment_type,status,customer_name,customer_phone,delivery_address,delivery_area_name_snapshot,table_reference,table_label_snapshot,subtotal,discount_amount,delivery_fee,delivery_fee_waived,delivery_fee_before_waiver,delivery_fee_manual_override,delivery_fee_configured_area_snapshot,total,paid_amount,balance_due,currency_code,payment_status,payment_method_summary,proposed_payment_method,notes,placed_at,created_at,updated_at");
  query.set("branch_id","eq."+branchId);
  if(filters.source){
    if(!["pos","website"].includes(filters.source))return {ok:false as const,status:400,body:{ok:false,error:{code:"HISTORY_SOURCE_INVALID",message:"Choose POS, Website or All orders."}}};
    query.set("source","eq."+filters.source);
  }
  if(filters.cancelled)query.set("status","in.(cancelled,returned)");
  if(filters.beforeCreatedAt||filters.beforeId){
    const time=Date.parse(filters.beforeCreatedAt||"");
    if(!Number.isFinite(time)||!filters.beforeId||!POS_ID_RE.test(filters.beforeId))
      return {ok:false as const,status:400,body:{ok:false,error:{code:"HISTORY_CURSOR_INVALID",message:"The History page cursor is invalid. Refresh the list and try again."}}};
    const iso=new Date(time).toISOString();
    query.set("or","(created_at.lt."+iso+",and(created_at.eq."+iso+",id.lt."+filters.beforeId+"))");
  }
  query.set("order","created_at.desc,id.desc");
  query.set("limit",String(pageSize));
  const result=await readAsService("orders?"+query.toString());
  if(!result.ok||!Array.isArray(result.data)){
    const err=isObject(result.data)?result.data:{};
    return {ok:false as const,status:500,body:{ok:false,error:{code:"HISTORY_READ_FAILED",message:String(err.message??"Unable to load Flame Chick order history.")}}};
  }
  const rows=result.data.filter(isObject);
  const last=rows.length?rows[rows.length-1]:null;
  return {ok:true as const,data:rows,hasMore:rows.length===pageSize,nextCursor:last?{created_at:String(last.created_at??""),id:String(last.id??"")}:null};
}

export 
const POS_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function buildStaffPosSyncPayload(
  body: Record<string, unknown>,
  context: StaffContext,
  actorId: string,
): Promise<{ok:true;payload:Record<string,unknown>;presentation:Record<string,unknown>}|{ok:false;status:number;body:Record<string,unknown>}> {
  const requestedPublicationId=typeof body.publication_id==="string"?body.publication_id.trim():"";
  if(!POS_ID_RE.test(requestedPublicationId)){
    return websiteError("POS_CATALOG_PUBLICATION_ID_INVALID","The exact V3 catalog publication used by this POS order is required.",400);
  }
  const fulfillmentType = String(body.fulfillment_type ?? "").trim().toLowerCase();
  if(!["delivery","pickup","dine_in"].includes(fulfillmentType)){
    return websiteError("POS_ORDER_FULFILLMENT_INVALID","A supported POS fulfilment type is required.",400);
  }
  if(body.dine_in_lifecycle_version!==undefined&&
     (fulfillmentType!=="dine_in"||Number(body.dine_in_lifecycle_version)!==2)){
    return websiteError("POS_DINE_IN_LIFECYCLE_INVALID","The Dine-in lifecycle marker is not supported for this order.",400);
  }
  const isLocalFirstDineInV2=
    fulfillmentType==="dine_in"&&Number(body.dine_in_lifecycle_version)===2;
  // Only the explicitly versioned local-first Dine-in lifecycle selects its
  // immutable historical publication. Legacy Dine-in retains the current
  // publication behavior; Takeaway and Delivery are unchanged.
  const catalog = await readPublishedV3Catalog(
    isLocalFirstDineInV2?requestedPublicationId:undefined
  );
  if (!catalog.ok) return catalog;
  const snapshot = catalog.snapshot;
  const contract = V3_RUNTIME.FlameChickCatalogV3;
  const dealView = V3_RUNTIME.FlameChickCatalogV3DealView;
  if (!contract || !dealView) return websiteError("CATALOG_RUNTIME_UNAVAILABLE","The trusted V3 pricing runtime is unavailable.",503);

  const localOrderId = typeof body.local_order_id === "string" ? body.local_order_id.trim() : "";
  const revision = body.local_revision;
  // Lease and browser-clock fields are transport/authentication metadata, not
  // order content. Excluding them keeps request fingerprints stable when a
  // lease is refreshed or a client tampers with ignored clock fields.
  const fingerprintBody={...body};
  if(isLocalFirstDineInV2){
    delete fingerprintBody.catalog_lease_token;
    delete fingerprintBody.catalog_database_now;
    delete fingerprintBody.pos_created_at;
  }
  const clientRequestHash = await sha256Hex(stableJson(fingerprintBody));
  if (!POS_ID_RE.test(localOrderId) || !Number.isSafeInteger(revision) || Number(revision) < 1) {
    return websiteError("POS_ORDER_IDENTITY_INVALID","A UUID local order ID and positive revision are required.",400);
  }
  // The client clock is never used to authorize V2 offline menu or deal eligibility.
  // Legacy Dine-in may still carry an optional display timestamp, but local-first
  // V2 must use the HMAC-authenticated server-issued catalog lease below.
  let posCreatedAt: string | null = null;
  if (!isLocalFirstDineInV2 && body.pos_created_at !== undefined && body.pos_created_at !== null) {
    if (fulfillmentType !== "dine_in") {
      return websiteError("POS_CREATED_AT_FULFILLMENT_INVALID","The original POS creation time is only valid for Dine-in orders.",400);
    }
    const rawCreatedAt = typeof body.pos_created_at === "string" ? body.pos_created_at.trim() : "";
    const createdAtMs = rawCreatedAt ? Date.parse(rawCreatedAt) : NaN;
    if (!rawCreatedAt || !Number.isFinite(createdAtMs)) {
      return websiteError("POS_CREATED_AT_INVALID","The original POS creation time is invalid.",400);
    }
    posCreatedAt = new Date(createdAtMs).toISOString();
  }

  let pricingDatabaseNow=String(snapshot.databaseNow||"");
  let catalogLeaseIssuerUserId:string|null=null;
  if(isLocalFirstDineInV2){
    const leaseToken=typeof body.catalog_lease_token==="string"?body.catalog_lease_token.trim():"";
    const lease=await verifyPosCatalogLeaseToken({
      token:leaseToken,
      secret:SERVICE_KEY,
      databaseNow:String(snapshot.databaseNow||""),
      supersededAt:catalog.supersededAt,
      allowExpiredForSync:true,
      expected:{
        // The signed subject is the original authorization issuer. The
        // current request has already been authenticated and resolved to an
        // active authorized staff role for this exact branch; a different
        // cashier on the same branch may safely resume this saved order.
        restaurantId:context.restaurant_id,
        branchId:context.branch_id,
        publicationId:String(snapshot.publicationId),
        publicationNumber:Number(snapshot.publicationNumber),
        versionId:String(snapshot.versionId),
        snapshotSha256:String(snapshot.snapshotSha256),
        publishedAt:String(snapshot.publishedAt)
      }
    });
    if(!lease.ok){
      return websiteError(
        lease.code||"POS_CATALOG_LEASE_INVALID",
        "The saved offline Dine-in catalog proof could not be verified for this restaurant, branch or original menu publication. The order was not repriced.",
        409
      );
    }
    if(!POS_ID_RE.test(lease.claims.sub)){
      return websiteError("POS_CATALOG_LEASE_SUBJECT_INVALID","The original catalog authorization issuer could not be verified.",409);
    }
    catalogLeaseIssuerUserId=lease.claims.sub;
    // Deal schedule eligibility uses the server time embedded in the signed lease,
    // never pos_created_at or catalog_database_now supplied by the browser.
    pricingDatabaseNow=lease.claims.issued_at;
  }

  if (context.role === "rider" || !["owner","admin","manager","cashier"].includes(context.role)) {
    return websiteError("POS_STAFF_ROLE_REQUIRED","An active Cashier, Manager, Admin or Owner role is required to synchronize POS orders.",403);
  }

  const customerInput = isObject(body.customer) ? body.customer : {};
  const customerName = typeof customerInput.name === "string" ? customerInput.name.trim() : "";
  const customerPhone = typeof customerInput.phone === "string" ? customerInput.phone.trim() : "";
  const customerEmail = typeof customerInput.email === "string" ? customerInput.email.trim() || null : null;
  if (!customerName || customerName.length > 160 ||
      (customerPhone && (customerPhone.length < 3 || customerPhone.length > 32)) ||
      (fulfillmentType === "delivery" && customerPhone.length < 3) ||
      (customerEmail && (customerEmail.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(customerEmail)))) {
    return websiteError("CUSTOMER_DETAILS_INVALID","Enter a valid customer name and phone number; Delivery requires a phone number.",400);
  }

  const snapshotBranch = Array.isArray(snapshot.branches)
    ? snapshot.branches.find((row:any)=>row && row.branchId===context.branch_id)
    : null;
  if (!snapshotBranch || snapshot.restaurantId !== context.restaurant_id) {
    return websiteError("POS_BRANCH_NOT_IN_CATALOG","Your authorized branch is not present in the current published Flame Chick catalog.",409);
  }
  const restaurant = await readFlameChickRestaurant();
  const snapshotSettings = isObject(snapshot.settings) ? snapshot.settings : null;
  if (!restaurant || restaurant.id !== context.restaurant_id || !snapshotSettings ||
      restaurant.currencyCode !== snapshotSettings.currency_code) {
    return websiteError("POS_RESTAURANT_CONFIGURATION_INVALID","The active restaurant or catalog currency could not be verified.",503);
  }

  const pricingRequest = {
    schema_version:3,
    publication_id:body.publication_id,
    version_id:body.version_id,
    branch_id:context.branch_id,
    fulfillment_type:fulfillmentType,
    customer:{name:customerName,phone:customerPhone || null,email:customerEmail},
    notes:typeof body.notes === "string" ? body.notes.trim() : null,
    items:body.items
  };
  const priced = calculateWebsiteOrder(snapshot,pricingRequest,{
    contract,dealView,databaseNow:pricingDatabaseNow,staffPos:true,staffPosRole:context.role
  });
  if (!isObject(priced)) return websiteError("POS_PRICING_INVALID","The POS cart could not be priced safely.",400);
  if (priced.ok !== true) {
    const err: Record<string,unknown> = isObject(priced.error) ? priced.error : {};
    const code = String(err.code ?? "POS_PRICING_INVALID");
    const status = ["CATALOG_PUBLICATION_CHANGED","BRANCH_FULFILMENT_UNAVAILABLE","PRODUCT_UNAVAILABLE","DEAL_UNAVAILABLE","DEAL_VARIANT_UNAVAILABLE"].includes(code) ? 409 : 400;
    return websiteError(code,String(err.message ?? "The POS cart could not be validated against the published menu."),status);
  }

  let deliveryFee = 0;
  let deliveryFeeBeforeWaiver: number|null = null;
  let deliveryFeeWaived = false;
  let manualDeliveryFeeOverride:number|null=null;
  let delivery: Record<string,unknown>|null = null;
  if (fulfillmentType === "delivery") {
    const input = isObject(body.delivery) ? body.delivery : {};
    if (input.free_delivery !== undefined && typeof input.free_delivery !== "boolean") {
      return websiteError("POS_DELIVERY_FREE_FLAG_INVALID","Free Delivery must be a true or false setting.",400);
    }
    const hasManualFeeOverride=Object.prototype.hasOwnProperty.call(input,"manual_fee_override");
    if(hasManualFeeOverride){
      if(typeof input.manual_fee_override!=="number"||!Number.isFinite(input.manual_fee_override)||
         input.manual_fee_override<0||input.manual_fee_override>9999999999.99||
         Math.round(input.manual_fee_override*100)!==input.manual_fee_override*100){
        return websiteError("POS_DELIVERY_MANUAL_OVERRIDE_INVALID","Manual delivery charge must be a non-negative amount with no more than two decimal places.",400);
      }
      if(input.free_delivery===true){
        return websiteError("POS_DELIVERY_MANUAL_OVERRIDE_CONFLICT","Choose either a manual delivery charge or Free Delivery, not both.",400);
      }
      manualDeliveryFeeOverride=input.manual_fee_override;
    }
    const selectionType = String(input.selection_type ?? "").trim().toLowerCase();
    const address = typeof input.address === "string" ? input.address.trim() : "";
    const instructions = typeof input.instructions === "string" ? input.instructions.trim() : "";
    if (address.length < 5 || address.length > 1000 || instructions.length > 500) {
      return websiteError("POS_DELIVERY_ADDRESS_INVALID","Enter a complete delivery address.",400);
    }
    const config = await readBranchDeliveryConfiguration(context.restaurant_id,context.branch_id);
    if (!config.ok) return websiteError("DELIVERY_CONFIGURATION_UNAVAILABLE","Delivery configuration could not be verified for this branch.",503);
    let areaId: string|null = null;
    let areaName = "";
    let otherLocality: string|null = null;
    if (selectionType === "listed_area") {
      const candidate = typeof input.area_id === "string" ? input.area_id.trim() : "";
      if (!POS_ID_RE.test(candidate)) return websiteError("POS_DELIVERY_AREA_REQUIRED","Choose a listed delivery area.",400);
      const area = config.areas.find(row => row.id === candidate);
      if (!area) return websiteError("POS_DELIVERY_AREA_UNAVAILABLE","The selected delivery area is not active for this branch.",409);
        const fee = Number(area.delivery_fee);
      if (!Number.isFinite(fee) || fee < 0) return websiteError("POS_DELIVERY_FEE_INVALID","The delivery area fee is not configured correctly.",503);
      areaId = String(area.id);
      areaName = String(area.name);
      deliveryFee = fee;
    } else if (selectionType === "not_listed") {
      otherLocality = typeof input.other_locality === "string" ? input.other_locality.trim() : "";
      if (!otherLocality || otherLocality.length > 120) return websiteError("POS_DELIVERY_LOCALITY_REQUIRED","Enter the locality for a Not Listed delivery.",400);
      if (config.notListedFee === null) return websiteError("POS_DEFAULT_DELIVERY_FEE_UNCONFIGURED","The Not Listed delivery fee is not configured for this branch.",409);
      areaName = "Not Listed / Other";
      deliveryFee = config.notListedFee;
    } else {
      return websiteError("POS_DELIVERY_SELECTION_INVALID","Choose a listed area or Not Listed / Other.",400);
    }
    deliveryFeeBeforeWaiver = deliveryFee;
    if(input.fee_snapshot!==undefined){
      if(typeof input.fee_snapshot!=="number"||!Number.isFinite(input.fee_snapshot)||
         input.fee_snapshot<0||Math.round(input.fee_snapshot*100)!==input.fee_snapshot*100){
        return websiteError("POS_DELIVERY_FEE_SNAPSHOT_INVALID","The saved Delivery fee snapshot is invalid. Refresh the order and confirm the fee before sending it.",400);
      }
      if(Number(input.fee_snapshot)!==deliveryFeeBeforeWaiver){
        return websiteError("POS_DELIVERY_FEE_CHANGED",
          "The configured Delivery fee changed from Rs. "+input.fee_snapshot+" to Rs. "+deliveryFeeBeforeWaiver+". Refresh the order and confirm the updated receipt before sending it.",409);
      }
    }
    deliveryFeeWaived = input.free_delivery === true;
    if (deliveryFeeWaived) deliveryFee = 0;
    else if(manualDeliveryFeeOverride!==null) deliveryFee=manualDeliveryFeeOverride;
    delivery = {
      selection_type:selectionType,
      area_id:areaId,
      area_name_snapshot:areaName,
      other_locality:otherLocality,
      address,
      instructions:instructions || null,
      free_delivery:deliveryFeeWaived,
      fee_snapshot:deliveryFeeBeforeWaiver,
      ...(manualDeliveryFeeOverride!==null?{manual_fee_override:manualDeliveryFeeOverride}:{})
    };
  } else if (body.delivery !== undefined && body.delivery !== null) {
    return websiteError("POS_NON_DELIVERY_FIELDS_INVALID","Dine-in and Takeaway orders cannot contain delivery details.",400);
  }

  const subtotal=Number(priced.data.subtotal);
  const total=subtotal+deliveryFee;
  if(!Number.isFinite(subtotal)||subtotal<0||!Number.isFinite(total)||total>9999999999.99){
    return websiteError("POS_ORDER_TOTAL_INVALID","The server-calculated order total is invalid.",400);
  }

  const amendmentMode=typeof body.amendment_mode==="string"?body.amendment_mode.trim().toLowerCase():"replace";
  const baseServerRevision=body.base_server_revision;
  if(!["replace","append"].includes(amendmentMode)){
    return websiteError("POS_DINE_IN_AMENDMENT_MODE_INVALID","The Dine-in amendment mode is invalid.",400);
  }
  let fullOrderPriced:any=null;
  let fullOrderData:Record<string,unknown>={};
  let fullOrderSubtotal=subtotal;
  let fullOrderTotal=subtotal+deliveryFee;
  if(amendmentMode==="append"){
    const amendmentRequestId=typeof body.amendment_request_id==="string"?body.amendment_request_id.trim():"";
    if(fulfillmentType!=="dine_in"||!Number.isSafeInteger(baseServerRevision)||Number(baseServerRevision)<1||
       Number(revision)!==Number(baseServerRevision)+1||!POS_ID_RE.test(amendmentRequestId)||
       !Array.isArray(body.full_order_items)||body.full_order_items.length<2||body.full_order_items.length>100){
      return websiteError("POS_DINE_IN_APPEND_INVALID","Adding items requires a valid unpaid Dine-in check, current Production revision, stable request ID and full final cart.",400);
    }
    const fullPricingRequest={...pricingRequest,items:body.full_order_items};
    fullOrderPriced=calculateWebsiteOrder(snapshot,fullPricingRequest,{
      contract,dealView,databaseNow:pricingDatabaseNow,staffPos:true,staffPosRole:context.role
    });
    if(!isObject(fullOrderPriced)||fullOrderPriced.ok!==true){
      const err=isObject(fullOrderPriced?.error)?fullOrderPriced.error:{};
      return websiteError(String(err.code??"POS_DINE_IN_FULL_CART_INVALID"),
        String(err.message??"The complete Dine-in cart could not be verified."),400);
    }
    fullOrderData=fullOrderPriced.data as Record<string,unknown>;
    fullOrderSubtotal=Number(fullOrderData.subtotal);
    fullOrderTotal=fullOrderSubtotal;
    if(!Number.isFinite(fullOrderSubtotal)||fullOrderSubtotal<=subtotal||fullOrderSubtotal>9999999999.99){
      return websiteError("POS_DINE_IN_APPEND_TOTAL_INVALID","The complete Dine-in cart total does not include valid additional items.",400);
    }
  }else if(body.base_server_revision!==undefined||body.full_order_items!==undefined||body.amendment_request_id!==undefined){
    return websiteError("POS_DINE_IN_APPEND_INVALID","A base Production revision is only valid for an append-only Dine-in amendment.",400);
  }



  const proposedPaymentRaw=typeof body.proposed_payment_method==="string"?body.proposed_payment_method.trim().toLowerCase():"";
  const proposedPaymentMethod=fulfillmentType==="delivery"?(proposedPaymentRaw||null):null;
  if((proposedPaymentMethod!==null&&!['cod','cash','card','online'].includes(proposedPaymentMethod))||(fulfillmentType!=="delivery"&&proposedPaymentRaw)){
    return websiteError("POS_DELIVERY_PAYMENT_PREFERENCE_INVALID","Delivery payment preference must be COD, Cash, Card or Online and is not valid for other order types.",400);
  }
  const tableReference = typeof body.table_reference === "string" ? body.table_reference.trim() || null : null;
  const tableLabel = typeof body.table_label_snapshot === "string" ? body.table_label_snapshot.trim() || null : null;
  const kitchenTiming = typeof body.kitchen_timing === "string" ? body.kitchen_timing.trim().toLowerCase() || null : null;
  const scheduledFor = typeof body.scheduled_for === "string" ? body.scheduled_for : null;
  const prepareAt = typeof body.prepare_at === "string" ? body.prepare_at : null;
  if (tableReference && tableReference.length > 120 || tableLabel && tableLabel.length > 120) {
    return websiteError("POS_TABLE_REFERENCE_INVALID","The selected table reference is too long.",400);
  }
  if (fulfillmentType !== "dine_in" && (tableReference || tableLabel || kitchenTiming || scheduledFor || prepareAt)) {
    return websiteError("POS_TABLE_FIELDS_INVALID","Table and scheduling fields are only valid for Dine-in.",400);
  }
  if (fulfillmentType === "dine_in" && !tableReference && kitchenTiming !== "schedule") {
    return websiteError("POS_TABLE_REQUIRED","Choose a table before saving a Dine-in check.",400);
  }

  let posPayment: Record<string,unknown>|null = null;
  if (body.payment !== undefined && body.payment !== null) {
    if (fulfillmentType === "delivery" || !isObject(body.payment)) {
      return websiteError("POS_PAYMENT_FULFILLMENT_INVALID","Delivery payment must be collected by the Cashier after the Rider marks the order Delivered.",400);
    }
    const requestId = typeof body.payment.request_id === "string" ? body.payment.request_id.trim() : "";
    const amount = body.payment.amount;
    const method = typeof body.payment.payment_method === "string" ? body.payment.payment_method.trim().toLowerCase() : "";
    if (!POS_ID_RE.test(requestId) || typeof amount !== "number" || !Number.isFinite(amount) ||
        amount <= 0 || amount > fullOrderTotal || Math.round(amount * 100) !== amount * 100 ||
        !["cash","card","bank"].includes(method)) {
      return websiteError("POS_PAYMENT_REQUEST_INVALID","The POS payment request must contain a unique UUID, valid amount and Cash, Card or Bank method.",400);
    }
    posPayment = {request_id:requestId,amount,payment_method:method};
  }

  if(!/^[0-9a-f]{64}$/.test(clientRequestHash)){
    return websiteError("POS_REQUEST_HASH_FAILED","The original POS request could not be secured for safe retry.",503);
  }

  const canonical: Record<string,unknown> = {
    source:"pos",
    client_request_hash:clientRequestHash,
    restaurant_id:context.restaurant_id,
    branch_id:context.branch_id,
    actor_user_id:actorId,
    ...(catalogLeaseIssuerUserId?{catalog_lease_issuer_user_id:catalogLeaseIssuerUserId}:{}),
    local_order_id:localOrderId,
    idempotency_key:"flame-chick-pos-"+localOrderId,
    local_revision:Number(revision),
    pos_created_at:posCreatedAt,
    fulfillment_type:fulfillmentType,
    customer_name:customerName,
    customer_phone:customerPhone || null,
    notes:typeof body.notes === "string" ? body.notes.trim() || null : null,
    payment_method_summary:null,
    ...(proposedPaymentMethod?{proposed_payment_method:proposedPaymentMethod}:{}),
    table_reference:tableReference,
    table_label_snapshot:tableLabel,
    scheduled_for:scheduledFor,
    prepare_at:prepareAt,
    kitchen_timing:kitchenTiming,
    catalog_publication_id:snapshot.publicationId,
    catalog_version:snapshot.publicationNumber,
    subtotal,
    delivery_fee:deliveryFee,
    delivery_fee_waived:deliveryFeeWaived,
    delivery_fee_before_waiver:deliveryFeeWaived?deliveryFeeBeforeWaiver:null,
    total,
    delivery,
    items:priced.data.items,
    ...(amendmentMode==="append"?{
      amendment_mode:"append",
      base_server_revision:Number(baseServerRevision)
    }:{})
  };
  const requestFingerprint:Record<string,unknown>=amendmentMode==="append"
    ?{
      ...canonical,
      subtotal:fullOrderSubtotal,
      total:fullOrderTotal,
      items:fullOrderData.items
    }
    :{...canonical};
  delete (requestFingerprint as Record<string,unknown>).amendment_mode;
  delete (requestFingerprint as Record<string,unknown>).base_server_revision;
  delete requestFingerprint.actor_user_id;
  const requestHash = await sha256Hex(stableJson(requestFingerprint));
  if (!requestHash) return websiteError("POS_REQUEST_HASH_FAILED","The POS request could not be secured for safe retry.",503);
  const payload = {
    ...canonical,request_hash:requestHash,
    ...(amendmentMode==="append"?{
      amendment_request_id:String(body.amendment_request_id),
      full_order_subtotal:fullOrderSubtotal,
      full_order_total:fullOrderTotal
    }:{}),
    ...(posPayment ? {payment:posPayment} : {})
  };
  return {
    ok:true,
    payload,
    presentation:{
      local_order_id:localOrderId,
      local_revision:Number(revision),
      fulfillment_type:fulfillmentType,
      ...(proposedPaymentMethod?{proposed_payment_method:proposedPaymentMethod}:{}),
      branch_id:context.branch_id,
      publication_id:snapshot.publicationId,
      catalog_version:snapshot.publicationNumber,
      currency_code:restaurant.currencyCode,
      subtotal,
      delivery_fee:deliveryFee,
      delivery_fee_waived:deliveryFeeWaived,
      delivery_fee_before_waiver:deliveryFeeWaived?deliveryFeeBeforeWaiver:null,
      delivery_fee_manual_override:manualDeliveryFeeOverride,
      delivery_fee_configured_area_snapshot:fulfillmentType==="delivery"?deliveryFeeBeforeWaiver:null,
      total,
      items:priced.data.items,
      delivery,
      ...(amendmentMode==="append"?{
        amendment_mode:"append",
        base_server_revision:Number(baseServerRevision)
      }:{})
    }
  };
}

export async function handleOrderApiRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: CORS_HEADERS });
  if (!SUPABASE_URL || !SERVICE_KEY || PUBLIC_KEYS.length === 0) {
    return response({ ok: false, error: { code: "CONFIG_MISSING", message: "The Flame Chick order API is not configured." } }, 503);
  }
  const apiKey = req.headers.get("apikey") ?? "";
  if (!PUBLIC_KEYS.includes(apiKey)) {
    return response({ ok: false, error: { code: "API_KEY_INVALID", message: "A valid Flame Chick publishable API key is required." } }, 401);
  }

  if (req.method === "GET") {
    const url = new URL(req.url);
    const view = (url.searchParams.get("view") ?? "").toLowerCase();
    if(view==="website_context"){
      const context=await buildWebsiteContext();
      if(!context.ok)return response(context.body,context.status);
      return response({ok:true,data:context.data});
    }
    const authorization = req.headers.get("authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    const user = await verifyStaffUser(token, apiKey);
    if (!user) return response({ ok: false, error: { code: "STAFF_AUTH_REQUIRED", message: "Sign in with a Flame Chick staff account." } }, 401);
    // This authenticated self-context endpoint is also used by the Rider app;
    // it deliberately runs before POS-only order-board authorization.
    if (view === "staff_context") {
      const context = await resolveStaffContext(user.id);
      if (!context) return response({ ok: false, error: { code: "STAFF_ROLE_OR_BRANCH_REQUIRED", message: "Your account needs an active Flame Chick staff role and a single authorized branch." } }, 403);
      return response({ ok: true, staff: context });
    }
    const context = await resolveStaffContext(user.id);
    if (!context || !["owner", "admin", "manager", "cashier"].includes(context.role)) {
      return response({ ok: false, error: { code: "STAFF_ROLE_REQUIRED", message: "An active Flame Chick POS role is required to view incoming orders." } }, 403);
    }
    if (view === "pos_delivery_context") {
      const configuration = await readBranchDeliveryConfiguration(context.restaurant_id, context.branch_id);
      if (!configuration.ok) {
        return response({ok:false,error:{code:"POS_DELIVERY_CONFIGURATION_UNAVAILABLE",message:"Delivery areas and fees could not be loaded for this staff branch."}},503);
      }
      return response({ok:true,data:{
        branch_id:context.branch_id,
        areas:configuration.areas.map(area=>({
          id:area.id,name:area.name,name_ur:area.name_ur,
          delivery_fee:Number(area.delivery_fee),sort_order:Number(area.sort_order)||0
        })),
        not_listed_delivery_fee:configuration.notListedFee
      }},200);
    }
    const board = (url.searchParams.get("board") ?? "active").toLowerCase();
    const requestedLimit = Number(url.searchParams.get("limit") ?? 50);
    const limit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(Math.trunc(requestedLimit), 100)) : 50;
    const orderId = (url.searchParams.get("order_id") ?? "").trim();
    const localOrderId = (url.searchParams.get("local_order_id") ?? "").trim();
    const source = (url.searchParams.get("source") ?? "").trim().toLowerCase();
    const fulfillmentType = (url.searchParams.get("fulfillment_type") ?? "").trim().toLowerCase();
    if(board==="history"){
      const cancelled=url.searchParams.get("cancelled")==="true";
      const beforeCreatedAt=(url.searchParams.get("before_created_at")??"").trim();
      const beforeId=(url.searchParams.get("before_id")??"").trim();
      const page=await readOrderHistory(context.branch_id,limit,{...(source?{source}:{}),cancelled,...(beforeCreatedAt?{beforeCreatedAt}:{}),...(beforeId?{beforeId}:{})});
      if(!page.ok)return response(page.body,page.status);
      return response({ok:true,data:page.data,has_more:page.hasMore,next_cursor:page.nextCursor});
    }
    const result = await readOrderBoard(board, limit, context.branch_id, {
      ...(orderId ? {orderId} : {}),
      ...(localOrderId ? {localOrderId} : {}),
      ...(source ? {source} : {}),
      ...(fulfillmentType ? {fulfillmentType} : {})
    });
    if (!result.ok) return response(result.body, result.status);
    return response({ ok: true, data: result.data });
  }
  if (req.method !== "POST") return response({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "GET or POST only." } }, 405);
  if (!SUPABASE_URL || !SERVICE_KEY || PUBLIC_KEYS.length === 0) {
    return response({ ok: false, error: { code: "CONFIG_MISSING", message: "The Flame Chick order API is not configured." } }, 503);
  }

  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (contentLength > 128000) {
    return response({ ok: false, error: { code: "REQUEST_TOO_LARGE", message: "The order request is too large." } }, 413);
  }

  let body: unknown;
  try {
    const raw = await req.text();
    if (raw.length > 128000) {
      return response({ ok: false, error: { code: "REQUEST_TOO_LARGE", message: "The order request is too large." } }, 413);
    }
    body = JSON.parse(raw);
  } catch {
    return response({ ok: false, error: { code: "INVALID_JSON", message: "Request body must contain valid JSON." } }, 400);
  }
  if (!isObject(body)) {
    return response({ ok: false, error: { code: "INVALID_REQUEST", message: "Request body must be a JSON object." } }, 400);
  }

  const action = String(body.action ?? "create").toLowerCase();

  if(action==="quote_website_order"){
    const quote=await buildWebsiteOrderQuote(body);
    if(!quote.ok)return response(quote.body,quote.status);
    const signed=await createWebsiteOrderQuoteToken({
      canonical:quote.quote.canonical,
      databaseNow:quote.quote.databaseNow,
      secret:WEBSITE_QUOTE_SECRET
    });
    if(!signed.ok){
      return response({ok:false,error:{
        code:signed.code,
        message:"A secure order quote could not be prepared. Online ordering is temporarily unavailable."
      }},503);
    }
    return response({
      ok:true,
      quote:quote.quote.presentation,
      quote_token:signed.token,
      quote_expires_at:signed.expiresAt
    },200);
  }

  if(action==="create_website_order"||action==="place_website_order"){
    const requestId=typeof body.request_id==="string"?body.request_id.trim():
      typeof body.idempotency_key==="string"?body.idempotency_key.trim():"";
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)){
      return response({ok:false,error:{code:"WEBSITE_ORDER_IDEMPOTENCY_REQUIRED",message:"A unique checkout request ID is required for safe retries."}},400);
    }
    const customer=isObject(body.customer)?body.customer:{};
    const normalizedPhone=normalizeCustomerPhone(customer.phone);
    if(!normalizedPhone){
      return response({ok:false,error:{code:"CUSTOMER_PHONE_INVALID",message:"Enter a valid customer phone number."}},400);
    }
    const branchValue=body.branch_id??body.branchId;
    if(typeof branchValue!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(branchValue)){
      return response({ok:false,error:{code:"WEBSITE_ORDER_BRANCH_REQUIRED",message:"Choose a valid Flame Chick branch."}},400);
    }
    const requestHash=await sha256Hex(stableJson(websiteRequestFingerprint(body,normalizedPhone)));
    const retry=await lookupWebsiteOrderRetry(branchValue,requestId,requestHash);
    if(!retry.ok)return response(retry.body,retry.status);
    if(retry.found&&retry.data){
      return response({
        ok:true,already_processed:true,
        order_id:retry.data.order_id,order_number:retry.data.order_number,
        status:retry.data.status,payment_status:retry.data.payment_status,
        subtotal:retry.data.subtotal,delivery_fee:retry.data.delivery_fee,
        total:retry.data.total,currency_code:retry.data.currency_code,
        created_at:retry.data.created_at
      },200);
    }

    let quote: Awaited<ReturnType<typeof buildWebsiteOrderQuote>>;
    try {
      quote = await buildWebsiteOrderQuote(body);
    } catch (error) {
      logWebsiteOrderStageFailure("quote_build", requestId, error);
      return response({ok:false,error:{code:"WEBSITE_ORDER_QUOTE_UNAVAILABLE",message:"The order could not be verified. Please retry using the same checkout request."}},503);
    }
    if(!quote.ok){
      const quoteError=isObject(quote.body.error)?quote.body.error:{};
      logWebsiteOrderDecision("quote_rejected",requestId,{
        status:quote.status,
        code:String(quoteError.code??"QUOTE_REJECTED")
      });
      return response(quote.body,quote.status);
    }
    // Legacy two-step clients must present the signed quote. The customer Website
    // uses place_website_order: this request freshly prices the cart and commits it
    // immediately, so a browser-held quote token is neither needed nor accepted.
    if(action==="create_website_order"){
      const quoteCheck=await verifyWebsiteOrderQuoteToken({
        token:typeof body.quote_token==="string"?body.quote_token:"",
        canonical:quote.quote.canonical,
        databaseNow:quote.quote.databaseNow,
        secret:WEBSITE_QUOTE_SECRET
      });
      if(!quoteCheck.ok){
        const status=quoteCheck.code==="WEBSITE_ORDER_QUOTE_SIGNING_UNAVAILABLE"?503:409;
        const message=quoteCheck.code==="WEBSITE_ORDER_QUOTE_EXPIRED"
          ?"Your quote expired. Request a fresh order before submitting."
          :"The order details or delivery fee changed. Review your cart and submit again.";
        return response({ok:false,error:{code:quoteCheck.code,message}},status);
      }
    }
    let phoneDigest: string | null;
    try {
      phoneDigest = await hmacPhoneDigest(normalizedPhone);
    } catch (error) {
      logWebsiteOrderStageFailure("phone_hmac", requestId, error);
      return response({ok:false,error:{code:"WEBSITE_ORDER_PRIVACY_PROCESSING_FAILED",message:"Online ordering is temporarily unavailable. Please try again shortly."}},503);
    }
    if(!phoneDigest){
      const serviceKeyBytes=new TextEncoder().encode(SERVICE_KEY);
      logWebsiteOrderDecision("phone_digest_key_unavailable",requestId,{
        service_key_configured:SERVICE_KEY.length>0,
        meets_minimum_length:serviceKeyBytes.byteLength>=32
      });
      return response({ok:false,error:{code:"WEBSITE_ORDER_PRIVACY_CONFIG_MISSING",message:"Online ordering is temporarily unavailable. Please try again shortly."}},503);
    }
    const payload={
      ...quote.quote.canonical,
      idempotency_key:requestId,
      request_hash:requestHash,
      phone_digest:phoneDigest
    };
    let result: Awaited<ReturnType<typeof callRpc>>;
    try {
      result = await callRpc("flame_chick_create_website_order",payload);
    } catch (error) {
      logWebsiteOrderStageFailure("order_commit_transport", requestId, error);
      return response({ok:false,error:{code:"WEBSITE_ORDER_COMMIT_UNAVAILABLE",message:"Your order could not be safely confirmed. Please retry using the same checkout request."}},503);
    }
    if(!result.ok){
      const commitError = result.body.error;
      const commitErrorCode = isObject(commitError) && "code" in commitError && typeof commitError.code === "string"
        ? commitError.code : "COMMIT_REJECTED";
      logWebsiteOrderDecision("order_commit_rejected",requestId,{
        status:result.status,
        code:commitErrorCode
      });
      return response({ok:false,error:{code:"WEBSITE_ORDER_COMMIT_UNAVAILABLE",message:"Your order could not be safely confirmed. Please retry using the same checkout request."}},503);
    }
    if(isObject(result.data)&&result.data.ok===false){
      const err=isObject(result.data.error)?result.data.error:{};
      const code=String(err.code??"WEBSITE_ORDER_CREATE_FAILED");
      const status=code==="WEBSITE_ORDER_RATE_LIMITED"?429:
        ["CATALOG_PUBLICATION_CHANGED","WEBSITE_DELIVERY_FEE_CHANGED","WEBSITE_DELIVERY_AREA_UNAVAILABLE","BRANCH_FULFILMENT_UNAVAILABLE","WEBSITE_ORDER_IDEMPOTENCY_CONFLICT"].includes(code)?409:
        ["WEBSITE_ORDER_BRANCH_UNAVAILABLE","WEBSITE_ORDER_RESTAURANT_UNAVAILABLE"].includes(code)?503:400;
      const retryAfter=code==="WEBSITE_ORDER_RATE_LIMITED"?
        Math.max(1,Math.min(3600,Number(err.retry_after_seconds)||60)):null;
      return response(
        {ok:false,error:{code,message:String(err.message??"The website order could not be created."),...(retryAfter?{retry_after_seconds:retryAfter}:{})}},
        status,
        retryAfter?{"Retry-After":String(retryAfter)}:{}
      );
    }
    if(!isObject(result.data)||result.data.ok!==true||typeof result.data.order_id!=="string"){
      return response({ok:false,error:{code:"WEBSITE_ORDER_RESPONSE_INVALID",message:"The order result could not be verified. Retry with the same checkout request ID."}},503);
    }
    return response(result.data,result.data.already_processed===true?200:201);
  }

  if (action === "issue_pos_catalog_lease") {
    const authorization = req.headers.get("authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    const user = await verifyStaffUser(token, apiKey);
    if (!user) {
      return response({ok:false,error:{code:"STAFF_AUTH_REQUIRED",message:"Sign in with a Flame Chick staff account to authorize offline Dine-in."}},401);
    }
    const context = await resolveStaffContext(user.id);
    if (!context || !["owner","admin","manager","cashier"].includes(context.role)) {
      return response({ok:false,error:{code:"POS_CATALOG_LEASE_STAFF_REQUIRED",message:"An active Cashier, Manager, Admin or Owner role is required to authorize offline Dine-in."}},403);
    }
    const requestedPublicationId=typeof body.publication_id==="string"?body.publication_id.trim():"";
    const requestedVersionId=typeof body.version_id==="string"?body.version_id.trim():"";
    if(!POS_ID_RE.test(requestedPublicationId)||!/^sha256:[0-9a-f]{64}$/.test(requestedVersionId)){
      return response({ok:false,error:{code:"POS_CATALOG_LEASE_REQUEST_INVALID",message:"The exact current catalog publication and version are required."}},400);
    }
    const catalog=await readPublishedV3Catalog();
    if(!catalog.ok)return response(catalog.body,catalog.status);
    const snapshot=catalog.snapshot;
    const branchExists=Array.isArray(snapshot.branches)&&snapshot.branches.some((row:any)=>row?.branchId===context.branch_id);
    if(snapshot.restaurantId!==context.restaurant_id||!branchExists){
      return response({ok:false,error:{code:"POS_CATALOG_LEASE_SCOPE_INVALID",message:"The current catalog does not include your authorized restaurant branch."}},409);
    }
    if(snapshot.publicationId!==requestedPublicationId||snapshot.versionId!==requestedVersionId||catalog.supersededAt!==null){
      return response({ok:false,error:{code:"POS_CATALOG_LEASE_CATALOG_STALE",message:"The published menu changed. Refresh the POS catalog before authorizing offline Dine-in."}},409);
    }
    const signed=await createPosCatalogLeaseToken({
      userId:user.id,
      restaurantId:context.restaurant_id,
      branchId:context.branch_id,
      publicationId:snapshot.publicationId,
      publicationNumber:snapshot.publicationNumber,
      versionId:snapshot.versionId,
      snapshotSha256:snapshot.snapshotSha256,
      publishedAt:snapshot.publishedAt,
      databaseNow:String(snapshot.databaseNow||""),
      secret:SERVICE_KEY
    });
    if(!signed.ok){
      return response({ok:false,error:{code:signed.code,message:"A secure offline Dine-in authorization could not be issued. Refresh online and retry."}},503);
    }
    return response({
      ok:true,
      catalog_lease_token:signed.token,
      issued_at:signed.issuedAt,
      expires_at:signed.expiresAt,
      restaurant_id:context.restaurant_id,
      branch_id:context.branch_id,
      publication_id:snapshot.publicationId,
      publication_number:snapshot.publicationNumber,
      version_id:snapshot.versionId,
      staff_user_id:user.id
    },201);
  }

  if (action === "settle_dinein_payment") {
    const authorization = req.headers.get("authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    const user = await verifyStaffUser(token,apiKey);
    if (!user) return response({ok:false,error:{code:"STAFF_AUTH_REQUIRED",message:"Sign in with a Flame Chick staff account to settle this Dine-in check."}},401);
    const context = await resolveStaffContext(user.id);
    if (!context || !["owner","admin","manager","cashier"].includes(context.role)) {
      return response({ok:false,error:{code:"POS_DINE_IN_PAYMENT_STAFF_REQUIRED",message:"An active Cashier, Manager, Admin or Owner role is required to settle a Dine-in check."}},403);
    }

    const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const orderId=typeof body.order_id==="string"?body.order_id.trim():"";
    const localOrderId=typeof body.local_order_id==="string"?body.local_order_id.trim():"";
    const requestId=typeof body.request_id==="string"?body.request_id.trim():"";
    const revision=body.local_revision;
    const amount=body.amount;
    const paymentMethod=typeof body.payment_method==="string"?body.payment_method.trim().toLowerCase():"";
    if (!uuidPattern.test(orderId) || !uuidPattern.test(localOrderId) || !uuidPattern.test(requestId) ||
        !Number.isSafeInteger(revision) || Number(revision)<1 ||
        typeof amount!=="number" || !Number.isFinite(amount) || amount<=0 ||
        Math.round(amount*100)!==amount*100 ||
        !["cash","card","bank","wallet","other"].includes(paymentMethod)) {
      return response({ok:false,error:{code:"POS_DINE_IN_PAYMENT_REQUEST_INVALID",message:"The Dine-in order, revision, payment ID, amount or method is invalid."}},400);
    }

    // Actor, restaurant and branch come only from the verified staff context.
    // The browser cannot select another cashier or move this request across branches.
    const payload={
      restaurant_id:context.restaurant_id,
      branch_id:context.branch_id,
      actor_user_id:user.id,
      order_id:orderId,
      local_order_id:localOrderId,
      local_revision:revision,
      request_id:requestId,
      amount,
      payment_method:paymentMethod
    };
    const result=await callRpc("flame_chick_pos_settle_dinein_payment",payload);
    if(!result.ok)return response(result.body,result.status);
    if(!isObject(result.data))return response({ok:false,error:{code:"POS_DINE_IN_PAYMENT_RESPONSE_INVALID",message:"The database did not return a verifiable Dine-in payment result."}},503);
    if(result.data.ok===false){
      const err=isObject(result.data.error)?result.data.error:{};
      const code=String(err.code??"POS_DINE_IN_PAYMENT_FAILED");
      const status=code==="POS_DINE_IN_PAYMENT_STAFF_REQUIRED"?403:
        [
          "POS_DINE_IN_PAYMENT_ORDER_NOT_FOUND",
          "POS_DINE_IN_PAYMENT_FULFILLMENT_INVALID",
          "POS_DINE_IN_PAYMENT_REVISION_CONFLICT",
          "POS_DINE_IN_PAYMENT_IDEMPOTENCY_CONFLICT",
          "POS_DINE_IN_PAYMENT_ORDER_STATE_INVALID",
          "POS_DINE_IN_PAYMENT_BALANCE_CONFLICT"
        ].includes(code)?409:400;
      return response({ok:false,error:{code,message:String(err.message??"The Dine-in payment could not be confirmed.")}},status);
    }

    const exactResponse=result.data.ok===true &&
      result.data.order_id===orderId &&
      result.data.local_order_id===localOrderId &&
      Number(result.data.local_revision)===revision &&
      String(result.data.fulfillment_type??"").toLowerCase()==="dine_in" &&
      String(result.data.status??"").toLowerCase()==="completed" &&
      String(result.data.payment_status??"").toLowerCase()==="paid" &&
      Number(result.data.total)===amount &&
      Number(result.data.paid_amount)===amount &&
      Number(result.data.balance_due)===0 &&
      result.data.request_id===requestId &&
      Number(result.data.amount)===amount &&
      String(result.data.payment_method??"").toLowerCase()===paymentMethod &&
      typeof result.data.payment_id==="string" && uuidPattern.test(result.data.payment_id);
    if(!exactResponse){
      return response({ok:false,error:{code:"POS_DINE_IN_PAYMENT_RESPONSE_MISMATCH",message:"The database response did not confirm the exact Dine-in order and payment. Keep the same payment request for safe retry or Manager review."}},503);
    }

    return response({
      ok:true,
      already_processed:result.data.already_processed===true,
      order_id:result.data.order_id,
      local_order_id:result.data.local_order_id,
      local_revision:result.data.local_revision,
      status:result.data.status,
      payment_status:result.data.payment_status,
      fulfillment_type:result.data.fulfillment_type,
      subtotal:result.data.subtotal,
      delivery_fee:result.data.delivery_fee,
      total:result.data.total,
      paid_amount:result.data.paid_amount,
      balance_due:result.data.balance_due,
      currency_code:result.data.currency_code,
      payment_method_summary:result.data.payment_method_summary,
      payment_id:result.data.payment_id,
      request_id:result.data.request_id,
      amount:result.data.amount,
      payment_method:result.data.payment_method
    },result.data.already_processed===true?200:201);
  }

  if (action === "sync_pos_order") {
    const authorization = req.headers.get("authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    const user = await verifyStaffUser(token,apiKey);
    if (!user) return response({ok:false,error:{code:"STAFF_AUTH_REQUIRED",message:"Sign in with a Flame Chick staff account to synchronize POS orders."}},401);
    const context = await resolveStaffContext(user.id);
    if (!context || !["owner","admin","manager","cashier"].includes(context.role)) {
      return response({ok:false,error:{code:"POS_STAFF_ROLE_REQUIRED",message:"An active Cashier, Manager, Admin or Owner role is required for POS order synchronization."}},403);
    }
    const prepared = await buildStaffPosSyncPayload(body,context,user.id);
    if (!prepared.ok) {
      if(shouldAttemptCommittedPosSyncReplay(prepared)){
        const replay=await lookupCommittedPosSyncReplay(body,context);
        if(!replay.ok)return response(replay.body,replay.status);
        if(replay.found)return response(replay.body,200);
      }
      return response(prepared.body,prepared.status);
    }
    const result = await callRpc("flame_chick_sync_pos_order",prepared.payload);
    if (!result.ok) {
      const replay=await lookupCommittedPosSyncReplay(body,context);
      if(!replay.ok)return response(replay.body,replay.status);
      if(replay.found)return response(replay.body,200);
      return response(result.body,result.status);
    }
    if (!isObject(result.data)) {
      const replay=await lookupCommittedPosSyncReplay(body,context);
      if(!replay.ok)return response(replay.body,replay.status);
      if(replay.found)return response(replay.body,200);
      return response({ok:false,error:{code:"POS_SYNC_RESPONSE_INVALID",message:"The database did not return a verifiable POS order result."}},503);
    }
    if (result.data.ok === false) {
      const err = isObject(result.data.error) ? result.data.error : {};
      const code = String(err.code ?? "POS_SYNC_FAILED");
      if(shouldAttemptCommittedPosSyncReplay({status:409,body:{error:err}})){
        const replay=await lookupCommittedPosSyncReplay(body,context);
        if(!replay.ok)return response(replay.body,replay.status);
        if(replay.found)return response(replay.body,200);
      }
      const status = [
        "POS_ORDER_IDENTITY_CONFLICT","POS_ORDER_REVISION_CONFLICT","POS_ORDER_NO_LONGER_EDITABLE","POS_DINE_IN_APPEND_CONFLICT","POS_DINE_IN_APPEND_REQUEST_MISMATCH",
        "POS_DELIVERY_FEE_CHANGED","POS_DELIVERY_AREA_UNAVAILABLE","POS_DEFAULT_DELIVERY_FEE_UNCONFIGURED",
        "POS_STAFF_REQUIRED","POS_BRANCH_UNAVAILABLE","POS_RESTAURANT_UNAVAILABLE"
      ].includes(code) ? 409 : ["POS_STAFF_REQUIRED"].includes(code) ? 403 : 400;
      return response({ok:false,error:{code,message:String(err.message ?? "The POS order could not be synchronized.")}},status);
    }
    if (result.data.ok !== true || !POS_ID_RE.test(String(result.data.order_id||"")) ||
        result.data.local_order_id !== prepared.payload.local_order_id ||
        !Number.isSafeInteger(result.data.local_revision)) {
      const replay=await lookupCommittedPosSyncReplay(body,context);
      if(!replay.ok)return response(replay.body,replay.status);
      if(replay.found)return response(replay.body,200);
      return response({ok:false,error:{code:"POS_SYNC_RESPONSE_INVALID",message:"The database response did not confirm the requested local order identity and revision."}},503);
    }
    const expectedAmendmentRequestId=prepared.payload.amendment_mode==="append"
      ?String(prepared.payload.amendment_request_id||""):null;
    if(expectedAmendmentRequestId && result.data.amendment_request_id!==expectedAmendmentRequestId){
      const replay=await lookupCommittedPosSyncReplay(body,context);
      if(!replay.ok)return response(replay.body,replay.status);
      if(replay.found)return response(replay.body,200);
      return response({ok:false,error:{code:"POS_DINE_IN_APPEND_ACK_MISMATCH",message:"Production did not confirm the exact Dine-in append request ID. The saved operation must be retained for retry or Manager review."}},503);
    }
    const expectedPayment=isObject(prepared.payload.payment)?prepared.payload.payment:null;
    if(expectedPayment && (
      result.data.request_id!==expectedPayment.request_id ||
      Number(result.data.amount)!==Number(expectedPayment.amount) ||
      String(result.data.payment_method||"").toLowerCase()!==String(expectedPayment.payment_method||"").toLowerCase() ||
      !POS_ID_RE.test(String(result.data.payment_id||""))
    )){
      const replay=await lookupCommittedPosSyncReplay(body,context);
      if(!replay.ok)return response(replay.body,replay.status);
      if(replay.found)return response(replay.body,200);
      return response({ok:false,error:{code:"POS_PAYMENT_ACK_MISMATCH",message:"Production did not confirm the exact payment request attached to this POS operation. Keep the saved order and payment intent; do not collect again."}},503);
    }
    return response({
      ok:true,
      already_processed:result.data.already_processed===true,
      stale_revision:result.data.stale_revision===true,
      order_id:result.data.order_id,
      order_number:result.data.order_number,
      local_order_id:result.data.local_order_id,
      local_revision:result.data.local_revision,
      status:result.data.status,
      payment_status:result.data.payment_status,
      fulfillment_type:result.data.fulfillment_type,
      subtotal:result.data.subtotal,
      delivery_fee:result.data.delivery_fee,
      delivery_fee_waived:result.data.delivery_fee_waived===true,
      delivery_fee_before_waiver:result.data.delivery_fee_before_waiver??null,
      delivery_fee_manual_override:result.data.delivery_fee_manual_override??prepared.presentation.delivery_fee_manual_override??null,
      delivery_fee_configured_area_snapshot:result.data.delivery_fee_configured_area_snapshot??prepared.presentation.delivery_fee_configured_area_snapshot??null,
      total:result.data.total,
      paid_amount:result.data.paid_amount,
      balance_due:result.data.balance_due,
      currency_code:result.data.currency_code,
      created_at:result.data.created_at,
      ...(expectedAmendmentRequestId?{amendment_request_id:result.data.amendment_request_id}:{}),
      ...(expectedPayment?{
        payment_id:result.data.payment_id,
        request_id:result.data.request_id,
        amount:result.data.amount,
        payment_method:result.data.payment_method
      }:{}),
      presentation:prepared.presentation
    },result.data.already_processed===true?200:201);
  }

  if (action === "create") {
    const sourceType = String(body.source ?? "website").toLowerCase();
    if (!["website", "pos", "whatsapp", "phone", "third_party", "manual", "other"].includes(sourceType)) {
      return response({ ok: false, error: { code: "INVALID_SOURCE", message: "Unsupported order source." } }, 400);
    }

    let actorId: string | null = null;
    if (sourceType !== "website") {
      const authorization = req.headers.get("authorization") ?? "";
      const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
      const user = await verifyStaffUser(token, apiKey);
      if (!user) {
        return response({ ok: false, error: { code: "STAFF_AUTH_REQUIRED", message: "Sign in with an Flame Chick staff account to create POS or phone orders." } }, 401);
      }
      const canCreateOrder = await verifyStaffRole(user.id, token, apiKey, ["owner", "admin", "manager", "cashier"]);
      if (!canCreateOrder) {
        return response({ ok: false, error: { code: "STAFF_ROLE_REQUIRED", message: "An active Flame Chick cashier, manager, admin or owner role is required to create staff orders." } }, 403);
      }
      actorId = user.id;
    }

    if(sourceType==="website"){
      return response({ok:false,error:{code:"WEBSITE_V3_CHECKOUT_REQUIRED",message:"Website orders must use the validated V3 quote and checkout flow."}},410);
    }

    const orderPayload: Record<string, unknown> = { ...body, source: sourceType, actor_user_id: actorId };
    delete orderPayload.action;
    const result = await callRpc("flame_chick_create_order", orderPayload);
    if (!result.ok) return response(result.body, result.status);
    return response(result.data, 201);
  }

  if (action === "collect_payment") {
    const authorization = req.headers.get("authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    const user = await verifyStaffUser(token, apiKey);
    if (!user) {
      return response({ ok:false, error:{ code:"STAFF_AUTH_REQUIRED", message:"Sign in with a Flame Chick staff account to collect payment." } },401);
    }
    const canCollect = await verifyStaffRole(user.id, token, apiKey, ["owner","admin","manager","cashier"]);
    if (!canCollect) {
      return response({ ok:false, error:{ code:"PAYMENT_STAFF_REQUIRED", message:"An active Cashier, Manager, Admin or Owner role is required to collect payment." } },403);
    }
    const orderId = typeof body.order_id === "string" ? body.order_id.trim() : "";
    if (!POS_ID_RE.test(orderId)) {
      return response({ ok:false, error:{ code:"PAYMENT_ORDER_ID_REQUIRED", message:"A valid server order ID is required to collect payment." } },400);
    }
    const requestId = typeof body.request_id === "string"
      ? body.request_id.trim() : "";
    if (!POS_ID_RE.test(requestId)) {
      return response({ ok:false, error:{ code:"PAYMENT_REQUEST_ID_REQUIRED", message:"A valid unique payment request ID is required for safe retries." } },400);
    }
    if (typeof body.amount !== "number" || !Number.isFinite(body.amount) || body.amount <= 0) {
      return response({ ok:false, error:{ code:"PAYMENT_AMOUNT_INVALID", message:"Enter a valid payment amount greater than zero." } },400);
    }
    const paymentMethod = String(body.payment_method ?? "").trim().toLowerCase();
    if (!["cash","card","bank","wallet","other"].includes(paymentMethod)) {
      return response({ ok:false, error:{ code:"PAYMENT_METHOD_INVALID", message:"Choose cash, card, bank, wallet or other." } },400);
    }
    const result = await callRpc("flame_chick_collect_order_payment", {
      order_id: orderId,
      actor_user_id: user.id,
      request_id: requestId,
      amount: body.amount,
      payment_method: paymentMethod,
    });
    if (!result.ok) return response(result.body, result.status);
    if (isObject(result.data) && result.data.ok === false) {
      const err = isObject(result.data.error) ? result.data.error : {};
      const code = String(err.code ?? "PAYMENT_COLLECTION_FAILED");
      const status = code === "PAYMENT_ORDER_NOT_FOUND" ? 404 :
        ["PAYMENT_STAFF_REQUIRED"].includes(code) ? 403 :
        ["PAYMENT_ALREADY_SETTLED","PAYMENT_AMOUNT_EXCEEDS_BALANCE","PAYMENT_IDEMPOTENCY_CONFLICT","PAYMENT_ORDER_STATE_INVALID","PAYMENT_FINANCIAL_STATE_INVALID"].includes(code) ? 409 :
        ["PAYMENT_REQUEST_INVALID","PAYMENT_IDENTIFIERS_INVALID","PAYMENT_AMOUNT_INVALID","PAYMENT_METHOD_INVALID"].includes(code) ? 400 : 500;
      return response({ ok:false, error:{ code, message:String(err.message ?? "Payment collection could not be completed.") } },status);
    }
    if(!isObject(result.data)||result.data.ok!==true){
      return response({ok:false,error:{code:"PAYMENT_COLLECTION_RESPONSE_INVALID",message:"The database did not return a verifiable payment result. Keep the same request ID and do not collect again."}},503);
    }
    const completed=result.data.completed===true;
    const orderStatus=String(result.data.order_status||"").toLowerCase();
    const paymentStatus=String(result.data.payment_status||"").toLowerCase();
    const fulfillmentType=String(result.data.fulfillment_type||"").toLowerCase();
    const balanceDue=Number(result.data.balance_due);
    const eligibleFulfillment=fulfillmentType==="delivery"||fulfillmentType==="pickup";
    const partialStatusValid=(fulfillmentType==="delivery"&&orderStatus==="delivered")||
      (fulfillmentType==="pickup"&&orderStatus==="ready");
    const exactState=eligibleFulfillment&&(completed
      ?orderStatus==="completed"&&paymentStatus==="paid"&&balanceDue===0
      :partialStatusValid&&paymentStatus==="partially_paid"&&Number.isFinite(balanceDue)&&balanceDue>0);
    const exactAcknowledgement=result.data.order_id===orderId&&result.data.request_id===requestId&&
      Number(result.data.amount)===Number(body.amount)&&
      String(result.data.payment_method||"").toLowerCase()===paymentMethod&&
      POS_ID_RE.test(String(result.data.payment_id||""))&&
      Number.isFinite(Number(result.data.paid_amount))&&
      Number.isFinite(balanceDue)&&balanceDue>=0&&exactState;
    if(!exactAcknowledgement){
      return response({ok:false,error:{code:"PAYMENT_COLLECTION_RESPONSE_INVALID",message:"The database did not confirm this exact payment request. Retain the same request ID and do not collect again until its result is verified."}},503);
    }
    return response(result.data,200);
  }

  if (action === "update_status" || action === "cancel" || action === "reject") {
    const authorization = req.headers.get("authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    const user = await verifyStaffUser(token, apiKey);
    if (!user) {
      return response({ ok: false, error: { code: "STAFF_AUTH_REQUIRED", message: "Sign in with an Flame Chick staff account to update order statuses." } }, 401);
    }
    // flame_chick_update_order_status checks the verified actor's active role and the
    // order's branch inside the row-locked database transaction. Avoid a second
    // user_roles REST query here; actor_user_id is derived from Auth, never the
    // client-supplied request body.
    const toStatus = action === "cancel" ? "cancelled" : action === "reject" ? "rejected" : String(body.to_status ?? "").toLowerCase();
    const statusPayload = {
      order_id: body.order_id,
      to_status: toStatus,
      reason: body.reason ?? null,
      actor_user_id: user.id,
    };
    const result = await callRpc("flame_chick_update_order_status", statusPayload);
    if (!result.ok) return response(result.body, result.status);
    return response(result.data, 200);
  }

  return response({ ok: false, error: { code: "ACTION_NOT_FOUND", message: "Supported actions are website_context (GET), quote_website_order, create_website_order, place_website_order, sync_pos_order, settle_dinein_payment, collect_payment, update_status, cancel and reject." } }, 404);
}

if (import.meta.main) {
  Deno.serve(async (req: Request) => {
    try {
      return await handleOrderApiRequest(req);
    } catch (error) {
      logWebsiteOrderStageFailure("handler_unhandled", "unavailable", error);
      return response({ok:false,error:{code:"ORDER_API_UNEXPECTED_ERROR",message:"The order request could not be completed safely. Please retry using the same checkout request."}},503);
    }
  });
}
