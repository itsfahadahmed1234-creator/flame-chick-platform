import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const dineInOfflineQueue = require("../apps/flame-chick-pos/dinein-offline-queue.js");
const syncV3Runtime = require("../apps/flame-chick-pos/sync-v3.js");

const html = readFileSync("apps/flame-chick-pos/index.html", "utf8");
const pricing = readFileSync("supabase/functions/flame-chick-order-api/flame-chick-order-pricing.mjs", "utf8");
const paymentCollection = readFileSync("apps/flame-chick-pos/payment-collection.js", "utf8");
const syncCoordinator = readFileSync("apps/flame-chick-pos/sync-coordinator.js", "utf8");
const orderOutboxDispatch = readFileSync("apps/flame-chick-pos/order-outbox-dispatch.js", "utf8");
const syncCoordinatorRuntime = require("../apps/flame-chick-pos/sync-coordinator.js");
const syncV3 = readFileSync("apps/flame-chick-pos/sync-v3.js", "utf8");
const posPricingApi = readFileSync("supabase/functions/flame-chick-order-api/index.ts", "utf8");
const trustedOrderPricing = readFileSync("supabase/functions/flame-chick-order-api/flame-chick-order-pricing.mjs", "utf8");
const revisionMigration = readFileSync("supabase/migrations/20261208110756_flame_chick_pos_order_revision_insert_v1.sql", "utf8");
const dineInAppendMigration = readFileSync("supabase/migrations/20261210103056_flame_chick_pos_dinein_append_v1.sql", "utf8");
const posSyncSqlTest = readFileSync("supabase/tests/flame_chick_pos_order_sync_v1.sql", "utf8");

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, "expected source section: " + startMarker);
  return source.slice(start, end);
}

test("Flame Hour remains visible and Manager/Cashier/Admin/Owner can add it outside scheduled hours in POS", () => {
  assert.match(html, /function posDealScheduleOverrideAvailable\(deal\)/);
  assert.match(html, /\['admin','owner','cashier','manager'\]\.includes\(role\)/);
  assert.match(html, /Outside Flame Hour · POS only/);
  assert.match(html, /Outside Flame Hour\.<\/strong> This deal is outside its scheduled hours/);
  assert.match(html, /Website ordering remains time-restricted/);
  assert.match(pricing, /OUTSIDE_DEAL_HOURS/);
  assert.match(pricing, /posScheduleOverride/);
  assert.match(pricing, /staffPosRole/);
});

test("offline Dine-in payment is durably recorded and releases the local table before sync or printing", () => {
  const finalize=sourceBetween(html,"async function finalizeReceiptOrder(order){","async function printThermalReceipt(order){");
  const dineIn=finalize.slice(finalize.indexOf("if(type==='dine-in'){"),finalize.indexOf("// Use one immutable request ID"));
  const localPaid=dineIn.indexOf("markLocalPaid(current)");
  const persist=dineIn.indexOf("await persistPosOrderAndQueue(current,true)");
  const release=dineIn.indexOf("activeDineCheckId=''",persist);
  const print=dineIn.indexOf("await printThermalReceipt(current)");
  const sync=dineIn.indexOf("void syncPending()");
  assert.ok(localPaid>=0&&persist>localPaid,"local Paid state must be created and persisted");
  assert.ok(release>persist,"the POS table is released only after the atomic local commit");
  assert.ok(print>release&&sync>release,"printing and network synchronization happen after local release");
  assert.match(dineIn,/localDineInClosedPendingSync===true/);
  assert.match(dineIn,/Payment recorded on this POS · table released locally · Production sync pending/);
  assert.match(dineIn,/Neither failure rolls back the payment or re-occupies this POS table/);
  const receiptRenderer=sourceBetween(html,"function buildReceiptHtml(order){","function setReceiptPrintError");
  assert.doesNotMatch(receiptRenderer,/PAID LOCALLY|SYNC PENDING/);
  assert.match(receiptRenderer,/const paidHtml=\(localDineInPaidPendingSync\|\|isPaid\)/);
  assert.match(html,/Confirm Payment & Close Table/);
});

