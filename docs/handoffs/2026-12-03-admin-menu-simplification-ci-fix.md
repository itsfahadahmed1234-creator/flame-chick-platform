# Flame Chick Admin Menu Simplification — CI Fix Checkpoint

**Date:** 2026-12-03  
**Status:** Source-only cleanup complete for this review slice; CI green; PR remains a draft and is not merged or deployed.

## Controlling user direction

Keep Flame Chick focused on one understandable Admin panel that manages the existing menu. The primary Menu workspace is the only menu-authoring experience. It must retain Products, Categories/Subcategories, Deals and Extras/Modifiers, including the current product variants/prices, existing fixed deal configurations, and secure catalog media handling. Do not rebuild the Admin app, create another menu data model, or expand into a general-purpose restaurant platform.

The customer Website must continue to display the currently published catalog. Draft saves and the private read-only Admin preview are not publication. Do not expose draft data to ordinary customers or imply that editing alone makes a change live.

## Exact source and review state

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Work branch: `work/admin-menu-simplification-2026-12-01`
- Latest Admin implementation/test commit: `a45bd506d0e9cc0de23eec5fbec0f983a3879a2c`.
- Latest branch HEAD after documentation updates: `98f39da73fc569a1510d40750d50d89884e8953b`.
- Production base branch: `cloudflare/admin-production`
- Production base / merge base: `df37ec17ab2fd09c7fae006893bf3eba87c8cf9b`
- Compare: 12 commits ahead, 0 behind; no rebase is currently needed.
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

- PR workflow run **#461** on the implementation/test commit: [successful](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47134306195).
- Push workflow run **#460** on the same implementation/test commit: [successful](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47134285343).
- A fresh PR workflow was triggered by the final documentation-only handoff update; verify its result before treating the PR branch's latest head as fully green.
- **213 tests passed, 0 failed.**
- JavaScript syntax checks passed.
- Admin static asset and invitation wiring checks passed.
- POS and Rider inline browser scripts parsed successfully.
- Both the PR and push workflow jobs completed with conclusion `success`.

## Production and data boundary

No change was made to `main` or `cloudflare/admin-production`. No PR merge, Cloudflare Pages deployment, Staff Admin Edge Function deployment, database migration, catalog save, product/deal/image mutation, publication, order/payment change, or Storage write occurred in this cleanup/CI correction.

Do not access Supabase Logs Explorer, log-query APIs, Log Ingestion or log drains. Keep the Supabase Free plan. GST remains deferred.

## Known product gaps — do not hide or accidentally expand scope

The cleanup PR explicitly does not add a Publish/Rollback UI. The current primary catalog writes remain draft-only. A proper publication action must be designed against the existing publication validator/snapshot model and the Website/POS consumer contracts; never publish as part of this cleanup.

Flexible customer-choice deal pricing is not implemented by this PR. Existing fixed bundle deals remain the supported current deal model. Before adding customer-choice/surcharge deal types, trace the Admin command contract, Website deal presentation, checkout price validation, and POS order snapshots end-to-end. Do not enable a deal mode merely by changing a UI option.

The current primary catalog includes product variants/prices, reusable modifiers, category/subcategory management, fixed deals, drink-volume metadata, and availability controls. Any further simplification must preserve the current menu's actual data and the exact six deal compositions in the authoritative menu specification.

## Next step

Keep PR #28 in draft for review. The next implementation slice should be a focused, source-backed gap review of the current primary Menu editor against the actual Flame Chick menu and the user's required deal configuration. Distinguish:
- already working and to be preserved;
- current-menu capability that is incomplete or broken;
- future flexibility that requires coordinated Website/Order API/POS pricing work.

Do not start a second editor or add advanced features before that gap review. Do not merge or deploy without the separate release decision.

## Required handoff reading

Read this file, the latest top section of `PROJECT_HANDOFF.md`, and:
- `docs/handoffs/2026-12-01-admin-guided-product-wizard-production-release.md`
- `docs/handoffs/2026-11-29-admin-primary-catalog-editor-continuation.md`
- `docs/handoffs/2026-11-28-admin-catalog-and-media-continuation.md`
- `docs/handoffs/2026-11-23-newly-published-menu-catalog-spec.md`
