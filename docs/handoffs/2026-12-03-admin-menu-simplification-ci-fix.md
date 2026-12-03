# Flame Chick Admin Menu Simplification — Production Release Checkpoint

**Date:** 2026-12-03  
**Status:** PR #28 merged into the dedicated Admin Production branch and the new Admin Pages Production deployment succeeded.

## Release identity

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Pull request: [#28 — Simplify Flame Chick Admin menu and retire V3 draft workspace](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/28) — **merged**
- Source branch: `work/admin-menu-simplification-2026-12-01`
- Target branch: `cloudflare/admin-production`
- Merge commit: `80ad28c110ae780b431165fdc3e31d9cb758af86`
- The merge was a guarded squash merge against the exact reviewed head `05541430ae92aa17aa76c8d1c29233e952296840`. The branch was re-read immediately after merge and confirmed to point at the merge commit. `main` was not modified.

## Production deployment

- Existing Cloudflare Pages project: `flamechickadmin`
- Project ID: `a3c45111-c12c-401e-8b57-ab5cd364ab3c`
- Production branch remains `cloudflare/admin-production`; root directory remains `apps/flame-chick-admin`.
- New deployment ID: `8afca35d-3c5d-4595-ad89-d4fdbcbee0f5`
- Deployment URL: https://8afca35d.flamechickadmin.pages.dev
- Existing Admin domain: https://flamechickadmin.pages.dev
- Cloudflare reports `environment=production`, exact source SHA `80ad28c...`, and success for queued, initialize, clone_repo, build and deploy stages.
- Cloudflare GitHub check run reported **Deployed successfully** for commit `80ad28c`.
- No replacement Pages project or manual duplicate deployment was created.

## CI and source validation

- PR code/test checks passed on the exact reviewed PR head; the Admin suite reported **217 passed, 0 failed**.
- Post-merge Static Checks completed successfully on merge commit `80ad28c` (Actions run [#47158597055](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47158597055)).
- Cloudflare Pages deployment check succeeded for the same merge SHA.
- The separate root Worker build check associated with the PR head was not the Admin Pages project; the Admin Pages production build/check above is the deployment record relevant to this release.

## What is now in the deployed Admin

- Sidebar destinations are Dashboard, Menu, Delivery Areas, and Staff & Riders.
- Products, Categories/Subcategories, Deals, and Extras/Modifiers are sections inside the single Menu workspace.
- The separate Catalog V3 Draft page, obsolete Orders placeholder, Website Images, and Website Settings screens are removed from the served Admin shell.
- Legacy direct-browser catalog CRUD handlers are removed from the app shell. Catalog reads/writes continue through the authenticated Staff Admin command/RPC path.
- Product/category/deal image editing continues through the authenticated `catalog-media.js` client and per-user mutation-recovery flow. Accepted source image types are JPG, PNG and WebP, up to 5 MB.
- Fixed-price deals support multiple approved choices in a Burger group. The choices are constrained to active, standalone-sellable product variants in the active Chicken Burgers category. The required quantity and base deal price remain fixed; choices map to `INCLUDED` with zero surcharge. Non-Burger groups remain fixed to one exact variant.
- The three known Chicken Burgers (OG Crunch, The Injector, Nashville Fire) are available as choices only when their relevant active catalog records satisfy the editor's eligibility rules. This merge did not change any actual deal composition or catalog record.

## Acceptance state — do not overstate

- Source-level static checks and production build succeeded.
- A Browser tab was available, but its extracted page content still showed the pre-merge navigation and retired V3 labels. It may be a stale already-open tab/cache; it is **not** proof that the newly deployed navigation is visually accepted.
- Manual fresh-load browser acceptance remains outstanding: hard-refresh the existing Admin URL (or open the deployment URL), sign in as Admin/Owner, confirm the four sidebar destinations and Menu sections, then inspect editor open/close/navigation behaviour.
- Do not claim end-to-end catalog writes or image upload, replacement, restore, cleanup, role denial, or browser recovery acceptance until each is explicitly exercised and verified.
- No image files were provided or uploaded as part of this release. No Storage objects were written/deleted. The existing `flame-chick-media` bucket and authorization policies were not changed.
- All catalog editor saves remain **draft-only**. No publication pointer changed, and the ordinary customer Website continues to read the published catalog. Do not imply that newly edited images or deal options become customer-visible merely by saving a draft.
- The current UI does not add Publish/Rollback controls. Treat publication as a separate, explicit implementation/release gate.
- Compare all six existing deal compositions against the authoritative menu specification before editing any production deal record.

## Production/data boundaries retained

No Supabase migration, Edge Function deployment, catalog record mutation, Storage bucket/policy change, image upload, catalog publication, Website/POS/Rider source change, order, payment, refund, or customer data change was part of this merge. Keep Supabase Free. GST remains deferred.

**Absolute user restriction:** zero use of Supabase Logs Explorer, log-query APIs, Log Ingestion, or log drains. Do not touch these systems in later verification or debugging.

## Next execution

1. Perform a fresh-load visual/Admin acceptance on https://flamechickadmin.pages.dev (or the deployment URL above). If the old layout remains after a hard refresh, investigate routing/cache before any further code or data changes.
2. Verify the Menu sections read current catalog data and inspect existing product/category/deal configurations without saving.
3. Exercise the Admin/Owner-only media flow only after the user supplies the intended image files and explicitly authorizes the first real Storage write. Keep a simple reversible/reviewable change and confirm recovery/read-back.
4. Review current deal compositions before configuring the Burger allow-lists. Do not edit catalog records or publish without the corresponding approval.
5. Once image upload and draft preview are accepted, address the explicit catalog publication path, then validate the Website's published image rendering. Website visual/UI refinements remain a separate grouped task after the catalog workflow is working.

Read this checkpoint together with `PROJECT_HANDOFF.md`, `docs/handoffs/2026-11-28-admin-catalog-and-media-continuation.md`, `docs/handoffs/2026-11-29-admin-primary-catalog-editor-continuation.md`, `docs/handoffs/2026-11-23-newly-published-menu-catalog-spec.md`, and `docs/handoffs/2026-12-01-admin-guided-product-wizard-production-release.md`.
