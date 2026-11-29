# Flame Chick — Primary Catalog Modifiers Continuation

**Date:** 2026-11-29  
**Work branch:** `work/admin-primary-catalog-editor`  
**Verified source commit:** `1f16c67fce7bf3b9800467bc472ac6096ca828ca`  
**Admin Static Checks:** [run 46253628203](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46253628203) — success; 175 tests passed, 0 failed. The Admin asset/script-order checks and POS/Rider inline-script parsing also passed.

## Modifier editor implemented

The main Admin navigation now includes **Extras, Toppings & Sauces**, routed into the separate primary catalog editor (not Catalog V3 Draft). It remains behind the existing Admin/Owner bootstrap gate.

Implemented UI and command flows:

- Reusable modifier group creation/editing with English and Urdu labels.
- Group selection modes: `ONE_OPTIONAL`, `ONE_REQUIRED`, `MULTIPLE_OPTIONAL`, `MULTIPLE_REQUIRED`; selection bounds are validated, and required multi-select groups must have enough active options.
- Modifier options support bilingual labels, active/archive, and `FREE`, `FIXED`, or `BY_SIZE` pricing.
- New groups default to `standalone_only=true`; this is user-selectable and preserved on edit. The existing schema has no separate group-type column, so groups are named by the Admin (e.g. Extras, Toppings, Sauces).
- Product selection is explicit. Reusable groups are assigned to one product at a time through a separate assignment command.
- `BY_SIZE` prices are entered per exact `product_variant_id`, not by a reusable size label. New/changed rules are accepted only for active standalone-sellable variants.
- Existing prices are preserved when unchanged. Removing a price rule requires explicit Remove for that exact modifier + variant. Existing rules on inactive/deal-only variants remain read-only except for explicit removal.
- Existing `BY_SIZE` options cannot be silently converted to `FREE` or `FIXED`; their price-mode selector is locked. Archive the option and create a replacement to change the pricing model without orphaning legacy rules.
- Group edits and per-product assignment/price edits are separate aggregate saves through the already-existing finite authenticated Staff Admin RPC allow-list. Each write carries the shared revision/idempotency context and verifies its immediate record response plus subsequent read-back.
- The selected product's assignment list is refreshed at the same draft revision after a group update. Unsaved editors are protected against refresh, paging, product changes and opening another editor.

## Existing contracts used

- Reads: `catalog_modifier_groups_list` and `catalog_modifier_assignments_read`.
- Writes: `catalog_modifier_group_upsert` and `catalog_modifier_assignment_upsert`.
- Existing SQL migration: `20261121150452_flame_chick_catalog_modifier_commands_v1.sql`.
- No new migration, table, grant, role, generic CRUD route or service-role browser key was added.

## Remaining acceptance gates

- Browser E2E of Admin/Owner sign-in, modifier group create/edit/archive, product assignment, per-variant price create/update/remove and revision conflicts.
- Disposable/local PostgreSQL integration rehearsal of the exact existing command transactions and audit/read-back behavior.
- Confirm the business-approved selection mode and pricing for each real extras/toppings/sauces group before seeding catalog data.
- `drink_options` volume metadata has a separate relation and no finite Admin command in the reviewed contract; do not claim the generic `volume` variant alone manages drink option metadata.
- Branch-specific product/deal availability overlays are not exposed yet.
- Catalog image upload/replacement/restore/removal remains locked pending separate Storage role and browser recovery acceptance.

## Production safety state

- This work stays on `work/admin-primary-catalog-editor`; it is not merged to `cloudflare/admin-production` or `main`.
- No Production migration, menu data entry, Storage write/delete, catalog import, publication/rollback, Edge Function deployment, Cloudflare Pages deployment, or customer Website/POS/Rider change occurred.
- Do not open or run Supabase Logs / Logs Explorer, and do not alter the Free-plan, no-GST, or other existing Flame Chick production decisions as part of this work.
- Next stage: browser and disposable-DB acceptance, then a separately reviewed release plan. Do not deploy or seed menu data until separately approved.
