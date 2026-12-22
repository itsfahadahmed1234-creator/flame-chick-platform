import { createRequire } from "node:module";

Deno.env.set("SUPABASE_URL", "https://flame-chick-disposable.supabase.co");
Deno.env.set("SUPABASE_PUBLISHABLE_KEYS", JSON.stringify({ test: "fc-public-test-key" }));
Deno.env.set("SUPABASE_SECRET_KEYS", JSON.stringify({ default: "fc-private-test-value-long-enough-for-hkdf-privacy-tests" }));
Deno.env.set("FLAME_CHICK_WEBSITE_QUOTE_HMAC_SECRET", "local-test-quote-hmac-value-longer-than-32-bytes");
Deno.env.set("FLAME_CHICK_ORDER_PHONE_HMAC_SECRET", "local-test-phone-hmac-value-longer-than-32-bytes");

const require = createRequire(import.meta.url);
const catalogContract = require("./catalog-v3.js");
const fixture = require("../../../tests/fixtures/flame-chick-published-menu-v3-fixture.cjs");
const burgerFixture = require("../../../tests/fixtures/catalog-v3-fixture.cjs");
const snapshot = fixture.createPublishedMenuSnapshot();
const branchId = snapshot.branches[0].branchId;
const restaurantId = snapshot.restaurantId;
const publicationId = snapshot.publicationId;
const publicationNumber = 2;
const snapshotSha256 = "c".repeat(64);
const publishedAt = "2026-11-23T10:27:36.307Z";
const areaId = "22000000-0000-4000-8000-000000000001";
const initialNow = "2026-11-24T01:00:00.000Z";
Deno.test("published catalog API fixture satisfies the strict V3 contract", () => {
  const candidate = { ...snapshot, databaseNow: initialNow };
  const checked = catalogContract.validateSnapshot(candidate);
  if (!checked || checked.ok !== true) {
    throw new Error("Published V3 fixture validation details: " + JSON.stringify(checked?.errors ?? checked));
  }
});

const standaloneVariant = snapshot.productVariants.find((row: any) => row.standaloneSellable === true);
if (!standaloneVariant) throw new Error("No standalone variant in disposable published-menu fixture.");
const productId = standaloneVariant.productId;
const variantId = standaloneVariant.variantId;

snapshot.publicationId = publicationId;
snapshot.publicationNumber = publicationNumber;
snapshot.draftRevision = 92;
snapshot.snapshotSha256 = snapshotSha256;
snapshot.versionId = "sha256:" + snapshotSha256;
snapshot.pricingEngineVersion = "flame-chick-pricing-v1";

const savedOrders = new Map<string, { hash: string; order: Record<string, unknown> }>();
let databaseNow = initialNow;
let deliveryFee = 50;
let commitCount = 0;
let orderSequence = 0;
function readCommitCount(): number { return commitCount; }
const originalFetch = globalThis.fetch;

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
}

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const rawUrl = input instanceof Request ? input.url : String(input);
  const url = new URL(rawUrl);
  const method = (init?.method || "GET").toUpperCase();
  const pathName = url.pathname;

  if (pathName.endsWith("/auth/v1/user") && method === "GET") {
    const authorization = new Headers(init?.headers).get("authorization");
    return authorization === "Bearer synthetic-staff-token"
      ? json({id:"aa000000-0000-4000-8000-000000000001"})
      : json({message:"Unauthorized"},401);
  }
  if (pathName.endsWith("/rpc/flame_chick_get_staff_context") && method === "POST") {
    return json({
      restaurant_id:restaurantId,
      role_rows:[{restaurant_id:restaurantId,role_key:"cashier",branch_id:branchId,is_active:true}],
      branches:[{id:branchId,branch_code:"main",is_active:true}]
    });
  }
  if ((pathName.endsWith("/rpc/flame_chick_catalog_public_read") || pathName.endsWith("/rpc/flame_chick_catalog_public_read_version")) && method === "POST") {
    return json({
      published: true, snapshot, publicationId, publicationNumber, schemaVersion: 3,
      snapshotSha256, draftRevision: 92, pricingEngineVersion: "flame-chick-pricing-v1",
      publishedAt, databaseNow
    });
  }
  if (pathName.endsWith("/restaurants")) {
    return json([{ id: restaurantId, currency_code: "PKR", timezone: "Asia/Karachi" }]);
  }
  if (pathName.endsWith("/branches")) {
    return json([{
      id: branchId, branch_code: "main", name: "Main Branch", is_active: true,
      website_ordering_enabled: true, website_delivery_enabled: true, website_pickup_enabled: true
    }]);
  }
  if (pathName.endsWith("/delivery_areas")) {
    return json([{ id: areaId, name: "Synthetic Area", name_ur: null, delivery_fee: deliveryFee, sort_order: 1 }]);
  }
  if (pathName.endsWith("/branch_delivery_settings")) {
    return json([{ not_listed_delivery_fee: null }]);
  }

  if (pathName.endsWith("/rpc/flame_chick_sync_pos_order") && method === "POST") {
    const payload = JSON.parse(String(init?.body || "{}")).p_payload;
    if (payload.source !== "pos" || payload.actor_user_id !== "aa000000-0000-4000-8000-000000000001" ||
        payload.branch_id !== branchId || payload.fulfillment_type !== "pickup" ||
        payload.payment_method_summary !== null || payload.total !== payload.subtotal ||
        !/^[0-9a-f]{64}$/.test(String(payload.request_hash))) {
      return json({message:"POS canonical payload invalid"},400);
    }
    commitCount += 1;
    return json({
      ok:true,already_processed:false,order_id:"99000000-0000-4000-8000-000000000099",
      order_number:"FC-261124-0099",local_order_id:payload.local_order_id,
      local_revision:payload.local_revision,status:"new",payment_status:"unpaid",
      fulfillment_type:"pickup",subtotal:payload.subtotal,delivery_fee:0,total:payload.total,
      paid_amount:0,balance_due:payload.total,currency_code:"PKR",created_at:databaseNow
    });
  }
  if (pathName.endsWith("/rpc/flame_chick_get_website_order_by_idempotency") && method === "POST") {
    const payload = JSON.parse(String(init?.body || "{}")).p_payload;
    const key = payload.branch_id + ":" + payload.idempotency_key;
    const saved = savedOrders.get(key);
    if (!saved) return json({ ok: true, found: false });
    if (saved.hash !== payload.request_hash) {
      return json({ ok: false, error: { code: "WEBSITE_ORDER_IDEMPOTENCY_CONFLICT", message: "Request identifier conflict." } });
    }
    return json({ ok: true, found: true, already_processed: true, ...saved.order });
  }

  if (pathName.endsWith("/rpc/flame_chick_create_website_order") && method === "POST") {
    commitCount += 1;
    const payload = JSON.parse(String(init?.body || "{}")).p_payload;
    const key = payload.branch_id + ":" + payload.idempotency_key;
    const saved = savedOrders.get(key);
    if (saved) return json({ ok: true, already_processed: true, ...saved.order });
    orderSequence += 1;
    const order = {
      ok: true, already_processed: false,
      order_id: "99000000-0000-4000-8000-" + String(orderSequence).padStart(12, "0"),
      order_number: "FC-261124-" + String(orderSequence).padStart(4, "0"),
      status: "new", payment_status: "unpaid", fulfillment_type: payload.fulfillment_type,
      subtotal: payload.subtotal, delivery_fee: payload.delivery_fee, total: payload.total,
      currency_code: payload.currency_code, created_at: databaseNow
    };
    if (!/^[0-9a-f]{64}$/.test(String(payload.phone_digest))) return json({ ok: false, error: { code: "TEST_PHONE_DIGEST_INVALID" } }, 400);
    if (Number(order.total) !== Number(order.subtotal) + Number(order.delivery_fee)) return json({ ok: false, error: { code: "TEST_TOTAL_MISMATCH" } }, 400);
    savedOrders.set(key, { hash: String(payload.request_hash), order });
    return json(order);
  }

  return json({ message: "Unexpected disposable request: " + method + " " + pathName }, 500);
}) as typeof fetch;

const { handleOrderApiRequest } = await import("./index.ts");
const headers = { apikey: "fc-public-test-key", "Content-Type": "application/json" };

function quoteBody(requestId: string) {
  return {
    action: "quote_website_order", schema_version: 3,
    publication_id: publicationId, version_id: "sha256:" + snapshotSha256, branch_id: branchId,
    fulfillment_type: "delivery",
    customer: { name: "Synthetic QA Customer", phone: "03001234567", email: null },
    notes: null,
    delivery: { selection_type: "listed_area", area_id: areaId, address: "House 12, Synthetic QA Road", instructions: null },
    items: [{ kind: "product", productId, productVariantId: variantId, quantity: 1, modifiers: [] }],
    request_id: requestId
  };
}

async function invoke(body: Record<string, unknown>) {
  const request = new Request("https://flame-chick-disposable.supabase.co/functions/v1/flame-chick-order-api", {
    method: "POST", headers, body: JSON.stringify(body)
  });
  const response = await handleOrderApiRequest(request);
  return { status: response.status, body: await response.json() as Record<string, any> };
}

