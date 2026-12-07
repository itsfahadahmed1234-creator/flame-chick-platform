import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const riderHtml = readFileSync("apps/flame-chick-rider/index.html", "utf8");
const serviceWorker = readFileSync("apps/flame-chick-rider/sw.js", "utf8");
const deliveryApi = readFileSync("supabase/functions/flame-chick-delivery-api/index.ts", "utf8");
const posHtml = readFileSync("apps/flame-chick-pos/index.html", "utf8");
const deliveryCommandsMigration = readFileSync("supabase/migrations/20261124033422_flame_chick_delivery_commands_v1.sql", "utf8");
const offerExpiryMigration = readFileSync("supabase/migrations/20261207112844_flame_chick_rider_offer_expiry_60_seconds_alignment.sql", "utf8");
const migration = [
  readFileSync("supabase/migrations/20261207093110_flame_chick_rider_web_push_v1.sql", "utf8"),
  readFileSync("supabase/migrations/20261207093144_flame_chick_rider_web_push_uuid_pattern_fix.sql", "utf8"),
  readFileSync("supabase/migrations/20261207094736_flame_chick_rider_web_push_no_outbox_cleanup.sql", "utf8"),
].join("\n");

test("Web Push permission is requested only from an explicit rider action", () => {
  const start = riderHtml.indexOf("async function toggleRiderPush()");
  const end = riderHtml.indexOf("$('refreshBtn').addEventListener", start);
  assert.ok(start >= 0 && end > start);
  const action = riderHtml.slice(start, end);
  assert.match(action, /Notification\.requestPermission\(\)/);
  assert.ok(action.indexOf("Notification.requestPermission()") < action.indexOf("const permission=await permissionPromise"));
  const boot = riderHtml.slice(riderHtml.indexOf("(async()=>{", end));
  assert.doesNotMatch(boot, /Notification\.requestPermission\(\)/);
});

