# POS product schedule assignment schema fix — 2026-12-05

## Summary

The production POS was still showing product-image placeholders after POS Worker v20 because its published V3 catalog refresh rejected the new `productScheduleAssignments` top-level collection. The catalog endpoint itself was healthy and returned publication #47 successfully; snapshot validation returned `FIELD_UNKNOWN` at `$.productScheduleAssignments`, which prevented adaptation and the IndexedDB cache replacement.

The fix adds the published product-schedule assignment collection to the canonical V3 contract and its two identical runtime copies, with strict row, reference, duplicate-scope and timezone validation. It does not change product availability resolution or any POS screen, order, price, image URL, or schedule-display behavior.

## Root cause evidence

- Published catalog publication: **#47**
- Publication ID: `413ddedf-a1c2-4fd6-9686-ba13035581cc`
- Snapshot SHA-256: `e3557223ea21f58ae46f7582513d049fd8962f2f37592dd50063e67da26b4651`
- Catalog health and catalog requests both returned HTTP 200 and `ok: true`.
- The failing POS validator reported:
  - path: `$.productScheduleAssignments`
  - code: `FIELD_UNKNOWN`
  - message: `Field is not part of catalog schema V3.`
- Read-only database inspection confirmed the public catalog compiler emits rows with the fields `assignmentId`, `productId`, `branchId`, `scheduleSetId`. Publication #47 currently contains an empty array for this collection.
- The published catalog contains 25 products; 20 have `imagePublished: true` and published Storage paths. All 20 matching public-bucket objects were present in the earlier read-only audit. No Storage change was required.

## Code correction

PR [#45](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/45) was squash-merged to `release/pos-rider-delivery-optimization-2026-11-28`.

- Merge commit: `b454aff5ad31ad64fe18f7ec23ccc44332520d63`
- Tested PR head: `19c0b2f506d6d2633dc35fb4e4b1c6dab7baa812`
- Feature branch: `fix/pos-product-schedule-catalog-contract-2026-12-05`

Changed files (7):
1. `apps/flame-chick-website/js/catalog-v3.js` — canonical shared V3 contract.
2. `apps/flame-chick-pos/catalog-v3.js` — POS runtime copy.
3. `supabase/functions/flame-chick-order-api/catalog-v3.js` — Order API runtime copy.
4. `tests/fixtures/catalog-v3-fixture.cjs` — required empty collection and fixture ID.
5. `tests/catalog-v3-contract.test.mjs` — valid, malformed, duplicate, unresolved reference, and timezone-scope regressions.
6. `tests/pos-catalog-v3-adapter.test.mjs` — POS adapter regression proving product projection remains intact with an assignment.
7. `apps/flame-chick-pos/package.json` — runs catalog-contract and adapter tests as part of POS CI.

The contract remains fail-closed. It requires the collection to be an array, validates each row's four exact fields, rejects duplicate assignment IDs and duplicate product/global-or-branch scopes, checks referenced product/branch/schedule records, and enforces the same timezone scope as the existing deal schedule assignments. No product-schedule runtime filtering/availability behavior was introduced.

## Verification

- PR CI: [run 47543882827](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47543882827) — **success**. Full POS Cloudflare and UX regression suite, asset build and Wrangler dry-run passed.
- Production release: [run 47544621392](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47544621392) — **success**. POS tests, allowlisted asset build, Wrangler production bundle dry-run and Worker deployment all passed.
- Pull request #45 merged with expected head SHA `19c0b2f506d6d2633dc35fb4e4b1c6dab7baa812`; no branch drift was included.

## Production deployment

- Worker: `flamechickpos`
- Production URL: https://flamechickpos.itsfahadahmed1234.workers.dev
- Worker version: **v21**
- Version ID: `9739548b-6490-47b1-9e4a-467e5bb3e263`
- Deployment ID: `68cf1184-5c3a-4851-b4e3-6ed99168d20a`
- Deployment created: `2026-12-05T16:53:58.828911Z` (`2026-12-05 21:53:58.828911` Asia/Karachi)
- Routing: **100%** to v21
- Cloudflare Worker settings read back after release:
  - Compatibility date: `2026-11-27` (unchanged)
  - Usage model: `standard` (unchanged)
  - Bindings: `ASSETS` and `QZ_SIGNING_PRIVATE_KEY` (both present)
- The QZ signing secret value was not read, rotated, overwritten, or changed.

## Scope and safety

- GitHub `main` remains unchanged at `1036954de8dc9e1ed696069187bd350ffda4968a`.
- Only the active POS release branch received the application fix. The follow-up handoff commit changes documentation only.
- No Supabase migration, function deployment, data write, Storage object/bucket/policy change, order/payment/rider mutation, customer data operation, Vercel deployment, or paid-plan change was performed.
- The prohibition on Supabase Logs Explorer, log queries, log APIs, sampling and Log Ingestion was respected; none were used.
- GST remains deferred.

## User-side acceptance

The connected browser tab existed before v21 and is read-only from this workflow. Hard-refresh the live POS (`Ctrl+Shift+R`) to load v21, then allow its background published-catalog refresh to finish. Expected behavior: the system panel should no longer say `catalog update check unavailable`, the local menu should be updated to publication #47, and products with `imagePublished: true` should resolve their Storage image paths. Five of 25 products have no published image and will continue to use the existing placeholder. No test order is required.

## Next step

User should refresh the live POS and verify several published product images. If the menu status still reports a refresh error, collect only the visible browser diagnostic output for the catalog functions; do not use any Supabase log facility.
