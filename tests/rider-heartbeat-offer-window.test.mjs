import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const read = path => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Rider uses a five-minute authenticated combined sync and keeps 30-second Realtime fallback", () => {
  const rider = read("apps/flame-chick-rider/index.html");
  const api = read("supabase/functions/flame-chick-delivery-api/index.ts");

  assert.match(rider, /riderSyncTimer=setInterval\(\(\)=>syncRiderState\(false\),300000\)/);
  assert.doesNotMatch(rider, /riderSyncTimer=setInterval\(\(\)=>syncRiderState\(false\),120000\)/);
  assert.match(rider, /riderRealtimeFallbackTimer=setInterval\(\(\)=>\{/);
  assert.match(rider, /\},30000\)/);
  assert.match(rider, /action:'sync',online:riderWantsOnline/);

  // One authenticated sync still reconciles presence and returns this Rider's
  // branch-scoped jobs/offers in the same response.
  assert.match(api, /if \(action === "sync"\)/);
  assert.match(api, /setRiderPresence\(user\.id, riderScope\.branchId, online, false\)/);
  assert.match(api, /readRiderState\(user\.id, riderScope\.branchId\)/);
  assert.match(api, /delivery_tasks\?" \+ query\.toString\(\)/);
  assert.match(api, /delivery_task_offers\?" \+ offersQuery\.toString\(\)/);
  assert.match(api, /The server command retains the three-minute offer deadline\./);
});

test("Database migration extends only Rider stale-presence guards and offer expiry to the requested windows", () => {
  const migration = read("supabase/migrations/20261129163000_flame_chick_rider_heartbeat_offer_window_v1.sql");
  const fixture = read("supabase/tests/flame_chick_delivery_commands_v1.sql");

  assert.match(migration, /last_seen_at<v_now-interval '10 minutes'/);
  assert.equal((migration.match(/last_seen_at<v_now-interval '10 minutes'/g) || []).length, 2);
  assert.doesNotMatch(migration, /last_seen_at<v_now-interval '4 minutes'/);

  assert.match(migration, /v_now,v_now\+interval '3 minutes'/);
  assert.match(migration, /'expires_at',v_now\+interval '3 minutes'/);
  assert.match(migration, /This offer expired after 3 minutes/);
  assert.match(migration, /No response within 3 minutes/);
  assert.doesNotMatch(migration, /No response within 60 seconds|This offer expired after 60 seconds/);

  assert.match(fixture, /RIDER_OFFER_WINDOW_MUST_BE_THREE_MINUTES/);
  assert.match(fixture, /expires_at-offered_at[\s\S]{0,100}interval '3 minutes'/);
  assert.match(fixture, /EXACT_EXPIRY_BOUNDARY_FAILED/);
});

test("Migration preserves hardened transactional RPC ownership and service-only access", () => {
  const migration = read("supabase/migrations/20261129163000_flame_chick_rider_heartbeat_offer_window_v1.sql");

  for (const signature of [
    "ALTER FUNCTION app_private.flame_chick_respond_delivery_offer(uuid,uuid,text,text,uuid) OWNER TO postgres;",
    "ALTER FUNCTION public.flame_chick_manage_delivery(jsonb) OWNER TO postgres;",
    "ALTER FUNCTION public.flame_chick_expire_delivery_offers(uuid,integer) OWNER TO postgres;",
  ]) assert.ok(migration.includes(signature), signature);

  assert.match(migration, /REVOKE ALL ON FUNCTION public\.flame_chick_manage_delivery\(jsonb\)[\s\S]*?FROM PUBLIC,anon,authenticated,service_role/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.flame_chick_manage_delivery\(jsonb\) TO service_role/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.flame_chick_expire_delivery_offers\(uuid,integer\) TO service_role/);
  assert.match(migration, /strpos\(v_respond, 'interval ''10 minutes'''\)/);
  assert.match(migration, /strpos\(v_manage, 'interval ''10 minutes'''\)/);
  assert.match(migration, /FLAME_CHICK_RIDER_DELIVERY_FUNCTION_GRANTS_INVALID/);
  assert.match(migration, /NOTIFY pgrst,'reload schema'/);
});

test("Offer creation, acceptance and expiry use the database as the authority, not the client countdown", () => {
  const migration = read("supabase/migrations/20261129163000_flame_chick_rider_heartbeat_offer_window_v1.sql");
  const rider = read("apps/flame-chick-rider/index.html");

  assert.match(migration, /IF v_now>=v_offer\.expires_at THEN/);
  assert.match(migration, /AND o\.expires_at<=app_private\.flame_chick_delivery_clock_now\(\)/);
  assert.match(migration, /FOR UPDATE OF t SKIP LOCKED/);
  assert.match(rider, /const expires=Date\.parse\(offer\.expires_at\|\|''\)/);
  assert.match(rider, /el\.textContent=left>0\?left\+'s':'Checking'/);
});


test("POS rider dispatch matches the server's freshness and offer windows", () => {
  const pos = read("apps/flame-chick-pos/index.html");
  assert.match(pos, /\(now-seen\)<=600000/);
  assert.doesNotMatch(pos, /\(now-seen\)<=240000/);
  assert.match(pos, /No response within 3 minutes/);
  assert.match(pos, /waiting up to 3 minutes/);
  assert.match(pos, /has 3 minutes to accept/);
  assert.doesNotMatch(pos, /60 seconds to accept|waiting up to 60 seconds|No response within 60 seconds/);
});


test("Delivery API exposes only approved business errors and never forwards raw SQL failures", () => {
  const api = read("supabase/functions/flame-chick-delivery-api/index.ts");
  assert.match(api, /PUBLIC_DELIVERY_ERROR_CODES\.has\(code\) \? code : "DELIVERY_API_ERROR"/);
  assert.match(api, /PUBLIC_DELIVERY_ERROR_CODES\.has\(code\) \? message : "The delivery action could not be completed\."/);
  assert.match(api, /"RIDER_NOT_AVAILABLE"/);
  assert.match(api, /"DELIVERY_NOT_AWAITING_ASSIGNMENT"/);
  assert.doesNotMatch(api, /code: err\.code,\s*message: err\.message/);
});
