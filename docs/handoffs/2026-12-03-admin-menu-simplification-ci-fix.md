# Flame Chick Admin Menu Simplification — CI Fix Checkpoint

**Date:** 2026-12-03  
**Status:** Admin simplification and Burger-choice restoration are source-only changes on the review branch; CI green (217/217); PR remains a draft and is not merged or deployed.

## Controlling user direction

Keep Flame Chick focused on one understandable Admin panel that manages the existing menu. The primary Menu workspace is the only menu-authoring experience. It must retain Products, Categories/Subcategories, Deals and Extras/Modifiers, including the current product variants/prices, existing fixed deal configurations, and secure catalog media handling. Do not rebuild the Admin app, create another menu data model, or expand into a general-purpose restaurant platform.

The customer Website must continue to display the currently published catalog. Draft saves and the private read-only Admin preview are not publication. Do not expose draft data to ordinary customers or imply that editing alone makes a change live.

## Exact source and review state

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Work branch: `work/admin-menu-simplification-2026-12-01`
- Latest Admin implementation commit (Burger-choice editor): `2924ad69105348ba28cc7211a85894bb56eb6239`.
- Latest Admin regression-test commit / PR head: `20260c37686dd54aff927725d66d661e63dafa23`.
- Production base branch: `cloudflare/admin-production`.
- Production base / merge base: `df37ec17ab2fd09c7fae006893bf3eba87c8cf9b`.
- PR #28 remains open and draft. The code/test workflow is green on the exact current PR head; no merge or deployment has occurred.
- Pull request: [#28 — Simplify Flame Chick Admin menu and retire V3 draft workspace](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/28)
- PR state: open, draft, mergeable. Keep it unmerged until the user has reviewed/accepted the simplified Admin and a separate release decision is made.

## Cleanup included in PR #28

- Sidebar destinations are limited to Dashboard, Menu, Delivery Areas, and Staff & Riders.
- Products, Categories, Deals, and Extras are sections inside the one Menu workspace.
- The separate Catalog V3 Draft screen, old Orders placeholder, and inactive Website Images / Website Settings screens are removed from the served Admin interface.
- Obsolete direct-browser catalog CRUD and old media/settings handlers are removed from the Admin shell.
- The existing authenticated Staff Admin catalog command/RPC path remains the source of catalog reads and writes.
- The shared catalog save/recovery mechanism and its pending-mutation key are preserved.
- The secure catalog media client/recovery service remains served under the neutral `catalog-media.js` name.
- Retired V3 importer/workspace code is retained under `scripts/lib` for internal tests and disposable QA only; the authoritative review-only menu draft remains under `ops/catalog-drafts`.
- The current Dashboard summary, Delivery Areas shared modal, Staff workflows and existing primary catalog editor remain in place.
- Product-kind choices are simplified to Flame Chick-relevant kinds, while an existing legacy kind is retained when editing a saved product.

## CI failure and correction

The first PR check failed because three tests still expected the pre-cleanup navigation and HTML:

1. `tests/admin-dashboard-api.test.mjs` expected the old allowlist containing the retired `catalog-v3`, separate `categories`, `deals` and `modifiers` pages. It now asserts the four supported navigation destinations: `dashboard`, `staff`, `delivery`, and `menu`.
2. `tests/catalog-v3-admin.test.mjs` expected the same old route list. It now verifies the Admin/Owner role guard and the simplified four-page allowlist.
3. `tests/primary-catalog-admin.test.mjs` had over-escaped file-name regexes. It now correctly checks that `primary-catalog-admin.js` is included exactly once and that the retired V3 page scripts are not in the public HTML.

The tests were updated to describe the current source rather than weakening security or feature checks.

## Verified checks

- PR workflow run **#477** on current PR head `20260c37686dd54aff927725d66d661e63dafa23`: [successful](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47143115902).
- **217 tests passed, 0 failed.**
- JavaScript syntax checks passed.
- Admin static asset and invitation wiring checks passed.
- POS and Rider inline browser scripts parsed successfully.
- Burger-choice-specific tests passed, including multiple allowed options, `INCLUDED`/zero-surcharge mappings, edit/read-back preservation, and repeat behavior.

## Production and data boundary

No change was made to `main` or `cloudflare/admin-production`. No PR merge, Cloudflare Pages deployment, Staff Admin Edge Function deployment, database migration, catalog save, product/deal/image mutation, publication, order/payment change, or Storage write occurred in the cleanup or Burger-choice restoration. Manual browser acceptance remains outstanding.

Do not access Supabase Logs Explorer, log-query APIs, Log Ingestion or log drains. Keep the Supabase Free plan. GST remains deferred.

## Known product gaps — do not hide or accidentally expand scope

The cleanup PR explicitly does not add a Publish/Rollback UI. The current primary catalog writes remain draft-only. A proper publication action must be designed against the existing publication validator/snapshot model and the Website/POS consumer contracts; never publish as part of this cleanup.

**Customer-selectable Burger choices inside fixed-price bundles are now represented in the primary Admin editor.** A Burger component group may contain a list of active allowed product variants; the customer chooses the required Burger slot(s) from that allow-list. The bundle base price and required quantity remain fixed, and every configured option maps to `INCLUDED` with zero surcharge. Non-Burger component groups still allow only one exact product/variant.

The Admin restricts multi-choice Burger options to active, standalone-sellable variants in the active `Chicken Burgers` menu category. Existing single-option deal-only Burger placeholders remain fixed until the restaurant explicitly changes that group to customer-choice. The Website V3 deal view/configurator, trusted Order API pricing and POS deal path already contain allowed-option selection/validation support; existing source tests cover category-backed burger selection and zero-surcharge order pricing. This Admin patch does not change any actual deal/catalog records or publish a menu.

**Still disabled:** paid burger upgrades, selection-dependent price changes, discount/promotion deals, and arbitrary customer-choice pricing. These require a separate end-to-end pricing/quote/order/POS design and must not be enabled through Admin UI alone.

The current primary catalog includes product variants/prices, reusable modifiers, category/subcategory management, fixed deals, drink-volume metadata, and availability controls. Any further simplification must preserve the current menu's actual data and the exact six deal compositions in the authoritative menu specification.

## Next step

Keep PR #28 in draft for review. Next perform manual Admin browser acceptance of the simplified Menu editor, especially creating/editing a Burger group, adding/removing allowed choices, choosing Chicken Burgers variants, verifying repeat constraints, saving and reopening without losing choices. Then review the current six deal compositions against the authoritative menu source. Do not change Production deal data, publish, merge or deploy as part of this review. Paid upgrades and variable-price deals remain a separate future scope.

## Required handoff reading

Read this file, the latest top section of `PROJECT_HANDOFF.md`, and:
- `docs/handoffs/2026-12-01-admin-guided-product-wizard-production-release.md`
- `docs/handoffs/2026-11-29-admin-primary-catalog-editor-continuation.md`
- `docs/handoffs/2026-11-28-admin-catalog-and-media-continuation.md`
- `docs/handoffs/2026-11-23-newly-published-menu-catalog-spec.md`
