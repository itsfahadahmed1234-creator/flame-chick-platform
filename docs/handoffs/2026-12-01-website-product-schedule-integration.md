# Website product-kind and product-schedule integration

Date: 2026-12-01
Repository: `itsfahadahmed1234-creator/flame-chick-platform`
Work branch: `work/admin-product-variant-deal-scheduling`
Pull request: #17 (open, draft, unmerged)

## Production database migrations applied

These migrations were applied to Flame Chick Production and verified in migration history:

1. `20261201054658_flame_chick_guided_product_types_v1.sql` — persistent `products.product_kind`, integrated with the audited product upsert/read path.
2. `20261201054712_flame_chick_product_schedule_assignments_v1.sql` — global and branch-specific product-to-schedule assignments with Admin/Owner-only commands.
3. `20261201061736_flame_chick_public_product_schedule_snapshot_v1.sql` — immutable publication compiler includes `productKind`, `productScheduleAssignments`, and product-only referenced schedules.

Migration filenames in this branch match the exact versions recorded by Supabase.

## Website and Order API integration

- Website and Order API V3 catalog validators are synchronized byte-for-byte.
- Older immutable V3 publications normalize missing product kind to `STANDARD` and missing product schedules to an empty array.
- New schedule assignments validate product, branch and schedule references, unique product/scope pairs and timezone consistency.
- Website product view hides products outside global or branch-specific schedules using trusted database time.
- Drink variants display configured drink-option names and volume metadata; variant records remain the price authority.
- Deal component choices, including category-driven Burger choices, filter out products outside their own schedules.
- Direct Website checkout independently rejects products outside their assigned schedule using trusted database time.
- Order API pricing source and shared test copy are byte-for-byte synchronized.
- Public read-only menu and catalog preview pass trusted database time into product schedule evaluation.

## Verification

- Focused catalog-contract, menu-view, deal-view and order-pricing suite: **70 passed, 0 failed** in an in-memory V8 harness.
- JavaScript syntax validation passed for all nine changed Website/catalog/order-pricing modules.
- Website and Order API contract copies match exactly; Order API and shared pricing copies match exactly.
- Read-only Production checks confirm the product-kind column and product-schedule table exist, RLS is enabled, no direct table policies or authenticated grants exist, and the public snapshot compiler contains the new fields.

This was not a full `node --test` run or a GitHub Actions pass. Authenticated live-browser acceptance has not been completed.

## Live-state boundary

- Current customer publication remains publication #2, published 2026-11-23 from draft revision 92.
- Current Admin draft is revision 120.
- No draft was published. No products, variants, drink options, schedule assignments, modifiers, deals, orders or Storage objects were seeded or changed for this Website integration.
- No Pages Website or Order API Edge Function deployment was made from this work branch.
- No production branch merge or release; Website/POS/Rider deployments remain unchanged.
- Flame Chick remains on the Free Supabase plan; GST remains deferred.
- Supabase Logs Explorer, log-query APIs and Log Ingestion were not accessed.

## Remaining before customer-facing release

1. Deploy an isolated read-only Website preview from this exact branch and verify desktop/mobile rendering against the current immutable publication.
2. Complete a controlled Admin-to-publication rehearsal for product type, drink variants, global/branch schedules and deal component choices.
3. Deploy the matching Order API runtime and Website only after separate release approval.
4. Review the catalog draft and publish only after approval. Never expose an Admin draft directly to customers.
