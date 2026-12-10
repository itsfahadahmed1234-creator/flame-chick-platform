# Flame Chick — Cross-Branch New-Chat Continuation Handoff

Date: 2026-12-10
Repository: `itsfahadahmed1234-creator/flame-chick-platform`
Canonical owner: `itsfahadahmed1234-creator` (keep the full spelling, including `ahmed`)
Default branch: `main`

> Read this file first when opening a new chat. Then read the detailed handoff for the task being resumed. This is a cross-branch index, not permission to merge, deploy, mutate Production, or edit `main`.

## 1. Immediate task and current working state

The most recent operational work is the POS Dine-in offline payment / table amendment candidate:

- Draft PR [#61](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61), title: **POS: fix exact Dine-in check verification and add append-only table items**.
- Work branch: `fix/pos-dinein-table-amendments-2026-12-09`.
- Latest recorded branch head after the 2026-12-10 POS reliability follow-up and handoff updates: `26ff321d154c9638d332091640282822c58c0279` (documentation-only commits follow the validated code/test head `d9c43acb3186c5a55a87b38df4f482772d4a7c64`).
- Target: `release/pos-rider-delivery-optimization-2026-11-28`.
- PR is **open, Draft, unmerged**. Do not merge or promote without the user's explicit approval.
- Detailed implementation, offline queue semantics, full acceptance checklist and test evidence: [`docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md`](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/blob/fix/pos-dinein-table-amendments-2026-12-09/docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md).

### POS review build — version 29 published for read-only browser review

The review-only upload is now successful. The first attempt failed authentication, but this was corrected in a workflow-only commit. Do not treat the earlier token failure as still blocking.

- The four project-owned PR workflows passed on PR head `bd60cb54a0e2d099257585dd34dc64761b307a12`: local Supabase Dine-in recovery run `48487531694`; POS session/Dine-in promotion run `48487531713`; arrival/layout run `48487531824`; offline-history run `48487531667`. The push promotion run `48487523973` also passed.
- The first review upload attempt `48487523999` failed at Cloudflare token verification (HTTP 400, code 9106). This was corrected in workflow-only commit `32cec33f837f2cff99cd5897d40ff4571d967d87`; only `.github/workflows/deploy-flame-chick-pos-review-version.yml` changed for that fix. No token value was exposed.
- Successful review upload run: [`48497782056`](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48497782056). All steps passed, including complete POS regression suite, public asset build, Wrangler dry-run and the version-only upload.
- **Review URL:** [https://dinein-review-flamechickpos.itsfahmed1234.workers.dev](https://dinein-review-flamechickpos.itsfahmed1234.workers.dev).
- Cloudflare version: **29**, ID `601b7644-b374-4ace-87a1-b351368fd22f`, created `2026-12-10T07:41:46.829429Z`, `has_preview=true`, alias `dinein-review`.
- **Production traffic was not changed:** live POS deployment remains 100% on version 28, ID `955d7b9d-9cbd-4e97-8045-9062771930ef`. No version 29 deployment or traffic-percentage change was made.
- Existing `ASSETS` and `QZ_SIGNING_PRIVATE_KEY` binding presence, compatibility date `2026-11-27`, and `standard` usage model were retained. The QZ signing secret value was never read, exposed, changed, replaced or regenerated.
- The review version connects to the existing **Production Supabase resources**. It is code-isolated review, not a test database. Until the user explicitly authorizes a controlled operational test, limit review to page loading, Tables visibility, saved-check inspection/reopening and UI state. Do not save item changes, take payment, close tables, create checks or otherwise write Production data.
- Public DNS/browser reachability of the preview URL could not be verified from the execution environment because external DNS resolution was unavailable. Cloudflare's authenticated API confirms the uploaded preview version and alias. The user should open the URL to verify browser reachability.
- A separate Cloudflare Workers Builds check for the `flame-chick-platform` Worker still fails because its configured `npx wrangler preview` invocation has no `previews` block. This produced no preview artifact or deployment and is **not** the successful POS review-version upload. Do not add a previews block without a separate resource/binding-isolation review.
- PR #61 remains **open, Draft and unmerged**. Do not merge or change live traffic before user browser review and explicit approval.

### Next POS step

Open the review URL using an authorized POS account and perform read-only review first: confirm the page loads, Tables view appears, and a saved existing check can be inspected/reopened without writing. Because it shares Production backend resources, do not create orders, append items, collect payments or close tables until the user explicitly authorizes that operational test. Browser acceptance remains outstanding; no production release is authorized by the review upload.

### Current Dine-in behavior requirement (important)

The 2026-12-10 design supersedes the older behavior that kept the current terminal's table occupied until Production acknowledged payment:

- For an already-saved check, temporary connectivity loss may permit reopening only when the terminal has a previously verified, cached, active and unpaid Production Dine-in check. Authorization errors, identity/revision mismatches, paid/terminal checks and business errors remain fail-closed.
- Multiple offline add-on saves are immutable, ordered revision operations in this terminal's IndexedDB. Already-sent kitchen lines cannot be deleted, changed or reduced; only additive items / quantity increases are supported.
- Once the cashier explicitly confirms **Confirm Payment & Close Table**, POS atomically persists the locally Paid/Completed order and stable payment intent in IndexedDB, then releases the table **on that terminal**. Receipt must say **PAID LOCALLY · SYNC PENDING** until Production confirms it.
- Reconnection sends each append in order, attaches payment only to the final append (or safely replays the exact last accepted revision), and clears pending state only after exact Production confirmation of Completed/Paid, the expected amount and method, and zero balance.
- A same-table sync barrier prevents a newer local check from reaching Production before an older offline-paid check. Other terminals continue to see the older Production row as occupied until it syncs; this is expected because unsynced IndexedDB state is device-local.
- A half-synced initial create must be recovered using the exact authenticated branch-scoped `local_order_id` lookup and the saved immutable initial snapshot. Never blindly resubmit and create a duplicate. Ambiguous or non-additive conflicts are preserved for Manager review.
- This offline payment/table release behavior applies **only to Dine-in**. Online Delivery's rider dispatch/delivered → cashier-entered payment → Production-confirmed completion flow remains unchanged.
- Clearing browser site data, device loss or storage corruption before sync can destroy local unsent records. Preserve the POS browser/device until pending sync is resolved.

## 2. Website — V2 default-branch / V3 production-branch divergence (verified 2026-12-10)

This is a real source-branch discrepancy, not evidence that the live Website has rolled back to V2.

### Repository default branch `main`

- `main` is confirmed as the repository default branch.
- `apps/flame-chick-website/index.html` loads `js/catalog.js` and invokes the old `window.HfpCatalog.load()` path (`index.html` script include around line 564; old loader around line 1046; startup call near line 1503).
- The default branch therefore still expects the legacy V2 catalog client/contract.
- Do not modify `main` while reconciling this discrepancy.

### Cloudflare Website production source line

- Current Website source branch: `work/website-reliability-phase1-review`.
- Latest verified branch head: `6a2a8fe0b96ceebf6b281f599c5d012a4f49c652` (2026-12-05).
- Customer Website address: [https://flamechick.pages.dev](https://flamechick.pages.dev).
- This source line uses the V3 catalog and ordering flow. Its `index.html` includes `catalog-v3.js`, `catalog-v3-client.js`, `branch-fulfilment-v3.js`, `catalog-v3-view.js`, `catalog-v3-deal-view.js`, `catalog-v3-deal-configurator.js`, `preview-checkout-guard.js` and `website-order-v3.js`.
- The Website V3 startup uses `FlameChickCatalog`; the old V2 `js/catalog.js` is present in the directory but is not in the production branch's script include list.
- The current production branch includes an unused/legacy helper function that also calls the V3 catalog API; do not mistake that helper for the V2 client.
- Verified source links: [default `main` index.html](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/blob/main/apps/flame-chick-website/index.html), [V3 Website branch index.html](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/blob/work/website-reliability-phase1-review/apps/flame-chick-website/index.html).
- No Website source, database, deployment, DNS or catalog data was changed during the 2026-12-10 inspection.

### Next Website work

Treat V3 on `work/website-reliability-phase1-review` as the current Website implementation. When the user asks to reconcile the default frontend, first perform a source/dependency comparison and propose a small reviewed PR to align `main` with the known V3 flow. Do not merge the entire branch blindly, do not push directly to `main`, and do not change the live Pages production branch as part of a source-only reconciliation.

Detailed branch-divergence record: [`docs/handoffs/2026-12-10-website-catalog-v2-v3-branch-divergence.md`](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/blob/work/website-reliability-phase1-review/docs/handoffs/2026-12-10-website-catalog-v2-v3-branch-divergence.md).

## 3. Admin — delivered and user-confirmed

### Delivery-area deactivation / reversible archive

- Production Admin source branch: `cloudflare/admin-production`.
- PR [#60](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/60) merged at `e05f2c03ec9092352c811795dfe56a911082cab9`.
- Production schema migration `flame_chick_delivery_area_archive_v1`, ledger version `20261209104705`, adds `delivery_areas.is_archived boolean NOT NULL DEFAULT false`.
- Existing Order API is ACTIVE at version 21; it was produced by taking the actual deployed v20 bundle and adding the customer-area `is_archived=eq.false` filter. Before any future Order API redeploy, reconcile the deployed v21 snapshot against repository source because source drift existed.
- Cloudflare Pages project `flamechickadmin` deployed merge commit `e05f2c03...` as deployment `0962ef81-6e3a-486d-a695-420cc29e42cd`; canonical Admin URL [https://flamechickadmin.pages.dev](https://flamechickadmin.pages.dev).
- User tested the live deactivation, delete/archive and restore controls and explicitly confirmed **all three work properly**. This is accepted by the user. Do not repeat those actions merely for verification.
- Active, Deactivated and collapsed Deleted/Archived areas are distinct. Archive preserves the prior active/deactivated state; restore does not silently reactivate. No physical delivery-area or historical order deletion is allowed.
- Detailed record: [`docs/handoffs/2026-12-09-admin-delivery-area-archive-continuation.md`](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/blob/cloudflare/admin-production/docs/handoffs/2026-12-09-admin-delivery-area-archive-continuation.md).

**Important stale-text correction:** an older section in the Admin branch's `PROJECT_HANDOFF.md` still describes PR #60 as unmerged and the API as v20. That was a pre-release checkpoint and is superseded by the release / user-acceptance facts above and the 2026-12-09 detailed handoff. Do not rely on the older wording.

### Restaurant-wide Staff Management

- PR [#54](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/54) merged to `cloudflare/admin-production` at `043b4f71215c36f8202976825524461fa64fec0d`.
- Production migration ledger version `20261208083716`; existing `flame-chick-staff-admin` Edge Function deployed **v26 ACTIVE**, `verify_jwt=true`; Cloudflare Admin Pages deployment `b55288e0-32fb-45d8-b026-43f0f61cd6ce`.
- No new real staff member or role change was exercised after deployment. Do not create disposable Production staff identities for testing.
- Preserve the existing Admin and Rider identities. The previously cancelled Owner invitation must not be duplicated and must not be auto-granted. Reuse the existing exact Auth identity only through the in-person identity/email attestation and private recovery-link procedure already documented.
- Detailed record: [`docs/handoffs/2026-12-08-restaurant-wide-staff-account-management-continuation.md`](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/blob/cloudflare/admin-production/docs/handoffs/2026-12-08-restaurant-wide-staff-account-management-continuation.md).

## 4. Other platform facts and operating rules

- Production Supabase project: `adkrxfnawdiljhjaavnj`, Mumbai `ap-south-1`, Free plan.
- **Absolute restriction:** never access Supabase Logs Explorer, log-query APIs, `query_logs`, log drains, Log Ingestion usage/configuration, or any alternate Supabase log interface. The historical 102 GB excess was log-query usage; it is separate from Log Ingestion. Do not inspect either. GitHub Actions logs are separate and may be read when needed.
- Do not modify `main`. Use the exact isolated working branch for the task; review diffs before merge.
- Extend existing apps, do not rebuild. Avoid unnecessary deployments and Production requests. No staging Supabase project, paid upgrade, or Vercel rollout unless separately approved.
- No Production DB migrations, data cleanup, catalog writes/publication/rollback, Storage writes/deletes, Auth changes, secret changes, Edge Function deployment, Worker deployment or Pages deployment without explicit scope/approval.
- Never put `service_role` in browser code. Preserve authenticated command/RPC and RLS boundaries.
- No synthetic Production orders/payments for POS acceptance without explicit approval. The website review-preview test-order permission documented in its older handoff was specific to that Website preview rehearsal; do not carry it over to POS or other environments.
- GST remains deferred; do not add GST checkout fields, calculations or tax flows.
- Keep role boundaries: Admin/Owner manage; Manager has operational POS permissions with restricted administration/deletion; Cashier handles POS orders and rider assignment but not administrative deletion; Rider sees only assigned delivery offers. Use existing server-side authorization rather than trusting client role fields.
- Delivery payment rule remains: rider Delivered does not mean paid; cashier records actual method/amount and Production confirms payment before completion. Dine-in offline local payment exception is separately described above and applies only to Dine-in.
- Website menu is catalog-driven, not hardcoded. Published catalog inventory last recorded: 8 categories, 25 products, 28 variants and 6 deals (20 standalone deal cards). Do not infer newer publication state without a fresh safe read.
- Whole Chicken Broast remains three separate products: Simple Injected Rs 2,499, Nashville Rs 2,699, Cheetos Butter Rs 2,799. Flame Hour is visible but grey/unorderable outside 3–5 PM. Burger deal slots should remain category-driven from eligible Chicken Burgers, not fixed named-product maps. Little Crunch drink Rs 120; Mini Flame includes deal-only fries/juice. Preserve these rules unless the user changes them.
- QZ Tray remains the POS primary printer path with browser print fallback. Never read or alter QZ signing private key/material without explicit approval.

## 5. Other open pull requests

At the 2026-12-10 repository check, the API also listed open PRs #40, #22, #17 and #14 in addition to #61. They are not part of the immediate Dine-in/Website discrepancy scope. Do not assume they are current, releasable or superseded without inspecting each PR and its base branch before acting.

## 6. Safest next-chat starting sequence

1. Read this cross-branch handoff.
2. For POS work, open the published version-29 review URL and perform read-only browser acceptance. Read the full December 9/10 Dine-in handoff first. Do not create or mutate Production orders/payments/tables until separately authorized; keep PR #61 Draft/unmerged until review and explicit approval.
3. For Website work, use `work/website-reliability-phase1-review` as the V3 source of truth and plan a separate reviewed reconciliation for default `main`, which still uses V2.
4. Treat Admin delivery-area archive as released and user-accepted. Do not repeat its tests or change Production areas unless the user requests another change.
5. Before any production POS deployment, verify the actual current Worker version/traffic, reconcile the deployed Order API bundle against source, recheck checks, and get explicit approval.

No application code, live database data, secret values, Cloudflare settings, or production traffic were changed during the 2026-12-10 handoff reconciliation itself.


## 7. POS Dine-in reliability continuation — December 10, 2026

The newest POS work is still isolated to PR #61; do not rebuild or change another app.

- PR #61 is open, Draft and unmerged. Working branch: `fix/pos-dinein-table-amendments-2026-12-09`; latest branch head after handoff-only commits: `26ff321d154c9638d332091640282822c58c0279`. The code/test head validated by CI is `d9c43acb3186c5a55a87b38df4f482772d4a7c64`.
- Fixed unsafe empty-ID equality in the POS Dine-in table hydration: a Production row is hidden only by a matching non-empty immutable server/local Dine-in UUID. Invalid/missing Production board responses retain the last valid table snapshot rather than rendering an empty board.
- Offline board behavior is fail-closed: old known occupied tables stay visible; old empty tables are marked Unverified and disabled; an explicitly locally-closed table remains reusable on that same POS terminal. Other terminals continue to rely on Production state until sync.
- Fixed outbox error classification: retry transient network failures, `STAFF_AUTH_REQUIRED` 401/403, 408/425/429/5xx and uncertain 503 acknowledgement outcomes while retaining stable idempotency identities; preserve real role, business, catalog, table and revision conflicts in Needs review.
- Four project-owned validation workflows passed on code/test head `d9c43ac`: promotion `48562748036`, arrival/layout `48562747970`, offline history `48562748060`, disposable local Supabase Dine-in recovery `48562748125`.
- Realtime did not receive a speculative rewrite. Current code already has reconnect backoff (5s start, capped 60s), fallback board polling every 30s, and Live safety refresh every 120s. Fallback means the Realtime channel is not subscribed; polling remains active. Diagnose persistent Fallback in the browser using non-secret channel/status evidence before changing socket lifecycle code.
- The existing review URL remains `https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev`, but version 29 predates these fixes. No new review upload or live deployment was performed. That review Worker connects to Production Supabase; saved orders, table amendments and payments are real Production writes. Do not perform operational tests until the user authorizes an updated version and exact test scope.
- The Dine-in Production migration and `flame-chick-order-api` v22 deployment remain as recorded above; this follow-up did not alter Supabase schema/function/data, Worker traffic, QZ binding/secret, or other apps.
- Supabase Logs Explorer/log-query prohibition remains absolute and was respected. No Supabase log query was made.
- Latest detailed POS details and acceptance boundaries are in `docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md` on the POS work branch. Its December 10 reliability section is authoritative.

### Immediate next POS actions

1. Publish a fresh **review-only version** of the current PR #61 POS source if the user wants to browser-test these new fixes. This must remain a version/alias upload only; never shift the live deployment.
2. Before authorizing operational browser tests, explicitly state that this preview shares Production Supabase and any saved order/table/payment action is a Production write. Obtain authorization for the intended test actions.
3. Browser-test occupied tables over online → offline → reconnect, a previously-empty table disabled while offline, and same-terminal reuse after a locally-confirmed close. Preserve current Production customer/order records.
4. Review automatic retry for a transient failure versus manual Needs review for real role/revision/table conflicts. Inspect the known stale Needs review order separately; do not clear it or collect payment again before exact reconciliation.
5. Diagnose Realtime Fallback using browser-side status transitions only; no Supabase Logs, Logs Explorer or log-query API.
6. Keep PR #61 Draft/unmerged until the user accepts browser behavior and explicitly approves merge/release.

This section supersedes the earlier PR #61 branch-head and "next POS step is read-only review of version 29" pointers above. Version 29 is an older code snapshot, not the updated reliability candidate.


## 8. POS review version 33 — latest fixes published for browser review (2026-12-10)

This section supersedes the earlier pointer that version 29 was the current review build.

- Latest published POS application source commit: `af82114ac3be5ba4a7b70725298f9810851c05b9`.
- Draft PR #61 remains on `fix/pos-dinein-table-amendments-2026-12-09`, targeting `release/pos-rider-delivery-optimization-2026-11-28`; after subsequent handoff-only commits, current branch head is `6564c8f0695f77946b75970f654a88b7f2a6dfe6`. PR remains open, Draft and unmerged.
- Cloudflare Worker `flamechickpos` version **33**, ID `9d6e779b-bc9a-419b-88e2-99089520c890`, preview alias `dinein-review`.
- **Review URL:** https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev
- Successful version-only upload workflow: [48582989916](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48582989916). Full POS regression suite, allowlisted build, Wrangler dry-run and version upload passed. All four PR validation workflows passed on the exact uploaded source commit: promotion [48583006139](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48583006139), arrival/layout [48583006262](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48583006262), offline-history [48583006020](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48583006020), local Supabase Dine-in recovery [48583006051](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48583006051).
- Cloudflare metadata confirms version 33 has preview enabled and the `dinein-review` alias. Latest production deployment remains version **28 at 100% traffic**; version 33 was uploaded only and was not promoted/deployed to production.
- Existing assets and QZ secret binding remain present; the secret value was not read/changed. Compatibility date remains `2026-11-27`, usage model `standard`.
- **Reachability is not yet independently confirmed:** direct unauthenticated GET from the execution runtime returned HTTP 403; the external web fetcher could not open the hostname; the previous chat's browser session was unavailable to read. The user must open the review link in their browser to confirm the page loads. Do not claim browser rendering was verified.
- This preview uses the existing live Production Supabase resources. Do not create or save checks, append items, collect payments or close tables until the user authorizes a specific Production test. Upload itself created no Production orders/payments.
- No merge, production traffic change, new Supabase migration/Edge Function deployment, Production data write, Website/Admin/Rider change, `main` change or QZ secret edit was made. Supabase Logs Explorer/log query was not accessed.

### User browser review steps

Open the review link and sign in with an authorised POS account. First review page load, Tables visibility and saved checks read-only. Check that occupied checks remain visible offline and old-empty tables are unverified/disabled. Operational offline/reconnect/payment tests require separate explicit authorization because any saved operation reaches Production.

Detailed build and acceptance record: `docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md` on the POS work branch; latest subsection is **Cloudflare review version 33 published for the latest POS fixes**.


## 9. POS review version 35 — table restoration and recovery diagnostic fixes (December 10, 2026)

This supersedes the version-33 review pointer in section 8 above.

- Draft PR #61 remains open/unmerged on `fix/pos-dinein-table-amendments-2026-12-09`, targeting `release/pos-rider-delivery-optimization-2026-11-28`. POS branch head after latest handoff updates: `0afe77a9cc30a97bb994d44bdfc4776c857bec12`. Uploaded application code head: `2088c713d33e1fa887b8c5de6425ff3b1e84ab2c`.
- User's remote Table 2/5/7 restore failure came from the client requiring `line_kind` although the API GET projection omits it. A strict shared resolver now infers product vs deal only from the database-enforced, mutually-exclusive complete UUID reference shape, validates any explicit discriminator against that shape, and rejects ambiguous/malformed rows. The Dine-in table renderer and recovery payload matcher use this common resolver. No production Order API/DB changes were made.
- Existing Needs review retry mismatch now compares core fields after safe normalization of null/empty/whitespace/numeric/UUID formatting. On genuine conflict it reports only changed field labels, preserves the local order/append/payment records and explicitly does not submit a replacement Production order. Existing local queue entry was not mutated or cleared by the implementation. Do not blindly retry, take payment again, delete the row or create a replacement order before examining the field labels and agreeing a deliberate reconciliation.
- Functional/test commit `fa2d40e5c33a0f2c97265a5748e198173a7e8913` passed all four project-owned PR workflows: arrival/layout [48596982683](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48596982683), offline history [48596982734](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48596982734), promotion [48596982671](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48596982671), disposable local Supabase Dine-in recovery [48596982672](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48596982672). Upload source head `2088c713` also passed full POS regression, asset build, Wrangler dry-run and version-only upload [48597382008](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48597382008), plus full POS promotion validation [48597382007](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48597382007). That final commit only added code comments; runtime code/tests are the validated fa2d code head.
- Cloudflare Worker `flamechickpos` **version 35**, ID `58b8d96a-4ba9-4960-87d5-e821b8d0829d`, preview alias `dinein-review`.
- **Review URL:** https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev
- Cloudflare's latest live assignment remains version **28 at 100% traffic** (ID `955d7b9d-9cbd-4e97-8045-9062771930ef`). Version 35 is a version-only upload and does not change production traffic.
- Existing assets/QZ secret binding presence and Worker settings were retained. The QZ secret value was not read or changed.
- Preview still shares Production Supabase resources. No Production order/payment/amendment write was created by this upload. For browser verification hard-refresh the review URL, sign in and inspect Tables 2/5/7 only. Do not create/save checks, append items, close tables or collect payments until the user authorizes those Production writes.
- PR #61 remains Draft/open/unmerged. No hosted Supabase schema/function/API/RLS/RPC change, Production data write, live traffic promotion, Website/Admin/Rider/main/release edit or Supabase Logs Explorer/log query occurred. The absolute Supabase log-query restriction remains.
- Detailed source diagnosis and next browser steps: `docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md` on the POS branch, subsection **December 10, 2026 — remote Dine-in line restoration and initial-create recovery diagnostics**.

### Immediate verification for the user

1. Open the version-35 review link and hard-refresh (Ctrl+Shift+R).
2. Check whether Production Tables 2, 5 and 7 now open and display their saved product/deal items. Do not save changes.
3. Preserve the existing Needs review record. Its next failure message should identify changed core field names only. Share those labels for review; do not retry repeatedly or make a Production write until its reconciliation is understood.
4. PR #61 remains Draft until the user accepts both table reopening and the recovery diagnosis.