Deno.test("actual Website Order API issues, validates and replays signed quotes", async () => {
  try {
    const staleId = "a1000000-0000-4000-8000-000000000001";
    const issued = await invoke(quoteBody(staleId));
    if (issued.status !== 200 || issued.body.ok !== true) throw new Error("Quote failed: " + JSON.stringify(issued));
    if (issued.body.quote.total !== issued.body.quote.subtotal + 50) throw new Error("Quote omitted current delivery fee.");
    if (issued.body.quote_token.includes("03001234567") || issued.body.quote_token.includes("Synthetic QA Road")) {
      throw new Error("Signed quote leaked customer or address data.");
    }

    deliveryFee = 75;
    const changedFee = await invoke({ ...quoteBody(staleId), action: "create_website_order", quote_token: issued.body.quote_token });
    if (changedFee.status !== 409 || changedFee.body.error?.code !== "WEBSITE_ORDER_QUOTE_STALE" || readCommitCount() !== 0) {
      throw new Error("Changed delivery fee was not rejected: " + JSON.stringify(changedFee));
    }
    deliveryFee = 50;

    const tamperId = "a1000000-0000-4000-8000-000000000002";
    const tamperQuote = await invoke(quoteBody(tamperId));
    const parts = String(tamperQuote.body.quote_token).split(".");
    const changedSignature = (parts[1][0] === "A" ? "B" : "A") + parts[1].slice(1);
    const tampered = await invoke({ ...quoteBody(tamperId), action: "create_website_order", quote_token: parts[0] + "." + changedSignature });
    if (tampered.status !== 409 || tampered.body.error?.code !== "WEBSITE_ORDER_QUOTE_TOKEN_INVALID" || readCommitCount() !== 0) {
      throw new Error("Tampered quote was not rejected: " + JSON.stringify(tampered));
    }

    const expiryId = "a1000000-0000-4000-8000-000000000003";
    const expiryQuote = await invoke(quoteBody(expiryId));
    databaseNow = expiryQuote.body.quote_expires_at;
    const expired = await invoke({ ...quoteBody(expiryId), action: "create_website_order", quote_token: expiryQuote.body.quote_token });
    if (expired.status !== 409 || expired.body.error?.code !== "WEBSITE_ORDER_QUOTE_EXPIRED" || readCommitCount() !== 0) {
      throw new Error("Expired quote was not rejected at the deadline: " + JSON.stringify(expired));
    }

    databaseNow = initialNow;
    const successId = "a1000000-0000-4000-8000-000000000004";
    const successQuote = await invoke(quoteBody(successId));
    const createBody = { ...quoteBody(successId), action: "create_website_order", quote_token: successQuote.body.quote_token };
    const created = await invoke(createBody);
    if (created.status !== 201 || created.body.ok !== true || !created.body.order_id || !created.body.order_number || readCommitCount() !== 1) {
      throw new Error("Valid quote did not commit: " + JSON.stringify(created));
    }

    databaseNow = successQuote.body.quote_expires_at;
    const replay = await invoke(createBody);
    if (replay.status !== 200 || replay.body.already_processed !== true || replay.body.order_id !== created.body.order_id || readCommitCount() !== 1) {
      throw new Error("Retry did not return the original order: " + JSON.stringify(replay));
    }

    const conflict = await invoke({
      ...createBody,
      customer: { name: "Another Customer", phone: "03001234567", email: null }
    });
    if (conflict.status !== 409 || conflict.body.error?.code !== "WEBSITE_ORDER_IDEMPOTENCY_CONFLICT" || readCommitCount() !== 1) {
      throw new Error("Changed facts under a reused request ID were not rejected.");
    }
    console.log("Website Order API route integration: quote, stale-fee/tamper/expiry rejection, commit and idempotent replay passed.");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("authenticated POS sync prices from its exact historical V3 publication and fingerprints changed revisions", async () => {
  const posSyncPayloads: Record<string, any>[] = [];
  const requestedCatalogPublications: string[] = [];
  const leaseIssuerUserId = "aa000000-0000-4000-8000-000000000001";
  const sameBranchCashierUserId = "aa000000-0000-4000-8000-000000000002";
  const otherBranchCashierUserId = "aa000000-0000-4000-8000-000000000003";
  let authenticatedUserId = leaseIssuerUserId;
  let authenticatedStaffBranchId = branchId;
  let currentCatalog = {
    snapshot,
    publicationId,
    publicationNumber,
    snapshotSha256,
    publishedAt,
    versionId: "sha256:" + snapshotSha256
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = input instanceof Request ? input.url : String(input);
    const url = new URL(rawUrl);
    const pathName = url.pathname;
    if (pathName.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({id:authenticatedUserId}),{status:200});
    }
    if (pathName.endsWith("/rpc/flame_chick_get_staff_context")) {
      return new Response(JSON.stringify({
        restaurant_id:restaurantId,
        role_rows:[{restaurant_id:restaurantId,role_key:"cashier",branch_id:authenticatedStaffBranchId,is_active:true}],
        branches:[{id:authenticatedStaffBranchId,branch_code:"main",is_active:true}]
      }),{status:200});
    }
    if ((pathName.endsWith("/rpc/flame_chick_catalog_public_read") || pathName.endsWith("/rpc/flame_chick_catalog_public_read_version"))) {
      const historical=pathName.endsWith("/rpc/flame_chick_catalog_public_read_version");
      if(historical){
        const lookup=JSON.parse(String(init?.body||"{}"));
        requestedCatalogPublications.push(String(lookup.p_publication_id||""));
      }
      const source=historical
        ?{snapshot,publicationId,publicationNumber,snapshotSha256,publishedAt}
        :currentCatalog;
      return new Response(JSON.stringify({
        published:true,snapshot:source.snapshot,publicationId:source.publicationId,
        publicationNumber:source.publicationNumber,schemaVersion:3,
        snapshotSha256:source.snapshotSha256,draftRevision:92,pricingEngineVersion:"flame-chick-pricing-v1",
        publishedAt:source.publishedAt,
        supersededAt:historical?currentCatalog.publishedAt:null,
        databaseNow
      }),{status:200});
    }
    if (pathName.endsWith("/restaurants")) {
      return new Response(JSON.stringify([{id:restaurantId,currency_code:"PKR",timezone:"Asia/Karachi"}]),{status:200});
    }
    if (pathName.endsWith("/branches")) {
      return new Response(JSON.stringify([{id:branchId,branch_code:"main",name:"Main Branch",is_active:true}]),{status:200});
    }
    if (pathName.endsWith("/rpc/flame_chick_sync_pos_order")) {
      const payload = JSON.parse(String(init?.body || "{}")).p_payload;
      posSyncPayloads.push(payload);
      if (payload.source!=="pos" || payload.actor_user_id!==authenticatedUserId ||
          payload.branch_id!==branchId || payload.fulfillment_type!=="dine_in" ||
          payload.payment_method_summary!==null || payload.total!==payload.subtotal ||
          !/^[0-9a-f]{64}$/.test(String(payload.request_hash))) {
        return new Response(JSON.stringify({message:"POS canonical payload invalid"}),{status:400});
      }
      return new Response(JSON.stringify({
        ok:true,already_processed:false,order_id:"99000000-0000-4000-8000-000000000099",
        order_number:"FC-261124-0099",local_order_id:payload.local_order_id,
        local_revision:payload.local_revision,status:"new",payment_status:"unpaid",
        fulfillment_type:"dine_in",subtotal:payload.subtotal,delivery_fee:0,total:payload.total,
        paid_amount:0,balance_due:payload.total,currency_code:"PKR",created_at:databaseNow
      }),{status:200});
    }
    return new Response(JSON.stringify({message:"Unexpected synthetic request: "+pathName}),{status:500});
  }) as typeof fetch;
  try {
    const localOrderId = "bb000000-0000-4000-8000-000000000001";
    async function invokePos(requestBody: Record<string, unknown>) {
      const request = new Request("https://flame-chick-disposable.supabase.co/functions/v1/flame-chick-order-api",{
        method:"POST",
        headers:{...headers,authorization:"Bearer synthetic-staff-token"},
        body:JSON.stringify(requestBody)
      });
      const response = await handleOrderApiRequest(request);
      return {status:response.status,body:await response.json() as Record<string,any>};
    }
    // Issue while this publication is still current, then sync after it has
    // been superseded. The server-signed lease must preserve the exact offline
    // publication without trusting a browser timestamp.
    databaseNow="2026-11-23T23:30:00.000Z";
    const issuedLease=await invokePos({
      action:"issue_pos_catalog_lease",
      publication_id:publicationId,
      version_id:"sha256:"+snapshotSha256
    });
    if(issuedLease.status!==201||issuedLease.body.ok!==true||
       issuedLease.body.publication_id!==publicationId||
       issuedLease.body.branch_id!==branchId||
       issuedLease.body.staff_user_id!==leaseIssuerUserId||
       typeof issuedLease.body.catalog_lease_token!=="string"){
      throw new Error("The staff Order API did not issue the exact catalog lease: "+JSON.stringify(issuedLease));
    }
    if(Date.parse(issuedLease.body.expires_at)-Date.parse(issuedLease.body.issued_at)!==24*60*60*1000){
      throw new Error("The Order API did not issue a full 24-hour offline Dine-in authorization.");
    }

    // The original cashier can finish their shift. A second active cashier
    // on the same branch must be able to reconnect and sync the saved check.
    authenticatedUserId=sameBranchCashierUserId;

    // The cashier completed the local check against publication 2. Before it
    // reconnects, Admin publishes a new price in publication 3. The original
    // publication remains the source of truth for that completed check.
    const completedAtPrice=Number(standaloneVariant.price);
    const updatedMenuPrice=completedAtPrice+125;
    const changedCurrentSnapshot=JSON.parse(JSON.stringify(snapshot));
    const changedCurrentVariant=changedCurrentSnapshot.productVariants.find((row:any)=>row.variantId===variantId);
    if(!changedCurrentVariant)throw new Error("The synthetic updated menu lost the target product variant.");
    changedCurrentVariant.price=updatedMenuPrice;
    currentCatalog={
      snapshot:changedCurrentSnapshot,
      publicationId:"cc000000-0000-4000-8000-000000000099",
      publicationNumber:3,
      snapshotSha256:"d".repeat(64),
      publishedAt:"2026-11-24T00:00:00.000Z",
      versionId:"sha256:"+"d".repeat(64)
    };
    // The local check remains queued beyond the full 24-hour lease window.
    // Sync must still be automatic and price from the exact original publication.
    databaseNow=new Date(Date.parse(issuedLease.body.expires_at)+60*60*1000).toISOString();
    const body = {
      action:"sync_pos_order",
      local_order_id:localOrderId,
      local_revision:1,
      dine_in_lifecycle_version:2,
      catalog_lease_token:issuedLease.body.catalog_lease_token,
      publication_id:publicationId,
      version_id:"sha256:"+snapshotSha256,
      fulfillment_type:"dine_in",
      table_reference:"TABLE-01",
      table_label_snapshot:"Table 1",
      customer:{name:"Walk-in Customer",phone:""},
      items:[{
        kind:"product",productId,productVariantId:variantId,quantity:1,modifiers:[],
        price:0.01,line_total:0.01
      }],
      subtotal:0.01,total:0.01,branch_id:"aa000000-0000-4000-8000-000000000099",
      actor_user_id:"aa000000-0000-4000-8000-000000000098"
    };
    const first = await invokePos(body);
    if (first.status!==201 || first.body.ok!==true ||
        first.body.order_id!=="99000000-0000-4000-8000-000000000099" ||
        first.body.presentation.subtotal!==completedAtPrice ||
        first.body.total!==completedAtPrice ||
        first.body.total===updatedMenuPrice) {
      throw new Error("The completed Dine-in order did not retain the price from its original publication after the current catalog price changed: "+JSON.stringify(first));
    }
    if(requestedCatalogPublications[0]!==publicationId){
      throw new Error("The Order API did not resolve the exact publication ID pinned by the POS request.");
    }
    if(posSyncPayloads[0]?.pos_created_at!==null||
       posSyncPayloads[0]?.catalog_database_now!==undefined||
       posSyncPayloads[0]?.catalog_lease_token!==undefined||
       posSyncPayloads[0]?.dine_in_lifecycle_version!==undefined){
      throw new Error("Client-only timestamps or signed authorization metadata leaked into the database RPC payload.");
    }
    if(Number(posSyncPayloads[0]?.subtotal)!==completedAtPrice||
       Number(posSyncPayloads[0]?.total)!==completedAtPrice||
       posSyncPayloads[0]?.catalog_publication_id!==publicationId){
      throw new Error("The database RPC payload did not preserve the completed order's original publication and price.");
    }

    const rpcCountBeforeForgedClock=posSyncPayloads.length;
    const forgedBrowserClock=await invokePos({
      ...body,
      pos_created_at:"1900-01-01T00:00:00.000Z",
      catalog_database_now:"2999-01-01T00:00:00.000Z"
    });
    if(forgedBrowserClock.status!==201||posSyncPayloads.length!==rpcCountBeforeForgedClock+1||
       posSyncPayloads.at(-1)?.pos_created_at!==null){
      throw new Error("Browser timestamps affected V2 pricing or reached the Production RPC.");
    }

    const rpcCountBeforeWrongBranch=posSyncPayloads.length;
    // resolveStaffContext is intentionally cached per authenticated user.
    // Use a distinct active cashier to model a user authorized only for the
    // other branch rather than mutating an already-cached staff context.
    authenticatedUserId=otherBranchCashierUserId;
    authenticatedStaffBranchId="aa000000-0000-4000-8000-000000000099";
    const wrongBranch=await invokePos(body);
    if(wrongBranch.status!==409||
       wrongBranch.body.error?.code!=="POS_CATALOG_LEASE_SCOPE_MISMATCH"||
       posSyncPayloads.length!==rpcCountBeforeWrongBranch){
      throw new Error("A cashier from another branch was able to synchronize this saved Dine-in order.");
    }
    authenticatedUserId=sameBranchCashierUserId;
    authenticatedStaffBranchId=branchId;

    const rpcCountBeforeTamperedLease=posSyncPayloads.length;
    const leaseParts=String(body.catalog_lease_token).split(".");
    const leaseSignature=(leaseParts[1][0]==="A"?"B":"A")+leaseParts[1].slice(1);
    const tamperedLease=await invokePos({...body,catalog_lease_token:leaseParts[0]+"."+leaseSignature});
    if(tamperedLease.status!==409||tamperedLease.body.error?.code!=="POS_CATALOG_LEASE_INVALID"||
       posSyncPayloads.length!==rpcCountBeforeTamperedLease){
      throw new Error("A tampered offline catalog lease was accepted.");
    }


    if(posSyncPayloads[0]?.catalog_lease_issuer_user_id!==leaseIssuerUserId){
      throw new Error("The signed catalog lease issuer was not retained separately from the current sync actor.");
    }

    const countBeforeExactRetry=posSyncPayloads.length;
    const exactRetry = await invokePos(body);
    const exactRetryPayload=posSyncPayloads[posSyncPayloads.length-1];
    if (exactRetry.status!==201 || exactRetry.body.ok!==true ||
        posSyncPayloads.length!==countBeforeExactRetry+1 ||
        !exactRetryPayload ||
        posSyncPayloads[0].request_hash!==posSyncPayloads[1].request_hash ||
        posSyncPayloads[0].request_hash!==exactRetryPayload.request_hash) {
      throw new Error("An identical POS retry or a changed browser clock altered the canonical request fingerprint.");
    }

    const countBeforeChangedContent=posSyncPayloads.length;
    const changedSameRevision = await invokePos({...body,notes:"changed payload at the same local revision"});
    const changedCanonical=posSyncPayloads[posSyncPayloads.length-1];
    if (changedSameRevision.status!==201 || changedSameRevision.body.ok!==true ||
        posSyncPayloads.length!==countBeforeChangedContent+1 ||
        !changedCanonical ||
        changedCanonical.local_order_id!==posSyncPayloads[0].local_order_id ||
        changedCanonical.local_revision!==posSyncPayloads[0].local_revision ||
        changedCanonical.request_hash===posSyncPayloads[0].request_hash) {
      throw new Error("A changed POS payload at the same revision did not receive a different canonical fingerprint.");
    }

    const historicalLookupsBeforeLegacy=requestedCatalogPublications.length;
    const rpcCountBeforeLegacy=posSyncPayloads.length;
    const {
      dine_in_lifecycle_version: _legacyLifecycleVersion,
      catalog_lease_token: _legacyCatalogLease,
      ...legacyDineInBody
    }=body;
    const legacyDineIn=await invokePos({
      ...legacyDineInBody,
      publication_id:currentCatalog.publicationId,
      version_id:currentCatalog.versionId
    });
    if(legacyDineIn.status!==201||legacyDineIn.body.ok!==true||
       requestedCatalogPublications.length!==historicalLookupsBeforeLegacy||
       posSyncPayloads.length!==rpcCountBeforeLegacy+1){
      throw new Error("Legacy Production-linked Dine-in did not remain on the existing current-catalog compatibility route.");
    }

    const rpcCountBeforeWrongPublication=posSyncPayloads.length;
    const wrongPublication=await invokePos({
      ...body,
      publication_id:"cc000000-0000-4000-8000-000000000099"
    });
    if(wrongPublication.status!==409||
       wrongPublication.body.error?.code!=="POS_CATALOG_PUBLICATION_MISMATCH"||
       posSyncPayloads.length!==rpcCountBeforeWrongPublication||
       requestedCatalogPublications.at(-1)!=="cc000000-0000-4000-8000-000000000099"){
      throw new Error("The Order API did not fail closed when the historical catalog reader returned a different publication.");
    }

    const readsBeforeInvalidPublication=requestedCatalogPublications.length;
    const invalidPublication=await invokePos({...body,publication_id:"not-a-uuid"});
    if(invalidPublication.status!==400||
       invalidPublication.body.error?.code!=="POS_CATALOG_PUBLICATION_ID_INVALID"||
       requestedCatalogPublications.length!==readsBeforeInvalidPublication||
       posSyncPayloads.length!==rpcCountBeforeWrongPublication){
      throw new Error("An invalid POS publication ID reached the historical catalog reader or order RPC.");
    }

    console.log("Authenticated POS Dine-in sync: exact historical catalog lookup, trusted branch, original server V3 price after menu updates and 24-hour expiry, signed proof/tamper rejection, browser-clock independence and legacy compatibility passed.");
  } finally {
    globalThis.fetch=originalFetch;
  }
});


Deno.test("authenticated POS Dine-in append validates the final cart and can atomically collect full payment", async () => {
  const syncPayloads: Record<string, any>[] = [];
  const readSyncPayloadCount=()=>syncPayloads.length;
  let mismatchAppendAcknowledgement=false;
  let mismatchPaymentAcknowledgement=false;
  let replayLocalOrderId="";
  let replayAmendmentId="";
  let replayRequestId="";
  let replayClientRequestHash="";
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = input instanceof Request ? input.url : String(input);
    const url = new URL(rawUrl);
    const pathName = url.pathname;
    const method = String(init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (pathName.endsWith("/auth/v1/user")) {
      return json({id:"aa000000-0000-4000-8000-000000000001"});
    }
    if (pathName.endsWith("/rpc/flame_chick_get_staff_context")) {
      return json({
        restaurant_id:restaurantId,
        role_rows:[{restaurant_id:restaurantId,role_key:"cashier",branch_id:branchId,is_active:true}],
        branches:[{id:branchId,branch_code:"main",is_active:true}]
      });
    }
    if ((pathName.endsWith("/rpc/flame_chick_catalog_public_read") || pathName.endsWith("/rpc/flame_chick_catalog_public_read_version"))) {
      return json({
        published:true,snapshot,publicationId,publicationNumber,schemaVersion:3,
        snapshotSha256,draftRevision:92,pricingEngineVersion:"flame-chick-pricing-v1",
        publishedAt,supersededAt:null,databaseNow
      });
    }
    if (pathName.endsWith("/restaurants")) return json([{id:restaurantId,currency_code:"PKR",timezone:"Asia/Karachi"}]);
    if (pathName.endsWith("/branches")) return json([{id:branchId,branch_code:"main",name:"Main Branch",is_active:true}]);
    if (pathName.endsWith("/orders") && method==="GET") {
      return json([{
        id:"99000000-0000-4000-8000-000000000077",
        order_number:"FC-261209-0077",
        local_order_id:replayLocalOrderId,
        local_revision:2,
        fulfillment_type:"dine_in",
        status:"completed",
        payment_status:"paid",
        subtotal:Number(standaloneVariant.price)*2,
        delivery_fee:0,
        delivery_fee_waived:false,
        delivery_fee_before_waiver:null,
        total:Number(standaloneVariant.price)*2,
        paid_amount:Number(standaloneVariant.price)*2,
        balance_due:0,
        currency_code:"PKR",
        created_at:databaseNow,
        pos_client_request_hash:replayClientRequestHash
      }]);
    }
    if (pathName.endsWith("/order_status_history") && method==="GET") {
      return json([{
        request_id:replayAmendmentId,
        metadata:{
          local_order_id:replayLocalOrderId,
          local_revision:2,
          base_server_revision:1
        }
      }]);
    }
    if (pathName.endsWith("/payments") && method==="GET") {
      return json([{
        id:"ee000000-0000-4000-8000-000000000077",
        amount:Number(standaloneVariant.price)*2,
        payment_method:"cash",
        status:"succeeded",
        idempotency_key:replayRequestId
      }]);
    }
    if (pathName.endsWith("/rpc/flame_chick_sync_pos_order") && method==="POST") {
      const payload=JSON.parse(String(init?.body||"{}")).p_payload;
      syncPayloads.push(payload);
      if(payload.notes==="changed details using the same local revision"){
        return json({ok:false,error:{
          code:"POS_ORDER_REVISION_CONFLICT",
          message:"This revision was already used with different order details."
        }});
      }
      const fullTotal=Number(payload.full_order_total);
      if(payload.fulfillment_type!=="dine_in"||payload.amendment_mode!=="append"||
         payload.base_server_revision!==1||payload.local_revision!==2||
         payload.items?.length!==1||payload.payment?.amount!==fullTotal||
         payload.total!==payload.subtotal||!Number.isFinite(fullTotal)||
         !/^[0-9a-f]{64}$/.test(String(payload.request_hash))){
        return json({message:"Dine-in append canonical payload invalid"},400);
      }
      return json({
        ok:true,already_processed:false,order_id:"99000000-0000-4000-8000-000000000077",
        order_number:"FC-261209-0077",local_order_id:payload.local_order_id,
        local_revision:payload.local_revision,status:"completed",payment_status:"paid",
        fulfillment_type:"dine_in",subtotal:fullTotal,delivery_fee:0,total:fullTotal,
        paid_amount:fullTotal,balance_due:0,currency_code:"PKR",created_at:databaseNow,
        amendment_request_id:mismatchAppendAcknowledgement
          ?"ff000000-0000-4000-8000-000000000077":payload.amendment_request_id,
        payment_id:"ee000000-0000-4000-8000-000000000077",
        request_id:mismatchPaymentAcknowledgement
          ?"ff000000-0000-4000-8000-000000000078":payload.payment.request_id,
        amount:payload.payment.amount,
        payment_method:payload.payment.payment_method
      });
    }
    return json({message:"Unexpected synthetic request: "+method+" "+pathName},500);
  }) as typeof fetch;
  try {
    const localOrderId="bb000000-0000-4000-8000-000000000077";
    const requestId="cc000000-0000-4000-8000-000000000077";
    const amendmentId="dd000000-0000-4000-8000-000000000077";
    const line={kind:"product",productId,productVariantId:variantId,quantity:1,modifiers:[]};
    const body={
      action:"sync_pos_order",local_order_id:localOrderId,local_revision:2,
      publication_id:publicationId,version_id:"sha256:"+snapshotSha256,
      fulfillment_type:"dine_in",customer:{name:"Table 7 QA",phone:""},notes:"",
      table_reference:"TABLE-07",table_label_snapshot:"Table 7",kitchen_timing:"now",
      items:[line],subtotal:0.01,total:0.01,
      amendment_mode:"append",base_server_revision:1,amendment_request_id:amendmentId,
      full_order_items:[line,line],
      payment:{request_id:requestId,amount:Number(standaloneVariant.price)*2,payment_method:"cash"}
    };
    const stable=(value:unknown):string=>{
      if(Array.isArray(value))return "["+value.map(stable).join(",")+"]";
      if(value&&typeof value==="object"){
        const record=value as Record<string,unknown>;
        return "{"+Object.keys(record).sort().map(key=>JSON.stringify(key)+":"+stable(record[key])).join(",")+"}";
      }
      return JSON.stringify(value)??"null";
    };
    const hashBytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(stable(body)));
    const clientRequestHash=Array.from(new Uint8Array(hashBytes),byte=>byte.toString(16).padStart(2,"0")).join("");
    replayLocalOrderId=localOrderId;
    replayAmendmentId=amendmentId;
    replayRequestId=requestId;
    replayClientRequestHash=clientRequestHash;
    async function invokePos(requestBody:Record<string,unknown>){
      const request=new Request("https://flame-chick-disposable.supabase.co/functions/v1/flame-chick-order-api",{
        method:"POST",headers:{...headers,authorization:"Bearer synthetic-staff-token"},
        body:JSON.stringify(requestBody)
      });
      const response=await handleOrderApiRequest(request);
      return {status:response.status,body:await response.json() as Record<string,any>};
    }

    const invalid=await invokePos({...body,full_order_items:undefined});
    if(invalid.status!==400||invalid.body.error?.code!=="POS_DINE_IN_APPEND_INVALID"||readSyncPayloadCount()!==0){
      throw new Error("Append without the full final cart was not rejected before the database RPC: "+JSON.stringify(invalid));
    }

    const appended=await invokePos(body);
    const expectedTotal=Number(standaloneVariant.price)*2;
    if(appended.status!==201||appended.body.ok!==true||appended.body.local_revision!==2||
       appended.body.status!=="completed"||appended.body.payment_status!=="paid"||
       Number(appended.body.total)!==expectedTotal||Number(appended.body.balance_due)!==0||
       appended.body.amendment_request_id!==amendmentId||
       appended.body.request_id!==requestId||Number(appended.body.amount)!==expectedTotal||
       appended.body.payment_method!=="cash"||
       appended.body.payment_id!=="ee000000-0000-4000-8000-000000000077"||
       readSyncPayloadCount()!==1){
      throw new Error("Append plus full payment failed: "+JSON.stringify(appended));
    }
    const persistedPayload=syncPayloads[0];
    if(persistedPayload.items.length!==1||Number(persistedPayload.full_order_subtotal)!==expectedTotal||
       Number(persistedPayload.full_order_total)!==expectedTotal||
       persistedPayload.amendment_request_id!==amendmentId||
       persistedPayload.payment?.request_id!==requestId||
       persistedPayload.payment?.amount!==expectedTotal){
      throw new Error("The database RPC did not receive the verified delta, full cart total and atomic payment intent.");
    }
    mismatchAppendAcknowledgement=true;
    const wrongAppendAck=await invokePos(body);
    if(wrongAppendAck.status!==200||wrongAppendAck.body.ok!==true||
       wrongAppendAck.body.already_processed!==true||
       wrongAppendAck.body.amendment_request_id!==amendmentId||
       wrongAppendAck.body.request_id!==requestId||
       wrongAppendAck.body.payment_id!=="ee000000-0000-4000-8000-000000000077"){
      throw new Error("The exact accepted Dine-in append/payment was not recovered from its database audit records after a wrong response echo: "+JSON.stringify(wrongAppendAck));
    }
    mismatchAppendAcknowledgement=false;

    mismatchPaymentAcknowledgement=true;
    const wrongPaymentAck=await invokePos(body);
    if(wrongPaymentAck.status!==200||wrongPaymentAck.body.ok!==true||
       wrongPaymentAck.body.already_processed!==true||
       wrongPaymentAck.body.request_id!==requestId||
       wrongPaymentAck.body.payment_id!=="ee000000-0000-4000-8000-000000000077"){
      throw new Error("The exact accepted payment was not recovered from its database ledger after a wrong response echo: "+JSON.stringify(wrongPaymentAck));
    }
    mismatchPaymentAcknowledgement=false;

    const changedSameRevision=await invokePos({...body,notes:"changed details using the same local revision"});
    if(changedSameRevision.status!==409||
       changedSameRevision.body.error?.code!=="POS_ORDER_REVISION_CONFLICT"){
      throw new Error("Changed Dine-in details at an already-accepted revision were not left in conflict: "+JSON.stringify(changedSameRevision));
    }

    console.log("Authenticated POS Dine-in append: final-cart V3 pricing, exact append UUID, exact payment UUID/amount/method/payment ID and mismatch rejection passed.");
  } finally {
    globalThis.fetch=originalFetch;
  }
});

