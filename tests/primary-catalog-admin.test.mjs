import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const primary = require("../apps/flame-chick-admin/primary-catalog-admin.js");
const source = readFileSync("apps/flame-chick-admin/primary-catalog-admin.js", "utf8");
const app = readFileSync("apps/flame-chick-admin/app.js", "utf8");
const html = readFileSync("apps/flame-chick-admin/index.html", "utf8");

const id = "11111111-1111-4111-8111-111111111111";
const variantId = "22222222-2222-4222-8222-222222222222";

test("primary catalog module is separate from the Catalog V3 Draft module", () => {
  assert.equal(typeof primary.createWorkspace, "function");
  assert.equal(primary.READ.subcategories, "catalog_subcategories_list");
  assert.equal(primary.WRITE.subcategory, "catalog_subcategory_upsert");
  assert.doesNotMatch(source, /importPublishedMenuDraft|data-action="import-menu"/);
  assert.doesNotMatch(source, /FlameChickAdminCatalogV3/);
  assert.match(source, /FlameChickAdminPrimaryCatalog/);
  assert.match(html, /id="page-catalog-v3"/);
  assert.match(html, /src="catalog-v3-admin\.js"/);
});

test("product draft keeps its parent/subcategory link and bilingual content", () => {
  const product = primary.normalizeProductDraft({
    id,
    category_id: id,
    subcategory_id: variantId,
    name_en: "The Smash",
    name_ur: "اسمیش",
    description_en: "Beef patty with marrow butter.",
    description_ur: "اردو تفصیل",
    variants: [{
      id: variantId,
      size_key: "SINGLE",
      size_label: "Single Patty",
      variant_kind: "standard",
      price: "799",
      pack_quantity: "",
      pack_unit: "",
      is_standalone_sellable: true,
      is_active: true,
      is_available: true
    }]
  });
  assert.equal(product.category_id, id);
  assert.equal(product.subcategory_id, variantId);
  assert.equal(product.name_ur, "اسمیش");
  assert.equal(product.description_ur, "اردو تفصیل");
  assert.equal(product.variants[0].price, 799);
});

test("deal-only variants may remain NULL-priced, while standalone variants require a price", () => {
  const shared = {
    category_id: id,
    name_en: "Fries",
    variants: [{
      size_key: "DEAL_PORTION",
      size_label: "Included portion",
      variant_kind: "portion",
      price: "",
      pack_quantity: "",
      pack_unit: "",
      is_standalone_sellable: false
    }]
  };
  const dealOnly = primary.normalizeProductDraft(shared);
  assert.equal(dealOnly.variants[0].price, null);
  assert.equal(dealOnly.variants[0].is_standalone_sellable, false);
  assert.throws(() => primary.normalizeProductDraft({
    ...shared,
    variants: [{ ...shared.variants[0], is_standalone_sellable: true }]
  }), /price is required/i);
});

test("fixed deal groups accept one exact linked variant and reject multi-choice Burger groups", () => {
  const fixed = primary.buildFixedComponentGroups([{
    display_name: "Burger",
    quantity: 3,
    allow_repeat_option: true,
    max_units_per_option: 3,
    options: [{ product_variant_id: variantId }]
  }]);
  assert.equal(fixed.groups[0].options.length, 1);
  assert.equal(fixed.groups[0].min_units, 3);
  assert.equal(fixed.groups[0].max_units, 3);
  assert.throws(() => primary.buildFixedComponentGroups([{
    display_name: "Burger",
    quantity: 3,
    allow_repeat_option: true,
    max_units_per_option: 3,
    options: [
      { product_variant_id: variantId },
      { product_variant_id: id }
    ]
  }]), /exactly one fixed product-variant choice/i);
});

test("deal variant options are mapped as INCLUDED with zero surcharge", () => {
  const detail = {
    component_groups: [{
      group: {
        id,
        name_en: "Classic Nuggets",
        min_units: 6,
        max_units: 6,
        allow_repeat_option: true,
        max_units_per_option: 6,
        is_active: true
      },
      options: [{
        id: variantId,
        product_variant_id: variantId,
        is_active: true
      }]
    }],
    variants: [{
      variant: { id: id, pricing_mode: "FIXED_BUNDLE", base_price: 399 },
      allowed_options: []
    }]
  };
  const mapped = primary.buildIncludedMappings(detail);
  assert.equal(mapped.deal_variant_id, id);
  assert.equal(mapped.options.length, 1);
  assert.equal(mapped.options[0].pricing_treatment, "INCLUDED");
  assert.equal(mapped.options[0].unit_surcharge, 0);
  assert.equal(mapped.options[0].max_quantity_per_deal, 6);
});

test("primary media editor is explicitly read-only until Storage acceptance", () => {
  const start = source.indexOf("function mediaEditor(");
  const end = source.indexOf("function currentMediaRecord(", start);
  assert.ok(start >= 0 && end > start);
  const editor = source.slice(start, end);
  assert.match(editor, /Image upload, replacement, restore and removal are locked/);
  assert.doesNotMatch(editor, /data-media-upload|data-media-action/);
});

test("main Menu, Categories and Deals tabs route to the primary catalog editor", () => {
  assert.match(app, /\["menu","categories","deals"\]\.includes\(p\)\)openPrimaryCatalog\(p\)/);
  assert.match(app, /const pageId=\["menu","categories","deals"\]\.includes\(p\)\?"menu":p/);
  assert.match(app, /if\(p==="catalog-v3"\)openCatalogV3\(\)/);
  assert.match(app, /openPrimaryCatalog\(page\)/);
});

test("primary editor contains no direct PostgREST table CRUD or publication actions", () => {
  assert.doesNotMatch(source, /\bdb\s*\(/);
  assert.doesNotMatch(source, /catalog_publish|catalog_rollback|publish_current|rollback_current/);
  assert.match(source, /request\(action,payload,true\)/);
  assert.match(app, /expected_revision:S\.catalogV3Revision/);
  assert.match(app, /request_id:window\.FlameChickAdminConnection\.createUuid\(\)/);
  assert.match(app, /pendingCatalogStore\.write\(record\)/);
});

test("Admin boot does not require removed legacy catalog form controls", () => {
  const start = app.indexOf("function wire()");
  const end = app.indexOf("\nasync function init()", start);
  assert.ok(start >= 0 && end > start);
  const wire = app.slice(start, end);
  for (const id of ["productSearch", "productCategoryFilter", "productStateFilter", "addProductButton", "addCategoryButton", "addSubcategoryButton", "addDealButton"]) {
    assert.match(wire, new RegExp("const " + id + "=\\$\\(\"" + id + "\"\\);if\\(" + id + "\\)"));
  }
});

test("changing primary catalog sections preserves an open unsaved editor", () => {
  assert.match(source, /if\(page===s\.page\)return false/);
  assert.match(source, /if\(s\.editor\)throw Error\('Save or close the current catalog editor before switching sections/);
  assert.match(app, /const changed=S\.primaryCatalogWorkspace\.showPage\(root,page\);\s*if\(changed\)await S\.primaryCatalogWorkspace\.refresh\(\)/);
});
