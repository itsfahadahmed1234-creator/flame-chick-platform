# POS V3 product-kind catalog compatibility — 2026-12-05

## Problem and confirmed cause

After POS Worker v21 and the earlier `productScheduleAssignments` contract correction, the published catalog endpoint and Storage image URL were verified independently:
- `action=catalog` returned HTTP 200 and publication #47.
- The POS static `catalog-v3.js` asset returned HTTP 200 and contains the schedule-assignment correction.
- A published product image URL returned HTTP 200 with `Content-Type: image/png`.
- The V3 validator still rejected the current snapshot because every product row now includes `productKind`, which was missing from the strict `products` row specification.

Read-only database inspection confirmed `public.products.product_kind` is non-null with default `STANDARD` and a CHECK constraint restricting values to: `STANDARD`, `PIZZA`, `BURGER`, `SANDWICH`, `DRINK`, `SHAKE`, `SIDE`, `PLATTER`, `DESSERT`, `CUSTOM`. The current published publication has 25 products; all 25 currently use `STANDARD`. The contract must still accept the complete database enum and reject unknown/missing values.

## Minimal correction prepared

Feature branch: `fix/pos-product-kind-catalog-contract-2026-12-05`

Changed only:
- `apps/flame-chick-pos/catalog-v3.js`
- `apps/flame-chick-website/js/catalog-v3.js`
- `supabase/functions/flame-chick-order-api/catalog-v3.js`
- `tests/fixtures/catalog-v3-fixture.cjs`
- `tests/catalog-v3-contract.test.mjs`

The three contract copies remain byte-identical. The strict V3 product row schema now includes `productKind` with the exact enum enforced by the live database. Test fixtures carry explicit product kinds, and regression tests exercise all 10 allowed values plus missing and unsupported values.

## Safety / scope

No SQL migration, Supabase data write, Storage policy or bucket change, product/image mutation, order/payment/rider mutation, Vercel deployment, Cloudflare production deployment, Worker secret access, or paid upgrade was performed. No Supabase Logs / Log Explorer / log-query tool was used. QZ signing secret and Worker bindings were not read or changed. GitHub `main` was not modified.

## Verification and release status

Source edits are committed on the feature branch. Run the PR CI for catalog contract, POS adapter, complete POS Worker regressions, asset build and Wrangler dry-run. Production release is not authorized by this checkpoint; merge/deploy only after tests pass and the user explicitly asks to deploy.

## Next step

Open and verify the focused PR. Once merged and deployed with explicit release approval, hard-refresh POS, then verify it accepts publication #47, updates the local menu cache from the old `sha256:8062b...` to publication #47's `sha256:e35572...`, and loads its 20 published product images. Five products have no published image and retain the existing placeholder. No test order is required.