Deno.test("authenticated POS order board supports exact Table lookup and a branch-scoped active Dine-in board", async () => {
  const orderQueries:URLSearchParams[]=[];
  const tableOrderId="99000000-0000-4000-8000-000000000007";
  globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const rawUrl=input instanceof Request?input.url:String(input);
    const url=new URL(rawUrl);
    const pathName=url.pathname;
    if(pathName.endsWith("/auth/v1/user"))return json({id:"aa000000-0000-4000-8000-000000000001"});
    if(pathName.endsWith("/rpc/flame_chick_get_staff_context"))return json({
      restaurant_id:restaurantId,
      role_rows:[{restaurant_id:restaurantId,role_key:"cashier",branch_id:branchId,is_active:true}],
      branches:[{id:branchId,branch_code:"main",is_active:true}]
    });
    if(pathName.endsWith("/orders")){
      orderQueries.push(url.searchParams);
      return json([{id:tableOrderId,branch_id:branchId,source:"pos",fulfillment_type:"dine_in",status:"served"}]);
    }
    return json({message:"Unexpected board request: "+pathName},500);
  }) as typeof fetch;
  try{
    async function invokeBoard(query:string){
      const request=new Request("https://flame-chick-disposable.supabase.co/functions/v1/flame-chick-order-api?"+query,{
        method:"GET",headers:{...headers,authorization:"Bearer synthetic-staff-token"}
      });
      const response=await handleOrderApiRequest(request);
      return {status:response.status,body:await response.json() as Record<string,any>};
    }
    const open=await invokeBoard("board=open_dinein&limit=100&source=pos&fulfillment_type=dine_in");
    const qOpen=orderQueries[0];
    if(open.status!==200||open.body.ok!==true||
       qOpen.get("branch_id")!=="eq."+branchId||
       qOpen.get("source")!=="eq.pos"||
       qOpen.get("fulfillment_type")!=="eq.dine_in"||
       qOpen.get("status")!=="in.(new,accepted,preparing,ready,served)"){
      throw new Error("Active Dine-in board was not filtered to this authorized branch: "+JSON.stringify({open,query:qOpen?.toString()}));
    }
    const exact=await invokeBoard("board=all&limit=1&source=pos&order_id="+tableOrderId);
    const qExact=orderQueries[1];
    if(exact.status!==200||exact.body.ok!==true||qExact.get("id")!=="eq."+tableOrderId||
       qExact.get("branch_id")!=="eq."+branchId||qExact.get("source")!=="eq.pos"){
      throw new Error("Exact Production order lookup did not enforce server ID and staff branch scope: "+JSON.stringify({exact,query:qExact?.toString()}));
    }
    const localOrderId="bb000000-0000-4000-8000-000000000007";
    const byLocal=await invokeBoard("board=all&limit=1&source=pos&local_order_id="+localOrderId);
    const qLocal=orderQueries[2];
    if(byLocal.status!==200||byLocal.body.ok!==true||
       qLocal.get("local_order_id")!=="eq."+localOrderId||
       qLocal.get("branch_id")!=="eq."+branchId||qLocal.get("source")!=="eq.pos"){
      throw new Error("Exact local POS order recovery did not enforce immutable local ID and staff branch scope: "+JSON.stringify({byLocal,query:qLocal?.toString()}));
    }
    const invalid=await invokeBoard("board=open_dinein&limit=100&source=pos");
    if(invalid.status!==400||invalid.body.error?.code!=="DINE_IN_BOARD_FILTER_REQUIRED"||orderQueries.length!==3){
      throw new Error("Open Dine-in board accepted missing fulfilment filter: "+JSON.stringify(invalid));
    }
    const invalidLocal=await invokeBoard("board=all&limit=1&source=pos&local_order_id=not-a-uuid");
    if(invalidLocal.status!==400||invalidLocal.body.error?.code!=="LOCAL_ORDER_ID_INVALID"||orderQueries.length!==3){
      throw new Error("Exact local POS recovery accepted an invalid local ID: "+JSON.stringify(invalidLocal));
    }
    console.log("POS order board: exact Table 7 lookup, exact local POS recovery and branch-scoped active Dine-in query passed.");
  } finally {
    globalThis.fetch=originalFetch;
  }
});

