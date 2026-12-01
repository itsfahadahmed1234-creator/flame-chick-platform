import { buildCatalogRpcCall } from "./catalog-actions.mjs";

const RESOURCES = Object.freeze({
  categories: { action: "catalog_categories_list", fields: ["after_id", "limit"] },
  subcategories: { action: "catalog_subcategories_list", fields: ["after_id", "limit"] },
  products: { action: "catalog_products_list", fields: ["after_id", "limit"] },
  modifier_groups: { action: "catalog_modifier_groups_list", fields: ["after_id", "limit"] },
  deal_collections: { action: "catalog_deal_collections_list", fields: ["after_id", "limit"] },
  schedule_sets: { action: "catalog_schedule_sets_list", fields: ["after_id", "limit"] },
  drink_options: { action: "catalog_drink_options_list", fields: ["after_id", "limit"] },
  deals: { action: "catalog_deals_list", fields: ["collection_id", "after_id", "limit"] },
  product_modifiers: { action: "catalog_modifier_assignments_read", fields: ["product_id"] },
  product_branch_availability: { action: "catalog_product_branch_availability_read", fields: ["product_id"] },
  product_schedule_assignments: { action: "catalog_product_schedule_assignment_read", fields: ["product_id"] },
  schedule_detail: { action: "catalog_schedule_detail_read", fields: ["schedule_set_id"] },
  deal_detail: { action: "catalog_deal_detail_read", fields: ["deal_id"] }
});

function invalid() {
  const error = new Error("The Website catalog preview request is invalid.");
  error.name = "WebsiteCatalogPreviewRequestError";
  throw error;
}

function isObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Resolve one Website preview request to one of the existing authenticated,
 * Admin/Owner-only catalog read RPCs. No mutations, publication or staff actions
 * are reachable through this resource map.
 */
export function buildWebsiteDraftPreviewRpcCall(input) {
  if (!isObject(input) || input.action !== "catalog_preview" ||
      typeof input.resource !== "string" || !Object.hasOwn(RESOURCES, input.resource)) invalid();

  const resource = RESOURCES[input.resource];
  const allowed = new Set(["action", "resource", ...resource.fields]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) invalid();
  }

  const request = { action: resource.action };
  for (const key of resource.fields) {
    if (Object.hasOwn(input, key)) request[key] = input[key];
  }

  let call;
  try {
    call = buildCatalogRpcCall(request);
  } catch {
    invalid();
  }
  if (!call || call.kind !== "read") invalid();
  return call;
}
