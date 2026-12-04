import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { buildCatalogRpcCall } from "../supabase/functions/flame-chick-staff-admin/catalog-actions.mjs";

const require = createRequire(import.meta.url);
const primary = require("../apps/flame-chick-admin/primary-catalog-admin.js");
const source = readFileSync("apps/flame-chick-admin/primary-catalog-admin.js", "utf8");
const app = readFileSync("apps/flame-chick-admin/app.js", "utf8");
const html = readFileSync("apps/flame-chick-admin/index.html", "utf8");
const catalogCss = readFileSync("apps/flame-chick-admin/primary-catalog-admin.css", "utf8");
const adminCss = readFileSync("apps/flame-chick-admin/styles.css", "utf8");
const drinkBranchMigration = readFileSync("supabase/migrations/20261130032937_flame_chick_admin_drink_branch_commands_v1.sql", "utf8");
const guidedProductMigration = readFileSync("supabase/migrations/20261201054658_flame_chick_guided_product_types_v1.sql", "utf8");
const productScheduleMigration = readFileSync("supabase/migrations/20261201054712_flame_chick_product_schedule_assignments_v1.sql", "utf8");

const id = "11111111-1111-4111-8111-111111111111";
const variantId = "22222222-2222-4222-8222-222222222222";

test("initial Website bootstrap publishes only the exact user-approved revision-122 baseline", () => {
  const baseline = primary.INITIAL_APPROVED_BASELINE;
  assert.deepEqual({
    draftRevision: baseline.draftRevision,
    currentPublicationNumber: baseline.currentPublicationNumber,
    currentDraftRevision: baseline.currentDraftRevision,
    currentPublicationId: baseline.currentPublicationId,
    currentSnapshotSha256: baseline.currentSnapshotSha256
  }, {
    draftRevision: 122,
    currentPublicationNumber: 2,
    currentDraftRevision: 92,
    currentPublicationId: "2e3d2cd4-40ba-4a97-b683-a09e3d5aea86",
    currentSnapshotSha256: "8062b1961ee2c9e7668ed4039c9d2396c0fe66a7571a2591b1146eea113913c5"
  });
  assert.match(baseline.requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const history = {
    ok: true,
    items: [{
      publicationId: baseline.currentPublicationId,
      publicationNumber: baseline.currentPublicationNumber,
      draftRevision: baseline.currentDraftRevision,
      snapshotSha256: baseline.currentSnapshotSha256,
      isCurrent: true
    }]
  };
  assert.deepEqual(primary.decideInitialBaselinePublication(history, 122), {
    kind: "publish",
    expectedRevision: 122,
    requestId: baseline.requestId
  });
  assert.equal(primary.decideInitialBaselinePublication({
    ok: true,
    items: [{ ...history.items[0], draftRevision: 122, publicationNumber: 3 }]
  }, 122).kind, "already-published");
  assert.equal(primary.decideInitialBaselinePublication(history, 123).kind, "draft-revision-changed");
  assert.equal(primary.decideInitialBaselinePublication({
    ok: true,
    items: [{ ...history.items[0], publicationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }]
  }, 122).kind, "live-publication-changed");
  assert.equal(primary.decideInitialBaselinePublication({
    ok: true,
    items: [{ ...history.items[0], snapshotSha256: "a".repeat(64) }]
  }, 122).kind, "live-publication-changed");
  assert.equal(primary.decideInitialBaselinePublication({
    ok: true,
    items: [{ ...history.items[0], draftRevision: 93 }]
  }, 122).kind, "live-publication-changed");
  assert.equal(primary.decideInitialBaselinePublication({ ok: true, items: [] }, 122).kind, "current-publication-ambiguous");
  assert.equal(primary.decideInitialBaselinePublication({
    ok: false,
    items: history.items
  }, 122).kind, "invalid-history");
});

test("approved initial publication is checked only after catalog refresh and pending image reconciliation", () => {
  assert.match(source, /publicationHistory:'catalog_publication_history'/);
  assert.match(source, /async function publishApprovedInitialBaseline\(\)/);
  const mount = source.slice(source.indexOf("mount:async(element,requestFn"), source.indexOf("showPage:"));
  assert.ok(mount.indexOf("await refresh()") < mount.indexOf("await inspectPendingMedia"));
  assert.ok(mount.indexOf("await inspectPendingMedia") < mount.indexOf("await publishApprovedInitialBaseline()"));
  assert.match(source, /expectedRevision:decision\.expectedRevision/);
  assert.match(source, /requestId:decision\.requestId/);
  assert.ok(source.includes("if(s.pendingMedia||(mediaRecoveryStore&&mediaRecoveryStore.read())||(getPendingMutation&&getPendingMutation()))"));
});

test("primary catalog accepts the Menu navigation alias and normalizes it to Products", () => {
  assert.equal(primary.normalizePrimaryCatalogSection("menu"), "products");
  assert.equal(primary.normalizePrimaryCatalogSection("products"), "products");
  assert.equal(primary.normalizePrimaryCatalogSection("categories"), "categories");
  assert.equal(primary.normalizePrimaryCatalogSection("deals"), "deals");
  assert.equal(primary.normalizePrimaryCatalogSection("modifiers"), "modifiers");
  assert.equal(primary.normalizePrimaryCatalogSection("drinks"), null);
  assert.equal(primary.normalizePrimaryCatalogSection("catalog-v3"), null);
});

test("primary catalog editors render in a centered accessible popup rather than inline below content", () => {
  assert.match(source, /fcv3-editor-overlay/);
  assert.match(source, /role="dialog" aria-modal="true" aria-labelledby="fcv3-editor-title"/);
  assert.match(source, /fcv3-editor-modal/);
});

test("all Admin popups use opaque backgrounds and bounded scrollable surfaces", () => {
  assert.ok(catalogCss.includes("--surface:#ffffff"));
  assert.ok(catalogCss.includes("z-index:10000"));
  assert.ok(catalogCss.includes("width:min(960px"));
  assert.ok(catalogCss.includes("background:#fff"));
  assert.ok(adminCss.includes(".editor-dialog{border:0;border-radius:18px;padding:0;width:min(720px"));
  assert.ok(adminCss.includes("background:#fff;color:var(--ink)"));
  assert.ok(html.includes('<dialog id="editorDialog" class="editor-dialog">'));
  assert.ok(html.includes('<dialog id="staffDialog" class="editor-dialog staff-dialog">'));
});

test("Burger choice UI is available only for Burger groups and does not enable surcharge or discount modes", () => {
  assert.match(source, /data-action="component-choice-add"/);
  assert.match(source, /data-action="component-choice-remove"/);
  assert.match(source, /Customers choose from these approved Chicken Burgers/);
  assert.match(source, /pricing_treatment:'INCLUDED',unit_surcharge:0/);
  assert.match(source, /Only Burger groups may contain customer-selectable choices/);
  assert.doesNotMatch(source, /multiple selectable choices\. The fixed-composition primary editor will not rewrite it/);
  assert.match(source, /Variable-priced deal/);
  assert.match(source, /Paid upgrades and prices that change with selections remain disabled/);
});

test("each completed catalog Save publishes one immutable snapshot at the exact final write revision", () => {
  assert.match(source, /mutationCount:0,lastMutationRevision:null/);
  assert.match(source, /async function write\(action,payload,requestOptions=\{\}\)\{s\.lastMutationRevision=null;const r=await request\(action,payload,true,requestOptions\)/);
  assert.match(source, /s\.lastMutationRevision=r\.draft_revision/);
  assert.ok(source.includes("const expectedRevision=Number.isSafeInteger(options.expectedRevision)?options.expectedRevision:s.lastMutationRevision;"));
  assert.match(source, /const mutationCountBefore=s\.mutationCount/);
  assert.match(source, /await submit\(form\);[\s\S]*if\(s\.mutationCount>mutationCountBefore\)[\s\S]*await publishLatestRevision\(\)/);
  assert.match(source, /result\.draft_revision!==expectedRevision/);
  assert.match(source, /result\.publication_number/);
  assert.match(source, /result\.snapshot_sha256/);
  assert.match(source, /Saved and published to the customer Website/);
});

test("composite product and deal Saves complete their related draft writes before the single publish boundary", () => {
  const submit = source.slice(source.indexOf("async function submit(form)"), source.indexOf("function bind(){"));
  const productSave = submit.slice(submit.indexOf("if(type==='product')"), submit.indexOf("if(type==='deal')"));
  const dealSave = submit.slice(submit.indexOf("if(type==='deal')"));
  assert.ok(productSave.indexOf("await saveProductDrinkOptions") < productSave.indexOf("await refresh();return;"));
  assert.ok(productSave.indexOf("await saveProductModifierAssignments") < productSave.indexOf("await refresh();return;"));
  assert.ok(productSave.indexOf("await persistProductSchedule") < productSave.indexOf("await refresh();return;"));
  assert.ok(dealSave.includes("await createDeal(s.dealDraft,scheduleDraft)"));
  assert.ok(dealSave.includes("await editDeal(s.dealDraft,submittedDealId,scheduleDraft)"));
  assert.match(source, /const publication=await publishLatestRevision\(\);[\s\S]*Saved and published to the customer Website/);
});

test("media metadata is published only after storage and exact catalog read-back verification", () => {
  const finish = source.slice(source.indexOf("async function finishPendingMedia"), source.indexOf("async function uploadMedia"));
  assert.ok(finish.indexOf("await verifyMediaRecord") < finish.indexOf("await publishPendingMedia"));
  const change = source.slice(source.indexOf("async function changeMediaReference"), source.indexOf("async function inspectPendingMedia"));
  assert.ok(change.indexOf("await verifyMediaRecord") < change.indexOf("await publishLatestRevision"));
  assert.match(source, /publish_request_id/);
  assert.match(source, /publish_expected_revision/);
});

test("Primary Menu editor is the only Admin catalog workspace",()=>{
 assert.equal(typeof primary.createWorkspace,"function");
 assert.equal(primary.READ.subcategories,"catalog_subcategories_list");
 assert.equal(primary.WRITE.subcategory,"catalog_subcategory_upsert");
 assert.doesNotMatch(source,/importPublishedMenuDraft|data-action="import-menu"|FlameChickAdminCatalogV3/);
 assert.match(source,/FlameChickAdminPrimaryCatalog/);
 assert.match(html,/id="primaryCatalogRoot"/);
 assert.doesNotMatch(html,/websiteDraftPreviewLink|admin-draft-preview\.html/);
 assert.match(html,/src="primary-catalog-admin\.js"/);
 assert.equal((html.match(/src="primary-catalog-admin\.js"/g)||[]).length,1);
 assert.doesNotMatch(html,/page-catalog-v3|catalog-v3-admin\.js|catalog-v3-importer\.js/);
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

test("fixed deal Burger groups support multiple allowed choices while non-Burger groups stay fixed", () => {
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

  const selectable = primary.buildFixedComponentGroups([{
    display_name: "Burger",
    quantity: 3,
    allow_repeat_option: true,
    max_units_per_option: 3,
    options: [
      { product_variant_id: variantId },
      { product_variant_id: "33333333-3333-4333-8333-333333333333" }
    ]
  }]);
  assert.equal(selectable.groups[0].options.length, 2);
  assert.equal(selectable.groups[0].allow_repeat_option, true);
  assert.equal(selectable.groups[0].max_units_per_option, 3);
  assert.deepEqual(selectable.groups[0].options.map(option => option.is_active), [true, true]);

  assert.throws(() => primary.buildFixedComponentGroups([{
    display_name: "Classic Nuggets",
    quantity: 2,
    allow_repeat_option: true,
    max_units_per_option: 2,
    options: [
      { product_variant_id: variantId },
      { product_variant_id: id }
    ]
  }]), /Only Burger groups may contain customer-selectable choices/i);
});

test("multiple configured Burger choices each receive a fixed INCLUDED zero-surcharge mapping", () => {
  const firstOptionId = "44444444-4444-4444-8444-444444444444";
  const secondOptionId = "55555555-5555-4555-8555-555555555555";
  const detail = {
    component_groups: [{
      group: {
        id,
        name_en: "Burger",
        min_units: 2,
        max_units: 2,
        allow_repeat_option: true,
        max_units_per_option: 2,
        is_active: true
      },
      options: [
        { id: firstOptionId, product_variant_id: variantId, is_active: true },
        { id: secondOptionId, product_variant_id: "33333333-3333-4333-8333-333333333333", is_active: true }
      ]
    }],
    variants: [{
      variant: { id: "66666666-6666-4666-8666-666666666666", pricing_mode: "FIXED_BUNDLE", base_price: 999 },
      allowed_options: []
    }]
  };
  const mapped = primary.buildIncludedMappings(detail);
  assert.equal(mapped.options.length, 2);
  assert.deepEqual(mapped.options.map(option => option.component_option_id), [firstOptionId, secondOptionId]);
  assert.ok(mapped.options.every(option =>
    option.pricing_treatment === "INCLUDED" &&
    option.unit_surcharge === 0 &&
    option.max_quantity_per_deal === 2 &&
    option.is_active === true
  ));
});

test("editing a saved Burger group preserves every active allowed choice and its INCLUDED mapping", () => {
  const firstOptionId = "44444444-4444-4444-8444-444444444444";
  const secondOptionId = "55555555-5555-4555-8555-555555555555";
  const firstProductId = "77777777-7777-4777-8777-777777777777";
  const secondProductId = "88888888-8888-4888-8888-888888888888";
  const firstVariantId = "99999999-9999-4999-8999-999999999999";
  const secondVariantId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const detail = {
    deal: { id, collection_id: id, title: "Burger Choice Deal", description_en: "", sort_order: 1, is_active: true, is_available: true },
    component_groups: [{
      group: { id: variantId, name_en: "Burger", min_units: 2, max_units: 2, allow_repeat_option: true,
        max_units_per_option: 2, sort_order: 1, is_active: true },
      options: [
        { id: firstOptionId, product_id: firstProductId, product_variant_id: firstVariantId, is_active: true },
        { id: secondOptionId, product_id: secondProductId, product_variant_id: secondVariantId, is_active: true }
      ]
    }],
    variants: [{
      variant: { id: "66666666-6666-4666-8666-666666666666", pricing_mode: "FIXED_BUNDLE", base_price: 999, is_active: true },
      allowed_options: [
        { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", component_option_id: firstOptionId, product_variant_id: firstVariantId,
          pricing_treatment: "INCLUDED", unit_surcharge: 0, max_quantity_per_deal: 2, is_active: true },
        { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", component_option_id: secondOptionId, product_variant_id: secondVariantId,
          pricing_treatment: "INCLUDED", unit_surcharge: 0, max_quantity_per_deal: 2, is_active: true }
      ]
    }],
    schedule_assignments: []
  };
  const draft = primary.buildFixedDealEditDraft(detail);
  assert.equal(draft.components.length, 1);
  assert.equal(draft.components[0].display_name, "Burger");
  assert.equal(draft.components[0].quantity, 2);
  assert.equal(draft.components[0].options.length, 2);
  assert.deepEqual(draft.components[0].options.map(option => option.product_variant_id), [firstVariantId, secondVariantId]);
  assert.equal(draft.components[0].allow_repeat_option, true);
  assert.equal(draft.components[0].max_units_per_option, 2);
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

test("Burger choices retain their repeat setting and update dynamically when a component is named Burger", () => {
  assert.match(source, /data-field="allow_repeat_option"/);
  assert.match(source, /data-field="max_units_per_option"/);
  assert.match(source, /data-repeat-option/);
  assert.match(source, /group\.querySelector\('\[data-field="allow_repeat_option"\]'\)/);
  assert.match(source, /group\.querySelector\('\[data-field="max_units_per_option"\]'\)/);
  assert.match(source, /if\(repeatLabel\)repeatLabel\.hidden=!burger/);
  assert.match(source, /if\(group\.querySelector\('\[data-field="allow_repeat_option"\]'\)\.checked&&\/burger\/i\.test/);
});

test("primary catalog enables secure image controls for saved products, categories and deals", () => {
  const start = source.indexOf("function mediaEditor(");
  const end = source.indexOf("function currentMediaRecord(", start);
  assert.ok(start >= 0 && end > start);
  const editor = source.slice(start, end);
  assert.ok(editor.includes("data-media-upload"));
  assert.ok(editor.includes('data-media-action="restore"'));
  assert.ok(editor.includes('data-media-action="remove"'));
  assert.ok(editor.includes('accept="image/jpeg,image/png,image/webp"'));
  assert.doesNotMatch(editor, /Image upload, replacement, restore and removal are locked/);
  assert.ok(app.includes("const mediaOptions=catalogMediaOptions();"));
  assert.doesNotMatch(app, /mediaOptions\.recoveryStore=null/);
  assert.ok(app.includes("createRecoveryStore("));
});

test("primary catalog persists the image fingerprint before starting a resumable upload", () => {
  assert.ok(source.includes("fingerprint:plan.fingerprint"));
  assert.ok(source.includes("writePendingMedia(pending)"));
});

test("one interrupted Storage upload does not block unrelated catalog edits or uploads", () => {
  assert.match(source, /pendingMedia:\[\]/);
  assert.match(source, /function pendingMediaList\(\)/);
  assert.match(source, /function hasUnsafePendingMedia\(\).*linking.*committed_unverified/);
  assert.match(source, /pendingRows\.some\(item=>item\.kind===kind&&item\.entity_id===id\)/);
  assert.match(source, /pendingRows\.length>=10/);
  assert.match(source, /const itemPending=pendingMediaFor\(kind,record\.id\)/);
  assert.match(source, /if\(hasUnsafePendingMedia\(\)\)\{/);
  assert.doesNotMatch(source, /if\(s\.pendingMedia\)/);
  assert.match(source, /data-media-resume-upload data-path=/);
  assert.match(source, /resumePendingUpload\(file,path\)/);
  assert.match(source, /pendingMediaList\(\)\.map\(pending=>/);
  assert.match(source, /if\(s\.error&&a!=='refresh'&&a!=='media-recover'\)/);
  assert.match(source, /Every completed Save automatically publishes that exact catalog revision to the customer Website/);
  assert.match(source, /pending\.payload=mediaPayload\(pending\.kind,latest,pending\.path/);
  assert.doesNotMatch(source, /Product edits and image changes are not automatically live/);
});
test("product editor captures the draft revision and form saves reject stale revisions", () => {
  assert.ok(source.includes("async function openProduct(p){"));
  assert.ok(source.includes("s.editorRevision=s.revision"));
  assert.ok(source.includes("if(Number.isSafeInteger(s.editorRevision)&&s.revision!==s.editorRevision)"));
});

test("failed popup saves show an inline error without redrawing the user's form values", () => {
  assert.ok(source.includes("data-editor-error"));
  assert.ok(source.includes("alert.textContent=s.error"));
  const handlerStart = source.indexOf("el.onsubmit=async event=>");
  const handlerEnd = source.indexOf("\n      el.onkeydown", handlerStart);
  assert.ok(handlerStart >= 0 && handlerEnd > handlerStart);
  const handler = source.slice(handlerStart, handlerEnd);
  assert.doesNotMatch(handler, /finally\{s\.saving=false;render\(\);\}/);
  assert.ok(handler.includes("s.saving=false"));
});

test("popup Close and Escape remain available independently of saving guards", () => {
  const close = source.indexOf("if(a==='editor-cancel')");
  const blocked = source.indexOf("if(b.disabled||s.saving||s.mediaBusy", close);
  assert.ok(close >= 0 && blocked > close);
  assert.ok(source.includes("event.key==='Escape'&&s.editor"));
});
test("Menu is one sidebar destination with four internal sections",()=>{
 assert.ok(app.includes('if(p==="menu")openMenuEditor()'));
 assert.ok(app.includes('async function openMenuEditor()'));
 assert.ok(app.includes('menuWorkspace.mount(root,catalogRequest,mediaOptions,"products")'));
 assert.ok(source.includes("fcv3-section-tabs")&&source.includes("section-switch"));
 for(const section of ["products","categories","deals","modifiers"])assert.ok(source.includes("'" + section + "'"));
 assert.ok(!app.includes("openCatalogV3"));
 assert.ok(!app.includes("catalog-v3"));
 assert.ok(!app.includes("primaryCatalogPages"));
 for(const page of ["categories","deals","modifiers"])assert.ok(!html.includes('data-page="'+page+'"'));
});
test("primary editor publishes only through the finite Staff Admin action after Save; no direct CRUD or rollback", () => {
  assert.doesNotMatch(source, /\bdb\s*\(/);
  assert.match(source, /request\('catalog_publish',\{\},true,requestOptions\)/);
  assert.doesNotMatch(source, /catalog_rollback|publish_current|rollback_current/);
  assert.match(source, /async function publishLatestRevision/);
  assert.ok(source.includes("request(action,payload,true,requestOptions)"));
  assert.match(app, /expected_revision:requestedRevision/);
  assert.match(app, /request_id:requestedId\|\|window\.FlameChickAdminConnection\.createUuid\(\)/);
  assert.match(app, /pendingCatalogStore\.write\(record\)/);
});

test("Legacy direct-REST catalog controls and editors are absent",()=>{
 for(const name of ["editProduct(","editCategory(","editSubcategory(","editDeal(","renderProducts(","renderCategories(","renderDeals("])assert.ok(!app.includes(name),name);
 assert.doesNotMatch(app,/db\("(?:products|categories|subcategories|deals|product_variants)\?/);
});
test("Open product editors block leaving Menu without discarding unsaved changes",()=>{
 assert.match(source,/canSwitch:\(page\)=>!s\.editor\|\|normalizePrimaryCatalogSection\(page\)===s\.page/);
 assert.match(source,/if\(section===s\.page\)return false/);
 assert.ok(app.includes('menuWorkspace.canSwitch(p==="menu"?"products":p)'));
 assert.ok(app.indexOf("menuWorkspace.canSwitch")<app.indexOf('document.querySelectorAll(".nav-item").forEach'));
 assert.ok(app.includes('menuWorkspace.mount(root,catalogRequest,mediaOptions,"products")'));
});
test("modifier group definitions preserve Flame Chick selection and option pricing rules", () => {
  const group = primary.normalizeModifierGroupDraft({
    name_en: "Toppings",
    name_ur: "ٹاپنگز",
    selection_mode: "MULTIPLE_OPTIONAL",
    min_select: 0,
    max_select: 3,
    sort_order: 4,
    is_active: true,
    modifiers: [
      { name_en: "Extra Cheese", name_ur: "اضافی چیز", price_mode: "BY_SIZE", fixed_price: "", is_active: true },
      { name_en: "Jalapeños", name_ur: "جلاپینو", price_mode: "FREE", fixed_price: "", is_active: true },
      { name_en: "Extra Patty", name_ur: "اضافی پیٹی", price_mode: "FIXED", fixed_price: "180", is_active: true }
    ]
  });
  assert.equal(group.standalone_only, true);
  assert.equal(group.selection_mode, "MULTIPLE_OPTIONAL");
  assert.equal(group.min_select, 0);
  assert.equal(group.max_select, 3);
  assert.equal(group.modifiers[0].price_mode, "BY_SIZE");
  assert.equal(group.modifiers[0].fixed_price, null);
  assert.equal(group.modifiers[1].price_mode, "FREE");
  assert.equal(group.modifiers[1].fixed_price, null);
  assert.equal(group.modifiers[2].price_mode, "FIXED");
  assert.equal(group.modifiers[2].fixed_price, 180);
});

test("modifier selection limits, duplicate options and fixed prices are validated", () => {
  const base = {
    name_en: "Sauces", selection_mode: "MULTIPLE_REQUIRED", min_select: 1, max_select: 3,
    modifiers: [{ name_en: "Garlic", price_mode: "FREE" }]
  };
  assert.throws(() => primary.normalizeModifierGroupDraft({ ...base, min_select: 0 }), /required multi-select/i);
  assert.throws(() => primary.normalizeModifierGroupDraft({ ...base, min_select: 3, max_select: 2 }), /selection limits/i);
  assert.throws(() => primary.normalizeModifierGroupDraft({ ...base, modifiers: [
    { name_en: "Garlic", price_mode: "FREE" }, { name_en: " garlic ", price_mode: "FREE" }
  ] }), /unique within a group/i);
  assert.throws(() => primary.normalizeModifierGroupDraft({ ...base, modifiers: [
    { name_en: "Extra Cheese", price_mode: "FIXED", fixed_price: "" }
  ] }), /fixed modifier price is required/i);
  assert.throws(() => primary.normalizeModifierGroupDraft({ ...base, modifiers: [
    { name_en: "Garlic", price_mode: "FREE", is_active: false }
  ], is_active: true }), /at least one active option/i);
});

test("existing BY_SIZE modifier options cannot be silently converted to FREE or FIXED", () => {
  const existing = {
    id: "group-id",
    modifiers: [{ id: "option-id", name_en: "Extra Cheese", price_mode: "BY_SIZE", fixed_price: null, is_active: true }]
  };
  assert.throws(() => primary.normalizeModifierGroupDraft({
    id: "group-id", name_en: "Toppings", selection_mode: "ONE_OPTIONAL", min_select: 0, max_select: 1,
    modifiers: [{ id: "option-id", name_en: "Extra Cheese", price_mode: "FREE", is_active: false }]
  }, existing), /BY_SIZE prices/i);
});

test("modifier group read-back verifies bilingual fields, selection limits and each option", () => {
  const existing = {
    id: "group-id",
    modifiers: [{ id: "option-id", name_en: "Garlic Mayo", name_ur: "گارلک مایو", price_mode: "FIXED", fixed_price: 40, is_active: true }]
  };
  const expected = primary.normalizeModifierGroupDraft({
    id: "group-id", name_en: "Sauces", name_ur: "ساسز", selection_mode: "ONE_REQUIRED",
    min_select: 1, max_select: 1, sort_order: 2, is_active: true,
    modifiers: [{ id: "option-id", name_en: "Garlic Mayo", name_ur: "گارلک مایو", price_mode: "FIXED", fixed_price: 40, is_active: true }]
  }, existing);
  assert.equal(primary.verifyModifierGroupReadback({
    group: { id: "group-id", name_en: "Sauces", name_ur: "ساسز", standalone_only: true,
      selection_mode: "ONE_REQUIRED", min_select: 1, max_select: 1, sort_order: 2, is_active: true },
    modifiers: [{ id: "option-id", name_en: "Garlic Mayo", name_ur: "گارلک مایو",
      price_mode: "FIXED", fixed_price: 40, sort_order: 1, is_active: true }]
  }, expected), true);
});

test("modifier per-variant rules use exact product_variant_id and preserve unchanged legacy prices", () => {
  const product = { id: "product-id", is_active: true, variants: [
    { id: "variant-regular", size_key: "REGULAR", size_label: "Regular", is_active: true, is_standalone_sellable: true },
    { id: "variant-deal", size_key: "DEAL", size_label: "Deal portion", is_active: true, is_standalone_sellable: false }
  ] };
  const group = { id: "group-id", is_active: true, standalone_only: true, modifiers: [
    { id: "option-id", name_en: "Extra Cheese", price_mode: "BY_SIZE", is_active: true }
  ] };
  const assignment = { assignment_id: "assignment-id", is_active: true, sort_order: 5, modifiers: [
    { id: "option-id", price_rules: [
      { product_variant_id: "variant-regular", price: 55 },
      { product_variant_id: "variant-deal", price: 30 }
    ] }
  ] };
  const payload = primary.buildModifierAssignmentPayload({
    product, group, assignment, is_active: true, sort_order: 5,
    priceEntries: [
      { modifier_id: "option-id", product_variant_id: "variant-regular", price: "55" },
      { modifier_id: "option-id", product_variant_id: "variant-deal", price: "30", remove: true }
    ]
  });
  assert.equal(payload.id, "assignment-id");
  assert.equal(payload.product_id, "product-id");
  assert.deepEqual(payload.price_rules, []);
  assert.deepEqual(payload.remove_price_rules, [{ modifier_id: "option-id", product_variant_id: "variant-deal" }]);
  assert.equal("size_key" in payload, false);
});

test("modifier BY_SIZE prices only accept active standalone variants and require explicit removal", () => {
  const product = { id: "product-id", is_active: true, variants: [
    { id: "regular", size_label: "Regular", is_active: true, is_standalone_sellable: true },
    { id: "deal", size_label: "Deal portion", is_active: true, is_standalone_sellable: false }
  ] };
  const group = { id: "group-id", is_active: true, standalone_only: true, modifiers: [
    { id: "option-id", name_en: "Extra Cheese", price_mode: "BY_SIZE", is_active: true }
  ] };
  assert.throws(() => primary.buildModifierAssignmentPayload({
    product, group, is_active: true, priceEntries: [
      { modifier_id: "option-id", product_variant_id: "deal", price: "25" }
    ]
  }), /active standalone-sellable variants/i);
  const assignment = { assignment_id: "assignment-id", is_active: true, sort_order: 1, modifiers: [
    { id: "option-id", price_rules: [{ product_variant_id: "regular", price: 30 }] }
  ] };
  assert.throws(() => primary.buildModifierAssignmentPayload({
    product, group, assignment, is_active: true, priceEntries: [
      { modifier_id: "option-id", product_variant_id: "regular", price: "" }
    ]
  }), /explicit Remove rule/i);
});

test("modifier assignment read-back verifies exact variant price updates and removals", () => {
  const expected = {
    id: "assignment-id", modifier_group_id: "group-id", product_id: "product-id",
    is_active: true, sort_order: 2,
    price_rules: [{ modifier_id: "option-id", product_variant_id: "variant-id", price: 65 }],
    remove_price_rules: [{ modifier_id: "option-id", product_variant_id: "old-variant-id" }]
  };
  assert.equal(primary.verifyModifierAssignmentReadback({
    assignment: { id: "assignment-id", modifier_group_id: "group-id", product_id: "product-id", is_active: true, sort_order: 2 },
    price_rules: [{ modifier_id: "option-id", product_variant_id: "variant-id", price: 65 }]
  }, expected), true);
});

test("modifier actions map to the existing finite authenticated RPC command allow-list", () => {
  assert.equal(primary.READ.modifierGroups, "catalog_modifier_groups_list");
  assert.equal(primary.READ.modifierAssignments, "catalog_modifier_assignments_read");
  assert.equal(primary.WRITE.modifierGroup, "catalog_modifier_group_upsert");
  assert.equal(primary.WRITE.modifierAssignment, "catalog_modifier_assignment_upsert");
  assert.equal(buildCatalogRpcCall({ action: "catalog_modifier_groups_list", limit: 50 }).rpc, "flame_chick_catalog_modifier_draft_read");
  assert.equal(buildCatalogRpcCall({ action: "catalog_modifier_assignments_read", product_id: "11111111-1111-4111-8111-111111111111" }).rpc, "flame_chick_catalog_modifier_assignment_draft_read");
  assert.equal(buildCatalogRpcCall({
    action: "catalog_modifier_group_upsert",
    payload: { name_en: "Sauces", modifiers: [{ name_en: "Garlic Mayo", price_mode: "FREE" }] },
    expected_revision: 12,
    request_id: "22222222-2222-4222-8222-222222222222"
  }).rpc, "flame_chick_catalog_modifier_group_upsert");
  assert.equal(buildCatalogRpcCall({
    action: "catalog_modifier_assignment_upsert",
    payload: { modifier_group_id: "11111111-1111-4111-8111-111111111111", product_id: "22222222-2222-4222-8222-222222222222", price_rules: [] },
    expected_revision: 12,
    request_id: "33333333-3333-4333-8333-333333333333"
  }).rpc, "flame_chick_catalog_modifier_assignment_upsert");
});

test("Extras is an in-page Menu section, not a sidebar destination",()=>{
 assert.ok(!html.includes('data-page="modifiers"'));
 assert.ok(source.includes("fcv3-section-tabs")&&source.includes("section-switch"));
 assert.ok(source.includes("page==='modifiers'"));
 assert.ok(source.includes("function normalizePrimaryCatalogSection(page)"));
 assert.ok(source.includes("if(page==='menu')return 'products'"));
 assert.ok(source.includes("s.page=section"));
});
test("modifier group definition preserves standalone-only choice and does not write to generic tables", () => {
  const sourceStart = source.indexOf("function normalizeModifierGroupDraft");
  const sourceEnd = source.indexOf("function verifyModifierGroupReadback", sourceStart);
  assert.ok(sourceStart >= 0 && sourceEnd > sourceStart);
  const helper = source.slice(sourceStart, sourceEnd);
  assert.match(helper, /standalone_only:form\.standalone_only!==false/);
  assert.doesNotMatch(helper, /db\(|from\(['"]modifier_groups/);
});

test("existing BY_SIZE option form cannot change pricing mode in place", () => {
  assert.match(source, /data-field="option_price_mode"/);
  assert.match(source, /option\.price_mode===['"]BY_SIZE['"]\?['"]disabled['"]:['"]/);
  assert.match(source, /BY_SIZE is locked for this existing option/);
});

test("modifier editor preserves unsaved work on refresh, pagination and product switching", () => {
  assert.match(source, /Save or close the open editor before refreshing/);
  assert.match(source, /Save or close the open editor before loading another page/);
  assert.match(source, /Save or close the open modifier editor before changing products/);
});

test("required multi-select group cannot require more active options than it has", () => {
  assert.throws(() => primary.normalizeModifierGroupDraft({
    name_en: "Toppings",
    selection_mode: "MULTIPLE_REQUIRED",
    min_select: 2,
    max_select: 3,
    is_active: true,
    modifiers: [{ name_en: "Cheese", price_mode: "FREE", is_active: true }]
  }), /as many active options as its minimum/i);
});

test("standalone-only modifier scope is preserved rather than silently rewritten", () => {
  const group = primary.normalizeModifierGroupDraft({
    name_en: "Deal extras",
    standalone_only: false,
    selection_mode: "ONE_OPTIONAL",
    modifiers: [{ name_en: "Extra", price_mode: "FREE" }]
  });
  assert.equal(group.standalone_only, false);
  assert.throws(() => primary.buildModifierAssignmentPayload({
    product: { id: "p", is_active: true, variants: [{ id: "v", is_active: true, is_standalone_sellable: true }] },
    group: { ...group, id: "g", is_active: true, modifiers: [] },
    is_active: true,
    priceEntries: []
  }), /Only active standalone-item modifier groups/);
});

test("opening another item and paging cannot replace an unsaved editor", () => {
  assert.match(source, /Save or close the current editor before opening another item/);
  assert.match(source, /Save or close the open editor before refreshing/);
  assert.match(source, /Save or close the open editor before loading another page/);
  assert.match(source, /Save or close the open modifier editor before changing products/);
});

test("beverage volume and size are represented as product variants with variant-level prices", () => {
  const draft = primary.normalizeProductDraft({
    category_id: id,
    name_en: "Cold Drink",
    name_ur: "",
    description_en: "",
    description_ur: "",
    sort_order: 1,
    featured: false,
    is_active: true,
    is_available: true,
    variants: [
      { size_key: "REGULAR", size_label: "Regular", variant_kind: "volume", price: "120", is_standalone_sellable: true, is_active: true, is_available: true },
      { size_key: "1_5L", size_label: "1.5 L", variant_kind: "volume", price: "250", is_standalone_sellable: true, is_active: true, is_available: true }
    ]
  });
  assert.equal(draft.variants.length, 2);
  assert.equal(draft.variants[0].variant_kind, "volume");
  assert.equal(draft.variants[0].price, 120);
  assert.equal(draft.variants[1].size_label, "1.5 L");
  assert.equal(draft.variants[1].price, 250);
  assert.equal("volume_ml" in draft.variants[1], false);
  assert.doesNotMatch(source, /function drinkOptionForm\(|data-page="drinks"|normalizeDrinkOptionDraft/);
  assert.match(source, /Volume \/ drink size/);
});

test("deal variant linkage uses membership in the selected product rather than a redundant nested product_id field", () => {
  const product = { id, variants: [{ id: variantId, is_active: true }] };
  assert.equal(primary.isVariantLinkedToProduct(product, product.variants[0]), true);
  assert.equal(primary.isVariantLinkedToProduct(product, { id: variantId, product_id: "33333333-3333-4333-8333-333333333333" }), false);
  assert.equal(primary.isVariantLinkedToProduct(product, { id: "44444444-4444-4444-8444-444444444444" }), false);
  assert.equal(primary.isVariantLinkedToProduct({ id, variants: [] }, { id: variantId }), false);
});

test("title-only deal edits preserve all included groups, quantities and exact variants", () => {
  const current = [
    { group_id: "group-a", display_name: "The Injector", quantity: 1, allow_repeat_option: false, max_units_per_option: null,
      options: [{ product_id: id, product_variant_id: variantId, option_id: "option-a" }] },
    { group_id: "group-b", display_name: "Cold Drink", quantity: 1, allow_repeat_option: false, max_units_per_option: null,
      options: [{ product_id: id, product_variant_id: "33333333-3333-4333-8333-333333333333", option_id: "option-b" }] }
  ];
  const submitted = current.map(group => ({
    group_id: group.group_id, display_name: group.display_name, quantity: group.quantity,
    allow_repeat_option: group.allow_repeat_option, max_units_per_option: group.max_units_per_option,
    options: group.options.map(({ product_id, product_variant_id }) => ({ product_id, product_variant_id }))
  }));
  assert.equal(primary.sameFixedDealComponents(current, submitted), true);
  assert.match(source, /if\(unchangedComponents&&unchangedSchedule\)/);
  assert.match(source, /if\(!unchangedComponents\)validateFixedDealComponentChoices\(s\.components\)/);
  assert.match(source, /s\.components=readComponentGroups\(form,\{validate:!existing\}\)/);
  assert.equal(primary.sameFixedDealComponents(current, submitted.slice(0, 1)), false);
  const renamed = submitted.map(group => ({ ...group }));
  renamed[0] = { ...renamed[0], display_name: "Renamed item" };
  assert.equal(primary.sameFixedDealComponents(current, renamed), false);
  const changedVariant = submitted.map(group => ({ ...group, options: group.options.map(x => ({ ...x })) }));
  changedVariant[0].options[0].product_variant_id = "44444444-4444-4444-8444-444444444444";
  assert.equal(primary.sameFixedDealComponents(current, changedVariant), false);
});

test("branch editor renders with guarded controls and recoverable loading state", () => {
  assert.match(source, /const controlsDisabled=true/);
  assert.match(source, /data-branch-include/);
  assert.match(source, /const row=event\.target\.closest\('\[data-branch-row\]'\),disabled=!event\.target\.checked\|\|row\.dataset\.branchActive!=='true'/);
  assert.doesNotMatch(source, /!included/);
  assert.match(source, /finally\{\s*s\.branchLoadingProductId=null;\s*render\(\);\s*\}/);
  assert.match(source, /async function saveBranchAvailability\(form\)/);
  assert.doesNotMatch(source, /normalizeDrinkOptionDraft|saveDrinkOption/);
});

test("branch availability preserves sparse inheritance and cannot reactivate global items", () => {
  const product = { id, is_active: true, is_available: true, variants: [
    { id: variantId, size_label: "Regular", is_active: true, is_available: true },
    { id: "33333333-3333-4333-8333-333333333333", size_label: "Large", is_active: false, is_available: false }
  ] };
  const branches = [
    { id: "44444444-4444-4444-8444-444444444444", name: "Main", is_active: true,
      product_available: false, variants: [
        { product_variant_id: variantId, is_available: null },
        { product_variant_id: product.variants[1].id, is_available: null }
      ] },
    { id: "55555555-5555-4555-8555-555555555555", name: "Closed", is_active: false,
      product_available: null, variants: [
        { product_variant_id: variantId, is_available: null },
        { product_variant_id: product.variants[1].id, is_available: null }
      ] }
  ];
  const payload = primary.normalizeBranchAvailabilityDraft(id, product, branches);
  assert.equal(payload.branches.length, 2);
  assert.equal(payload.branches[0].product_available, false);
  assert.equal(payload.branches[0].variants[0].is_available, null);
  assert.equal(payload.branches[1].product_available, null);
  assert.equal(primary.verifyBranchAvailabilityReadback({ branches: [
    { id: branches[0].id, product_override: false, variants: [
      { id: variantId, override: null }, { id: product.variants[1].id, override: null }
    ] },
    { id: branches[1].id, product_override: null, variants: [
      { id: variantId, override: null }, { id: product.variants[1].id, override: null }
    ] }
  ] }, payload), true);
  assert.throws(() => primary.normalizeBranchAvailabilityDraft(id, product, [
    { ...branches[0], variants: branches[0].variants.slice(0, 1) }
  ]), /Every variant must be included/i);
  assert.throws(() => primary.normalizeBranchAvailabilityDraft(id, product, [
    { ...branches[1], product_available: false }
  ]), /Inactive branches can only inherit/i);
  assert.throws(() => primary.normalizeBranchAvailabilityDraft(id, { ...product, is_available: false }, [
    { ...branches[0], product_available: true }
  ]), /cannot make a globally inactive or unavailable product available/i);
  assert.throws(() => primary.normalizeBranchAvailabilityDraft(id, product, [
    { ...branches[0], variants: [
      { product_variant_id: variantId, is_available: null },
      { product_variant_id: product.variants[1].id, is_available: true }
    ] }
  ]), /cannot reactivate a globally inactive or unavailable variant/i);
  assert.throws(() => primary.normalizeBranchAvailabilityDraft(id, product, [
    { ...branches[0], product_available: false, variants: [
      { product_variant_id: variantId, is_available: true },
      { product_variant_id: product.variants[1].id, is_available: null }
    ] }
  ]), /cannot be available while the whole product is unavailable/i);
});

test("drinks use product variants while branch availability stays in the secure primary catalog", () => {
  assert.equal(primary.READ.drinkOptions, "catalog_drink_options_list");
  assert.equal(primary.WRITE.drinkOption, "catalog_drink_option_upsert");
  assert.equal(primary.READ.productBranchAvailability, "catalog_product_branch_availability_read");
  assert.equal(primary.WRITE.productBranchAvailability, "catalog_product_branch_availability_upsert");
  assert.doesNotMatch(source, /function drinkOptionForm\(|normalizeDrinkOptionDraft|saveDrinkOption/);
  assert.match(source, /function productBranchAvailabilityForm\(/);
  assert.match(source, /data-action="product-branches"/);
  assert.match(source, /Volume \/ drink size/);
  assert.match(source, /Each drink volume has its own variant and selling price/);
  assert.match(source, /The sale price is configured above on this exact variant/);
  assert.match(source, /Use global default/);
  assert.match(source, /Include this branch in the save/);
  assert.match(source, /Reset inactive branch overrides/);
  assert.match(source, /include:!!row\.querySelector\('\[data-branch-include\]'\)\?\.checked/);
  assert.doesNotMatch(source, /\bdb\s*\(/);
});

test("drink and branch SQL commands are Admin/Owner guarded, revisioned, idempotent and audited", () => {
  assert.match(drinkBranchMigration, /app_private\.flame_chick_catalog_actor\(\)/);
  assert.match(drinkBranchMigration, /app_private\.flame_chick_catalog_admin_aux_command_context/);
  assert.match(drinkBranchMigration, /app_private\.flame_chick_catalog_command_finish/);
  assert.match(drinkBranchMigration, /SECURITY DEFINER\s+SET search_path = ''/);
  assert.match(drinkBranchMigration, /REVOKE ALL ON FUNCTION public\.flame_chick_catalog_drink_option_upsert/);
  assert.match(drinkBranchMigration, /REVOKE ALL ON FUNCTION public\.flame_chick_catalog_product_branch_availability_upsert/);
  assert.match(drinkBranchMigration, /BRANCH_AVAILABILITY_VARIANT_COUNT_INVALID/);
  assert.match(drinkBranchMigration, /DRINK_OPTION_PRODUCT_VARIANT_REQUIRED/);
  assert.match(drinkBranchMigration, /variant_price/);
  assert.doesNotMatch(drinkBranchMigration, /CREATE TABLE public\./);
  assert.doesNotMatch(drinkBranchMigration, /INSERT INTO public\.(products|product_variants)\s*\(/);
  assert.doesNotMatch(drinkBranchMigration, /GRANT\s+[^;]+\s+TO\s+(?:anon|service_role)/i);
});

test("branch command exposes sparse overrides and never exposes direct table grants", () => {
  const start = drinkBranchMigration.indexOf("CREATE OR REPLACE FUNCTION app_private.flame_chick_catalog_product_branch_availability_upsert_internal");
  const end = drinkBranchMigration.indexOf("ALTER FUNCTION app_private.flame_chick_catalog_product_branch_availability_upsert_internal", start);
  assert.ok(start >= 0 && end > start);
  const command = drinkBranchMigration.slice(start, end);
  assert.match(command, /DELETE FROM public\.branch_product_availability/);
  assert.match(command, /DELETE FROM public\.branch_variant_availability/);
  assert.match(command, /BRANCH_AVAILABILITY_INACTIVE_BRANCH_MUST_RESET/);
  assert.match(command, /BRANCH_PRODUCT_OVERRIDE_CANNOT_REACTIVATE_GLOBAL/);
  assert.match(command, /BRANCH_VARIANT_OVERRIDE_CANNOT_REACTIVATE_GLOBAL/);
  assert.match(command, /OR v_product_override IS FALSE/);
  assert.match(command, /v_variant_count<>\(/);
  for (const table of ["drink_options", "branch_product_availability", "branch_variant_availability"]) {
    assert.match(drinkBranchMigration, new RegExp("has_table_privilege\\('anon','public\\." + table + "','SELECT'\\)"));
    assert.match(drinkBranchMigration, new RegExp("has_table_privilege\\('authenticated','public\\." + table + "','SELECT'\\)"));
  }
  assert.doesNotMatch(drinkBranchMigration, /has_table_privilege\('service_role','public\./);
});


test("single standalone variant is presented as one parent product; adding choices exposes labeled variants", () => {
  assert.match(source, /function variantRows\(product,kind=/);
  assert.match(source, /Customer-facing option name/);
  assert.match(source, /data-action="variant-add"/);
  assert.match(source, /data-action="variant-toggle"/);
  assert.match(source, /A product must retain at least one active sale option/);
  assert.doesNotMatch(source, /data-action="variant-remove"/);
  assert.doesNotMatch(source, /Option key \(internal\)/);
});

test("deal schedule editor supports custom weekly windows, one-off periods and date bounds", () => {
  assert.match(source, /When can customers order this deal\?/);
  assert.match(source, /data-action="schedule-window-add"/);
  assert.match(source, /data-action="schedule-oneoff-add"/);
  assert.match(source, /name="schedule_enabled"/);
  assert.match(source, /Asia\/Karachi/);
  assert.match(catalogCss, /\.fcv3-schedule-builder/);
  assert.match(catalogCss, /@media\(max-width:760px\)/);
  assert.match(catalogCss, /@media\(max-width:520px\)/);
  assert.doesNotMatch(source, /Flame Hour daily 3–5 PM|ensureFlameHourSchedule|form\.flame_hour/);
});

test("weekly deal schedule can use selected weekdays, custom hours and multiple daily periods", () => {
  const normalized = primary.normalizeDealScheduleDraft([
    { days: [1, 2, 3, 4, 5], local_start: "16:30", local_end: "20:15", is_all_day: false },
    { days: [1, 3, 5], local_start: "21:00", local_end: "22:30", is_all_day: false }
  ], [], []);
  assert.equal(normalized.windows.length, 8);
  assert.equal(normalized.windows.filter(row => row.weekday_iso === 1).length, 2);
  assert.equal(normalized.windows[0].window_kind, "WEEKLY");
  assert.equal(normalized.windows[0].local_start, "16:30:00");
  assert.equal(normalized.windows[0].local_end, "20:15:00");
  assert.equal(normalized.windows[0].effective_from, null);
});

test("weekly deal schedule supports all-day periods and optional date limits", () => {
  const normalized = primary.normalizeDealScheduleDraft([
    { days: [6, 7], is_all_day: true, effective_from: "2026-12-01", effective_to: "2027-01-31" }
  ], [], []);
  assert.equal(normalized.windows.length, 2);
  assert.ok(normalized.windows.every(row => row.is_all_day === true && row.local_start === null && row.local_end === null));
  assert.equal(normalized.windows[0].effective_from, "2026-12-01");
  assert.equal(normalized.windows[0].effective_to, "2027-01-31");
});

test("one-time deal schedule keeps Pakistan local time and an explicit UTC offset", () => {
  const normalized = primary.normalizeDealScheduleDraft([], [
    { starts_at: "2026-12-01T17:30", ends_at: "2026-12-01T20:00" }
  ], []);
  assert.equal(normalized.windows.length, 1);
  assert.equal(normalized.windows[0].window_kind, "ONE_OFF");
  assert.equal(normalized.windows[0].starts_at, "2026-12-01T17:30:00+05:00");
  assert.equal(normalized.windows[0].ends_at, "2026-12-01T20:00:00+05:00");
});

test("deal schedule normalization rejects empty schedules, bad dates, invalid hours and overlapping periods", () => {
  assert.throws(() => primary.normalizeDealScheduleDraft([], [], []), /at least one weekly or one-time/i);
  assert.throws(() => primary.normalizeDealScheduleDraft([
    { days: [1], local_start: "17:00", local_end: "17:00" }
  ], [], []), /valid start and end time/i);
  assert.throws(() => primary.normalizeDealScheduleDraft([
    { days: [1], local_start: "15:00", local_end: "18:00", effective_from: "2026-02-30" }
  ], [], []), /date limits must be valid/i);
  assert.throws(() => primary.normalizeDealScheduleDraft([
    { days: [1], local_start: "15:00", local_end: "18:00" },
    { days: [1], local_start: "17:00", local_end: "19:00" }
  ], [], []), /periods overlap on Monday/i);
  assert.throws(() => primary.normalizeDealScheduleDraft([], [
    { starts_at: "2026-12-01T17:00", ends_at: "2026-12-01T20:00" },
    { starts_at: "2026-12-01T19:00", ends_at: "2026-12-01T21:00" }
  ], []), /one-time availability periods cannot overlap/i);
});

test("weekly windows with non-overlapping effective date ranges may reuse the same weekday hours", () => {
  const normalized = primary.normalizeDealScheduleDraft([
    { days: [1], local_start: "15:00", local_end: "18:00", effective_to: "2026-12-31" },
    { days: [1], local_start: "17:00", local_end: "20:00", effective_from: "2027-01-01" }
  ], [], []);
  assert.equal(normalized.windows.length, 2);
});

test("schedule comparison treats equivalent UTC offsets as the same one-time period", () => {
  assert.equal(primary.sameDealSchedule([
    { window_kind: "ONE_OFF", starts_at: "2026-12-01T12:30:00.000Z", ends_at: "2026-12-01T15:00:00.000Z" }
  ], [
    { window_kind: "ONE_OFF", starts_at: "2026-12-01T17:30:00+05:00", ends_at: "2026-12-01T20:00:00+05:00" }
  ], true, true), true);
});

test("schedule read-back verifies the exact schedule identity and every persisted window", () => {
  const expected = {
    id,
    windows: [{ window_kind: "WEEKLY", weekday_iso: 1, local_start: "16:30:00", local_end: "20:15:00", is_all_day: false }]
  };
  assert.equal(primary.verifyScheduleReadback({
    schedule_set: { id, timezone: "Asia/Karachi" },
    windows: [{ id: variantId, ...expected.windows[0] }]
  }, expected), true);
  assert.throws(() => primary.verifyScheduleReadback({
    schedule_set: { id: variantId, timezone: "Asia/Karachi" },
    windows: [{ id: variantId, ...expected.windows[0] }]
  }, expected), /schedule identity or window count/i);
});

test("editing custom deal times clones a schedule and reassigns only the edited deal", () => {
  assert.match(source, /async function persistDealSchedule\(dealId,dealForm,scheduleDraft,currentSchedule\)/);
  assert.match(source, /await write\(WRITE\.schedule/);
  assert.match(source, /await write\(WRITE\.assignment/);
  assert.match(source, /priorAssignment\?\{id:priorAssignment\}:\{\}/);
  assert.match(source, /Changes are saved to a separate schedule for this deal/);
  assert.doesNotMatch(source, /ensureFlameHourSchedule/);
});


test("guided product kinds normalize and persist as saved catalog metadata", () => {
  const product = primary.normalizeProductDraft({
    product_kind: "PIZZA",
    category_id: id,
    name_en: "Regression Pizza",
    sort_order: 1,
    is_active: true,
    is_available: true,
    variants: [{
      size_key: "SMALL",
      size_label: "Small",
      price: "850",
      variant_kind: "standard",
      pack_quantity: null,
      pack_unit: null,
      is_standalone_sellable: true,
      is_active: true,
      is_available: true
    }]
  });
  assert.equal(product.product_kind, "PIZZA");
  assert.equal(product.variants[0].size_key, "SMALL");
  assert.throws(() => primary.normalizeProductDraft({
    product_kind: "UNKNOWN_KIND",
    category_id: id,
    name_en: "Invalid",
    variants: [{
      size_key: "REGULAR",
      size_label: "Regular",
      price: "100",
      variant_kind: "standard",
      is_standalone_sellable: true
    }]
  }), /valid product type/i);
});

test("drink and shake metadata stays attached to exact product variants and never replaces variant sale prices", () => {
  const drink = primary.normalizeProductDraft({
    product_kind: "DRINK", category_id: id, name_en: "Cola",
    variants: [{
      size_key: "ONE_L",
      size_label: "1 L",
      price: "320",
      variant_kind: "volume",
      pack_quantity: null,
      pack_unit: null,
      is_standalone_sellable: true,
      is_active: true,
      is_available: true
    }]
  });
  assert.equal(drink.product_kind, "DRINK");
  assert.equal(drink.variants[0].price, 320);
  assert.match(source, /product_variant_id:variant\.id,display_name:displayName/);
  assert.match(source, /volume_ml:volumeMl/);
  assert.match(source, /The sale price is configured above on this exact variant/);
});

test("product save pipeline persists product, drink metadata, modifier assignments and schedule in order", () => {
  const start = source.indexOf("if(type==='product'){");
  const end = source.indexOf("if(type==='deal'){", start);
  assert.ok(start >= 0 && end > start);
  const block = source.slice(start, end);
  const productSave = block.indexOf("await write(WRITE.product,payload)");
  const drinkSave = block.indexOf("await saveProductDrinkOptions");
  const modifierSave = block.indexOf("await saveProductModifierAssignments");
  const scheduleSave = block.indexOf("await persistProductSchedule");
  assert.ok(productSave >= 0 && drinkSave > productSave && modifierSave > drinkSave && scheduleSave > modifierSave);
  assert.match(source, /modifierSetupAvailable!==true/);
  assert.match(source, /available:false/);
  assert.match(source, /Saved time availability could not be verified/);
});

test("saved product variants are archived and restored rather than omitted or hard deleted", () => {
  assert.match(source, /data-action="variant-toggle"/);
  assert.match(source, /else if\(a==='variant-toggle'\)/);
  assert.match(source, /current\[index\]=\{\.\.\.current\[index\],is_active:current\[index\]\.is_active===false\}/);
  assert.doesNotMatch(source, /else if\(a==='variant-remove'\)/);
});

test("product and time-limited deal wizard formats are explicit and unsupported deal pricing formats stay disabled", () => {
  assert.match(source, /What type of item are you adding\?/);
  assert.match(source, /data-action="product-kind-select"/);
  assert.match(source, /What type of deal are you adding\?/);
  assert.match(source, /data-action="deal-kind-select"/);
  assert.match(source, /TIME_LIMITED_BUNDLE/);
  assert.match(source, /Variable-priced deal/);
  assert.match(source, /Paid upgrades and prices that change with selections remain disabled/);
  assert.match(source, /Discount \/ promotion/);
  assert.match(source, /disabled aria-disabled="true"/);
});

test("product schedule assignment commands use the authenticated finite catalog RPC allow-list", () => {
  const read = buildCatalogRpcCall({ action: "catalog_product_schedule_assignment_read", product_id: id });
  assert.equal(read.kind, "read");
  assert.equal(read.rpc, "flame_chick_catalog_product_schedule_assignment_read");
  assert.deepEqual(read.args, { p_product_id: id });

  const write = buildCatalogRpcCall({
    action: "catalog_product_schedule_assignment_upsert",
    payload: { product_id: id, branch_id: null, schedule_set_id: variantId, is_active: true },
    expected_revision: 17,
    request_id: "33333333-3333-4333-8333-333333333333"
  });
  assert.equal(write.kind, "mutation");
  assert.equal(write.rpc, "flame_chick_catalog_product_schedule_assignment_upsert");
  assert.equal(write.args.p_expected_revision, 17);
  assert.equal(write.args.p_request_id, "33333333-3333-4333-8333-333333333333");
  assert.throws(() => buildCatalogRpcCall({
    action: "catalog_product_schedule_assignment_upsert",
    payload: { product_id: id, schedule_set_id: variantId },
    expected_revision: 17,
    request_id: "33333333-3333-4333-8333-333333333333",
    arbitrary_command_field: "products"
  }), /invalid/i);
  assert.match(productScheduleMigration, /PRODUCT_SCHEDULE_ASSIGNMENT_FIELD_NOT_ALLOWED/);
});

test("product type and scheduling migrations enforce server-owned metadata and direct-table denial", () => {
  assert.match(guidedProductMigration, /ALTER TABLE public\.products[\s\S]*product_kind text NOT NULL DEFAULT 'STANDARD'/);
  assert.match(guidedProductMigration, /CATALOG_PRODUCT_KIND_INVALID/);
  assert.match(guidedProductMigration, /product_kind = v_product_kind/);
  assert.match(guidedProductMigration, /v_is_available, v_product_kind/);
  assert.match(guidedProductMigration, /PRODUCT_KIND_UPSERT_INSERT_PATCH_FAILED/);
  assert.match(productScheduleMigration, /CREATE TABLE IF NOT EXISTS public\.product_schedule_assignments/);
  assert.match(productScheduleMigration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(productScheduleMigration, /REVOKE ALL ON TABLE public\.product_schedule_assignments FROM PUBLIC,anon,authenticated,service_role/);
  assert.match(productScheduleMigration, /flame_chick_catalog_command_context/);
  assert.match(productScheduleMigration, /flame_chick_catalog_command_finish/);
  assert.match(productScheduleMigration, /PRODUCT_GLOBAL_SCHEDULE_TIMEZONE_MISMATCH/);
  assert.match(productScheduleMigration, /PRODUCT_BRANCH_SCHEDULE_TIMEZONE_MISMATCH/);
});
