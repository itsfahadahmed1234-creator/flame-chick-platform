import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCatalogRpcCall } from "../supabase/functions/flame-chick-staff-admin/catalog-actions.mjs";
import { buildWebsiteDraftPreviewRpcCall } from "../supabase/functions/flame-chick-staff-admin/website-draft-preview-actions.mjs";

const productId = "11111111-1111-4111-8111-111111111111";
const scheduleId = "22222222-2222-4222-8222-222222222222";
const dealId = "33333333-3333-4333-8333-333333333333";
const cursorId = "44444444-4444-4444-8444-444444444444";

test("Website preview maps product, category, drink and deal lists only to finite read RPCs", () => {
  const cases = [
    ["categories", { limit: 100 }, "flame_chick_catalog_draft_read", { p_entity_type: "categories", p_after_id: null, p_limit: 100 }],
    ["subcategories", { limit: 100 }, "flame_chick_catalog_draft_read", { p_entity_type: "subcategories", p_after_id: null, p_limit: 100 }],
    ["products", { limit: 50 }, "flame_chick_catalog_product_draft_read", { p_after_id: null, p_limit: 50 }],
    ["drink_options", { after_id: cursorId, limit: 50 }, "flame_chick_catalog_drink_option_draft_read", { p_after_id: cursorId, p_limit: 50 }],
    ["deals", { collection_id: productId, limit: 50 }, "flame_chick_catalog_deal_list_read", { p_collection_id: productId, p_after_id: null, p_limit: 50 }]
  ];
  for (const [resource, fields, rpc, args] of cases) {
    const call = buildWebsiteDraftPreviewRpcCall({ action: "catalog_preview", resource, ...fields });
    assert.equal(call.kind, "read");
    assert.equal(call.rpc, rpc);
    assert.deepEqual(call.args, args);
  }
});

test("Website preview maps detail lookups to authenticated catalog read commands", () => {
  const cases = [
    ["product_modifiers", { product_id: productId }, "flame_chick_catalog_modifier_assignment_draft_read", { p_product_id: productId }],
    ["product_branch_availability", { product_id: productId }, "flame_chick_catalog_product_branch_availability_read", { p_product_id: productId }],
    ["product_schedule_assignments", { product_id: productId }, "flame_chick_catalog_product_schedule_assignment_read", { p_product_id: productId }],
    ["schedule_detail", { schedule_set_id: scheduleId }, "flame_chick_catalog_schedule_detail_read", { p_schedule_set_id: scheduleId }],
    ["deal_detail", { deal_id: dealId }, "flame_chick_catalog_deal_detail_read", { p_deal_id: dealId }]
  ];
  for (const [resource, fields, rpc, args] of cases) {
    const call = buildWebsiteDraftPreviewRpcCall({ action: "catalog_preview", resource, ...fields });
    assert.equal(call.kind, "read");
    assert.equal(call.rpc, rpc);
    assert.deepEqual(call.args, args);
  }
});

test("Website preview rejects writes, publication, arbitrary resources and unknown input fields", () => {
  for (const input of [
    { action: "catalog_product_upsert", resource: "products" },
    { action: "catalog_preview", resource: "product_upsert", product_id: productId },
    { action: "catalog_preview", resource: "catalog_publication_history", limit: 50 },
    { action: "catalog_preview", resource: "products", payload: { is_active: false } },
    { action: "catalog_preview", resource: "products", arbitrary: "products" },
    { action: "catalog_preview", resource: "products", limit: 1000 },
    { action: "catalog_preview", resource: "deal_detail", deal_id: "not-a-uuid" },
    { action: "catalog_preview", resource: "product_modifiers", product_id: productId, limit: 5 }
  ]) assert.throws(() => buildWebsiteDraftPreviewRpcCall(input), /Website catalog preview request is invalid/);
});

test("Website preview result can never resolve to a catalog mutation RPC", () => {
  for (const resource of [
    "categories","subcategories","products","modifier_groups","deal_collections",
    "schedule_sets","drink_options","deals","product_modifiers",
    "product_branch_availability","product_schedule_assignments","schedule_detail","deal_detail"
  ]) {
    const fields = resource === "deals" ? { collection_id: productId }
      : resource === "schedule_detail" ? { schedule_set_id: scheduleId }
      : resource === "deal_detail" ? { deal_id: dealId }
      : ["product_modifiers","product_branch_availability","product_schedule_assignments"].includes(resource) ? { product_id: productId }
      : {};
    const call = buildWebsiteDraftPreviewRpcCall({ action: "catalog_preview", resource, ...fields });
    assert.equal(call.kind, "read");
    assert.ok(!call.rpc.endsWith("_upsert"));
    assert.ok(!call.rpc.includes("publish"));
  }
});

test("ordinary Admin catalog commands remain available through the existing authenticated action map", () => {
  const call = buildCatalogRpcCall({
    action: "catalog_product_upsert",
    payload: { name_en: "Preview isolation test" },
    expected_revision: 0,
    request_id: "55555555-5555-4555-8555-555555555555"
  });
  assert.equal(call.kind, "mutation");
  assert.equal(call.rpc, "flame_chick_catalog_product_upsert");
});