test("payment intents stay separate from order revisions and sync queue clears only after exact Production acknowledgement", () => {
  assert.match(paymentCollection, /pendingPayment:\s*\{/);
  assert.doesNotMatch(paymentCollection, /localRevision:\s*syncRevision/);
  assert.match(syncCoordinator, /function paymentIntentAcknowledged\(/);
  assert.match(syncCoordinator, /function canClearSyncQueue\(/);
  assert.match(syncCoordinator, /while\s*\(rerunRequested\)/);
  assert.match(html, /createSyncCoordinator\(\(\)=>syncPendingUnifiedPosOrderPass\(\)\)/);
  assert.match(html, /paymentIntentAcknowledged\(\s*payload\.payment,latest\.pendingPayment,response\s*\)/);
  assert.match(html, /const ordinaryAck=window\.FlameChickPosSyncCoordinator\.canClearSyncQueue\(payload,latest,response\)/);
  assert.match(html, /const complete=ordinaryAck&&exactLocalRevision&&!hasPendingAppends&&!locallyClosed/);
  assert.match(html, /async function syncPendingUnifiedPosOrders\(\)\{return syncPendingCoordinator\.request\(\);\}/);
  assert.match(html, /<script src="\.\/sync-coordinator\.js"><\/script>/);
});

test("initial POS INSERT persists the requested local revision instead of relying on the database default", () => {
  assert.match(revisionMigration, /request_hash,local_revision,source,fulfillment_type,status/);
  assert.match(revisionMigration, /v_request_hash,v_revision,'pos',v_fulfillment,'new'/);
  assert.match(revisionMigration, /FLAME_CHICK_POS_ORDER_REVISION_INSERT_COLUMNS_MISMATCH/);
  assert.match(revisionMigration, /FLAME_CHICK_POS_ORDER_REVISION_INSERT_VALUES_MISMATCH/);
  assert.match(posSyncSqlTest, /'request_hash',repeat\('1',64\),'client_request_hash',repeat\('a',64\),'local_revision',2/);
  assert.match(posSyncSqlTest, /SELECT local_revision FROM public\.orders WHERE local_order_id=dine_local::text\)<>2/);
  assert.match(posSyncSqlTest, /pos_client_request_hash FROM public\.orders WHERE local_order_id=dine_local::text/);
  assert.match(posSyncSqlTest, /\{client_request_hash\}',to_jsonb\(repeat\('d',64\)\)/);
});

test("a Served Dine-in full payment is atomic and exact payment retries cannot duplicate ledger or completion history", () => {
  assert.match(posSyncSqlTest, /A Served Dine-in payment can settle the appended full table total/);
  assert.match(posSyncSqlTest, /POS_DINE_IN_SERVED_PAYMENT_FAILED/);
  assert.match(posSyncSqlTest, /POS_DINE_IN_SERVED_PAYMENT_REPLAY_FAILED/);
  assert.match(posSyncSqlTest, /payment_collection_completed/);
  assert.match(posSyncSqlTest, /idempotency_key=dine_payment_request::text/);
});

test("the POS sync adapter forwards authorised roles to the server-side Flame Hour validator", () => {
  assert.match(syncV3, /POS_SCHEDULE_OVERRIDE_ROLES/);
  assert.match(syncV3, /deal\.scheduleAvailable === false/);
  assert.match(syncV3, /dealLine\(line, dealModel, staffPosRole\)/);
  assert.match(html, /staffRole:flameChickStaffProfile\.role/);
  assert.match(posPricingApi, /staffPos:true,staffPosRole:context\.role/);
  assert.match(trustedOrderPricing, /posScheduleOverride/);
  assert.match(trustedOrderPricing, /OUTSIDE_DEAL_HOURS/);
});

test("Production table and payment verification do not rely on the newest History page", () => {
  const history = sourceBetween(
    html,
    "async function fetchServerHistory(tab,cursor){",
    "async function fetchServerOrderById("
  );
  assert.match(history, /return \{rows,hasMore:response\.has_more===true,nextCursor:response\.next_cursor\|\|null\};/);
  assert.match(history, /if\(tab==='pos'\)query\.source='pos'/);

  const exactLookup = sourceBetween(html, "async function fetchServerOrderById(", "// One compact branch-scoped query");
  assert.match(exactLookup, /board:'all',limit:'1',source:'pos',order_id:id/);
  assert.match(exactLookup, /item\?\.id\|\|'\'\)===id/);

  const openBoard = sourceBetween(html, "async function fetchServerOpenDineInChecks(){", "function mergeHistoryRows(");
  assert.match(openBoard, /board:'open_dinein',limit:'100',source:'pos',fulfillment_type:'dine_in'/);
  const tables = sourceBetween(html, "async function renderTablesModal(){", "async function transferActiveDineCheckToTable(");
  assert.match(tables,/openModal\('tablesModal'\)/);
  assert.ok(tables.indexOf("openModal('tablesModal')")<tables.indexOf("await all(STORES.orders)"));
  assert.match(tables,/setAttribute\('aria-busy','true'\)/);
  assert.match(tables,/setAttribute\('aria-busy','false'\)/);
  assert.doesNotMatch(tables,/hydrateRemoteDineInTableIndex|fetchServerOpenDineInChecks|remoteDineChecksByTable/);
  assert.match(tables,/localDineInV2ChecksForTable\(orders,table\)/);
  assert.match(tables,/Only an open local V2 order keeps a table open/);
  assert.match(tables,/Take Payment & Close Table completes locally/);
  assert.match(tables,/Production does not reserve tables/);
  const localChooser=sourceBetween(html,"async function openDineInTableChoices(table,orders){","let tablesModalRenderGeneration=");
  assert.match(localChooser,/v2Checks\.length===1[\s\S]*openLocalDineInV2Check/);
  assert.doesNotMatch(localChooser,/fetchServerOpenDineInChecks|remoteDineChecksByTable|data-open-legacy-remote/);
  assert.match(tables,/localDineInV2ChecksForTable\(orders,table\)/);

  const paymentPreflight = sourceBetween(html, "async function takePaymentAndCloseTable(){", "async function saveLocalOrder(){");
  assert.match(paymentPreflight, /remote=await fetchServerOrderById\(order\.serverOrderId\)/);
  assert.match(paymentPreflight,/flameChickProductionCheckErrorMessage\(error,'payment'\)/);
  const verifyFailureIndex = paymentPreflight.indexOf("flameChickProductionCheckErrorMessage(error,'payment')");
  const firstPersistIndex = paymentPreflight.indexOf("await put(STORES.orders,order);");
  assert.ok(verifyFailureIndex >= 0 && (firstPersistIndex < 0 || verifyFailureIndex < firstPersistIndex),
    "Production preflight must fail before the order or payment intent is written.");

  const remoteHydration = sourceBetween(html,"function buildRemoteDineInCartItems(","// A table's current check must never depend");
  assert.match(remoteHydration,/order_item_modifiers/);
  assert.match(remoteHydration,/order_item_components/);
  assert.match(remoteHydration,/serverSyncContentSignature/);

  const append = sourceBetween(html,"function buildDineInAppendItems(","function prepareLocalPosSyncOrder(");
  assert.match(append,/Items already sent to the kitchen cannot be removed/);
  assert.match(append,/quantity can only stay the same or increase/);
  assert.match(append,/identityOf\(original\)!==identityOf\(latest\)/);

  const sync = sourceBetween(html,"async function syncPendingUnifiedPosOrderPass(){","async function syncPendingUnifiedPosOrders()");
  assert.match(sync,/payload\.amendment_mode='append'/);
  assert.match(sync,/payload\.base_server_revision=Number\(operation\.baseServerRevision\)/);
  assert.match(sync,/payload\.full_order_items=fullOrderPayload\.items/);
  assert.match(sync,/latest\.serverSyncContentSignature=window\.FlameChickPosSyncV3\.syncPayloadContentSignature\(fullOrderPayload\)/);

  const legacy = sourceBetween(html, "async function reconcileLocalOrderByLegacyFingerprint(order){", "function prepareLocalPosSyncOrder(");
  assert.match(legacy, /const serverRows=\(await fetchServerHistory\('pos'\)\)\.rows;/);
  assert.match(legacy, /for\(const candidate of serverRows\)/);

  const paid = sourceBetween(html, "async function reconcileAlreadyPaidPosOrder(order,error){", "async function findActiveProductionDineInCheck(order){");
  assert.match(paid, /const rows=\(await fetchServerHistory\('pos'\)\)\.rows;/);
  assert.match(paid, /const remote=rows\.find\(/);

  assert.doesNotMatch(html, /fetchServerHistory\('POS'/);
});

test("Dine-in amendments are append-only and the database preserves kitchen lines", () => {
  assert.match(dineInAppendMigration,/v_amendment_mode text:='replace'/);
  assert.match(dineInAppendMigration,/v_existing\.local_revision<>v_base_server_revision/);
  assert.match(dineInAppendMigration,/v_existing\.status NOT IN \('new','accepted','preparing','ready','served'\)/);
  assert.match(dineInAppendMigration,/INSERT INTO public.order_status_history[\s\S]*pos_dine_in_items_added/);
  assert.match(dineInAppendMigration,/SELECT COALESCE\(pg_catalog\.max\(line_number\),0\)/);
  assert.match(dineInAppendMigration,/v_full_order_total IS DISTINCT FROM v_existing\.total\+v_total/);
  assert.match(dineInAppendMigration,/POS_DINE_IN_APPEND_CONFLICT/);
  assert.match(posSyncSqlTest,/POS_DINE_IN_APPEND_FAILED/);
  assert.match(posSyncSqlTest,/POS_DINE_IN_APPEND_REPLAY_FAILED/);
  assert.match(posSyncSqlTest,/POS_DINE_IN_APPEND_STALE_REVISION_NOT_REJECTED/);
  assert.match(posSyncSqlTest,/POS_DINE_IN_SERVED_PAYMENT_REPLAY_FAILED/);
});

test("Dine-in V2 table availability is local-only and legacy Production records cannot reserve a table", () => {
  const localLookup=sourceBetween(html,"function getOpenDineCheckForTable_","async function renderTablesModal");
  assert.match(localLookup,/dineInLifecycleVersion===2/);
  assert.match(localLookup,/\['completed','cancelled','merged','scheduled'\]\.includes\(status\)/);
  assert.match(localLookup,/paymentStatus\|\|'Unpaid'\)\.toLowerCase\(\)==='paid'/);
  const tables=sourceBetween(html,"async function renderTablesModal(){","async function transferActiveDineCheckToTable(");
  assert.match(tables,/localDineInV2ChecksForTable\(orders,table\)/);
  assert.match(tables,/const state=isCurrent\?'CURRENT':\(localChecks\.length\?'OPEN · '/);
  assert.match(tables,/AVAILABLE/);
  assert.match(tables,/Only an open local V2 order keeps a table open/);
  assert.match(tables,/Take Payment & Close Table completes locally/);
  assert.doesNotMatch(tables,/legacyAvailable|remoteDineChecksByTable|hydrateRemoteDineInTableIndex/);
  assert.match(tables,/openModal\('tablesModal'\)/);
  assert.doesNotMatch(tables,/const disabled=!!\(moving&&\(isCurrent\|\|!!order\)\)/);
});

test("printer failure cannot undo a locally committed Dine-in payment or re-occupy its table",()=>{
  const finalize=sourceBetween(html,"async function finalizeReceiptOrder(order){","async function printThermalReceipt(order){");
  const branch=finalize.slice(finalize.indexOf("if(type==='dine-in'){"),finalize.indexOf("// Use one immutable request ID"));
  assert.ok(branch.indexOf("await persistPosOrderAndQueue(current,true)")<branch.indexOf("await printThermalReceipt(current)"));
  assert.match(branch,/if\(!printOpened\)[\s\S]*payment is safely recorded locally and the table is released on this POS/);
  assert.doesNotMatch(branch,/if\(!paymentConfirmed\)/);
  assert.match(branch,/void syncPending\(\)/);
});

test("offline Dine-in append revisions are immutable, ordered, and acknowledged one at a time", () => {
  const base={
    localOrderId:"LOCAL-DINE-OFFLINE-1",
    syncOrderId:"e3333333-3333-4333-8333-333333333301",
    serverOrderId:"e3333333-3333-4333-8333-333333333302",
    fulfillmentType:"Dine-in",serverLocalRevision:4,localRevision:5,
    customerName:"Guest",tableId:"T7",tableNumber:"Table 7",
    catalogPublicationId:"e3333333-3333-4333-8333-333333333303",
    catalogVersion:12,subtotal:500,total:500,
    items:[{key:"one",itemId:"v1",quantity:1,price:500}]
  };
  const one={key:"two",itemId:"v2",quantity:1,price:120};
  const first=dineInOfflineQueue.enqueueAppend(
    {...base,localRevision:5,items:[...base.items,one],subtotal:620,total:620},
    {baseServerRevision:4,localRevision:5,requestId:"e3333333-3333-4333-8333-333333333304",
     items:[one],fullItems:[...base.items,one]}
  );
  const two={key:"three",itemId:"v3",quantity:2,price:80};
  const second=dineInOfflineQueue.enqueueAppend(
    {...first,localRevision:6,items:[...first.items,two],subtotal:780,total:780},
    {baseServerRevision:5,localRevision:6,requestId:"e3333333-3333-4333-8333-333333333305",
     items:[two],fullItems:[...first.items,two]}
  );
  const queue=dineInOfflineQueue.normalizeAppendQueue(second);
  assert.deepEqual(queue.map(x=>[x.baseServerRevision,x.localRevision]),[[4,5],[5,6]]);
  const acknowledged=dineInOfflineQueue.acknowledgeAppend(second,queue[0].requestId,5);
  assert.equal(acknowledged.serverLocalRevision,5);
  assert.equal(acknowledged.pendingDineInAppends.length,1);
  assert.equal(acknowledged.pendingDineInAppends[0].requestId,queue[1].requestId);
  assert.equal(acknowledged.items.length,3);
  assert.throws(()=>dineInOfflineQueue.acknowledgeAppend(second,queue[1].requestId,6),/different Dine-in revision/);
});

test("legacy single offline Dine-in append remains replayable with the same request ID",()=>{
  const legacy={
    localOrderId:"LOCAL-LEGACY",fulfillmentType:"Dine-in",
    serverOrderId:"e3333333-3333-4333-8333-333333333312",
    serverLocalRevision:8,localRevision:9,
    items:[{key:"old",itemId:"v1",quantity:1},{key:"new",itemId:"v2",quantity:1}],
    pendingDineInAppend:{baseServerRevision:8,requestId:"e3333333-3333-4333-8333-333333333313",
      items:[{key:"new",itemId:"v2",quantity:1}]}
  };
  const queue=dineInOfflineQueue.normalizeAppendQueue(legacy);
  assert.equal(queue.length,1);
  assert.equal(queue[0].requestId,legacy.pendingDineInAppend.requestId);
  assert.equal(queue[0].localRevision,9);
  assert.deepEqual(queue[0].fullItems,legacy.items);
});

test("offline Dine-in payment marks local Paid and releases the table with a durable sync-pending intent",()=>{
  const paid=dineInOfflineQueue.markLocalPaid({
    fulfillmentType:"Dine-in",total:620,paidAmount:0,paymentStatus:"Unpaid",
    pendingPayment:{requestId:"e3333333-3333-4333-8333-333333333321",amount:620,method:"cash"}
  });
  assert.equal(paid.status,"Completed");
  assert.equal(paid.paymentStatus,"Paid");
  assert.equal(paid.paidAmount,620);
  assert.equal(paid.balanceDue,0);
  assert.equal(paid.localDineInClosedPendingSync,true);
  assert.equal(paid.localDineInPaymentSyncState,"pending");
  assert.ok(paid.pendingPayment);
  assert.throws(()=>dineInOfflineQueue.markLocalPaid({
    fulfillmentType:"Delivery",total:620,pendingPayment:{requestId:"e3333333-3333-4333-8333-333333333321",amount:620,method:"cash"}
  }),/only available for Dine-in/);
  assert.throws(()=>dineInOfflineQueue.markLocalPaid({
    fulfillmentType:"Dine-in",total:621,pendingPayment:{requestId:"e3333333-3333-4333-8333-333333333321",amount:620,method:"cash"}
  }),/valid locally saved payment request/);
});

test("Dine-in local payment clears only for the exact matching Production payment acknowledgement",()=>{
  const paid=dineInOfflineQueue.markLocalPaid({
    fulfillmentType:"Dine-in",total:620,paymentStatus:"Unpaid",
    pendingPayment:{requestId:"e3333333-3333-4333-8333-333333333331",amount:620,method:"cash"}
  });
  const invalid=dineInOfflineQueue.acknowledgeLocalPayment(paid,{
    status:"served",payment_status:"unpaid",paid_amount:0,balance_due:620
  },{request_id:"e3333333-3333-4333-8333-333333333331",amount:620,payment_method:"cash"});
  assert.equal(invalid,null);
  const mismatch=dineInOfflineQueue.acknowledgeLocalPayment(paid,{
    status:"completed",payment_status:"paid",paid_amount:620,balance_due:0,
    payment_method_summary:"cash"
  },{request_id:"e3333333-3333-4333-8333-333333333332",amount:620,payment_method:"cash"});
  assert.equal(mismatch,null);
  const confirmed=dineInOfflineQueue.acknowledgeLocalPayment(paid,{
    status:"completed",payment_status:"paid",paid_amount:620,balance_due:0,
    payment_method_summary:"cash"
  },{request_id:"e3333333-3333-4333-8333-333333333331",amount:620,payment_method:"cash"});
  assert.equal(confirmed.localDineInClosedPendingSync,false);
  assert.equal(confirmed.localDineInPaymentSyncState,"confirmed");
  assert.equal(confirmed.pendingPayment,undefined);
});

test("new local orders on a table wait for the earlier locally released check to sync first",()=>{
  const earlier={localOrderId:"LOCAL-OLD",fulfillmentType:"Dine-in",tableId:"T7",
    createdAt:"2026-12-09T10:00:00.000Z",localDineInClosedPendingSync:true};
  const newer={localOrderId:"LOCAL-NEW",fulfillmentType:"Dine-in",tableId:"T7",
    createdAt:"2026-12-09T10:10:00.000Z"};
  assert.equal(dineInOfflineQueue.hasEarlierLocalClosePending(newer,[earlier,newer]),true);
  assert.equal(dineInOfflineQueue.hasEarlierLocalClosePending(newer,[{...earlier,localDineInClosedPendingSync:false},newer]),false);
});

test("offline cached check eligibility accepts only known active unpaid Production checks",()=>{
  const safe={fulfillmentType:"Dine-in",serverOrderId:"e3333333-3333-4333-8333-333333333341",
    syncOrderId:"e3333333-3333-4333-8333-333333333342",serverLocalRevision:5,
    serverStatus:"served",serverPaymentStatus:"unpaid",serverPaidAmount:0,syncStatus:"synced"};
  assert.equal(dineInOfflineQueue.isSafeCachedDineInCheck(safe),true);
  assert.equal(dineInOfflineQueue.isSafeCachedDineInCheck({...safe,serverStatus:"completed"}),false);
  assert.equal(dineInOfflineQueue.isSafeCachedDineInCheck({...safe,serverPaymentStatus:"paid"}),false);
  assert.equal(dineInOfflineQueue.isSafeCachedDineInCheck({...safe,syncStatus:"needs_review"}),false);
});

test("only temporary network failures allow cached checks; authorization and revision conflicts remain blocked",()=>{
  assert.equal(dineInOfflineQueue.isTemporaryNetworkFailure(new TypeError("Failed to fetch")),true);
  assert.equal(dineInOfflineQueue.isTemporaryNetworkFailure({status:503,message:"Unavailable"}),true);
  assert.equal(dineInOfflineQueue.isTemporaryNetworkFailure({status:409,message:"Revision conflict"}),false);
  assert.equal(dineInOfflineQueue.isTemporaryNetworkFailure({status:403,message:"Forbidden"}),false);
});

test("offline payment confirmation and receipt text remain scoped to Dine-in and do not alter Delivery payment flow",()=>{
  const dineInFinalize=sourceBetween(html,"async function finalizeReceiptOrder(order){","async function printThermalReceipt(order){");
  assert.match(dineInFinalize,/if\(type==='dine-in'\)[\s\S]*?markLocalPaid\(current\)/);
  assert.match(dineInFinalize,/persistPosOrderAndQueue\(current,true\)/);
  assert.match(dineInFinalize,/The customer has paid|Payment recorded on this POS/);
  const receiptRenderer=sourceBetween(html,"function buildReceiptHtml(order){","function setReceiptPrintError");
  assert.doesNotMatch(receiptRenderer,/PAID LOCALLY|SYNC PENDING/);
  assert.match(receiptRenderer,/const paidHtml=\(localDineInPaidPendingSync\|\|isPaid\)/);
  assert.match(html,/Confirm Payment & Close Table/);
  assert.match(html,/<script src="\.\/dinein-offline-queue\.js"><\/script>/);
  const deliveryBranch=sourceBetween(dineInFinalize,"if(type==='dine-in'){","if(type!=='delivery'&&");
  assert.match(deliveryBranch,/Payment recorded on this POS/);
  assert.match(paymentCollection,/function attachPendingPayment\(/);
  assert.match(syncV3,/Delivery payment must be collected by the Cashier after the Rider marks the order Delivered/);
});





test("recovered Production checks identify existing product and deal lines independent of local or server row keys",()=>{
  const saved=[
    {key:"REMOTE-P1",itemId:"VAR-1",variantId:"VAR-1",productId:"PROD-1",type:"normal",quantity:2,price:250,modifiers:[],note:""},
    {key:"REMOTE-D1",itemId:"DEAL-1",dealId:"DEAL-1",dealVariantId:"DEAL-V1",type:"deal",quantity:1,price:800,
     componentGroups:[{componentGroupId:"GROUP-1",components:[{componentOptionId:"OPT-1",productId:"PROD-2",productVariantId:"VAR-2",quantity:1,modifiers:[]}]}]}
  ];
  const current=[
    {key:"LOCAL-P1",itemId:"VAR-1",variantId:"VAR-1",productId:"PROD-1",type:"normal",quantity:3,price:250,modifiers:[],note:""},
    {...saved[1],key:"LOCAL-D1"},
    {key:"LOCAL-P2",itemId:"VAR-3",variantId:"VAR-3",productId:"PROD-3",type:"normal",quantity:1,price:120,modifiers:[],note:""}
  ];
  const additions=dineInOfflineQueue.buildDineInAppendItemsFromRemote(saved,current);
  assert.deepEqual(additions.map(row=>[row.itemId,row.quantity]).sort(),[["VAR-1",1],["VAR-3",1]]);
  assert.throws(()=>dineInOfflineQueue.buildDineInAppendItemsFromRemote(saved,current.filter(row=>row.itemId!=="VAR-1")),
    /Production-sent Dine-in item is missing/);
});


test("initial Dine-in create response loss recovers by exact local UUID and never resends the changed cart as a second order",()=>{
  const syncPass=sourceBetween(html,"async function syncPendingUnifiedPosOrderPass(){","async function syncPendingUnifiedPosOrders()");
  assert.match(html,/async function fetchServerOrderByLocalId\(syncOrderId\)/);
  assert.match(syncPass,/fetchServerOrderByLocalId\(order\.syncOrderId\)/);
  assert.match(syncPass,/initialDineInSyncSnapshot/);
  assert.match(syncPass,/serverOrderMatchesSyncPayload\(baseline,baselinePayload,recovered\)/);
  assert.match(syncPass,/buildDineInAppendItemsFromRemote\(remoteItems,latest\.items\|\|\[\]\)/);
  assert.match(syncPass,/baseServerRevision:remoteRevision/);
  assert.match(syncPass,/POS_DINE_IN_RECOVERY_CONFLICT/);
});

test("moving an unconfirmed local Dine-in check rebases only its pending table identity",()=>{
  const baseline={
    fulfillmentType:"Dine-in",localRevision:1,
    tableId:"TABLE-1",tableNumber:"Table 1",
    customerName:"Guest",phone:"",notes:"",discount:0,
    catalogPublicationId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",catalogVersion:3,
    items:[{itemId:"VAR-1",quantity:1,price:500}]
  };
  const order={
    ...baseline,localOrderId:"LOCAL-1",syncOrderId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab",
    initialDineInSyncSnapshot:{...baseline,items:baseline.items.map(item=>({...item}))},
    items:[...baseline.items.map(item=>({...item})),{itemId:"VAR-2",quantity:1,price:120}]
  };
  const moved=dineInOfflineQueue.rebaseInitialDineInTable(order,"TABLE-2","Table 2");
  assert.ok(moved);
  assert.equal(moved.tableId,"TABLE-2");
  assert.equal(moved.tableNumber,"Table 2");
  assert.equal(moved.localRevision,1,"the revision stays fixed so an old committed request cannot be overwritten");
  assert.equal(moved.initialDineInSyncSnapshot.tableId,"TABLE-2");
  assert.equal(moved.initialDineInSyncSnapshot.tableNumber,"Table 2");
  assert.deepEqual(moved.initialDineInSyncSnapshot.items,baseline.items,"the immutable original item baseline is preserved");
  assert.deepEqual(moved.items,order.items,"offline additions are preserved");
  assert.deepEqual(dineInOfflineQueue.getInitialDineInCoreChanges(moved,moved.initialDineInSyncSnapshot),[]);
  assert.equal(order.tableId,"TABLE-1","the input order is not mutated");

  assert.equal(dineInOfflineQueue.rebaseInitialDineInTable({...order,phone:"changed"},"TABLE-2","Table 2"),null,
    "other core differences must not be hidden by a table rebase");
  assert.equal(dineInOfflineQueue.rebaseInitialDineInTable({...order,serverOrderId:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"},"TABLE-2","Table 2"),null,
    "a server-linked check must never be rebased locally");
  assert.equal(dineInOfflineQueue.rebaseInitialDineInTable({...order,pendingPayment:{requestId:"pay-1"}},"TABLE-2","Table 2"),null,
    "a pending payment must not be rebased");
});

test("table-transfer recovery guards an in-flight create and an existing Production identity",()=>{
  const transfer=sourceBetween(html,"async function transferActiveDineCheckToTable(","async function openOrStartTable(");
  assert.match(transfer,/rebaseInitialDineInTable\(order,target.id,target.name\)/);
  const syncPass=sourceBetween(html,"async function syncPendingUnifiedPosOrderPass(){","async function syncPendingUnifiedPosOrders()");
  assert.match(syncPass,/getInitialDineInCoreChanges\(latest,baseline\)/);
  assert.match(syncPass,/getInitialDineInCoreChanges\(latest,orderToSend\)/);
  assert.match(syncPass,/The Production check may still exist under its original table identity/);
  assert.match(dineInAppendMigration,/IF v_revision=v_existing.local_revision THEN[\s\S]*?IF v_existing.request_hash<>v_request_hash THEN[\s\S]*?POS_ORDER_REVISION_CONFLICT/);
});

test("queued table-only snapshot reconciliation is Manager-gated and local-only",()=>{
  const queueUi=sourceBetween(html,"async function showQueue(){","async function reconcileQueuedDineInTableSnapshot(");
  assert.ok(queueUi.includes("['manager','admin','owner'].includes(String(flameChickStaffProfile?.role||'').toLowerCase())"));
  assert.ok(queueUi.includes("data-reconcile-pos-table-snapshot"));
  assert.ok(queueUi.includes("<th>Table</th>"));
  assert.ok(queueUi.includes("o.fulfillmentType==='Dine-in'?(o.tableNumber||'Not assigned'):'—'"));
  assert.ok(queueUi.includes("tableSnapshotChanges.length===2"));
  assert.ok(queueUi.includes("tableSnapshotChanges.every(field=>field==='tableId'||field==='tableNumber')"));
  assert.ok(queueUi.includes("offlineQueue?.rebaseInitialDineInTable?.(o,o.tableId,o.tableNumber)"));
  const reconcile=sourceBetween(html,"async function reconcileQueuedDineInTableSnapshot(","async function editQueuedDineInOrder(");
  assert.ok(reconcile.includes("changedFields.length!==2"));
  assert.ok(reconcile.includes("field!=='tableId'&&field!=='tableNumber'"));
  assert.ok(reconcile.includes("rebaseInitialDineInTable(order,order.tableId,order.tableNumber)"));
  assert.ok(reconcile.includes("persistPosOrderAndQueue(reconciled,true)"));
  assert.ok(reconcile.includes("No Production request was sent"));
  assert.doesNotMatch(reconcile,/syncPending|retryLocalOrderSync|fetchServerOrder/);
});

test("initial Dine-in retry reports non-additive field names without exposing saved values",()=>{
  const syncPass=sourceBetween(html,"async function syncPendingUnifiedPosOrderPass(){","async function syncPendingUnifiedPosOrders()");
  assert.match(syncPass,/getInitialDineInCoreChanges\(order,baseline\)/);
  assert.match(syncPass,/changedLabels\.join\(', '\)/);
  assert.match(syncPass,/error\.changedFields=changedCoreFields/);
  assert.match(syncPass,/This retry did not submit a replacement Production order/);
  assert.doesNotMatch(syncPass,/const sameCore=String\(order\.tableId/);
});

test("local edits made while initial Dine-in create is in flight become one append against the acknowledged server revision",()=>{
  const syncPass=sourceBetween(html,"async function syncPendingUnifiedPosOrderPass(){","async function syncPendingUnifiedPosOrders()");
  assert.match(syncPass,/if\(initialCreateDineIn\)/);
  assert.match(syncPass,/buildDineInAppendItems\(orderToSend\.items\|\|\[\],latest\.items\|\|\[\]\)/);
  assert.match(syncPass,/latest\.localRevision=responseRevision\+1/);
  assert.match(syncPass,/baseServerRevision:responseRevision/);
  assert.match(syncPass,/latest=offlineQueue\.enqueueAppend\(latest/);
});


test("remote Production line kind is inferred only from the database-enforced product/deal reference shape",()=>{
  const product={product_id:"11111111-1111-4111-8111-111111111111",product_variant_id:"22222222-2222-4222-8222-222222222222",deal_id:null};
  const deal={product_id:null,product_variant_id:null,deal_id:"33333333-3333-4333-8333-333333333333"};
  assert.equal(syncV3Runtime.remoteOrderLineKind(product),"product");
  assert.equal(syncV3Runtime.remoteOrderLineKind({...product,line_kind:"product"}),"product");
  assert.equal(syncV3Runtime.remoteOrderLineKind(deal),"deal");
  assert.equal(syncV3Runtime.remoteOrderLineKind({...deal,line_kind:"deal"}),"deal");
  assert.equal(syncV3Runtime.remoteOrderLineKind({...product,line_kind:"deal"}),null);
  assert.equal(syncV3Runtime.remoteOrderLineKind({...deal,line_kind:"product"}),null);
  assert.equal(syncV3Runtime.remoteOrderLineKind({
    product_id:product.product_id,product_variant_id:product.product_variant_id,deal_id:deal.deal_id
  }),null);
  assert.equal(syncV3Runtime.remoteOrderLineKind({product_id:product.product_id,product_variant_id:null,deal_id:null}),null);
});

test("Production recovery matcher accepts product rows when the API projection omits line_kind",()=>{
  const productId="11111111-1111-4111-8111-111111111111";
  const variantId="22222222-2222-4222-8222-222222222222";
  const order={tableId:"table-2",tableNumber:"Table 2",total:100};
  const payload={
    fulfillment_type:"dine_in",table_reference:"table-2",table_label_snapshot:"Table 2",
    customer:{name:"Dine-in Customer",phone:null},notes:"",
    items:[{kind:"product",product_id:productId,product_variant_id:variantId,quantity:1,notes:"",modifiers:[]}]
  };
  const serverOrder={raw:{
    fulfillment_type:"dine_in",table_reference:"table-2",table_label_snapshot:"Table 2",
    customer_name:"Dine-in Customer",customer_phone:"",notes:"",total:100,order_items:[{
      product_id:productId,product_variant_id:variantId,deal_id:null,quantity:1,item_notes:"",
      order_item_modifiers:[]
    }]
  }};
  assert.equal(syncV3Runtime.serverOrderMatchesSyncPayload(order,payload,serverOrder),true);
});

test("initial Dine-in core comparison ignores harmless formatting and exposes changed field names only",()=>{
  const baseline={
    tableId:"table-2",tableNumber:"Table 2",customerName:"Dine-in Customer",
    phone:"",notes:"",discount:0,catalogPublicationId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",catalogVersion:3
  };
  const harmless={
    tableId:" table-2 ",tableNumber:"Table 2 ",customerName:" Dine-in Customer ",
    phone:null,notes:"   ",discount:"0.00",
    catalogPublicationId:"AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",catalogVersion:"3"
  };
  assert.deepEqual(dineInOfflineQueue.getInitialDineInCoreChanges(harmless,baseline),[]);
  const changed={...harmless,phone:"03000000000",notes:"No onions",tableNumber:"Table 5"};
  assert.deepEqual(dineInOfflineQueue.getInitialDineInCoreChanges(changed,baseline),["tableNumber","phone","notes"]);
  assert.deepEqual(dineInOfflineQueue.getInitialDineInCoreChanges({},null),["snapshot"]);
  assert.deepEqual(baseline,{
    tableId:"table-2",tableNumber:"Table 2",customerName:"Dine-in Customer",
    phone:"",notes:"",discount:0,catalogPublicationId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",catalogVersion:3
  });
});

test("recovered initial Dine-in payload comparison supports normal products and full deal component selections",()=>{
  const syncSource=readFileSync("apps/flame-chick-pos/sync-v3.js","utf8");
  assert.match(syncSource,/const remoteKind = remoteOrderLineKind\(remote\)/);
  assert.match(syncSource,/local\.kind!=="deal"\|\|remoteKind!=="deal"/);
  assert.match(syncSource,/itemSnapshot\.dealVariantId/);
  assert.match(syncSource,/snapshot\.componentOptionId/);
  assert.match(syncSource,/component\.order_item_modifiers/);
  assert.match(syncSource,/function serverOrderMatchesSyncPayload/);
});

test("initial Dine-in create response loss recovers only when the original snapshot exists and uses exact local UUID",()=>{
  const syncPass=sourceBetween(html,"async function syncPendingUnifiedPosOrderPass(){","async function syncPendingUnifiedPosOrders()");
  assert.match(html,/async function fetchServerOrderByLocalId\(syncOrderId\)/);
  assert.match(syncPass,/if\(isDineIn&&!order\.serverOrderId&&order\.initialDineInSyncSnapshot&&!versionedInitialDineInCreate\)/);
  assert.match(syncPass,/serverOrderMatchesSyncPayload\(baseline,baselinePayload,recovered\)/);
  assert.match(syncPass,/buildDineInAppendItemsFromRemote\(remoteItems,latest\.items\|\|\[\]\)/);
  assert.match(syncPass,/POS_DINE_IN_RECOVERY_CONFLICT/);
});

test("local edits made while the initial Dine-in create is in flight become an append at acknowledged revision",()=>{
  const syncPass=sourceBetween(html,"async function syncPendingUnifiedPosOrderPass(){","async function syncPendingUnifiedPosOrders()");
  assert.match(syncPass,/const initialCreateDineIn=isDineIn&&!order\.serverOrderId/);
  assert.match(syncPass,/latestRevision!==responseRevision/);
  assert.match(syncPass,/baseServerRevision:responseRevision/);
  assert.match(syncPass,/offlineQueue\.enqueueAppend\(latest/);
});

test("remote Dine-in refresh uses the selected table and preserves fail-closed error classification",()=>{
  assert.match(html,/await openRemoteDineInCheck\(remote,t,existing\)/);
  const orderRequest=sourceBetween(html,"async function flameChickOrderRequest(","function flameChickProductionCheckErrorMessage(");
  assert.match(orderRequest,/r\.status===401\)[\s\S]*?e\.status=r\.status;e\.code=data\?\.error\?\.code\|\|'STAFF_AUTH_REQUIRED'/);
  const messages=sourceBetween(html,"function flameChickProductionCheckErrorMessage(","async function flameChickDeliveryRequest(");
  assert.match(messages,/status===401/);
  assert.match(messages,/status===403/);
  assert.match(messages,/status>=500/);
  assert.match(html,/showToast\(flameChickProductionCheckErrorMessage\(error,'payment'\)\)/);
});

test("the original POS creation time is carried through sync as placed_at without replacing server created_at",()=>{
  assert.match(html,/DateTime:row\.placed_at\|\|row\.created_at/);
  assert.match(syncV3,/pos_created_at/);
  assert.match(posPricingApi,/body\.pos_created_at/);
  assert.match(posPricingApi,/pos_created_at:posCreatedAt/);
  assert.match(dineInAppendMigration,/v_pos_created_at timestamptz/);
  assert.match(dineInAppendMigration,/COALESCE\(v_pos_created_at,v_now\),v_now,v_now/);
  assert.match(posSyncSqlTest,/placed_at FROM public\.orders[\s\S]*IS DISTINCT FROM pos_created_at/);
  assert.match(posSyncSqlTest,/created_at FROM public\.orders[\s\S]*<=pos_created_at/);
});


test("Open Tables renders immediately from local IndexedDB and never waits for Production table reads",()=>{
  const hydration=sourceBetween(html,"const REMOTE_DINEIN_SNAPSHOT_VERSION=1;","function mergeHistoryRows(");
  assert.match(hydration,/open-dinein-production-v1:/);
  assert.match(hydration,/STORES\.settings/);
  assert.match(hydration,/hasLocalDineInMatch\(localRows,remote\)/);
  const tables=sourceBetween(html,"async function renderTablesModal(){","async function transferActiveDineCheckToTable(");
  assert.match(tables,/openModal\('tablesModal'\)/);
  assert.ok(tables.indexOf("openModal('tablesModal')")<tables.indexOf("await all(STORES.orders)"));
  assert.doesNotMatch(tables,/hydrateRemoteDineInTableIndex|fetchServerOpenDineInChecks/);
  assert.match(tables,/localDineInV2ChecksForTable\(orders,table\)/);
  assert.match(tables,/AVAILABLE/);
  assert.match(tables,/Only an open local V2 order keeps a table open/);
  assert.match(tables,/Production does not reserve tables/);
  assert.doesNotMatch(tables,/remoteDineChecksByTable|legacyAvailable/);
});

test("local Production-row suppression requires a matching non-empty immutable identity",()=>{
  const remote={serverOrderId:"e3333333-3333-4333-8333-333333333351",localOrderId:"e3333333-3333-4333-8333-333333333352"};
  assert.equal(dineInOfflineQueue.hasLocalDineInMatch([
    {fulfillmentType:"Dine-in",serverOrderId:"",syncOrderId:""}
  ],remote),false);
  assert.equal(dineInOfflineQueue.hasLocalDineInMatch([
    {fulfillmentType:"Dine-in",serverOrderId:"e3333333-3333-4333-8333-333333333359",syncOrderId:""}
  ],remote),false);
  assert.equal(dineInOfflineQueue.hasLocalDineInMatch([
    {fulfillmentType:"Dine-in",serverOrderId:remote.serverOrderId,syncOrderId:""}
  ],remote),true);
  assert.equal(dineInOfflineQueue.hasLocalDineInMatch([
    {fulfillmentType:"Dine-in",serverOrderId:"",syncOrderId:remote.localOrderId}
  ],remote),true);
  assert.equal(dineInOfflineQueue.hasLocalDineInMatch([
    {fulfillmentType:"Delivery",serverOrderId:remote.serverOrderId,syncOrderId:remote.localOrderId}
  ],remote),false);
});

test("local-first Dine-in board reopens the table's existing check and starts only after local closure",()=>{
  const tables=sourceBetween(html,"async function renderTablesModal(){","async function transferActiveDineCheckToTable(");
  assert.match(tables,/const state=isCurrent\?'CURRENT':\(localChecks\.length\?'OPEN · '/);
  assert.match(tables,/AVAILABLE/);
  assert.match(tables,/localDineInV2ChecksForTable\(orders,table\)/);
  assert.doesNotMatch(tables,/legacyAvailable|remoteDineChecksByTable|hydrateRemoteDineInTableIndex|const disabled=/);
  assert.match(tables,/openModal\('tablesModal'\)/);
  assert.ok(tables.indexOf("openModal('tablesModal')")<tables.indexOf("await all(STORES.orders)"));
  const start=sourceBetween(html,"async function startNewLocalDineInV2Order(table){","async function openDineInTableChoices(table,orders){");
  assert.match(start,/showPage\('new'\)/);
  assert.match(start,/localDineInV2ChecksForTable\(savedRows,table\)/);
  assert.doesNotMatch(start,/legacyLocal|remoteDineChecksByTable|fetchServerOpenDineInChecks/);
  assert.match(start,/localDineInV2ChecksForTable\(savedRows,table\)/);
});

test("Realtime fallback reconnects with backoff and ignores callbacks from stale channels",()=>{
  const realtime=sourceBetween(html,"function scheduleFlameChickRealtimeReconnect(","async function loadDeliveryDispatch(");
  assert.match(realtime,/setTimeout/);
  assert.match(realtime,/Math\.min\(60000/);
  assert.match(realtime,/startFlameChickRealtime\(\)/);
  assert.match(realtime,/flameChickRealtimeGeneration/);
  assert.match(realtime,/flameChickRealtimeChannel!==channel/);
  assert.match(realtime,/if\(status==='SUBSCRIBED'\)/);
});

test("transient session and acknowledgement failures retry while genuine conflicts remain Needs review",()=>{
  const syncPass=sourceBetween(html,"async function syncPendingUnifiedPosOrderPass(){","async function syncPendingUnifiedPosOrders()");
  assert.match(syncPass,/classifySyncFailure\(syncError\)/);
  assert.match(syncPass,/Previous staff-session expiry will be retried/);
  assert.match(syncPass,/schedulePosOrderSyncRetry\(\)/);
  assert.doesNotMatch(syncPass,/row\.syncStatus==='needs_review'\)[\s\S]{0,150}row\.syncStatus='pending'/);
  const classify=syncCoordinatorRuntime.classifySyncFailure;
  assert.equal(classify({status:403,code:"STAFF_AUTH_REQUIRED"}).permanent,false);
  assert.equal(classify({status:403,code:"STAFF_AUTH_REQUIRED"}).retryable,true);
  assert.equal(classify({status:403,code:"STAFF_ROLE_REQUIRED"}).permanent,true);
  assert.equal(classify({status:503,code:"POS_DINE_IN_PAYMENT_ACK_MISMATCH"}).retryable,true);
  assert.equal(classify({status:503,code:"POS_SYNC_ACK_MISMATCH"}).retryable,true);
  assert.equal(classify({status:409,code:"POS_DINE_IN_APPEND_CONFLICT"}).permanent,true);
  assert.equal(classify({status:409,code:"POS_TABLE_ALREADY_OCCUPIED"}).permanent,true);
  assert.equal(classify({name:"TypeError",message:"Failed to fetch"}).retryable,true);
  const indicator=sourceBetween(html,"function historySyncState(order){","\nfunction historyStatusText(");
  assert.ok(indicator.indexOf("if(sync==='needs_review')")<indicator.indexOf("if(serverHasCurrentRevision"));
});


test("outbox retry policy includes fresh pending orders and recovers interrupted attempts without an early duplicate",()=>{
  const now=Date.parse("2026-12-11T10:00:00.000Z");
  const make=(overrides={})=>({
    orderSource:"POS",localOrderId:"LOCAL-RETRY-1",syncStatus:"pending",
    syncAttempts:0,nextSyncAt:0,...overrides
  });
  const {getPosOrderRetryAt,nextPosOrderRetryAt}=syncCoordinatorRuntime;
  assert.equal(getPosOrderRetryAt(make(),now),now,"a pending order with zero attempts must be due immediately");
  assert.equal(getPosOrderRetryAt(make({syncStatus:"failed",nextSyncAt:new Date(now+30000).toISOString()}),now),now+30000);
  assert.equal(getPosOrderRetryAt(make({syncStatus:"syncing",lastSyncAttemptAt:new Date(now-60000).toISOString()}),now,180000),now+120000);
  assert.equal(getPosOrderRetryAt(make({syncStatus:"syncing",lastSyncAttemptAt:new Date(now-181000).toISOString()}),now,180000),now);
  assert.equal(getPosOrderRetryAt(make({syncStatus:"needs_review"}),now),null);
  assert.equal(getPosOrderRetryAt(make({syncStatus:"synced"}),now),null);
  assert.equal(getPosOrderRetryAt(make({orderSource:"WEBSITE"}),now),null);
  assert.equal(nextPosOrderRetryAt([
    make({syncStatus:"failed",nextSyncAt:new Date(now+30000).toISOString()}),
    make({localOrderId:"LOCAL-RETRY-2"})
  ],now),now);
});


test("new local Dine-in checks rehydrate exact saved authorization and recover after a legacy order session refresh",()=>{
  const lease=sourceBetween(html,"function isPosCatalogLeaseUsable(","function adaptFlameChickCatalog(");
  assert.match(lease,/let posCatalogLeaseRefreshPromise=null/);
  assert.match(lease,/performPosCatalogLeaseRefresh\(snapshot,branchId,userId\)/);
  assert.match(lease,/flameChickEnsureFreshStaffSession\(\)/);
  assert.match(lease,/posCatalogLeaseRefreshKey===key/);
  assert.match(lease,/if\(isPosCatalogLeaseUsable\(persistedLease,snapshot,activeBranchId\)\)/);
  assert.match(lease,/await refreshPosCatalogLease\(snapshot,true\)/);
  assert.match(lease,/catalogSnapshot\?\.publicationId/);
  assert.match(lease,/saved\.lease=lease/);
  const save=sourceBetween(html,"async function saveLocalOrder(){","async function reconcileLocalOrderOnServer(");
  assert.match(save,/ensurePosCatalogLeaseForNewDineIn\(pinnedSnapshot,activeBranchId\)/);
});
test("Dine-in V2 saves one table-bound local order and prints only its first Counter Receipt",()=>{
  const save=sourceBetween(html,"async function saveLocalOrder(){","async function reconcileLocalOrderOnServer(");
  const marker=save.indexOf("if(order?.dineInLifecycleVersion===2||!order){");
  const end=save.indexOf("\n    if(order){",marker);
  assert.ok(marker>=0&&end>marker);
  const v2Save=save.slice(marker,end);
  assert.match(v2Save,/dineInLifecycleVersion:2/);
  assert.match(v2Save,/await persistPosOrderAndQueue\(localDraft,false\)/);
  assert.match(v2Save,/syncStatus='local_only'/);
  assert.match(v2Save,/if\(isNewLocalCheck\)await attemptInitialDineInCounterReceipt/);
  assert.doesNotMatch(v2Save,/syncPending\(|printThermalReceipt\(|dispatchKitchen\(|createKitchenTicket\(/);

  const board=sourceBetween(html,"function isOpenLocalDineInV2Order(","async function transferActiveDineCheckToTable(");
  assert.match(board,/dineInLifecycleVersion!==2/);
  assert.match(board,/localDineInV2ChecksForTable/);
  assert.doesNotMatch(board,/New independent order|data-new-v2-check/);
  assert.match(board,/Take Payment & Close Table completes locally/);
  assert.match(board,/Production does not reserve tables/);
  assert.match(board,/OPEN · '\+localChecks\.length\+' LOCAL/);
  const choices=sourceBetween(html,"async function openDineInTableChoices(table,orders){","async function renderTablesModal(){");
  assert.match(choices,/v2Checks\.length===1[\s\S]*return openLocalDineInV2Check/);
  assert.match(choices,/if\(v2Checks\.length===0\)/);
  assert.doesNotMatch(choices,/data-new-v2-check|New independent order/);
});


test("pinned Dine-in catalog snapshots survive a missing or replaced current-menu cache",()=>{
  const loadLocal=sourceBetween(html,"async function loadLocal(){","async function fetchJSON(");
  assert.match(loadLocal,/del\(STORES\.catalog,'snapshot'\)/);
  assert.doesNotMatch(loadLocal,/clearStore\(STORES\.catalog\)/);
  const retain=sourceBetween(html,"async function retainDineInCatalogSnapshot","async function resolveDineInCatalogSnapshot");
  assert.match(retain,/dineInCatalogSnapshotKey\(snapshot\)/);
  assert.match(retain,/await get\(STORES\.catalog,key\)/);
  const resolve=sourceBetween(html,"async function resolveDineInCatalogSnapshot","function createDineInCreateDispatcherForSession");
  assert.match(resolve,/await get\(STORES\.catalog,key\)/);
  assert.match(resolve,/Number\(snapshot\.publicationNumber\)!==Number\(order\.catalogVersion\)/);
  const save=sourceBetween(html,"async function saveLocalOrder(){","async function reconcileLocalOrderOnServer(");
  assert.match(save,/dineInBranchId:activeBranchId/);
  assert.match(save,/if\(isNewLocalCheck\)[\s\S]*localDineInV2ChecksForTable\(savedRows,table\)/);
  assert.match(save,/ensurePosCatalogLeaseForNewDineIn\(pinnedSnapshot,activeBranchId\)/);
  assert.doesNotMatch(save,/legacyOpen|remoteOpen|remoteDineChecksByTable/);
  assert.match(save,/use Take Payment & Close Table before starting another order/);
  const check=sourceBetween(html,"function localDineInV2ChecksForTable","async function openLocalDineInV2Check");
  assert.match(check,/order\.dineInBranchId/);
});

test("Dine-in V2 checkout freezes final create plus payment and never uses the legacy append or settlement route",()=>{
  const payment=sourceBetween(html,"async function takePaymentAndCloseTable(){","async function saveLocalOrder(){");
  const localConfirm=payment.slice(payment.indexOf("if(order.dineInLifecycleVersion===2){"),payment.indexOf("let pendingAppends=[];"));
  assert.match(localConfirm,/resolveDineInCatalogSnapshot\(order\)/);
  assert.match(localConfirm,/persistPosOrderAndQueue\(paymentDraft,false\)/);
  assert.match(localConfirm,/paymentDraft\.checkoutPending=true/);
  assert.doesNotMatch(localConfirm,/fetchServerOrderById|normalizeAppendQueue|enqueueAppend|settle_dinein_payment/);

  const finalize=sourceBetween(html,"async function finalizeReceiptOrder(order){","async function attemptInitialDineInCounterReceipt");
  const v2Start=finalize.indexOf("if(current.dineInLifecycleVersion===2){");
  const firstClosed=finalize.indexOf("if(current.localDineInClosedPendingSync===true){",v2Start);
  const secondClosed=finalize.indexOf("if(current.localDineInClosedPendingSync===true){",firstClosed+1);
  assert.ok(v2Start>=0&&firstClosed>v2Start&&secondClosed>firstClosed);
  const v2Close=finalize.slice(v2Start,secondClosed);
  assert.match(v2Close,/markLocalPaid\(current\)/);
  assert.match(v2Close,/persistPosOrderAndQueue\(current,true\)/);
  assert.match(v2Close,/dispatcher\.prepare\(current\.localOrderId\)/);
  assert.match(v2Close,/optionalDineInReceipt:true/);
  assert.doesNotMatch(v2Close,/printThermalReceipt\(/);
  assert.match(v2Close,/syncPending\(\)/);
  assert.match(v2Close,/dineInBranchId/);
});

test("Dine-in V2 initial receipt is claimed once and optional receipt Skip cannot cancel payment",()=>{
  const initial=sourceBetween(html,"async function attemptInitialDineInCounterReceipt","async function skipOptionalDineInReceipt");
  assert.ok(initial.indexOf("initialCounterReceiptState='requested'")<initial.indexOf("await printThermalReceipt(order)"));
  assert.match(initial,/initialCounterReceiptState=accepted\?'sent':'attempted_unconfirmed'/);
  assert.doesNotMatch(initial,/Kitchen KOT|kitchenEnabled\s*=\s*true/);

  const skip=sourceBetween(html,"async function skipOptionalDineInReceipt","async function printOptionalDineInReceipt");
  assert.match(skip,/closeModal\('receiptModal'\)/);
  assert.match(skip,/resetNewOrderMode\(\)/);
  assert.doesNotMatch(skip,/persistPosOrderAndQueue|STORES\.queue|STORES\.orders|cancelReceiptDraft|delete\(/);

  const receipt=sourceBetween(html,"function openLocalReceipt(order,options={})","async function cancelReceiptDraft()");
  assert.match(receipt,/optionalDineInReceipt/);
  assert.match(receipt,/skipDineInReceiptBtn/);
  assert.match(receipt,/Print Receipt/);
  assert.match(receipt,/skipOptionalDineInReceipt/);
});

test("Dine-in V2 synchronization uses pinned snapshots and does not serialize same-table closures",()=>{
  const sync=sourceBetween(html,"async function syncPendingUnifiedPosOrderPass(){","async function syncPendingUnifiedPosOrders()");
  assert.match(sync,/v2FinalDineInQueueIds/);
  assert.match(sync,/order\.dineInLifecycleVersion!==2&&offlineQueue\.hasEarlierLocalClosePending/);
  assert.match(sync,/createDineInCreateDispatcherForSession\(offlineQueue\)/);
  assert.match(sync,/order\.dineInLifecycleVersion!==2&&\s*\(String\(order\.catalogPublicationId/);
  assert.match(sync,/latest\.dineInLifecycleVersion!==2&&Number\(error\?\.status\)===409/);
  assert.match(sync,/blockedByBranchMismatch/);
  assert.match(sync,/order\.dineInBranchId/);
});

test("Save Table durably queues an open unpaid Dine-in check and does not dispatch or print amendment tickets",()=>{
  const save=sourceBetween(html,"async function saveLocalOrder(){","async function reconcileLocalOrderOnServer(");
  const dineIn=save.slice(save.indexOf("if(type==='Dine-in'){"),save.indexOf("const existingEditId="));
  assert.match(dineIn,/await persistPosOrderAndQueue\(order,true\)/);
  assert.match(dineIn,/order\.paymentStatus='Unpaid'/);
  assert.match(dineIn,/order\.status='Open'/);
  assert.match(dineIn,/status:'Open'/);
  assert.match(dineIn,/syncPending\(\)/);
  assert.match(dineIn,/activeDineCheckId=''/);
  assert.doesNotMatch(dineIn,/sendScheduledToKitchenNow\s*\(|printThermalReceipt\s*\(|dispatchKitchen\s*\(|createKitchenTicket\s*\(/);
  const apiAppend=sourceBetween(posPricingApi,"const amendmentMode=","const requestFingerprint:");
  assert.match(apiAppend,/amendment_mode/);
  assert.doesNotMatch(apiAppend,/dispatch|print|kitchen_ticket|kot/i);
  assert.match(dineInAppendMigration,/IF v_appending THEN[\s\S]*?SELECT COALESCE\(pg_catalog\.max\(line_number\),0\)[\s\S]*?IF v_updated OR v_existing\.id IS NULL OR v_appending THEN/);
  assert.match(dineInAppendMigration,/IF v_amendment_mode='append' THEN[\s\S]*?v_appending:=true;[\s\S]*?ELSE[\s\S]*?DELETE FROM public\.order_items WHERE order_id=v_order_id/);
  assert.match(dineInAppendMigration,/pos_dine_in_items_added/);
});



test("payment-only Dine-in closes use the dedicated settlement command and never resend the order-content revision",()=>{
  const sync=sourceBetween(html,"async function syncPendingUnifiedPosOrderPass(){","async function syncPendingUnifiedPosOrders()");
  const paymentOnly=sourceBetween(
    sync,
    "if(isDineIn&&order.serverOrderId&&order.localDineInClosedPendingSync===true&&order.pendingPayment){",
    "if(isDineIn&&order.localDineInClosedPendingSync===true&&!order.pendingPayment){"
  );
  const appendStart=sync.indexOf("if(appendRows.length||hasCommittedAppendReplay)");
  const paymentStart=sync.indexOf("if(isDineIn&&order.serverOrderId&&order.localDineInClosedPendingSync===true&&order.pendingPayment){");
  assert.ok(appendStart>=0&&paymentStart>appendStart,"append and committed-append replay remains ahead of the payment-only path");
  assert.match(paymentOnly,/await persistPosOrderAndQueue\(order,true\)/);
  assert.match(paymentOnly,/dineInSettleDispatcher\.dispatch\(order\.localOrderId/);
  assert.match(paymentOnly,/The dispatcher uses settle_dinein_payment and never resends order lines/);
  assert.match(paymentOnly,/settlement\.handled/);
  assert.doesNotMatch(paymentOnly,/action:'sync_pos_order'/);
  assert.doesNotMatch(paymentOnly,/buildSyncPayload/);

  const settlementDispatcher=sourceBetween(
    orderOutboxDispatch,
    "function createDineInSettleDispatcher(options) {",
    "return Object.freeze({ createTakeawayCreateDispatcher"
  );
  assert.match(settlementDispatcher,/action:\s*'settle_dinein_payment'/);
  assert.match(settlementDispatcher,/order_id:\s*String\(source\.orderId/);
  assert.match(settlementDispatcher,/local_order_id:\s*String\(operation\.syncOrderId/);
  assert.match(settlementDispatcher,/request_id:\s*String\(source\.payment/);
  assert.match(settlementDispatcher,/function exactPaymentResponse/);
});

test("dedicated Dine-in settlement leaves local order revision stable and preserves retry identity",()=>{
  const paymentOnly=sourceBetween(
    html,
    "if(isDineIn&&order.serverOrderId&&order.localDineInClosedPendingSync===true&&order.pendingPayment){",
    "if(isDineIn&&order.localDineInClosedPendingSync===true&&!order.pendingPayment){"
  );
  const settlementDispatcher=sourceBetween(
    orderOutboxDispatch,
    "function createDineInSettleDispatcher(options) {",
    "return Object.freeze({ createTakeawayCreateDispatcher"
  );
  const localValidation=sourceBetween(settlementDispatcher,"function validateLocalOrder(order, operation) {","function buildRequest(operation) {");
  assert.match(localValidation,/Number\(order\.serverLocalRevision\)\s*!==\s*revision/);
  assert.match(localValidation,/Number\(order\.localRevision\)\s*!==\s*revision/);
  assert.match(localValidation,/Number\(operation\.baseRevision\)\s*!==\s*revision/);
  assert.match(localValidation,/payment\.request_id\s*!==\s*String\(expected\.request_id/);
  assert.match(localValidation,/payment\.amount\s*!==\s*Number\(expected\.amount/);
  assert.match(localValidation,/operation\.operationId\s*!==\s*payment\.request_id/);
  assert.doesNotMatch(localValidation,/localRevision\s*\+\s*1/);
  const frozenRequest=sourceBetween(settlementDispatcher,"function buildRequest(operation) {","function exactPaymentResponse");
  assert.match(frozenRequest,/action:\s*'settle_dinein_payment'/);
  assert.match(frozenRequest,/local_revision:\s*Number\(operation\.targetRevision\)/);
});


test("confirmed Takeaway and Delivery receipts missing an outbox row are recovered before candidate selection",()=>{
  const sync=sourceBetween(html,"async function syncPendingUnifiedPosOrderPass(){","async function syncPendingUnifiedPosOrders()");
  const recovery=sourceBetween(sync,"const deliveryCollectionQueueIds=new Set(","let candidates=[];");
  const predicate=sourceBetween(html,"function isRecoverableConfirmedLocalReceiptOutboxGap(order){","const ONLINE_ORDER_MAX_AGE_DAYS");
  const receiptFinalizer=sourceBetween(html,"async function finalizeReceiptOrder(order){","async function printThermalReceipt");
  assert.ok(recovery.includes("isRecoverableConfirmedLocalReceiptOutboxGap(row)"));
  assert.ok(recovery.includes("await persistPosOrderAndQueue(row,true)"));
  assert.ok(recovery.includes("queueRows.push(row)"));
  assert.ok(recovery.includes("queuedIds.add(id)"));
  assert.ok(predicate.includes("checkoutPending===false"));
  assert.ok(predicate.includes("status==='pending'&&syncStatus==='pending'"));
  assert.ok(predicate.includes("!order.serverOrderId"));
  assert.ok(receiptFinalizer.includes("receiptConfirmedAt"));
});;;


test("initial Dine-in create is frozen as an outbox operation and atomically exposes later append or settlement work",()=>{
  const syncPass=sourceBetween(html,"async function syncPendingUnifiedPosOrderPass(){","async function syncPendingUnifiedPosOrders()");
  const createDispatcher=sourceBetween(
    orderOutboxDispatch,
    "function createDineInCreateDispatcher(options) {",
    "function createDineInAppendDispatcher(options) {"
  );
  const outbox=readFileSync("apps/flame-chick-pos/order-outbox.js","utf8");
  const store=readFileSync("apps/flame-chick-pos/order-outbox-store.js","utf8");
  assert.ok(syncPass.includes("createDineInCreateDispatcher"));
  assert.ok(syncPass.includes("dineInCreateDispatcher.dispatch(order.localOrderId"));
  assert.ok(syncPass.includes("versionedInitialDineInCreate"));
  assert.ok(createDispatcher.includes("initialDineInSyncSnapshot"));
  assert.ok(createDispatcher.includes("store.attachRequest(id, operation.operationId, prepared)"));
  assert.ok(createDispatcher.includes("getInitialDineInCoreChanges(order, source)"));
  assert.ok(createDispatcher.includes("buildDineInAppendItems(source.items || [], order.items || [])"));
  assert.ok(createDispatcher.includes("enqueueAppend(nextOrder"));
  assert.ok(outbox.includes("initialSnapshot = isDineIn && isRecord(row.initialDineInSyncSnapshot)"));
  assert.ok(outbox.includes("targetRevision: createRevision"));
  assert.ok(store.includes("reconcileDineInAppendOperations(nextEnvelope, nextOrder, outbox)"));
  assert.ok(store.includes("payload.payment = clone(pendingAppendPayment)"));
});


test("Dine-in order scheduling is removed while normal immediate checks remain table-bound", () => {
  assert.doesNotMatch(html, /preorderSection|scheduledOrdersSection|preorderModeButtons|scheduled-orders-section|startScheduledOrderChecker|checkScheduledOrders|renderScheduledOrders|editScheduledOrder|cancelScheduledOrder|assignScheduledTable|sendScheduledToKitchenNow|prepTimeInput|bindPreorderControls/);

  const saveStart = html.indexOf("async function saveLocalOrder(){");
  const dineStart = html.indexOf("if(type==='Dine-in'){", saveStart);
  const dineEnd = html.indexOf("\n  const existingEditId", dineStart);
  assert.ok(saveStart >= 0 && dineStart > saveStart && dineEnd > dineStart);
  const dineInSave = html.slice(dineStart, dineEnd);
  assert.match(dineInSave, /if\(!table\)/);
  assert.match(dineInSave, /order\.status='Open'/);
  assert.match(dineInSave, /status:'Open'/);
  assert.doesNotMatch(dineInSave, /isPreorder|Scheduled|arrivalTime\s*=|prepareAt\s*=|kitchenTiming\s*=/);

  const tableLookup = sourceBetween(html, "function getOpenDineCheckForTable_(", "async function renderTablesModal");
  assert.match(tableLookup, /scheduled/);
  const tables = sourceBetween(html, "async function renderTablesModal(){", "async function transferActiveDineCheckToTable(");
  assert.doesNotMatch(tables, /renderScheduledOrders/);
  assert.match(html, /bindPosSettingsControls\(\);/);

  // Preserve the unrelated published-product/deal availability schedule (including Flame Hour).
  assert.match(html, /posDealScheduleOverrideAvailable/);
  assert.match(syncV3, /const kitchenTiming = fulfillment_type === 'dine_in' \? 'now' : null/);
  assert.match(syncV3, /payload\.kitchen_timing = kitchenTiming/);
  assert.doesNotMatch(syncV3, /scheduled_for|prepare_at/);
});

test("retired Scheduled Dine-in snapshots are guarded before an outbox create can send", () => {
  const syncPass = sourceBetween(html, "async function syncPendingUnifiedPosOrderPass()", "async function syncPendingUnifiedPosOrders()");
  const scheduledGuard = syncPass.indexOf("POS_OUTBOX_DINEIN_SCHEDULED_UNSUPPORTED");
  const dispatchPositions = [
    "takeawayCreateDispatcher.dispatch", "deliveryCreateDispatcher.dispatch",
    "dineInCreateDispatcher.dispatch", "dineInAppendDispatcher.dispatch",
    "dineInSettleDispatcher.dispatch"
  ].map(name => syncPass.indexOf(name)).filter(position => position >= 0);
  assert.ok(scheduledGuard >= 0 && dispatchPositions.every(position => position > scheduledGuard),
    "legacy Scheduled Dine-in rows must be blocked before any fulfillment dispatcher");

  const createDispatcher = sourceBetween(
    orderOutboxDispatch,
    "function createDineInCreateDispatcher(options) {",
    "function createDineInAppendDispatcher(options) {"
  );
  assert.match(createDispatcher, /POS_OUTBOX_DINEIN_SCHEDULED_UNSUPPORTED/);
  assert.match(createDispatcher, /order\?\.status/);
  assert.match(createDispatcher, /source\?\.status/);
});

test("paid-order recovery still persists through the shared outbox transaction", () => {
  const paidRecovery = sourceBetween(html, "async function reconcileAlreadyPaidPosOrder(", "async function findActiveProductionDineInCheck(");
  const persistence = sourceBetween(html, "async function persistPosOrderAndQueue(", "function isRecoverableConfirmedLocalReceiptOutboxGap(");
  assert.ok(paidRecovery.includes("persistPosOrderAndQueue(latest,false)"));
  assert.equal(paidRecovery.includes("del(STORES.queue"), false);
  assert.ok(persistence.includes("posOrderOutboxStore.persistOrderAndQueue(order,queued,{preserveLegacy:true})"));
});


test("Online Orders shows Realtime health separately from refresh activity and bounds disconnected polling",()=>{
  const globals=sourceBetween(html,"let flameChickRealtimeClient=null","let inboxLastSyncAt=0;");
  assert.match(globals,/FLAME_CHICK_REALTIME_FALLBACK_REFRESH_MS=60000/);
  assert.match(globals,/FLAME_CHICK_API_GET_TIMEOUT_MS=15000/);
  assert.match(globals,/inboxOrderRefreshError/);
  const connection=sourceBetween(html,"function setOnlineInboxConnectionStatus(){","function setInboxRefreshBusy(busy){");
  assert.match(connection,/flameChickRealtimeState==='connected'[\s\S]*'Live'/);
  assert.match(connection,/flameChickRealtimeState==='polling'[\s\S]*'Fallback'/);
  assert.match(connection,/inboxOrderRefreshError/);
  assert.doesNotMatch(connection,/setOnlineInboxStatus\('refreshing'/);
  const refresh=sourceBetween(html,"async function loadInitialOnlineInbox(options={}){","function inboxStatusClass(");
  assert.doesNotMatch(refresh,/setOnlineInboxStatus\('refreshing'/);
  assert.match(refresh,/setInboxRefreshBusy\(true\)/);
  assert.match(refresh,/setOnlineInboxConnectionStatus\(\)/);
  assert.match(refresh,/refreshDispatch=options\.refreshDispatch!==false/);
  assert.match(refresh,/if\(refreshDispatch\)[\s\S]*loadDeliveryDispatch/);
  const api=sourceBetween(html,"async function flameChickStaffApiFetch(url,method,body){","async function flameChickOrderRequest(");
  assert.match(api,/FLAME_CHICK_API_GET_TIMEOUT_MS/);
  assert.match(api,/AbortController/);
  assert.match(api,/API_REQUEST_TIMEOUT/);
  const realtime=sourceBetween(html,"let flameChickRealtimePendingOrders=false","async function loadDeliveryDispatch(){");
  assert.match(realtime,/flameChickRealtimeRefreshQueued=true/);
  assert.match(realtime,/scheduleFlameChickRealtimeRefresh\('queued'\)/);
  assert.match(realtime,/FLAME_CHICK_REALTIME_FALLBACK_REFRESH_MS\)/);
  assert.match(realtime,/did not confirm its subscription within 15 seconds/);
  assert.match(realtime,/status==='SUBSCRIBED'/);
  assert.match(realtime,/loadInitialOnlineInbox\(\{refreshDispatch:refreshDelivery\}\)/);
  assert.doesNotMatch(realtime,/scheduleFlameChickRealtimeRefresh\('all'\);\s*return;\s*\}/);
  const rider=readFileSync("apps/flame-chick-rider/index.html","utf8");
  const fallback=sourceBetween(rider,"function startRiderRealtimeFallback(","async function startRiderRealtime(){");
  assert.match(fallback,/\},60000\)/);
});
