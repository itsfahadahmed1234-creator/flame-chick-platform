import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const root = "apps/flame-chick-website/";
const html = readFileSync(root + "admin-draft-preview.html", "utf8");
const source = readFileSync(root + "js/admin-draft-preview.js", "utf8");
const config = readFileSync(root + "js/config.js", "utf8");

test("Admin draft preview is a separate private noindex page", () => {
  assert.match(html, /name="robots" content="noindex,nofollow,noarchive"/);
  assert.match(html, /Unpublished catalog/);
  assert.match(html, /Customers continue to see the currently published menu/);
  assert.match(html, /admin-draft-preview\.js/);
  assert.match(html, /admin-draft-preview\.css/);
  assert.match(html, /id="login-form"/);
  assert.match(html, /id="preview-panel"/);
});

test("preview uses the current customer Website Supabase configuration only", () => {
  assert.match(source, /window\.FLAME_CHICK_CONFIG/);
  assert.match(source, /\/auth\/v1\/token\?grant_type=password/);
  assert.match(source, /\/auth\/v1\/token\?grant_type=refresh_token/);
  assert.match(source, /\/functions\/v1\/flame-chick-staff-admin/);
  assert.match(config, /supabaseUrl:\s*'https:\/\//);
  assert.match(config, /publishableKey:\s*'sb_publishable_/);
});

test("preview keeps access and refresh tokens in memory and supports logout", () => {
  assert.match(source, /accessToken:\s*null/);
  assert.match(source, /refreshToken:\s*null/);
  assert.match(source, /state\.accessToken\s*=\s*data\.access_token/);
  assert.match(source, /state\.refreshToken\s*=\s*data\.refresh_token/);
  assert.match(source, /auth\/v1\/logout/);
  assert.doesNotMatch(source, /localStorage|sessionStorage|document\.cookie/);
  assert.doesNotMatch(source, /access_token.*location|refresh_token.*location/);
});

test("preview requests only finite catalog reads and never calls save, publish, quote or order commands", () => {
  const requiredReads = [
    "catalog_categories_list",
    "catalog_subcategories_list",
    "catalog_products_list",
    "catalog_modifier_groups_list",
    "catalog_deal_collections_list",
    "catalog_schedule_sets_list",
    "catalog_drink_options_list",
    "catalog_deals_list",
    "catalog_modifier_assignments_read",
    "catalog_product_branch_availability_read",
    "catalog_product_schedule_assignment_read",
    "catalog_schedule_detail_read",
    "catalog_deal_detail_read"
  ];
  for (const action of requiredReads) assert.ok(source.includes("'" + action + "'"), action);
  for (const forbidden of [
    "catalog_product_upsert",
    "catalog_category_upsert",
    "catalog_deal_upsert",
    "catalog_schedule_set_upsert",
    "catalog_publish",
    "catalog_rollback",
    "place_website_order",
    "create_order",
    "quote_order"
  ]) assert.equal(source.includes(forbidden), false, forbidden);
  assert.doesNotMatch(html, /website-order-v3\.js|preview-checkout-guard\.js|orderApiBase/);
  assert.doesNotMatch(source, /orderApiBase|flame-chick-order-api|cart|checkout|place order/i);
});

test("Website sends only the single catalog_preview action with a closed resource map", () => {
  assert.match(source, /PREVIEW_RESOURCES = Object\.freeze/);
  assert.match(source, /Object\.assign\(\{ action: 'catalog_preview', resource: resource \}/);
  assert.match(source, /if \(!resource\) throw new Error/);
  assert.doesNotMatch(source, /body = Object\.assign\(\{ action: action \}/);
  for (const resource of [
    "categories", "subcategories", "products", "modifier_groups", "deal_collections",
    "schedule_sets", "drink_options", "deals", "product_modifiers",
    "product_branch_availability", "product_schedule_assignments", "schedule_detail", "deal_detail"
  ]) assert.ok(source.includes("'" + resource + "'"), resource);
});

test("preview verifies a consistent Admin draft revision across bounded paginated reads", () => {
  assert.match(source, /readAllPages/);
  assert.match(source, /draft_revision/);
  assert.match(source, /draft changed while it was loading/i);
  assert.match(source, /items\.length > 1200/);
  assert.match(source, /pages > 30/);
  assert.match(source, /Refresh draft/);
});

test("preview displays actual Admin product, variant, drink, category and deal values", () => {
  for (const field of [
    "name_en", "name_ur", "description_en", "description_ur", "category_id",
    "subcategory_id", "product_kind", "size_label", "price", "is_active",
    "is_available", "image_current_path", "volume_ml", "display_name",
    "collection_name", "active_variant_count", "component_groups"
  ]) assert.ok(source.includes(field), field);
  assert.match(source, /variant\.price/);
  assert.match(source, /imageUrl\(product\.image_current_path\)/);
  assert.match(source, /PRODUCT · UNPUBLISHED DRAFT/);
  assert.match(source, /DEAL · UNPUBLISHED DRAFT/);
});

test("preview image URLs are restricted to the configured Flame Chick public media bucket", () => {
  assert.match(source, /storage\/v1\/object\/public\/flame-chick-media/);
  assert.match(source, /base !== expected/);
  assert.match(source, /path\.includes\('\.\.'\)/);
});

test("preview detail dialogs read modifiers, branch overrides, bundle contents and schedule windows", () => {
  assert.match(source, /catalog_modifier_assignments_read/);
  assert.match(source, /catalog_product_branch_availability_read/);
  assert.match(source, /catalog_product_schedule_assignment_read/);
  assert.match(source, /catalog_deal_detail_read/);
  assert.match(source, /catalog_schedule_detail_read/);
  assert.match(source, /scheduleWindowNode/);
});