Deno.test("authenticated POS Delivery sync accepts category-driven Chicken Burger variant IDs", async () => {
  const ids = burgerFixture.IDS;
  const source = burgerFixture.createCategoryBurgerSnapshot({
    quantity: 3,
    allowRepeat: true,
    maxPerChoice: 3
  });
  source.restaurantId = restaurantId;
  source.branches = source.branches.map((row: any) => ({ ...row, branchId }));
  source.publicationId = publicationId;
  source.publicationNumber = publicationNumber;
  source.versionId = "sha256:" + snapshotSha256;
  source.databaseNow = initialNow;
  source.scheduleSets = (source.scheduleSets || []).map((set: any) => ({
    ...set,
    windows: (set.windows || []).map((window: any) => ({
      ...window, localStart: "10:00:00", localEnd: "11:00:00", isAllDay: false
    }))
  }));

  const burgerGroupId = ids.componentGroup;
  const drinkGroupId = ids.drinkComponentGroup;
  const dealId = ids.deal;
  const dealVariantId = ids.dealVariant;
  const areaIdForTest = "22000000-0000-4000-8000-000000000001";
  const posSyncPayloads: Record<string, any>[] = [];
  const requests = [
    {
      local_order_id: "bb000000-0000-4000-8000-000000000101",
      components: [
        { component_option_id: ids.ogCrunchVariant, product_id: ids.ogCrunchProduct, product_variant_id: ids.ogCrunchVariant, modifiers: [] },
        { component_option_id: ids.injectorVariant, product_id: ids.injectorProduct, product_variant_id: ids.injectorVariant, modifiers: [] },
        { component_option_id: ids.nashvilleFireVariant, product_id: ids.nashvilleFireProduct, product_variant_id: ids.nashvilleFireVariant, modifiers: [] }
      ]
    },
    {
      local_order_id: "bb000000-0000-4000-8000-000000000102",
      // POS sync expands a repeated selection into one component record per burger.
      components: Array.from({ length: 3 }, () => ({
        component_option_id: ids.injectorVariant,
        product_id: ids.injectorProduct,
        product_variant_id: ids.injectorVariant,
        modifiers: []
      }))
    },
    {
      local_order_id: "bb000000-0000-4000-8000-000000000103",
      freeDelivery: true,
      components: [
        { component_option_id: ids.ogCrunchVariant, product_id: ids.ogCrunchProduct, product_variant_id: ids.ogCrunchVariant, modifiers: [] },
        { component_option_id: ids.injectorVariant, product_id: ids.injectorProduct, product_variant_id: ids.injectorVariant, modifiers: [] },
        { component_option_id: ids.nashvilleFireVariant, product_id: ids.nashvilleFireProduct, product_variant_id: ids.nashvilleFireVariant, modifiers: [] }
      ]
    },
    {
      local_order_id: "bb000000-0000-4000-8000-000000000104",
      manualFee: 17.5,
      components: [
        { component_option_id: ids.ogCrunchVariant, product_id: ids.ogCrunchProduct, product_variant_id: ids.ogCrunchVariant, modifiers: [] },
        { component_option_id: ids.injectorVariant, product_id: ids.injectorProduct, product_variant_id: ids.injectorVariant, modifiers: [] },
        { component_option_id: ids.nashvilleFireVariant, product_id: ids.nashvilleFireProduct, product_variant_id: ids.nashvilleFireVariant, modifiers: [] }
      ]
    },
    {
      local_order_id: "bb000000-0000-4000-8000-000000000106",
      manualFee: 0,
      components: [
        { component_option_id: ids.ogCrunchVariant, product_id: ids.ogCrunchProduct, product_variant_id: ids.ogCrunchVariant, modifiers: [] },
        { component_option_id: ids.injectorVariant, product_id: ids.injectorProduct, product_variant_id: ids.injectorVariant, modifiers: [] },
        { component_option_id: ids.nashvilleFireVariant, product_id: ids.nashvilleFireProduct, product_variant_id: ids.nashvilleFireVariant, modifiers: [] }
      ]
    }
  ];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = input instanceof Request ? input.url : String(input);
    const url = new URL(rawUrl);
    const pathName = url.pathname;
    const method = String(init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();

    if (pathName.endsWith("/auth/v1/user") && method === "GET") {
      return json({ id: "aa000000-0000-4000-8000-000000000001" });
    }
    if (pathName.endsWith("/rpc/flame_chick_get_staff_context")) {
      return json({
        restaurant_id:restaurantId,
        role_rows:[{restaurant_id:restaurantId,role_key:"cashier",branch_id:branchId,is_active:true}],
        branches:[{id:branchId,branch_code:"main",is_active:true}]
      });
    }
    if ((pathName.endsWith("/rpc/flame_chick_catalog_public_read") || pathName.endsWith("/rpc/flame_chick_catalog_public_read_version"))) {
      return json({
        published: true, snapshot: source, publicationId, publicationNumber, schemaVersion: 3,
        snapshotSha256, draftRevision: 92, pricingEngineVersion: "flame-chick-pricing-v1",
        publishedAt, databaseNow: initialNow
      });
    }
    if (pathName.endsWith("/restaurants")) {
      return json([{ id: restaurantId, currency_code: "PKR", timezone: "Asia/Karachi" }]);
    }
    if (pathName.endsWith("/branches")) {
      return json([{ id: branchId, branch_code: "main", name: "Main Branch", is_active: true }]);
    }
    if (pathName.endsWith("/delivery_areas")) {
      return json([{ id: areaIdForTest, name: "Synthetic Area", name_ur: null, delivery_fee: 50, sort_order: 1 }]);
    }
    if (pathName.endsWith("/branch_delivery_settings")) {
      return json([{ not_listed_delivery_fee: null }]);
    }
    if (pathName.endsWith("/rpc/flame_chick_sync_pos_order")) {
      const payload = JSON.parse(String(init?.body || "{}")).p_payload;
      posSyncPayloads.push(payload);
      return json({
        ok: true, already_processed: false,
        order_id: "99000000-0000-4000-8000-000000000099",
        order_number: "FC-261125-0099",
        local_order_id: payload.local_order_id,
        local_revision: payload.local_revision,
        status: "new", payment_status: "unpaid", fulfillment_type: "delivery",
        subtotal: payload.subtotal, delivery_fee: payload.delivery_fee,
        delivery_fee_waived: payload.delivery_fee_waived === true,
        delivery_fee_before_waiver: payload.delivery_fee_before_waiver,
        delivery_fee_manual_override: payload.delivery?.manual_fee_override??null,
        total: payload.total,
        paid_amount: 0, balance_due: payload.total, currency_code: "PKR", created_at: initialNow
      });
    }
    return json({ message: "Unexpected synthetic POS category-burger request: " + method + " " + pathName }, 500);
  }) as typeof fetch;

  try {
    for (const [index, item] of requests.entries()) {
      const body = {
        action: "sync_pos_order",
        local_order_id: item.local_order_id,
        local_revision: 1,
        publication_id: publicationId,
        version_id: "sha256:" + snapshotSha256,
        fulfillment_type: "delivery",
        customer: { name: "Synthetic POS Delivery", phone: "03001234567" },
        delivery: {
          selection_type: "listed_area",
          area_id: areaIdForTest,
          address: "House 12, Synthetic QA Road",
          instructions: "Ring bell",
          fee_snapshot: 50,
          free_delivery: item.freeDelivery === true,
          ...(item.manualFee!==undefined?{manual_fee_override:item.manualFee}:{})
        },
        items: [{
          kind: "deal",
          deal_id: dealId,
          deal_variant_id: dealVariantId,
          quantity: 1,
          component_groups: [
            { component_group_id: burgerGroupId, components: item.components },
            {
              component_group_id: drinkGroupId,
              components: [{
                component_option_id: ids.drinkComponentOption,
                product_id: ids.drinkProduct,
                product_variant_id: ids.drinkVariant,
                modifiers: []
              }]
            }
          ]
        }]
      };
      const request = new Request("https://flame-chick-disposable.supabase.co/functions/v1/flame-chick-order-api", {
        method: "POST",
        headers: { ...headers, authorization: "Bearer synthetic-staff-token" },
        body: JSON.stringify(body)
      });
      const response = await handleOrderApiRequest(request);
      const result = await response.json() as Record<string, any>;
      if (response.status !== 201 || result.ok !== true || result.local_order_id !== item.local_order_id) {
        throw new Error("Category-driven POS Delivery sync " + index + " failed: " + JSON.stringify(result));
      }
      const expectedBase = Number(source.dealVariants.find((row: any) => row.dealVariantId === dealVariantId)?.basePrice);
      const expectedDeliveryFee = item.freeDelivery === true ? 0 : (item.manualFee!==undefined?item.manualFee:50);
      if (Number(result.subtotal) !== expectedBase || Number(result.delivery_fee) !== expectedDeliveryFee ||
          Number(result.total) !== expectedBase + expectedDeliveryFee) {
        throw new Error("Category-driven Burger selection changed the fixed deal price or delivery fee: " + JSON.stringify(result));
      }
      if (item.freeDelivery === true && (
          result.delivery_fee_waived !== true ||
          Number(result.delivery_fee_before_waiver) !== 50 ||
          posSyncPayloads[index]?.delivery?.free_delivery !== true ||
          posSyncPayloads[index]?.delivery_fee !== 0
      )) {
        throw new Error("POS Free Delivery did not preserve the configured fee and apply a zero delivery charge.");
      }
      if(item.manualFee!==undefined&&(
        Number(result.delivery_fee_manual_override)!==item.manualFee||
        Number(posSyncPayloads[index]?.delivery?.fee_snapshot)!==50||
        Number(posSyncPayloads[index]?.delivery?.manual_fee_override)!==item.manualFee||
        Number(posSyncPayloads[index]?.delivery_fee)!==item.manualFee||
        posSyncPayloads[index]?.delivery?.free_delivery!==false
      )){
        throw new Error("Manual Delivery Charge did not replace the fee while preserving the original area-fee snapshot.");
      }
      const canonicalDeal = posSyncPayloads[index]?.items?.[0];
      const scheduleOverride = canonicalDeal?.item_snapshot?.posScheduleOverride;
      if (scheduleOverride?.reasonCode !== "OUTSIDE_DEAL_HOURS" ||
          scheduleOverride?.authorizedRole !== "cashier" ||
          scheduleOverride?.authorizedAt !== initialNow ||
          !["branch", "global", "collection"].includes(scheduleOverride?.scheduleSource) ||
          scheduleOverride?.scheduleTimezone !== "Asia/Karachi" ||
          typeof scheduleOverride?.scheduleSetId !== "string") {
        throw new Error("Authenticated POS sync did not record the cashier's trusted out-of-hours deal override.");
      }
      const normalizedBurger = canonicalDeal?.components?.filter((row: any) => row.deal_component_id === burgerGroupId) || [];
      if (normalizedBurger.length !== 3 || normalizedBurger.some((row: any) => Number(row.unit_price_snapshot) !== 0)) {
        throw new Error("The canonical POS order did not retain three INCLUDED zero-surcharge Burger components.");
      }
      if (index === requests.length - 1) {
        const invalidBody = { ...body, delivery: { ...body.delivery, free_delivery: "true" } };
        const invalidRequest = new Request("https://flame-chick-disposable.supabase.co/functions/v1/flame-chick-order-api", {
          method: "POST",
          headers: { ...headers, authorization: "Bearer synthetic-staff-token" },
          body: JSON.stringify(invalidBody)
        });
        const invalidResponse = await handleOrderApiRequest(invalidRequest);
        const invalidResult = await invalidResponse.json() as Record<string, any>;
        if (invalidResponse.status !== 400 || invalidResult.error?.code !== "POS_DELIVERY_FREE_FLAG_INVALID" ||
            posSyncPayloads.length !== requests.length) {
          throw new Error("POS Free Delivery accepted a non-boolean flag or reached the database RPC.");
        }
      }
    }
    const invalidManualCases=[
      {manual_fee_override:"17.50",free_delivery:false},
      {manual_fee_override:-1,free_delivery:false},
      {manual_fee_override:17.555,free_delivery:false},
      {manual_fee_override:0,free_delivery:true}
    ];
    for(const invalidDelivery of invalidManualCases){
      const invalidBody={
        action:"sync_pos_order",local_order_id:"bb000000-0000-4000-8000-000000000105",
        local_revision:1,publication_id:publicationId,version_id:"sha256:"+snapshotSha256,
        fulfillment_type:"delivery",customer:{name:"Manual Fee Invalid",phone:"03001234567"},
        delivery:{selection_type:"listed_area",area_id:areaIdForTest,address:"House 12, Synthetic QA Road",
          fee_snapshot:50,...invalidDelivery},
        items:[{kind:"deal",deal_id:dealId,deal_variant_id:dealVariantId,quantity:1,component_groups:[
          {component_group_id:burgerGroupId,components:requests[0].components},
          {component_group_id:drinkGroupId,components:[{component_option_id:ids.drinkComponentOption,product_id:ids.drinkProduct,product_variant_id:ids.drinkVariant,modifiers:[]}]}
        ]}]
      };
      const invalidRequest=new Request("https://flame-chick-disposable.supabase.co/functions/v1/flame-chick-order-api",{
        method:"POST",headers:{...headers,authorization:"Bearer synthetic-staff-token"},body:JSON.stringify(invalidBody)
      });
      const invalidResponse=await handleOrderApiRequest(invalidRequest);
      const invalidResult=await invalidResponse.json() as Record<string,any>;
      if(invalidResponse.status!==400||
         !["POS_DELIVERY_MANUAL_OVERRIDE_INVALID","POS_DELIVERY_MANUAL_OVERRIDE_CONFLICT"].includes(String(invalidResult.error?.code))||
         posSyncPayloads.length!==requests.length){
        throw new Error("Authenticated POS Order API invalid manual override test failed: "+JSON.stringify({invalidDelivery,status:invalidResponse.status,error:invalidResult.error,posSyncPayloadCount:posSyncPayloads.length,expectedCount:requests.length}));
      }
    }
    console.log("Authenticated POS Delivery sync: fixed-area fee validation, Manual Delivery Charge override, Free Delivery waiver and strict amount validation passed.");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


Deno.test("authenticated Dine-in payment-only settlement derives trusted staff scope and exactly acknowledges idempotent payments", async () => {
  const cashierId="aa100000-0000-4000-8000-000000000001";
  const riderId="aa100000-0000-4000-8000-000000000002";
  const orderId="99000000-0000-4000-8000-000000000099";
  const localOrderId="bb100000-0000-4000-8000-000000000001";
  const requestId="cc100000-0000-4000-8000-000000000001";
  const paymentId="dd100000-0000-4000-8000-000000000001";
  const rpcPayloads: Record<string, any>[]=[];
  const readRpcCount=():number=>rpcPayloads.length;
  let mismatchAcknowledgement=false;
  globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(input instanceof Request?input.url:String(input));
    const pathName=url.pathname;
    const method=String(init?.method||(input instanceof Request?input.method:"GET")).toUpperCase();
    if(pathName.endsWith("/auth/v1/user")&&method==="GET"){
      const authorization=new Headers(init?.headers).get("authorization");
      if(authorization==="Bearer dinein-cashier-token")return json({id:cashierId});
      if(authorization==="Bearer dinein-rider-token")return json({id:riderId});
      return json({message:"Unauthorized"},401);
    }
    if(pathName.endsWith("/rpc/flame_chick_get_staff_context")&&method==="POST"){
      const userId=JSON.parse(String(init?.body||"{}")).p_user_id;
      const isRider=userId===riderId;
      return json({
        restaurant_id:restaurantId,
        role_rows:[{restaurant_id:restaurantId,role_key:isRider?"rider":"cashier",branch_id:branchId,is_active:true}],
        branches:[{id:branchId,branch_code:"main",is_active:true}]
      });
    }
    if(pathName.endsWith("/rpc/flame_chick_pos_settle_dinein_payment")&&method==="POST"){
      const payload=JSON.parse(String(init?.body||"{}")).p_payload;
      rpcPayloads.push(payload);
      if(payload.payment_method==="card"){
        return json({ok:false,error:{code:"POS_DINE_IN_PAYMENT_IDEMPOTENCY_CONFLICT",message:"The request ID was already used with different payment details."}});
      }
      return json({
        ok:true,already_processed:readRpcCount()>1,
        order_id:orderId,local_order_id:localOrderId,local_revision:4,
        status:"completed",payment_status:mismatchAcknowledgement?"unpaid":"paid",
        fulfillment_type:"dine_in",subtotal:765.5,delivery_fee:0,total:765.5,
        paid_amount:765.5,balance_due:0,currency_code:"PKR",
        payment_method_summary:"cash",payment_id:paymentId,
        request_id:requestId,amount:765.5,payment_method:"cash"
      });
    }
    return json({message:"Unexpected Dine-in payment test request: "+method+" "+pathName},500);
  }) as typeof fetch;

  async function invoke(token:string,body:Record<string,unknown>){
    const request=new Request("https://flame-chick-disposable.supabase.co/functions/v1/flame-chick-order-api",{
      method:"POST",headers:{...headers,authorization:"Bearer "+token},body:JSON.stringify(body)
    });
    const response=await handleOrderApiRequest(request);
    return {status:response.status,body:await response.json() as Record<string,any>};
  }

  try{
    const body={
      action:"settle_dinein_payment",order_id:orderId,local_order_id:localOrderId,
      local_revision:4,request_id:requestId,amount:765.5,payment_method:"cash",
      actor_user_id:riderId,branch_id:"aa200000-0000-4000-8000-000000000002",
      restaurant_id:"aa200000-0000-4000-8000-000000000003"
    };
    const settled=await invoke("dinein-cashier-token",body);
    if(settled.status!==201||settled.body.ok!==true||
       settled.body.order_id!==orderId||settled.body.local_order_id!==localOrderId||
       settled.body.local_revision!==4||settled.body.fulfillment_type!=="dine_in"||
       settled.body.status!=="completed"||settled.body.payment_status!=="paid"||
       settled.body.payment_id!==paymentId||Number(settled.body.balance_due)!==0||
       readRpcCount()!==1){
      throw new Error("The Dine-in payment-only action did not return the exact settlement acknowledgement: "+JSON.stringify(settled));
    }
    const trusted=rpcPayloads[0];
    if(trusted.actor_user_id!==cashierId||trusted.branch_id!==branchId||
       trusted.restaurant_id!==restaurantId||trusted.order_id!==orderId||
       trusted.local_order_id!==localOrderId||trusted.request_id!==requestId){
      throw new Error("Client-supplied staff, branch or restaurant context was trusted by the settlement API.");
    }

    const replay=await invoke("dinein-cashier-token",body);
    if(replay.status!==200||replay.body.ok!==true||replay.body.already_processed!==true||
       replay.body.payment_id!==paymentId||readRpcCount()!==2){
      throw new Error("An exact lost-acknowledgement retry did not replay the same payment: "+JSON.stringify(replay));
    }

    const conflicting=await invoke("dinein-cashier-token",{...body,payment_method:"card"});
    if(conflicting.status!==409||conflicting.body.error?.code!=="POS_DINE_IN_PAYMENT_IDEMPOTENCY_CONFLICT"||
       readRpcCount()!==3){
      throw new Error("Changed payment details under the same request ID were not rejected.");
    }

    const invalid=await invoke("dinein-cashier-token",{...body,amount:0});
    if(invalid.status!==400||invalid.body.error?.code!=="POS_DINE_IN_PAYMENT_REQUEST_INVALID"||
       readRpcCount()!==3){
      throw new Error("An invalid payment amount reached the database RPC.");
    }

    const denied=await invoke("dinein-rider-token",body);
    if(denied.status!==403||denied.body.error?.code!=="POS_DINE_IN_PAYMENT_STAFF_REQUIRED"||
       readRpcCount()!==3){
      throw new Error("A Rider was allowed to invoke Dine-in payment settlement.");
    }

    mismatchAcknowledgement=true;
    const mismatched=await invoke("dinein-cashier-token",body);
    if(mismatched.status!==503||mismatched.body.error?.code!=="POS_DINE_IN_PAYMENT_RESPONSE_MISMATCH"||
       readRpcCount()!==4){
      throw new Error("A non-matching database payment acknowledgement was not rejected.");
    }
    console.log("Authenticated Dine-in payment-only settlement: trusted staff scope, exact replay, changed-request rejection, role guard and acknowledgement verification passed.");
  }finally{
    globalThis.fetch=originalFetch;
  }
});


