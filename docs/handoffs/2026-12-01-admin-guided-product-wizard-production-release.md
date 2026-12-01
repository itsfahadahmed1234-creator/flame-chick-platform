# Admin Guided Product Wizard — Production Release Handoff
**Date:** 2026-12-01  
**Status:** Deployed to Production; post-deploy authenticated browser acceptance remains outstanding.

## Release result
- Pull request: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/23
- Merge commit: `2ddc71f6da8e25adf3912ba83f65ef5a2c87d285`
- Production branch: `cloudflare/admin-production`
- Admin Pages host: https://flamechickadmin.pages.dev
- Canonical Pages deployment: `5f1c858b-7297-4707-b96b-8d642e953f6f`
- Deployment URL: https://5f1c858b.flamechickadmin.pages.dev
- Cloudflare reported all deployment stages successful; canonical deployment commit matches the merge commit.
- Admin Static Checks: run #444, `46670716309`, conclusion `success`:
  https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46670716309

## Deployed application changes
The primary Admin Catalog Editor now has the guided product setup and corresponding command support:
- Product kinds: Standard, Pizza, Burger, Sandwich/Wrap, Drink, Shake/Smoothie, Side/Extra, Platter/Meal, Dessert and Custom.
- Variant pricing remains attached to the exact product variant. Drink display names, volume keys and millilitre metadata are saved against that variant; the metadata does not replace the variant's price.
- Product schedule UI supports global schedule assignments and read-back verification. Website and Order API already consume and enforce the published product schedule.
- Product/variant branch availability editor and its existing secure command workflow remain available.
- Customer-choice and discount/promotion deal types remain disabled. Supported fixed bundles and time-limited fixed bundles remain the only deal creation formats in this wizard.
- Existing modifier assignment, media, product editing, deal editing and primary catalog navigation paths are preserved.
- Admin `app.js` now checks the primary catalog workspace `canSwitch()` before changing active navigation, preventing an open unsaved editor from being stranded.

## Backend deployment
- Supabase Edge Function `flame-chick-staff-admin`: **version 18**, active, `verify_jwt=true`.
- Only the two finite server command mappings for product schedule assignment read/upsert were added to `catalog-actions.mjs`. Existing function entrypoint, origin policy, dashboard actions and invitation actions were kept byte-identical to the currently deployed version 17 sources.
- The production Admin origin was already allow-listed; no CORS/origin policy change was needed.
- Order API remains **version 16**, `verify_jwt=false` as previously configured for guest checkout. Its source/hash was not changed by this Admin release.
- Website Pages canonical deployment remains the earlier Product Schedule integration release at commit `5b6dde69b2bd46d9de0d5f2d454989e81c9958a7`. This Admin task did not create another Website deployment.

## Database and catalog safety
- The exact migration source files are now tracked in the Admin production branch:
  - `20261130032937_flame_chick_admin_drink_branch_commands_v1.sql`
  - `20261201054658_flame_chick_guided_product_types_v1.sql`
  - `20261201054712_flame_chick_product_schedule_assignments_v1.sql`
- These migrations had already been applied in Production before this release. No migration was run or reapplied during this task.
- No products, variants, drink options, schedules, branch overrides, deal contents, images or orders were created or modified during deployment.
- No draft publication, rollback or publication-pointer change was performed. Admin edits continue to save only to the unpublished catalog draft; customers still see the current immutable publication until a separate catalog review and approved publish/cutover.
- No Storage upload, deletion or restore was performed.
- GST remains deferred.

## CI correction history
The first Admin workflow attempts caught stale test source references to migration filenames no longer matching the Production migration history and navigation assertions copied from a newer Admin UI branch. Tests were aligned to the exact applied migration IDs and actual production navigation. The navigation guard was implemented in Admin `app.js`, not papered over by weakening the regression test. The final run #444 passed all Admin static checks, page asset/invitation checks, and POS/Rider inline-script syntax checks.

## Not yet completed
Authenticated desktop/mobile browser acceptance of the newly deployed production Admin UI has not been performed in this handoff. No test save or image upload was made against Production. Before entering real catalog content, open the production Admin as an authorized Admin/Owner and verify:
1. Primary catalog Products, Categories, Deals and Modifiers tabs load and switching is blocked while a modal editor is open.
2. Product creation wizard shows all expected product kinds.
3. Drink variant rows allow display label, volume key and millilitre metadata, with price still set on the same variant.
4. Product schedule editor can read and show existing assignments without writing; branch availability screen loads existing overrides.
5. Close/Escape works while an editor is open; do not save a test record merely to validate the UI.

If live save/upload acceptance is required, first use a safe controlled test plan. Do not invent menu records or use production catalog rows as test fixtures. Keep the unpublished draft separate from customer publication.

## Hard restrictions carried forward
- Never open or query Supabase Logs Explorer, log-query APIs, dashboards or log records.
- Never access or change Supabase Log Ingestion or log drains.
- No paid plan upgrades; keep Supabase on Free.
- No main branch edits; future work must use an isolated branch and PR.
- Do not expose service-role credentials, enable generic table CRUD, seed catalog data, or publish the draft without separate approval.
- Preserve orders/history; GST remains deferred.

## Next task
Perform authenticated visual/browser acceptance of the production Admin Guided Catalog Wizard without saving data. Then, after the user provides or approves real menu values, use the Admin workspace to author the unpublished draft, review it, and plan a separately approved publication/cutover.
