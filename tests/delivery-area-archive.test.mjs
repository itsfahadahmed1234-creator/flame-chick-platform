import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const app = readFileSync("apps/flame-chick-admin/app.js", "utf8");
const html = readFileSync("apps/flame-chick-admin/index.html", "utf8");
const migration = readFileSync("supabase/migrations/20261209135000_flame_chick_delivery_area_archive_v1.sql", "utf8");
const baseMigration = readFileSync("supabase/migrations/20261124142950_flame_chick_delivery_configuration_admin_v1.sql", "utf8");
const orderApi = readFileSync("supabase/functions/flame-chick-order-api/index.ts", "utf8");

test("delivery-area archive state is additive, defaults legacy areas to visible, and never hard-deletes rows", () => {
  assert.match(migration, /ALTER TABLE public\.delivery_areas[\s\S]*ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false/i);
  assert.match(migration, /is_archived boolean NOT NULL DEFAULT false/);
  assert.doesNotMatch(migration, /DELETE\s+FROM\s+public\.delivery_areas/i);
  assert.doesNotMatch(migration, /DROP TABLE\s+public\.delivery_areas/i);
  assert.match(baseMigration, /public\.delivery_areas/);
});

test("archive and restore stay inside the existing authenticated restaurant-wide Admin/Owner command", () => {
  assert.match(migration, /v_actor uuid := auth\.uid\(\)/);
  assert.match(migration, /ur\.role_key IN \('admin','owner'\)/);
  assert.match(migration, /IF v_actor_role IS NULL THEN[\s\S]*DELIVERY_CONFIG_ADMIN_REQUIRED/);
  assert.match(migration, /v_action NOT IN \('list','area_upsert','default_fee_set','area_archive_set'\)/);
  assert.match(migration, /v_action='area_archive_set'[\s\S]*ARRAY\['branch_id','area_id','is_archived'\]/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.flame_chick_delivery_configuration_command\(text,jsonb\)[\s\S]*TO authenticated/);
});

test("archive changes only the archive flag and preserves active/deactivated state for restoration", () => {
  const start = migration.indexOf("IF v_action='area_archive_set' THEN");
  const end = migration.indexOf("IF v_action='list' THEN", start);
  assert.ok(start >= 0 && end > start);
  const block = migration.slice(start, end);
  assert.match(block, /SET is_archived=v_is_archived,updated_by=v_actor/);
  assert.doesNotMatch(block, /SET[^;]*is_active\s*=/i);
  assert.match(block, /'is_archived',v_area\.is_archived[\s\S]*'is_active',v_area\.is_active/);
  assert.match(migration, /'is_archived',a\.is_archived/);
});

test("Admin keeps deactivated areas visible in their own section and deleted areas behind a disclosure button", () => {
  assert.match(app, /const active=S\.areas\.filter\(a=>a\.is_archived!==true&&a\.is_active===true\)/);
  assert.match(app, /const deactivated=S\.areas\.filter\(a=>a\.is_archived!==true&&a\.is_active!==true\)/);
  assert.match(app, /const deleted=S\.areas\.filter\(a=>a\.is_archived===true\)/);
  assert.match(html, /id="deactivatedAreasSection"/);
  assert.match(html, /id="deactivatedAreasList"/);
  assert.match(html, /id="toggleDeletedAreas"/);
  assert.match(html, /id="deletedAreasPanel"[^>]*hidden/);
  assert.match(app, /data-deactivate-area=/);
  assert.match(app, /data-reactivate-area=/);
  assert.match(app, /data-area-archive=/);
  assert.match(app, /data-area-restore=/);
});

test("archive actions use the protected RPC; temporary deactivation only updates is_active", () => {
  assert.match(app, /deliveryConfigCommand\("area_archive_set",\{branch_id:S\.branch\.id,area_id:area\.id,is_archived:archived\}\)/);
  assert.match(app, /deliveryConfigCommand\("area_upsert",\{branch_id:S\.branch\.id,area_id:area\.id[\s\S]*is_active:nextActive\}\)/);
  assert.match(app, /Temporarily deactivate/);
  assert.match(app, /reversible archive, not permanent deletion/);
});

test("customer checkout explicitly excludes archived areas in addition to inactive areas", () => {
  assert.match(orderApi, /query\.set\("is_active","eq\.true"\);\s*query\.set\("is_archived","eq\.false"\);/);
});
