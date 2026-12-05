# POS Brand Mark and Published Media Refresh — 2026-12-05

## User request

The user asked for a recognizable Flame Chick logo in the POS top navigation tab and reported that POS was not displaying images uploaded to the Supabase Storage bucket even though the Website now displays them.

## Source and branch

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Production base: `release/pos-rider-delivery-optimization-2026-11-28`
- Feature branch: `fix/pos-brand-media-refresh-2026-12-05`
- Draft PR: [#43 — POS: show Flame Chick tab mark and restore published image refresh](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/43)
- Feature branch: `fix/pos-brand-media-refresh-2026-12-05`
- PR #43 squash merge commit: `803f514eeb330b21cdac1f7f5dabc4ae38889c8f`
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

- PR check **POS Arrival Chime and Compact Inbox Status** succeeded: [run 47538747230](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47538747230) (feature-head check; full POS tests, build, Wrangler dry-run).
- **POS History Regression** succeeded: [run 47538747258](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47538747258).
- On release commit `803f514eeb330b21cdac1f7f5dabc4ae38889c8f`, the production POS release checks all passed: POS Worker release run [47539238680](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47539238680), POS arrival/layout [47539238660](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47539238660), POS history [47539238672](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47539238672), isolated Rider Delivery checks [47539238676](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47539238676), and Rider heartbeat regression [47539238659](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47539238659).
- A separate Cloudflare preview build for the different Worker `flame-chick-platform` failed (build `9b8d0aef-1035-445e-89bd-e71e958b5a20`, command `npx wrangler preview`). This was not the `flamechickpos` production release workflow. The dedicated POS production release succeeded.
- No physical printer acceptance or real POS order was performed as part of this UI/media work.

## Production and safety status

- **Merged and deployed on 2026-12-05.** PR #43 was squash-merged to `release/pos-rider-delivery-optimization-2026-11-28` as `803f514eeb330b21cdac1f7f5dabc4ae38889c8f`.
- Dedicated Cloudflare production deployment succeeded: Worker `flamechickpos` **v20**, version ID `439c9009-2e02-422f-9e0f-f0c9a3a0f40e`, deployment ID `24021c71-cfa0-474f-bf9b-aae6d647ce2e`, created `2026-12-05T15:58:34.972179Z` (20:58:34 Pakistan), routing **100% traffic** to v20.
- Production POS URL remains `https://flamechickpos.itsfahadahmed1234.workers.dev`.
- Cloudflare version metadata confirms existing `ASSETS` and `QZ_SIGNING_PRIVATE_KEY` bindings remain attached. The QZ secret value was not read or changed; compatibility date `2026-11-27`, usage model `standard`, and QZ signer route `/api/qz/sign` are retained.
- GitHub `main` remains unchanged at `1036954de8dc9e1ed696069187bd350ffda4968a`.
- No Supabase migrations, Edge Function deployments, Storage bucket/policy/object changes, customer/order/payment/rider data writes or test orders were made.
- The absolute prohibition on Supabase Logs Explorer, log queries, log APIs, sampling and Log Ingestion was respected and remains in force.
- Existing QZ signing secret/bindings remain untouched.
- GST remains deferred.

## Remaining acceptance

- The connected browser's POS tab was already loaded before the v20 deployment and still represented the old HTML at the time of the read-only snapshot. The available browser connection is read-only, so it was not refreshed or modified. User should hard-refresh the live POS tab (`Ctrl+Shift+R`) to fetch the new HTML, favicon and assets.
- Visual acceptance on the user's refreshed browser remains outstanding: confirm the mark inside the POS Orders tab, favicon, several product images, deal images and deal-choice images; verify new catalog paths load after a menu publication refresh.
- Do not submit a test order for this UI check. No physical printer acceptance or real POS order was performed.