Deno.test("authenticated Delivery payment collection requires exact order and payment request acknowledgements", async () => {
  const cashierId="aa300000-0000-4000-8000-000000000001";
  const orderId="bb300000-0000-4000-8000-000000000001";
  const requestId="cc300000-0000-4000-8000-000000000001";
  const paymentId="dd300000-0000-4000-8000-000000000001";
  const rpcPayloads:Record<string,any>[]=[];
  const rpcPayloadCount=()=>rpcPayloads.length;
  let responseMode="exact";
  globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(input instanceof Request?input.url:String(input));
    const pathName=url.pathname;
    const method=String(init?.method||(input instanceof Request?input.method:"GET")).toUpperCase();
    if(pathName.endsWith("/auth/v1/user")&&method==="GET"){
      const authorization=new Headers(init?.headers).get("authorization");
      return authorization==="Bearer delivery-payment-cashier-token"
        ?json({id:cashierId})
        :json({message:"Unauthorized"},401);
    }
    if(pathName.endsWith("/rpc/flame_chick_get_staff_context")&&method==="POST"){
      return json({
        restaurant_id:restaurantId,
        role_rows:[{restaurant_id:restaurantId,role_key:"cashier",branch_id:branchId,is_active:true}],
        branches:[{id:branchId,branch_code:"main",is_active:true}]
      });
    }
    if(pathName.endsWith("/rpc/flame_chick_collect_order_payment")&&method==="POST"){
      const payload=JSON.parse(String(init?.body||"{}")).p_payload;
      rpcPayloads.push(payload);
      return json({
        ok:true,already_processed:rpcPayloads.length>1,
        order_id:responseMode==="wrong-order"?"bb300000-0000-4000-8000-000000000099":orderId,
        request_id:responseMode==="wrong-request"?"cc300000-0000-4000-8000-000000000099":requestId,
        payment_id:responseMode==="missing-payment-id"?null:paymentId,
        amount:responseMode==="wrong-amount"?49:50,
        payment_method:responseMode==="wrong-method"?"cash":"bank",
        fulfillment_type:"delivery",
        order_status:"completed",payment_status:"paid",
        paid_amount:150,balance_due:0,payment_method_summary:"mixed",
        completed:true
      });
    }
    return json({message:"Unexpected Delivery payment test request: "+method+" "+pathName},500);
  }) as typeof fetch;

  async function invoke(body:Record<string,unknown>){
    const request=new Request("https://flame-chick-disposable.supabase.co/functions/v1/flame-chick-order-api",{
      method:"POST",
      headers:{...headers,authorization:"Bearer delivery-payment-cashier-token"},
      body:JSON.stringify(body)
    });
    const response=await handleOrderApiRequest(request);
    return {status:response.status,body:await response.json() as Record<string,any>};
  }

  try{
    const body={
      action:"collect_payment",order_id:orderId,request_id:requestId,
      amount:50,payment_method:"bank",actor_user_id:"aa300000-0000-4000-8000-000000000099"
    };
    const settled=await invoke(body);
    if(settled.status!==200||settled.body.ok!==true||
       settled.body.order_id!==orderId||settled.body.request_id!==requestId||
       settled.body.payment_id!==paymentId||Number(settled.body.amount)!==50||
       settled.body.payment_method!=="bank"||settled.body.completed!==true||
       settled.body.order_status!=="completed"||settled.body.payment_status!=="paid"||
       Number(settled.body.balance_due)!==0||rpcPayloadCount()!==1){
      throw new Error("Delivery payment did not return its exact database acknowledgement: "+JSON.stringify(settled));
    }
    const trusted=rpcPayloads[0];
    if(trusted.order_id!==orderId||trusted.request_id!==requestId||
       trusted.actor_user_id!==cashierId||trusted.amount!==50||trusted.payment_method!=="bank"){
      throw new Error("Delivery payment API trusted client identity or changed payment request data.");
    }

    const replay=await invoke(body);
    if(replay.status!==200||replay.body.already_processed!==true||
       replay.body.order_id!==orderId||replay.body.request_id!==requestId||
       replay.body.payment_id!==paymentId||rpcPayloadCount()!==2){
      throw new Error("Delivery payment exact retry did not preserve the original request identity: "+JSON.stringify(replay));
    }

    const invalid=await invoke({...body,order_id:"not-a-uuid"});
    if(invalid.status!==400||invalid.body.error?.code!=="PAYMENT_ORDER_ID_REQUIRED"||rpcPayloadCount()!==2){
      throw new Error("An invalid Delivery server order ID reached the payment RPC.");
    }

    responseMode="wrong-request";
    const mismatch=await invoke(body);
    if(mismatch.status!==503||mismatch.body.error?.code!=="PAYMENT_COLLECTION_RESPONSE_INVALID"||rpcPayloadCount()!==3){
      throw new Error("A wrong Delivery payment request UUID was accepted as an acknowledgement: "+JSON.stringify(mismatch));
    }

    responseMode="wrong-order";
    const orderMismatch=await invoke(body);
    if(orderMismatch.status!==503||orderMismatch.body.error?.code!=="PAYMENT_COLLECTION_RESPONSE_INVALID"){
      throw new Error("A payment for another server order was accepted as an acknowledgement.");
    }

    responseMode="wrong-amount";
    const amountMismatch=await invoke(body);
    if(amountMismatch.status!==503||amountMismatch.body.error?.code!=="PAYMENT_COLLECTION_RESPONSE_INVALID"){
      throw new Error("A changed Delivery payment amount was accepted as an acknowledgement.");
    }

    responseMode="wrong-method";
    const methodMismatch=await invoke(body);
    if(methodMismatch.status!==503||methodMismatch.body.error?.code!=="PAYMENT_COLLECTION_RESPONSE_INVALID"){
      throw new Error("A changed Delivery payment method was accepted as an acknowledgement.");
    }

    responseMode="missing-payment-id";
    const missingPaymentId=await invoke(body);
    if(missingPaymentId.status!==503||missingPaymentId.body.error?.code!=="PAYMENT_COLLECTION_RESPONSE_INVALID"){
      throw new Error("A Delivery collection without a payment ledger ID was acknowledged.");
    }
    console.log("Authenticated Delivery collection: exact order/request/amount/method/payment ID, idempotent replay and mismatch rejection passed.");
  }finally{
    globalThis.fetch=originalFetch;
  }
});


