# Flame Chick Admin Menu Simplification — Production Release Checkpoint

**Date:** 2026-12-03  
**Status:** PR #28 merged into the dedicated Admin Production branch and the new Admin Pages Production deployment succeeded.

## Release identity

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Pull request: [#28 — Simplify Flame Chick Admin menu and retire V3 draft workspace](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/28) — **merged**
- Source branch: `work/admin-menu-simplification-2026-12-01`
- Target branch: `cloudflare/admin-production`
- Merge commit: `80ad28c110ae780b431165fdc3e31d9cb758af86`
- The merge was a guarded squash merge against the exact reviewed head `05541430ae92aa17aa76c8d1c29233e952296840`. The branch was re-read immediately after merge and confirmed to point at the merge commit. `main` was not modified. Later branch updates have been documentation-only (including `5bf15201c59a5be8f6f558318cc1402b15b6487b`, `e9d302c3887bdc6039d144ed12e897c62e97e1ab` and the current handoff reconciliation commits); they do not alter the released Admin app source.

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
- Product/category/deal image editing continues through the authenticated `catalog-media.js` client and per-user mutation-recovery flow. Accepted source image types are JPG, PNG and WebP, up to 5 MB. Important Website scope: the current public Website consumes product and deal image paths but does not render category artwork; category image uploads alone will not make category photos visible to customers.
- Fixed-price deals support multiple approved choices in a Burger group. The choices are constrained to active, standalone-sellable product variants in the active Chicken Burgers category. The required quantity and base deal price remain fixed; choices map to `INCLUDED` with zero surcharge. Non-Burger groups remain fixed to one exact variant.
- The three known Chicken Burgers (OG Crunch, The Injector, Nashville Fire) are available as choices only when their relevant active catalog records satisfy the editor's eligibility rules. This merge did not change any actual deal composition or catalog record.

## Acceptance state — do not overstate

- Source-level static checks and production build succeeded.
- The connected Admin tab was opened at `2026-12-03T17:07:24Z`, after Cloudflare completed the new deployment at `17:06:59Z`, but its extracted page still showed the previous navigation (Orders, separate Categories/Deals/Extras, Catalog V3, Website Images and Website Settings). This is not safely dismissible as a pre-deployment tab. GitHub source on the latest branch head confirms the served Admin `index.html` loads `catalog-media.js` and `primary-catalog-admin.js` and no longer loads V3 scripts. Cloudflare confirms the canonical production deployment `8afca35d-3c5d-4595-ad89-d4fdbcbee0f5` is successful and built from app merge commit `80ad28c...`; later documentation-only pushes were skipped by the existing `apps/flame-chick-admin/*` path filter. The production domain and immutable deployment URL still require a fresh hard-load check. The web fetch channel could not access either Pages URL, and the browser connector can only read the already-open tab, not hard-refresh or sign in. It is not confirmed whether the observed page was an old in-memory app or a live alias/cache mismatch.
- **User-confirmed visual acceptance (2026-12-04):** the normal Production domain `https://flamechickadmin.pages.dev` displays the simplified sidebar and Menu workspace. The supplied Products view showed draft revision 122, 7 menu categories, 25 products and an existing product image reference. Opening Deals and refreshing returned **all six deal summaries at revision 122**: Little Crunch, Flame Feast, Flame Duo, Flame Hour, Flame Hour — Quarter Broast + Burger + Cold Drink, and Mini Flame.
- **Read-only detail inspection (2026-12-04):** the user opened `Flame Hour — Quarter Broast + Burger + Cold Drink`, deal ID `ead9e533-a775-469a-bbae-d120d358ac1a`, rather than Flame Duo. At revision 122, the form loaded three component groups: fixed Quarter Broast, one Burger group, and fixed drink. That Burger group currently has only one configured option, the generic deal-only `Burger` variant; the form explicitly says it is fixed while only one option is configured. The `+ Add burger choice` control is available, and its product picker lists OG Crunch, The Injector, and Nashville Fire. The `Allow the same burger more than once` group-level control is present, but the copied text does not reveal its checked state. The user did not save; no catalog data changed. This does not prove customer-selectable choices are configured on this deal, nor does it verify Flame Duo or Flame Feast.
- **Read-only Flame Duo inspection (2026-12-04):** the user opened `Flame Duo`, deal ID `c2829d2f-f677-4e4f-8975-1d5bec15ecc8`, at draft revision 122. It contains one Burger component with only the generic deal-only `Burger` option, followed by two fixed included-item groups (the pasted selector options show a Regular product and a 1.5 Ltr drink variant). The Burger group is therefore currently fixed, not customer-selectable. The form offers `+ Add burger choice` and lists OG Crunch, The Injector and Nashville Fire as available products. The copied text does not reveal the exact fixed quantity or checked state of `Allow the same burger more than once`. User did not save; no catalog records changed. This is separate from Flame Hour; Flame Feast remains to inspect.
- **Read-only Flame Feast inspection (2026-12-04):** the user opened `Flame Feast`, deal ID `90899197-8bf3-4b1e-af73-9c358b678def`, at draft revision 122. It has one Burger group with **three configured choices**: OG Crunch, The Injector and Nashville Fire. Each shown choice resolves to the `Regular` variant and the form states that customers choose from these approved Chicken Burgers for each required Burger slot; every choice is included in the fixed deal price. This is the desired three-product allow-list, not three separate fixed Burger groups. The form also shows a fixed first product group and a fixed `1 Ltr · Deal-only` final drink group. The stripped text does not expose the Burger group's fixed quantity or the checked state of its repeat toggle. User did not save; no catalog data changed. Flame Feast is confirmed configured for the three customer choices; Flame Duo and Flame Hour (Quarter Broast + Burger + Cold Drink) remain configured with only a generic Burger option, based on prior read-only inspection.
- Do not claim end-to-end catalog writes or image upload, replacement, restore, cleanup, role denial, or browser recovery acceptance until each is explicitly exercised and verified.
- No image files were provided or uploaded as part of this release. No Storage objects were written/deleted. The existing `flame-chick-media` bucket and authorization policies were not changed.
- All catalog editor saves remain **draft-only**. No publication pointer changed, and the ordinary customer Website continues to read the published catalog. Do not imply that newly edited images or deal options become customer-visible merely by saving a draft.
- The current UI does not add Publish/Rollback controls. Treat publication as a separate, explicit implementation/release gate.
- Compare all six existing deal compositions against the authoritative menu specification before editing any production deal record.

## Production/data boundaries retained

No Supabase migration, Edge Function deployment, catalog record mutation, Storage bucket/policy change, image upload, catalog publication, Website/POS/Rider source change, order, payment, refund, or customer data change was part of this merge. Keep Supabase Free. GST remains deferred.

**Absolute user restriction:** zero use of Supabase Logs Explorer, log-query APIs, Log Ingestion, or log drains. Do not touch these systems in later verification or debugging.

## Next execution

- Read-only inspection now covers three relevant deals. **Flame Feast already has the desired Burger choice configuration:** one Burger group with the three allowed Chicken Burgers products (OG Crunch, The Injector, Nashville Fire), each using Regular and included at no extra charge. Flame Duo and Flame Hour — Quarter Broast + Burger + Cold Drink each currently show a single generic deal-only `Burger` option; those two remain fixed until separately configured. Flame Duo has two fixed non-Burger groups; Flame Hour has fixed Quarter Broast and Cold Drink groups. The pasted forms do not reveal quantity values or repeat-toggle checked states. No saves were made. Do not change Flame Feast; ask/confirm before adding the three-choice allow-list to Flame Duo and Flame Hour. The compact Inspect panel only displays the first option in each group, so it cannot verify multi-choice allow-lists. Improve that inspector and clarify the misleading Deals helper copy in a later grouped UI pass.
2. Inspect existing Menu data and compare all six current deal compositions with the authoritative menu specification, without saving or editing production records.
3. Once the user supplies the intended assets and expressly approves the first Production Storage write, test a controlled **product image** upload and a **deal image** upload through draft save/read-back and the private Website draft preview. The current Website does not render category artwork; adding that rendering is a separate Website task.
4. Treat publication as a separate gate; draft save alone does not make an image customer-visible. Validate the normal Website only after an explicit catalog publication.
5. After product/deal photos are visible on the published Website, deliver the user's Website UI tweaks as one grouped, reviewed pass.

Read this checkpoint together with `PROJECT_HANDOFF.md`, `docs/handoffs/2026-11-28-admin-catalog-and-media-continuation.md`, `docs/handoffs/2026-11-29-admin-primary-catalog-editor-continuation.md`, `docs/handoffs/2026-11-23-newly-published-menu-catalog-spec.md`, and `docs/handoffs/2026-12-01-admin-guided-product-wizard-production-release.md`.
