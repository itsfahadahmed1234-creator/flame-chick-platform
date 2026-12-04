import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCatalogRpcCall, isCatalogAction } from "../supabase/functions/flame-chick-staff-admin/catalog-actions.mjs";

const requestId = "55555555-5555-4555-8555-555555555555";
const productId = "11111111-1111-4111-8111-111111111111";

test("Save publication maps to the authenticated publisher RPC with an exact revision and request ID", () => {
  const call = buildCatalogRpcCall({
    action: "catalog_publish",
    payload: {},
    expected_revision: 122,
    request_id: requestId
  });
  assert.equal(call.kind, "mutation");
  assert.equal(call.rpc, "flame_chick_catalog_publish");
  assert.deepEqual(call.args, {
    p_expected_revision: 122,
    p_request_id: requestId
  });
  assert.equal(isCatalogAction("catalog_publish"), true);
});

test("catalog publish rejects extra fields, payload values and invalid revision or request IDs", () => {
  const base = {
    action: "catalog_publish",
    payload: {},
    expected_revision: 122,
    request_id: requestId
  };
  for (const input of [
    { ...base, arbitrary: true },
    { ...base, payload: { product_id: productId } },
    { ...base, payload: [] },
    { ...base, expected_revision: -1 },
    { ...base, expected_revision: 1.5 },
    { ...base, expected_revision: Number.MAX_SAFE_INTEGER + 1 },
    { ...base, request_id: "not-a-uuid" }
  ]) {
    assert.throws(() => buildCatalogRpcCall(input), /catalog request is invalid/i);
  }
});

test("rollback and unknown catalog actions remain unavailable through the Admin command map", () => {
  assert.equal(isCatalogAction("catalog_rollback"), false);
  assert.throws(() => buildCatalogRpcCall({
    action: "catalog_rollback",
    payload: { publication_id: productId },
    expected_revision: 122,
    request_id: requestId
  }), /catalog request is invalid/i);
});

test("normal catalog writes retain their existing RPC payload contract", () => {
  const call = buildCatalogRpcCall({
    action: "catalog_product_upsert",
    payload: { name_en: "Test item" },
    expected_revision: 122,
    request_id: requestId
  });
  assert.equal(call.kind, "mutation");
  assert.equal(call.rpc, "flame_chick_catalog_product_upsert");
  assert.deepEqual(call.args, {
    p_payload: { name_en: "Test item" },
    p_expected_revision: 122,
    p_request_id: requestId
  });
});