Deno.test("authenticated Website Takeaway payment collection accepts Ready handover and exact payment acknowledgement", async () => {
  const cashierId="aa310000-0000-4000-8000-000000000001";
  const orderId="bb310000-0000-4000-8000-000000000001";
  const requestId="cc310000-0000-4000-8000-000000000001";
  const paymentId="dd310000-0000-4000-8000-000000000001";
  const rpcPayloads:Record<string,any>[]=[];
  const rpcPayloadCount=()=>rpcPayloads.length;
  let responseMode="full";
  globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(input instanceof Request?input.url:String(input));
    const pathName=url.pathname;
    const method=String(init?.method||(input instanceof Request?input.method:"GET")).toUpperCase();
    if(pathName.endsWith("/auth/v1/user")&&method==="GET"){
      const authorization=new Headers(init?.headers).get("authorization");
      return authorization==="Bearer takeaway-payment-cashier-token"
        ?json({id:cashierId}):json({message:"Unauthorized"},401);
    }
    if(pathName.endsWith("/rpc/flame_chick_get_staff_context")&&method==="POST"){
      return json({
        restaurant_id:restaurantId,
        role_rows:[{restaurant_id:restaurantId,role_key:"cashier",branch_id:branchId,is_active:true}],
        branches:[{id:branchId,branch_code:"main",is_active:true}]
      });
    }
    if(pathName.endsWith("/rpc/flame_chick_collect_order_payment")&&method==="POST"){
      rpcPayloads.push(JSON.parse(String(init?.body||"{}")).p_payload);
      const partial=responseMode==="partial";
      return json({
        ok:true,already_processed:rpcPayloads.length>1,
        order_id:orderId,request_id:requestId,payment_id:paymentId,
        amount:partial?40:100,payment_method:"cash",fulfillment_type:"pickup",
        order_status:partial?"ready":"completed",
        payment_status:partial?"partially_paid":"paid",
        paid_amount:partial?40:100,balance_due:partial?60:0,
        payment_method_summary:"cash",completed:!partial
      });
    }
    return json({message:"Unexpected Takeaway payment test request: "+method+" "+pathName},500);
  }) as typeof fetch;

  async function invoke(body:Record<string,unknown>){
    const request=new Request("https://flame-chick-disposable.supabase.co/functions/v1/flame-chick-order-api",{
      method:"POST",headers:{...headers,authorization:"Bearer takeaway-payment-cashier-token"},
      body:JSON.stringify(body)
    });
    const response=await handleOrderApiRequest(request);
    return {status:response.status,body:await response.json() as Record<string,any>};
  }

  try{
    const body={action:"collect_payment",order_id:orderId,request_id:requestId,amount:100,payment_method:"cash"};
    const completed=await invoke(body);
    if(completed.status!==200||completed.body.ok!==true||
       completed.body.fulfillment_type!=="pickup"||completed.body.order_status!=="completed"||
       completed.body.payment_status!=="paid"||completed.body.completed!==true||
       completed.body.payment_id!==paymentId||rpcPayloadCount()!==1||
       rpcPayloads[0].actor_user_id!==cashierId){
      throw new Error("Ready Takeaway handover did not receive its exact completed payment acknowledgement: "+JSON.stringify(completed));
    }
    const replay=await invoke(body);
    if(replay.status!==200||replay.body.already_processed!==true||
       replay.body.fulfillment_type!=="pickup"||replay.body.payment_id!==paymentId||rpcPayloadCount()!==2){
      throw new Error("Takeaway payment retry did not preserve the original payment identity: "+JSON.stringify(replay));
    }

    responseMode="partial";
    const partial=await invoke(body);
    if(partial.status!==200||partial.body.fulfillment_type!=="pickup"||
       partial.body.order_status!=="ready"||partial.body.payment_status!=="partially_paid"||
       Number(partial.body.balance_due)!==60){
      throw new Error("A partial Takeaway collection did not remain Ready for handover: "+JSON.stringify(partial));
    }
    console.log("Authenticated Takeaway collection: Ready pickup, completed payment, exact replay and Ready partial balance acknowledged.");
  }finally{
    globalThis.fetch=originalFetch;
  }
});