test("Rider uses the existing service worker and a per-device browser subscription", () => {
  assert.match(riderHtml, /navigator\.serviceWorker\.register\('\.\/sw\.js'/);
  assert.match(riderHtml, /registration\.pushManager\.subscribe/);
  assert.match(riderHtml, /userVisibleOnly:true/);
  assert.match(riderHtml, /applicationServerKey:riderPushApplicationKey/);
  assert.match(riderHtml, /subscription\.toJSON\(\)/);
  assert.match(riderHtml, /riderPushLocalEnabled/);
  assert.match(riderHtml, /riderPushNeedsHomeScreen/);
  assert.match(riderHtml, /addEventListener\('click',toggleRiderPush\)/);
});

test("Rider unsubscribes server registration and browser subscription on disable/sign-out", () => {
  assert.match(riderHtml, /action:'push_unsubscribe',endpoint:current\.endpoint/);
  assert.match(riderHtml, /await current\.unsubscribe\(\)/);
  assert.match(riderHtml, /action:'push_unsubscribe',endpoint:subscription\.endpoint/);
  assert.match(riderHtml, /await subscription\.unsubscribe\(\)/);
});

test("Delivery API uses pinned, dependency-free Web Push with standard VAPID encryption", () => {
  assert.match(deliveryApi, /jsr:@daaku\/webpush@0\.2\.0/);
  assert.match(deliveryApi, /vapidPublicKey\(privateKey\)/);
  assert.match(deliveryApi, /sendWebPush\(/);
  assert.match(deliveryApi, /aes|AES-GCM/);
  assert.match(deliveryApi, /FLAME_CHICK_PUSH_VAPID_PRIVATE_KEY/);
  assert.match(deliveryApi, /FLAME_CHICK_PUSH_VAPID_SUBJECT/);
  assert.match(deliveryApi, /FLAME_CHICK_PUSH_ENCRYPTION_KEY/);
});

test("Subscription persistence stores only hashed/encrypted endpoint and key material", () => {
  assert.match(deliveryApi, /crypto\.subtle\.digest\("SHA-256"/);
  assert.match(deliveryApi, /crypto\.subtle\.encrypt\(/);
  assert.match(deliveryApi, /crypto\.subtle\.decrypt\(/);
  const start = deliveryApi.indexOf("async function saveRiderPushSubscription");
  const end = deliveryApi.indexOf("async function deactivateRiderPushSubscription", start);
  assert.ok(start >= 0 && end > start);
  const save = deliveryApi.slice(start, end);
  assert.match(save, /endpoint_hash:/);
  assert.match(save, /endpoint_ciphertext:/);
  assert.match(save, /p256dh_ciphertext:/);
  assert.match(save, /auth_ciphertext:/);
  assert.doesNotMatch(save, /\n\s*endpoint:/);
  assert.doesNotMatch(save, /\n\s*p256dh:/);
  assert.doesNotMatch(save, /\n\s*auth:/);
});

test("Push configuration requires an active Rider and returns only the public VAPID key", () => {
  const start = deliveryApi.indexOf('if (view === "push-config")');
  const end = deliveryApi.indexOf('if (view !== "dispatch")', start);
  assert.ok(start >= 0 && end > start);
  const route = deliveryApi.slice(start, end);
  assert.match(route, /isActiveRider\(user\.id, token, apiKey\)/);
  assert.match(route, /vapid_public_key:settings\.publicKey/);
  assert.doesNotMatch(route, /privateKey/);
});

test("Push subscription actions are rider-scoped and validate endpoints before writes", () => {
  const start = deliveryApi.indexOf('if (action === "push_subscribe" || action === "push_unsubscribe")');
  const end = deliveryApi.indexOf('const allowed = new Set', start);
  assert.ok(start >= 0 && end > start);
  const route = deliveryApi.slice(start, end);
  assert.match(route, /isActiveRider\(user\.id, token, apiKey\)/);
  assert.match(route, /isAllowedPushEndpoint/);
  assert.match(route, /saveRiderPushSubscription\(/);
  assert.match(route, /deactivateRiderPushSubscription\(/);
});

test("Only actionable, unexpired offers are claimed and delivered through the existing API invocation", () => {
  assert.match(deliveryApi, /flame_chick_claim_rider_push_outbox/);
  assert.match(deliveryApi, /flame_chick_finish_rider_push_outbox/);
  assert.match(deliveryApi, /EdgeRuntime\?\.waitUntil|runtime\.waitUntil\(task\)/);
  assert.match(deliveryApi, /offer_id: offerId/);
  assert.match(deliveryApi, /ttl: pushTtlSeconds/);
  assert.match(deliveryApi, /remainingTtlSeconds/);
  assert.match(deliveryApi, /OFFER_EXPIRED_BEFORE_SEND/);
  assert.match(deliveryApi, /statusCode === 404 \|\| statusCode === 410/);
  assert.match(deliveryApi, /retryDepth < 2/);
  assert.match(deliveryApi, /temporaryFailure && row\.attempts < 5/);
  assert.match(deliveryApi, /Fan-out is complete only when every active device/);
  assert.doesNotMatch(deliveryApi, /flame-chick-notification-api/);
});

test("Outbox RPCs are server-only and skip expired or resolved offers", () => {
  assert.match(migration, /GRANT INSERT, UPDATE ON TABLE public\.rider_push_subscriptions TO service_role/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.flame_chick_claim_rider_push_outbox/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.flame_chick_finish_rider_push_outbox/);
  assert.match(migration, /SECURITY DEFINER/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.flame_chick_claim_rider_push_outbox\(integer\) FROM PUBLIC/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.flame_chick_claim_rider_push_outbox\(integer\) TO service_role/);
  assert.match(migration, /FOR UPDATE OF queued SKIP LOCKED/);
  assert.match(migration, /offer\.status='offered'/);
  assert.match(migration, /offer\.expires_at>v_now/);
  assert.match(migration, /task\.status='offering'/);
  assert.match(migration, /customer_order\.status='ready'/);
  assert.match(migration, /p_status IS NULL/);
  assert.match(migration, /\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[1-8\]\[0-9a-f\]\{3\}-\[89ab\]\[0-9a-f\]\{3\}-\[0-9a-f\]\{12\}/);
  assert.match(migration, /20261207093144/);
  const finalMigration = readFileSync("supabase/migrations/20261207094736_flame_chick_rider_web_push_no_outbox_cleanup.sql", "utf8");
  assert.equal(finalMigration.includes("last_error_code='OFFER_NOT_ACTIVE'"), false);
  assert.equal(finalMigration.includes("SET status='dead_letter'"), false);
  assert.match(finalMigration, /flame_chick_claim_rider_push_outbox/);
});

test("Service worker receives minimal offer payloads and opens the Rider portal on click", () => {
  assert.match(serviceWorker, /addEventListener\('push'/);
  assert.match(serviceWorker, /showNotification\(title, options\)/);
  assert.match(serviceWorker, /addEventListener\('notificationclick'/);
  assert.match(serviceWorker, /clients\.openWindow\(target\)/);
  assert.match(serviceWorker, /offer_id/);
  assert.match(serviceWorker, /const target = APP_SCOPE/);
  assert.equal(serviceWorker.includes("payload.url"), false);
  assert.match(serviceWorker, /if \(!offerId\) return/);
});



test("Delivery API preserves safe RPC domain messages and hides raw transport errors", () => {
  const start = deliveryApi.indexOf("async function callDeliveryRpc(");
  const end = deliveryApi.indexOf("\n\nasync function callServiceRpc(", start);
  assert.ok(start >= 0 && end > start, "Delivery RPC wrapper must exist");
  const rpc = deliveryApi.slice(start, end);
  assert.match(rpc, /const messageCode = message\.match/);
  assert.match(rpc, /isObject\(data\) && data\.ok === false \? message : ""/);
  assert.match(rpc, /message: safeMessage \|\| "The delivery action could not be completed\."/);
  assert.doesNotMatch(rpc, /message\.split\(":".*slice\(1\)/);
});


test("Delivery API sync refreshes Rider presence and returns the rider snapshot in one action", () => {
  const start = deliveryApi.indexOf('if (action === "sync")');
  const end = deliveryApi.indexOf('if (action === "presence")', start);
  assert.ok(start >= 0 && end > start, "Authenticated Rider sync action must exist");
  const route = deliveryApi.slice(start, end);
  assert.match(route, /isActiveRider\(user\.id, token, apiKey\)/);
  assert.match(route, /setRiderPresence\(user\.id, riderScope\.branchId, online, false\)/);
  assert.match(route, /view:"rider"/);
  assert.match(route, /data:tasksResult\.data/);
  assert.match(route, /offers:offersResult\.data/);
  assert.match(route, /last_seen_at:presence\.last_seen_at/);
});


test("POS rider picker freshness allows the normal five-minute heartbeat cadence", () => {
  assert.ok(posHtml.includes("const fresh=Number.isFinite(seen)&&(now-seen)>=-15000&&(now-seen)<=480000"));
});


test("Rider offer expiry remains exactly 60 seconds and matches the live deadline constraint", () => {
  const start = deliveryCommandsMigration.indexOf("CREATE OR REPLACE FUNCTION public.flame_chick_manage_delivery");
  const end = deliveryCommandsMigration.indexOf("$function$;", start);
  assert.ok(start >= 0 && end > start, "Canonical delivery command function must exist");
  const canonicalFunction = deliveryCommandsMigration.slice(start, end);
  assert.equal([...canonicalFunction.matchAll(/v_now\+interval '60 seconds'/g)].length, 2);

  assert.match(offerExpiryMigration, /pg_catalog\.pg_get_functiondef/);
  assert.match(offerExpiryMigration, /old_offer_ttl constant text := \$old\$v_now\+interval '3 minutes'\$old\$/);
  assert.match(offerExpiryMigration, /new_offer_ttl constant text := \$new\$v_now\+interval '60 seconds'\$new\$/);
  assert.match(offerExpiryMigration, /IF old_occurrences = 2 AND new_occurrences = 0 THEN/);
  assert.match(offerExpiryMigration, /ELSIF old_occurrences = 0 AND new_occurrences = 2 THEN/);
  assert.match(offerExpiryMigration, /Unexpected Rider offer TTL definition/);
  assert.doesNotMatch(offerExpiryMigration, /ALTER TABLE public\.delivery_task_offers/);
});
