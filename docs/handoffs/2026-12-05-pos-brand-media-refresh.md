# POS Brand Mark and Published Media Refresh — 2026-12-05

## User request

The user asked for a recognizable Flame Chick logo in the POS top navigation tab and reported that POS was not displaying images uploaded to the Supabase Storage bucket even though the Website now displays them.

## Source and branch

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Production base: `release/pos-rider-delivery-optimization-2026-11-28`
- Feature branch: `fix/pos-brand-media-refresh-2026-12-05`
- Draft PR: [#43 — POS: show Flame Chick tab mark and restore published image refresh](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/43)
- Feature head at initial CI verification: `f6765867c80c80e8ba58ac040b145811afeb3039`
- GitHub `main` was not changed.

## Delivered in the feature branch

1. **POS tab identity**
   - Existing full Flame Chick wordmark remains in the application top bar.
   - Added the existing compact Flame Chick mark inside the `POS Orders` navigation tab.
   - Added the compact mark as the browser favicon using `/assets/flame-chick-receipt-mark.svg`.
   - No navigation actions or tab visibility behavior were changed.

2. **Shared Supabase Storage image URL resolution**
   - Added `apps/flame-chick-pos/media-url.js`, exported as `FlameChickPosMedia.getPublicUrl`.
   - Uses the established public bucket `flame-chick-media` on the existing Supabase project.
   - Supports published `products/`, `categories/`, `deals/`, and legacy `images/` paths; timestamp-style Admin file names; valid HTTPS image URLs; and safe per-segment URL encoding.
   - Rejects unsupported schemes, traversal segments, unsupported file types, malformed paths and invalid bucket/base configuration.
   - Reused the helper in POS product cards, deal cards and deal-choice images.
   - Added the helper to the Cloudflare POS static-asset allowlist.
   - Did not change bucket visibility, Storage policies, upload code, or stored objects.

3. **Local-first catalog refresh**
   - Previously, `ensureMenu()` rendered an existing IndexedDB V3 catalog and returned without performing the current catalog health/version check.
   - It now renders the cached catalog immediately, then checks for a newer publication in the background.
   - Network reconnection triggers the same background check.
   - On refresh failure, the last verified local catalog remains usable; no local order, table, outbox or payment data is cleared.
   - A newer publication is adapted and persisted through the existing `refreshMenu` path, making newly published image paths available to the POS.

## Read-only investigation

- The published Main catalog returned multiple products with `imagePublished=true` and paths shaped like `products/<product-id>/<image-id>.<extension>`.
- The `flame-chick-media` bucket was confirmed `public=true`; the read-only object count was 27.
- Three representative published product image paths were confirmed to exist in `storage.objects`.
- The Website's rendering code used a more general public Storage base + encoded path approach, while POS had separate, restrictive URL-building code for products, deals and deal choices.
- These findings show the bucket and sampled objects are present; the POS stale cached publication path was a plausible reason newer uploaded image paths were not reaching the existing POS renderer. The user's specific browser IndexedDB contents were not inspected, so the previous local-cache state is not asserted as directly observed.
- Supabase public bucket URL behavior was checked against official documentation: https://supabase.com/docs/guides/storage/serving/downloads

## Automated verification

- PR check **POS Arrival Chime and Compact Inbox Status** succeeded: [run 47510780274](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47510780274/job/145645309832). This workflow runs the full POS Cloudflare test suite (including the new media resolver tests), builds public assets, and performs a Wrangler dry-run.
- **POS History Regression** succeeded: [run 47510780267](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47510780267/job/145645309669).
- A separate PR check named `Workers Builds: flame-chick-platform` failed: [check](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/runs/145643263746). This is not the dedicated production release workflow for the live `flamechickpos` Worker. The POS production deployment workflow is restricted to pushes to the production release branch; this PR remains a draft and no production deploy was run.
- No physical printer acceptance or real POS order was performed as part of this UI/media work.

## Production and safety status

- **Not merged. Not deployed.** Draft PR #43 remains open for user review.
- Production POS Worker remains on its existing deployed version; no Cloudflare Worker settings, bindings, secret values, or traffic assignments were changed.
- No Supabase migrations, Edge Function deployments, Storage bucket/policy/object changes, customer/order/payment/rider data writes or test orders were made.
- The absolute prohibition on Supabase Logs Explorer, log queries, log APIs, sampling and Log Ingestion was respected and remains in force.
- Existing QZ signing secret/bindings remain untouched.
- GST remains deferred.

## Next step

Review draft PR #43 and its passing POS arrival/layout + history checks. Do not merge or deploy until the user explicitly approves production release. After a separately approved release, visually verify the POS Orders tab mark, browser favicon, several published product images, deal images and deal-choice images on the live POS; confirm the menu refresh preserves offline/cached order behavior.