Deno.test("authenticated Takeaway payment collection acknowledges Ready pickup and rejects Delivery-only states", async () => {
  const cashierId="aa310000-0000-4000-8000-000000000001";
  const orderId="bb310000-0000-4000-8000-000000000001";
  const requestId="cc310000-0000-4000-8000-000000000001";
  const paymentId="dd310000-0000-4000-8000-000000000001";
  const rpcPayloads:Record<string,any>[]=[];
  let responseMode="full";
  globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(input instanceof Request?input.url:String(input));
    const pathName=url.pathname;
    const method=String(init?.method||(input instanceof Request?input.method:"GET")).toUpperCase();
    if(pathName.endsWith("/auth/v1/user")&&method==="GET"){
      const authorization=new Headers(init?.headers).get("authorization");
      return authorization==="Bearer takeaway-payment-cashier-token"
        ?json({id:cashierId}):json({message:"Unauthorized"},401);
    }
    if(pathName.endsWith("/rpc/flame_chick_get_staff_context")&&method==="POST"){
      return json({
        restaurant_id:restaurantId,
        role_rows:[{restaurant_id:restaurantId,role_key:"cashier",branch_id:branchId,is_active:true}],
        branches:[{id:branchId,branch_code:"main",is_active:true}]
      });
    }
    if(pathName.endsWith("/rpc/flame_chick_collect_order_payment")&&method==="POST"){
      rpcPayloads.push(JSON.parse(String(init?.body||"{}")).p_payload);
      const partial=responseMode==="partial";
      return json({
        ok:true,already_processed:rpcPayloads.length>1,
        order_id:orderId,request_id:requestId,payment_id:paymentId,
        amount:partial?40:100,payment_method:"cash",fulfillment_type:"pickup",
        order_status:responseMode==="wrong-status"?"delivered":partial?"ready":"completed",
        payment_status:partial?"partially_paid":"paid",
        paid_amount:partial?40:100,balance_due:partial?60:0,
        payment_method_summary:"cash",completed:!partial
      });
    }
    return json({message:"Unexpected Takeaway payment test request: "+method+" "+pathName},500);
  }) as typeof fetch;

  async function invoke(body:Record<string,unknown>){
    const request=new Request("https://flame-chick-disposable.supabase.co/functions/v1/flame-chick-order-api",{
      method:"POST",headers:{...headers,authorization:"Bearer takeaway-payment-cashier-token"},
      body:JSON.stringify(body)
    });
    const response=await handleOrderApiRequest(request);
    return {status:response.status,body:await response.json() as Record<string,any>};
  }

  try{
    const body={action:"collect_payment",order_id:orderId,request_id:requestId,amount:100,payment_method:"cash"};
    const completed=await invoke(body);
    if(completed.status!==200||completed.body.ok!==true||
       completed.body.fulfillment_type!=="pickup"||completed.body.order_status!=="completed"||
       completed.body.payment_status!=="paid"||completed.body.completed!==true||
       completed.body.payment_id!==paymentId||rpcPayloads.length!==1||
       rpcPayloads[0].actor_user_id!==cashierId){
      throw new Error("Ready Takeaway handover did not receive its exact completed payment acknowledgement: "+JSON.stringify(completed));
    }
    const replay=await invoke(body);
    if(replay.status!==200||replay.body.already_processed!==true||
       replay.body.fulfillment_type!=="pickup"||replay.body.payment_id!==paymentId||rpcPayloads.length!==2){
      throw new Error("Takeaway payment exact retry did not preserve the original payment identity: "+JSON.stringify(replay));
    }

    responseMode="partial";
    const partial=await invoke({...body,amount:40});
    if(partial.status!==200||partial.body.fulfillment_type!=="pickup"||
       partial.body.order_status!=="ready"||partial.body.payment_status!=="partially_paid"||
       Number(partial.body.balance_due)!==60){
      throw new Error("A partial Takeaway collection did not remain Ready for handover: "+JSON.stringify(partial));
    }

    responseMode="wrong-status";
    const mismatch=await invoke({...body,amount:40});
    if(mismatch.status!==503||mismatch.body.error?.code!=="PAYMENT_COLLECTION_RESPONSE_INVALID"){
      throw new Error("A pickup payment acknowledgement in the Delivered state was incorrectly accepted.");
    }
    console.log("Authenticated Takeaway collection: Ready pickup, completed payment, exact replay, partial balance and wrong-state rejection passed.");
  }finally{
    globalThis.fetch=originalFetch;
  }
});


