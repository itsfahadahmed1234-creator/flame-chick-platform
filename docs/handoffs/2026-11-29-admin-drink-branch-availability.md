# Flame Chick Admin — Drink Options & Branch Availability Continuation

**Checkpoint date:** 2026-11-30  
**Status:** Production SQL migration applied and permission metadata verified; source implementation remains isolated; authenticated Admin browser acceptance pending.  
**Primary editor:** The main Admin Catalog Editor. This work is not part of Catalog V3 Draft.

## 1. Branch and source boundary

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Work branch: `work/admin-drink-options-branch-availability`
- Base: `cloudflare/admin-production` at `383a3f921c9a3bb054da62905ee7e33952adf6b9`
- At checkpoint: 30 commits ahead / 0 behind the production Admin branch.
- Production branch, `main`, Pages deployments and Edge Function deployments were not changed.
- The work branch has not been merged or deployed.

## 2. Implemented in source

### Drinks & volumes

- Added a separate **Drinks & volumes** navigation entry within the primary Admin catalog workspace.
- Reads drink options through a bounded page read (maximum 50 records per request).
- Adds and edits drink size metadata: linked `product_variant_id`, English/Urdu labels, stable `volume_key`, optional positive integer `volume_ml`, active state and display order.
- The editor shows the linked product/variant and its price as reference. **There is no independent drink-option price:** sale price remains on `product_variants.price`.
- Existing drink records can still be edited when their linked variant is outside the currently loaded product pages, without changing that link. A newly selected variant must be present in the loaded product catalog and is checked again by the database command.
- No size records were seeded. Example sizes such as 1 L, 1.5 L and 2.5 L are not pre-created or assigned to products.

### Product and variant branch availability

- Added a **Branches** action to loaded product rows.
- Reads the restaurant’s branch list, current sparse product/variant overrides and their effective availability.
- Uses three states: **Use global default** (clear the sparse override), **Available**, and **Unavailable**.
- An active branch must be explicitly selected before its values are included in a save.
- Resetting overrides on an inactive branch also requires explicit user selection.
- Each submitted branch contains the complete current variant set; the server rejects missing, duplicate, foreign or excessive variant sets.
- Branch availability can narrow global availability only. Neither a product nor a variant can be reactivated when globally inactive/unavailable. A variant cannot be set available beneath a branch-level unavailable product.
- No branch-specific prices are introduced. Existing deal branch availability is not changed by this work.

### Trusted command boundary

Added finite routes in `supabase/functions/flame-chick-staff-admin/catalog-actions.mjs`:

- `catalog_drink_options_list` → `flame_chick_catalog_drink_option_draft_read`
- `catalog_drink_option_upsert` → `flame_chick_catalog_drink_option_upsert`
- `catalog_product_branch_availability_read` → `flame_chick_catalog_product_branch_availability_read`
- `catalog_product_branch_availability_upsert` → `flame_chick_catalog_product_branch_availability_upsert`

The canonical SQL source is `supabase/migrations/20261130032937_flame_chick_admin_drink_branch_commands_v1.sql`, aligned with the recorded Supabase migration version. It adds read/write functions only; no new catalog tables or menu/product/variant seed records. Mutations reuse the existing catalog actor, revision lock, request idempotency and audit-finisher pattern. The actor helper resolves only an active restaurant-wide Admin or Owner. Public wrappers and internal commands are restricted to the authenticated user flow; the functions reject `anon` and `service_role` execution. Browser code receives no service-role key and has no direct table CRUD route.

## 3. Permission compatibility finding

A narrow **read-only metadata** check on the Production project confirmed:

- `anon` and `authenticated` have no direct `SELECT` on `drink_options`, `branch_product_availability` or `branch_variant_availability`.
- The existing trusted `service_role` currently has direct `SELECT` on those tables.

The migration deliberately preserves those existing `service_role` table privileges to avoid changing unrelated trusted backend paths. It verifies the browser-facing `anon` and `authenticated` direct table grants remain absent, and it separately denies `service_role` execution of the new RPCs. No Production permissions were modified by the read-only check.

## 4. Focused verification

- The primary Admin and app-shell JavaScript sources parsed successfully in an isolated JavaScript runtime.
- Staff Admin action-map source parsed after removing module export syntax for the local check.
- The two repository test files were executed through an in-tool JavaScript harness that supplied their source fixtures and assertion methods: **45 focused tests passed, 0 failed**.
- The checks covered route allow-listing, payload mapping, volume metadata validation, existing-link preservation, sparse branch overrides, global availability gates, full variant coverage, explicit branch reset selection, SQL security/audit/revision markers, no direct browser table CRUD, no product/variant seed and primary navigation routing.
- This was **not** the project’s normal Node test runner or a GitHub Actions/CI run. No claim of CI green is made for this branch.

## 5. Production migration and remaining acceptance

- The user explicitly authorized applying the migration so they can test. Supabase apply_migration returned success against Production project adkrxfnawdiljhjaavnj.
- Supabase recorded version 20261130032937, name flame_chick_admin_drink_branch_commands_v1. The repository migration file has been renamed to the matching versioned path above so repository history and remote migration history stay aligned.
- The migration's preflight and post-definition verification blocks completed successfully. It committed its transaction. Post-apply catalog metadata queries confirmed the eight expected public/private function signatures and permission boundaries.
- No catalog row was created, updated, deleted or seeded; none of the new write RPCs was invoked. No order/history row or Storage object was touched.
- Security advisor output included project-wide RLS-enabled/no-policy INFO findings and the existing leaked-password-protection warning; performance advisor output included project-wide unindexed-FK and unused-index INFO findings. The new drink-options supporting index appears unused immediately after creation; it has not been removed.
- No live authenticated Admin browser workflow has been exercised for creating/editing drink metadata, changing branch overrides, stale revisions or failure recovery. The frontend and Staff Admin routing changes remain on the isolated work branch and have not been deployed. Therefore the Production migration alone does not expose the new UI workflows yet.
- No Edge Function deployment, Pages deployment, merge, menu import or publication occurred.

The only connected Supabase project was Production and no development branches were available. The user expressly requested this migration be applied for their test; do not make test catalog writes on Production without a separate explicit test-data authorization. Prefer a genuinely isolated database for further mutation and rollback acceptance.

## 6. Absolute project restrictions

- Never access Supabase Logs Explorer, `query_logs`, any log-query API, Log Ingestion, drains or telemetry surfaces. The historical 102 GB query remains off-limits.
- Keep the Supabase Free plan. No paid upgrade.
- Do not merge this branch, apply the migration, deploy Edge Functions/Pages, publish the catalog or seed menu content without separate approval.
- Do not change Website, POS, Rider, customer order workflows, or Catalog V3 Draft as part of this stage.
- Keep GST/tax deferred.
- Preserve all order and audit history; archive rather than hard-delete.

## 7. Next safe checkpoint

1. Keep the source branch isolated and compare the frontend/Staff Admin command implementation with the now-applied Production database signatures.
2. Before exposing UI in Production, separately review and approve the Edge Function deployment and Admin Pages deployment.
3. Conduct signed-in browser acceptance after those deployments, beginning with read-only drink and branch availability views.
4. For write tests, use a genuinely isolated database or obtain separate explicit authorization for carefully identified reversible Production test records; do not create test catalog rows silently.
5. Do not merge, deploy, publish or perform broader live menu changes automatically.
