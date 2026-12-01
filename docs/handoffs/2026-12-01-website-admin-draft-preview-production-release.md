# Website Admin Draft Preview — Production Release Handoff

**Date:** 2026-12-01  
**Status:** Deployed to Customer Website Production; authenticated Admin/Owner browser acceptance remains pending.

## User request
Make the customer Website show the actual changes saved from Flame Chick Admin so the user can inspect the latest draft before publication.

## Production access
- Private preview URL: **https://flamechick.pages.dev/admin-draft-preview.html**
- Public Website: https://flamechick.pages.dev
- Page is a separate noindex/nofollow route; it is not linked into the ordinary customer navigation.
- Sign in with an existing Flame Chick **Admin or Owner** email/password. Manager/Cashier/Rider and ordinary customer sessions cannot read the draft.
- After editing/saving in Admin, press **Refresh draft** on this page to load the newest saved Admin draft revision.

## Deployment
- Website Pull Request: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/26
- Squash merge commit: `11fa656973549b978e5f8bfecde9755e7caa9042`
- Website production branch: `work/website-reliability-phase1-review`
- Cloudflare Pages deployment ID: `15669382-a36e-4f07-a4a5-5dff0ea2e5ab`
- Production deployment URL: https://15669382.flamechick.pages.dev
- Cloudflare confirmed all stages (queued, initialize, clone, build, deploy) successful. Canonical Pages pointer now refers to this deployment.
- Website Static Checks: run `46686396869`, conclusion `success`:
  https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46686396869

## Backend authorization and release
- Staff Admin Website CORS origin allowlist change: PR #24, merge commit `55781d4a5593186c1c60a6578be0b10cb4e746f9`.
- Read-only Website API scoping: PR #27, merge commit `df37ec17ab2fd09c7fae006893bf3eba87c8cf9b`.
- Supabase Staff Admin Edge Function: **version 20**, active, `verify_jwt=true`.
- Exact Website origin `https://flamechick.pages.dev` is CORS-allowed. No wildcard domains are enabled. The Website origin cannot use the Staff Admin GET/list route or any other Staff Admin action; it can POST only the dedicated `catalog_preview` action.
- `catalog_preview` maps a fixed resource allowlist to existing catalog **read-only** RPCs: categories, subcategories, products, modifier groups, deal collections, schedules, drink options, deals, product modifier assignments, branch product availability, product schedule assignments, schedule details and deal details.
- Unknown resources, arbitrary fields, upserts, publish/rollback and all other Staff Admin actions are rejected for the Website origin.
- Every underlying database read still derives `auth.uid()` and independently checks Admin/Owner. CORS is not authorization.
- No service-role key is in browser source. Website auth access/refresh tokens are held in page memory only, not localStorage/sessionStorage/cookies; sign-out calls Auth logout.

## What the preview displays
- Menu products and exact product types, names (English/Urdu), descriptions, images, categories and subcategories.
- Variant prices remain attached to the exact product variants.
- Drink-size display name and volume metadata (including millilitres) appears alongside the price on the matching variant.
- Product active/archive and available/unavailable status.
- Category list and category media.
- Deal collections and deals, status, price, exact included product variants/quantities, and schedule details.
- On-demand product details: modifier groups/options and exact per-variant price rules, branch-specific availability and product schedule windows.
- Draft revision number, bounded pagination and revision consistency checks prevent mixing records from different saved revisions.
- Preview is read-only: no cart, quote, checkout, payments, Order API, order creation or catalog writes exist in this page.

## Data / deployment safety
- No migrations were applied or reapplied.
- No products, variants, drink options, categories, modifiers, deals, schedule assignments, branch overrides, images or orders were created or modified during this release.
- No catalog publication, rollback or publication pointer change was made. Customer-facing storefront remains on the current published catalog; draft preview is a separate protected route.
- Website homepage/menu/checkout and the Order API source were not changed by this preview task. Staff Admin Edge Function was narrowly updated as described above.
- No Supabase log query, Logs Explorer, Log Ingestion or log drain was accessed.

## Remaining acceptance step
The CI and Cloudflare deployment are green, and the deployment file inventory confirms `/admin-draft-preview.html`, `/css/admin-draft-preview.css` and `/js/admin-draft-preview.js` are present. I could not perform a signed-in real-browser acceptance with the user's Admin credentials during deployment.

Before relying on the preview:
1. Open https://flamechick.pages.dev/admin-draft-preview.html
2. Sign in with the existing Flame Chick Admin/Owner credentials.
3. Confirm Products/Categories/Deals load and the revision label is visible.
4. In Admin, edit and save one already-existing safe draft field (do not publish), return to the preview and press Refresh draft; verify the updated value appears.
5. Inspect one product detail and one deal detail to confirm their modifier/schedule/branch details load.
6. Sign out and verify the preview returns to the login screen.

Do not create a disposable production menu item just for acceptance. Do not publish the draft.

## Restrictions carried forward
- Absolutely no Supabase log queries or Log Ingestion access.
- Keep Supabase on Free; no paid upgrades.
- Do not modify `main`; keep future work on isolated branches/PRs.
- Do not seed catalog values, use service-role keys in browser code, enable direct table CRUD, or publish the menu without separate approval.
- Preserve all order/history records. GST remains deferred.