Deno.test("POS Delivery exact accepted request replays after the configured fee changes; changed request is rejected", async () => {
  const localOrderId="bb500000-0000-4000-8000-000000000001";
  const serverOrderId="99000000-0000-4000-8000-000000000501";
  const oldFee=50;
  const currentFee=75;
  const orderNumber="FC-261216-0501";
  const requestBody:Record<string,unknown>={
    action:"sync_pos_order",
    local_order_id:localOrderId,
    local_revision:1,
    publication_id:publicationId,
    version_id:"sha256:"+snapshotSha256,
    fulfillment_type:"delivery",
    customer:{name:"Fee Snapshot Replay QA",phone:"03001234567"},
    proposed_payment_method:"cod",
    notes:"",
    delivery:{
      selection_type:"listed_area",
      area_id:areaId,
      address:"House 12, Fee Replay QA Road",
      instructions:"",
      free_delivery:false,
      fee_snapshot:oldFee
    },
    items:[{
      kind:"product",
      productId,
      productVariantId:variantId,
      quantity:1,
      modifiers:[]
    }]
  };
  const stable=(value:unknown):string=>{
    if(Array.isArray(value))return "["+value.map(stable).join(",")+"]";
    if(value&&typeof value==="object"){
      const record=value as Record<string,unknown>;
      return "{"+Object.keys(record).sort().map(key=>JSON.stringify(key)+":"+stable(record[key])).join(",")+"}";
    }
    return JSON.stringify(value)??"null";
  };
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(stable(requestBody)));
  const clientHash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
  let orderLookupCount=0;
  let syncRpcCount=0;
  let currentRequestHash=clientHash;
  const originalFetch=globalThis.fetch;

  globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(input instanceof Request?input.url:String(input));
    const pathname=url.pathname;
    const method=String(init?.method||(input instanceof Request?input.method:"GET")).toUpperCase();
    if(pathname.endsWith("/auth/v1/user")&&method==="GET"){
      const authorization=new Headers(init?.headers).get("authorization");
      return authorization==="Bearer fee-replay-cashier-token"
        ?json({id:"aa500000-0000-4000-8000-000000000001"})
        :json({message:"Unauthorized"},401);
    }
    if(pathname.endsWith("/rpc/flame_chick_get_staff_context")&&method==="POST"){
      return json({
        restaurant_id:restaurantId,
        role_rows:[{restaurant_id:restaurantId,role_key:"cashier",branch_id:branchId,is_active:true}],
        branches:[{id:branchId,branch_code:"main",is_active:true}]
      });
    }
    if((pathname.endsWith("/rpc/flame_chick_catalog_public_read") || pathname.endsWith("/rpc/flame_chick_catalog_public_read_version"))&&method==="POST"){
      return json({
        published:true,snapshot,publicationId,publicationNumber,schemaVersion:3,
        snapshotSha256,draftRevision:92,pricingEngineVersion:"flame-chick-pricing-v1",
        publishedAt,supersededAt:null,databaseNow
      });
    }
    if(pathname.endsWith("/restaurants")){
      return json([{id:restaurantId,currency_code:"PKR",timezone:"Asia/Karachi"}]);
    }
    if(pathname.endsWith("/branches")){
      return json([{id:branchId,branch_code:"main",name:"Main Branch",is_active:true}]);
    }
    if(pathname.endsWith("/delivery_areas")){
      return json([{id:areaId,name:"Synthetic Area",name_ur:null,delivery_fee:currentFee,sort_order:1}]);
    }
    if(pathname.endsWith("/branch_delivery_settings")){
      return json([{not_listed_delivery_fee:null}]);
    }
    if(pathname.endsWith("/orders")&&method==="GET"){
      orderLookupCount++;
      if(url.searchParams.get("restaurant_id")!=="eq."+restaurantId||
         url.searchParams.get("branch_id")!=="eq."+branchId||
         url.searchParams.get("source")!=="eq.pos"||
         url.searchParams.get("local_order_id")!=="eq."+localOrderId){
        return json({message:"Replay lookup was not branch-scoped"},400);
      }
      return json([{
        id:serverOrderId,
        order_number:orderNumber,
        local_order_id:localOrderId,
        local_revision:1,
        fulfillment_type:"delivery",
        status:"new",
        payment_status:"unpaid",
        subtotal:Number(standaloneVariant.price),
        delivery_fee:oldFee,
        delivery_fee_waived:false,
        delivery_fee_before_waiver:null,
        total:Number(standaloneVariant.price)+oldFee,
        paid_amount:0,
        balance_due:Number(standaloneVariant.price)+oldFee,
        currency_code:"PKR",
        created_at:initialNow,
        pos_client_request_hash:currentRequestHash
      }]);
    }
    if(pathname.endsWith("/rpc/flame_chick_sync_pos_order")){
      syncRpcCount++;
      return json({message:"A stale fee snapshot must not reach the create/update RPC"},500);
    }
    return json({message:"Unexpected fee replay request: "+method+" "+pathname},500);
  }) as typeof fetch;

  async function invoke(body:Record<string,unknown>){
    const request=new Request("https://flame-chick-disposable.supabase.co/functions/v1/flame-chick-order-api",{
      method:"POST",
      headers:{...headers,authorization:"Bearer fee-replay-cashier-token"},
      body:JSON.stringify(body)
    });
    const response=await handleOrderApiRequest(request);
    return {status:response.status,body:await response.json() as Record<string,any>};
  }

  try{
    const replay=await invoke(requestBody);
    if(replay.status!==200||replay.body.ok!==true||replay.body.already_processed!==true||
       replay.body.order_id!==serverOrderId||replay.body.local_order_id!==localOrderId||
       replay.body.local_revision!==1||replay.body.fulfillment_type!=="delivery"||
       Number(replay.body.delivery_fee)!==oldFee||
       Number(replay.body.total)!==Number(standaloneVariant.price)+oldFee||
       Number(orderLookupCount)!==1||Number(syncRpcCount)!==0){
      throw new Error("An exact Delivery request accepted before a fee change was not acknowledged from its saved database revision: "+JSON.stringify(replay));
    }

    const changedBody={...requestBody,notes:"cashier changed the order after the server accepted revision one"};
    const conflict=await invoke(changedBody);
    if(conflict.status!==409||conflict.body.error?.code!=="POS_ORDER_REVISION_CONFLICT"||
       Number(orderLookupCount)!==2||Number(syncRpcCount)!==0){
      throw new Error("A different request at the already-used Delivery revision was not rejected safely: "+JSON.stringify(conflict));
    }

    currentRequestHash="f".repeat(64);
    const changedHashConflict=await invoke(requestBody);
    if(changedHashConflict.status!==409||changedHashConflict.body.error?.code!=="POS_ORDER_REVISION_CONFLICT"||
       syncRpcCount!==0){
      throw new Error("A Delivery replay whose request hash differs from the accepted snapshot was incorrectly acknowledged.");
    }
    console.log("POS Delivery fee change after accepted create: exact lost-ack replay, saved original total and changed-same-revision rejection passed.");
  }finally{
    globalThis.fetch=originalFetch;
  }
});
