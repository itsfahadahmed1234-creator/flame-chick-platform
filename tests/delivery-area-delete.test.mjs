import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const app = readFileSync("apps/flame-chick-admin/app.js", "utf8");
const migration = readFileSync("supabase/migrations/20261209120300_flame_chick_delivery_area_delete_v1.sql", "utf8");
const baseMigration = readFileSync("supabase/migrations/20261124142950_flame_chick_delivery_configuration_admin_v1.sql", "utf8");

test("delivery-area delete remains inside the existing authenticated Admin/Owner command", () => {
  assert.match(migration, /v_actor uuid := auth\.uid\(\)/);
  assert.match(migration, /ur\.role_key IN \('admin','owner'\)/);
  assert.match(migration, /IF v_actor_role IS NULL THEN[\s\S]*DELIVERY_CONFIG_ADMIN_REQUIRED/);
  assert.match(migration, /v_action NOT IN \('list','area_upsert','default_fee_set','area_delete'\)/);
  assert.match(migration, /v_action='area_delete'[\s\S]*ARRAY\['branch_id','area_id'\]/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.flame_chick_delivery_configuration_command\(text,jsonb\)[\s\S]*TO authenticated/);
});

test("delete locks the exact area before checking order history and removing it", () => {
  const start = migration.indexOf("IF v_action='area_delete' THEN");
  const end = migration.indexOf("IF v_action='list' THEN", start);
  assert.ok(start >= 0 && end > start);
  const block = migration.slice(start, end);
  const lock = block.indexOf("FOR UPDATE");
  const references = block.indexOf("FROM public.orders o");
  const guard = block.indexOf("IF v_linked_orders>0");
  const remove = block.indexOf("DELETE FROM public.delivery_areas");
  assert.ok(lock >= 0 && lock < references);
  assert.ok(references < guard && guard < remove);
  assert.match(block, /a\.id=v_area_id[\s\S]*a\.restaurant_id=v_restaurant_id[\s\S]*a\.branch_id=v_branch_id/);
  assert.match(block, /o\.restaurant_id=v_restaurant_id[\s\S]*o\.branch_id=v_branch_id[\s\S]*o\.delivery_area_id=v_area_id/);
  assert.match(block, /RAISE EXCEPTION 'DELIVERY_CONFIG_AREA_IN_USE' USING ERRCODE='23503'/);
  assert.match(block, /'deleted_area_id',v_area\.id/);
});

test("migration preserves the pre-existing Orders RESTRICT foreign-key design", () => {
  assert.match(baseMigration, /public\.delivery_areas/);
  assert.doesNotMatch(migration, /DROP CONSTRAINT[^;]*orders_delivery_area_fkey/i);
  assert.doesNotMatch(migration, /ON DELETE CASCADE|ON DELETE SET NULL/i);
  assert.match(migration, /Orders retain a RESTRICT FK/);
});

test("Admin UI confirms delete, calls the protected RPC and refreshes the area list", () => {
  assert.match(app, /data-delete-area=/);
  assert.match(app, /querySelectorAll\("\[data-delete-area\]"\)/);
  assert.match(app, /async function deleteArea\(id,button\)/);
  assert.match(app, /window\.confirm\([\s\S]*Permanently delete/);
  assert.match(app, /deliveryConfigCommand\("area_delete",\{branch_id:S\.branch\.id,area_id:area\.id\}\)/);
  assert.match(app, /await loadDeliveryConfig\(\)/);
  assert.match(app, /DELIVERY_CONFIG_AREA_IN_USE/);
  assert.match(app, /Historical orders will remain unchanged/);
});

test("existing delivery create, edit, pause and default-fee paths remain available", () => {
  assert.match(app, /deliveryConfigCommand\("area_upsert",payload\)/);
  assert.match(app, /data-edit-area=/);
  assert.match(app, /deliveryConfigCommand\("default_fee_set"/);
  assert.match(app, /Accept deliveries here/);
});
