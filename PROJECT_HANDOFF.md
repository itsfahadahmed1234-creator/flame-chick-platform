# CURRENT ACTIVE WORK — POS LOCAL-FIRST DINE-IN V2 HARDENING (2026-12-19)

**This section supersedes the older December 16/11 POS status notes below.** Older sections are retained as historical project minutes; do not use their Worker versions, branch SHAs, review status or lifecycle descriptions as current truth.

## Current source and pull request

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Continue on the existing branch only: `fix/pos-dinein-table-amendments-2026-12-09`
- Existing PR: [#61](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61), base `release/pos-rider-delivery-optimization-2026-11-28`
- Functional/test commit: `f18cefacb54a4b94ee54d37987c509372f8196b6`
- PR remains open, Draft and unmerged. Do not create a replacement branch or PR.
- Current governing design: [December 17 local-first Dine-in V2](docs/handoffs/2026-12-17-pos-local-first-dinein-v2.md). The V2 lifecycle supersedes older append-first designs for new Dine-in checks. Existing Production-linked orders and pending legacy operations remain on their separate compatibility/recovery path.

## V2 lifecycle contract

- New Dine-in create, save, reopen and additions are local IndexedDB operations only. Open V2 checks must not create a Production order, enqueue a Production sync, or create an append revision.
- A table is a terminal-local selection and local board state, not a Production reservation. Multiple independent checks may refer to the same table; each has a separate local ID and synchronization UUID. Production retains table ID/label as order history metadata.
- Initial Counter Receipt is attempted once after first local save commits. Additions/reopens do not print. Kitchen KOT remains disabled. Optional final receipt Skip does not reverse payment/closure or delete the sync request.
- Take Payment & Close persists the Completed/Paid local order and full-balance payment intent, then freezes one final V3 create-plus-payment request using the exact pinned catalog publication/version and original authorised branch.
- Reconnection retries the same frozen request and payment request ID. Local payment becomes Production-confirmed only after the exact order, revision, payment ID/request ID, amount, method and paid/zero-balance acknowledgement matches.
- Legacy Production-linked Dine-in checks, pending append/settlement rows and Needs Review states must never be silently converted, discarded or overwritten. Takeaway and Delivery flows remain unchanged.

## Latest automated validation — all green

On functional/test commit `f18cefacb54a4b94ee54d37987c509372f8196b6`, all four PR workflows completed successfully:

- [POS promotion and native Chromium acceptance](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/50476216399): full POS regression, native Chromium IndexedDB transaction/abort/reopen test, allowlisted public asset build and Wrangler Worker dry-run all passed.
- [POS API/offline history regression](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/50476216298): history regressions, Order API TypeScript check and mocked Auth/POS sync/Website-route tests passed.
- [Disposable local Supabase regression](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/50476216295): local database started without log services, full migration history applied, Dine-in/payment/replay/table-release SQL regression passed, stack stopped.
- [Arrival chime and compact inbox regression](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/50476216314): UX tests, build and Wrangler dry-run passed.

The native Chromium acceptance now includes a V2 scenario: initial open save and item additions remain local with no queue; close produces one frozen full-cart/full-payment create; a simulated lost response preserves the original request; retry sends a byte-equivalent request; exact acknowledgement confirms payment and drains the outbox. Network responses are mocked; no Production request is made.

## Hosted Production boundary — not released

Read-only inspection on December 19 found:
- Hosted Supabase migration ledger is applied only through `20261210103056`. The following PR migrations are not applied: `20261212100000_flame_chick_pos_dinein_payment_v1.sql`, `20261214130000_flame_chick_pos_operation_ack_correlation_v1.sql`, `20261216100000_flame_chick_pos_frozen_request_replay_v1.sql`, and `20261217100000_flame_chick_pos_dinein_local_first_v2.sql`.
- Hosted `flame-chick-order-api` is version 22; it is not the current branch handler containing the complete V2 create/payment response contract.
- The hosted table-reservation unique index is still present. The V2 migration drops it so Production will preserve table metadata without cross-terminal reservation. No hosted schema change has been made.
- A read-only aggregate check found five active unpaid legacy Dine-in orders, each on a distinct table in one branch. Preserve those rows; do not use synthetic test orders/payments against Production.
- The existing Cloudflare `dinein-review` alias is stale relative to the latest source and uses Production Supabase. Read-only visual checks only; every save, add, payment or close would be a real Production write.

## Release and safety gates

1. Complete source review of V2 UI, outbox, API and SQL migrations; resolve any mismatch before release.
2. Only after explicit approval, apply hosted migrations in verified order and deploy the matching Order API handler. Do not infer readiness from local CI alone.
3. Only after explicit approval, run the gated version-only review upload for the exact approved commit; it does not change Production traffic but its bindings use live Production Supabase.
4. Perform read-only review first. No operational test order/payment/table-close on the Production-backed preview without separate explicit approval.
5. Keep PR #61 Draft until the reviewed behavior and backend rollout are accepted. No merge, hosted migration, Edge Function deployment, Worker upload/deployment, traffic change, or review workflow dispatch without explicit approval.

## Permanent operating restrictions

- Do not use Supabase Logs, Logs Explorer, Log Query, or Log Ingestion.
- Do not alter Website, Admin or Rider apps while hardening this POS change.
- Do not change QZ signing keys, printer configuration, Cloudflare live deployment, or traffic allocations.
- Do not replace or delete legacy Needs Review/outbox/payment evidence.
- Work only on the existing PR #61 branch and preserve the live POS.

---

# CURRENT ACTIVE WORK — POS OFFLINE-FIRST RELIABILITY (2026-12-16)

**Start every new Flame Chick POS chat by reading the latest implementation handoff first, then the approved plan/design:**
- **Latest implementation / testing handoff:** [docs/handoffs/2026-12-16-pos-fulfillment-outbox-integration.md](docs/handoffs/2026-12-16-pos-fulfillment-outbox-integration.md)
- **Original continuation handoff:** [docs/handoffs/2026-12-12-pos-offline-first-continuation.md](docs/handoffs/2026-12-12-pos-offline-first-continuation.md)
- **Approved implementation plan:** [docs/handoffs/2026-12-12-pos-offline-first-reliability-plan.md](docs/handoffs/2026-12-12-pos-offline-first-reliability-plan.md)
- **Phase 3 architecture design:** [docs/handoffs/2026-12-13-pos-shared-outbox-contract-design.md](docs/handoffs/2026-12-13-pos-shared-outbox-contract-design.md)
- **Phase 3 implementation:** `order-outbox.js`, `order-outbox-store.js`, and `order-outbox-dispatch.js` provide frozen operation/request contracts and transactional IndexedDB persistence for Dine-in initial create/append/settlement, Takeaway/Delivery create, and POS Delivery payment collection after Rider Delivered. Native Chromium acceptance uses real IndexedDB and mocked network responses.
- **Latest implementation handoff:** [December 16 fulfillment/outbox integration](docs/handoffs/2026-12-16-pos-fulfillment-outbox-integration.md); read its newest December 16 addendum for schedule removal and CI status.
- **Remaining runtime boundary:** POS-origin Delivery collection is now durably queued as delivery_collect from the Online Orders Cashier modal after Rider Delivered; Website-origin payment remains direct. Production-linked table transfer remains blocked without a server command. The embedded scheduled Dine-in feature has been removed; product/deal availability schedules remain. The separate statusQueue/status-command surface still needs an explicit migration contract; see the latest December 16 handoff.

**Current work:** repository `itsfahadahmed1234-creator/flame-chick-platform`, branch `fix/pos-dinein-table-amendments-2026-12-09`, Draft PR #61 (open, unmerged), base `release/pos-rider-delivery-optimization-2026-11-28`. Latest tested code/test head: 807005951be7380b06b68df586af88790d61afbb. All four required PR workflows passed on this head: Promotion 49770352859, Offline History 49770352897, Arrival/Layout 49770352884, and disposable local-Supabase regression 49770352876; push promotion  also passed. Native Chromium IndexedDB now includes POS Delivery payment save, close/reopen, exact retry and atomic acknowledgement; allowlisted POS asset build and Worker-bundle validation passed without deployment. A later documentation-only commit advances the branch head; re-read it before any write.

The POS remains on the existing architecture: Dine-in create/append/payment settlement, Takeaway create (API `pickup`) and Delivery create have operation-specific frozen-request dispatchers with transactional IndexedDB persistence and exact acknowledgements. Delivery remains unpaid until Rider Delivered; POS-origin Cashier collection now uses a durable delivery_collect outbox request with exact payment-ledger acknowledgement and same-ID retry, while Website-origin collection remains on the direct Online Orders flow. On December 16 the embedded scheduled Dine-in/preorder controls, scheduled list/actions, auto-open timer and related helpers were removed; all new Dine-in orders require a table and are saved as `Open`, with immediate kitchen timing. Product/deal availability schedules (including Flame Hour) remain. A legacy Scheduled Dine-in row is preserved, not deleted or converted, and is blocked before any dispatcher for Manager review. The Order API retains legacy schedule-field compatibility for older already-running POS builds. See the latest December 16 implementation handoff for the exact code/test coverage and remaining Delivery configuration boundary.

No hosted Production order/payment/table writes, hosted Supabase migrations, live deployments, traffic promotions or merge occurred. A version-only review preview refresh completed on Dec 16: Worker version 63 at the existing dinein-review alias, with no change to the 100% Production deployment. The preview uses live Production Supabase resources; visual/read-only inspection only, no test orders/payments/table writes. The one-time upload trigger was reverted and the workflow is back to manual approval. Supabase Logs/Logs Explorer/Log Query/Log Ingestion remain absolutely prohibited. Staff offline access remains deferred.


### December 16, 2026 — replay-safe create and Delivery collection completion

- Frozen create/append retries no longer rebuild an already-prepared request against a newer catalog. Dine-in initial create/append, Takeaway and Delivery retain exact request bodies for replay.
- V3 POS Delivery create payloads now carry the original configured fee snapshot, including the pre-waiver fee for Free Delivery. A never-accepted stale receipt is rejected for cashier confirmation; an identical accepted request can recover its original Production acknowledgement and saved total.
- Migration 20261216100000_flame_chick_pos_frozen_request_replay_v1.sql stores the raw authenticated POS HTTP-body hash for initial create, later revision and Dine-in append. The Order API replay check verifies the exact branch-scoped order, append audit record and/or payment ledger before repairing a lost/malformed acknowledgement.
- The Online Orders Cashier modal now persists POS-origin Delivery collection as delivery_collect with the original request ID, amount and method. Reopening/retrying uses the same request; local pending payment and queue operation are committed atomically; payment is cleared only after exact Production order/request/amount/method/payment-ID confirmation. Website-origin payment remains unchanged.
- All four PR workflows passed on source/test head 807005951be7380b06b68df586af88790d61afbb: Promotion 49770352859, Offline History 49770352897, Arrival/Layout 49770352884, disposable local-Supabase 49770352876; push Promotion  also passed. Local Supabase ran without log services and was stopped after completion. Native Chromium also verifies the POS Delivery payment request survives a real database reopen before exact acknowledgement.
- Remaining: supervised offline/reload/reconnect/manual acceptance; status_command mapping; server-backed table transfer. Staff offline access remains deferred. No hosted Production writes/migrations, deployment, Worker upload/promotion, merge or review upload occurred. Supabase log systems were not accessed.


### December 16, 2026 — scheduled Dine-in removal and fresh PR validation

- No separate `schedule-order` Edge Function or dedicated route existed on the POS branch. The embedded scheduled Dine-in/preorder flow was removed from order entry, Tables UI, scheduled actions, settings and the automatic prepare/auto-open timer.
- New Dine-in saves are table-bound and `Open`; the V3 payload always uses immediate kitchen timing and omits scheduled timestamps. Append/add-on rules remain database-only and never resend additions to the kitchen.
- Product/deal availability scheduling remains unchanged. Legacy local Scheduled Dine-in rows stay preserved and are stopped by a pre-dispatch guard for Manager review. API legacy parsing remains for older deployed POS clients.
- Tested code/test head `1dbe8d92995c37410ce379d9cc1f69201965cca7`: PR Promotion `49740970922`, Offline History `49740970505`, Arrival/Layout `49740970477`, local-Supabase regression `49740970672` all passed; push promotion `49740964766` also passed. Browser IndexedDB/build/bundle checks ran in promotion. Local Supabase explicitly excludes log services and is not the hosted Production project.
- Remaining: Phase 4 Delivery fee/configuration snapshot consistency across offline save-to-sync, designed to preserve exact retries when the server already accepted the request; status_command contract; Production-linked table transfer command. No schedule-order reintroduction.
- No deployment, hosted DB change, Production order/payment/table write, merge or Supabase Logs access. PR #61 remains Draft/open/unmerged.

### December 16, 2026 — atomic backup, status queue and table-transfer audit

- Latest tested code head on Draft PR #61: `de50a87a0165a4d9e5ebb4a604b9fec54e474748`. All four required project workflows passed: Promotion `49729493017`, Offline History `49729492951`, Arrival/Layout `49729492950`, and disposable local-Supabase regression `49729493062`. Native Chromium acceptance covers the new all-store restore.
- New `apps/flame-chick-pos/backup-restore.js` keeps the existing backup v1 format. Export reads all nine local stores in one readonly transaction; restore validates all store arrays, keys, duplicates, queue/order links and versioned outbox envelopes before one all-store readwrite transaction. Aborted restore rolls every store back. Needs Review operations and sequence watermarks are preserved. No IndexedDB upgrade or SQL migration was added.
- The POS index/shared outbox order/queue write inventory was checked. The only remaining inline order/queue writer is the existing single IndexedDB fallback transaction; normal writes use `persistPosOrderAndQueue` / the outbox adapter. Legacy `statusQueue` remains separate.
- `statusQueue` now has one compaction implementation using a single readwrite transaction and a compare-and-delete acknowledgement that preserves a newer status intent.
- Dine-in table transfer is locally blocked for a Production-linked check or a versioned/in-flight initial create. There is no server transfer command yet; an unacknowledged create's immutable request cannot be retargeted.
- Scheduled cancel/assign/send-now still call the persistence helper but do not have dedicated server command contracts. Do not interpret an updated local projection or preserved queue mirror as a Production acknowledgement. The existing Order API supports staff-authorized status/cancel with request IDs, but POS scheduled flow has not been wired durably to it.
- A separate Cloudflare Workers Builds check failed; it is not a required POS PR workflow. No direct Cloudflare build/deploy action was used, and deployment impact is unverified. The PR review-upload job was skipped.
- Next: specify and test durable scheduled cancellation/status acknowledgement; define server-backed schedule/send-now/table-assignment/transfer operations; then continue Phase 4 catalog-publication and Delivery-area config trust validation. Keep Production writes/deploy/merge gated by explicit approval.

### December 15, 2026 — frozen request and native browser gates
- The outbox now stores a minimal frozen request descriptor: Order API route alias, POST method, no query and exact JSON body; no auth headers or credentials. The descriptor is validated against operation kind, order identity, revision, append ID, payment identity and route semantics.
- Legacy queue conversion remains dual-readable but non-dispatchable until the exact request is attached; `selectNextOperation()` returns null for unprepared operations. A prepared request cannot change under the same operation ID. Retry metadata cannot mutate request/payload fingerprints. Acknowledgement now rejects an unprepared operation.
- `order-outbox-store.js` `attachRequest()` persists request preparation in an IndexedDB readwrite transaction using the existing stores. The final pending Dine-in append preserves the saved payment intent for append-plus-payment. Payment-only Dine-in settlement stays separate; Delivery collection stays in Online Orders.
- Browser test uses actual headless Chromium and native IndexedDB on a local HTTP origin. It verifies exact request and acknowledgement-watermark persistence across close/reopen and abort/no-partial-write on invalid request. Required CI passed.
- **Review-only upload incident:** the prior branch push automation unexpectedly uploaded review-only Worker version `ee082725-1101-4ca0-9220-9702932f556d` (URL: `https://ee082725-flamechickpos.itsfahadahmed1234.workers.dev`) and updated `https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev`. The upload run reports no Production traffic percentage change. The unfinished outbox code is not imported by the POS runtime. The review uploader workflow has since been changed to require manual `workflow_dispatch` with `approve_review_upload=true`; push execution is skipped (verified by run `49524415212`). The review alias uses live Production Supabase and must not be used for order/payment/table tests.
- User clarification December 15: no Production orders currently, and the POS is serving in Production. This is context only, not permission for Production writes or deployment.
- Next: verify local Supabase PR run `49525359904`, then implement a single operation kind end-to-end only when the exact request builder, transactional persistence, sequential dispatcher, response validation and atomic acknowledgement/order projection update can ship as one safe unit. Update queue readers/pending counts, preserve legacy dual-read and empty watermarks. Do not wire the adapter alone.
- **Absolute constraints:** NEVER access Supabase Logs, Logs Explorer, Log Query, or Log Ingestion (zero usage). No Production order/payment/table writes or hosted Supabase changes. No merge/deploy/review upload/Worker promotion/live traffic changes without separate explicit approval. No Website/Admin/Rider/main/release changes, no Vercel, paid upgrades, staging Supabase, or rebuilds. Staff offline access deferred.




### December 14, 2026 — operation/acknowledgement map completed
- Added [POS operation-to-acknowledgement map](docs/handoffs/2026-12-14-pos-operation-acknowledgement-map.md) on the existing POS branch / Draft PR #61.
- Source audit maps initial create, append, Dine-in payment-only settlement, append-plus-payment and Delivery collection request identities, revisions and response proof requirements.
- The audit findings on append UUID echo, append-plus-payment identifiers, and Delivery order/request IDs were closed by the forward-only migration `20261214130000_flame_chick_pos_operation_ack_correlation_v1.sql`, API validators and POS UI checks; see the current response-correlation progress note above.
- Adapter remains storage-only and not wired. The existing dispatcher still removes queue rows without advancing outbox acknowledgement watermarks, and legacy conversion does not yet freeze the full V3 request. Adapter-only runtime wiring would be unsafe.
- Server-linked table transfer and scheduled cancellation remain unresolved command semantics; `statusQueue` is separate and remains outside this outbox migration.
- No runtime source, SQL migration, API, browser data, Production order/payment/table, hosted Supabase or deployment was changed in this mapping step.

### December 14, 2026 — response-correlation migration implemented and push-validated
- Added forward migration `supabase/migrations/20261214130000_flame_chick_pos_operation_ack_correlation_v1.sql`.
- Same-revision Dine-in append retry now proves the exact append UUID from the order history audit row; wrong UUID reuse is rejected. Append and attached-payment responses expose their exact request/payment identifiers and are validated by the Order API.
- Delivery payment collection returns server order/request identity on first success and idempotent replay. API and POS UI validate exact order/request/amount/method/payment ID and resulting financial state.
- SQL, Deno route and POS UI regression tests were extended for exact first-success/replay and mismatch behavior.
- **PASS** push local-Supabase workflow `49306753357`: full migration history plus Dine-in revision/payment/replay/table-release SQL tests; log services excluded; temporary local stack stopped.
- **PASS** current-head PR checks `49306766219` (Offline History/Order API), `49306766279` (Session/Dine-in Promotion), `49306766438` (Arrival/Inbox Layout).
- PR local-Supabase run `49306766284` failed before migration because the parallel push workflow already occupied port 54322; the failed job was re-run separately.
- No runtime outbox integration, production writes, hosted Supabase changes, merge, deploy or live traffic update. Native-browser IndexedDB acceptance remains outstanding.
- **Never access Supabase Logs, Logs Explorer, Log Query or Log Ingestion. Zero usage.**

**User explicitly deferred staff offline access.** Do not add offline staff grants/authentication, cold-offline restart, cached role/token work, or service-worker app-shell caching.

**Hard constraints:** NEVER access Supabase Logs, Logs Explorer, Log Query, or Log Ingestion (zero usage). No Production test data/writes. No hosted Supabase migration application. Do not touch `main` or release branch, merge PR #61, deploy/promote Cloudflare, or change live traffic without explicit separate approval. No Vercel, paid upgrades, staging Supabase, rebuilds, or multi-device leases. Preserve Delivery payment lifecycle (Rider Delivered; Cashier collects), append-only Dine-in add-ons, server-side pricing/roles, and single-terminal model.

---

# CURRENT CONTINUATION — POS PRODUCTION CHECK VERIFICATION FAILURE (2026-12-08)

**Status:** PR #58 merged; POS history verification fix deployed to Cloudflare Worker v28 at 100% traffic. Live browser acceptance of Take Payment & Close Table remains to be confirmed by an authorised cashier.

- User-visible symptom: “Could not verify the current Production check. Nothing was changed; reconnect and retry payment.”
- Root cause: five POS consumers treated the paginated `fetchServerHistory()` result object as an array. In `takePaymentAndCloseTable()`, `.find()` threw before local order/payment persistence. Those consumers also used uppercase `'POS'` while the helper expects lowercase `'pos'`.
- Fix branch: `fix/pos-history-response-shape-2026-12-08`
- PR #58: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/58
- Merge commit: `c2b2fe7c169dc8c9b14e4cfe08b9e45da1f4ff11`
- Cloudflare POS Worker: v28, version ID `955d7b9d-9cbd-4e97-8045-9062771930ef`, deployment ID `55cf2ed0-b971-4e11-93ac-389dae13a141`, 100% traffic.
- The paginated History API contract is unchanged. No Supabase migration/function/data change or secret change was made.
- Detailed handoff: `docs/handoffs/2026-12-08-pos-production-check-verification-fix.md`
- Production release and regression results are recorded below. Do not repeatedly retry payment on the old cached page; hard-refresh before a normal cashier retest.
- Do not create synthetic Production orders/payments or collect again on an already paid/completed check.
- No Supabase Logs Explorer, log-query API, or Log Ingestion surface was accessed.

## Final validation and Production deployment — 2026-12-08

- PR #58 merged into `release/pos-rider-delivery-optimization-2026-11-28` as `c2b2fe7c169dc8c9b14e4cfe08b9e45da1f4ff11`; GitHub `main` was not modified.
- All post-merge checks passed:
  - POS Cloudflare Production release [48050566602](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48050566602).
  - POS arrival/layout [48050566575](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48050566575).
  - POS offline-history [48050566629](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48050566629).
  - Rider heartbeat/offer [48050566559](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48050566559).
  - Isolated POS/Rider release checks [48050566501](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48050566501).
- POS release workflow passed regression tests, allowlisted asset build, Wrangler dry run and deploy.
- Cloudflare `flamechickpos`: **Worker v28**, version ID `955d7b9d-9cbd-4e97-8045-9062771930ef`, deployment ID `55cf2ed0-b971-4e11-93ac-389dae13a141`, **100% traffic** (read-only Cloudflare API verification).
- No Supabase migration, Edge Function deployment, secret change, order/payment/table/staff data mutation, Website/Admin/Rider app-source change, or Supabase log/log-ingestion access occurred for PR #58.


---

# POS Dine-in Revision Persistence and Flame Hour Checkout — 2026-12-08

**Status: PR #57 merged; Production migration `20261208110756` applied and verified; Cloudflare POS Worker v27 deployed at 100% traffic. Authorised live browser acceptance of Flame Hour and normal Dine-in settlement remains pending.**

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Release/base branch: `release/pos-rider-delivery-optimization-2026-11-28`
- Working branch: `fix/pos-dinein-flame-hour-2026-12-08`
- PR: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/57
- Final PR head: `27bc937e53b85f43b7406ef3622acf9894bad56d`; merge commit: `6f32de699874254c84174b5199f6349c0c3b1b82`
- Migration: `supabase/migrations/20261208110756_flame_chick_pos_order_revision_insert_v1.sql`
- Current Production: `flamechickpos` Worker v27, version ID `f3d6a8bb-ef3f-47cb-9045-ff54a2a3eba0`, deployment `54f5d8b2-c6c1-4f93-9237-6311bf52f2b3`, 100% traffic.

## Final validation and Production release — 2026-12-08

- Final PR head: `27bc937e53b85f43b7406ef3622acf9894bad56d`; merge commit: `6f32de699874254c84174b5199f6349c0c3b1b82`.
- PR #57 merged into `release/pos-rider-delivery-optimization-2026-11-28`. GitHub `main` was not modified.
- PR checks all passed: local disposable Supabase regression [48047309072](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047309072), POS promotion [48047309075](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047309075), POS arrival/layout [48047309079](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047309079), and POS offline-history [48047309130](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047309130).
- Post-merge release checks all passed: isolated POS Worker production release [48047683053](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047683053), release-branch POS/Rider check [48047683295](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047683295), POS offline-history [48047683150](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047683150), POS arrival/layout [48047683187](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047683187), and Rider heartbeat/offer regression [48047683276](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047683276).
- The release workflow passed the full POS Worker suite, allowlisted asset build, Wrangler production-bundle dry run, and deploy step.
- Cloudflare Production Worker `flamechickpos`: **version 27**, version ID `f3d6a8bb-ef3f-47cb-9045-ff54a2a3eba0`, deployment ID `54f5d8b2-c6c1-4f93-9237-6311bf52f2b3`, **100% traffic**. Cloudflare API readback confirms the deployment and version.
- Supabase migration ledger contains `20261208110756 flame_chick_pos_order_revision_insert_v1`; read-only post-apply RPC check confirmed the revision column/value fragments and preserved postgres ownership, SECURITY DEFINER, empty search_path, and service_role-only execute.
- Live browser acceptance remains pending: an authorised POS user should verify Flame Hour outside scheduled hours on an eligible branch, then confirm a normal operational Dine-in payment reaches `completed` / `paid` / zero balance, releases the table, and appears in History. Do not create synthetic Production orders/payments or collect again on an already paid order.
- No Edge Function deployment, secret change, Production order/payment/table/staff data mutation, Website/Admin/Rider code change, or Supabase log/log-ingestion access occurred.

## Verified Dine-in database defect

Read-only inspection of the live `public.flame_chick_sync_pos_order(jsonb)` function showed that its initial `INSERT INTO public.orders` omitted the existing `local_revision` column. The table default is 1, so a POS order sent at revision 2 or later was stored as revision 1. The creation history metadata still recorded the requested revision, but the order row did not.

This creates the following failure path:
1. POS sends a new order at revision 2.
2. Database stores the row at revision 1 because the INSERT omits `local_revision`.
3. Subsequent sync/retry at revision 2 no longer matches the stored revision.
4. Once the order has progressed to Served or payment has been recorded, the immutable-order guard returns `POS_ORDER_NO_LONGER_EDITABLE` before the normal payment idempotency replay path.

The Dine-in payment block itself explicitly allows payment for Served orders. The issue is that the initial revision mismatch routes the request into the edit guard first.

One observed Dine-in example had a single successful cash payment, `completed` order status and zero balance. The same order was no longer returned by a later read-only lookup; no attempt was made to mutate, recreate or collect payment again. Do not charge a completed/paid order again.

## Migration contents

The timestamped migration uses a guarded `pg_get_functiondef` patch to add:
- `local_revision` to the initial orders INSERT column list.
- The validated `v_revision` value to the corresponding INSERT values.

Preflight and postflight checks require the existing postgres-owned `SECURITY DEFINER` function, empty search_path, and service_role-only EXECUTE grants. The migration does not change grants, tables, policies, indexes, secrets, existing order rows, payments or history. There is no backfill. It only changes the function definition.

**Applied to Production as migration `20261208110756` on 2026-12-08.** Read-only post-application verification confirmed both INSERT fragments are present and preserved the postgres owner, `SECURITY DEFINER`, empty `search_path`, and service_role-only EXECUTE grants.

## Flame Hour checkout defect

The POS deal card already displayed the out-of-hours override for authorised roles, and the trusted Order API pricing module already implemented the server-side schedule/branch/role gate and `OUTSIDE_DEAL_HOURS` audit snapshot.

The POS sync adapter nevertheless rejected every deal where `available !== true`, before it could call the Order API. This local-only rejection made the visible override impossible to check out.

PR #57:
- Passes the signed-in staff role to the POS sync adapter for local payload eligibility.
- Mirrors the narrow schedule override predicate (Admin, Owner, Manager, Cashier; branch available; valid assigned schedule; currently outside schedule; valid schedule source/set ID).
- Sends only the deal/variant/component IDs and selections. It does not trust or send a client-created authorization audit.
- Leaves the Order API authoritative. It independently derives the actor role from the verified Auth user, recalculates against database time, prices from the published V3 snapshot, and creates the override audit snapshot. Website ordering remains time-restricted.

## Regression coverage

The disposable SQL behavioral test now:
- Creates a Dine-in order at revision 2 and asserts that both the response and database row persist revision 2.
- Edits the pending order to revision 3 and verifies the update.
- Advances it through kitchen statuses to Served.
- Collects the full Dine-in balance using the same unified sync RPC at revision 3.
- Retries the same payment request and verifies a single payment ledger row and one completion history event.
- Confirms zero balance and that the table becomes available only after settlement.

The POS adapter test verifies that all four authorised roles can construct an out-of-hours deal request, while Rider/no-role and branch-unavailable cases remain rejected. The server audit remains the authority.

## Validation

- Push disposable database workflow [48042529559](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48042529559): **success**. A local Supabase stack was started with log services excluded; full migration history applied; `supabase/tests/flame_chick_pos_order_sync_v1.sql` passed. All fixture data is inside BEGIN/ROLLBACK.
- POS promotion workflow [48042665319](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48042665319): **success**. Full POS regressions, allowlisted asset build and Wrangler dry run passed.
- POS arrival/layout workflow [48042665218](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48042665218): **success**.
- POS offline-history regression [48042665283](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48042665283): **success**.
- PR-triggered local database workflow [48042665240](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48042665240): **success** on the same application/test head. A further duplicate run [48042937290](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48042937290) was queued by subsequent documentation-only PR-head updates and was still starting the disposable local Supabase stack at the time of this update; no application/SQL test source changed after the two successful database runs.

## Historical validation snapshot before migration filename alignment

- PR head before the migration filename synchronization: `ff9cfa658150cd58bb2d9db351cfae15fe7a3e6a`.
- Disposable local Supabase database regression [48043158913](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48043158913): **success**; full migration history, revision 2 → 3, Served payment, exact replay, no duplicate payment and table release all passed.
- POS promotion validation [48043158663](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48043158663): **success**, including full POS regression suite, allowlisted build and Wrangler dry run.
- POS arrival/layout [48043158873](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48043158873): **success**.
- POS offline-history [48043158851](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48043158851): **success**.
- Production Supabase migration ledger reports `20261208110756 flame_chick_pos_order_revision_insert_v1`; live function checks returned both revision-persistence assertions true and preserved the RPC security boundary.
- This is a historical validation snapshot from before filename alignment. See “Final validation and Production release” at the top of this handoff for the completed later checks and Production deployment.

## Production safety and exact next steps

- PR #57 is merged into the existing POS release branch as `6f32de699874254c84174b5199f6349c0c3b1b82`. GitHub `main` remains untouched.
- The reviewed Production migration `20261208110756` was applied and verified. No Edge Function deployment has been performed. No Production order/payment/table/staff record, secret, Website, Admin or Rider code was modified.
- No Supabase Logs Explorer, log-query API or Log Ingestion surface was accessed.
- **Completed:** migration `20261208110756` applied and verified; PR #57 merged; POS Worker v27 deployed at 100% traffic. **Remaining:** authorised browser acceptance of out-of-hours Flame Hour and an ordinary operational Dine-in payment, verifying completed/paid/zero balance, table release and History.
- Do not create artificial Production orders or payments for acceptance. Do not charge a previously completed order again. Keep a table open whenever full settlement is not positively confirmed.

---

# CURRENT CONTINUATION — POS DINE-IN PAYMENT QUEUE ACKNOWLEDGEMENT (2026-12-08)

**Status: PR #56 merged and POS Worker v26 deployed to Production on 2026-12-08; authorised live Dine-in acceptance remains pending.**
PR: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/56

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Base/release branch: `release/pos-rider-delivery-optimization-2026-11-28`
- Continuation branch: `fix/pos-dinein-payment-queue-2026-12-08`
- PR #56 merged into this release branch as `14ecd11f12fee976e0d9d10c63df7511375496d6`. The pre-merge code/test head validated by CI was `09bd37eb18139025407bdb7a3776224f0a7dfcf7`; subsequent pre-merge commits only updated the two handoff documents.
- Production release workflow [run 48032833428](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48032833428): **success**. POS tests, allowlisted asset build, Wrangler dry-run and deploy all passed.
- Current Cloudflare Worker `flamechickpos`: **version 26**, version ID `7bdac825-dee6-48f3-92f0-9adfffcc392e`; deployment ID `8d21dd0c-4dc3-4b81-8455-1c40828b9cec`; **100% traffic** (read-only deployment verification at 2026-12-08 09:46:57 UTC).
- Version 26 retains the existing `ASSETS` and `QZ_SIGNING_PRIVATE_KEY` bindings, and Worker-first `/api/qz/sign` route. Secret values were not read or changed; compatibility date and usage model are unchanged.
- The deployed release included no Supabase migration, database schema/data change, or Edge Function deployment.

## Diagnosis

The Dine-in finalizer correctly refuses to release a table until Production reports `completed`, `paid`, and zero balance. The defect was in how the local POS sync queue handled an overlapping sync:

1. A regular unpaid order sync could already be in flight when the cashier queued payment.
2. The previous sync re-entry guard returned immediately to later callers rather than waiting for the active pass and a follow-up pass.
3. Because a payment-only intent must not advance the canonical order revision after a Dine-in check has progressed to Served, the older unpaid acknowledgement could still match the order revision and remove the local queue row even though that request had not included the newer payment intent.

The database's dedicated `collect_payment` RPC is Delivery-only. Dine-in payment remains in the existing unified `flame_chick_sync_pos_order` RPC, which records the payment and completes the order atomically. No database migration or Edge Function change is required for the queue race correction.

## PR #56 correction

- Adds a single-flight POS sync coordinator. Concurrent callers await a second sync pass instead of returning before the active request finishes.
- Keeps payment-only state separate from `localRevision`, preserving the database's rule that an already-progressed order cannot be edited with a newer order revision.
- The queue is cleared only when the exact pending payment request ID, amount and method are acknowledged and Production returns `completed`, `paid`, and `balance_due = 0`. An older unpaid acknowledgement leaves the payment and order in the local queue for the follow-up pass.
- The existing receipt/table safety rule remains: table release and receipt print flow happen only after Production confirms full settlement.

## Validation — completed on current PR head

- Push promotion workflow [run 48032334355](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48032334355): **success**. Full POS regression suite, allowlisted asset build and Wrangler production-bundle dry-run all passed.
- Pull-request checks on the same code head: POS session/Dine-in promotion, POS offline-history reconciliation, and POS arrival/inbox layout checks all **success**.
- Regression coverage includes concurrent sync waiting/coalescing, a queued follow-up after transient failure, exact payment-intent acknowledgement, stale unpaid acknowledgement retention, mismatched ID/amount rejection, zero-balance completion requirements and order-revision preservation.

## Scope and next step

- PR #56 is merged to the existing POS release branch. GitHub `main`, Website, Admin and Rider source/deployments were not changed.
- No Production order/payment/table was created or modified. No Supabase migration, schema mutation, Edge Function deployment, staff mutation or secret change was made.
- The reported browser failure is not yet marked live-accepted until a normal authorised Dine-in transaction confirms Production completed/paid/zero-balance, table release and History entry. Do not create artificial orders or payments for this acceptance.
- The generic browser error does not by itself reveal whether an independent Postgres RPC exception also occurred. Do not use Supabase Logs Explorer, log-query APIs or Log Ingestion to investigate; those surfaces are prohibited. Keep the payment queued and the table open if Production does not confirm full settlement.

---

# 🚫 ABSOLUTE FLAME CHICK RESTRICTION — ZERO SUPABASE LOG QUERIES / ZERO LOG INGESTION ACCESS

**This is an explicit user instruction for every branch, new chat, assistant/agent and Flame Chick task. It overrides any older or narrower logging instructions below.**

- **ZERO Supabase log-query usage is permitted.** Do not run even a tiny query, sample, one-off check, test, partial scan, filtered query or minimal-volume request. Do not use a fraction of a query (including 0.00001), and do not try to make a query cheaper. There must be no use at all.
- Do not open or use Supabase Logs Explorer, `query_logs`, log-query APIs, CLI commands, connectors, dashboards, SDKs, browser tools or any alternate/indirect interface to access or retrieve Supabase logs. Do not inspect, read, search, export, sample, filter, explain, troubleshoot or verify Supabase log data.
- **Do not access or touch Supabase Log Ingestion either.** Do not inspect ingestion usage, create/change/disable log drains, alter retention/routing/telemetry, or otherwise read or modify Log Ingestion or logging configuration.
- Historical clarification only: the **log query** exceeded **102 GB**; separately, **Log Ingestion usage was 0.10 GB out of a 1 GB allowance**. These are different measurements. Do not conflate them, and do not query either system to refresh the figures.
- **No exceptions for debugging, optimization, verification, security or convenience.** Use source inspection, static analysis, local/disposable tests, narrowly scoped non-log metadata reads and browser-visible errors instead. Do not create Production traffic to produce logs.
- Only the user can explicitly change this absolute prohibition. Until then, every new chat must obey it without asking to use even a small amount.

## CANONICAL CLOUDFLARE POS HOSTNAME — VERIFIED 2026-11-29

- Cloudflare account configuration confirms the Workers subdomain is exactly **`itsfahadahmed1234`**. The `flamechickpos` Worker has its workers.dev subdomain enabled.
- The one correct production POS address is **https://flamechickpos.itsfahadahmed1234.workers.dev**.
- This hostname includes the complete **`ahmed`** spelling. Never shorten it to `itsfahadah1234`.
- The GitHub repository owner is a separate identifier: **`itsfahadahmed1234-creator`**. The GitHub-only suffix `-creator` must NEVER be appended to a Cloudflare `workers.dev` hostname.
- Reject these incorrect hostname forms: `flamechickpos.itsfahadah1234.workers.dev` and `flamechickpos.itsfahadahmed1234-creator.workers.dev`.
- Use only the canonical address above in future POS links, handoffs, browser instructions, support messages and new chats.


---

# CURRENT CONTINUATION — MAIN BRANCH DELIVERY ASSIGNMENT FAILURE (2026-12-01)

**Production deployment completed and verified 2026-12-01.** Full record: `docs/handoffs/2026-12-01-delivery-assignment-diagnosis.md`.

- Operational branch scope: **Main only** (`branch_code=main`, `Asia/Karachi`). No second branch exists. Keep all defaults on Main; do not create second-branch selection/setup work.
- Read-only production check found one `dispatch_pending` delivery linked to a `ready` order, with no current assignment or active offer. Main had one active/accepting/available Rider with a recent heartbeat (~210 seconds) and no current assignment; one other active Rider was offline. Active global Admin role was present. No order/task/rider data was changed.
- Confirmed source defect: Delivery API `callDeliveryRpc()` receives separate database `error.code` and plain-language `error.message`, but the response formatter incorrectly derives the code from the message and strips its text. This converts safe business errors into a generic failure.
- Work branch: `fix/delivery-assignment-error-2026-12-01`; source fix allowlists known safe delivery business errors and sanitizes unknown internal DB errors.
- POS dispatch chooser freshness is aligned to the database's 10-minute heartbeat tolerance; POS offer copy is aligned to the database's 3-minute offer lifetime.
- A mocked Delivery API regression and POS source regression were added. Do not claim they passed until CI results are verified.
- Production Delivery API `flame-chick-delivery-api`: **ACTIVE version 6**, `verify_jwt=false` preserved. Known safe delivery business errors retain their code/message; unknown SQL/PostgREST errors remain sanitized.
- Cloudflare POS Worker `flamechickpos`: **version 18**, deployment `a2b1b2a2-d007-4977-b816-119f81574c91`, **100% production traffic**; Worker version ID `7e4beddb-6e31-4151-8a05-66bd3cbd13b3`. Existing `ASSETS` and `QZ_SIGNING_PRIVATE_KEY` bindings, compatibility date `2026-11-27`, Standard usage model, and observability settings are preserved.
- Release commit: `e812a57ba58a7fd169abd6038819dd927e9819d1` on `release/pos-rider-delivery-optimization-2026-11-28`. POS now uses the 10-minute Rider freshness check and 3-minute offer messaging.
- All five associated GitHub Actions workflows passed: [Rider/Delivery API regression](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46672363658), [Rider heartbeat/offer regression](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46672362335), [POS history regression](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46672362168), [POS arrival/live status regression](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46672362126), and [POS Cloudflare production deployment](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46672362237). Wrangler tests, allowlisted asset build, dry-run and deployment all passed.
- PR #22 remains open/draft (not merged); its reviewed changes were copied directly to the production POS release branch in commit `e812a57ba58a7fd169abd6038819dd927e9819d1`.
- The separate draft/receipt final-confirmation checkout work and Manager Flame Hour schedule override remain queued for a later deployment. No production order, task, rider, offer, customer, or payment mutation was performed.
- Absolute prohibition on Supabase Logs Explorer, log queries, and Log Ingestion remains unchanged.


---
---
---

# CURRENT CONTINUATION — RIDER HEARTBEAT / THREE-MINUTE OFFER WINDOW (2026-11-29)

<badge>DEPLOYED TO PRODUCTION</badge>

**Production rollout completed 2026-11-29.** The detailed handoff is `docs/handoffs/2026-11-29-rider-heartbeat-offer-window.md`.

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Release branch: `release/pos-rider-delivery-optimization-2026-11-28`
- Feature PR #12 merged at `88af1e021f0b719e23ed08f540c637accecb25e0`.
- Production-only Rider PR [#13](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/13) merged directly to `cloudflare/rider-production` at `38a955ccb0c1009e5b203ed2c859963b4b85672d`; only the 120s → 300s Rider background sync timer was changed on that branch.
- Supabase migration `20261129165532_flame_chick_rider_heartbeat_offer_window_v1` applied and verified in Production.
- Rider sync interval: **2 minutes → 5 minutes**. Realtime stays primary; 30-second disconnected fallback is unchanged.
- Server-side Rider stale-presence gates: **4 minutes → 10 minutes**.
- Database-authoritative Rider offer expiry: **1 minute → 3 minutes** across creation, acceptance expiry, reassignment and bounded expiry sweep.
- Cloudflare Pages project `flamechickrider`, production branch `cloudflare/rider-production`: deployment **`23f407e0-409d-4d9a-bb1f-264e773be04a`** succeeded, all stages complete. Production URL: `https://flamechickrider.pages.dev`.
- Regression workflow after SQL correction: [run 46286748985](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46286748985) — **success**.
- Estimated scheduled sync component for one Rider panel continuously active 24h: **720 → 288 calls/day** (432 fewer, 60%). This is an estimate, not a measured total; startup/resume, Realtime-triggered refreshes, actions and fallback calls remain additional.
- Delivery API runtime code/version was not changed or redeployed. The offer/freshness behavior is enforced by the verified database RPCs.
- No production test orders, payments, customer records, synthetic traffic, or Rider/staff data modifications were created. A pre-existing `new` dine-in order dated Nov 27 was observed; there were zero active delivery tasks/offers during the read-only operational check.
- Supabase Free plan unchanged. No Supabase branch was created. Do not use Supabase Logs Explorer, log queries, or Log Ingestion.

## Verification limitation

The SQL behavioral fixture `supabase/tests/flame_chick_delivery_commands_v1.sql` was not executed against a disposable database because none was available and no paid database branch was created. The production migration did execute its internal function-definition and privilege assertions; post-migration read-only checks verified the actual function bodies, ownership, SECURITY DEFINER/search_path and grants. No production order was used as a test.

---

# CURRENT CONTINUATION — POS DELIVERY / SOUND / CART UX (2026-11-29)

<badge>DEPLOYED TO PRODUCTION</badge>

**Release complete:** PR #11 merged to the isolated POS release branch and the production Cloudflare Worker deployment workflow completed successfully.

- Repository owner: `itsfahadahmed1234-creator` (include the full `ahmed` spelling).
- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Production release branch: `release/pos-rider-delivery-optimization-2026-11-28`
- PR #11 merge commit: `41096a4c8d6fd2beb271efd0efdeb6dd8330067f`
- PR: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/11
- Production release workflow: run `46280715781`, commit `41096a4c8d6fd2beb271efd0efdeb6dd8330067f`, conclusion **success**. Every step passed: pinned Wrangler install, POS tests, production asset build, Wrangler dry-run, and Cloudflare Worker deployment.
- Isolated release regression workflow: run `46280715802`, conclusion **success**.

## Production deployment state (verified 2026-11-29)

- Supabase project: `adkrxfnawdiljhjaavnj`, Flame Chick Production, Mumbai region, Free plan.
- Database migration `flame_chick_pos_free_delivery_v1` is applied as version **`20261129153502`**. The canonical source file in the release branch is now `supabase/migrations/20261129153502_flame_chick_pos_free_delivery_v1.sql`; the earlier mismatched `20261129151600_...` filename was removed to prevent a future `supabase db push` from attempting to reapply the change.
- `public.orders` now has `delivery_fee_waived boolean NOT NULL DEFAULT false` and nullable `delivery_fee_before_waiver numeric(12,2)`, guarded by `orders_delivery_fee_waiver_check`.
- Existing `orders_amounts_check` and `orders_delivery_snapshot_check` remain unchanged. `delivery_area_fee_snapshot` equals the actual charged fee (zero when waived); the verified configured pre-waiver amount is kept separately.
- `public.flame_chick_sync_pos_order(jsonb)` now checks both waiver flags are Boolean and consistent, resolves the configured fee server-side, limits waiver to Delivery, records waiver/original fee in staff-actor order-history metadata, keeps delivery task snapshots at the actual charged fee, and returns waiver fields for normal and stale-revision responses.
- RPC security verified after migration: `SECURITY DEFINER`, owner `postgres`, empty `search_path`, execute allowed to `service_role` only; no execute for anon/authenticated/PUBLIC. Existing service-role table DML restrictions remain.
- Order API `flame-chick-order-api` is **ACTIVE v13**. `verify_jwt=false` is unchanged from v12; the function continues to perform its own API-key and staff-session checks. Runtime files deployed: `index.ts`, `flame-chick-order-pricing.mjs`, `catalog-v3.js`, `catalog-v3-deal-view.js`, and `website-order-quote-token.mjs`.
- Cloudflare POS Worker `flamechickpos` is **version 11**, version ID `f8483786-dfc6-46db-9c26-178264c9e392`. Latest deployment ID `abd72845-644c-495d-9bbc-4b02673eeebd` assigns **100% traffic** to v11. It retains the expected `ASSETS` and `QZ_SIGNING_PRIVATE_KEY` bindings, compatibility date `2026-11-27`, and `/api/qz/sign` Worker-first asset routing.

## Delivered POS changes

1. **Not Listed / Other field alignment:** Delivery Area and Locality inputs align at the top of the same row.
2. **History location:** removed History from top navigation; Order History remains inside System & Data.
3. **Cart animation:** category/subcategory navigation no longer replays cart animation. Only actual item/quantity changes mark the affected item, and the marker is consumed once.
4. **Per-order Free Delivery:** cashier can select a waiver on an individual Delivery order. It remains disabled until a valid configured fee is available. Area/locality/address validation still applies, including for Not Listed / Other. Original server-resolved fee is preserved for audit/receipt; amount charged is zero.
5. **New online-order sound:** plays for newly received, pending Website delivery orders only, deduplicates previously seen order IDs, supports browser interaction-based audio unlock, and has enable/disable and Test Sound controls in System & Data.

## Tests and verification

- Feature POS CI run `46268643568`: passed regression tests, POS business-contract tests, full `test:cloudflare`, build and Wrangler dry-run.
- Feature Order API Deno CI run `46268737218`: passed Edge Function type checks and mocked Order API tests, including waived Delivery and malformed flag rejection.
- Release workflow run `46280715781`: all deployment steps passed (tests, build, Wrangler dry-run and deploy).
- Release regression workflow run `46280715802`: passed POS delivery-refresh and Delivery API mocked regressions.
- Cloudflare metadata independently confirms v11 at 100% traffic; Supabase metadata independently confirms migration `20261129153502` and Order API v13.

## Safety / remaining manual verification

- No Production test order, payment, or customer data was created.
- Website checkout logic and catalog image-loading behavior were not changed.
- No Vercel deployment or unrelated Worker/resource change was made.
- The prohibited Supabase Logs Explorer, log-query and log-ingestion systems were not accessed.
- Automated release tests passed. **User-confirmed live POS browser walk-through completed successfully on 2026-11-29:** the user checked the deployed changes and confirmed they are working fine. This closes the manual UI verification item for the five requested changes. No real test order was needed or created.
- GST remains deferred and unchanged.

---

# CURRENT CONTINUATION — SUPABASE EDGE FUNCTION OPTIMIZATION (2026-11-28)

Continue the existing Flame Chick Production project. Do not restart, rebuild the project from assumptions, or deploy unreviewed changes.

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Production branch: `work/production-source-audit`
- Current optimization feature branch: `supabase-edge-optimization-2026-11-28` (based on the latest production-source handoff; do not continue the diverged 2026-11-27 branch)
- Production Supabase project: `adkrxfnawdiljhjaavnj` (Flame Chick Production, Mumbai `ap-south-1`, Free plan)
- Production Edge Function versions observed during the prior source audit: Order API v12, Delivery API v4, Catalog API v4, Staff Admin v10. Re-check deployed source/version metadata only when needed; **do not inspect logs**.
- User asked to optimize Supabase Edge Functions and related backend paths. No permission to upgrade the Supabase plan or make unrelated product/schema changes is implied.
- No Production Edge Function deployment, migration, secret/Auth modification, or order/customer data write was made during the prior optimization audit.
- GST remains deferred.

## Important branch and test status

A feature branch named `supabase-edge-optimization-2026-11-27` was created during the earlier attempt. Its exact current head and contents must be verified from GitHub before relying on it. Do not assume that its source, tests, CI or deployment state is valid.

Earlier CI attempts were not fully green:
- A source-contract assertion referenced a stale website quote error name.
- A local order test failed because the disposable test DB did not have the required published catalog fixture.
- A Vercel deployment/build status also failed because of an existing Vercel Free-plan build/deployment limit; that is not evidence of a Supabase defect.
- A proposed Delivery API gateway JWT shortcut was reverted. Keep Delivery API `verify_jwt=false` unless a complete auth/CORS review proves a change safe; its handler performs internal Supabase Auth validation. In particular, do not break unauthenticated browser OPTIONS preflight.
- Do not report the optimization branch or its tests as successful without checking the current commit, source and actual test results.

## Optimization areas already identified

Treat these as review candidates, not approved changes. Inspect the current source and preserve existing behavior before editing.

1. **Order API independent reads:** candidate parallelization in `readBranchDeliveryConfiguration` (delivery areas and branch delivery settings) and `buildWebsiteContext` (independent catalog publication and restaurant metadata reads). Per-branch configuration reads may be parallelized after branch retrieval while preserving deterministic order and existing fail-closed behavior.
2. **Delivery API independent reads:** rider profile/preference and active-task lookups may be candidates for `Promise.all`, but assess consistency and race implications first. Do not weaken rider assignment isolation or authorization.
3. **Authentication and CORS:** Order API supports public anonymous Website requests and authenticated staff requests; do not add blanket JWT gateway enforcement. Delivery API currently requires its internal Auth validation because gateway JWT verification is disabled. Preserve the existing browser preflight behavior and staff/rider role/branch boundaries.
4. **Catalog reads:** `flame_chick_catalog_public_read` recomputes a SHA-256 checksum over published catalog JSONB. Review payload size, query plan and immutable publication/version semantics before proposing caching. Never introduce stale menu, price, availability, or checksum responses.
5. **Staff Admin RPC:** review the relatively more expensive `flame_chick_staff_admin_command` path and dashboard implementation only against the current source/schema. Do not combine calls into a broader SECURITY DEFINER RPC or widen privileges without a concrete security review and tests.
6. **Indexes:** the prior advisor surfaced 41 foreign-key index candidates, but many affected tables were tiny. Do not blindly create every suggested index. Inspect existing index prefixes, actual query patterns, table growth and write/storage cost before recommending targeted indexes.
7. **RLS:** prior review found RLS-enabled tables without policies but no direct anon/authenticated DML grants on the reviewed tables; the architecture was RPC-oriented. Do not add broad policies or remove RLS merely to silence advisor notices. Re-check actual privileges if a relevant change is proposed.

## Safe working method

- Read `PROJECT_HANDOFF.md`, this file, and the current source files/tests before edits.
- Inspect the repository/branch state and deployed function source versions through GitHub/Supabase function metadata as needed, but do not rerun or reproduce the specific 102 GB log query; obtain explicit approval before any new log-query activity.
- Prefer static checks, unit/contract tests and controlled local tests using disposable fixtures. Keep test requests off Production.
- Production SQL, if genuinely needed, must be read-only and narrowly scoped to schema/catalog/privilege/index inspection. Do not run migrations, writes, statistics resets, synthetic traffic, or heavy diagnostics as part of an optimization audit without explicit approval.
- Keep secrets out of source, output and handoffs. Never read or print service-role credentials.
- Preserve current authentication, CORS, idempotency, pricing, order/payment, rider isolation, cancellation/return audit, and staff role behavior.
- Stay on the Supabase Free plan. Do not enable paid features or add infrastructure without explicit approval.
- Do not deploy Edge Functions or apply migrations until the source review and tests pass and the user explicitly approves the rollout.

## Next concrete step

Run the mocked Order API and Delivery API Deno handler tests on `supabase-edge-optimization-2026-11-28` and inspect their actual results. Deno was not installed in the local environment during the 2026-11-28 review, so those tests remain unverified; do not treat the added GitHub Actions workflow as passed without a confirmed run. Then review the Staff Admin RPC and other database call paths for safe, evidence-based improvements. Keep all tests off Production. **Do not rerun or reproduce the specific 102 GB log query; obtain explicit approval before any new log-query activity.** Report accurately what passed, what failed, and what remains before asking for deployment approval.

## Catalog API review — 2026-11-28

- Deployed Catalog API v4 is byte-for-byte identical to the repository source. It reads only the current immutable publication and validates its schema/metadata before returning it.
- The `flame_chick_catalog_public_read(text)` RPC is `SECURITY DEFINER` with an empty search path and execute privilege granted to `service_role` only (not `anon` or `authenticated`).
- Current published V3 snapshot size observed through a narrow read-only query: **51,548 bytes as JSON text** (15,840 bytes stored as JSONB). The current publication is number 2.
- `catalog_publications` has BEFORE UPDATE/DELETE and BEFORE TRUNCATE immutability triggers. `service_role` has SELECT only on this table and no INSERT/UPDATE/DELETE privilege; only the database owner can write. The publication table and current-publication pointer have PK/unique/index coverage on the join keys, and restaurants has a unique slug index.
- Decision: **no Catalog API, checksum, cache, or index change in this stage.** The existing SHA-256 recomputation is an integrity guard; the snapshot is small, publication immutability is already enforced, and no new evidence justifies weakening the integrity check or risking stale menu/pricing data. Do not cache public menu/price/availability responses without a separately designed publication-aware invalidation mechanism.
- These were read-only schema/metadata checks. No table write, migration, log query, synthetic Production request, or ingestion-setting change was performed.

# CURRENT STATUS — POS MANUAL DELIVERY AND RECEIPT PRINT FIX DEPLOYED

**Release completed:** 2026-11-27 22:04 Asia/Karachi

- Repository: itsfahadahmed1234-creator/flame-chick-platform
- Production branch: work/production-source-audit
- Release commit: 1fc02ec433d8e8c8d82b0a8d0ef101e34b1aaf50
- Pull request: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/1 (merged)
- POS app: apps/flame-chick-pos
- Cloudflare Worker: flamechickpos
- Live URL: https://flamechickpos.itsfahadahmed1234.workers.dev
- Active Worker version: 7
- Active version ID: ab9b5ed4-e5d0-4093-bc8b-8e3602906c7e
- Active deployment ID: 814e7823-a2bc-44f0-9112-bc8d876f38e3
- Traffic allocation: version 7 receives 100%
- Cloudflare Workers Build ID: f13cee5b-17ed-438c-b774-a55aebd85627 (successful)

## Deployed behavior
- Manual Delivery Place Order shows an immediate circular spinner, disables the button, blocks rapid duplicate clicks, and restores the original button markup/state after completion or failure.
- Receipt modal and print preview now wait for the existing QZ print promise. Confirmed success closes the popup. Failed/cancelled attempts keep it open with an error and allow retry.
- Existing order creation, validation, idempotency, payment preference, receipt content, QZ signing, printer routing, and browser fallback were preserved.
- The existing QZ_SIGNING_PRIVATE_KEY remains an encrypted Worker secret binding. Its value was not read or changed. The ASSETS binding and worker-first /api/qz/sign path remain configured.

## Verification
- Dedicated feature release gate passed on feature commit 49453c21f0e14c38b7d979b67316e37a727ef2b6, GitHub Actions run 46038422599. It passed six mocked UI tests, receipt contract tests, QZ adapter diagnostics, QZ signer syntax, and payment/catalog/sync contracts.
- The production POS/Rider static workflow run 46038587720 still fails two known stale ops-source-hygiene assertions (returned-order filter expression and PaymentMethod casing). These mismatches were confirmed at the original base commit and were not introduced or changed by this release.
- Staff Admin Role Boundary QA run 46038587780 passed; Admin static checks run 46038587644 passed.
- External browser/HTTP smoke testing was unavailable from the execution environment. On 2026-11-27 at 22:14 Asia/Karachi, the user confirmed that the live POS is working after hard-refresh and verification. This user confirmation closes the outstanding live UI verification for this release.

## Scope and safety
- Vercel POS remains available as fallback.
- No Website, Admin, Rider, Supabase schema/data/functions, Vercel aliases, DNS, or unrelated Cloudflare Worker was changed by this POS release.
- A separate feature-preview build for Worker flame-chick-platform failed on its own preview trigger and created no deployment; that Worker remains otherwise unchanged.
- No Production orders, payments, IndexedDB clearing, or physical printer jobs were used in QA.
- Private Cloudflare minutes archive remains unsynchronized. R2 is not enabled; KV/D1 were absent. No subscription, billing, bucket, or payment settings were changed.

## Verification outcome
User confirmed on 2026-11-27 at 22:14 Asia/Karachi that the deployed POS changes are working. Treat Manual Delivery submit feedback and receipt popup behavior as user-verified in production. No additional order/payment/print test was requested or performed during this confirmation.

Read docs/handoffs/2026-11-27-pos-manual-delivery-receipt-print-ux-minutes.md for the chronological record.

# HISTORICAL — INITIAL POS CLOUDFLARE HOSTING INSTRUCTIONS (COMPLETED)

# NEW-CHAT EXECUTION DIRECTIVE — POS CLOUDFARE DEPLOYMENT

**This is the next task. Continue the existing Flame Chick POS work; do not restart the project.**

1. Take the POS changes already prepared on the Vercel-bound working branch and deploy them to the newly connected Cloudflare account instead. The Vercel Free-plan daily deployment API quota was exhausted, so the new chat must not attempt another Vercel deployment or upgrade/bypass its limit.
2. The latest validated POS application source is already pushed to GitHub at commit **`41c8aea80febd434048e50c352b386c01b02e7d4`**, branch `work/production-source-audit`, app root `apps/flame-chick-pos`. This is the exact source candidate for the new POS host. Later commits in this branch are handoff/documentation updates only; verify the current branch and POS app tree before packaging. Do not deploy `main`.
3. Create a separate Cloudflare Workers + Workers Static Assets project/Worker named exactly **`flamechickpos`** in the already-connected Cloudflare account. Deploy and validate the POS on its Workers hostname. The expected hostname is `https://flamechickpos.itsfahadahmed1234.workers.dev`; verify the actual hostname after project creation. There is no verified custom domain/zone on this account, so do not invent a domain suffix or change DNS.
4. Build/upload only the public POS UI and required public browser assets. Implement the Worker-side `/api/qz/sign` endpoint as part of this same hosting task. Keep the QZ private signing key in an encrypted Cloudflare Worker secret; never put it in the public asset bundle, source, chat or logs. Preserve existing Supabase staff authentication, role checks, RSA-SHA512 signing, certificate match, CORS, payload-size limits and throttling.
5. Do not touch the separate Website work. Another ChatGPT conversation owns the Website source, hosting and deployment. Do not edit or deploy `apps/flame-chick-website`, its Cloudflare Worker/Pages project, domain, DNS, settings, secrets or build. Create only the isolated POS project `flamechickpos`. Leave the existing unrelated `flame-chick-platform` Worker untouched.
6. Do not change the Production Supabase schema/data/functions for hosting-only work. The required backend is already live: migration `20261127090208`, Order API v12, Delivery API v4, Catalog API v4 and Staff Admin v7. Reuse it.
7. Keep the existing Vercel POS Production URL and its deployment as fallback until Cloudflare is verified. Do not switch aliases, delete Vercel projects or claim a DNS cutover.
8. After deployment, perform read-only/synthetic checks for POS loading, static assets, sign-in/session, History/order-board/dispatch reads, and QZ signer 401/authorized signature behavior. Never create customer/test orders or payments, clear browser local storage, or enable kitchen/automatic printing.
9. Once the POS host is deployed and verified, update all handoffs with its actual Worker version, hostname, source SHA and test results. **Only then** move to the next work phase: review what remains for the Admin app, Rider portal and any further POS fixes, and plan their hosting separately. Do not deploy Admin/Rider as part of this POS task.

**Success means:** the latest validated POS changes—not the old Vercel production build—are live and smoke-tested on the isolated Cloudflare Worker `flamechickpos`, while Website hosting and existing Vercel fallback remain untouched.

---

## After the POS Cloudflare deployment — later work phase

Do not mix these into the immediate POS host task. Once `flamechickpos` is deployed and verified, review the remaining Admin and Rider work and any remaining POS fixes, then plan each app's hosting/deployment as a separate scoped phase. The Website remains owned by the other ChatGPT conversation. Preserve the same shared-account resource isolation and do not create a combined multi-app Worker without explicit design approval.

# NEXT TASK — 2026-11-27 — MOVE POS HOSTING TO THE CONNECTED CLOUDFLARE ACCOUNT

**Read first:** `docs/handoffs/2026-11-27-cloudflare-pos-hosting-continuation.md` (new-chat continuation). This is now the immediate next task. Keep the existing Vercel site as a fallback, but make Cloudflare the new POS host so the POS no longer depends on Vercel.

## Latest POS source to upload

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Branch: `work/production-source-audit`
- Validated POS source pin: `41c8aea80febd434048e50c352b386c01b02e7d4`
- POS root: `apps/flame-chick-pos`
- The later hosting-handoff commits changed documentation only, apart from `apps/flame-chick-pos/README.md`, which now records the Cloudflare hosting direction. The latest complete-tree comparison confirms that all **14 POS files other than README.md** remain byte-for-byte identical to validated source pin `41c8aea80febd434048e50c352b386c01b02e7d4`. The handoff commits after the validated POS source pin are documentation-only; re-check the current branch HEAD before upload. do not include README.md, tests or the Node signer source in public assets.
- This is the latest validated **source candidate**, not a Cloudflare deployment. No Cloudflare POS project/deployment exists yet.

## Connected Cloudflare account / target

## Parallel Website work — strict separation

- A separate ChatGPT conversation is actively handling the Flame Chick **Website**. That conversation owns Website investigation, source edits, builds, hosting configuration and deployment.
- This continuation is **POS hosting only**. Do not open, edit, deploy, reconfigure, or otherwise interfere with `apps/flame-chick-website`, its hosting project, Worker/Pages resources, DNS, environment variables, build pipeline, or Website domain.
- Do not create a shared combined Website+POS Worker. Create only the independent POS Worker/project named `flamechickpos` and limit all Cloudflare writes to that POS resource.
- The Cloudflare account is shared, so inspect account-level resources read-only only as needed to confirm names and avoid collisions. Leave every resource owned by the Website conversation untouched.
- Coordinate only if a shared account/domain conflict is discovered; do not assume the Website chat is finished or wait for it before preparing the isolated POS Worker.

**Upload boundary:** The unchanged source files include private Node QZ signer code and test files. They are not public assets. Build the public static output from a strict allowlist (POS HTML, browser JS/CSS, public SVGs and the public leaf certificate only); port the signer separately to Worker code and keep its private key as an encrypted secret.

- Account: `Itsfahadahmed1234@gmail.com's Account`, connected identity `itsfahadahmed1234@gmail.com`.
- Workers subdomain: `itsfahadahmed1234`.
- Exact requested new POS Worker/project name: `flamechickpos`.
- Expected initial verification hostname: `flamechickpos.itsfahadahmed1234.workers.dev`; this is not yet the final business-critical custom domain.
- The account had no zones at the read-only check. Full custom domain/TLD is unknown; do not invent a suffix, buy a domain, add a zone or change DNS. Cloudflare recommends a custom domain/route rather than workers.dev for business-critical production; the workers.dev hostname is for initial validation.
- A separate existing Worker named `flame-chick-platform` is present; leave it untouched.
- Use a separate Workers + Workers Static Assets project for the POS, with a Worker route for QZ signing. Keep Supabase as the backend and use the existing Production project/API.

## Production backend remains deployed

Supabase migration `20261127090208` is applied. Order API v12 and Delivery API v4 are ACTIVE. Do not redeploy them as part of hosting-only work. Existing data counts at rollout were 25 orders and 14 payments, unchanged.

## Hosting and security boundaries

- The current Vercel POS production URL still serves its older commit. The latest new Vercel build is blocked by its daily `api-deployments-free-per-day` quota. Do not try Vercel again, upgrade it, or bypass the cap for this task.
- Preserve the current Vercel production host as rollback/fallback until Cloudflare's new host is verified; do not delete its project or detach aliases.
- The POS is plain static HTML/JS with no package.json/build script or Wrangler/Cloudflare config. Inspect and create a deterministic safe assets build.
- The current Node QZ signer at `api/qz/sign.js` uses Node crypto/fs and `QZ_SIGNING_PRIVATE_KEY`; it must be ported to a supported Workers runtime. Store the private key only as an encrypted Cloudflare Worker secret. Do not retrieve the Vercel secret or expose any key in Git, chat, HTML or logs.
- Preserve Supabase staff auth, Active Admin/Owner/Manager/Cashier role checks, RSA-SHA512 QZ signature and certificate matching, strict CORS, request limits, and rate limiting.
- Keep the public leaf QZ certificate served at `/qz/digital-certificate.txt`; never bundle the root CA/private material.
- Do not upload server-side Node sources, tests, hidden files or secret/config files as public static assets.
- No unrelated Website/Admin/Rider hosting, DB changes, Edge Function changes, new database/services, new zones, paid plan changes, customer orders, payments, or physical printing changes.
- GST remains deferred; kitchen/automatic printing stays disabled; keep branch `work/production-source-audit`; never change `main`.

---

# PRODUCTION RELEASE CHECKPOINT — 2026-11-27 (backend deployed; POS frontend quota-blocked)

**This checkpoint supersedes earlier release-gate statements below that say no Production migration or Edge Function deployment has occurred.** The Production backend rollout was explicitly approved by the user and is complete. The Vercel POS frontend release remains blocked by the Free-plan daily deployment API quota.

## Approved Production backend rollout — completed

- Production Supabase project: `adkrxfnawdiljhjaavnj` (Flame Chick Production, Mumbai `ap-south-1`, ACTIVE_HEALTHY, Free).
- Migration `flame_chick_delivery_payment_preference_v1` applied successfully; Supabase assigned remote version `20261127090208`.
- Verified `orders.proposed_payment_method` exists and `flame_chick_get_staff_context(uuid)` exists. Context RPC is postgres-owned, SECURITY DEFINER with empty search_path, executable by service_role only; anon/authenticated cannot execute it.
- Order sync RPC retains the original privileged boundary: postgres owner, SECURITY DEFINER, empty search_path, service_role execute only.
- Production Edge Functions now active: `flame-chick-order-api` **v12** (was v11) and `flame-chick-delivery-api` **v4** (was v3). `flame-chick-catalog` remains v4; `flame-chick-staff-admin` remains v7. Existing verify_jwt settings were preserved.
- Required local dependencies were included in the Order API bundle. Delivery API has no local static imports.
- Post-deploy logs for the Order API and Delivery API show successful GET 200 responses during the check window. No synthetic or real order/payment was submitted for this release.
- Production rows remained unchanged: **25 orders, 14 payments**, zero populated proposed payment preferences. No order, payment, refund, or customer record was created/updated by this rollout.

## POS frontend Production release — blocked, not live

- Intended source: `work/production-source-audit` commit `41c8aea80febd434048e50c352b386c01b02e7d4`.
- Vercel project: `flame-chick-pos-development`, project ID `prj_oWxuLLIJBMutlBzVX4Ko5N4jBWEw`, team `faha-d` (Hobby/Free), Production domain `flamechick-pos.vercel.app`.
- First deployment record `dpl_e6m7PKSdzBi45QsETHtJaHJje8zH` was immediately CANCELED by the project's Ignored Build Step; it did not go live.
- One direct retry with the Ignored Build Step temporarily set to `exit 1` was rejected by Vercel HTTP 402: `api-deployments-free-per-day`, more than 100 deployments, retry after 86400 seconds. This is the daily API deployment quota, not the separate hourly build quota. No paid upgrade was made and no bypass attempted.
- The Ignored Build Step was restored to `exit 0` immediately afterward. Preserve this guard and do not trigger another Vercel deployment until the daily API deployment quota has reset.
- Verified current production alias: `flamechick-pos.vercel.app` still points to `dpl_6VuqJfbd89a7f1V6TTVL6L6n2CEjP`, built from older commit `f6ce0ea49aeb165fec382280dcc3f90c4747a706`. The new POS frontend changes are **not** visible on the live domain yet.
- The user explicitly approved continuing the POS Production release. No further approval is required for the same intended release once the Vercel quota permits it. Do not switch target/team/project or change plan.

## Source validation and remaining work

- Source commit `41c8aea80febd434048e50c352b386c01b02e7d4`: Edge Function Static Checks passed (run `45966924938`); Admin/POS/Rider static checks passed (run `45966924959`); full disposable role/payment/delivery/website/order/concurrency QA passed on `09bbf49c22ca74df62ea25f93ecc4f5a206382a9` (run `45966592721`). Subsequent changes before `41c8aea` were test/fixture-only.
- The new POS includes History paging and Delivery payment-preference UI; backend contracts for the new code are deployed, but frontend release is still outstanding.
- After quota reset: re-check current branch HEAD and exact Vercel daily quota; restore/use a single intentional Production build for the reviewed branch/commit; verify deployment READY; assign/read back `flamechick-pos.vercel.app`; run non-writing production smoke checks for sign-in, History read, order board and Rider dispatch. Do not create a real order or payment merely to validate deployment.
- Keep Free plan, GST deferred, kitchen printing disabled, and Flame Chick in pre-launch state until the remaining role/physical-printer/backup and full operational rehearsal gates are completed.
- Existing Supabase advisor findings remain: 51 INFO `rls_enabled_no_policy`, one WARN `auth_leaked_password_protection`, plus performance advisor findings (41 unindexed foreign keys and 23 unused indexes). These are recorded as project-wide existing findings, not attributed to this migration. Do not claim a clean advisor baseline.

---

# CURRENT TASK — 2026-11-27 — POS DINE-IN / TAKEAWAY SYNC + TABLE PAYMENT ERROR

**Next task handoff:** `docs/handoffs/2026-11-27-pos-dine-in-takeaway-sync-followup.md`

## Current POS Production release

- Live POS: https://flamechick-pos.vercel.app/
- Vercel account/team: `imfahad0123-5106` / `FahaD` (Hobby / Free).
- Project: `flame-chick-pos-development`; project ID `prj_oWxuLLIJBMutlBzVX4Ko5N4jBWEw`; root `apps/flame-chick-pos`.
- Production deployment `dpl_6VuqJfbd89a7f1V6TTV6L6n2CEjP`, READY, built from `work/production-source-audit` at commit `f6ce0ea49aeb165fec382280dcc3f90c4747a706`.
- Domain `flamechick-pos.vercel.app` is verified and attached. The prior account's separate `flamechickpos.vercel.app` was not changed.
- Ignored Build Step was restored to `exit 0` after the deliberate Production deployment. Preserve this deployment-quota guard.
- QZ signing private key is Sensitive and configured for Production; never decrypt/read/expose it.
- QZ Tray / Windows print queue integration succeeded on the development PC; actual paper output, cut, alignment and restaurant PC are not verified. Kitchen print stays disabled.

## Verified findings and current POS fix stage — 2026-11-27

- Takeaway remains receipt-gated: sync begins only after the cashier clicks **Print & Complete**, as confirmed by the user.
- Rs. 1,348 Dine-in attempt: PostgreSQL rejected a duplicate active-table key. Production has active served/unpaid checks on T1 and T2; the original POS table picker relied on local IndexedDB only.
- Rs. 599 local failure: Production has FC-261127-0002, a PKR 599 Pickup order completed and paid through one successful bank payment. The local-to-server sync UUID mapping is not provable from the legacy display ID alone; do not submit another order/payment.
- The Dine-in checkout handler reassigned a `const` variable. The receipt finalizer also skipped payment submission for an already-synced check, and table payment unnecessarily advanced the order revision despite the database same-revision payment path.
- Working-branch fixes add payment-only Dine-in finalization, stable payment request reuse, read-only reconciliation of an exact completed/paid server match, server-aware Dine-in table occupancy and a sync wake-up flag. Takeaway's Print & Complete gate is preserved.
- Production database rows, migrations, Edge Functions and Vercel configuration remain unchanged. No order or payment was created for diagnosis.

The first POS static CI run passed on `bde1c66eb0dc0f79a6489faa9bf3874090ac1220`; a follow-up now covers History API payment fields and executes the actual Dine-in payment handler in a VM regression. Await that CI run before one intentional Preview is prepared. No Production deployment is authorized. Keep Hobby/Free, GST deferred, kitchen printing disabled and physical printer output/cut/alignment unverified.

## Mandatory first actions in the new chat

1. Read this file and the focused handoff above before editing.
2. Read `README.md`, `docs/architecture/overview.md`, `docs/operations/production-readiness-checklist.md`, and related POS sync/payment handoffs, especially:
   - `docs/handoffs/2026-11-26-new-vercel-pos-preview-project.md`
   - `docs/handoffs/2026-11-25-pos-history-delivery-payment-checkpoint.md`
   - `docs/handoffs/2026-11-25-pos-production-delivery-sync-hotfix.md`
   - `docs/handoffs/2026-11-23-cashier-payment-collection-v1.md`
   - `docs/handoffs/2026-11-25-rider-access-admin-main-branch-fix.md`
3. Verify current branch head and deployment before any source change. Continue on `work/production-source-audit`; do not touch `main`.
4. Inspect actual current POS source, tests, current Order Edge Function bundle/version and relevant Production schema/API contract. Do not infer from Demo code or stale handoffs.
5. Use synthetic/disposable QA, add regression tests and report evidenced root causes. No Production DB mutations, migrations, function deployments, or Vercel Production releases as debugging shortcuts. If a Production change is necessary, explain and seek separate approval.
6. Batch fixes, run relevant CI, then make at most one intentional Preview deployment; restore Ignored Build Step to `exit 0` immediately. User must verify Preview before any separately approved Production rollout.
7. Keep Free plan, no GST implementation, no secret exposure, no real orders/payments, no live restaurant operation until the full rehearsal/backup/restore/role and physical-printer gates are passed.

---

# CURRENT WORK CHECKPOINT — ADMIN, POS, RIDER RELEASE / PRIVATE REALTIME
**Updated:** 2026-11-25  
**Focused handoff:** `docs/handoffs/2026-11-25-rider-access-admin-main-branch-fix.md`

## Current release
All three existing app domains now route to Ready deployments built from source commit `6cff4a250abb1bdeb59fb4bedd90f28e6915210d`:
- Admin: https://flamechicadmin.vercel.app/ — `dpl_HhALuZw9UXTercZEN3mN44JSUDUe`
- POS: https://flamechicpos.vercel.app/ — `dpl_4QFxTS5gYsN8nei5iW8KCw5Ye8Us`
- Rider: https://flamechickrider.vercel.app/ — `dpl_2XDw6cQ4RJReYAE1SpkBUsjhC79y`

The Vercel promote API returned 422 for the manual deployments; each verified existing custom domain alias was therefore reassigned directly to its matching Ready deployment. Read-after-write alias checks confirmed all three mappings. Vercel deployment target metadata remains `null`; use the verified production domain aliases as evidence of the live routing.

## Private Realtime
Production migration `20261125092751_flame_chick_private_ops_realtime_broadcasts` applied and verified. Five triggers cover orders, delivery tasks, offers, assignments and rider profile state. Private topic authorization restricts POS to active branch staff and each Rider to their own topic. Payloads contain identifiers only; no customer or rider PII. POS has reconnect catch-up and polling fallback. Rider now uses a private Broadcast channel, remains connected when Busy/Offline to receive current assignment updates, and refreshes through the authorized delivery API with fallback polling. Rider sign-in/initial load does not depend on Realtime.

Staff provisioning migration `20261125083051_flame_chick_staff_main_branch_rider_provisioning` also remains applied. Exactly one active Main branch; Fahad’s existing Rider role/profile remain active and matched. Production records preserved: 11 orders and 3 delivery tasks, no unresolved delivery tasks.

## QA
- Full disposable Realtime/staff/delivery/POS/website/concurrency suite passed on `c41e9e01417d54276e3f96d09e5117660c8f05dc`, run `45583412377`.
- POS/Rider static tests passed on `878a4e71a37f6088fb47f0442424586b24b5ea4e`, run `45584213000`, including Rider Busy/Offline socket continuity.
- Admin static checks passed on `79b9a49f91613d46024da7134d0ae530c22c7d45`, run `45584204475`.
- POS/Rider static checks including the final migration path reference passed on `9c4865204c673ab156b07e8a89e680082650577b`, run `45586021243`.
- Final filename-aligned Staff Admin/Realtime/operations QA passed on `6cff4a250abb1bdeb59fb4bedd90f28e6915210d`, run `45586028686`.
- Catalog publication validation QA passed on the same final commit, run `45586028742`; Catalog V3 menu importer QA passed on the same final commit, run `45586028129`.
- Post-deploy Vercel error-cluster queries returned no error clusters for Admin, POS or Rider. The short-window runtime-log queries returned no log entries, so an actual live browser Realtime event round trip remains to be confirmed by user testing.

## Production routing and live Realtime
- Existing custom production domains have been reassigned and verified to new READY deployments from commit `6cff4a250abb1bdeb59fb4bedd90f28e6915210d`:
  - Admin `flamechicadmin.vercel.app` → `dpl_HhALuZw9UXTercZEN3mN44JSUDUe`
  - POS `flamechicpos.vercel.app` → `dpl_4QFxTS5gYsN8nei5iW8KCw5Ye8Us`
  - Rider `flamechickrider.vercel.app` → `dpl_2XDw6cQ4RJReYAE1SpkBUsjhC79y`
- The Vercel promote API returned 422 for manually created deployments. The verified custom domain aliases were instead reassigned directly to these READY deployment IDs, then read back and confirmed. Do not describe the request_promote API operation as successful.
- Supabase Realtime migration `20261125092751_flame_chick_private_ops_realtime_broadcasts` is applied. Five triggers and one private-channel authorization policy were verified in Production. POS uses branch-private Broadcast; Rider uses a private topic bound to auth.uid(). Broadcast payloads contain identifiers only. Poll/reconnect fallback remains active.
- Production staff provisioning migration `20261125083051_flame_chick_staff_main_branch_rider_provisioning` remains applied and verified.
- Preserve all existing Production data: 11 orders and 3 delivery tasks, with 0 unresolved delivery tasks at the pre-deploy check. One active Main branch; Fahad’s existing Rider role and profile remain active and matched.
- No customer order or payment was created for deployment validation. GST remains deferred. Restaurant launch and live trading are not cleared.

## Latest manual verification — 2026-11-25

- Admin sign-in and Staff & Riders page: user-confirmed successful.
- POS sign-in, Online Orders and dispatch: user-confirmed successful. POS displayed **“Realtime active · event-driven updates”** and showed a Rider online.
- Existing Fahad Rider account: user-confirmed successful sign-in; profile `fahad`, code `R-BC80D848`, with **“Live updates”**.
- User completed a controlled POS Delivery rehearsal and confirmed that POS/Rider Realtime updates occurred.
- Narrow read-only Production audit matched the 15:20–15:30 PKT window to `FC-261125-0003`: delivery accepted by Fahad at 15:26:50, picked up 15:26:56, delivered 15:27:08; order completed. A successful cash collection of PKR 599.00 was recorded at 15:27:32; balance is zero. The app's cash collection record is not independent proof of physical cash movement.
- Sanitized event timeline is preserved in `docs/handoffs/2026-11-25-rider-access-admin-main-branch-fix.md`. No broad logs export, production mutation, order deletion/refund, migration, new account, deployment, or alias change occurred.
- Do not repeat this production test merely to reconfirm Realtime. Keep the rehearsal order as an audit record unless a separate accounting decision authorizes a correction.
- Production remains **pre-launch** pending the remaining permission/edge-case rehearsal. GST deferred; Free plan and one Main branch preserved.

## Next steps for user
1. Hard-refresh and sign in at Admin `https://flamechicadmin.vercel.app/`, POS `https://flamechicpos.vercel.app/`, and Rider `https://flamechickrider.vercel.app/`.
2. Confirm POS shows Realtime connected and updates its order/dispatch board from authorized events.
3. Confirm Rider dashboard loads. Test an existing or specifically approved controlled assignment; verify the Rider receives only their own event and POS sees the status change.
4. Report actual sign-in and event results. Do not create real customer orders or collect payments during this check.

The current branch remains `work/production-source-audit`; do not merge main/master. Production is deployed but remains pre-launch pending manual operational rehearsal. GST stays deferred.

---

# PRODUCTION OPERATIONAL MIGRATIONS — APPLIED
**Updated:** 2026-11-25 (historical migration rollout notes retained below)
**Production project:** adkrxfnawdiljhjaavnj (Flame Chick Production, ap-south-1, Free)
**Repository:** itsfahadahmed1234-creator/flame-chick-platform
**Branch:** work/production-source-audit

The user clarified that Flame Chick has no live operational system or order records and explicitly approved applying the seven operational migrations without manual backups at this pre-launch stage. The live DB was checked immediately before apply: 0 orders, 0 order items, 0 payments, 0 delivery tasks, 0 delivery offers, 0 rider profiles. Existing catalog/setup records were present and preserved: 1 restaurant, 1 branch, 25 products, 28 variants, 6 deals, 1 Auth user. Do not describe the whole database as empty.

All seven migrations were successfully applied to Production, sequentially, through Supabase MCP `apply_migration`. The tool assigned authoritative migration versions; the source filenames on this work branch were then renamed to match those exact remote versions. No remote migration ledger rows were manually edited. Final applied versions:
1. `20261124033406_flame_chick_operational_schema_v1`
2. `20261124033413_flame_chick_staff_role_projection_rpc_v1`
3. `20261124033417_flame_chick_delivery_offer_identity_guard_v1`
4. `20261124033422_flame_chick_delivery_commands_v1`
5. `20261124033426_flame_chick_payment_collection_v1`
6. `20261124033430_flame_chick_website_order_create_v1`
7. `20261124033433_flame_chick_website_order_idempotency_lookup_v1`

Production now has 33 migrations (26 previous + 7 operational). Post-apply checks verified operational tables exist with RLS enabled; all order/payment/delivery tables have 0 rows; catalog counts remain unchanged. Verified privileged RPCs are owned by postgres, SECURITY DEFINER, configured with empty search_path, executable by service_role, and not executable by anon/authenticated. Existing catalog and staff records remain intact. Security advisor still reports the pre-existing RLS-enabled/no-policy INFO lint class (51 findings) and Auth leaked-password-protection WARN; compare/resolve these in a separate security remediation task, do not claim zero lints.

Manual backups were explicitly deferred by the user until before real customer orders are accepted. Before accepting real orders, introduce and verify Free-plan manual schema/data/roles exports and restore procedure. No orders are currently live, so no business transactions were affected.

Still not done / not authorized by this migration approval: setting Edge Function secrets; deploying or changing Edge Functions; Rider Push implementation (ciphertext schema mismatch remains); enabling Realtime; configuring delivery areas / Not Listed fee; V3 storefront cart/checkout; enabling branch website order flags; catalog publication changes; Vercel deployment. Website ordering remains disabled. GST remains deferred. Rider Delivered still does not mean payment collected; Cashier must collect the full payment before completion/history.

**Important:** The source migration files were renamed to the generated Production version IDs. Do not restore the previous 20261123 filenames or apply them again. Run local full migration replay after this filename alignment before the next code release. Current GitHub update commits include the migration file renames; latest commit will be verified separately.

---

## Supabase CLI v3 — exact one-at-a-time migration procedure (approved rollout)

This section supersedes generic `db push` alternatives elsewhere in older notes. Current Supabase CLI v3 is local by default for database commands, so specify the Production target explicitly every time. Official docs:
- [CLI migration up](https://supabase.com/docs/reference/cli/supabase-migration-up)
- [CLI db dump](https://supabase.com/docs/reference/cli/supabase-db-remote)
- [CLI v3 migration guide](https://supabase.com/docs/guides/local-development/cli/migrating-to-v3)

Use `supabase migration up --remote=adkrxfnawdiljhjaavnj --yes`, not `apply_migration` and not direct SQL/manual migration-ledger edits. For each run, keep only the *next* pending migration file in `supabase/migrations`; temporarily move the later pending files outside that directory, run one migration, verify the exact version/name with `supabase migration list --remote=adkrxfnawdiljhjaavnj` and a read-only query, then restore the moved files before proceeding. Use a cleanup/finally block so no source migration file can be left outside its original location. Do not add `--include-all` unless a separate reconciliation proves it is necessary. Do not use `db push` for this controlled sequence because it can also include roles, seed inputs and other push inputs.

CLI v3 unattended/agent runs require `--yes` for hosted migrations; that flag is appropriate here because the user approved this exact seven-migration rollout. Never use `--yes` for any additional Production action outside that approval. CLI v3 database queries must use the SQL as a positional argument and `--read-only`, e.g.:
```powershell
supabase migration list --remote=adkrxfnawdiljhjaavnj
supabase migration up --remote=adkrxfnawdiljhjaavnj --yes
supabase db query "select version,name from supabase_migrations.schema_migrations where version = '20261123160000';" --remote=adkrxfnawdiljhjaavnj --read-only
```
Repeat the final two commands with the exact next migration version only after the previous migration's object, ACL/RLS and smoke checks pass. The one-at-a-time method requires backing up and validating exports first. The active session still has no local shell/CLI execution, so none of these commands has been run.

---

# APPROVED PRODUCTION MIGRATION ROLLOUT — EXECUTION CHECKPOINT
**Date:** 2026-11-24  
**Approval:** User explicitly approved the seven-migration Production rollout in this conversation.  
**Production project:** `adkrxfnawdiljhjaavnj` — Flame Chick Production, Mumbai, Free plan.  
**GitHub repository:** `itsfahadahmed1234-creator/flame-chick-platform`  
**Branch:** `work/production-source-audit`  
**Verified source commit before this handoff update:** `cc8ae79eefaae62467c9f3cf7401781722c5dffb`

## Result of approved preflight

- Production is `ACTIVE_HEALTHY`, PostgreSQL 17.12.
- Production ledger is unchanged at 26 migrations; branch source contains 33. All 26 common migration versions/names match. The seven operational migrations listed below remain unapplied.
- The operational objects remain absent: `orders`, `order_items`, `delivery_tasks`, `delivery_task_offers`, `rider_profiles`, and the associated order/delivery/payment RPCs.
- Existing production catalog data is present: 1 restaurant, 1 branch, 8 categories, 25 products, 28 product variants, 6 deals, 6 deal variants and 2 catalog publications. There is also 1 staff profile, 1 staff-role assignment and 1 active Auth user.
- The active Production Edge Function is `flame-chick-staff-admin` v1. It sends authenticated requests through `flame_chick_staff_admin_command`; the Edge Function source does not directly read `user_profiles` or `user_roles`. Current `service_role` SELECT privileges on both tables are already absent. The planned role-projection migration is compatible with that current function path.
- Baseline Supabase advisors currently report 33 INFO-level `RLS Enabled No Policy` findings and 1 WARN for Auth leaked-password protection being disabled. These are baseline findings captured before the pending migrations; compare after rollout rather than claiming zero current findings.

## Seven migrations approved, but not applied

1. `20261123160000_flame_chick_operational_schema_v1`
2. `20261123170000_flame_chick_staff_role_projection_rpc_v1`
3. `20261123171000_flame_chick_delivery_offer_identity_guard_v1`
4. `20261123172000_flame_chick_delivery_commands_v1`
5. `20261123173000_flame_chick_payment_collection_v1`
6. `20261123174000_flame_chick_website_order_create_v1`
7. `20261123174100_flame_chick_website_order_idempotency_lookup_v1`

The first migration creates the operational tables and private helpers; it does not replace existing catalog tables or rows. Later migrations add role projection, delivery identity/command routines, payment collection and website order/idempotency routines. Local disposable QA already replayed all 33 migrations and passed security/role/operational tests, actual Order API → PostgREST → PostgreSQL tests, and delivery/payment concurrency races (GitHub Actions run 45311516506).

## Why no Production SQL was executed after approval

The Supabase MCP `apply_migration` tool does not accept a source migration version. The Management API generates its own timestamp for each call, which would create remote-only migration history entries and desynchronize the checked-in migration files. This is a documented MCP limitation; do not use that tool for these seven source-controlled migrations.

The correct path is Supabase CLI `migration up --remote=<project-ref>` (or `db push --remote=<project-ref>`), which reads the exact checked-in timestamped files and records those versions. In this session no local-shell/CLI execution or GitHub Actions workflow-dispatch action is available. Directly executing the DDL through `execute_sql` and hand-editing `supabase_migrations.schema_migrations` is not an acceptable substitute.

**Therefore no Production migration, SQL write, secret, function deployment, Realtime/Storage change, website-order flag or Vercel deployment occurred.** The project remains at 26 applied migrations.

## Free-plan backup prerequisite

Supabase Free does not provide automatic daily database backups. A manual CLI export is required before the schema rollout. The CLI's default `db dump` is schema-only; a separate `--data-only` export is required to preserve the existing catalog and staff application data. Export custom roles separately when needed. The exports must be stored outside this source repository in the private `flame-chick-backups` repository/location; the connected GitHub search did not surface that separate repository, so do not assume it is connected or commit dumps into this repository.

For current Supabase CLI v3, from the checked-out repo (first confirm `supabase --version` and that `supabase/config.toml` names `adkrxfnawdiljhjaavnj`):
```powershell
supabase link --project-ref adkrxfnawdiljhjaavnj
supabase db dump --remote=adkrxfnawdiljhjaavnj -f "<PRIVATE_BACKUP_DIR>\flame-chick-production-schema-before-operational.sql"
supabase db dump --remote=adkrxfnawdiljhjaavnj --data-only -f "<PRIVATE_BACKUP_DIR>\flame-chick-production-data-before-operational.sql"
supabase db dump --remote=adkrxfnawdiljhjaavnj --role-only -f "<PRIVATE_BACKUP_DIR>\flame-chick-production-roles-before-operational.sql"
Get-FileHash "<PRIVATE_BACKUP_DIR>\flame-chick-production-*.sql" -Algorithm SHA256
supabase migration list --remote=adkrxfnawdiljhjaavnj
```
Use a real private backup directory in place of `<PRIVATE_BACKUP_DIR>`; do not paste database passwords or access tokens into chat. Confirm all exports exist, are non-empty, and are stored privately before migration.

To apply and verify one at a time with CLI, keep the 26 already-applied source files and only the next single pending migration inside `supabase/migrations`; temporarily move later pending files outside that directory, run:
```powershell
supabase migration up --remote=adkrxfnawdiljhjaavnj
supabase db query "select version,name from supabase_migrations.schema_migrations where version = '<EXPECTED_VERSION>';" --remote=adkrxfnawdiljhjaavnj --read-only
```
Verify the exact expected version/name and that migration-specific objects/security checks pass before restoring the next migration file and repeating. Always restore all temporarily moved files in a `finally`/cleanup step. Do not use `migration down` as a rollback plan; use a reviewed forward-fix if a future issue occurs.

The connector can then independently re-check the ledger, objects, grants/RLS and advisors after each applied migration. Do not set secrets or deploy functions as part of this step.

## Scope still excluded

- No Edge Function deployment or secret configuration in this migration step.
- Rider Web Push remains disabled because current Delivery API plaintext push-subscription handling does not match the ciphertext-only schema and supporting trusted hook/config RPCs are absent.
- No website checkout activation or branch ordering enablement; finish V3 cart/checkout and configure delivery areas/default Not Listed fee first.
- Rider marking Delivered is not payment collection; only Cashier collection of the full amount completes the order and moves it to History.
- GST remains deferred; no payment gateway/refunds.

---

# CURRENT CHECKPOINT — 2026-11-24 — Production Rollout Review COMPLETE (READ ONLY)

**Repository:** `itsfahadahmed1234-creator/flame-chick-platform`  
**Branch:** `work/production-source-audit`  
**Verified source checkpoint before this documentation update:** `1e863653ea9d3ea0bb1adc042080cb1b1fe38598`  
**Disposable local QA:** [run 45311516506 — SUCCESS](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45311516506)

## End-to-end verification completed

The complete disposable QA run replayed all 33 source migrations into local Supabase, passed all security/role/schema/website-order/delivery checks, ran the actual Order API handler against local PostgREST/PostgreSQL, passed four delivery concurrency and two payment concurrency races, and stopped the disposable stack with `--no-backup`.

The real local HTTP-handler-to-PostgreSQL test verified:
- stale delivery fee rejected after quote issuance;
- altered HMAC signature rejected;
- valid quote committed exactly one order through the real RPC;
- exact retry returned the original committed order;
- same request key with changed facts was rejected;
- persisted state was `new/unpaid/dispatch_pending`, with no payment record.

## Production migration reconciliation

- Branch source: 33 migrations.
- Live Production ledger: 26 migrations.
- All 26 shared versions/names match exactly; no source/live name mismatch and no live-only migration.
- Seven operational/order/delivery/payment migrations are source-only and still unapplied:
  `20261123160000`, `20261123170000`, `20261123171000`, `20261123172000`, `20261123173000`, `20261123174000`, `20261123174100`.
- Production still has no `orders`, `order_items`, `delivery_tasks`, `delivery_task_offers`, `rider_profiles`, website-order create RPC, delivery-command RPC or payment-collection RPC.
- The earlier preflight-hash warning has been corrected: migration preflight hashes are before-state values; source-generated after-state function bodies match current live Production hashes exactly. Do not edit the ledger or replay already-applied catalog migrations `20261123101105` and `20261123101126`.

## Read-only security/dependency review of the seven pending migrations

- Operational tables use RLS and FORCE RLS. `anon` and `authenticated` receive no direct table privileges. Service-role reads are explicit; broad direct DML on orders/payments/delivery is denied, with only the narrow rider-presence column updates granted.
- Internal order/quota/counter/outbox helpers are in `app_private` with RLS/FORCE RLS and no browser table privileges.
- The role projection, delivery command, payment collection, website create and idempotency RPCs verify as server/service-role-only in the migration chain; SECURITY DEFINER routines set an empty search path.
- Operational tables are deliberately not added to Realtime by these migrations.
- The local full-migration and security/role test suites passed.

## Deployment requirements still outstanding

1. Apply the seven pending migrations in chronological order only in a separately approved Production rollout; the local run is not evidence they exist in Production.
2. Configure these server-only Order API secrets before deployment: `FLAME_CHICK_WEBSITE_QUOTE_HMAC_SECRET` and `FLAME_CHICK_ORDER_PHONE_HMAC_SECRET` (both unpredictable, at least 32 bytes). Never commit or expose them in website config.
3. Ensure the server-side Supabase secret key and publishable key environments are available to Edge Functions. Keep service-role/secret keys out of browsers.
4. Deploy Catalog, Order and Delivery Edge Functions only after database/secret prerequisites and production smoke checks. Production currently has only `flame-chick-staff-admin` active.
5. Configure the real branch delivery areas and Not Listed default fee. Website ordering/delivery/pickup flags remain disabled.
6. The current customer homepage/config still loads the V2 catalog path; the V3 preview is a read-only page, not the live customer cart/checkout. Finish and review the V3 storefront integration before enabling customer checkout.

## Additional Rider Push readiness blocker

The operational migration defines `rider_push_subscriptions` with ciphertext-only columns (`endpoint_hash`, `endpoint_ciphertext`, `p256dh_ciphertext`, `auth_ciphertext`). The current Delivery Edge Function still reads/inserts plaintext `endpoint`, `p256dh`, `auth` column names and does not implement the encryption/decryption expected by that schema. The Delivery function also calls push configuration/webhook RPCs not included in the seven pending migrations reviewed here. Therefore **do not enable Rider Web Push** as part of this rollout. Align the Edge API, encrypted persistence and trusted hook/configuration RPCs in a separate tested change first. Core rider offer polling/acceptance and task commands are covered by local QA independently.

## Business and safety rules retained

- Rider marking Delivered does not mean payment collected. Cashier records collection; only full collection completes the order and sends it to History.
- GST remains deferred. No tax calculation, tax field or checkout tax logic is introduced.
- No Production SQL/migration/secret/function/Realtime/Storage change, no Vercel deployment or domain change occurred. `main` remains untouched. Flame Chick remains pre-launch.

## Next step

Prepare the final Production rollout bundle and operator runbook for the seven source-only migrations (preflight checks, apply order, post-apply verifications, abort/recovery checkpoints, server-secret setup and Edge Function deployment order). Keep the bundle review-only. Do not apply migrations, set secrets, deploy functions, publish catalog changes or enable website orders until that rollout is separately approved.

---

# CURRENT CHECKPOINT — 2026-11-24 — Local Order E2E PASSED; Production Migration Reconciliation COMPLETE (READ ONLY)

**Repository:** `itsfahadahmed1234-creator/flame-chick-platform`  
**Branch:** `work/production-source-audit`  
**Source checkpoint before this documentation update:** `1ea0b6762d0c16bc2efed3dcc2923cc2626eebea`  
**Disposable full QA:** [run 45311516506 — SUCCESS](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45311516506)  
**Production Supabase project:** `adkrxfnawdiljhjaavnj` (`ap-south-1`, healthy)

## 1. Website Order API → actual local PostgreSQL is green

The full disposable QA run passed. It:
- replayed all 33 source migrations on a fresh local Supabase stack;
- passed RLS/security, Admin/Owner/Manager/Cashier/Rider authorization, operational schema and delivery command tests;
- passed website order create/idempotency and the 3/minute, 3/10-minute and 15/hour quota SQL tests;
- invoked the actual `handleOrderApiRequest(req)` handler against real local Supabase PostgREST/RPC/PostgreSQL, not mocks;
- verified stale delivery-fee and tampered-signature rejection, valid quote/commit, safe idempotent replay and changed-facts conflict rejection;
- confirmed one persisted local website order, one item, one status-history row, one delivery task, one quota event and zero payment rows; its state was `new`, `unpaid`, `dispatch_pending`;
- passed all 4 delivery concurrency races and both payment-collection concurrency races;
- stopped the disposable Supabase stack with `supabase stop --no-backup`.

The local test does not write to or deploy anything to Production.

## 2. Production/source migration reconciliation — exact result

Read-only comparison against Production project `adkrxfnawdiljhjaavnj`:

- Current branch contains **33** SQL migrations.
- Production migration ledger contains **26**.
- All **26/26 shared versions have exactly matching migration names**.
- There are **zero** live-only/unknown Production migrations.
- There are **zero** version/name mismatches.

Seven branch migrations are source-only and are not yet recorded/applied in Production:

1. `20261123160000_flame_chick_operational_schema_v1`
2. `20261123170000_flame_chick_staff_role_projection_rpc_v1`
3. `20261123171000_flame_chick_delivery_offer_identity_guard_v1`
4. `20261123172000_flame_chick_delivery_commands_v1`
5. `20261123173000_flame_chick_payment_collection_v1`
6. `20261123174000_flame_chick_website_order_create_v1`
7. `20261123174100_flame_chick_website_order_idempotency_lookup_v1`

Live Production checks confirm the corresponding operational tables and RPCs remain absent: `orders`, `order_items`, `delivery_tasks`, `delivery_task_offers`, `rider_profiles`, website order create RPC, delivery command RPC and payment collection RPC all resolve to NULL. This is expected at this pre-launch stage.

## 3. Important correction: previous function-hash warning was a false positive

The old warning compared preflight hashes (the expected *before* state of each migration) with the currently live functions (the *after* state). The migration ledger confirms both migrations have already been applied, and the source chain proves the transition:

- Source body from `20261121155900_flame_chick_catalog_public_snapshot_read_v1` hashes to `450bb2ea8671bcc581240c7af2400f49323efeef2aa3f1d2e6e5c9dbe6c919e4`, exactly the baseline required by `20261123101105`.
- The resulting source body from `20261123101105_flame_chick_catalog_database_time_metadata_v1` hashes to `110dc450d835d15662a01bc72c7d750933ee145834a0abee75f45ea4700abab2`, exactly the live Production `public.flame_chick_catalog_public_read(text)` body.
- Source body from `20261122105821_flame_chick_catalog_publication_validation_fixes_v1` gives validator hash `f179cc3b15b1d6ad5b07b90587513001bed97b752b09b13ce2d9c946e88a7750` and compiler hash `1cee9543d131260f71573afc2f0a5a204422a59fa7f46ef0b24f4c2e277e3808), exactly the two baselines required by `20261123101126`.
- The resulting source validator body from `20261123101126_flame_chick_deal_only_variant_pricing_v1` hashes to `270133a76cb649e70190945028b87b916b9e946d63e2794550fef31ad3fec86d`, exactly the live Production validator body; the live compiler remains `1cee9543...`, as expected.
- Both live function definitions remain owned by `postgres`, `SECURITY DEFINER`, with `search_path=""`; the public catalog read is executable only by `service_role`.

**Do not edit the Production migration ledger, renumber these two applied migrations, or replay them.** The before-state preflight hashes are correct and the deployed after-state function bodies match source.

## 4. Deployment / Production boundary

This reconciliation was read-only. No Production SQL, migration, key, secret, Edge Function, Realtime, Storage, branch-ordering, catalog publication, Vercel deployment or domain change occurred. `main` remains untouched.

Still not configured/deployed:
- the seven operational migrations and their tables/RPCs;
- server-only `FLAME_CHICK_WEBSITE_QUOTE_HMAC_SECRET`;
- real delivery-area records and Not Listed default fee;
- Catalog and Order Edge Function deployment;
- V3 customer checkout activation.

Keep website ordering flags disabled. Do not apply the seven migrations or deploy APIs until the operational migration rollout is separately reviewed and explicitly approved. GST remains deferred. Rider marking Delivered still does not collect payment; only Cashier payment collection completes an order and moves it to History.

## 5. Next step

Prepare a final read-only rollout review for the seven source-only operational migrations: dependency/order, grants/RLS, SECURITY DEFINER boundaries, rollback/recovery, server-only secret requirements, function deployment order and post-migration verification. Produce a specific checklist and exact SQL/function versions to be applied, but do not push migrations, configure secrets, deploy functions or enable checkout without a separate explicit approval.

---

# CURRENT CHECKPOINT — 2026-11-24 — Website Order API → Local Postgres E2E PASSED

**Repository:** `itsfahadahmed1234-creator/flame-chick-platform`  
**Active branch:** `work/production-source-audit`  
**Verified source head:** `c90e592f6c76ea0769c6c7fc921ab12afd22de1a`  
**Full disposable QA run:** [45311516506 — SUCCESS](`https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45311516506`)

## What passed in the disposable local environment

- Supabase CLI installed and disposable local Supabase stack started.
- Complete repository migration history replayed successfully.
- Staff ACL/RLS baseline and Admin/Owner/Manager/Cashier/Rider boundaries passed.
- Operational schema V1 constraints/security tests passed.
- Delivery offer, accept/reject, pickup, delivered and physical-return command tests passed.
- Website PostgreSQL order-creation, idempotency and all rolling phone-quota SQL tests passed.
- Actual `flame-chick-order-api` request handler was run through local PostgREST into real local PostgreSQL (not mocks):
  - quote issued from the locally published synthetic V3 catalog;
  - live delivery fee changed between quote and create, and the stale quote was rejected;
  - altered HMAC signature was rejected;
  - valid signed quote created one real order through the create RPC;
  - exact retry returned the original order without a second commit;
  - same idempotency key with changed customer data was rejected.
- The SQL verifier confirmed exactly one website order and its expected item, status-history and delivery-task rows; the order was `new`, `unpaid`, `dispatch_pending`, with no payment record.
- All four delivery concurrency races and both payment-collection concurrency races passed, including one-collection-only retry and prevention of over-collection.
- Disposable Supabase stack stopped with `supabase stop --no-backup`; no test database or synthetic rows were retained.

## Exact route-test evidence

The Deno output reported: `ok | 1 passed | 0 failed`. It printed:
`Real local Order API → PostgREST → PostgreSQL: stale fee, tamper, commit, replay and conflict checks passed.`

The PostgreSQL verifier reported:
`Verified one real local website order: new/unpaid, $550 item + $50 delivery, dispatch_pending, no payment.`

The delivery/payment concurrency harness reported:
`all 4 delivery races and 2 payment races produced coherent terminal states and matching ledger/audit records`.

## Important distinction

The earlier HTTP-route test using mocked Supabase responses remains useful unit/integration coverage, but it is no longer the only route test. The latest successful run executed the actual request handler against local PostgREST and PostgreSQL. This is a combined local Edge-handler-to-real-Postgres test using a synthetic catalog/customer and an isolated disposable stack.

## Release blockers — still unchanged

- Production order/delivery/payment tables and RPCs are still absent and must not be inferred from the disposable local run.
- Production migration history/source reconciliation is still required before any database push or hosted migration.
- `FLAME_CHICK_WEBSITE_QUOTE_HMAC_SECRET` must be configured as a server-only Edge Function secret before Order API deployment; it has not been set in Production.
- Delivery areas and Not Listed default fee need real business configuration.
- Branch website-ordering flags remain disabled.
- Catalog and Order Edge Functions / V3 customer checkout remain undeployed/disabled.
- No Vercel deployment, Production SQL, secrets, Realtime, Storage or catalog publication change occurred.
- `main` remains untouched. GST remains deferred. Rider marking Delivered still does not collect payment; Cashier collection is the only step that completes the order and moves it to History.

## Next step

Perform read-only source-to-Production migration reconciliation. Compare the exact working-branch migration filenames and source hashes/preflight function-body hashes with the live Production migration ledger and live function bodies. In particular, resolve the previously identified migration timestamp/source mismatch without editing the live ledger, replaying migrations, pushing SQL or mutating Production. Only after a complete, explicit reconciliation should a separate reviewed migration rollout be considered.

---

# CURRENT CHECKPOINT — 2026-11-24 — Website Order API route integration tests PASSED

**Repository:** `itsfahadahmed1234-creator/flame-chick-platform`  
**Branch:** `work/production-source-audit`  
**Verified source head:** `a3774b80d0414ec20f71b6f2f5b9046ac28e1251`  
**Edge Function Static Checks:** [run 45309012736 — success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45309012736)  
**Admin Static Checks:** [run 45309012932 — success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45309012932)

## Website V3 signed quote and route test

- `flame-chick-order-api` now exports `handleOrderApiRequest(req)`; `Deno.serve` starts only under `import.meta.main`, allowing the actual handler to be imported by Deno tests without starting a listener.
- Added `supabase/functions/flame-chick-order-api/index_test.ts` and wired it to Edge Function CI.
- The Deno test uses the real handler, a synthetic V3 published-menu fixture, and in-memory mocked Supabase REST/RPC responses. It never reaches Production.
- Covered: quote issuance/current delivery fee, no raw phone/address in token, stale-fee rejection, tampered-token rejection, exact three-minute expiry rejection, successful 201 create, safe replay after expiry returning the original order without a second commit, and changed-facts idempotency conflict.
- First test attempt revealed a TypeScript control-flow narrowing issue in the test counter. The assertion now reads through a typed accessor and CI passes.

## Verification

- [Edge Function Static Checks run 45309012736](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45309012736): Deno checks for all Edge Functions passed; the new actual-route integration test passed; existing Edge/RPC/pricing/signed-token tests passed.
- [Admin Static Checks run 45309012932](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45309012932) passed.
- [Website Static Checks run 45308055860](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45308055860) passed 103/103 core and 25/25 preview tests, including inline script parsing.

## Important test boundary

This is **not yet a single combined HTTP-to-real-Postgres end-to-end test**. The new route test uses mocked Supabase REST/RPC responses. The existing `supabase/tests/flame_chick_website_order_create_v1.sql` independently exercises actual PostgreSQL create, delivery fee checks, idempotency and the 3/minute, 3/10-minute and 15/hour rolling phone quotas on disposable local Supabase. These two passing layers must not be described as one combined Edge-to-Postgres run.

## Release prerequisites

- Configure the server-only `FLAME_CHICK_WEBSITE_QUOTE_HMAC_SECRET` (unpredictable value, minimum 32 bytes) before deploying the Order API. Never commit or expose it to the browser.
- Apply the reviewed operational/order/delivery/payment migrations to the target Production project before deploying order/delivery APIs. Production still lacks those operational tables/RPCs.
- Configure delivery areas and Not Listed default fee; branch website-ordering flags remain disabled until readiness is confirmed.
- Complete a combined local Edge-to-Postgres test before considering checkout launch.
- Deploy `flame-chick-catalog`, `flame-chick-order-api` and the V3 website only after schema/secrets/tests are ready and release review is complete.

## Safety boundary

Only source and handoff documentation on `work/production-source-audit` changed. No Production SQL, migration, secret, Edge Function, Realtime, Storage, branch-ordering, catalog-publication, Vercel or domain change occurred. `main` remains untouched. Flame Chick remains pre-launch; GST remains deferred.

## Next step

Run the actual local Order Edge Function against disposable local Supabase PostgREST/RPC after full migration replay. Use a synthetic tenant and roll back fixtures. Verify quote/create/replay, changed fee/publication, token tampering/expiry, quotas, and teardown.

---

# CURRENT CHECKPOINT — 2026-11-24 — Website V3 signed quote protection PASSED SOURCE CI

**Active repository:** `itsfahadahmed1234-creator/flame-chick-platform`  
**Active branch:** `work/production-source-audit`  
**Verified head:** `520e79e0276bfea205d7a3ebdb2bf6931e947b86`  
**Website Static Checks:** [run 45308055860 — success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45308055860)  
**Edge Function Static Checks:** [run 45233268331 — success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45233268331), on parent code commit `38d4501bc8f372eceed0e4316dadd8e7348b4081`; the Edge Function/helper source is unchanged in the current head.

## Website V3 quote and checkout protection

- Added `supabase/functions/_shared/website-order-quote-token.mjs` and six tests in `tests/website-order-quote-token.test.mjs`.
- The Order API now signs a short-lived (3-minute) HMAC-SHA-256 quote token using the server-only `FLAME_CHICK_WEBSITE_QUOTE_HMAC_SECRET` environment secret.
- The signed claims contain a quote UUID, DB-issued time, expiry and an HMAC fingerprint of the canonical server-calculated order. Raw customer name, phone, address, cart contents and prices are not embedded in the token.
- On checkout, the Edge Function rebuilds the canonical quote from the current published V3 catalog and live branch/delivery settings, then checks the submitted token against the newly calculated order. Changed/expired/tampered/missing quote tokens fail closed.
- The database create-order RPC still independently rechecks the current publication, branch fulfilment, delivery fee, totals, idempotency and atomic per-phone quotas. The signed token is an additional “customer reviewed this exact quote” control; it does not replace database authority.
- Website V3 now requires the returned token before enabling a checkout submit. It keeps the quote token and exact submit body in memory; only a random retry UUID is saved in sessionStorage. Checkout fails closed if secure UUID generation or sessionStorage write/read is unavailable.
- The legacy homepage cart remains redirected to the separate V3 ordering page; the V2 order payload is still rejected.
- GST remains deferred. This work does not add online payment gateway settlement, refunds, tax calculations or tax fields.

## CI evidence

- Website Static Checks [run 45308055860](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45308055860), exact head `520e79e0276bfea205d7a3ebdb2bf6931e947b86`: passed active JavaScript syntax, **103/103 core website/catalog tests**, **25/25 preview tests**, and inline-script parsing.
- Edge Function Static Checks [run 45233268331](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45233268331), exact code parent `38d4501bc8f372eceed0e4316dadd8e7348b4081`: passed Deno checks for all Edge Functions and **42/42 Edge/RPC/pricing/quote-token tests**. Quote tests cover canonical binding, no raw PII, stale totals, exact expiry boundary, tampering, missing tokens/secrets and invalid DB time.
- The earlier Website Static Checks failure on `31bfc13ec5e50ce4100de9a697d50750867a3d7d` was a bad test regex expecting the old random UUID expression. The assertion was corrected in the current head, and run 45308055860 passed.

## Required before deployment — not yet configured or deployed

1. Configure a separate random `FLAME_CHICK_WEBSITE_QUOTE_HMAC_SECRET` (minimum 32 bytes) in Supabase Edge Function secrets. Never commit it or expose it to the browser. The Order API intentionally returns 503 for quote signing until this secret exists.
2. Reconcile and apply the already-tested operational/order/delivery/payment migrations to the target Production project in the separately reviewed rollout stage. Production still lacks operational order/delivery/payment tables/RPCs and the Order API deployment.
3. Complete the website delivery-area/default-fee configuration, enable branch website ordering only after the required operational data is correct, and run the complete Edge HTTP/browser checkout verification before launch.
4. Deploy the Catalog and Order Edge Functions and website only after the preceding prerequisites and explicit release review. No deployment occurred in this checkpoint.

## Safety boundary

This checkpoint is source code plus CI only. No Supabase Production SQL/migration/secret change, Edge Function deploy, Vercel deploy, Realtime activation, branch order enablement, catalog publication or checkout activation occurred. `main` was not changed. Flame Chick remains a pre-launch build, not an operating restaurant system.

## Next step

Build an end-to-end disposable checkout verification harness around the actual Order API routes: quote issuance, stale/expired/tampered quote rejection, idempotent retry, current-publication change, delivery fee revalidation, and the 3/minute, 3/10-minute, 15/hour phone quotas. Keep all test data synthetic and rolled back. Then review deployment prerequisites separately.

---

# CURRENT CHECKPOINT — 2026-11-23 — Step 3 Cashier payment collection V1 PASSED

**Active branch:** `work/production-source-audit`  
**Payment migration:** `20261123173000_flame_chick_payment_collection_v1.sql`  
**Disposable Supabase + six-race QA:** [run 45204886242 — success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45204886242)  
**Payment concurrency logs:** [run 45204718345 — success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45204718345)  
**POS/Rider static:** [run 45205077273 — success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45205077273)  
**Edge Function contracts/type check:** [run 45204896684 — success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45204896684)  
**Admin static:** [run 45204904608 — success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45204904608)

## Step 3 complete — staff payment collection and completion

- Added a service-role-only, row-locked `flame_chick_collect_order_payment(jsonb)` command and an authenticated `collect_payment` Order Edge route. Auth actor is server-derived and branch-scoped role checks are applied in both Edge and database.
- POS shows paid/due amounts and a Cashier payment collection modal on Delivered orders. It refreshes authoritative balance before opening and retains a request ID for safe retry after uncertain network results.
- Partial collection records a payment ledger row, keeps order status Delivered with a due balance and leaves completion/collection timestamps unset.
- Full settlement in the same DB transaction records the last payment, sets payment status paid, status completed, and sets `collected_at` + `completed_at`.
- The command rejects Rider/unauthorized staff, orders not yet Delivered, returned orders, invalid financial status, unsupported methods, amount precision beyond two decimals, overpayment and request-ID reuse with changed facts.
- Payment method summary becomes `mixed` when a different method is used on a later collection.
- Rider delivery and physical return remain separate from payment collection/refund.

## Concurrency evidence

The disposable shell harness proves six actual concurrent Postgres-session races:
- Four delivery offer accept/decline/expiry races, including `SKIP LOCKED`.
- Concurrent identical Cashier request retries: exactly one payment row and the second call returns the original payment.
- Concurrent different collection requests whose combined amount exceeds the balance: order lock serializes them and the second is rejected. The CI log ends with **“all 4 delivery races and 2 payment races produced coherent terminal states and matching ledger/audit records.”**

See the complete [Cashier payment collection handoff](docs/handoffs/2026-11-23-cashier-payment-collection-v1.md) for schema, behavior, tests and boundaries.

## Deployment and release boundary

The POS preview deployment workflow was skipped ([run 45204904731](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45204904731)). All changes are source-tested, not deployed. No target Supabase Production operational migration/write, payment write, Edge deployment, Realtime activation, checkout activation or catalog publication occurred. Flame Chick remains a pre-launch build; GST remains deferred.

## Next project stage

Proceed to customer website/order checkout integration against the published catalogue and tested server-side Order API. Keep prices, delivery fee, rate limiting and idempotency server-authoritative. Payment gateway/online settlement and refunds are separate future designs and must not be invented or activated as part of this website step.
---

# CURRENT CHECKPOINT — 2026-11-23 — Step 2 POS/Rider delivery integration source checks PASSED

**Active branch:** `work/production-source-audit`  
**Latest POS integration source commit:** `45af748ee2184e58072e90a5fd932ede11416072`  
**POS/Rider static QA:** [run 45198567593 — success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45198567593)  
**Edge Function type/contract QA:** [run 45198081185 — success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45198081185)  
**Disposable operational/delivery SQL QA:** [run 45197859536 — success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45197859536)  
**Admin source QA:** [run 45198568180 — success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45198568180)

Flame Chick remains a **pre-launch production build**. The partly provisioned Supabase Production project is the target environment, not a live restaurant operations system. This Step 2 work is source wiring and disposable QA; no Edge/website/POS/Rider deployment or new operational migration was applied to the target Supabase environment.

## Step 2 source integration completed

- POS now keeps Rider-delivered orders in the active third column, renamed **Delivery & Awaiting Payment**, and labels a delivered order **Delivered · awaiting cashier payment collection**. The Order API active board includes `delivered`, so the POS does not lose the order when the Rider marks it delivered.
- The POS does not offer an automatic “complete” action after Rider delivery. A distinct Cashier payment-collection command and corresponding POS action are still required in the next order-processing phase.
- Rider completion copy now says delivery was marked delivered and the order remains awaiting Cashier payment collection. Rider steps remain **Accept offer → Picked up → Delivered**; no restaurant-arrival step was reintroduced.
- Delivery dispatch API now returns `accepting_jobs` and `last_seen_at` in addition to Rider identity and availability. Those are the exact fields the POS uses to filter recent, online, available Riders before showing assignment choices.
- POS physical-return confirmation now permits **Cashier**, Manager, Admin and Owner, matching the database command authorization. The Cashier confirm button is visible after the Rider reports physical return.
- Staff physical return continues to update the delivery/order state to `returned`, without treating it as paid or completed. Returned orders leave the active board and appear in the existing **Cancelled Orders** history tab. Cloud, local fallback and status-label handling include `returned`.
- Existing Rider-specific delivery views remain scoped to that authenticated Rider’s offers and assignments. POS still chooses one Rider explicitly; offer expiry remains 60 seconds and requires manual reassignment.

## Delivery vs payment vs completion — authoritative

Rider `delivered` now sets only delivery facts (`delivery_tasks.status`, assignment release, `orders.status='delivered'`, `delivered_at`, and audit history). It does **not** set `completed_at`, create a payment or change `payment_status`.

The Cashier must later physically receive and record payment as **Collected**, with amount/method/actor/time audit. Only after the payment transaction commits may the order be marked **Completed**, receive `completed_at`, and move into Order History. Physical return remains a separate `returned` state; do not infer payment collection or refund from it. GST remains deferred.

## Verification results

- [Run 45197859536](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45197859536) passed complete disposable migration replay, staff ACL/RLS and role authorization, operational-schema constraints/security, the delivery lifecycle/expiry fixture (including new assertions that Rider delivery and staff-confirmed return remain unpaid and without `completed_at`), all four real concurrent delivery races, and disposable Supabase teardown.
- [Run 45198081185](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45198081185) passed Deno type-check for all Edge Functions and the Edge contract tests, including dispatch Rider heartbeat fields and delivered/returned board statuses.
- [Run 45198567593](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45198567593) passed POS/Rider inline JavaScript parsing and source-hygiene/integration assertions.
- [Run 45198568180](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45198568180) passed Admin static checks.
- Preview deployments were skipped by their workflows. These apps/functions are **not deployed from this work**.

## Next — order-processing and payment collection

Build the separate Cashier payment-collection transaction/API:
1. Lock the order and payment state; validate the collected amount against outstanding balance.
2. Record payment method, amount, actor and timestamp in the payment ledger with an idempotency key.
3. Update `paid_amount` and `payment_status`; only when the required balance is fully collected set `orders.status='completed'`, `completed_at`, and let the order move into Order History.
4. Partial collection must leave the order active in Delivered / awaiting payment and must not complete it.
5. Duplicate collection, overpayment, retries, cancellation and return/refund reconciliation need explicit DB tests.
6. Keep Rider API incapable of recording payment or completing orders.

No target Production writes, deployments, Realtime activation or checkout activation occurred during this Step 2 source/QA phase. Continue incrementally toward the pre-launch production system.
---

# CURRENT CHECKPOINT — 2026-11-23 — Step 1 delivery concurrency QA PASSED

**Active branch:** `work/production-source-audit`  
**Latest concurrency test source commit:** `eda617341dda21846573e6c4e66c72e190f7fd10`  
**Passing full disposable QA:** [GitHub Actions run 45188384720](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45188384720)  
**Environment:** disposable local Supabase only. Flame Chick remains a pre-launch build; the partly provisioned Supabase Production project is the target environment, not a live restaurant operations system.

## Step 1 completed — four real parallel PostgreSQL-session races

The refined fixture adds a test-only, synthetic-tenant-scoped trigger that pauses the offer status update **after** the command has locked its task and offer. Separate `psql` connections then contend on the same task row. This avoids clock-helper sleeps during the expiry sweep candidate scan.

All four races passed:

1. **Accept wins vs decline:** acceptance commits; concurrent decline receives `DELIVERY_OFFER_ALREADY_RESOLVED`.
2. **Decline wins vs accept:** decline commits and task returns to `dispatch_pending`; concurrent accept receives `DELIVERY_OFFER_ALREADY_RESOLVED`.
3. **Accept vs expiry sweep:** Rider acceptance is just before deadline while holding the task lock; the sweeper reaches exact expiry and returns `expired_count=0` because `SKIP LOCKED` skips the locked task.
4. **Expiry sweep vs accept:** the sweeper expires the offer at the deadline while holding the task lock; the blocked accept then receives `DELIVERY_OFFER_ALREADY_RESOLVED`.

Every race checks the final offer/task/order status, current assignment count, Rider availability and mutually exclusive `offer_accepted`, `offer_declined`, `offer_expired` audit events. The CI log ends with: **“all 4 races produced one coherent terminal state, at most one current assignment, and matching audit events.”**

Run 45188384720 passed every step: fixture/shell safeguards, disposable Supabase startup, full migration replay, staff ACL/RLS and role checks, operational schema verification, existing delivery lifecycle/expiry tests, race fixture setup, all four simultaneous session races, and disposable stack shutdown. Earlier fixture/harness failures are historical; they were corrected without weakening production SQL or role protections.

## Verified delivery behavior now covered

- Targeted single-Rider assignment; no automatic rotation.
- Wrong-Rider denial.
- Accept/idempotency, pickup and delivered/idempotency.
- Failed delivery, return report, Rider cannot confirm physical return, Cashier can confirm.
- Payment ledger unchanged by delivery/return actions.
- 60-second expiry: one microsecond before succeeds; exactly at deadline fails closed and requires manual reassignment.
- Accept/decline and accept/expiry/skip-locked races are covered with actual separate database sessions.

## Authoritative delivery/payment rule — must be applied before app integration

Rider marking **Delivered** confirms delivery only. POS must keep the order in its active **Delivered / awaiting-payment** queue. Payment remains outstanding until the Cashier physically receives and explicitly records **Collected**, with amount, method, actor and time audit. Only after payment collection may POS set the order to **Completed**, set `completed_at`, and move it into order history.

**Known candidate SQL mismatch:** `flame_chick_manage_delivery(action='delivered')` currently sets `orders.completed_at` during Rider delivery. Remove that premature completion and do not change payment status during Rider delivery. Implement a separate Cashier payment-collection command and tests proving only a recorded collection completes the order. Keep physical return and refund/payment ledger decisions separate unless explicitly designed. GST remains deferred.

## Next project stage

Step 1 is complete. Move to **Step 2: POS/Rider app integration review and wiring**:
- POS manually assigns exactly one Rider.
- Rider stages remain **Accept offer → Picked up → Delivered** (no restaurant-arrival step).
- Rider sees only their own offers/jobs.
- Cashier and Manager can confirm physical returns; returned orders enter the correct POS queue.
- Preserve the above separation between delivery and payment collection; correct the premature completion behavior before enabling the Rider Delivered action against the operational order flow.

No target Supabase database writes, function deployment, Vercel deployment, Realtime activation or checkout enablement occurred in this QA stage. Continue building the pre-launch production system in controlled, verified increments.
---

# AUTHORITATIVE ORDER DELIVERY VS PAYMENT COLLECTION RULE — 2026-11-23

**Rider marking an order Delivered does NOT mean payment was collected and does NOT complete the order.**

Required operational flow:

1. Rider marks the delivery task **Delivered** after handing the order to the customer.
2. POS reflects the order status as **Delivered**, but the order stays in the active POS workload/awaiting-payment view. It must not be removed to history or marked completed just because the Rider delivered it.
3. The order retains its correct outstanding payment state. Delivery status and payment collection are separate facts. Never create a payment, set payment_status to paid, or imply cash receipt solely from the Rider's Delivered action.
4. Cashier physically receives/records the payment and explicitly marks the payment as **Collected**. Record the collection event, amount/method and cashier/actor/time audit using the eventual payment model.
5. Only after the required payment has been collected and recorded does POS mark the order **Completed**, set its completion timestamp, and move it out of the active queue into order history.
6. If payment remains outstanding, the order stays Delivered and active/awaiting collection. A Rider status update cannot close the cashier's financial responsibility.

**Known source mismatch to fix during order/payment implementation:** the current candidate delivery command migration sets `orders.status='delivered'` and also sets `orders.completed_at=v_now` in the Rider `delivered` action. That is not the final business behavior. Before operational integration, remove that premature completion timestamp, preserve the order in the POS Delivered / payment-awaiting queue, and implement a separate cashier payment-collection command that records the collection before setting `status='completed'` and `completed_at`. Add end-to-end tests proving Rider delivery leaves payment outstanding and only cashier collection completes the order. Do not change the return/refund rule by inference: a physically returned order and its payment/refund ledger remain separate decisions.

This is an authoritative workflow requirement and supersedes any old wording that equates Rider delivery with order completion. GST remains deferred.

---

# AUTHORITATIVE PROJECT STATUS CORRECTION — 2026-11-23

**Flame Chick is a pre-launch production build. There is no live restaurant operations system running. We are building it.**

Terminology to use going forward:

- **Supabase Production project** means the designated target project/environment. It is not evidence that a live restaurant operations service is running.
- That target environment is already partly provisioned: foundational restaurant/branch, staff identity, catalog schema and catalog-related work have been applied in earlier stages. Do not describe the database project as entirely empty or pretend no prior authorized setup occurred.
- The complete operational product is still being built: trusted order APIs, delivery/rider operations, POS and Rider integration, customer website/checkout connection, related deployment and release checks remain staged work.
- Disposable local Supabase is for migration replay and repeatable QA. It is a validation tool, not a replacement project and not a reason to indefinitely defer the production build.
- Phrases such as "Production untouched" in earlier checkpoints mean only that the specific source/QA stage did not make writes to the target Supabase environment. They do **not** mean a live system exists, that production implementation must be avoided, or that building the target system is disallowed.
- Continue the approved build step by step. Make target-environment changes as required by the implementation plan, using verified project identity, migration history, tested SQL and controlled rollout. Do not make unrelated changes or claim an app/service is live until it is actually deployed and verified.

This correction supersedes any earlier wording that could imply an active restaurant system is running. It does not change the user's menu, role, delivery, payment, GST-deferral, or application requirements.

---

# CURRENT CHECKPOINT — 2026-11-23 — delivery concurrency QA preparation

**Active branch:** `work/production-source-audit`  
**Verified delivery expiry source commit:** `355a7c38c2abb9232021ac1cfcf0c12796ba3df0`  
**Scope note:** The Supabase Production project is a pre-launch target environment, not a live restaurant operations system. This source/QA stage did not modify that target project; `main` remains untouched.

## Current verified state

- Delivery command migration remains source-only.
- Expiry clock helper and exact 60-second boundary tests passed on disposable Supabase in [workflow run 45182331625](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45182331625).
- Existing delivery lifecycle behavior also passed: targeted Rider assignment, wrong-Rider denial, accept/idempotency, pickup, delivered/idempotency, failed delivery, return report, Rider cannot confirm physical return, Cashier can confirm, and payment ledger unchanged.
- Full migration replay, staff role boundaries, operational schema constraints/security, fixture rollback, and local stack cleanup passed.

## Concurrency QA status — NOT YET IMPLEMENTED

- The next requested work is genuine parallel-session testing of accept-vs-decline and accept-vs-expiry/sweep.
- A first committed-fixture draft was removed before workflow use because the source schema and role setup needed further validation; it was not run and must not be treated as test coverage.
- Do not claim race safety from SQL row-lock inspection alone.
- Next implementation must use committed disposable fixtures in the isolated local stack, invoke separate PostgreSQL sessions concurrently, assert one valid terminal result / no duplicate current assignment / consistent event rows, and rely on full disposable stack teardown for fixture isolation.
- Avoid weakening database authorization or production clock behavior to make tests pass.

No Production migrations, DB writes, Edge Function deployments, Vercel deployments, Realtime changes, checkout activation or catalog publication occurred. GST remains deferred.
---

# CURRENT CHECKPOINT — 2026-11-23 18:25 PKT — delivery expiry boundary QA added

**Active branch:** `work/production-source-audit`  
**Latest source commit:** `355a7c38c2abb9232021ac1cfcf0c12796ba3df0`  
**Latest handoff documentation commit:** `47eae3d3de20658cd1c3e95f0e678fa0cec4c4f4`  
**Production and `main`: untouched.**

## Delivery expiry work in progress

- Added private helper `app_private.flame_chick_delivery_clock_now()` to the source-only delivery command migration. Its production implementation delegates to PostgreSQL `clock_timestamp()`; direct execution is revoked from PUBLIC, anon, authenticated and service_role.
- All delivery command/sweep expiry decisions now use this private helper consistently.
- The rollback-only delivery SQL fixture temporarily replaces the helper with a deterministic transaction-local clock and rolls the replacement back with the fixture.
- Added exact-boundary assertions:
  - acceptance one microsecond before the 60-second deadline succeeds;
  - acceptance exactly at the deadline returns `OFFER_EXPIRED`, marks the offer expired, returns the task to `dispatch_pending`, and creates no current assignment;
  - expiry does not auto-rotate; a staff member must explicitly reassign the Rider.
- The private helper's execute privileges are included in the migration's security assertions.

## CI status — NOT YET VERIFIED

- Previous complete delivery lifecycle QA remains green: [run 45179371115](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45179371115), commit `28ffba173a989f5f7cd9c3e378ce24a820b13520`.
- The source commit containing the new deterministic expiry boundary fixture is `355a7c38c2abb9232021ac1cfcf0c12796ba3df0`.
- Its complete disposable Staff Admin / operational / delivery QA run [45182331625](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45182331625) was still in progress at handoff update time, currently on disposable Supabase startup. **Do not claim the new boundary tests pass until this run completes and the delivery fixture step is green.**
- An earlier run on the helper-only migration commit `de635aeaf851b093c6d751de3130cd7f9f6219d3` passed, including full migration replay and the prior lifecycle fixture; it did not yet contain the boundary assertions.

## Remaining work

1. Verify run `45182331625`; inspect logs and fix only a demonstrated failure.
2. Add genuine multi-session race tests for accept-vs-decline and accept-vs-expiry/sweep. The existing SQL locks task before offer and the expiry sweep uses `FOR UPDATE SKIP LOCKED`, but those facts are not a substitute for concurrent execution evidence.
3. After expiry/race tests pass, update POS/Rider integration against the exact Rider stages **Accept offer → Picked up → Delivered** (no restaurant-arrival step), and confirm Cashier/Manager physical-return UI permissions.
4. Continue order API and website integration only after backend tests.

No Production migrations, Edge Function deployment, Vercel deployment, Realtime changes, checkout activation, catalog edits/publication or other Production writes are authorized or performed. Candidate migrations remain source-only. GST remains deferred.
---

# CURRENT CHECKPOINT — 2026-11-23 17:55 PKT — delivery command candidate and behavioral QA

**Active branch:** `work/production-source-audit`  
**Latest source commit before this handoff update:** `182e8aa6aa43dda6e73b7ae4e9a1f4396b2aac0d`  
**Production and `main`: untouched.**

## Completed source work

- Delivery schema V1 and offer identity guard are in the migration history.
- Added candidate migration `20261123172000_flame_chick_delivery_commands_v1.sql`:
  - service-only command RPCs for targeted assignment, Rider accept/decline, pickup, delivered, reject-before-pickup, failed delivery, Rider return report, staff physical-return confirmation, and bounded lazy expiry;
  - locks task/offer/profile rows to serialize competing actions;
  - validates active Flame Chick role/profile and branch scope through the restricted staff-role projection;
  - creates exactly one targeted offer with database `offered_at + 60 seconds`;
  - no automatic rider rotation; staff must manually select a new rider;
  - preserves offer/assignment/event/order histories; payment ledger is not changed;
  - delivered completes order/task and releases Rider; failed report leaves order non-delivered; staff confirmation marks order/task returned and releases Rider;
  - RPC EXECUTE grants are service_role-only; helper functions remain private.
- Updated Delivery Edge Function to pass request IDs, map command error envelopes/statuses, and lazily expire due offers when POS dispatch is loaded.
- Added disposable behavioral fixture `supabase/tests/flame_chick_delivery_commands_v1.sql` for:
  - wrong-rider offer rejection;
  - idempotent accept;
  - pickup and delivered;
  - targeted staff assignment;
  - failed delivery and Rider return report;
  - Rider cannot confirm physical return;
  - Manager confirmation and retry;
  - unchanged payment ledger and order/task audit.
- Added this fixture to the Staff Admin/operational QA workflow.

## CI status

- Delivery Edge Function Static Checks: passed on `0d2695c...`.
- Admin Static Checks: passed on `0d2695c...`.
- Full disposable migration/catalog replay and previous structural/role boundary checks passed on `9e87504...`, including the new command migration.
- New behavioral workflow run `45176716756` on `182e8aa...` is in progress. **Do not claim the delivery behavior fixture passes until this run completes.** Inspect the exact failing step/log and repair any fixture or SQL issues before proceeding.

## Next steps

1. Finish/repair run `45176716756`.
2. Re-run the updated workflow on the final migration/fixture commit and verify rollback of synthetic identities and tenant.
3. Add adversarial expiry boundary and concurrent accept-vs-decline/expiry tests.
4. Update POS dispatch UI for return-confirm permissions and returned/cancelled queue behavior only after verifying the current UI handler wiring.
5. Update Rider/Edge API idempotency keys and response handling as needed; keep Rider flow **Accept offer → Picked up → Delivered**. No restaurant-arrival step.
6. Then perform a source integration review of POS/Rider/Order APIs. Production migration, Edge Function deploy, Vercel deploy, Realtime enablement, checkout activation and catalog publication remain gated and have not occurred.

Catalog Publication #2 and Option 1 product/variant-linked deal model remain unchanged. GST remains deferred.
---

**Detailed audit:** [docs/handoffs/2026-11-23-production-integration-audit.md](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/blob/work/production-source-audit/docs/handoffs/2026-11-23-production-integration-audit.md)  
**Audit outcome:** NO-GO for full production deployment from current state. Supabase is healthy and catalog foundation is applied, but order/delivery/rider backend, live V3 customer storefront integration, client authorization migrations, private Realtime, Storage, and release rehearsal are not complete.

Verified Production:
- 24 migrations through `20261122105821`; the `20261122174500` database-time candidate is not applied.
- One active restaurant/Main branch, website delivery/pickup/ordering flags all false.
- Catalog tables and publication structures exist but are empty; no current publication.
- Production catalog read RPC has no `databaseNow`; its live source SHA matches the candidate migration's strict preflight.
- Only `flame-chick-staff-admin` version 1 is deployed; catalog/order/delivery functions are not deployed.
- Order/delivery/rider tables and required order/delivery RPCs are absent.
- Existing website homepage is still V2/legacy hardcoded mapping; V3 is only a separate synthetic read-only preview.
- POS/Rider clients still assume direct role/data REST access and old role schema; POS has broad offer/assignment Realtime subscriptions; Rider has Postgres Changes and two-minute heartbeat.
- No Storage bucket, no business Realtime publication or private-message policies; leaked-password protection is disabled.
- Current Vercel connection exposes only HFP team `fahad-7455`; no Flame Chick project appears. Do not deploy Flame Chick to HFP. Reauthorize the correct Flame Chick Vercel team.

**No production changes were performed during this audit.** No SQL writes/migrations/seeds, Auth settings, Storage/Realtime setup, Edge Function deployment, secret change, Vercel deployment, domain changes, menu publication or checkout activation. Audit documentation only was committed on `work/production-source-audit`; leave `main` untouched.

**Three-hour constraint:** a safe full-system deployment is not achievable from this state in three hours. Do not bypass security, schema, end-to-end tests or release gates. Continue with source-only contract fixes and staged implementation; each Production write/deployment remains a separate review and explicit approval.

---

# CURRENT OVERRIDE — 2026-11-23: newly published menu is the authoritative target

The user confirms that the restaurant has now published the menu that was previously described as the upcoming menu. That newly published menu is now the current/authoritative Flame Chick menu to implement. The formerly running menu is superseded for operational catalog purposes: do not import it, merge it into the new catalog, use it as a fallback, or assume old-only products remain in the target menu.

The 2026-11-21 current-vs-upcoming comparison and related menu reconciliation are historical records of the earlier plan. Their previous designation of the old running menu as the compatibility baseline and the upcoming menu as a future target is superseded. They must not be used as the final source of restaurant menu data.

The user will provide the actual newly published menu/catalog material when catalog entry becomes necessary. Do not request it prematurely; do not reconstruct it from the old menu, historical comparison, synthetic fixtures or legacy hardcoded website. Until that material is provided and reconciled, keep the production catalog empty. Do not seed guessed records, publish a catalog or enable ordering. At the menu-entry phase, reconcile the supplied new menu's exact products, categories, variants, prices, modifiers, deal choices and schedules; identify unresolved facts rather than assuming.

This update changes which menu is authoritative; it does not authorize production writes, deployment, publication or checkout enablement.

## Latest CI verification — 2026-11-23

GitHub Actions **Flame Chick Website Static Checks**, run [45116517717](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45116517717), completed successfully on `work/production-source-audit`, commit `96c44121eececa3d7947a406ad5d21a35f6bbe41`. The static-checks job passed the JavaScript syntax checks, core catalog regression tests, V3 preview regression tests and website inline-script parsing. This is source CI only; it does not demonstrate live Supabase catalog integration and does not authorize deployment.

No production catalog data was inserted and no production write or deployment occurred for this verification.

---

## Latest checkpoint — standalone V3 non-ordering menu preview page (2026-11-23)

**Status: separate catalog preview entry, product/deal rendering and local selection validation implemented. Static CI passed. Preview deployment skipped; existing storefront is untouched.**

- Added `apps/flame-chick-website/catalog-preview.html`, linked styles `css/catalog-preview.css` and page controller `js/catalog-preview-page.js`.
- This is a separate entry path. Existing `index.html`, the legacy storefront markup and hidden-menu gate were not changed. The main storefront has no link to this preview page.
- Page includes `noindex,nofollow,noarchive` metadata. This is search-engine guidance, **not authentication/access control**. The page reads only the current public published catalog and does not fetch draft/admin data. Do not treat it as a secure admin preview or enter secrets.
- Script dependencies are loaded in verified order: public configuration, V3 validator/client, branch fulfilment, product/deal view-models, deal configurator, preview orchestrator and page renderer.
- Displays connection/publication state, publication/version identity, database timestamp, branch and fulfilment selector, product categories, available standalone-sellable product variants, individual published prices, per-variant modifier choices, published deal collections, schedule/branch availability and deal component configurator.
- Product variant selectors require an explicit selection when there are multiple sellable variants; a single variant is selected as the only available choice. Non-standalone variants are excluded from the standalone product list.
- Product modifiers show their individual fixed or variant-specific price amounts. Required/max selection bounds are validated locally. No combined product total is computed.
- Deal variant labels and component selections are previewed without representing the deal variant base amount as a final deal price. Deal component/modifier prices remain itemized. Deal selection payloads stay in browser memory only and contain identifiers, not price totals.
- No add-to-cart action is present; legacy add selectors are hidden in this page's CSS. Deal configurator action is labelled **Validate preview choices**, and its completion message explicitly says no quote/order was created.
- Product/deal image paths are intentionally not rendered. The Storage media bucket has not yet been provisioned; the page uses neutral placeholders instead of falling back to unrelated legacy/demo images.
- Added `tests/catalog-preview-page.test.mjs` for noindex/separation, script dependencies, required page targets, safe DOM/no order or persistence calls, no totals, single-variant selector behaviour and responsive/accessibility styles. Added preview page JS syntax check and page inline-script parse check to Website Static Checks.
- One final UI review removed a duplicate placeholder option for single-variant products. Latest Website Static Checks [45098417842](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45098417842) passed on commit `255c15236e676e6f86ba9916062a641bad2eec2a`: **94 tests passed, 0 failed**, JS syntax checks and both Website/preview inline-script parsing passed.
- Website preview deployment workflow run [45098406409](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45098406409) was **skipped** because `FLAME_CHICK_WEBSITE_PREVIEW_DEPLOY_ENABLED` is not `true`. No deployment occurred. No SQL migration was applied, Edge Function deployed, menu published, Supabase data changed or checkout enabled.

**Next:** the separate preview page needs a real browser visual/interaction review before it can be considered release-ready. Since it is intentionally not deployed, test it in a controlled local/static preview or wait for explicit approval to enable a protected preview deployment. Before any deployment, agree on access control: `noindex` is not a security boundary. Then provision/validate media storage and implement the authoritative order quote API before considering cart/checkout.

---

## Latest checkpoint — V3 non-ordering catalog preview orchestrator (2026-11-23)

**Status: isolated orchestration layer added and regression-tested. It is not referenced by the Website HTML and is not deployed.**

- Added `apps/flame-chick-website/js/catalog-v3-preview.js`.
- Orchestrates V3 catalog client, strict V3 validator, branch/fulfilment selector, product menu view-model and deal/schedule view-model.
- It accepts only a successful client load with:
  - A fully validated V3 publication;
  - matching `versionId`;
  - valid UTC `databaseNow` returned as response metadata and on the catalog envelope;
  - branch selector initialized successfully.
- It does not use the customer device clock, localStorage/sessionStorage, or HTML injection APIs.
- The preview waits for explicit delivery/pickup selection. Where multiple branches are published, it waits for explicit branch selection. It then builds product and deal view-models against that exact branch/fulfilment context.
- A branch change clears the current preview and resets fulfilment. A fulfilment change rebuilds product and deal view-models for the updated context. Reload clears the old preview before fetching the catalog again.
- The exported API deliberately exposes no add-to-cart, checkout or order submission methods. Result view-models are tagged `non-ordering-preview` with `canAddToCart=false`, `canCheckout=false` and `canSubmitOrder=false`.
- Added `tests/catalog-v3-preview.test.mjs` covering single/multi-branch boot, context selection, branch-change invalidation, fulfilment rebuild, unpublished/network/mismatched catalog state, one view-model failing, subscriptions, reload and absence of browser clock/storage/order dependencies.
- The first two test runs caught mismatched test-fixture assumptions about the exact public API state shape and response timestamp envelope; tests were corrected while keeping strict production validation intact.
- Latest Website Static Checks run [45097423061](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45097423061) passed on commit `6633af2f2c20fb3f36220958e18e0f3686928b1f`: **85 tests passed, 0 failed**, JavaScript syntax checks and inline Website script parsing passed.
- Subsequent handoff update is documentation-only. The preview module and its tests are still unreferenced by `index.html`; the prior hidden-menu safety gate is unchanged. No database migration was applied, Edge Function deployed, catalog published/seeded, Vercel deployment or domain change performed, and no ordering flow enabled.

**Next:** build the actual non-ordering product/deal preview renderer on top of this orchestrator, keeping it as a separate gated preview page/entry rather than altering the legacy storefront page. The preview should present product variants and deal choices while keeping all add/order controls absent. Only after visual and interaction checks pass should an explicit, separate decision be made about connecting the live Website. Checkout remains closed until trusted server quote/order APIs and complete end-to-end checks exist.

---

## Latest checkpoint — trusted database time and branch/fulfilment selector (2026-11-22)

**Status: isolated V3 branch/fulfilment selector and database-time transport contract implemented; Website Static Checks passed. Candidate SQL migration is committed but NOT applied. No storefront integration or deployment.**

- Added `apps/flame-chick-website/js/branch-fulfilment-v3.js`.
  - If the published catalog has exactly one branch, it selects that branch automatically.
  - If more than one branch exists, the customer must explicitly select one.
  - Delivery/pickup is always an explicit choice, including the one-branch case.
  - Each method is enabled only when both `websiteOrderingEnabled` and its corresponding branch flag are true.
  - Changing branch clears the previous fulfilment selection. Unknown branch IDs, duplicate branch IDs, empty branch catalogs, missing contract/time and unsupported fulfilment methods fail closed.
  - Accessible fieldsets, legends, labelled radio controls and live status text are used; catalog names are inserted as text, not HTML.
  - The module does not use the customer's device clock.
- The previous public catalog RPC did not return trusted server time. Added candidate migration `supabase/migrations/20261122174500_flame_chick_catalog_database_time_metadata_v1.sql` to return PostgreSQL `clock_timestamp()` as UTC `databaseNow` metadata. It leaves the immutable snapshot and its SHA-256 input unchanged, preserves SECURITY DEFINER + empty search_path, and keeps the RPC executable only by `service_role`. The migration verifies the checksum and closed table grants.
- Updated `supabase/functions/flame-chick-catalog/index.ts` to pass the RPC timestamp through health/catalog metadata, validating its UTC shape. Updated V3 catalog client and contract so the catalog response must carry a valid database timestamp before it can be used; isolated publication-snapshot validation continues to accept the stored snapshot without transport-only time metadata.
- Added strict UTC timestamp validation in `catalog-v3.js`; invalid calendar dates such as 30 February are rejected. The branch flow receives database time explicitly and does not calculate current time itself.
- Added `tests/branch-fulfilment-v3.test.mjs` covering one/multiple branches, explicit fulfilment, branch switching, unsupported ordering, unknown/duplicate branch IDs, invalid/missing trusted time and absence of browser clock dependencies.
- Added `tests/catalog-database-time-migration.test.mjs` to statically verify the candidate migration's checksum, metadata, SECURITY DEFINER, search_path and grants contract. These are source-level checks, not a live PostgreSQL migration rehearsal.
- Added all new files/tests and migration path to Website Static Checks. A sequence of CI failures caught a misplaced metadata requirement, a validator splice/syntax issue and two test-order expectations; those were corrected before the final green run. Do not treat the earlier failed runs as successes.
- Latest Website Static Checks [45049977005](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45049977005) passed on commit `a7ff7e98a6044b49a82b27349171fe3b9a052e9e`: **77 tests passed, 0 failed**, JavaScript syntax checks and inline Website script parsing passed.
- Latest Edge Function Static Checks [45049441105](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/45049441105) passed on commit `f0c0d381c2a7813b3a71900729a102ca55a7696b`; Deno type checks include the updated catalog function.
- Website preview deployment workflow was skipped. No migration was applied; no Edge Function was deployed; no catalog was published/seeded; no Vercel deployment, domain change, menu enablement or checkout activation occurred. Existing Website HTML remains unchanged and the hidden-menu safety gate remains in force.

**Next:** build an isolated orchestration/preview adapter that loads and verifies the V3 catalog, obtains the trusted database timestamp, requires branch/fulfilment selection, and then constructs product and deal view-models for that exact context. It must remain non-ordering and not activate the old hardcoded menu. Add tests for branch changes invalidating product/deal view models and ensure the quote/order server remains the only pricing authority. Only after that preview adapter passes should we consider integrating it into the Website behind a disabled-by-default feature gate.

---

## Latest checkpoint — V3 deal configurator adapter (2026-11-22)

**Status: isolated accessible deal configurator and ID-only selection payload implemented; latest full Website Static Checks passed. Not wired into storefront. No deployment or publication.**

- Added `apps/flame-chick-website/js/catalog-v3-deal-configurator.js`.
- Provides explicit deal-variant selection; component group selection and quantity caps; per-instance modifier customization for repeated component items; required/maximum selection validation; and accessible fieldset/legend, labels, radio/checkbox/number controls and live status.
- Changing deal variant resets prior component choices. Reducing a repeated component quantity removes customizations belonging to removed instances. A closure issue in repeated-item modifier event handlers was found during review and fixed using block-scoped loop binding.
- The completion callback receives only the V3 publication/version/branch/fulfilment identifiers, deal and variant IDs, component option/product/product variant IDs, modifier group IDs and modifier IDs. It does not include names, prices, totals or browser-computed quote data. The future server quote/order API must independently validate all identifiers, current publication, availability, schedules, selection rules and authoritative prices.
- UI renders base variant and option/modifier price labels only for display; no client-side total is calculated. The adapter requires an explicit completion callback and does not itself submit orders or call an API.
- Added `tests/catalog-v3-deal-configurator.test.mjs` for fail-closed context, variant and component selection, quantity caps, ID-only payload shape, repeated component customizations, invalid modifier IDs, stale customizations after quantity reduction, and required rendering dependencies.
- A first explicit run caught two test harness setup errors; corrected the tests. A subsequent review caught that the new test file was not yet in the CI test command. Updated the workflow to explicitly run it. Another regression test covers a required modifier group that cannot be satisfied due to a missing variant-specific price rule; such component options now fail closed rather than silently dropping the required group.
- Latest Website Static Checks run [45048585722](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45048585722) passed on source/test commit `237826c15b3048118f50558b17286d6e7e5b041c`: **65 tests passed, 0 failed**, syntax checks and Website inline-script parsing passed. The handoff update is documentation-only.
- The configurator remains unreferenced by `index.html`; the Website's hidden-menu safety gate is unchanged. No database write, migration, Edge Function deployment, menu publication/seed, Vercel deployment, domain modification or checkout activation.

**Next:** implement a unified branch and fulfilment selector that consumes the published catalog, handles the one-branch case safely and requires a user choice when multiple branches exist. It must obtain trusted server time and keep delivery/pickup disabled when the selected branch does not support it. Then create a non-ordering preview integration that can render product and deal UI behind an explicit feature gate. Keep checkout closed until the server quote/order API and full integration tests exist.

---

## Latest checkpoint — V3 deal choices, component modifiers and trusted-time schedules (2026-11-22)

**Status: isolated deal/schedule view-model and selection validators added; latest full Website Static Checks passed. Not connected to the Website HTML. No deployment or publication.**

- Added `apps/flame-chick-website/js/catalog-v3-deal-view.js`.
- Requires a fully validated V3 publication, explicit branch ID, explicit delivery/pickup fulfilment, and a trusted database timestamp. It deliberately does not call `Date.now()` or use the customer's device clock.
- Deal schedule precedence matches the approved database design: branch-specific assignment, then global deal assignment, then collection fallback. If no schedule is assigned, the deal is not schedule-restricted. A referenced but missing schedule fails closed.
- Schedule evaluation supports IANA timezones, weekly windows, all-day windows, overnight windows tied to the starting weekday, effective local dates and one-off absolute windows. Window start is inclusive and end is exclusive. Database checkout must still re-evaluate at quote/order time; browser display state is informational only.
- Deal view-model uses exact deal variant/component-option mapping IDs, product and product-variant IDs, pricing treatment, integer minor-unit display metadata, option quantity caps and branch product/variant/deal availability. It does not compute a deal total.
- Missing deal-variant option mapping is never treated as included/free. Unavailable component options are removed; a deal variant becomes unsatisfiable if a required group no longer has enough branch-available capacity.
- Product modifier groups are now exposed for eligible deal component variants using the exact product-variant-specific modifier price rule. `standaloneOnly` groups are excluded from deal components. Modifier selection validator enforces assigned group IDs and min/max option counts. It does not calculate totals.
- Added `tests/catalog-v3-deal-view.test.mjs` for timezone/window boundaries, overnight schedules, invalid/missing trusted time, schedule precedence, branch availability, exact component mappings, missing pricing maps, required choices, quantity caps, modifier mapping and selection bounds.
- A first test run exposed a time-parser regex escaping defect; the parser was corrected and the exact boundary cases were re-run successfully. This is why the failed CI run is retained in Actions history rather than hidden.
- Latest Website Static Checks run [45047473872](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45047473872) passed on source/test commit `0b6b56cfcbed32008614c37db5a2f623e8842dbd`: **55 tests passed, 0 failed**, syntax checks and inline Website script parsing passed. Subsequent handoff-only commit records this result.
- The deal module and tests are not referenced by `index.html`; the hidden-menu safety gate remains unchanged. No Supabase writes, migrations, Edge Function deployment, publication, menu seed, Vercel deployment, domain change or checkout activation.

**Next:** build an isolated, accessible deal/customization UI adapter around the validated deal and product modifier view-models. It must require explicit deal variant and component selections, support modifier selection per chosen component, and send only stable IDs/quantities to the future server quote API. Do not compute final totals in the browser. Then unify product/deal renderers behind the branch/fulfilment selection flow and only integrate after end-to-end tests.
 
---

## Latest checkpoint — isolated V3 Website menu renderer foundation (2026-11-22)

**Status: renderer/view-model and focused tests added; latest full Website Static Checks passed. It is intentionally not connected to the storefront. No deployment or catalog publication.**

- Added `apps/flame-chick-website/js/catalog-v3-view.js` as a separate module. It accepts only snapshots that pass the strict V3 validator and uses stable UUIDs, never legacy product names or hardcoded menu data.
- Builds menu categories/products/variants from the immutable publication, maps modifier groups and exact variant-specific price rules, filters global and branch product/variant availability, and requires explicit branch selection when more than one branch exists.
- Branch fulfilment flags are checked independently for delivery and pickup. It does not calculate cart totals or claim checkout price authority.
- DOM renderer uses `createElement` and `textContent` for database-controlled text; no HTML-string injection. Multiple variants are not silently selected. Modifier UI is explicitly marked pending; products with modifiers are not addable through this initial renderer. Deals, schedules, media delivery and full customization UI are not yet rendered.
- Added `tests/catalog-v3-view.test.mjs` for V3 validation gate, branch selection, fulfilment flags, branch overlays, multi-variant handling, modifier price mapping and integer-money formatting.
- CI workflow now syntax-checks the new view module and includes the focused test file. First run exposed a test-isolation issue (global validator fallback); test was corrected to pass an explicitly empty validator dependency. Verify the latest run before proceeding.
- Latest Website Static Checks run [45046567404](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45046567404) passed on source/test commit `cc02e5a9ae8a2096dfe30816ebcf99be8dfe6333`: **42 tests passed, 0 failed**, JavaScript syntax checks passed, and inline Website scripts parsed. Subsequent handoff-only commit records this result.
- The V3 renderer is not referenced by `index.html`; old V2/hardcoded path remains behind the hidden-menu safety gate. No live customer menu can be exposed by this work.
- Preview workflow was skipped; no Vercel deployment. No Supabase/database write, Edge Function deployment, catalog publication, menu seed or secret change.

**Next:** implement and test schedule evaluation, deal view-model/UI, modifier selection/pricing UX, controlled media handling, and a deliberate branch/fulfilment selection flow. Only after all V3 capabilities and end-to-end checks are complete should the storefront be integrated. Keep checkout disabled until server-side Order API pricing/idempotency/rate limits exist.
 
---

# CRITICAL IDENTITY AND SPELLING GUARDRAIL — READ BEFORE GITHUB / VERCEL ACTIONS

This project has repeatedly been affected by assistant-side owner-name typos. Do not rely on memory, shortened names, or guessed account slugs. Copy these exact identifiers:

- **GitHub owner (exact):** `itsfahadahmed1234-creator`
- **GitHub repository (exact):** `flame-chick-platform`
- **Full GitHub repository path (exact):** `itsfahadahmed1234-creator/flame-chick-platform`
- **GitHub working branch (exact):** `work/production-source-audit`
- **GitHub default branch:** `main` — leave it untouched unless the user explicitly directs otherwise.
- **Vercel team name / slug:** `Fahad` / `fahad-7455`
- **Vercel team ID (exact):** `team_Rpf9jeGg9r3cmMguFXHtziqz`

### Mandatory safeguards

1. Always use the full, exact GitHub repository path above in connector calls. Never abbreviate or reconstruct the owner name.
2. The owner spelling contains **`ahmed`**: `itsfahad + ahmed + 1234-creator`. Do not drop letters or shorten it.
3. Common incorrect variants include `itsfahadah1234-creator`, `itsfahad1234-creator`, and any other spelling that omits `ahmed`. These are not the repository owner.
4. Before any GitHub read/write, verify the repository with GitHub `get_repo` or a successful fetch against the exact full path. Before any Vercel Git operation, verify the linked repository in Vercel Git deployment context.
5. Before editing a handoff file, fetch the current file from the exact repository and branch, then pass the returned current blob SHA to the update call. If GitHub returns 404, stop and re-check the full owner/repository spelling; do not keep retrying guessed names.
6. Do not assume GitHub owner, Vercel team, Supabase organization, or project identifiers are interchangeable. Keep each service's identifiers separate.
7. Preserve the user's HFP resources and the legacy Flame Chick resources. Do not change them as a workaround for an account-name or connection error.

This guardrail is intentionally prominent because these identifiers are operationally critical. Treat the exact values above as authoritative and verify them at the point of use.

---

## Latest checkpoint — V3 public Website catalog client scaffold (2026-11-22)

**Status: client module and focused tests added, but final CI run after test-harness corrections is not yet verified. Client is not loaded by the Website HTML and no deployment is authorized.**

- Added `apps/flame-chick-website/js/catalog-v3-client.js`.
- Client requires HTTPS API configuration, public publishable key, and the V3 validator.
- Fetches health first; unpublished status returns a closed state without catalog fetch.
- Fetches catalog only after valid published health metadata.
- Validates the complete V3 snapshot and requires exact match for schema version, publication ID/number, draft revision, snapshot hash, publication timestamp and derived version ID between health and catalog.
- Uses GET, `cache: no-store`, `redirect: error`, bounded response size (4 MiB plus bounded envelope overhead), request timeout, one retry for network/429/5xx, and no persistent browser storage cache. Permanent HTTP errors and schema/integrity failures are not retried.
- Browser sends only the public publishable key; no Authorization bearer secret is added. Database RPC remains responsible for recomputing the PostgreSQL jsonb::text SHA-256 before the snapshot leaves the server.
- Added `tests/catalog-v3-client.test.mjs` for success, unpublished, health transport failure, metadata mismatch, malformed envelope/schema, retry policy, oversized response, HTTPS and validator requirements.
- Added client syntax check and client tests to `.github/workflows/ci-website-static.yml`.
- First run `45045702129` failed on two test-harness expectations (default transient retry count and UMD global fallback in the missing-validator test). Both test setups were corrected in commit `d4efcb3d9f5b881ab48ea7a54ab9b91e6868bc05`. The rerun triggered by that commit must be inspected and confirmed successful before proceeding.
- Current intended branch head after test corrections: `d4efcb3d9f5b881ab48ea7a54ab9b91e6868bc05`.

**Still not done:** no HTML script reference to the V3 client, no dynamic menu rendering, no V3 pricing/choice/cart UI, no checkout integration, no Edge Function deployment, no database migration or publication, no Vercel deployment. Existing V2 loader and hardcoded menu path remain behind the current hidden-menu gate. Do not remove that gate or expose the menu yet.

Next: confirm CI passes, then build isolated rendering/view-model tests against the real V3 fixture. Integrate only after V3 menu, variants, modifiers, deals and branch rules are fully rendered from stable database IDs and tested. Keep final order pricing exclusively server-calculated.

---

## Latest checkpoint — Website database-driven catalog integration audit (2026-11-22)

**Status: database-driven architecture confirmed; active V3 client integration is still pending. Do not deploy.**

### Source-of-truth decision

- Supabase's immutable published catalog is the only source of truth for Website categories, products, variants, sizes, prices, modifiers, deals, availability, schedules, branches and fulfilment eligibility.
- Website HTML/JS may contain presentation templates, layout, static marketing copy and design assets, but must not contain operational menu/product/price/deal data.
- Admin edits draft catalog data; publication creates an immutable version; Website reads only the current published snapshot. No draft-table fallback.
- Customer-visible pricing is informational until the trusted checkout/order API independently validates the selected published IDs and recalculates all prices/totals.

### Verified integration findings

- Publication compiler in `20261122031027_flame_chick_catalog_publish_rollback_v1.sql` emits **schema V3** and publication metadata. SHA-256 is lowercase hex of UTF-8 bytes of PostgreSQL `jsonb::text`.
- Public read RPC independently recomputes and verifies this hash before returning the immutable current publication.
- Public Catalog Edge Function `supabase/functions/flame-chick-catalog/index.ts` returns the V3 snapshot plus publication identity metadata. It uses server-side database credentials only; browser receives only the public publishable key.
- Found and fixed a health endpoint edge case: when there is no publication, it previously advertised schema 2 even though the contract is V3. Constant now reports schema 3 for the unpublished health response too.
- V3 validator and tests were corrected to allow optional deal component groups with zero allowed mappings while still requiring satisfiable mappings for groups with `minUnits > 0`, matching the database publication validator.
- Current edge function config keeps public catalog read with `verify_jwt=false`; the function still requires the public API key and uses server-side secret only for the internal RPC. Do not expose secret key to browser.

### Verification

- Website catalog V3 contract workflow passed previously: 26 tests, 0 failures (run 45045341326, commit `5540866736ba00c11a560a9147aa34bb436ab464`).
- Edge Function Static Checks passed after unpublished-health schema correction (run [45045454847](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45045454847), commit `f68e2f11514a58760597d37576ff5facd809e9de`).
- Current branch head at this checkpoint: `f68e2f11514a58760597d37576ff5facd809e9de`.
- No Edge Function deployed, no catalog published, no database migration/write, no Website V3 client integration, no deployment, and no legacy site change.

### Next safe implementation sequence

1. Build a V3-only public client that calls health then catalog, verifies publication metadata matches exactly, validates the full V3 snapshot, rejects stale/tampered/mismatched responses, bounds response size/time/retries, and uses no persistent browser cache until integrity/caching design is explicitly tested.
2. Test unpublished, network failure, timeout, HTTP errors, invalid JSON, schema mismatch, publication ID/version/hash mismatch, malformed snapshot, oversize response and server checksum failure.
3. Integrate the V3 client behind the existing hidden menu gate; remove hardcoded operational menu data from the active Website path only after dynamic rendering and UI parity tests are complete.
4. Render categories, products, variants, modifiers and deals by stable database IDs; never use display names as identifiers. Keep branch-specific availability and schedules fail-closed.
5. Keep cart selection IDs and display quote separate from final price authority. Do not enable checkout until the order API supports V3 IDs and recalculates every amount server-side.
6. Do not expose V3 menu, remove the old fallback guard, deploy or publish until all end-to-end tests pass.

---

## Latest checkpoint — strict Website catalog V3 contract (2026-11-22)

**Status: strict V3 snapshot/health contract implemented and automated checks pass. This is a validator milestone only; it is not yet wired into the storefront loader, pricing UI, or checkout. No deploy or live catalog publication.**

### Source and identity guardrails

- Exact repository: `itsfahadahmed1234-creator/flame-chick-platform`.
- Active work branch: `work/production-source-audit`. Keep `main` untouched.
- Supabase project remains `adkrxfnawdiljhjaavnj` in Mumbai on Free plan.
- Old deployed Website `flame-chick.vercel.app` and all legacy workspaces remain untouched.

### Implemented

- Added `apps/flame-chick-website/js/catalog-v3.js`, a standalone browser/CommonJS-compatible V3 contract module. It is intentionally not yet imported by the active storefront; the old V2 loader remains unchanged and rejects V3. The previously added hidden-by-default menu guard therefore remains in effect.
- Exact V3 top-level allowlist matches the public Catalog Edge Function envelope's `data` object: publication compiler fields plus `versionId`, `publicationId`, `publicationNumber`, `draftRevision`, `pricingEngineVersion`, `snapshotSha256`, and `publishedAt`.
- Rejects unsupported versions, missing/unknown fields, invalid metadata, oversized payloads (>4 MiB plus bounded envelope overhead), malformed arrays/rows, invalid UUID/date/time/timezone/currency/branch-code/key values, duplicate IDs/relationships, and dangling/cross-entity references.
- Money is validated as finite non-negative numeric values with at most two decimal places and converted to integer minor units; null and zero remain distinct.
- Enforces product variant existence, pack metadata shape, modifier selection bounds, exact BY_SIZE price-rule coverage for every assigned product variant, and adequate active modifier options.
- Enforces deal/variant/group/option relationship integrity, per-variant allowed option mapping, group selection capacity, pricing treatment rules, and STANDALONE restrictions (BASE_PLUS_SELECTED_ITEMS + standalone-sellable priced variant).
- Validates weekly/one-off schedule shapes, calendar dates, IANA timezones, restaurant/branch schedule timezone scope, and unique branch/global deal schedule assignments.
- Exposes fail-closed branch ordering and product/variant/deal availability resolvers. A branch override cannot reactivate a globally unavailable product or variant.
- Explicitly rejects nonempty `deliveryAreas` or `promotions` because publication schema V3 currently emits them as empty arrays and their full implementation is not yet available.
- Added deterministic V3 fixture `tests/fixtures/catalog-v3-fixture.cjs` and 21 contract tests in `tests/catalog-v3-contract.test.mjs` (plus the existing 5 Website source-hygiene checks).
- Updated `.github/workflows/ci-website-static.yml` to syntax-check the V3 module and execute both test files.

### Verification

- Latest Website Static Checks workflow for branch HEAD `d808bc5150eca1ba24af54f2ddd5555fe26636bf`: SUCCESS.
- Run: [45044376718](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45044376718).
- Test result: 26 passed, 0 failed; Website inline scripts parse successfully.
- Preview workflow for the same change was skipped; no Vercel deployment was created.
- Earlier exploratory test runs exposed fixture/test defects and were fixed before the successful run. Do not treat those failed runs as current failures; the latest branch-head run is the authoritative result.

### Important limitations — still NOT production-ready

1. V3 validator is not yet connected to `catalog.js` or the page's active loader.
2. Website remains statically authored and name-matched; dynamic category/product/variant rendering is not implemented.
3. The current `pricing.js` still implements the legacy V2 deal model; exact V3 modifier/deal pricing and customer choice UI are not implemented.
4. Schedule evaluation, branch selection, branch-specific product/variant/deal visibility and fulfilment eligibility have only contract-level helpers/tests, not full customer UI integration.
5. The public Catalog Edge Function is not deployed in this project; no published snapshot exists to perform a live read test.
6. Client-side integer minor-unit conversion is a display/UX safety mechanism only. Checkout must independently recompute all prices, modifiers, deal selections, delivery fees and totals on the trusted server.

### Next work — required sequence

1. Add a version-pinned public catalog client for `health` and `catalog` actions: validate response envelope, health metadata, V3 schema, publication identity and cache/version behavior. Keep network errors, unpublished catalogs, unsupported versions and hash/metadata mismatch fail-closed.
2. Reconcile the snapshot hash semantics exactly with the server's `snapshot_sha256` calculation before attempting browser-side hash verification. Do not assume whether the hash covers the raw snapshot or metadata-wrapped DTO; document and test the exact byte/canonicalization contract first.
3. Build dynamic menu/category/product/variant rendering from stable IDs; sanitize all untrusted text and constrain media paths to a controlled same-origin allowlist. Do not use legacy name matching.
4. Implement a V3 quote/pricing engine in integer minor units for product variants, FREE/FIXED/BY_SIZE modifiers, modifier selection bounds, deal variants, required/optional groups, repeat and quantity limits, INCLUDED/SURCHARGE/STANDALONE treatment, and schedules/branch availability.
5. Add exhaustive golden and property tests, including DST/overnight schedule boundaries, cache invalidation, stale versions, tampering, XSS payloads, large payloads, duplicate cart selections, max quantities, null/zero prices and every deal pricing combination.
6. Align checkout payload with stable V3 IDs and server-side order quote/recalculation, idempotency and website-only rate limiting before enabling order submission.
7. Only after source, test and server dependencies are complete request a controlled preview; no deployment is currently authorized.

No Supabase migration, database write, catalog publication, Edge Function deployment, secret change, Vercel setting, Vercel deployment or legacy live-site change was made during this milestone.

---


## Latest checkpoint — Website V3 compatibility safety gate (2026-11-22)

**Status: first fail-closed storefront guard implemented and its CI passed. V3 integration itself is NOT implemented; no menu is published and no deployment was created.**

- Repository identity verified: `itsfahadahmed1234-creator/flame-chick-platform`.
- Branch: `work/production-source-audit`; do not merge or push to `main`.
- Website V3 incompatibility reconfirmed: publication compiler emits schemaVersion 3 normalized catalog. Existing `apps/flame-chick-website/js/catalog.js` validates schemaVersion 2 and expects legacy PascalCase DTO fields. Existing pricing engine `js/pricing.js` consumes legacy `dealComponents`, `SizeKey` modifier rules and a simple bundle-price deal model. V3 has deal variants, component groups/options, variant-specific pricing treatment/surcharges, schedules and branch availability. A version-number-only change or lossy V3->V2 conversion is prohibited.
- Existing Website menu HTML is statically built from a hard-coded MENU array and then matched to live catalog by product names; this is not a safe production catalog source. The old platter mapping is also a simplified deal special case.
- Safety change: `apps/flame-chick-website/index.html` now initially hides `#cats` and `#menuRoot`, shows an accessible status notice, and reveals the old menu only after `FlameChickCatalog.load()` reports a ready, validated catalog. Missing config or any load/validation error keeps the menu hidden. This is a temporary fail-closed guard, not the completed V3 storefront.
- Regression guard added to `tests/website-source-hygiene.test.mjs` to require the hidden-by-default menu, status notice and both ready/failure state transitions.
- Website static CI run [45042841555](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45042841555) — SUCCESS. JavaScript syntax, all website hygiene tests including the new fail-closed assertion, and inline script parsing passed.
- Corresponding preview workflow [45042841520](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45042841520) — SKIPPED. No Vercel deployment was created.
- This source change only alters the new private repo branch. It does not alter the old legacy Website deployment or live domain.

### Required implementation before V3 storefront acceptance

1. Define a strict versioned V3 client contract directly from the SQL snapshot compiler. Validate all required arrays, identifiers, foreign-key relationships, enum values, numeric prices, integer quantities, and snapshot metadata. Reject unknown incompatible versions and malformed/duplicate IDs.
2. Replace hard-coded name-matched menu with dynamic category/product/variant rendering using stable database IDs. Do not silently pick the first variant. Enforce branch-specific availability and restaurant/branch website-ordering flags.
3. Rewrite pricing engine to consume V3 normalized structures: exact productVariantId modifier-price rules; group min/max and selection modes; deal collections/variants/component groups/options; included, standalone, and surcharge treatments; max quantities/repeat rules; schedule/timezone evaluation; branch availability. Preserve NULL vs zero and avoid JS floating-point money arithmetic.
4. Make deals fully selectable in UI and persist exact chosen variant/component IDs in cart and order payload. Reject missing/extra/invalid choices locally for UX and again server-side.
5. Resolve delivery area/default fee and branch identity as explicit server-controlled checkout data; current V3 snapshot deliberately emits empty deliveryAreas and promotions, and old frontend fallback behavior must not be carried over as assumed configuration.
6. Add deterministic fixtures covering all catalog entity types, valid/invalid snapshots, stale cache, unpublished catalog, unsupported schema, missing/null/zero values, disabled branch, schedule edges/timezones/DST, modifier price matrix, deal choices/surcharges, cart version changes and XSS/untrusted display text.
7. Add property/fuzz tests for duplicate IDs, cross-restaurant/branch references, missing relationships, overflow, unsafe numeric values, huge payloads and malformed JSON. Keep cache versioned and fail closed on stale/unknown formats.
8. Align Website order payload and Order API validation with V3 IDs and pricing; server recomputes all totals. No customer order submission until the order schema/RPC/function and idempotency/rate-limit controls are implemented and tested.
9. Only after tests pass, request explicit approval for a controlled preview. Keep current static menu hidden until V3 path is complete. Do not publish or seed any menu, do not deploy, and do not touch the legacy site.

No Supabase migration, publication, data write, Edge Function deployment, secret change, Vercel setting or Vercel deployment was performed in this checkpoint.

---


## Latest checkpoint — runtime security and integration audit (2026-11-22)

**Status: read-only audit completed. Security boundaries show expected deny-by-default behavior. No deployment or production-data mutation performed. Multiple launch-blocking integration gaps remain.**

### Supabase project and deployed function state

- Project `adkrxfnawdiljhjaavnj` is `ACTIVE_HEALTHY`, Postgres 17.12, Mumbai `ap-south-1`; Free plan retained.
- Migration ledger contains 24 migrations through `20261122105821_flame_chick_catalog_publication_validation_fixes_v1`.
- No Supabase database branches exist.
- Only deployed Edge Function is `flame-chick-staff-admin`, ACTIVE version 1, deployment ID `ea8d70fb-5f7b-4198-9442-dedd82fdf79a`, `verify_jwt=true`, deployed SHA-256 `1c541dca27382731b10ccad6219aa94eaadf8c0412242e3da59471df78947327`.
- The deployed Staff Admin version predates the Catalog route additions currently on the working GitHub branch. The branch code (including `catalog-actions.mjs`) passed CI but is **not deployed**. Do not assume the live function has Catalog Admin API routes.
- No Staff Admin function log entries were found in the 24-hour audit window queried (2026-11-21 16:00 UTC to 2026-11-22 16:00 UTC). This confirms no invocation evidence in that window; it does not by itself prove a runtime failure.
- The new Vercel Admin project has no deployment, so there is no new-domain authenticated browser session to use for an end-to-end test. The open browser tab `flame-chick-admin.vercel.app` belongs to a legacy app and must not be used for new-project tests.

### Database access and role-isolation checks

- Read-only ACL audit found 33 application tables across `public` and `app_private`; all 33 have RLS enabled and no direct SELECT/INSERT/UPDATE/DELETE grants for `anon` or `authenticated`.
- `public.flame_chick_staff_admin_command` is a postgres-owned SECURITY INVOKER wrapper executable by authenticated only; its private implementation derives the actor from `auth.uid()` and checks the active restaurant-wide Admin/Owner role.
- `public.flame_chick_staff_admin_system_command` is postgres-owned SECURITY DEFINER with empty search_path and executable only by service_role.
- The catalog public wrappers are authenticated-only; private authoring helpers check the active restaurant-wide Admin/Owner. The public catalog read helper is service_role-only.
- Safe negative runtime calls without an authenticated actor returned:
  - Staff Admin `list` -> `STAFF_AUTH_REQUIRED`
  - Catalog draft read -> `CATALOG_ADMIN_FORBIDDEN`
  Both aborted before any write.
- Live tenant counts: one restaurant, one branch, one active Admin role; no Owner, Manager, Cashier or Rider assignments. Zero menu categories/products/deals, zero catalog publications and zero current-publication pointers.
- Security Advisor: 33 INFO `rls_enabled_no_policy` notices are the intentional deny-by-default table posture; one WARN `auth_leaked_password_protection` is unavailable on the Free plan. No paid upgrade is authorized.
- Performance Advisor: 30 INFO unused indexes on this empty/pre-launch workload; retain until real workload evidence justifies a change. Health Advisor: no findings.

### Storage and Admin UI

- The `flame-chick-media` Storage bucket does not exist yet.
- `storage.objects` and `storage.buckets` have RLS enabled and zero policies. Table-level privileges exist for the API roles, but without policies the legacy browser upload/delete paths remain denied. Do not add broad policies to make them work.
- The Admin app's active bootstrap permits only the Staff & Riders page. Dashboard, Orders, Menu, Categories, Deals, Delivery, Website Images and Website Settings are disabled both in the HTML and again in the JavaScript bootstrap.
- The Admin source still contains older direct PostgREST CRUD and Storage helper code for those disabled modules. Database RLS/no direct table grants and the no-policy Storage posture deny those operations. This is defense in depth, not a reason to re-enable the old UI. Before enabling any such module, remove/replace its direct browser CRUD path with its reviewed authenticated API and add tests proving the old paths are unreachable.

### Critical Website / catalog compatibility blocker

- Production database publication compiler creates **schemaVersion 3** snapshots with the normalized new catalog/deal model (typed product variants; exact product-variant modifier price rules; deal collections, deal variants, component groups/options, schedules and branch availability).
- Current Website loader `apps/flame-chick-website/js/catalog.js` is still hard-coded to **schemaVersion 2** and requires the old PascalCase DTO arrays/fields (including legacy `dealComponents`, `SizeKey` modifier price rules and `deliveryAreas`).
- Current public Catalog Edge Function source returns the stored V3 snapshot unchanged; it does not contain a V3-to-V2 adapter. It also advertises schema version 2 only for the unpublished health response.
- Therefore, once a V3 publication exists, the current Website loader will reject the health/schema response before loading the menu. Merely changing the schema-version constant is not sufficient because the payload field names and deal/pricing model differ.
- No publication exists and the Catalog function is not deployed, so this is a source-contract/launch blocker, not a current customer-facing incident.
- Do not seed/publish or cut over the Website until the DTO strategy is explicit, the Website/catalog/pricing/deal code is updated together, and golden tests cover ordinary variants, exact modifier pricing, deal required/optional choices, included/surcharge/standalone components, schedules, branch availability, NULL vs zero prices and rollback.

### Order and delivery readiness

- Current Production database has no order, order-item, delivery-task, offer, assignment, rider, or website-rate-limit tables/functions.
- Supabase has no deployed `flame-chick-order-api`, `flame-chick-delivery-api`, or `flame-chick-catalog`; source files alone are not deployed capability.
- Do not deploy the Order or Delivery functions until their full schema/RPCs, role/branch/rider ownership checks, atomic status transitions, idempotency, website-only rate limiting, private Realtime authorization/outbox, expiry/return flows and E2E tests exist and pass.
- The existing source code's TypeScript pass does not override these missing runtime dependencies.

### Next gates — required order

1. Resolve and document the V3 Website DTO contract. Then implement the Website catalog, pricing and deal adapter/client changes with deterministic fixtures and regression tests. Keep the legacy live website untouched.
2. Complete a source-level security review and request-level tests for the new Catalog Admin route implementation. Only then consider updating the deployed Staff Admin function, with a separately reviewed deployment and readback.
3. Replace the disabled Admin modules' direct REST/Storage code with secure domain APIs before enabling their navigation. Create Storage bucket and narrowly-scoped policies only when the media API/ownership model is ready.
4. Implement Order and Delivery schema/RPCs and their Edge Functions, followed by role/rider/branch isolation, duplicate/retry/race/expiry/return/concurrency tests and private Realtime authorization.
5. After the relevant source/schema gates pass, request approval for a controlled preview on the new Vercel projects. Use the **new** `flamechicadmin.vercel.app` origin, not any legacy project/session. Test the existing Admin identity read-only first; do not create staff identities or send invites for smoke tests.
6. Keep all four Vercel projects without deployments, no menu seed/publication, no customer order intake and no legacy Website cutover until separate explicit approval.

No Supabase migration, table data, Auth setting, function deployment, secret, Storage policy/bucket, Vercel setting, deployment or legacy live resource was changed during this audit.

---


## Latest checkpoint — CI failure repairs and verification (2026-11-22)

**Status: targeted CI failures repaired; all current relevant automated checks pass. This is not a production-readiness certification.**

- Working branch: `work/production-source-audit`; latest verified branch HEAD at this checkpoint: `0a78a39935b598b578c272d253044ae1e439a51b`. `main` remains untouched.
- Exact GitHub repository: `itsfahadahmed1234-creator/flame-chick-platform`.

### Failures found and fixes applied

1. Catalog Admin API QA failure: the workflow attempted `npm install --global deno@2.9.8`, but npm had no matching package version. Replaced this with the same pinned `denoland/setup-deno` action used by the Edge Function pipeline, pinned to Deno `2.9.8`.
2. Edge Function TypeScript failure: TypeScript inferred that the JavaScript catalog route helper could return `undefined`. Added JSDoc `@returns {never}` to the invalid-request helper, making its always-throws contract explicit to Deno's type checker.

### Verified CI results

- Catalog Admin API QA: run [45041083181](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45041083181) — SUCCESS on exact HEAD `0a78a39935b598b578c272d253044ae1e439a51b`. All 7 Node contract tests passed; pinned Deno setup passed; Staff Admin Edge Function and imported catalog action router type-check passed.
- Edge Function static checks: run [45041080371](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45041080371) — SUCCESS on `d9454c14487804ac260b1ddfe5d1ac4e1aee63e4`. All four Edge Function type checks and RPC/key contract hygiene test step passed. The only subsequent commit to HEAD changed the Catalog QA workflow file, not Edge Function source.
- Admin static checks: run [45041080431](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/45041080431) — SUCCESS on `d9454c14487804ac260b1ddfe5d1ac4e1aee63e4`. JavaScript syntax, invitation wiring, and bundled static contract checks passed. The only subsequent commit to HEAD changed the Catalog QA workflow file, not Admin app source.
- Staff Admin role-boundary disposable local Supabase QA: run [45028629608](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45028629608) — SUCCESS. Full migration replay, Admin/Owner allow paths, Manager/Cashier/Rider and missing-JWT deny paths, spoof-resistance, RLS/ACL checks, and rollback cleanup passed.
- POS/Rider static checks: run [44881805138](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/44881805138) — SUCCESS. POS and Rider app source did not change after that tested commit in the current working-branch history.
- Catalog publication validator migration-chain/recovery QA: run [45015595535](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45015595535) — SUCCESS. Full local migration replay, candidate regression fixture, compensation rehearsal and cleanup passed.

Older failed attempts remain in Actions history; the successful runs above supersede them for the respective code/workflow revisions. GitHub's combined commit-status endpoint returned an empty legacy status list; the results above are from the GitHub Actions run and job-step records, not inferred from that endpoint.

### Hard production boundary — do not bypass

A green CI pipeline does **not** prove that a live production system is free of bugs. It only verifies the tested static contracts and disposable test scenarios. Do not claim “zero production errors” or equate passing CI with completed end-to-end validation.

Still outstanding before any preview or production deployment:
1. Review complete source/API behavior and threat boundaries, not just compile status.
2. Deploy expanded Staff Admin/catalog code only after a separate review/approval; verify the actual deployed version and configuration.
3. Exercise safe read-only Staff Admin/catalog requests using the existing authenticated Admin session on the exact Admin origin; verify unauthorized roles/origins, JWT failures, network failures and malformed requests fail closed.
4. Complete catalog UI integration and DTO compatibility; publication and rollback remain unavailable in the catalog API until the Website schema-v3 contract is approved.
5. Finish order and delivery/rider schemas and APIs; these are not operational yet. POS/Rider static checks alone do not prove live workflow readiness.
6. Perform end-to-end Website, Admin, POS and Rider tests using non-customer test data, with explicit failure/retry/idempotency, concurrency, reconnect and recovery tests.
7. Confirm Vercel root directories, Production Branch, build/ignore settings and environment variables through readback before creating a controlled preview.
8. Keep all Vercel projects undeployed, no customer order intake, no menu seed/publication, no Website cutover and no changes to the legacy live site until separate explicit approval.

No Supabase migrations, production database data, Edge Function deployments, Auth settings/secrets, or Vercel deployments were changed while repairing CI.

---


## Latest checkpoint — Vercel Git connections completed (2026-11-22)

**Status: all four Flame Chick Vercel project shells are linked to the intended private GitHub repository; no deployment created.**

- Correct GitHub owner/repository: `itsfahadahmed1234-creator/flame-chick-platform` (owner spelling includes `ahmed`; private repository).
- Intended Vercel workspace: Fahad (`fahad-7455`, team ID `team_Rpf9jeGg9r3cmMguFXHtziqz`), Hobby plan. Hassan Food Point projects in this same workspace remain separate and untouched.
- Vercel Git deployment context verified all four project links point to that exact repository:
  - Website `flame-chick-website-production` — `prj_izBWyrFmPZIm63FHAT4jaLHUTLzu`
  - Admin `flame-chick-admin-production` — `prj_kPEqsepRzivOJhNeA32Io3netjav`
  - POS `flame-chick-pos-production` — `prj_gh1UnkZKnFnehWEs5eYhiXa40Xj5`
  - Rider `flame-chick-rider-production` — `prj_U3djCTfZK0Ubl808umChQn7MPPNg`
- Readback from all four projects: `latestDeployment=null`, `live=false`. No Vercel deployment has been created.
- Project domains previously verified and assigned: `flamechic.vercel.app`, `flamechicadmin.vercel.app`, `flamechicpos.vercel.app`, and `flamechicrider.vercel.app`.
- Git repository connection is confirmed. The Production Branch setting was not independently read back in this verification; intended branch remains `work/production-source-audit`, and `main` must remain untouched.
- No HFP project, legacy Flame Chick project, legacy `flame-chick.vercel.app` domain, Supabase setting, secret, migration, menu data or application deployment was changed in this step.

### Next safe gates

1. Read back each Vercel project's Git branch and build/root-directory settings before any deployment.
2. Verify CI on `work/production-source-audit`, especially the catalog Admin API workflow; do not treat the repository connection as a successful build.
3. Review app-specific deployment configuration and security gates before creating any preview or production deployment.
4. Keep all four apps undeployed until explicitly approved; no customer Website cutover or live order intake.

---

## Latest implementation checkpoint — authenticated catalog Admin API contract (2026-11-22)

**Status: source implementation committed; CI and runtime integration are not yet verified; not deployed.**

- Continued on `work/production-source-audit`; `main` remains untouched.
- Extended the existing `flame-chick-staff-admin` Edge Function source with a finite, authenticated catalog RPC route map instead of adding another Edge Function.
- Supported draft reads: categories, subcategories, products, modifier groups/assignments, deal collections/deals/details, schedule sets/details and publication history.
- Supported draft writes: category/subcategory/product, modifier group/assignment, deal collection/deal/components/variant options, deal schedule assignment/branch availability and schedule set.
- Every write requires a UUID `request_id` and expected draft revision. Read IDs/cursors/limits are validated; payload size is bounded to 65,536 UTF-8 bytes per mutation.
- Catalog RPC requests use only the publishable key plus the caller's Bearer JWT. The existing DB functions derive `auth.uid()`, resolve the active restaurant-wide Admin/Owner identity and remain the authority for permissions, tenant checks, input validation, idempotency and transaction safety. No client table grants or permissive RLS policies were added.
- `catalog_publish` and `catalog_rollback` are intentionally not routed yet. Do not expose them until the public Website schema-v3 DTO compatibility and launch gate are reviewed.
- Added `tests/catalog-admin-api.test.mjs` and `.github/workflows/qa-catalog-admin-api.yml`. The workflow runs Node 22 contract tests and a pinned Deno 2.9.8 type-check of the Staff Admin Edge Function. Workflow update commit: `f22a1dbabebea2af44d769f5fb2c8103856194d3`. The combined GitHub commit-status lookup returned an empty status list; **the workflow is not yet verified as passing**.
- Detailed contract and action list: `docs/handoffs/2026-11-22-catalog-admin-api-contract.md`.
- Source commits: `74ed14b667f9977a303bee4f2b5d003ed6532c9b`, `17397780afc8c0e207734c6be64c82b6618faa61`, `8781bbacc98ddc62844ff661d30c0aac145eb5a1`, `f62446a0aa8373d23bf93aca9e1edc63ccc471b2`, `13e3f19a12969824689b7f324036353a58894688`, workflow `f22a1dbabebea2af44d769f5fb2c8103856194d3`, docs `692936936371eee73b227599abf89aa77c136609`, Deno-gate documentation `c4a9c2bb9cb93a61907d5b9bd6a1032706e7049c`.
- Deployed Supabase Staff Admin remains old version 1 until QA and source review pass. No function deployment, runtime request, catalog UI integration, DB migration, menu write/publication, or Vercel change occurred.

### Next gates

1. Verify the new GitHub Actions workflow succeeds.
2. Run a full Deno/Edge Function type check and request-level mock tests.
3. Review and deploy the expanded Staff Admin function only after QA succeeds.
4. Test read-only draft reads with the existing Admin session; verify denied roles and wrong origins without writing rows.
5. Integrate the disabled Admin UI and keep publication disabled until Website DTO compatibility is resolved.
6. Keep HFP Vercel workspace isolated; reauthorize the original Flame Chick Vercel workspace before any Flame Chick deployment.

---

## Latest checkpoint — Vercel workspace isolation and Supabase verification (2026-11-22)

**Status: workspace separation confirmed; no Vercel resources changed.**

### Vercel workspace boundary

- The newly connected Vercel workspace is team **Fahad** (`fahad-7455`, team ID `team_Rpf9jeGg9r3cmMguFXHtziqz`), Hobby plan.
- Its verified projects are `hfp-admin-staging`, `hfp-website-staging`, and `hassan-food-point`. The project list returned 80 deployment records across those projects at the time of inspection.
- A Flame Chick project search in this workspace returned no matches.
- Treat this workspace as Hassan Food Point only. Do not deploy Flame Chick into it, transfer HFP resources, or modify/delete its projects, deployments, aliases, domains, environment variables, or settings.
- The previously used Vercel workspace `befahad1234-7050` is not visible through the currently authorized Vercel connection. Existing Flame Chick project shells/deployments were previously identified in that workspace; this connection change does not imply they were transferred or deleted.
- Before any Flame Chick Vercel operation, reconnect/authorize the original Flame Chick-owning Vercel workspace and verify its team ID and projects. Do not create replacement Flame Chick projects in the HFP workspace as a workaround.

### Intended production-build Supabase verification

- Project `adkrxfnawdiljhjaavnj` remains `ACTIVE_HEALTHY`, Mumbai `ap-south-1`, Free.
- Migration ledger currently contains 24 entries; latest is `20261122105821_flame_chick_catalog_publication_validation_fixes_v1`.
- `flame-chick-staff-admin` remains ACTIVE, version 1, with `verify_jwt=true`; deployed function SHA-256 `1c541dca27382731b10ccad6219aa94eaadf8c0412242e3da59471df78947327`.
- A read-only function-log query for 2026-11-22 14:00–15:15 UTC returned no function-source log entries. This does not prove the function is broken; it means no end-to-end runtime request was observed in that window. Authenticated Admin browser integration remains unverified.
- Security advisor: 33 INFO `rls_enabled_no_policy` notices are expected for deny-by-default tables; one WARN `auth_leaked_password_protection` remains because the built-in feature requires a paid Supabase plan. No plan upgrade is authorized.
- Performance advisor: 30 INFO unused-index notices on the pre-launch, effectively zero-traffic database; retain indexes until real workload measurements justify any change.
- Health advisor returned no findings.

### Next safe gates

1. Keep Flame Chick and Hassan Food Point Vercel workspaces separate.
2. When returning to Vercel work, reauthorize the original Flame Chick workspace and verify project ownership before any change.
3. Test Staff Admin from an authenticated Admin session on the intended Admin origin. Do not create synthetic persistent staff identities or send an invitation as a smoke test.
4. Continue secure catalog/order/delivery implementation only on `work/production-source-audit`; keep `main` unchanged.
5. No customer Website cutover, Admin/POS/Rider deployment, menu seed/publication, or live order intake is authorized by this checkpoint. Flame Chick remains in production-build phase, not live.

No Supabase migration, Edge Function deployment/configuration, Auth setting, secret, Vercel deployment, Vercel transfer, project deletion, domain/alias change, or production menu/order data was changed during this checkpoint.

---



## Latest stage — Staff Admin Edge Function deployed (2026-11-22)

**Status: deployed; JWT verification enabled; UI/runtime integration verification still pending.**

- User confirmed Supabase Auth Site URL and exact invitation redirect URL were already configured for the selected Admin domain.
- User confirmed the two function secrets were added:
  - `FLAME_CHICK_STAFF_ADMIN_ALLOWED_ORIGINS=https://flamechicadmin.vercel.app`
  - `FLAME_CHICK_STAFF_INVITE_REDIRECT_URL=https://flamechicadmin.vercel.app/accept-invitation.html`
- Deployed `flame-chick-staff-admin` to project `adkrxfnawdiljhjaavnj`.
- Deployment id: `ea8d70fb-5f7b-4198-9442-dedd82fdf79a`; status ACTIVE; version 1; `verify_jwt=true`.
- Deployed source files: `index.ts` and `origin-policy.mjs` from `work/production-source-audit`.
- Verified deployment through Supabase function details and function listing. No invocation logs were present after deployment; an end-to-end request has not yet been observed/tested.
- Extended `tests/staff-admin-origin-policy.test.mjs` with exact production Admin origin checks. This test update is committed but a new CI run has not yet been observed.
- Added `docs/operations/admin-auth-deployment-configuration.md` and `docs/handoffs/2026-11-22-admin-auth-domain-binding.md`.

### Remaining checks / gates

1. Verify browser calls from `https://flamechicadmin.vercel.app` succeed only with an authenticated Admin/Owner JWT; Website/Rider/unlisted browser origins receive no CORS allow-origin.
2. Verify the deployed function's configured environment by exercising the safe Staff Admin list endpoint with the existing Admin session. Do not create synthetic production accounts or send real invitations as a smoke test.
3. Complete invitation flow testing only with an approved test invitee; verify retry-finalize/idempotency and partial failure handling.
4. Admin Vercel project `prj_139YvQ8CHvwSXsZ2xrno5x55STfz` currently has verified domain `flamechicadmin.vercel.app`, SSO enabled for all_except_custom_domains, but zero deployments and no latest deployment. Do not claim Admin UI is live. A protected preview deployment still requires a separately reviewed deployment step.
5. Keep non-Staff Admin modules disabled; legacy direct REST CRUD/storage functions remain in the Admin JS and must not be enabled until replaced with secure APIs.

No Owner account, other staff accounts, production menu data, order intake or customer Website cutover was changed. Flame Chick remains in production-build phase, not live.
# CURRENT IMPLEMENTATION STATUS — 2026-11-22 (catalog validator fix applied and verified; pre-launch build)

## Latest stage — catalog publication validator fix

**Status: APPLIED AND VERIFIED**

- Intended production-build Supabase project: `adkrxfnawdiljhjaavnj` (Flame Chick Production, Mumbai `ap-south-1`, Free).
- Applied migration version: `20261122105821`, name `flame_chick_catalog_publication_validation_fixes_v1`.
- Repository file: `supabase/migrations/20261122105821_flame_chick_catalog_publication_validation_fixes_v1.sql`.
- Working branch: `work/production-source-audit`; `main` unchanged.
- Revised local migration-chain and recovery rehearsal: [GitHub Actions run 45015289131 — completed / success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45015289131).

### Applied function fingerprints and security

| Helper | Applied SHA-256 |
| --- | --- |
| `flame_chick_catalog_publication_validate(uuid)` | `f179cc3b15b1d6ad5b07b90587513001bed97b752b09b13ce2d9c946e88a7750` |
| `flame_chick_catalog_compile_snapshot(uuid,timestamptz)` | `1cee9543d131260f71573afc2f0a5a204422a59fa7f46ef0b24f4c2e277e3808` |

Both helpers remain postgres-owned, ACL `{postgres=X/postgres}`, SECURITY DEFINER, empty search_path, VOLATILE, non-strict, PARALLEL UNSAFE, non-leakproof, cost 100 and rows 0. No EXECUTE is granted to `anon`, `authenticated` or `service_role`.

### Behavior fixed and tested

1. Required deal groups (`min_units > 0`) require per-deal-variant option maps; optional groups may omit them.
2. Active collection fallback schedule IDs remain valid snapshot references even without active deals. Invalid/inactive referenced schedules block publication.
3. Unreferenced active schedule drafts do not block publication and are omitted from customer snapshots.
4. Inactive-deal schedule assignments are ignored/omitted; active-deal timezone mismatches still block publication.
5. Active deal assignments to inactive branches are rejected; those assignments and otherwise-unreferenced schedule sets are omitted.
6. Existing validation for active component groups with no eligible options remains intact.

### Recovery readiness

- Recovery SQL template: `ops/recovery-migrations/catalog-publication-validation-restore-v1.sql` (outside `supabase/migrations`, so routine pushes cannot auto-apply a reversal).
- Recovery fixture: `supabase/tests/catalog_publication_validation_recovery_v1.sql`.
- Runbook: `docs/architecture/catalog-validator-recovery-v1.md`.
- The revised CI run replays the full migration chain through the candidate, runs the candidate regression fixture, manually rehearses the recovery template and verifies the original function hashes/security metadata are restored. All steps and disposable stack cleanup passed.
- Recovery remains a separate forward-only migration: only create a new timestamped migration from the template if needed, after a fresh dry-run and separate explicit approval.

### Project invariants after apply

- Migration ledger: **24 entries**, latest `20261122105821_flame_chick_catalog_publication_validation_fixes_v1`.
- One restaurant and one branch.
- Zero categories, products, product variants, deals, schedule sets, publications and current-publication pointers.
- Zero QA fixture tenants.
- No menu data/publication, customer orders, Edge Functions, app deployments, Website cutover, Vercel aliases or DNS changes.
- Flame Chick is still in the production-build phase; the customer-facing system is not live.

## Staff Admin authorization boundary QA — implementation and live ACL audit

**State: disposable runtime role-boundary QA passed. Admin security gate still requires Edge Function/Auth configuration and app-level integration tests.**

Read-only inspection of intended production Supabase project `adkrxfnawdiljhjaavnj` confirmed:
- Active Flame Chick staff assignments: exactly one, the user's restaurant-wide `admin`; no Owner/Manager/Cashier/Rider identities exist yet.
- `user_profiles`, `user_roles`, `staff_role_audit`, `app_private.staff_invitation_requests`, and `app_private.staff_invitation_branch_targets` all have RLS enabled, postgres ownership, and no direct SELECT grants to anon/authenticated/service_role.
- `app_private` schema USAGE is granted to authenticated only; anon and service_role have no schema USAGE.
- Public Staff Admin wrapper is SECURITY INVOKER, postgres-owned, executable by authenticated only; private implementation is SECURITY DEFINER with empty search_path and authenticated-only execute. System invitation finalizer is service_role-only.
- Read-only function privilege scan found no anon or PUBLIC EXECUTE grants on functions in public or app_private.
- Staff tables are not members of Supabase Realtime publication.
- The Staff Admin command reads `auth.uid()` and accepts only an active restaurant-wide Admin/Owner. It does not trust role or actor values supplied in the JSON request body.

Added disposable CI fixture `supabase/tests/batch4_staff_admin_role_boundary.sql`. It creates five synthetic Auth identities in a transaction, bootstraps a temporary Admin, assigns Owner/Manager/Cashier/Rider through the real command, verifies Admin and Owner list access, verifies all three operational roles and missing JWT are denied, tests body-level role spoofing, and checks direct grants/RLS/Realtime exposure. It ends in ROLLBACK; no fixture identity or role is intended to persist.

Added `.github/workflows/qa-staff-admin-role-boundary.yml` to replay the full migration history on a disposable local Supabase stack, run the existing Batch 4 ACL/RLS assertions, run the new runtime role fixture, and verify all synthetic data is gone.

- Final passing CI run: [45028629608](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45028629608)
- Iterative test-only corrections: fixed workflow marker validation; seeded a deterministic QA tenant/branch because migrations are schema-only; omitted generated Auth column `confirmed_at` and corrected row arity; changed authenticated test phase to use transaction-local tenant IDs instead of direct private-table reads (which must remain denied).
- Final run `45028629608` completed successfully: full local migration replay, existing staff ACL/RLS baseline, Admin and Owner allow paths, Manager/Cashier/Rider deny paths including role-spoofing attempts, missing-JWT denial, direct table grant/RLS/Realtime structural checks, and post-rollback absence of synthetic Auth users, roles, audit rows, restaurant and branch all passed.
- The fixture and CI use only a disposable local Supabase stack and rollback-only transaction. No intended-production Supabase migration, Auth setting, Edge Function, Vercel deployment, secret or live data was changed. No Owner account was created.

No Production Supabase migration, Auth settings, Edge Function deployment, Vercel deployment, secret or live data was changed. No Owner account was created.

## Latest stage — Admin security readiness and Staff Admin origin hardening

**Code and CI: implemented; deployment configuration intentionally pending.**

- Supabase organization `Flamechic` is still Free; project `adkrxfnawdiljhjaavnj` remains `ACTIVE_HEALTHY`.
- Supabase confirms leaked-password screening via HaveIBeenPwned is available on Pro and above. No upgrade was made. The Admin invitation UI still requires at least 12 characters; use unique password-manager passwords. MFA remains a recommended next security control for Admin/Owner.
- New Vercel project `flame-chick-admin-production` has a verified default domain `flame-chick-admin-production.vercel.app`, but SSO protection applies to all except custom domains and no deployment exists. It is not a suitable public staff invitation destination.
- Legacy `flame-chick-admin.vercel.app` is a separate old project and is not used as the new Admin callback.
- Staff Admin Edge Function remains undeployed; no Auth URL settings, environment secrets, Vercel deployment, DNS, or aliases were changed.

### Staff Admin function changes

- Added `origin-policy.mjs` with strict exact-origin parsing. Rejects wildcard hosts, non-HTTPS production origins, paths, queries, fragments, embedded credentials and malformed values. HTTP is allowed only for explicitly listed loopback development origins.
- CORS reflects only an exact allowlisted browser origin; no wildcard or credentials header.
- Invitation redirect is accepted only when it is HTTPS, on an allowlisted origin, and exactly `/accept-invitation.html` with no query or fragment.
- Missing or malformed origin configuration fails closed with 503. Unlisted browser origins receive 403 without an allow-origin header.
- JWT gateway verification remains `verify_jwt=true`; database commands still use the caller's JWT and derive actor identity from `auth.uid()`. Service secret is still only used in the server-side `apikey` header for the service-only invitation finalizer.
- SQL role review confirmed the database trigger protects the last active Owner with `LAST_ACTIVE_OWNER_PROTECTED`. Admin and Owner remain distinct restaurant-wide roles; Manager, Cashier and Rider remain branch-scoped.

### Automated tests

- Added `tests/staff-admin-origin-policy.test.mjs` for exact origins, wildcard/path/query/fragment/credential rejection, safe invite callback, and CORS behavior.
- Added `tests/staff-admin-role-boundary.test.mjs` for JWT verification, `auth.uid()` actor derivation, Admin/Owner versus operational role scope, private command isolation and service-secret header handling.
- Expanded Edge Function hygiene checks and the Admin CI workflow to run these tests.
- Latest static CI: [run 45020282242 — success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45020282242).
- Edge Function Deno type check: [run 45020278858 — success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45020278858).

### Exact configuration after custom domain selection

Only after the chosen public custom Admin domain is attached and verified:
- Supabase Auth Site URL: `https://<custom-admin-domain>/`
- Auth redirect allowlist: exact `https://<custom-admin-domain>/accept-invitation.html` plus only separately approved local loopback URLs
- `FLAME_CHICK_STAFF_ADMIN_ALLOWED_ORIGINS=https://<custom-admin-domain>`
- `FLAME_CHICK_STAFF_INVITE_REDIRECT_URL=https://<custom-admin-domain>/accept-invitation.html`

Do not deploy Staff Admin or invite staff until the public callback is ready, exact origins and redirects are configured, and the server-only secret is stored securely.

## Remaining controlled work

1. Choose and attach the public custom Admin domain; then configure exact Auth Site URL/redirect allowlist and matching Staff Admin origins.
2. Decide whether to move to Supabase Pro if built-in leaked-password screening is required; do not upgrade without explicit approval.
3. Deploy and test Staff Admin Edge Function and protected Admin preview; keep non-Staff modules disabled until secure command APIs replace legacy direct REST operations.
4. Continue catalog/order/delivery command API and pricing/quote engine work. The public snapshot still has empty deliveryAreas/promotions stubs; do not cut over the Website until required DTO parts are implemented and version compatibility is resolved.
5. Keep real-menu seeding/publication, customer Website cutover, POS/Rider deployments and Vercel changes separately reviewed and approved.

## Admin identity bootstrap — completed and verified

- Supabase project: `adkrxfnawdiljhjaavnj` (Flame Chick Production, Mumbai `ap-south-1`, Free).
- Auth account: `itsfahadahmed1234@gmail.com`, Auth user ID `327528e6-ea13-4f18-bd44-f4a8c7ce636a`; email confirmed.
- `public.user_profiles`: active profile, display name `Admin`.
- `public.user_roles`: active restaurant-wide `admin` role for Flame Chick, `branch_id IS NULL`, assignment method `initial_bootstrap`.
- Trigger-generated `staff_role_audit` row verified; action `activated`, actor equals the Admin user.
- The separate Owner identity has NOT been created and must remain separate. Do not grant Owner to the Admin account.
- Main branch remains the initial branch. No Manager, Cashier or Rider identities have been created.

## Immediate Admin application readiness — not yet complete

- No Supabase Edge Functions are deployed. The Admin UI calls `flame-chick-staff-admin` during bootstrap, so the panel cannot yet complete its production login/context flow.
- The Staff Admin function source is present and `verify_jwt=true`; it still needs exact production origins, invitation redirect URL, server-only secret key configuration, deployment and role/negative-path tests.
- New Vercel project `flame-chick-admin-production` has not been deployed; SSO deployment protection is enabled. The legacy Admin app project must not be mistaken for the new production project.
- Admin catalog, orders, deals, delivery, media and settings modules remain disabled in the UI. This is intentional.
- Source audit confirms legacy direct REST CRUD/storage operations still exist in `apps/flame-chick-admin/app.js`. Do not enable those modules or grant direct table CRUD for compatibility. Replace them with secure domain command APIs first.
- No Vercel deployment, Auth redirect/origin change, Edge Function deployment or secret change was performed during the Admin bootstrap.

## Catalog publication validation fixes — applied and verified

The validator/compiler fix was reviewed against the exact pre-apply function source and security metadata, passed the revised disposable CI workflow, and was applied to the intended production-build Supabase project.

- Applied ledger version: `20261122105821`.
- Repository migration: `supabase/migrations/20261122105821_flame_chick_catalog_publication_validation_fixes_v1.sql`.
- Working branch: `work/production-source-audit`; no changes to `main`.
- CI run: [45015289131 — completed / success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45015289131).
- Post-apply read-only verification confirmed both expected function source hashes, postgres ownership, exact postgres-only ACL, SECURITY DEFINER, empty search_path, and no EXECUTE for anon/authenticated/service_role.
- Post-apply counts: one restaurant, one branch; zero categories, products, deals, schedule sets, publications and QA tenants.
- No menu data, publication, Edge Function, app deployment, Website cutover or Vercel configuration changed.

The behavior changes and the exact helper fingerprints are documented in the detailed follow-up at `docs/handoffs/2026-11-22-admin-bootstrap-catalog-validator-follow-up.md`. Recovery SQL remains outside the automatic migration folder and must be copied to a fresh timestamped migration only if separately approved.

## Current Supabase advisor findings

- Security advisor: no current high/critical findings. It reports INFO `rls_enabled_no_policy` for deny-by-default tables (expected: app roles intentionally have no direct table policies/grants) and WARN `auth_leaked_password_protection` because leaked-password protection is disabled. Enable this Auth setting before broad staff onboarding.
- Performance advisor: unused-index INFO notices are expected on the empty pre-launch database; do not drop indexes based on zero-traffic statistics.
- Health advisor returned no findings.
- No real menu, orders, publications, delivery areas or promotions have been seeded.

## Security hygiene follow-up

- A previously open legacy POS browser tab exposed a credential in its URL query string. Treat that credential as compromised: rotate it if it was valid, remove the URL from browser history/screenshots/logs where possible, and never put passwords in URLs. Do not assume it was the new Admin password.
- Never store service-role/secret keys in browser configuration or Vercel public environment variables.

## Next execution order

1. Configure Auth leaked-password protection and the exact Admin Site URL/redirect allowlist before broad staff onboarding.
2. Configure Supabase Auth leaked-password protection and the exact Site URL/redirect allowlist for the new Admin app domain.
3. Deploy and test the Staff Admin Edge Function only after its exact origin and server-only secret settings are ready; verify Admin login, context, invitation, retry/finalize, role assignment, and denial for non-Admin actors.
4. Deploy the Admin UI to a protected preview first, verify session handling and that all non-Staff modules stay disabled. Then separately review production access/protection.
5. Build secure catalog, order, delivery and media APIs before enabling any corresponding Admin modules.
6. Keep customer Website cutover, real menu seeding, production order intake and Owner/staff account creation behind their separate explicit approvals.

---

# CURRENT IMPLEMENTATION STATUS — 2026-11-22 (publication, rollback and legacy Website fallback)

## Hard release and rollback rule

Draft menu changes never update the customer menu. The new Website reads only the immutable publication selected by `catalog_current_publication`; no pointer means no customer menu. Admin preview is separate and must never be a public draft URL.

### Database migrations now applied
- `20261121155900_flame_chick_catalog_public_snapshot_read_v1`
- `20261122031027_flame_chick_catalog_publish_rollback_v1`

### Implemented publish/rollback database commands
- `public.flame_chick_catalog_publish(expected_revision, request_id)`: locks expected draft revision, validates full menu/deal graph, compiles deterministic schema V3, stores SHA-256 immutable publication and atomically changes current pointer.
- `public.flame_chick_catalog_rollback(target_publication_id, expected_revision, request_id, reason)`: Admin/Owner only; requires a 10–500 character reason; validates same-restaurant immutable target + SHA-256 and changes only current pointer. Draft content remains untouched.
- `public.flame_chick_catalog_publication_history(after_number, limit)`: bounded Admin/Owner metadata history, no snapshot body in Admin response.
- Publish/rollback include actor audit and idempotency records in the same transaction. Failed validation/transaction leaves old pointer unchanged.
- Private compile/validate helpers are postgres-owned SECURITY DEFINER with empty search_path; public wrappers are SECURITY INVOKER, authenticated-only, and actor authorization is active Admin/Owner. No direct table grants were added.
- Publication snapshots use schema V3 and fixed pricing engine identifier `flame-chick-pricing-v1`. Snapshot hash is lower-case SHA-256 of PostgreSQL canonical `jsonb::text` converted to UTF-8.
- Rollback-only full QA passed: publish v1, replay, edit/publish v2, invalid draft rejected with v2 still current, rollback v1, replay, verify v1 exact published snapshot and v2 immutable; invalid/newer draft remains unchanged. All fixtures were rolled back.

### Production is still empty — no real menu seeded
Verified counts after tests: zero restaurants, categories, products, deals, draft states, publications, current pointers, catalog audit rows and idempotency rows. Published-read returns `published=false` and NULL snapshot. No new live menu has been published.

### Published-only read and Edge Function
- `public.flame_chick_catalog_public_read(text)` is postgres-owned SECURITY DEFINER with empty search_path, executable only by `service_role`. Anon/authenticated cannot execute it; service_role has no direct SELECT on publication tables.
- `supabase/functions/flame-chick-catalog/index.ts` now calls only this RPC, passes through the immutable snapshot and advertises the active snapshot schema version. Static checks passed.
- Supabase currently lists zero deployed Edge Functions. Do not deploy this source to a customer-facing project until V3 Website client and quote/checkout integration are ready.

### Important V3 and checkout blockers
- Current Website catalog consumer validates schema V2; publication compiler emits V3. Do not point the V2 client to a V3 response or weaken the version check.
- Existing schema does not yet include `restaurant_settings`, `delivery_areas` or promotions; current V3 snapshot explicitly uses empty deliveryAreas/promotions arrays and only the restaurant-name/currency/timezone settings. Implement those domains and checkout configuration before switching the customer website.
- Runtime schedule evaluation, V3 Website menu renderer, deal quote calculation in order flow, branch-specific runtime effective availability, and complete end-to-end checkout-to-POS tests remain pending.
- Existing Admin catalog modules stay disabled and direct browser REST writes remain prohibited.

## Verified legacy Website emergency rollback target

The existing public Website remains untouched and live:
- Domain: `https://flame-chick.vercel.app`
- Legacy Vercel project: `flamechicks` (`prj_ldHcRFVX0kadzR8jxVJz7pO1vPz5`)
- Known-good production deployment: `dpl_4MepX2o8ysrqsnHp7H6H7mVqznGP`
- Commit: `6ac16abf9195926a5cc7ac153fbd94d0b29c22a2`
- Source: legacy repo `befahad1234-cmyk/-hfp-supabase-PROJECT_HANDOFFS`, ref `feature/flame-chick-wa-storefront`
- Vercel confirms `flame-chick.vercel.app` is assigned to this READY production deployment; live fetch returned HTTP 200 on 2026-11-22.
- New project `flame-chick-website-production` (`prj_jwin4eFY0BXIgZUgcZGAuntybqkI`) has no deployments or custom domain.

Emergency rollback after a future Website cutover: use Vercel `assign_alias` with the old deployment ID above and alias `flame-chick.vercel.app`, team `team_lrFy9ILYEz9umsBy98GCyQjI`. Then verify the alias map and live HTTP 200. This action has not been performed. Database rollback to a previous catalog publication is separate; until at least two DB publications exist, the verified legacy Vercel deployment is the first-release fallback. Before the first customer cutover, recommended baseline sequence is to import the exact legacy menu from `befahad1234-cmyk/-hfp-supabase-PROJECT_HANDOFFS` commit `6ac16abf9195926a5cc7ac153fbd94d0b29c22a2`, review it and publish as database publication #1; publish the upcoming menu as #2. The old-menu source and no-seed-yet status are recorded in `docs/handoffs/2026-11-22-legacy-live-menu-baseline-preservation.md`.

Detailed runbook: `docs/architecture/website-release-cutover-rollback-v1.md`.
Detailed implementation/QA: `docs/handoffs/2026-11-22-catalog-publish-rollback-implementation.md`.
Draft/live invariants: `docs/architecture/draft-vs-published-catalog-separation.md`.

## Release sequence still required
1. Implement a V3 Website consumer and deal-variant rendering; V2 consumer remains unchanged until adapter passes.
2. Implement delivery areas/settings, server-side schedule evaluation, and order/quote pricing over the same published snapshot.
3. Complete golden/concurrency/idempotency/stale-revision tests and end-to-end customer checkout → POS tests.
4. Deploy Edge Function + Website only to preview first. Keep `flame-chick.vercel.app` on the old deployment during testing.
5. Record the new deployment ID; only with explicit owner approval assign the customer alias to it.
6. If critical checks fail, assign the alias back to the verified old deployment above; database pointer rollback remains separately available.

No Website alias move, Edge Function deployment, Vercel production deployment or real-menu seed was performed by this stage.

---

# CURRENT IMPLEMENTATION STATUS — 2026-11-21 (latest; draft/live menu isolation enforced)

## Hard rule: draft catalog can never become the live website menu by accident

The editable catalog and the customer-visible catalog are separate data paths:
- Admin/Owner authoring commands mutate only mutable draft tables and increment `catalog_draft_state.revision`.
- The website read path returns only the immutable row selected by `catalog_current_publication`.
- A missing pointer returns `published=false` with a NULL snapshot. The website Edge Function converts this to `CATALOG_NOT_PUBLISHED` (HTTP 404); it never reconstructs a response from draft tables.
- Publication history has database triggers that reject UPDATE, DELETE and TRUNCATE. A new menu must create a new publication version; it must not edit an old snapshot.
- Public reads verify that the snapshot schema version and SHA-256 match publication metadata. A mismatch fails closed.
- Only `service_role` can execute the public-read RPC. It cannot directly SELECT the publication or current-pointer tables. `anon` and `authenticated` cannot execute the RPC.
- The catalog Edge Function source now calls only `public.flame_chick_catalog_public_read(text)` and does not query mutable catalog tables. It remains undeployed; Supabase reports zero deployed Edge Functions.
- Current Production state: zero catalog publication rows, zero current-publication pointers and zero draft-state rows. Thus the new read path serves no menu until a first successful publication.

### Applied publication-read migration
- `20261121155900_flame_chick_catalog_public_snapshot_read_v1`
- Guarded workflow: https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/44922905879
- Edge Function static checks: https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/44922820111

### Publish and website-switch rules — mandatory next stage
1. Build a full catalog compiler/validator. It must validate products, variants, modifiers, deals, price completeness, component selection ranges, variant-option maps, schedule windows, timezones and branch availability before publication.
2. In one database transaction, lock the restaurant's draft revision, compile the snapshot at that exact revision, compute SHA-256 of PostgreSQL `snapshot::text` encoded as UTF-8, insert a new immutable `catalog_publications` row and atomically switch `catalog_current_publication`. If any step fails, the previous pointer remains untouched.
3. Reject a publish attempt if the draft revision changed during compilation or if any validation fails. Never publish a partial snapshot.
4. Rollback changes only the current pointer to a previously validated immutable publication; it never edits publication history.
5. Test that edits made after publication do not change the currently served snapshot, a failed publish leaves the old pointer intact, and rollback restores the previous snapshot exactly.
6. Keep the existing live Website data source untouched until the snapshot compiler, publish/rollback commands, golden tests and public Edge Function integration all pass. Website switching is a separately verified release action—not a side effect of saving a draft.
7. Keep Admin draft reads private. Do not expose a preview URL or public query parameter that reads arbitrary draft revisions. Any future Admin preview must be authenticated and separate from the customer catalog endpoint.
8. Cache keys must include publication identity/hash (and, when branch overlays are added, the branch availability revision). A cache must never be keyed only by restaurant slug.

### Rollback-only QA already passed
- No pointer for an active restaurant returned `published=false`, with a NULL snapshot.
- A valid temporary immutable publication returned the exact stored snapshot and verified checksum.
- Incrementing the draft revision after publication left the live snapshot and publication identity unchanged.
- Attempts to update publication history were rejected by the existing immutability trigger.
- All test fixtures were rolled back. No real menu, live pointer or publication row was created.

### Current production website status
The new Supabase catalog Edge Function is not deployed, and no Vercel/Website switch was made by this work. Therefore the existing running website remains on its previous data source until the separate, tested cutover. Draft records in the new catalog cannot flow to it.

---

# CURRENT IMPLEMENTATION STATUS — 2026-11-21 (latest; deal builder commands applied)

## Deal-builder schema, commands and FK indexes now applied

Working branch: `work/production-source-audit`
Supabase project: `adkrxfnawdiljhjaavnj` (Mumbai, Free plan)

### Applied migrations
- `20261121152231_flame_chick_deal_builder_schema_v1`
- `20261121153223_flame_chick_deal_commands_v1`
- `20261121154711_flame_chick_deal_builder_fk_indexes`

The deal command migration is recorded in the remote ledger and all public/private function signatures and grants were checked in Production. The four missing child-side composite FK indexes identified by the Performance Advisor are now applied.

### New deal data model
- `deal_variants`: separate purchasable variants (e.g. Regular/Family) per deal with `FIXED_BUNDLE` or `BASE_PLUS_SELECTED_ITEMS`, optional draft `base_price`, label and active/sort fields.
- `deal_variant_component_options`: explicit per-deal-variant allow-list of component options, with `INCLUDED`, `SURCHARGE`, or `STANDALONE` treatment, per-option surcharge and variant-level quantity cap. No mapping means that choice is not allowed for that deal variant.
- Existing `deals.bundle_price` and old `deal_component_options.pricing_treatment/unit_surcharge/max_quantity_per_deal` are retained for compatibility, but the new command layer does not use them as the pricing source. The new variant and variant-option mapping rows are canonical.
- A FIXED_BUNDLE deal variant cannot use STANDALONE treatment. BASE_PLUS_SELECTED_ITEMS supports standalone product-variant price, explicit surcharge, or included choice.
- Variant option quantity caps cannot exceed their component group's maximum or repeat policy.
- Existing exact menu `product_variant_id` references are enforced by composite FKs; component options cannot point to a different restaurant/deal/product combination.

### Schedule and branch behavior
- `catalog_schedule_sets.timezone` is now required, backfilled from restaurant timezone for any existing rows, and validated as an IANA timezone.
- Weekly windows support overnight ranges (e.g. 20:00–02:00), optional effective dates, and all-day windows; one-off windows use timestamptz and command inputs must include an explicit UTC offset.
- Windows are patched by ID and removed only through an explicit `remove_window_ids` list.
- Deal schedule assignment precedence is branch-specific deal assignment, then deal-wide assignment, then collection fallback. Inactive assignments fall back to the next applicable scope.
- Branch-specific assignments require schedule timezone to match branch timezone (falling back to restaurant timezone). Global deal assignments require restaurant timezone.
- Branch deal availability remains a separate override from time scheduling; it does not replace the schedule evaluator.
- No cron job or Realtime subscription was added for schedule evaluation.

### New public database command/read wrappers
- `public.flame_chick_catalog_deal_collection_read(uuid,integer)`
- `public.flame_chick_catalog_deal_collection_upsert(jsonb,bigint,uuid)`
- `public.flame_chick_catalog_deal_list_read(uuid,uuid,integer)`
- `public.flame_chick_catalog_deal_detail_read(uuid)`
- `public.flame_chick_catalog_deal_upsert(jsonb,bigint,uuid)`
- `public.flame_chick_catalog_deal_components_upsert(jsonb,bigint,uuid)`
- `public.flame_chick_catalog_deal_variant_options_upsert(jsonb,bigint,uuid)`
- `public.flame_chick_catalog_schedule_set_read(uuid,integer)`
- `public.flame_chick_catalog_schedule_detail_read(uuid)`
- `public.flame_chick_catalog_schedule_set_upsert(jsonb,bigint,uuid)`
- `public.flame_chick_catalog_deal_schedule_assignment_upsert(jsonb,bigint,uuid)`
- `public.flame_chick_catalog_deal_branch_availability_upsert(jsonb,bigint,uuid)`

All public wrappers are SECURITY INVOKER with empty search_path and EXECUTE for authenticated only. Private command/read internals are postgres-owned SECURITY DEFINER with empty search_path. Shared command helpers centralize actor resolution, per-restaurant revision lock, SHA-256 idempotency replay and same-transaction append-only audit. Actor scope is still active restaurant-wide Admin/Owner only.

### Performance indexes added after Advisor review
- `deal_schedule_assignments_branch_fk_idx(branch_id,restaurant_id)`
- `deal_schedule_assignments_deal_fk_idx(deal_id,restaurant_id)`
- `deal_variant_component_options_variant_fk_idx(deal_variant_id,deal_id,restaurant_id)`
- `deal_variants_deal_fk_idx(deal_id,restaurant_id)`

Additional deal and schedule keyset-read indexes:
- `deals_restaurant_collection_id_idx(restaurant_id,collection_id,id)`
- `catalog_schedule_sets_restaurant_id_id_idx(restaurant_id,id)`

### QA completed — every fixture rolled back
- Executed the schema and command migrations inside rollback-only transactions before application.
- Authenticated Admin created a deal collection, menu product, Regular/Large product variants, weekly overnight and one-off schedule windows, a Regular FIXED_BUNDLE variant and Family BASE_PLUS_SELECTED_ITEMS variant.
- Created component groups with the same exact variant reused in separate groups; same-variant use is only deduplicated within one group.
- Mapped Regular to INCLUDED/SURCHARGE and Family to STANDALONE/SURCHARGE.
- Verified FIXED_BUNDLE cannot use STANDALONE.
- Verified same-request/same-payload replay and changed-payload request-ID reuse rejection.
- Verified explicit schedule window removal.
- Verified a branch schedule update with omitted branch_id preserves its existing branch scope.
- Verified branch/global schedule timezone mismatch rejection and valid Asia/Karachi matching.
- Verified component variant quantity caps cannot exceed the component-group repeat/quantity rules.
- Verified bounded collection/deal/schedule list reads and one-deal/schedule detail reads.
- Verified direct deal table read denied and authenticated Cashier role cannot execute catalog authoring commands.
- Temporary Admin/Cashier/Auth, restaurant, branch, categories, product, deal and schedule fixtures were all rolled back.

Post-test Production counts are zero for menu/deal/staff test rows, catalog draft states, catalog audit rows and idempotency rows. No actual menu records or staff users were seeded.

### Live Advisor state
- Security Advisor: 33 INFO `rls_enabled_no_policy` notices. These are intentional deny-by-default tables; do not create broad RLS policies to clear the notices.
- Performance Advisor: 43 INFO unused-index notices remain because this is an empty pre-launch project. The Advisor no longer reports unindexed deal-builder FKs after the four FK indexes above. Do not drop the other query/FK indexes based on zero-workload counters.

### Still not implemented / not enabled
- Publication compiler and validation for deals, variants, modifiers, base prices, missing required choices, exact eligible options, product/variant active/priced state, schedules and branch overrides.
- Runtime schedule evaluator and quote/pricing integration using an immutable published snapshot.
- Golden deal-pricing tests covering fixed bundle, base-plus-selected choices, component quantities, modifiers, promotions and refund allocations.
- Catalog Edge Function router and service-side payload/rate limits.
- Admin UI integration; direct REST writes and catalog Admin modules remain disabled.
- Edge Function not deployed; no order/checkout pricing uses the new deal model yet.
- Explicit Owner positive and Manager/Rider role matrix tests remain outstanding; the shared actor resolver only returns active restaurant-wide Admin/Owner roles.
- GST remains deferred.

### Next implementation stage
Build the publication compiler and exhaustive static validation against the full menu/deal graph. It should reject incomplete published deal variants, invalid selection bounds, unavailable/non-menu product variants, missing prices where required, treatment/mode mismatches, missing allowed option maps, quantity-cap conflicts, and invalid schedule/branch timezone or date-window configuration. Compile a deterministic immutable snapshot with version/checksum and atomic current-publication pointer. Keep public menu reads on published snapshot only. Only after quote/publication tests pass should the single catalog Edge Function router and Admin UI be enabled.

---

# CURRENT IMPLEMENTATION STATUS — 2026-11-21 (latest)

## Modifier command layer applied and authenticated QA passed

Working branch: `work/production-source-audit`
Supabase project: `adkrxfnawdiljhjaavnj` (Mumbai, Free plan)

Latest catalog command migrations applied:
- `20261121133607_flame_chick_catalog_commands_v1`
- `20261121140000_flame_chick_catalog_commands_v1_qa_fixes`
- `20261121144209_flame_chick_catalog_product_commands_v1`
- `20261121145500_flame_chick_catalog_product_commands_v1_qa_fixes`
- `20261121150452_flame_chick_catalog_modifier_commands_v1`

Modifier migration workflow:
https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/44917875677

### Available modifier database commands
- `public.flame_chick_catalog_modifier_draft_read(uuid,integer)`
- `public.flame_chick_catalog_modifier_assignment_draft_read(uuid)`
- `public.flame_chick_catalog_modifier_group_upsert(jsonb,bigint,uuid)`
- `public.flame_chick_catalog_modifier_assignment_upsert(jsonb,bigint,uuid)`

These are authenticated SECURITY INVOKER wrappers. Private internals are postgres-owned SECURITY DEFINER with empty search_path. Actor scope is derived from `auth.uid()` and active restaurant-wide Admin/Owner membership. No direct application-role table CRUD/read has been granted.

### Modifier command design
- Group + options are one atomic aggregate; product assignment + exact-variant price rules are a second aggregate.
- Supports FREE, FIXED and BY_SIZE modifier pricing.
- Selection mode and min/max are validated against existing constraints.
- Exact `product_variant_id` is used for BY_SIZE pricing; no text size-key mapping.
- FREE/FIXED rules are rejected; BY_SIZE rules must reference a modifier in the exact group and variant on the assigned product.
- A BY_SIZE option cannot switch pricing mode while exact price rows exist. Admin must explicitly remove the rows first.
- Patch semantics preserve omitted modifier options and omitted price rules; archive options with `is_active=false`, explicitly remove price rules using `remove_price_rules`.
- Draft can be incomplete; publish/quote validation later must reject missing required choice/rule paths.
- Product assignment reader uses set-based aggregates for options and exact-variant price rows.
- New index `modifier_groups_restaurant_id_id_idx(restaurant_id,id)` supports the tenant-scoped keyset group page.

### Modifier QA
Authenticated transaction QA passed for category/product prerequisites, group and options creation with FREE/FIXED/BY_SIZE, exact Regular/Large variant price rules, idempotent assignment replay, set-based product assignment read, blocking BY_SIZE mode change while old prices exist, explicit removal and subsequent mode transition, modifier draft read and direct table read denial.

A test revealed the first rule-removal validation ran before restaurant actor resolution. Fixed before applying migration; then the full suite passed. All temporary fixtures were in explicit transactions and rolled back. Independently verified zero temporary users, restaurant rows, categories, products, variants, modifier groups/options/assignments/rules, audit rows and idempotency rows.

### Live security / performance verification
- New internal functions are postgres-owned SECURITY DEFINER with empty search_path.
- Public wrappers are SECURITY INVOKER, authenticated EXECUTE only; anon and service_role denied.
- Authenticated has no direct modifier table reads/writes and no idempotency ledger read.
- Security Advisor: 30 INFO RLS-enabled/no-policy findings (intentional deny-by-default; do not add broad policies).
- Performance Advisor: 47 INFO unused-index findings; expected for empty pre-launch tables. Do not drop supporting FK/query indexes before representative workload.

### Next implementation phase
Implement deal collections/deals/component groups/eligible exact product variant commands, using V1 pricing treatments INCLUDED, SURCHARGE and STANDALONE. Then implement comprehensive publication compiler validation (including modifier group selection bounds, active options, assignment and BY_SIZE exact rule completeness), then the single catalog Edge Function router and Admin UI integration. Keep Admin direct REST writes and catalog UI disabled until fully tested.

No Edge Function has been deployed. No menu or staff data seeded.

## Mandatory SQL standard
Follow `docs/standards/sql-engineering-long-term-reliability.md` for all future migrations and functions: database-enforced invariants, atomic transactions, idempotency, revision checks, same-transaction audit, minimal grants, empty search_path for SECURITY DEFINER, bounded reads, justified indexes and append-only migrations.

---

# CURRENT IMPLEMENTATION STATUS — 2026-11-21 (latest; supersedes older status below)

## Product/variant authoring command layer applied and tested

Working branch: `work/production-source-audit`
Supabase project: `adkrxfnawdiljhjaavnj` (Mumbai, Free plan)

Latest applied catalog migrations:
- `20261121125542_flame_chick_menu_v1_catalog`
- `20261121133607_flame_chick_catalog_commands_v1`
- `20261121140000_flame_chick_catalog_commands_v1_qa_fixes`
- `20261121144209_flame_chick_catalog_product_commands_v1`
- `20261121145500_flame_chick_catalog_product_commands_v1_qa_fixes`

Successful application workflows:
- Product/variant commands: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/44915515192
- Product command forward QA correction: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/44915684114

### Available catalog database commands now
- `public.flame_chick_catalog_draft_read(text,uuid,integer)`
- `public.flame_chick_catalog_category_upsert(jsonb,bigint,uuid)`
- `public.flame_chick_catalog_subcategory_upsert(jsonb,bigint,uuid)`
- `public.flame_chick_catalog_product_draft_read(uuid,integer)`
- `public.flame_chick_catalog_product_upsert(jsonb,bigint,uuid)`

These are authenticated SECURITY INVOKER wrappers. Internal command/read functions are postgres-owned SECURITY DEFINER with empty search_path. Admin/Owner authority is derived from `auth.uid()` and active restaurant-wide membership. No application role has direct catalog table CRUD or idempotency-ledger table access.

### Product/variant semantics
- One atomic product + supplied variant upsert command; strict allowlisted bounded payload.
- Same-restaurant menu category and matching optional subcategory validation.
- Existing variant upserts by same-product variant ID or normalized size_key.
- Omitted variant arrays leave all variants unchanged; supplied arrays patch only the listed variants. No silent deletion. Set is_active=false to archive explicitly.
- Supports standard, portion, flavour, pack and volume variant kinds.
- Pack requires quantity and unit; non-pack rejects pack metadata.
- NULL price = unpriced/TBD; numeric zero = explicit zero. Uses NUMERIC(12,2) semantics.
- Image/storage metadata is intentionally not in the command yet; separate secure storage-aware command required.

### Authenticated transaction QA passed
Temporary test auth user, restaurant, profile and Admin role were created only inside explicit transactions and rolled back. Tests passed for category creation, product + variants creation, zero vs NULL price, same-request replay, changed-payload idempotency-key rejection, null variants rejection, duplicate variant ID rejection, stale revision conflict, bounded draft read, partial variant patch preserving omitted variants, no duplicate revision on replay, direct table-write denial and direct product_variant SELECT denial.

Independent post-test counts: zero temporary Auth users, restaurants, categories, subcategories, products, variants, draft states, catalog audit rows or idempotency rows.

Unauthenticated command/draft-read tests also reject with `CATALOG_ADMIN_FORBIDDEN`.

### Advisor results
- Security Advisor: 30 INFO RLS-enabled/no-policy findings. These are intentional deny-by-default controls; do not create broad policies to clear the INFO notices.
- Performance Advisor: 52 INFO unused-index findings. Expected before business data/workload exists; do not drop indexes based on empty-project usage counters.

### Not yet ready for Admin or deployment
- Owner positive and Manager/Cashier/Rider explicit denial tests remain to be added.
- Modifier group/assignment/exact variant price-rule authoring commands remain.
- Deal, component group and deal choice commands remain.
- Image upload metadata command remains.
- Publication compiler, publish and rollback commands remain.
- Edge Function router not yet deployed; Admin catalog direct REST writes not yet replaced; catalog UI must remain disabled.
- No menu, restaurant, branch, staff or catalog rows have been seeded.

### Next work
Implement modifier group/option/assignment and exact `product_variant_id` price-rule commands. Then implement deal/component commands and full publication validation. Build the catalog Edge Function router and Admin integration only after those commands and role tests are complete. Keep the existing project/branch/Free plan; no additional Supabase project or paid upgrade.

## SQL reliability standard remains mandatory
See `docs/standards/sql-engineering-long-term-reliability.md`. Preserve atomic commands, exact actor authorization, idempotency, revision checks, same-transaction audit, append-only migrations, bounded reads, least-privilege grants and Free-tier-aware query patterns.

---

# CRITICAL CURRENT STATUS — 2026-11-21 (read before continuing)

## Verified GitHub repository identity

The connected private repository is `itsfahadahmed1234-creator/flame-chick-platform` (note the exact owner spelling, including `ahmed`). Earlier 404s were caused by using the wrong owner slug; subsequent repository and branch reads now succeed.

## Guarded migration-ledger repair workflow prepared (2026-11-21)

A GitHub Actions workflow was committed at `.github/workflows/repair-flame-chick-catalog-ledger.yml` on the working branch. It is restricted to `work/production-source-audit` and one dedicated trigger file, targets only Production project `adkrxfnawdiljhjaavnj`, pins Supabase CLI v3.2.0, verifies the exact checked-in migration file, inspects the remote migration list, repairs only version `20261121061000` as applied, then lists migrations again. It does not execute migration SQL or run `db push`.

The workflow requires two GitHub Actions repository secrets: `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD`. GitHub connector tooling cannot inspect or create repository secrets, and the container has no existing CLI or credentials. The one-time trigger is therefore intentionally withheld until the owner adds those two secrets. Do not store credentials in repository files or share them in chat.

Supabase CLI v3 changed database commands to default local; the workflow explicitly uses `--remote=<project-ref>` and `--yes` per current v3 documentation. The correct pinned stable release selected is v3.2.0. Official docs: https://supabase.com/docs/guides/local-development/cli/migrating-to-v3 and https://supabase.com/docs/reference/cli/supabase-migration-repair.

## Latest guarded repair workflow result — blocked by missing secrets

The one-time trigger file `ops/triggers/repair-catalog-ledger.txt` was committed on the working branch. GitHub Actions run **44890673291** executed the workflow and stopped at the first credential pre-check because both `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` were empty. The Supabase CLI was not installed or run; no database connection was made; the repair step was skipped. Production migration ledger therefore remains at the same ten versions and catalog version `20261121061000` is still not recorded.

Required owner action: add repository Actions secrets named exactly `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` at https://github.com/itsfahadahmed1234-creator/flame-chick-platform/settings/secrets/actions . Use a Supabase Personal Access Token for the first and the existing database password for the second. Do not paste either value in chat or commit them to the repository. After both secrets exist, retrigger by updating `ops/triggers/repair-catalog-ledger.txt`; verify GitHub Actions and the Supabase migration list before proceeding to the FK-index migration.

## Catalog foundation and FK-index migrations reconciled in Production

Both catalog migrations are now correctly represented in the Production migration ledger:
- `20261121061000_flame_chick_catalog_authoring_foundation`
- `20261121062000_flame_chick_catalog_fk_indexes`

The first migration's SQL had already been applied before its ledger record was repaired using the official Supabase CLI v3 workflow. The repair changed migration history only; it did not rerun DDL.

The FK-index migration was then applied through the official Supabase CLI v3 `db push` workflow after a dry-run confirmed that `20261121062000_flame_chick_catalog_fk_indexes.sql` was the only pending migration. The workflow uses explicit `--remote=<project-ref>`, pinned CLI v3.2.0, the repository Actions secrets, and a non-interactive `--yes` confirmation after the dry-run gate.

GitHub Actions run [44892500555](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/44892500555) completed successfully. Independent Supabase verification confirms migration versions `20261121061000` and `20261121062000` are recorded, all 15 expected indexes exist in `public`, and all 15 are owned by `postgres`. No catalog business rows were inserted. The index migration did not alter RLS, policies, grants or Realtime publication.

Next: build secure Admin/Owner catalog command APIs, immutable published catalog snapshots, audit/revision controls, and migrate Admin UI away from direct table writes. Keep public catalog reads separate from authenticated writes. Do not seed live menu data until the catalog UI and command validation are ready.

## Catalog foundation: applied in Production, migration ledger pending

Production project `adkrxfnawdiljhjaavnj` (Mumbai, PostgreSQL 17.12, Free plan) currently contains the catalog authoring foundation. The migration DDL was executed directly as `postgres` on 2026-11-21 and committed to Git as `supabase/migrations/20261121061000_flame_chick_catalog_authoring_foundation.sql`. This direct application bypassed the Supabase migration tracker. The actual Supabase migration ledger still contains only the previous ten applied versions and does NOT contain `20261121061000`.

**Never rerun the catalog foundation DDL against the current Production project.** Its preflight deliberately rejects existing catalog relations.

The supported one-time reconciliation is the official Supabase CLI command from a linked project, after reviewing local/remote version lists and confirming schema parity:

```bash
supabase migration repair 20261121061000 --status applied
supabase migration list
```

The repair command updates migration history only; it does not rerun the SQL. Do not manually edit `supabase_migrations.schema_migrations`. This chat's connected Supabase tools do not expose the CLI repair command and the container has no Supabase CLI/login context, so the ledger repair is still **pending**. Do not run `supabase db push` until repair and list reconciliation are complete.

## Live catalog state verified

Eleven public tables exist, owned by `postgres`, RLS enabled, with zero policies, no direct table grants to `anon`, `authenticated` or `service_role`, no Realtime publication entries, and zero rows:
`categories`, `subcategories`, `products`, `product_variants`, `modifier_groups`, `modifiers`, `modifier_group_assignments`, `modifier_price_rules`, `drink_options`, `branch_product_availability`, `branch_variant_availability`.

No rows exist in restaurants, branches or catalog tables. No menu, prices, product, branch or restaurant data was seeded.

The only intended private schema USAGE grant for an application role is `authenticated` on `app_private`, required by Batch 4's Staff Admin invoker wrapper. `anon` and `service_role` do not have `app_private` USAGE. Catalog trigger function `app_private.flame_chick_catalog_touch_updated_at()` is invoker-security, owned by postgres, fixed search_path `pg_catalog`, and has direct EXECUTE revoked from application roles.

## Catalog QA and advisor results

Disposable behavioral QA passed in a separate explicit transaction and rolled back. It checked:
- NULL variant price remains distinct from explicit zero.
- Product cannot reference a deal category.
- Cross-restaurant category/subcategory and branch/product/variant references are rejected.
- Size-based modifier price rules require a corresponding real variant and modifier-group assignment.
- Invalid selection-mode bounds and inconsistent FREE/fixed-price settings are rejected.
- Negative product prices and invalid drink volumes are rejected.
- All temporary QA rows were rolled back; independent follow-up count queries confirmed zero rows.

Security Advisor: 18 INFO findings, all `rls_enabled_no_policy`; this matches the deliberate deny-by-default setup across new and earlier foundation tables. Do not add permissive policies just to silence the information-only lint.
Performance Advisor: 15 INFO findings for catalog child-side foreign keys missing covering indexes, plus 17 INFO unused-index findings (expected on an empty project; do not prune before usage exists).
Health Advisor: zero findings.

## Next staged migration

`supabase/migrations/20261121062000_flame_chick_catalog_fk_indexes.sql` is committed to `work/production-source-audit`. It creates the 15 targeted FK covering indexes reported by Performance Advisor, without changing privileges, policies, RLS or rows. It is **staged only and NOT applied**. Apply it only after migration version 20261121061000 is repaired/recorded and the migration list is aligned.

## Catalog implementation still pending

- The Admin app still has direct PostgREST catalog CRUD; do not enable it against zero-grant tables.
- Public catalog Edge Function still reads mutable base tables and has not been adapted to immutable publication snapshots, explicit category_kind, branch overlays or product-scoped modifier price rules.
- Still needed: Admin/Owner-only atomic draft commands, append-only actor audit, draft revision concurrency, media validation/publication, immutable catalog publication snapshot/checksum/current pointer, publish validation, rollback, and matching Admin UI/DTO changes.
- Deals/deal components/curated deal choice groups and deal schedules remain deferred to a separate reconciled design slice.
- GST/tax remains deferred.

## Important working constraints

- Continue on `work/production-source-audit`; do not touch main or existing older projects.
- Run database migrations as `current_user = postgres` and `session_user = postgres`, never `supabase_admin`.
- No Supabase database branches, no paid upgrades, and no direct editing of internal migration ledger tables.
- Keep all application catalog tables deny-by-default until reviewed server commands and public immutable snapshot read path are implemented.
- Read this section and `docs/handoffs/2026-11-21-catalog-foundation-reconciliation.md` before resuming.

---


## 2026-11-21 — Catalog/API source reconciliation prepared

**Source commit:** `3f657ec491847ac91eade96fa78d4a834695aeb8` (catalog contract reconciliation); Edge Function source commit `eae8ac03c88ef0fec2ad6660cd3e5951a2389a44`.

Completed:
- Renamed the remaining HFP-prefixed order/delivery RPC names and error/comment strings in Edge Function source to `flame_chick_*` names.
- Updated `flame-chick-catalog` to prefer the current `SUPABASE_SECRET_KEYS` environment map, with `SUPABASE_SECRET_KEY` and legacy `SUPABASE_SERVICE_ROLE_KEY` fallback.
- Updated the database/application contract map to the new function names and explicitly distinguished implemented Staff Admin RPCs from order/delivery/dashboard RPCs that still need SQL implementations.
- Removed retired storefront brand references from the source consistency audit.
- Updated menu design decision status to reflect owner-approved curated deal choices, explicit surcharges, Admin/Owner publish authority, shared base catalog/prices and branch availability overlays.
- Added `docs/architecture/catalog-authoring-v1-reconciliation.md` defining a source-compatible base catalog schema scope and security requirements.

Important: RPC renaming is not implementation. The order, website rate-limit and delivery RPCs are not present in the applied migrations; related APIs must not be deployed/enabled until those SQL commands are implemented and tested. The catalog Edge Function is still read-only and not deployed.

No Production schema or data changes were made. The next database work is to prepare the catalog authoring migration and authenticated draft-command API; apply only after separate review/approval. Keep GST deferred and the full Website security audit as a later stop-gate.

---


## 2026-11-21 — Flame Chick-only runtime source cleanup

**Source commits:** `b7fb2bb38cb37a395a93810864f85a9ae5d925c3`, `45d279f35d59be90f5238ed4095a9a3d8e6983f7`, `4c07607e712e1ebdbb374444086d5e1096f072c5`, `c66dc7656756189b47b7728e913c6012bf7415a3`, `dfc034d3944fd552bc66216e7897a259645ae431`, `6b591f1fe3bfb5c5c9f762231ec6a3843799cee3`, `d6f6182c2c16b12bf7860f391d71ca73c2cfd56c`, `173b7f26593bc75d1baac1b73f2a6071f3b5486b`.

Completed source hygiene:
- Removed the inactive `apps/flame-chick-website/js/app.js` file. It was not referenced by the active storefront entrypoint and contained historical HFP/Pizza Bite settings and staging URLs.
- Rewrote the Website README without references to the retired storefront implementation.
- Rebranded active website module globals and callbacks to Flame Chick names; replaced old language/cart/fulfilment storage keys with Flame Chick keys; changed order reference prefix to `FC-`; updated visible brand copy and removed the legacy Waisa location claim.
- Replaced Admin-generated legacy `PB*` IDs with Flame Chick prefixes (`FC-PROD`, `FC-VAR`, `FC-CAT`, `FC-SUB`, `FC-DEAL`, `FC-SLIDE`).
- Renamed local POS/Admin/Rider HFP-prefixed identifiers to Flame Chick names; Rider Realtime channel now uses `flame-chick-rider-ops-`.
- Verified the active Admin, Website, POS and Rider runtime files contain no Pizza Bite branding or HFP identifiers (base64 image data is excluded from semantic checks).

Static CI results:
- [Admin static checks passed](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/44881645889).
- [Website static checks passed](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/44881563119).
- [POS and Rider static checks passed](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/44881805138).

Important compatibility note: the source rename of `flame_chick_admin_dashboard` and `flame_chick_admin_reassign_delivery` does not create those database RPCs. The related Admin dashboard and POS delivery-reassignment server contracts still need implementation and QA before those operations can be enabled.

No database migration, Production data change, Edge Function deployment, Vercel deployment, secret configuration, or domain assignment was performed.

---


### Admin invitation acceptance CI — passed

- Workflow: [Flame Chick Admin Static Checks](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/44881008259).
- Both Admin JavaScript files pass `node --check`.
- Five automated behavior tests pass: new invite/password activation, existing confirmed account acceptance, unconfirmed-email rejection, password mismatch rejection, and retry after failed activation.
- Static asset and page/script wiring checks pass.
- This validates the browser logic with mocked Auth/Edge Function responses. Live Production Auth and Edge Function integration remain untested because the function/origin/redirect are not configured and Production has no staff fixtures.

### Admin static CI verification — passed

- Workflow run: [Flame Chick Admin Static Checks #2](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/44880704883).
- `node --check` passed for both `apps/flame-chick-admin/app.js` and `accept-invitation.js`.
- Static page assets, login link, acceptance page script and acceptance action checks passed.
- The first CI attempt failed only because the test asserted a literal `/auth/v1/user` string while the page correctly calls the shared `authRequest("user", "GET")` helper. The assertion was corrected and the rerun passed.
- This is static source validation only; it does not replace live Supabase Auth integration tests.
## 2026-11-21 — Batch 4 staff invitation acceptance UI implemented

**Source commit:** `0eac38d99286f289f188ef8130e6fe74e15dddd2` on `work/production-source-audit`.

Added:
- `apps/flame-chick-admin/accept-invitation.html` and `accept-invitation.js`.
- Admin sign-in link to the acceptance page and invitation dialog guidance.
- New-user path: reads the Supabase Auth invite session from the redirect fragment, removes token material from the address bar, verifies the authenticated and confirmed user, requires a 12-character password, updates the Auth password, then calls the authenticated `accept_invitation` command.
- Existing-user path: sign-in using the exact confirmed email and password, then calls the same database acceptance command. The browser does not submit a user ID, email identity claim, role or branch assignment to the acceptance RPC.
- Retry activation after password update if the database activation request fails.
- Admin app README and deployment notes updated.

The applied database command remains the authority for exact confirmed-email matching, invitation expiry, active inviter authority, role-conflict checks, branch availability, role assignment and audit. Production migration history was rechecked and remains at the existing 10 applied migrations; no database changes were made.

**Not yet live-tested:** Production currently has no restaurant, branch, Auth users or staff records; the Staff Admin Edge Function is not deployed; exact Admin origin and invite redirect have not been selected/configured. Therefore no email was sent and no invitation was accepted. The page must not be described as end-to-end production verified yet.

### Next safe steps
1. Run the new Admin static CI checks and fix any syntax/path failures.
2. Confirm the final Admin HTTPS origin. Add the acceptance URL to Supabase Auth allowed redirect URLs and set the exact `FLAME_CHICK_STAFF_ADMIN_ALLOWED_ORIGINS` and `FLAME_CHICK_STAFF_INVITE_REDIRECT_URL` values.
3. Configure the Edge Function publishable/secret key environment variables securely, then deploy the Staff Admin Edge Function after reviewing the exact settings.
4. Bootstrap the first Admin using the documented postgres-only procedure; then create a test branch and test both new-user and existing-user invitation paths, expiry, wrong-email rejection, issuer deactivation and retry/idempotency.
5. Keep the Vercel preview gate disabled until the app-specific review passes.

No Auth users, invitation emails, staff roles, restaurant/branch seeds, Edge Function deployment, Vercel deployment, environment variables or production domains were created by this UI change.

---
## 2026-11-20 — Batch 2 applied to Flame Chick Production

**Owner approval:** explicit approval received in chat before execution.
**Production project:** `adkrxfnawdiljhjaavnj` — Flame Chick Production, org `ydlbinhyoutdqueilxnd`, Mumbai `ap-south-1`, PostgreSQL 17.12, Free plan, ACTIVE_HEALTHY.
**Migration:** `20261120164125_batch2_restaurant_branch_foundation`.
**Source candidate:** `docs/drafts/batch2_restaurant_branch_foundation_candidate.sql`.
**Canonical migration added to repo:** `supabase/migrations/20261120164125_batch2_restaurant_branch_foundation.sql`.

Apply API returned success. Supabase migration history now contains Batch 2 after Batch 1.

Post-apply verification:
- Both `public.restaurants` and `public.branches` exist.
- Both are owned by postgres; RLS is enabled.
- No SELECT or INSERT table privileges for anon, authenticated or service_role (same candidate revokes all table privileges from these roles and PUBLIC).
- Both tables contain zero rows.
- No policies exist; this is intentional deny-by-default because no application roles have any table grants. Supabase Security Advisor now reports two INFO-level `rls_enabled_no_policy` findings (one per table); not a high/critical finding. Do not add a permissive policy or grant merely to silence this informational lint. Reassess when a narrowly scoped server access path is designed.
- No Realtime publication entries.
- Performance Advisor zero lints; Health Advisor zero lints.
- Candidate's post-apply verification confirmed owner/RLS/ACL/constraints/empty rows/no policies/no Realtime. A follow-up ACL query confirmed no SELECT/INSERT for all three application roles.
- The verification multi-statement query returned the constraint listing; table metadata from Supabase showed zero rows and all expected columns/defaults/checks.

No restaurant/branch seed rows were inserted. No POS or website code, UI, deployment, API keys, environment variables, Data API exposed-schema settings or website security audit were changed. POS Dine-in UI remains intentionally unfixed. Offline POS multi-mode sync remains a future design/implementation requirement.

## 2026-11-20 — Batch 2 candidate completed and rollback-tested

**Status: candidate prepared and disposable validation passed; NOT applied to Production.** Production project identity was rechecked: `adkrxfnawdiljhjaavnj`, Flame Chick Production, org `ydlbinhyoutdqueilxnd`, PostgreSQL 17.12, Mumbai, Free plan. SQL identity: `current_user=postgres`, `session_user=postgres`.

Candidate file: `docs/drafts/batch2_restaurant_branch_foundation_candidate.sql`.

Scope is exactly two tables:
- `public.restaurants`: UUID identity, canonical unique slug, trimmed name, required currency code and IANA timezone, inactive-by-default state, created/updated timestamps.
- `public.branches`: UUID identity, restaurant FK with RESTRICT, unique (id, restaurant_id) for future composite tenant FKs, restaurant-scoped unique branch code, customer-facing name, private nullable operational address/phone, inactive-by-default state, website master ordering gate and delivery/pickup capability flags (all false by default).

Security: explicit RLS on both public tables; no policies and no direct privileges to PUBLIC/anon/authenticated/service_role; owner postgres; no public RPC/view/function/trigger, no seed rows, no Auth objects and no Realtime membership. The website delivery/pickup flags do not control POS modes. Fulfilment mapping remains delivery/pickup/dine_in per source report. The current POS UI mismatch remains intentionally unfixed. Batch 2 does not add shared POS tables or offline sync tables.

Safety refinements: restaurant currency/timezone are required rather than assumed; restaurant and branch start inactive; website ordering/capabilities start false. IANA timezone and supported ISO-4217 code are validated by trusted provisioning logic. `updated_at` is maintained by trusted server-side commands; browser roles cannot update rows.

**Validation:** candidate executed in a disposable transaction, augmented with temporary valid/invalid test rows, and explicitly rolled back. Assertions covered owner/RLS/no-client-table-privileges/no-policies/no-Realtime/empty migration state, valid tenant+branch insert, fail-closed defaults, invalid slug, invalid currency format, invalid branch code, missing-parent FK and duplicate branch code. All acceptance assertions passed. A first test-harness attempt hit the intended capability CHECK before the FK test; test fixture was corrected and the complete suite then passed. Post-rollback read-only check confirmed zero Batch 2 tables, zero Realtime entries, and only the already-existing Batch 1 migration. Security, Performance and Health Advisors each returned zero lints.

No persistent Batch 2 DDL or rows were created. No Production migration history change occurred. External encrypted backup remains absent as previously approved. Batch 2 SQL needs a separate explicit owner approval before permanent application.

## 2026-11-20 — POS fulfilment and offline-sync source review

Reviewed the working-branch POS, active website entrypoint and order API for exact fulfilment contracts. Detailed report: [POS fulfilment and offline-sync contract review](docs/architecture/pos-fulfillment-and-offline-sync-contract-review.md).

**Canonical future order values**
- Delivery → `delivery` (Website + POS).
- Takeaway → `pickup` (Website + POS).
- Dine-in → `dine_in` (POS only).

**POS UI instruction:** The Dine-in button and Open Tables navigation are hidden, while table selection, table management, open checks, Immediate/Pre-Order scheduling, table movement and payment/close logic remain. Owner says this is a UI bug and explicitly instructed not to fix it now. Leave all POS UI/code untouched; retain all three modes in the future data/API design.

**Current sync gap:** POS IndexedDB stores orders/queue/status queue/tables and cached catalog. Current Supabase POS sync only selects POS `delivery` orders; takeaway and dine-in remain local. Delivery sync requires connectivity and an authenticated staff session. Table records are local and default ten local tables are created when no local table records exist. This is not yet full offline multi-mode synchronization.

**Required future work:** implement durable local outbox and stable local IDs; per-command idempotency; ordered sync; server-side role/branch/catalog/price/fee/status validation; stale catalog hold for Cashier/Manager confirmation (no silent repricing); branch-scoped shared table configuration; recoverable multi-device table conflict handling; dine-in open-check edits, scheduling, table moves and close/payment commands; preserve actor attribution and audit. Delivery creates delivery task; pickup and dine-in do not. Resolve offline actor authentication/attribution before shipping.

Website active UI currently offers Delivery and Takeaway only; its active payload maps these to `delivery` and `pickup`. `js/app.js` is explicitly inactive legacy code and is not evidence of current website dine-in support. Batch 2 website flags remain delivery/pickup only; do not add website dine-in based on legacy code.

No UI, source code, SQL, database, Vercel configuration or deployment was changed. Website security audit remains deferred until immediately before website database integration. Batch 2 SQL remains unapproved/unapplied.

## 2026-11-20 — Batch 2 owner decisions confirmed

The owner approved the following Batch 2 decisions:
- Branch codes are canonical lower-case ASCII, 1–32 characters, using letters, digits, underscore or hyphen (examples: `main`, `gulberg`, `dha-01`). Codes must be unique within a restaurant.
- Branch names are customer-facing and may appear in the future allowlisted public branch-discovery response.
- Operational branch address and phone remain private and are excluded from public discovery by default. No public disclosure of those fields is authorized.
- V1 uses restaurant-wide base menu prices across all branches. Branch-specific product availability and delivery fees are supported; branch-specific base product pricing is excluded.
- Existing website branch-resolution rule remains: zero eligible branches blocks ordering; one eligible branch auto-resolves; multiple eligible branches require customer choice. The server revalidates eligibility on catalog/quote/order commands.

These decisions resolve the corresponding Batch 2 owner-review questions. They do **not** approve SQL or Production DDL. Remaining pre-SQL work: confirm exact fulfilment-mode vocabulary against active app contracts, reconcile exact columns/types/FKs/indexes across specs, author exact candidate SQL, run isolated disposable acceptance tests, and present the complete migration for separate explicit approval.




## 2026-11-20 — Batch 2 restaurant/branch foundation review

**Status: design reviewed and tightened; no Batch 2 SQL authored or applied.**

Reviewed the Batch 2 tenant/branch section against the field-level V1 schema and owner-confirmed operating model. Updated `docs/architecture/database-v1-ddl-spec-batches-1-3.md` (commit `a1916ac74c20568a4a967e15d5e2b16f20021449`) with:
- Strong canonical format and length checks for restaurant slug, name, currency code, branch code and branch name.
- IANA timezone validation in trusted provisioning logic rather than an unsafe CHECK/subquery.
- Explicit public-schema RLS and grant boundary: RLS enabled, no direct grants to PUBLIC/anon/authenticated/service_role in this batch; no public discovery RPC/view yet.
- Server-derived branch eligibility based on active restaurant + active branch + website ordering enabled + requested fulfilment capability.
- Website branch resolution: zero eligible branches fail closed; one auto-resolves; multiple require customer choice; chosen branch revalidated on catalog/quote/order calls.
- Operational address/phone excluded from public branch discovery by default.
- Composite tenant/branch FK rule, RESTRICT history behavior, audited/idempotent provisioning and no seed rows.
- No implicit delivery fee/Not Listed fee/zero fallback and no branch-specific base prices in V1.

### Batch 2 scope
Only `public.restaurants` and `public.branches`. No user/staff roles, menu/catalog, delivery areas, orders, RPCs, policies granting client access, functions, seeds, Auth users, Realtime or app deployments in this batch.

### Design review findings / gates before SQL
1. Confirm the exact branch-code canonicalization (proposed lower-case ASCII letters/numbers/underscore/hyphen, 1–32 chars).
2. Confirm whether branch name is customer-visible and whether any public address/phone should be returned; current safe default is name only.
3. Confirm the exact fulfilment-mode vocabulary from the active website/POS contracts before adding any enum/check or RPC.
4. Confirm no branch-specific base pricing in V1; current approved model in the schema notes is restaurant-wide base prices plus branch availability overlays and branch delivery pricing.
5. Before a Batch 2 migration, reconcile exact column names/types and FK/index definitions across the DDL spec, field-level spec and source contract; run isolated disposable acceptance probes first.
6. No Batch 2 production DDL until exact SQL is presented and separately approved.

### Existing handoff correction
Batch 1 is applied and verified as recorded above. Any earlier pre-apply Batch 1 status text below is historical and superseded; it must not be read as current state.


## 2026-11-20 — Batch 1 permanently applied and verified

### Applied Production migration
User explicitly approved applying Batch 1 without an external encrypted schema dump, acknowledging Production was empty. Applied successfully to the exact Flame Chick Production project `adkrxfnawdiljhjaavnj` (Mumbai, PostgreSQL 17.12, Free plan).

- Migration version: `20261120154413`
- Migration name: `batch1_private_schema_bootstrap`
- Canonical repository migration: `supabase/migrations/20261120154413_batch1_private_schema_bootstrap.sql`
- Migration file commit: `352be31da2f8cf76dfb22f492d0b07bc4e05ace5`
- Supabase migration API returned success; migration history now contains the baseline plus this Batch 1 migration.

### Post-apply verification
Read-only queries confirmed:
- `app_private` exists exactly once and is owned by `postgres`.
- `anon`, `authenticated`, `service_role`, and `PUBLIC` have no schema USAGE on `app_private`.
- No relations, functions or enum types were created in `app_private` by Batch 1.
- No Realtime publication tables in `app_private`.
- No global postgres default ACL entries were added.
- No application business tables/data were created.
- Security Advisor: 0 lints.
- Performance Advisor: 0 lints.
- Health Advisor: 0 lints.

### Effective-privilege verification
Ran a disposable transaction in `app_private` creating a test table, sequence, function and enum type. Enabled RLS on the test table and applied the documented immediate per-object PUBLIC/client revokes to the function and type. Assertions passed: anon/authenticated/service_role had no table SELECT, sequence USAGE, function EXECUTE or type USAGE. Transaction rolled back; follow-up query confirmed zero probe leftovers.

### API exposure
User confirmed the Production Dashboard Exposed schemas are exactly `graph_ql` and `public`; `app_private` is absent. No API settings changed. A PostgREST negative request test has not yet been run, so do not claim it was tested.

### Important migration discipline
The repository migration is the canonical record of the applied change. Do not reapply it manually. Any future rollback must be a new reviewed forward migration, guarded by emptiness checks and `DROP SCHEMA ... RESTRICT`; never edit applied migration history or use CASCADE.

External encrypted schema dump was not created; user explicitly accepted proceeding without it because Production had no application tables/data. This must not be treated as a backup artifact.

### Next work
Batch 1 is complete. Continue with remaining Stage 3 design/source consistency: resolve outstanding business/schema decisions, complete field-level table and API mapping, then separately review Batch 2/3 migration design. Do not start website security audit until immediately before attaching website to DB. No application deployment, Vercel changes, Auth/Storage/Edge Function work, or business table creation was performed in this Batch 1 action.
# Flame Chick Platform — Project Handoff

**Last updated:** 2026-11-22 (catalog publication validator fix applied and verified; pre-launch build; no customer-facing deployment)  
**Canonical project repository:** https://github.com/itsfahadahmed1234-creator/flame-chick-platform  
**Current working branch:** `work/production-source-audit`  
**Default branch:** `main`  
**Current stage:** Stage 1 and Stage 2 complete; Stage 3 schema/source consistency and database security design in progress. Batch 1 private schema bootstrap is now applied and verified; Batches 2–3 remain design-only. The field-level schema, source audit, universal Website/POS order idempotency, website-only customer quota, delivery/pricing contracts, role matrix and Free-plan operations/security controls are documented on the review branch. GST deliberately deferred; offline stale-order confirmation and core role/delivery decisions are owner-confirmed. Remaining deal/schedule/branch/locality/return-payment decisions and schema/API mapping must be resolved before migrations  
**Live customer website:** https://flame-chick.vercel.app/

> **Start here in every new ChatGPT conversation.** Read this file first and continue from the recorded state. Do not restart a broad repository scan or ask the user to repeat facts already recorded here. Verify only the specific live state or files needed for the next action, because remote services can change after this handoff was written.

---

## 1. Project purpose and product boundaries

Flame Chick is a standalone restaurant platform with four applications sharing one dedicated Supabase Production backend:

1. Customer website
2. POS
3. Admin panel
4. Rider portal

This is **not** Hassan Food Point (HFP) and **not** Pizza Bite. Never mix their tenants, Supabase refs, credentials, data, assets, app folders, or deployments into Flame Chick Production.

The website containing Pizza Bite branding and a pizza-bite icon is an unused demo/reference site. It is **not** the live Flame Chick customer website. The actual customer website is the Vercel deployment at https://flame-chick.vercel.app/.

The user wants a careful, incremental implementation. They explicitly said: **“proceed safely dont want to ruin work.”** Treat preservation of working applications and the live site as a hard requirement.

## 2. Non-negotiable operating rules for the assistant

Follow these rules in every future chat and tool session:

- Read this handoff before asking questions or scanning files.
- Continue from the recorded stage and branch. Do not redo completed audits without a concrete reason.
- Prefer targeted verification over broad rescans. If a live fact could have changed (deployment, branch head, database migration history, permissions), verify that fact before acting.
- **Never modify `main` directly.** Work on a clearly named feature/review branch and open a PR for review when appropriate.
- Keep the original source repository and all its branches unchanged as an archive until the new repo, deployments, and rollback plan are fully verified.
- Do not deploy, promote, switch aliases/domains, change Vercel Git connections, alter Production environment variables, apply SQL, run migrations, deploy Edge Functions, seed users/data, or change database settings without a separate explicit approval for that specific stage/action.
- Never assume the currently connected Supabase account is the Flame Chick Production account. Verify the exact project ref `adkrxfnawdiljhjaavnj` before any database work.
- Use Free plans unless the user explicitly approves a paid upgrade.
- Keep all secrets out of Git, chat, browser apps, and documentation. Never ask the user to paste a service-role/secret key into chat.
- Do not bulk rename `HFP_*` identifiers or SQL RPC names just because of the legacy prefix. Determine whether they are internal compatibility contracts before changing them.
- Do not copy Demo UUIDs, owner accounts, branch IDs, menu/order/customer data, or Demo-only business rules into Production.
- Keep the four-app architecture below. Do not redesign it without a clear technical reason and user agreement.
- Explain changes, risks, verification results, and rollback path plainly. If an action is blocked by permissions or a missing connection, report that rather than improvising a risky workaround.

## 3. Agreed repository architecture

This structure was proposed by the user and agreed. Preserve it:

```text
flame-chick-platform/
├── apps/
│   ├── flame-chick-website/
│   ├── flame-chick-pos/
│   ├── flame-chick-admin/
│   └── flame-chick-rider/
├── supabase/
│   ├── config.toml
│   ├── migrations/              # reviewed Production migrations only
│   ├── functions/
│   │   ├── flame-chick-catalog/
│   │   ├── flame-chick-order-api/
│   │   ├── flame-chick-delivery-api/
│   │   └── flame-chick-staff-admin/
│   └── demo-reference/          # historical Demo SQL; never apply automatically
├── docs/
│   ├── architecture/
│   ├── deployment/
│   └── operations/
├── .github/workflows/
├── .gitignore
├── .env.example
├── README.md
├── SECURITY.md
└── PROJECT_HANDOFF.md
```

The root README currently contains an outdated illustrative `docs/legacy-demo/` directory in its tree. The actual agreed docs folders are `architecture/`, `deployment/`, and `operations/`; update that small documentation mismatch on the working branch when convenient.

## 4. Repositories and source history

### New Production source repository

- Repository: https://github.com/itsfahadahmed1234-creator/flame-chick-platform
- Private repository; GitHub repository ID: `1464312723`
- Default branch: `main`
- Connected GitHub access was checked on 2026-11-20: pull/push available; repository admin permission is false.
- The repo already has the agreed four-app architecture, backend function folders, docs, and Demo-reference separation.
- Do not assume admin-level operations (settings, branch protection, secrets, integrations) are available.

### Current review branch

- Latest verified branch comparison at this checkpoint: `work/production-source-audit` is 55 commits ahead of `main`, 0 behind, with 17 changed paths. This is a point-in-time count; re-check before PR/merge. `main` remains unchanged.
- Branch: `work/production-source-audit`
- Created on 2026-11-20 from `main`.
- All review/design changes belong here; `main` remains unchanged.
- Older branch comparison (`44` ahead / `15` changed paths) is superseded by later role/security commits; do not rely on this historical count.
- Stage 1 commits on this branch include:
  - `0da616e0586213990bb43812855875c94d1fd1bd` — clean Pizza Bite catalog fallback labels/cache key.
  - `50096cf779dfd7b101a9445e42980b208c1f0067` — mark inactive legacy website `js/app.js` explicitly as legacy/inactive.
  - `4eaa173fea6e4117513ea258c1f98b1f292d8e3a` — document the active storefront scripts and inactive legacy module.
  - `8d1922b77249cf9d0a250e1cb5be4367314e61f1` — remove the invalid hardcoded POS URL from the Rider account setup message; direct staff to ask the owner/manager for the approved current POS address.
  - `f6d93ddfa5e8e3b17bae6a7c783ec8ef63817bd8` — route Web Push notification clicks using `FLAME_CHICK_RIDER_PORTAL_URL` rather than a stale hardcoded Rider URL; correct a user-facing HFP error label.
  - `70313d15953c98f4fd63f752dc72ca200a821852` — document the Rider URL's Web Push use and safe app-scope fallback.
  - Additional commits added and updated this handoff and the root README; see branch history for exact commit sequence.
- This commit changes only three legacy fallback strings/values: two Pizza Bite error labels become Flame Chick labels, and the fallback cache key becomes `flame_chick_catalog_v1`. The current Flame Chick config already explicitly sets that same cache key, so the normal configured path is unchanged. No live deployment was triggered.

### Original source/archive repository

- Private repository: https://github.com/befahad1234-cmyk/-hfp-supabase-PROJECT_HANDOFFS
- Selected source branch: `feature/flame-chick-wa-storefront`
- This is the source lineage for the current Flame Chick four-app storefront set.
- Keep it and its branches unchanged until the new repo and all app deployments are fully verified.
- Do not transfer Pizza Bite folders such as `apps/website-pizza-bite` or `apps/pizza-bite-admin`.
- The branch has stale/contradictory Demo-labelled root documentation. Use the actual app content and the Vercel production commit when identifying the live website source, not the old README heading alone.
- The historic `feature/flame-chick-demo` branch is Demo context, not the selected source of the current Vercel website.

### Transfer verification already completed

The source-to-destination comparison was completed before this handoff:

- All 99 files under the four `apps/flame-chick-*` roots from the selected source branch are present in the new repository.
- 88 of 99 app files were identical Git blobs; 11 were changed intentionally in the destination and should be reviewed, not blindly overwritten.
- All 72 website media files were present (59 scroll-sequence WebP frames, 11 product images, hero JPG/video).
- All nine historic Demo migration SQL files were byte-identical to their selected source-branch counterparts and are stored under `supabase/demo-reference/migrations/`.
- Pizza Bite app roots and legacy HFP/Pizza Bite roots were intentionally excluded from the new app repo.
- Repository secret scans did not find service-role/secret key values, private PEM keys, old Demo Supabase ref, or Pizza Bite project refs in the checked repository contents. This is a point-in-time scan, not a guarantee that future commits are safe.
- `.gitignore` excludes environment files (except `.env.example`), PEM/key files, `.vercel`, node_modules, and Supabase temp/branch state.

## 5. Live Vercel applications — current observed state

The user confirmed the real website is the Vercel app at https://flame-chick.vercel.app/. The four Vercel projects were inspected read-only on 2026-11-20. The projects still use the old source-repository setup; the new GitHub repo has **not** been connected to them. Do not switch their Git source or deploy from the new repo yet.

| App | Vercel project | Project ID | Observed assigned domain(s) |
|---|---|---|---|
| Customer website | `flamechicks` | `prj_ldHcRFVX0kadzR8jxVJz7pO1vPz5` | `flame-chick.vercel.app` |
| POS | `flamechic-pos` | `prj_0qb9GVxu8x046cAWKwEtKXd11EFN` | `flamechic-pos-two.vercel.app` |
| Admin | `flame-chick-admin` | `prj_PhyoAV8iNnVsiZ0R41j9HjUAIbc9` | `flame-chick-admin.vercel.app`, `flamechic-pos.vercel.app` |
| Rider | `flamechicksrider` | `prj_oE14rE4Rz1EJRbJuYawGeznzTuyo` | `flamechic-rider.vercel.app`, `flamechicksrider.vercel.app` |

Important domain mismatch findings (do not auto-fix):

- `flame-chick-pos.vercel.app` (with hyphens) was not found as an assigned Vercel domain.
- POS project currently has `flamechic-pos-two.vercel.app`.
- `flamechic-pos.vercel.app` (without the extra hyphen) is assigned to the Admin project, which looks suspicious.
- Rider code contains a link to `https://flame-chick-rider.vercel.app/`, while the Rider project was observed with `flamechic-rider.vercel.app` and `flamechicksrider.vercel.app`.
- Decide the intended canonical POS/Admin/Rider URLs with the user and inspect links before changing Vercel domains or code. Do not move a domain without an explicit plan and approval.

The actual website's observed Production deployment was READY and aliased to `flame-chick.vercel.app`; its source commit was `6ac16abf9195926a5cc7ac153fbd94d0b29c22a2` on `feature/flame-chick-wa-storefront`. Destination website HTML had intentional changes relative to that deployment commit, so do not claim that every new-repo file is byte-identical to the live deployed version.

## 6. Supabase Production — target and safety gate

**Intended Production project:**

- Name: Flame Chick Production
- Project ref: `adkrxfnawdiljhjaavnj`
- URL: `https://adkrxfnawdiljhjaavnj.supabase.co`
- Region: Mumbai (`ap-south-1`)
- Plan: Free
- It belongs to a separate Flame Chick Supabase account/org.

**Connection verified on 2026-11-20:** the currently connected Supabase organization is `Flamechic` (`ydlbinhyoutdqueilxnd`) and its project list contains only `Flame Chick Production` with exact ref `adkrxfnawdiljhjaavnj`, region `ap-south-1`, status `ACTIVE_HEALTHY`, and Free plan. Re-verify this exact ref before every future database mutation. Do not use HFP or Demo.

### Known applied Production migration

A security baseline is already applied to Production. Its live migration record and SQL were retrieved read-only on 2026-11-20:

`20261119125153_flame_chick_postgres_default_privileges_hardening`

Known SQL:

```sql
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable()
  FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;
```

The exact SQL was retrieved from `supabase_migrations.schema_migrations` and verified against the recorded version/name. A matching file has now been added to `supabase/migrations/20261119125153_flame_chick_postgres_default_privileges_hardening.sql` on `work/production-source-audit`. This file records an already-applied migration; **do not reapply it**. The file is for repository history/reconciliation only.

Read-only Production inspection on 2026-11-20 confirmed: no tables in `public`; no tables in `public` or `private`; zero rows in `auth.users`; no Edge Functions deployed; no Storage buckets; the only app migration is `20261119125153_flame_chick_postgres_default_privileges_hardening`; the security advisor returned zero lints. These are point-in-time findings. Do not infer that the app schema exists.

### Reference projects — never target for Flame Chick Production

- Hassan Food Point (HFP): `ycwzmgvljaskjfatresh`
- Flame Chick Demo: `nthtslzeqglcforbsirz`
- Pizza Bite: `hrclruyrquzekjzyggpt`

These refs are reference-only. Never run Production migrations or app configuration against them.

### Demo data and rules that must not be copied blindly

Historic Flame Chick Demo has its own schema, owner, branch ID, seeded menu, policies, functions, and operational settings. In particular:

- Demo Main Branch UUID `f12a92da-2e6f-4a0a-a3f7-74b13f29888b` is Demo-only. Never copy it into Production.
- Do not copy Demo owner/auth users or customer/order records.
- Demo manual-address/zero-fee behavior is Demo-specific. Production must not silently inherit free delivery or a zero-fee fallback.
- Demo migrations are reference-only and live under `supabase/demo-reference/`, never the deployable `supabase/migrations/` directory.
- Historic Demo backend audit recorded 45 tables, 271 constraints, 187 indexes, 108 RLS policies, 33 routines, 35 triggers, three POS views, a menu seed, media bucket, cron task, and four deployed Edge Functions. Treat this as historical design reference, not proof of current Production state.
- HFP RPC prefixes such as `hfp_manage_staff_role` may be compatibility contracts. Review the schema/function contract before renaming.

## 7. Application source observations and known review items

### Customer website

- Entrypoint: `apps/flame-chick-website/index.html`.
- It loads `js/config.js` and `js/catalog.js` plus inline scripts.
- It does **not** load `js/app.js` through a script tag in the reviewed entrypoint. Earlier audit also found no obvious app.js reference in the entrypoint.
- `js/config.js` points to Production ref `adkrxfnawdiljhjaavnj` and uses a public publishable key. The key is intended to be public, but verify that it belongs to the correct Production project/account before a new Production deployment. Do not confuse publishable keys with service-role secrets.
- Config sets `catalogCacheKey: 'flame_chick_catalog_v1'`.
- `js/catalog.js` is actively loaded. Stage 1 branch commit `0da616e...` updates its fallback error text and fallback cache key from Pizza Bite to Flame Chick. This does not change the normal configured cache key.
- The separate `js/app.js` file was found to contain stale Pizza Bite/HFP settings and raw image URLs from an HFP staging image repository. It was not loaded by the reviewed entrypoint. Do not delete it blindly: verify all HTML, imports, dynamic loaders, tests, service-worker references, and other apps for references first. Then decide whether to remove it or clearly archive it on a review branch.
- Some `HFP_*` identifiers remain as legacy internal names; don't bulk rename until compatibility is understood.

### POS, Admin and Rider

- POS entrypoint contains Supabase JS CDN and a large inline script.
- Admin entrypoint loads `config.js` and `app.js`; both are active and changes can affect Admin behavior.
- Rider entrypoint contains Supabase JS CDN and a large inline script.
- Be conservative when modifying these applications. Inspect the specific function and call chain before changing operational workflows.

### Edge Functions

There are four source functions under `supabase/functions/`:

- `flame-chick-catalog`
- `flame-chick-order-api`
- `flame-chick-delivery-api`
- `flame-chick-staff-admin`

Known review items:

- `supabase/config.toml` currently sets `verify_jwt = false` for these functions. Historic Demo code intentionally performs explicit API-key + user-JWT validation in handlers. Verify every function's authentication/authorization path before changing this setting; do not flip it automatically.
- Catalog function uses a server-side `SUPABASE_SERVICE_ROLE_KEY`; this is appropriate only in function secrets, never browser code.
- Order, delivery, and staff functions include a hardcoded public publishable key fallback in `PUBLIC_KEYS`. Verify it against the separate Production project and consider moving allowed public keys fully into configured function environment/secrets after understanding compatibility.
- Staff Admin reads `FLAME_CHICK_RIDER_PORTAL_URL` for invite redirects.
- Delivery API also needs review for the Rider portal URL used in notification/deep-link text. It must ultimately use the user-approved canonical Rider URL rather than a stale hardcoded domain.
- Required secret/config names documented in `docs/deployment/production-environment.md` include `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS`, `SUPABASE_SERVICE_ROLE_KEY`, `FLAME_CHICK_MAIN_BRANCH_ID`, and `FLAME_CHICK_RIDER_PORTAL_URL`; legacy anon key is optional only if retained for compatibility. Never store their values in this handoff.

## 8. Realtime and operational constraints already agreed

Keep Supabase Realtime narrowly scoped to live operational updates:

- POS and Rider portal need live updates for new/assigned offers, accept/reject, pickup/receipt, delivery progress/failure/return, and manager dispatch changes.
- Rider subscriptions should be targeted to the rider's own offers/assignments, not branch-wide.
- Do not add Realtime to Order History, reports, or other screens that do not need live updates.
- POS keeps a 15-second polling fallback.
- Avoid adding `order_status_history` to Realtime unless a specific, justified requirement emerges.
- The user prefers conserving Free-plan Realtime quota and keeping the implementation simple.

Historic HFP reference used five Realtime tables (`orders`, `delivery_tasks`, `delivery_task_offers`, `delivery_assignments`, `order_status_history`). Do not assume all five should be enabled in Flame Chick Production.

## 9. Backup plan

- User selected an external encrypted backup approach.
- A separate private repository named `itsfahadahmed1234-creator/flame-chick-backups` is planned but had **not** been created at last check.
- Keep database backups and Storage object backups separate and encrypted.
- Intended retention: daily backups, seven daily restore points, weekly retained copies, and monthly restore tests.
- Check current GitHub limits and practical Free-plan constraints before implementing automation.
- External backups do not prevent a Supabase Free project from pausing due to inactivity. Do not promise that they do.

## 10. Work completed and current status

### Completed before Stage 1

- Agreed and recorded the four-app architecture.
- Identified the actual live customer website and distinguished it from the unused Pizza Bite demo site.
- Audited the new repo layout, all 12 Markdown files, selected source/handoff documents, app transfer, media transfer, Demo migration archive, and repository secret patterns.
- Compared the four app source roots against the selected source branch.
- Inspected the four Vercel projects/domains read-only.
- Identified the separate Flame Chick Production Supabase project ref and the mismatch with the connected reference account.
- Reviewed website entrypoint script loading and identified the inactive legacy `js/app.js` candidate.
- Confirmed that no Vercel or Supabase Production mutations were made during the audits.

### Stage 1 work completed on 2026-11-20

- Created review branch `work/production-source-audit` from `main`.
- Updated `apps/flame-chick-website/js/catalog.js` to remove Pizza Bite fallback error wording and use the Flame Chick fallback cache key. The current config already sets this same cache key, so the normal configured path is unchanged.
- Reviewed the website entrypoint: it loads `js/config.js`, `js/catalog.js`, and inline scripts only. It does not load `js/app.js`. Reviewed the website's sibling JS modules and the other three app entrypoints; no active HTML script reference to the legacy website `js/app.js` was found. The file is retained, not deleted, and its header now clearly marks it LEGACY / INACTIVE. Website README documents the actual active runtime and warns not to re-enable the old module without review.
- The inactive legacy `js/app.js` contains Pizza Bite/HFP-era settings and HFP staging image URLs. It remains in the repo only as historical source pending any future explicit removal decision.
- Rider app had a hardcoded POS URL `https://flame-chick-pos.vercel.app/` that was not an assigned Vercel domain. Replaced that link with safe owner/manager instructions; no final POS domain was guessed.
- Delivery API push notifications had a hardcoded Rider URL `https://flame-chick-rider.vercel.app/`, inconsistent with the observed Vercel Rider project domains. It now reads `FLAME_CHICK_RIDER_PORTAL_URL`. If the environment variable is unset, the payload omits the URL and the Rider service worker safely falls back to its own app scope. No Vercel domain or secret was changed.
- Corrected a user-facing delivery API configuration error label from HFP to Flame Chick. Legacy `hfp_*` RPC names remain untouched because they are database compatibility contracts until reviewed.
- Updated deployment documentation to explain that `FLAME_CHICK_RIDER_PORTAL_URL` controls staff invitation redirects and Web Push clicks, with a safe service-worker app-scope fallback.
- Added this handoff document at the repository root as the durable context entry point and linked it from the root README. Corrected the README's illustrative docs tree to the actual `operations/` folder.
- Latest GitHub compare is recorded near the end of this handoff; treat it as a point-in-time count and re-check the branch head before writing. `main` has not been modified.
- Static review was performed through GitHub source reads. No app build, Deno type-check, browser test, or end-to-end test was run because no CI workflow/test harness is configured in this repository and no local project runtime was provisioned. Treat runtime/type validation as pending; do not describe this branch as fully tested.
- No live deployment was triggered.
- No Vercel settings/domains/Git connections were changed.
- No Supabase SQL, migration, function, secret, user, or data was changed.
- No original repository or branch was modified.
- No new backup repository was created.
- No automated test suite or app build was run in this documentation/source-only pass; record this as pending verification rather than treating it as tested.
- No merge to `main` has occurred.


### Stage 2 connection check on 2026-11-20 — superseded by successful verification below

- Read the installed Supabase skill before using Supabase tools.
- Read-only `list_organizations` returned only organization `hfp supabase` (org id `xzdklhvmheiewpnnqgsa`).
- Read-only `list_projects` returned only:
  - HFP `ycwzmgvljaskjfatresh` (ACTIVE_HEALTHY)
  - Pizza Bite `hrclruyrquzekjzyggpt` (INACTIVE)
  - Flame Chick Demo `nthtslzeqglcforbsirz` (ACTIVE_HEALTHY)
- The required Production ref `adkrxfnawdiljhjaavnj` is **not visible** to the currently connected Supabase account. The only connected organization is HFP. This confirms the existing connection warning.
- No database tables, migrations, SQL, functions, secrets, auth users, storage, or project settings were queried or changed for a guessed project. No migration was applied.
- At that earlier checkpoint Stage 2 was blocked. This was superseded after the user confirmed the Production account was connected. The successful connection/read-only inspection is recorded next.
- Do not use HFP `ycwzmgvljaskjfatresh` or Demo `nthtslzeqglcforbsirz` as a substitute.


### Stage 2 successful Production connection and migration reconciliation — 2026-11-20

- Read the Supabase skill before any Supabase operation.
- `list_organizations` now returns only `Flamechic` organization id `ydlbinhyoutdqueilxnd`.
- `list_projects` returns only `Flame Chick Production` (`adkrxfnawdiljhjaavnj`), region `ap-south-1`, status `ACTIVE_HEALTHY`. The project API URL is `https://adkrxfnawdiljhjaavnj.supabase.co`. Plan is Free per project details/context.
- `list_migrations` confirms exactly one application migration: version `20261119125153`, name `flame_chick_postgres_default_privileges_hardening`.
- Read `supabase_migrations.schema_migrations` and recovered the exact recorded SQL and migration name. It matches the security baseline SQL recorded in this handoff.
- Added matching repository file `supabase/migrations/20261119125153_flame_chick_postgres_default_privileges_hardening.sql` to branch `work/production-source-audit` (blob SHA `9ed6364ed5f7de9a16eb9e372d0c00ddcb98fb0a`). This is a history/reconciliation file for a migration that is already applied. Re-read and hash-verified the repository file after writing; Production still lists exactly the same one migration. **Do not apply/reapply it.**
- Read-only schema inspection: no `public` tables; no `public` or `private` application tables; `auth.users` has zero rows; no Edge Functions; no Storage buckets.
- Security advisor returned zero lints.
- The installed extensions list includes managed/preinstalled extensions. No extension was enabled, disabled, or changed.
- All operations were read-only except the GitHub file creation. No Supabase SQL, migration, secret, user, bucket, function, or project setting was changed.
- Stage 2 account verification and migration-history reconciliation are complete. Next: Stage 3 design the Production schema in small reviewed migrations. Before any DDL, inspect current source function contracts, reference Demo schema selectively, and document the proposed schema/migration plan. Do not mutate Production until the specific DDL batch is reviewed and approved.


### Stage 3 initial contract analysis — 2026-11-20

Read the four Production Edge Function source files on `work/production-source-audit` and inspected the Demo baseline migration as reference only. No Production database changes were made.

**Observed API-to-database contract dependencies:**

- Catalog API reads: `restaurants`, `categories`, `products`, `modifier_groups`, `deals`, `delivery_areas`, `restaurant_settings`, `drink_options`, `subcategories`, `product_variants`, `modifiers`, `modifier_group_assignments`, `deal_components`, and `modifier_price_rules`. It expects an active restaurant with slug `flame-chick` and requires at least one product and variant to publish a catalog.
- Order API directly reads `user_roles` and `orders`; it calls `hfp_check_website_order_rate_limit`, `hfp_create_order`, and `hfp_update_order_status`. It requires the Production main branch UUID in `FLAME_CHICK_MAIN_BRANCH_ID` and validates staff roles server-side.
- Delivery API directly reads/writes `delivery_tasks`, `rider_profiles`, `user_roles`, `delivery_task_offers`, and `rider_push_subscriptions`; it calls `hfp_manage_delivery`, `hfp_get_rider_push_config`, `hfp_verify_delivery_push_webhook`, `hfp_accept_delivery_offer`, and `hfp_decline_delivery_offer`. Rider scoping is branch-bound and role-bound.
- Staff Admin directly reads `restaurants`, `user_roles`, `staff_role_audit`, `user_profiles`, `rider_profiles`; it calls `hfp_manage_staff_role`. It resolves the active restaurant using slug `flame-chick` and selects a branch.
- These are only the direct HTTP/API references visible in function code. RPC bodies and triggers may depend on additional tables, columns, constraints, views, sequences, and helper routines; the migration design must include those transitive dependencies.

**Demo baseline reference audit:**

- The archived Demo baseline creates 45 tables: 42 in `public` and three in `private`.
- It is useful for understanding the prior data model, but includes Demo-specific defaults and identifiers. In particular, its `delivery_areas.delivery_fee` and `delivery_tasks.delivery_fee_snapshot` definitions default to zero; do not copy those defaults into Production without a deliberate business decision. Production delivery fees must remain unknown/unset when not configured, not silently treated as zero.
- The baseline includes `private.hfp_website_order_rate_limit_events`, `private.rider_push_config`, and `private.delivery_dispatch_settings`. Review whether each is still needed and how it should be provisioned before including it in Production.
- The source API still calls several `hfp_*` RPC names. Keep these identifiers for compatibility unless a full caller/function dependency review justifies a coordinated rename.

**Next Stage 3 work:**

1. Map all API table/column reads and writes, RPC signatures and payload contracts, triggers, views, and RLS expectations to the Demo reference SQL and existing app calls.
2. Identify missing/inconsistent columns and any Demo-only behaviors; explicitly design Production-safe defaults and tenant/branch scoping.
3. Produce a reviewed schema/migration plan and migration dependency order in docs before any DDL is applied.
4. Do not apply SQL, deploy functions, create users, seed menu data, or change Production settings until the design and the specific first migration batch are reviewed and explicitly approved.


## Production engineering quality bar — user requirement (2026-11-20)

The user explicitly requires a secure, reliable, maintainable database designed to run for years without avoidable data loss, leaks, damage, or operational failure. The implementation must prioritize security, correctness, resilience, recoverability, and compatibility with the NEW Flame Chick menu planned for launch in the coming weeks. Do not rush schema creation or copy the Demo schema blindly.

### Menu information gate

- The actual final launch menu planned for the coming weeks has **not yet been supplied**. Two images are available: the current published menu baseline and a separate future-capability reference sample. They inform catalog structure and compatibility; neither is an instruction to automatically seed Production.
- Known historical Demo context (five categories, about 24 regular products/variants plus a Platter Deal) is not an authoritative specification for the new menu. Do not assume its categories, product set, modifier structure, deal logic, pricing, or media are unchanged.
- Do not block schema design waiting for the final launch menu. Design the catalog so future menu items and rules can be created in Admin. The reference image and user clarification are documented in `docs/architecture/menu-management-design.md`; the current menu transcription is in `docs/architecture/current-menu-baseline.md`. Ask about unresolved business rules only where they change the schema.
- Continue schema/security design now. Do not create initial menu seed data from either image; once the Admin workflow is implemented, the actual launch menu can be entered and validated through Admin.

### Mandatory database/security/reliability design checklist

1. **Tenant and branch isolation:** every business record must be scoped to the Flame Chick restaurant and relevant branch where applicable. Enforce relationships with foreign keys/composite constraints and server-side authorization; never trust client-supplied restaurant, branch, role, user, fee, amount, or status values.
2. **Default-deny access:** enable RLS on every exposed application table. Keep internal/private tables and sensitive helper functions outside exposed schemas. Define narrow role-specific policies and grants; authenticated alone is not authorization. Use app-controlled authorization sources, not user-editable auth metadata.
3. **RPC/function hardening:** review every API/RPC for authentication, role/branch scoping, input validation, idempotency, bounded payloads, safe errors, rate limits, replay protection for webhooks, and least privilege. Avoid unnecessary SECURITY DEFINER; where essential, constrain search_path, ownership, execution grants, and authorization checks. Do not expose privileged keys.
4. **Data-leak resistance:** prevent cross-branch/tenant IDOR, enumerate/list leaks, verbose database errors, private customer address/phone exposure, staff/rider data leakage, public Storage listing, insecure object paths, and accidental secrets in logs. Use field minimization, explicit public catalog allowlists, safe response DTOs, and private Storage by default unless public product media is intentionally published.
5. **Order and financial correctness:** store immutable order/item/price/modifier/deal/delivery-fee snapshots so menu edits never rewrite past orders. Use numeric money types, currency rules, database constraints, server-calculated totals, idempotency keys, transactions, and explicit state-transition rules. Never rely on browser-calculated totals.
6. **Menu evolution:** support categories/subcategories, products, variants/sizes, modifiers and pricing rules, deals/bundles/components, drink options/add-ons, availability/schedule, media, Urdu/English fields, sort/display rules, and versioned publication only where the actual new menu requires them. Prefer a normalized source of truth plus an atomic/versioned published catalog snapshot so partially updated menus are not served. Confirm actual menu requirements before locking this model.
7. **Delivery and pricing correctness:** unset/unknown delivery fees must remain unknown, not default to zero. Snapshot the fee and area at checkout. Validate delivery area, branch, fee, and fulfillment server-side. Never inherit Demo zero-fee behavior.
8. **Auditing and accountability:** record security-sensitive staff/role/configuration changes and order/delivery state transitions with actor, timestamp, reason, and minimal safe metadata. Restrict audit reads and prevent ordinary app clients from rewriting history.
9. **Operational reliability:** use explicit constraints, indexes aligned with real queries, lock/transaction strategy, bounded retries, timeouts, health checks, structured redacted logs, monitoring, and safe failure behavior. Avoid unbounded Realtime subscriptions; retain the agreed targeted POS/Rider subscriptions and 15-second POS polling fallback.
10. **Backups and recovery:** define encrypted database and Storage backups, retention, integrity checks, restore drills, and a documented recovery runbook. Verify actual Free-plan backup/retention limitations; external backups do not guarantee zero downtime or prevent an inactive project from pausing. Test restores rather than only checking that backup files exist.
11. **Migration safety:** small ordered migrations, reviewable diff, preflight checks, stable migration history, forward-fix/rollback strategy where feasible, backups before risky changes, and post-migration verification. Never edit/reapply an already-applied migration. Test schema changes in an isolated non-production environment before Production application.
12. **Long-term maintainability:** document invariants, role matrix, data lifecycle/retention, operational procedures, ownership of secrets, key rotation, and dependency/version strategy. Design for evolving menu and operational workflows without prematurely overgeneralizing.

### Current decision / next action

- Do not apply Production DDL or seed data yet.
- Current menu baseline and future-capability reference have been received and documented. Final launch menu entry is a later Admin task, not a prerequisite for schema design. Continue the ERD, resolve decisions that affect the table model, then prepare the field-level migration spec.
- In parallel, continue documenting API-to-database contracts and security boundaries without changing Production.
- The user expects this handoff to be updated after every meaningful project step. Update it with menu source/version, design decisions, migrations, commits, tests, risks, and precise next action.


### Menu capability reference received — 2026-11-20

- User supplied a menu image (WhatsApp image dated 2026-11-19). It is explicitly **not** the menu to publish and must not be seeded. Its purpose is to demonstrate the structures the new Admin-managed catalog must support.
- User clarified the primary goal: design the schema so the owner/staff can add and manage the actual upcoming menu through the Admin panel without routine database changes.
- Added design specification: `docs/architecture/menu-management-design.md` (commit `8b77c9d418e0a93494fc80d007dd94a6a863c9cc`). This is design documentation only, not DDL.
- The reference demonstrates category/section variety; simple priced products; portion variants; flavor/style choices; beverage volumes; TBD/unpriced items; configurable bundles with multiple components; deal families; and time-window promotions (3 PM–5 PM shown). These examples do not determine final business rules.
- Current Admin code audit: basic category/subcategory CRUD, product single/multiple variant pricing, product availability/images, deal creation with fixed product/variant, subcategory choice and included drink, and deal-level editing. Gaps include mandatory numeric product/deal prices (no unpriced draft), no schedule editor/API schedule output, no full modifier management UI despite modifier tables/catalog serialization, no full existing deal component editing, and multi-request browser-side writes that can leave partial state. Public catalog currently builds from source tables at request time, not a committed atomic published version.
- Target design covers Admin-managed categories, products/variants, NULL/unpriced draft prices distinct from genuine zero, reusable modifier/option groups, flexible combo components and selection constraints, recurring/dated schedules in explicit timezone, media privacy, draft/preview/validate/publish/rollback, immutable order snapshots, audit history, and transactional server-side writes.
- Do not hardcode category names, size labels, flavors, drink volumes, deal names or menu-specific logic. They must be data configured through Admin.
- The design file records unresolved business choices; do not invent whether flavors are variants/modifiers/products, whether combo choices are fixed/curated, how substitutions/surcharges work, schedule recurrence/scope, channel availability, stock/tax/allergen needs, or who can publish.
- Next: complete the API/schema contract map; review existing Demo publication tables only as reference; then draft a concrete Production ERD/migration sequence and Admin/API work plan. Keep Production read-only. No menu data or Production DDL was created.
- Ask the user for clarification only on business rules that materially affect the model, not for the final menu itself. The final menu can later be entered through Admin if the designed capabilities cover it.


### Current published menu baseline received — 2026-11-20

- User supplied the current Flame Chick menu image. This is the current published-menu baseline, distinct from the earlier future-capability reference image.
- Inventory transcription is recorded in `docs/architecture/current-menu-baseline.md` (commit `64ca4e6263de50e0b5ee23e6acadd36c6a63f00c`). It records 25 named entries from the image: 5 Starters (including Platter), 3 Injected Broast entries, 3 Wraps, 4 Burgers, and 10 beverage-list entries. All 25 show numeric PKR prices. The artwork says prices are exclusive of applicable GST; the user explicitly deferred GST implementation from the initial schema, so this is retained only as source context.
- The menu artwork's beverage list is displayed below Burgers without a visible separate “Beverages” heading; verify the intended category in live Admin/catalog before importing.
- Platter is described as 6 Classic Nuggets, 6 Injected Nuggets, 6 Fire Wings, 6 Injected Wings, Fries & Dips, priced PKR 1,499. Confirm whether Fries & Dips are tracked catalog components or only description/inclusions.
- “NEW” labels appear on Platter, Sunset Splash, 1.5 Ltr Water Bottle, and Cold Drinks 1.5 Ltr. Artwork does not define automatic expiry or badge rules.
- Artwork shows Quarter/Half/Full Broast as separately named priced entries; do not assume their current backend representation is product variants until live catalog records are inspected.
- This image is evidence of displayed menu content only, not proof of live backend IDs, exact current Admin data, tax configuration, stock rules, or checkout calculations.
- No menu rows have been inserted into Production. No Production schema or live app was changed.
- Next: compare this artwork with the actual current catalog/export from the live system (where available), then map stable product identities and order snapshots. Incorporate these requirements into the proposed ERD and Admin authoring workflow. Keep Production read-only.


### Production schema/reliability blueprint drafted — 2026-11-20

- Added `docs/architecture/production-schema-blueprint.md`, `docs/architecture/delivery-pricing-contract.md`, `docs/architecture/database-application-contract-map.md` (commit `d0e58a68cdda582b02d9bf198fdcc58c7cc43e71`). Design only; no SQL created/applied.
- Reviewed archived Demo baseline SQL and follow-on security, media, offer expiry, staff audit/index, helper-usage, Admin connection, and Demo-only manual-address/zero-fee migrations. Confirmed Demo baseline contains 45 tables (42 public, 3 private), 33 functions, 35 triggers, 108 RLS policies and 103 explicit indexes. Treat Demo as a reference, not a Production migration set.
- Inspected current POS adapter and catalog refresh: schemaVersion 2, required arrays for categories/products/productVariants/subcategories/deals/dealComponents/modifierGroups/modifiers/modifierPriceRules/modifierGroupAssignments/deliveryAreas/drinkOptions; health then catalog fetch; IndexedDB cache. POS currently clears menu/category/delivery-area stores before repopulating them, so a failed cache update could lose the previous working cache. It converts missing variant prices and delivery fees to zero in the adapter. Blueprint requires version-staged cache writes, an atomic active-version pointer and no silent zero fallback.
- POS offline delivery orders currently submit product/variant/deal IDs plus idempotency key; the existing order API prices using current mutable catalog values. Production must bind orders to a publication version and implement the now-confirmed hold/explicit cashier-manager confirmation policy before order DDL.
- Catalog function currently builds from mutable source tables and its health check does not enforce a separate approved publication pointer. Blueprint specifies immutable publication snapshots, a current pointer, validated publish/rollback, checksum and schema-version contract.
- Demo raw catalog tables have anon SELECT policies and authenticated table grants. Production should use narrow allowlisted public catalog DTOs, private operational schemas, least-privilege grants, tenant/branch composite constraints and server-checked roles rather than copy policies blindly.
- Demo order function writes zero tax and contains a Demo-specific manual-address/zero-fee path. Neither is approved for Production. Current published menu artwork mentions GST, but the user explicitly deferred GST from the initial schema; do not add tax schema or calculation in this phase.
- Existing Admin writes compound catalog changes through multiple browser REST calls and lacks full modifier/schedule editors, unpriced draft support and complete deal-component editing. Blueprint recommends transactional server-side commands, concurrency checks, audit, and full Admin workflow.
- Key schema domains: restaurant/branch tenancy; categories/subcategories/products/variants; modifier groups/options/assignments/pricing; deals/components/choice pools/schedules; draft and immutable publication; orders/items/modifiers/components/payments and immutable price snapshots; delivery/rider; staff/access/audit; POS devices/registers; settings/media/outbox.
- No Production database, Storage, Function, role, settings or app deployment was changed.
- At this earlier checkpoint, the next work was contract mapping and open decisions. Subsequent documents now contain the contract map, V1 ERD and confirmed offline stale-order policy. Remaining decisions are publication/price role boundaries, deal choice rules, schedule recurrence/scope, branch-specific menu visibility/pricing, inventory need, and whether Not Listed collects a separate locality field. GST is deferred from the initial schema. Do not apply Production DDL yet.


### Owner decision — defer GST/tax from initial schema — 2026-11-20

- User explicitly agreed to keep GST out of the initial database/schema design to avoid unnecessary complexity. GST/tax is deferred until the user specifically asks to implement it.
- Do **not** create tax configuration/rule tables, tax categories, tax schedules, order tax-line tables, tax snapshots, tax-rate/effective-date engines, or tax-calculation RPCs in the initial Production migrations.
- Keep the first order financial model focused on item/variant/deal prices, quantities, subtotal, explicit discounts only where required, delivery fee, and total. Preserve immutable price and order snapshots.
- Do not guess or hardcode a GST rate. The current menu artwork's note that prices exclude applicable GST is retained as reference context only; it does not authorize GST calculation or schema additions in this phase.
- When GST becomes necessary, design it as a separate, reviewed forward migration and coordinated API/website/POS change. Do not retroactively rewrite completed order snapshots.
- Blueprint updated to reflect this decision: `docs/architecture/production-schema-blueprint.md`, commit `cc0c917869ab4f7480049e8824f829332d967283`.

- Final documentation consistency pass removed deferred tax requirements from the current-menu capability bullets and order snapshot descriptions: `docs/architecture/current-menu-baseline.md` commit `dd83b49f270593ba4f3ef7c153ac9238efe403a5`; `docs/architecture/menu-management-design.md` commit `7d25e673fa2703b2a0342c12442af78f95fa083e`. The artwork's GST wording remains transcribed as source context only. No tax schema/calculation is in the initial design.
- No Production database changes were made.

- After the owner decision, aligned both menu design records with the GST deferral: `docs/architecture/current-menu-baseline.md` (commit `4cb4fe5b001713633a7f51d99a32fb38df0b4771`) now treats the GST phrase as source context only, and `docs/architecture/menu-management-design.md` (commit `8385e29a62688e3190b0a6d510ed263a9d1118e8`) marks tax as out of scope for the initial schema.

### Owner decision — Delivery area pricing logic confirmed — 2026-11-20

The user confirmed the Production delivery-fee behavior:

- Admin manages a list of named delivery areas/localities, each with its own explicit delivery fee. Examples discussed: fee amounts such as Rs. 0 to Rs. 500; no fee bands or formula are implied by that phrase.
- Customer selects their matching listed area and the backend uses that area's configured fee.
- If their locality is not in the list, customer can select **Not Listed / Other**. This uses the separate default delivery fee configured by Admin.
- Not Listed is a distinct selection mode, not a distance calculation, geolocation calculation, nearest-area match or client-supplied fee.
- Default fee can deliberately be zero, but an unset/missing default is not zero and must block Not Listed checkout. Explicit zero means the Admin saved zero on purpose.
- Listed and Other fee values must be read and enforced server-side; never trust price/fee from the website/POS request.
- Snapshot fee source, selected area/Other classification, displayed area label and exact calculated fee on the order and delivery task. Later changes to Admin fees affect new orders only, never historic orders.
- Keep area and default-fee scope aligned to the selected branch. Current single-main-branch configuration may use one branch default; do not allow branch A's area list/default to leak into branch B if multi-branch support is activated.
- A manually typed locality/mohalla for an Other selection is recommended for rider/manager context, but the user has not explicitly confirmed whether this field is mandatory. Confirm UI requirement before implementing it; it must never determine the fee.

**Existing source audit findings (current branch code, not changes to live apps):**
- Admin already manages delivery_areas CRUD and a separate restaurant_settings key DefaultDeliveryFee. The current UI stores this default as restaurant-wide (branch_id IS NULL, is_public=true) and area rows against the selected branch.
- Existing Admin's new-area fee form is prefilled with 0; make the initial field blank/required, and accept zero only after explicit input.
- Current customer website already displays each active area's fee and a Not Listed choice, reads DefaultDeliveryFee from the catalog settings, and blocks checkout when that default is unset.
- Current POS resolves the entered area against active area rows or uses DefaultDeliveryFee for the explicit Not Listed label, and blocks delivery order submission when default is unset.
- Current POS catalog adapter converts a missing area fee to zero (Number(value) || 0). Production contract must not do this for a required fee.
- Current POS delivery-order payload sends null area_id with area_name: Not Listed for Other; the Production order contract should add an explicit selection discriminator (e.g. delivery.selection_type = listed_area | not_listed) rather than infer Other from NULL area_id alone. Server must reject ambiguous/missing selection.
- Current catalog Edge Function reads active areas for the restaurant without selecting a branch. Production catalog must expose only area choices and default fee applicable to the selected fulfilment branch. The public response may expose area names and delivery prices only, not unrelated restaurant settings or staff/internal data.
- No live app code or Production database was changed during this audit.

**Blueprint:** Delivery fee model has been documented in docs/architecture/production-schema-blueprint.md (commit 703df0269b76a689a489ea29ec617d99671dfd41). It covers Admin CRUD, listed/Other fee resolution, explicit zero vs unset, server enforcement, snapshots, branch scope, and current source gaps.

**Test cases required before launch:**
1. Listed active area with a configured positive fee -> fee matches DB area record.
2. Listed active area with explicitly saved Rs. 0 -> order may proceed at zero only if that is the actual Admin setting.
3. Inactive/unknown area ID -> rejected; never treated as Other.
4. Explicit Not Listed with configured default positive fee -> use default.
5. Explicit Not Listed with explicitly configured zero default -> use zero.
6. Not Listed with NULL/missing/invalid default -> blocked; no order or delivery task.
7. Client sends tampered area fee/default fee -> ignored; server-calculated fee wins.
8. Client sends NULL area_id without explicit Not Listed selection -> rejected.
9. Area belonging to another branch/restaurant -> rejected.
10. Admin fee changed after an order was placed -> prior order and delivery-task snapshots unchanged; next new order uses new fee.
11. Public catalog for a branch must not include other branch's restricted areas/default.
12. Takeaway/pickup does not incur delivery fee and does not require an area selection.
### Delivery pricing contract documented — 2026-11-20

- Added `docs/architecture/delivery-pricing-contract.md` (commit `55b7e3350a5666f9eabf7cac31605c8446783899`). It is a detailed design/API contract; no Production SQL or live app code was changed.
- Delivery areas are named, branch-scoped records with their own explicit non-negative fee. No automatic distance bands or geolocation pricing are implied by the user's '0 to 500' example.
- Not Listed / Other is an explicit selection using a separate Admin-configured default. NULL/unset default blocks checkout; an explicitly saved zero is a legitimate zero fee.
- The database, not the browser/POS, must resolve and calculate the fee. Do not accept client-supplied fee amounts. A null area ID without explicit `selection_type = not_listed` must be rejected.
- Proposed typed configuration: `branch_delivery_settings` with one row per branch and nullable `not_listed_delivery_fee`, instead of a generic JSON setting. This is a recommendation in the design, not yet approved/applied SQL.
- Orders and delivery tasks preserve immutable delivery selection, area label and exact fee snapshots. Later Admin fee changes apply only to new orders.
- Current code audit: Admin already has area CRUD and a separate DefaultDeliveryFee setting, but the new-area form prefills zero. Website already has listed areas + Not Listed and blocks an unset default. POS already uses the default for explicit Not Listed but coerces missing area fees to zero and sends null area ID/display name rather than an explicit selection type. Catalog Edge Function queries areas without branch filtering and exposes DefaultDeliveryFee via general public settings allowlist. These are implementation gaps, not deployed Production changes.
- Added required acceptance tests for listed area fee, explicit zero, unknown/inactive/cross-branch ID rejection, Not Listed positive/zero/unset default, fake client fee, fee changes after order, branch catalog isolation and takeaway.
- Updated `docs/architecture/production-schema-blueprint.md` to link the detailed delivery contract (commit `add4f436214c1e1d529e790c75b16ffb0dbdeb9f`).
- The only user decision still open on this delivery flow is whether Not Listed should collect a separate locality/mohalla field; the full delivery address is already required. If not collected separately, the address snapshot still carries the destination information.
- Production remains read-only. No Supabase tables, rows, functions, settings, buckets, secrets or app deployments were changed.

### Cross-application/database contract map drafted — 2026-11-20

- Added `docs/architecture/database-application-contract-map.md` (commit `93ec46bcb3bd5ed658a046a80691ed9d18d09785`). It maps the four applications, four Edge Functions, database domains, current request/response contracts, required Production changes and unresolved decisions.
- Website: schemaVersion 2 catalog loader with version-aware cache; creates web orders using product/variant/deal IDs and area selection. Production catalog should return immutable published snapshots; delivery selection must be explicit.
- POS: schemaVersion 2, IndexedDB local catalog/order queues; only POS delivery orders are cloud-submitted in the current source, while takeaway and dine-in remain local. Cache refresh must be staged/versioned and atomic. POS realtime currently branch-filters orders/tasks but not offers/assignments; Production needs branch-specific event scope.
- Admin: direct PostgREST CRUD for catalog/deals/areas/settings; multiple requests for compound writes can leave partial data. Production needs transactional server-side catalog commands plus revision checks. Admin currently has basic product/deal/area forms but not full modifiers, deal editing, schedules or publication workflow.
- Rider: rider-specific Realtime subscriptions for offers and assignments by rider_user_id; retain own-job-only access.
- Catalog Edge Function: currently builds from mutable rows and treats active product/variant existence as published; queries delivery areas by restaurant without branch filtering; general public settings allowlist includes DefaultDeliveryFee. Production must read immutable published snapshot and branch-specific delivery pricing projection.
- Order Edge Function: rate limits website orders, verifies staff for non-website orders, calls order RPCs. Database command remains authoritative for prices, item eligibility, delivery fees, branch scope and idempotency.
- Delivery Edge Function: validates rider role/profile and routes presence, offers, push subscriptions and task lifecycle through service RPCs. Preserve strict rider/branch authorization.
- The map documents source observations and recommendations only. No Production schema, app code, deployed functions, Storage, Vercel config or live app was changed.
- At this earlier checkpoint, the ERD was still a proposal and publication/price role boundaries were unresolved. The offline POS stale-price decision has since been confirmed and the ERD/map/blueprint were updated.

### Production ERD and V1 table proposal drafted — 2026-11-20

- Added `docs/architecture/production-erd-v1.md` (commit `c09989ccff7ea6d5bfab98c15a8e155f7078d295`). This is a conceptual ERD/table proposal only, not SQL and not permission to apply DDL.
- Core domains: restaurants/branches and roles; categories/products/variants; modifier groups/options/variant pricing; deals/components/choice lists/schedules; immutable menu publications/current pointer/audit; branch-scoped delivery areas/default fee; orders/items/modifiers/components/payments/status history; delivery tasks/offers/assignments/rider profiles; private push/outbox/rate-limit records only where required.
- V1 order financial scope deliberately excludes GST/tax and focuses on item price, subtotal, delivery fee and total, plus existing payment fields required by POS.
- No ingredient inventory or unconfirmed optional operations tables are assumed. POS resources such as registers/tables/cash movements are included only where active app workflows require them.
- ERD uses branch-scoped delivery area/configuration, but restaurant-wide catalog products/prices initially. Branch-specific product pricing is not added unless confirmed as a V1 requirement.
- Proposed publication uses one JSONB immutable snapshot initially; no chunking until payload-size/performance tests justify it. Public catalog health must read the true publication pointer, not infer publication from active item count.
- Offline POS stale-order policy has since been explicitly approved by the owner: hold stale orders and require authenticated cashier/manager confirmation before repricing/resubmission. The ERD and blueprint have been updated; see the owner decision section below.
- Remaining schema decisions: Not Listed locality/mohalla field requirement; publish/price permission roles; deal choice pool rules; recurring schedule scope; whether branch-specific catalog pricing/availability is required; whether inventory is needed in V1.
- Production remains read-only. No DDL, seeds, app changes or deployments were made.
- Next: resolve only the decisions that materially affect table shape, then produce the field-level migration specification and test it on an isolated disposable Supabase project before requesting approval for Production DDL.

### Production default-privilege migration safeguard added — 2026-11-20

- Updated `docs/architecture/production-schema-blueprint.md` (commit `69ad4f83bb6e14b2d9745c6d7bccf9057268a306`) to record the exact implications of the already-applied Production hardening baseline.
- Because default privileges for postgres-created public tables, sequences and functions were revoked from PUBLIC, anon, authenticated and service_role, every future migration must explicitly enable RLS and explicitly grant only the permissions each intended role requires.
- Service-role Edge Functions will not be assumed to have object permissions automatically; table/schema/sequence access and function EXECUTE grants must be explicit and verified after each migration.
- Do not depend on rls_auto_enable to secure new tables; explicitly ENABLE ROW LEVEL SECURITY and verify it from PostgreSQL catalogs.
- Test both SQL grants and RLS using anon, authenticated role variants and service_role; server-side functions must still authorize actor, tenant and branch even when using service_role.

### Owner decision — offline POS stale-catalog orders require explicit confirmation — 2026-11-20

The user explicitly approved this policy:
- Every locally created offline POS delivery order must retain the catalog publication/version used when it was built.
- On reconnect, the server compares that version and the server-calculated price/availability with the current published catalog.
- If the version is stale and the charge/availability would change, the server must HOLD the order and return a stable conflict such as `CATALOG_VERSION_STALE`; it must not silently reprice or create a normal submitted order.
- POS keeps the local order and retry queue record, marks it `needs_confirmation`, and presents the old quote versus the current server quote.
- An authenticated cashier/manager must explicitly confirm the changed total before resubmission. Cancellation or editing remains available. The confirmed submission uses a new idempotency key tied to the confirmed request/version so the original failed/held attempt cannot be mistaken for a successful order.
- Record the actor, old/new publication versions, old/new totals and confirmation time in an audit event. Do not let an untrusted browser claim that a different user approved it.
- This is a confirmed owner policy, not merely a recommendation. Implement it in the POS local-order state machine, Order API contract and database order RPC in a coordinated schema-versioned change.
- Offline stale-price decision is no longer open. The ERD (`production-erd-v1.md`, updated commit `7bd7f870105024b78da0d43f5e3c90640b1d3be0`), schema blueprint (updated commit `cadf35831a65143eb23448fe9324cabfcf950a94`) and application contract map (updated commit `b8071be4c93774cdfd1e6f4cc12068346dcc2278`) now all reflect the user's explicit confirmation/hold requirement.
- The performance/security plan's latest verified content was corrected after official docs review; it explicitly avoids claiming an unsupported one-day log retention period and records the current Free-plan quotas, actual Production empty-schema status, and no-upgrade operational recommendations.

### Security, performance and Free-plan guidance reviewed — 2026-11-20

- Added `docs/architecture/performance-security-operations-plan.md` (commit `34a6255e214bf9a3958a31894af235b765fac21e`, subsequently corrected and expanded in commit `aaee2e0ad33ae7fcdcb4bc37f73fd609de5196d5`). This compares the user's pasted security/performance advice with current Flame Chick source and current official Supabase documentation.
- Useful guidance retained: RLS + grants; role/branch authorization; no secret/service_role in browser; server-side price/fee computation; isolated staging; encrypted DB and Storage backups; query-specific indexes; server-side pagination; bounded/filter Realtime; menu/media caching; responsive WebP images; redacted error telemetry.
- The generic index SQL from the conversation is NOT to be copied. Flame Chick uses `branch_id`, `placed_at`, task/offer/assignment relations rather than assuming `rider_id` on orders. Candidate composite/partial indexes must be checked with actual query plans and RLS filters.
- Workload context recorded: Free plan, approximately 100–150 orders/day, 3–4 months of live operational history, one POS, one Admin and 8–10 riders. Approximate order count is 9,000–18,000 over 90–120 days. This does not guarantee DB size; item/modifier/component/audit/index/snapshot overhead must be measured.
- Official Free quotas checked 2026-11-20: 500 MB database/project; 1 GB Storage; 5 GB uncached and 5 GB cached bandwidth; 500,000 Edge Function invocations; 2 million Realtime messages/month; 200 peak Realtime connections; 100 Realtime messages/second; 100 channel joins/second; up to 100 channels per connection. Free plan permits two projects across organizations where user is owner/admin; inactive projects may be paused after about 7 days of low user DB activity, with a 90-day restore window. Re-check limits before launch.
- Corrected an earlier unverified claim: this plan no longer asserts a fixed one-day log retention period. Verify current Dashboard log retention for the project and do not rely on Dashboard logs as durable audit history.
- Current source review: website has a version-aware localStorage catalog cache; POS stores catalog in IndexedDB and queues offline delivery orders; POS Realtime cleanup removes channels; Rider Realtime is rider-filtered and cleanup disconnects; Admin currently loads up to 1,000 orders at boot and should move to server-side pagination; POS Realtime does not branch-filter delivery_task_offers/assignments; POS catalog refresh currently clears live local stores before writing a new version; current catalog/order adapters coerce missing prices/fees to zero in places.
- Existing POS Realtime should be branch-filtered for offers/assignments. Keep one POS live channel while signed in and Rider channels only while rider is online/accepting jobs. Keep 15-second POS polling fallback; no broad Realtime for customer website or Order History.
- Current browser apps call Supabase Data API/PostgREST. The generic instruction to put these existing calls behind Supavisor is not applicable. Supavisor transaction mode is relevant only if future Edge Functions open direct PostgreSQL connections. Use direct connection for migrations/pg_dump where supported.
- Backups: Free plan has no automated downloadable daily DB backups. DB backup exports do not include Storage objects; back up Storage separately. Encrypted off-site DB+Storage exports and verified restore drills remain mandatory. A staging project consumes one of the two Free project slots; use an isolated project only after confirming capacity, or a local Supabase stack. Do not include Production customer PII in test data unnecessarily.
- Important RLS claim distinction: the archived Demo SQL enables RLS across its application tables and defines 108 policies, but also permits anonymous SELECT on a set of raw public catalog tables. This may be intentional for public catalog data, but it is broader than a narrow published-catalog API and must not be copied blindly. The Admin browser app directly performs PostgREST CRUD, so its protection depends on actual grants and row/role policies, not just frontend login.
- User's security statements (RLS, Supabase Auth and server-side pricing) are treated as context, not a substitute for verification. The live Production check below is the source of truth for the current Production project state.

### Live Production state rechecked — 2026-11-20 (read-only)

- Connected Supabase list still returns only the `Flame Chick Production` project, ref `adkrxfnawdiljhjaavnj`, organization `ydlbinhyoutdqueilxnd`, Mumbai `ap-south-1`, Free, status `ACTIVE_HEALTHY`, PostgreSQL `17.12.0.000`.
- Exactly one application migration remains recorded: `20261119125153_flame_chick_postgres_default_privileges_hardening`.
- Read-only list across all non-system schemas shows no application tables in `public` or `private`; `auth.users` is empty; `storage.buckets` is empty. Production has no deployed app Edge Functions at the previous function-list check.
- Supabase Security, Performance and Health advisors each returned zero lints. Since the application schema is not yet present, zero lints must not be represented as proof that the future application has been secured or optimized.
- The applied migration remains a default privilege hardening base only; new table RLS, grants, function execute rights and policies must be set explicitly in each future migration.
- No Production tables, rows, roles/users, buckets, functions, secrets, settings, project configuration or app deployments were changed during this audit.

### Security access matrix drafted — 2026-11-20

- Added `docs/architecture/security-access-matrix-v1.md` (commit `7dfece6b9f2770f340e2ff43a4390f04543c2f69`). It distinguishes public customer/guest, authenticated non-staff, owner, admin, manager, cashier, kitchen, rider and server-side service_role. It is a security design proposal, not RLS SQL.
- Key boundary: a valid Supabase authenticated session is not automatically a Flame Chick staff role. Business authorization must use an active controlled user_roles assignment and branch scope; never user-editable metadata.
- The owner subsequently confirmed the main role boundaries in a later section below: Admin and Owner full business access; Manager no Admin panel and no deletion rights; Cashier POS-only with rider assignment and order rejection; Rider portal-only with strict own-offer/assignment isolation. Do not use this earlier generic summary as the final matrix.
- Current-source findings: Admin allows owner/admin/manager; permanent deletes are limited to owner/admin; staff invitations and role activation changes are owner-only in the staff-admin function; order API accepts owner/admin/manager/cashier for staff order creation; kitchen can advance permitted preparation statuses; rider function provides own-job access. Production must formalize these in RLS + grants + server commands, not rely on UI buttons.
- The role access matrix is now updated with owner-confirmed Admin/Owner/Manager/Cashier/Rider boundaries. Remaining workflow clarifications are listed in `security-access-matrix-v1.md`; do not assume unconfirmed Manager POS or Cashier cancellation powers.
- The archived Demo SQL has RLS enabled across its application tables and 108 policies, but also has anonymous SELECT policies on raw public catalog tables. This is a source-level observation, not proof of a leak; Production should return an explicit public catalog projection and must not copy policies mechanically.

### Owner-confirmed role and permission policy — 2026-11-20

The user's role instructions are now the authoritative design requirements and have been incorporated into `docs/architecture/security-access-matrix-v1.md` (latest role matrix update commit `57ae617e35e3b65bc44a1089d6fc618c00a88ed8`). Do not revert to the older generic proposals above.

- **Admin (user's role) and Owner:** both receive full Flame Chick business access, including Admin panel and POS, menu/catalog, pricing, publishing, delivery fee configuration, staff administration, orders, dispatch and reports. They must remain distinct accounts so audit history identifies the actual person. “Full access” does not mean browser access to service-role secrets or Supabase credentials.
- **Manager:** must not enter the Admin panel and has no deletion capability. Manager has confirmed restricted POS access for branch operations, dispatch/reassignment and physical-return confirmation; see the owner decision below.
- **Cashier:** POS only. May process orders, assign/reassign riders and reject orders. May not hard-delete any order or other business record. Do not grant Admin panel, catalog management, staff management or system-settings powers.
- **Rider:** Rider portal only. May see/accept/decline only offers addressed to that rider and only their own active assignments. Must never see another rider's offers, assignments, customer details or private activity by changing a UUID or API request.
- **Order preservation:** do not hard-delete orders through ordinary application workflows. Rejection/cancellation/state changes update the order transactionally and append an immutable audit event with order ID, prior/new status, action, authenticated actor ID, role-at-time, server timestamp, mandatory reason where applicable and request/correlation ID. Preserve associated items, payment references, delivery history and audit events.
- **Cashier cancellation after order acceptance is not yet approved.** Until clarified, Cashier may reject a new/unaccepted incoming order but may not cancel an accepted/preparing/ready order. Admin and Owner retain full authority for audited rejection/cancellation.
- **Current implementation mismatch:** source audit found current Admin login allows `owner`, `admin` and `manager` into the Admin panel. That current behavior conflicts with the new policy. It must be changed in the Admin UI and, critically, denied by server-side APIs/database before the revised role model is released. Current source has not yet been changed for this role policy.
- **Rider lifecycle:** now owner-confirmed. Rider accepts/rejects own offer, records pickup/out-for-delivery, marks delivered (immediate order completion), or reports failed delivery and chooses return. Cashier or Manager confirms physical return. See `docs/architecture/delivery-lifecycle-contract.md`.
- **Kitchen role:** not yet confirmed for V1; do not automatically grant Kitchen broad POS access.

## 11. Implementation roadmap — continue in this order

### Stage 1 — Source hygiene and durable handoff (COMPLETE)

- Separate review branch created; source cleanup and handoff documentation committed.
- Main branch and original source repository remain unchanged.
- Static/build/runtime testing remains a known gap to complete before merge.

### Stage 2 — Production account and migration reconciliation (COMPLETE)

- Verified exact project `adkrxfnawdiljhjaavnj` in the separate Flamechic organization, Mumbai region, Free plan.
- Retrieved the exact applied migration `20261119125153_flame_chick_postgres_default_privileges_hardening` from live migration history and added its matching historical SQL file to the review branch.
- Never reapply that migration. Production still has no application schema, business data, users, Storage buckets or Edge Functions as of the last read-only inspection; recheck before any future DDL.

### Stage 3 — Schema design and security review (CURRENT)

- Continue from `docs/architecture/production-erd-v1.md`, `docs/architecture/production-schema-blueprint.md`, `docs/architecture/database-application-contract-map.md` and `docs/architecture/delivery-pricing-contract.md`.
- Resolve only decisions that materially affect table shape or server contract.
- Produce the field-level schema/migration specification, permission matrix and adversarial test plan.
- Keep Production read-only. Do not write or apply SQL yet.

### Stage 4 — Migration authoring and isolated validation (AFTER STAGE 3 APPROVAL)

- Author small ordered SQL migrations in the review branch; preserve the already-applied baseline file untouched.
- Test the complete migration chain on an isolated disposable Supabase project using the same PostgreSQL/Supabase feature set.
- Verify explicit grants required by the Production hardening baseline, RLS, composite tenant constraints, RPC EXECUTE grants, function security, indexes and advisors.
- Run negative tests as anon, authenticated users across roles/branches, and service_role. Do not treat service_role as a substitute for server-side actor authorization.
- Apply to Production only after the user separately approves the exact migration batch and exact project ref.

### Stage 5 — Edge Function configuration and security

- Review each function's authentication, authorization, tenant/branch scoping, input validation, CORS, error handling and secrets.
- Configure secrets only in verified Production. Deploy functions after schema readiness and specific approval.

### Stage 6 — Connect and test all four apps

- Connect website, POS, Admin and Rider to Production using browser-safe publishable keys only.
- Test authentication, catalog, Admin CRUD, publish/rollback, website checkout, POS online/offline delivery orders, dispatch, rider accept/reject, pickup, delivered, failure, return and role restrictions.
- Preserve catalog schema compatibility, targeted Realtime and the POS 15-second polling fallback.

### Stage 7 — Vercel previews and project wiring

- Connect four Vercel projects to the correct app root directories only after backend readiness.
- Use Preview deployments first. Resolve canonical POS/Admin/Rider domain assignments with the user before changing aliases or links.
- Keep the existing live customer website untouched until a separately approved cutover.

### Stage 8 — End-to-end verification and cutover

- Run full end-to-end tests, security checks, rollback rehearsal and backup restore test.
- Switch production traffic/domains only after a separate explicit cutover approval. Retain previous deployments/source as rollback.

## 12. Immediate next action

Stage 1 and Stage 2 are complete. Stage 3 (schema design/security review) is current. The key design artifacts are:

- `docs/architecture/production-erd-v1.md`
- `docs/architecture/production-schema-blueprint.md`
- `docs/architecture/database-application-contract-map.md`
- `docs/architecture/delivery-pricing-contract.md`
- `docs/architecture/security-access-matrix-v1.md`
- `docs/architecture/performance-security-operations-plan.md`
- `docs/architecture/menu-management-design.md`
- `docs/architecture/current-menu-baseline.md`

Next work: complete the field-level schema/column/index/constraint/RLS/grant specification using the confirmed delivery contract; then resolve remaining menu/deal/schedule/branch and Not Listed locality questions. Prepare migrations and isolated validation only after design review. The offline stale-catalog policy is resolved. No Production SQL, seeds, secrets, buckets, Functions or app deployments until the exact changes are reviewed and approved.

**New-chat instruction:** Read this file first, then read `production-erd-v1.md`, `production-schema-blueprint.md`, `production-field-level-schema-v1.md`, `source-schema-consistency-audit-v1.md`, `production-database-security-reliability-controls-v1.md`, `delivery-pricing-contract.md`, `delivery-lifecycle-contract.md`, `database-application-contract-map.md`, `security-access-matrix-v1.md`, `performance-security-operations-plan.md`, `menu-management-design.md`, and `current-menu-baseline.md`. Continue from Stage 3. Enforce owner-confirmed role boundaries: Admin and Owner full business access; Manager no Admin panel/no deletion; Cashier POS only with order processing, rider dispatch/reassignment, new-order rejection and narrow physical-return confirmation/no deletion; Rider portal only with own-offer/assignment isolation. Offline stale-catalog orders require explicit cashier/manager confirmation. Do not repeat the original repository/source audit or Production account/migration check unless the repo/project identity changes. Always update this handoff after meaningful work. Keep `main`, the original source repo and all live deployments unchanged until separate approvals.


### Owner decision — Manager restricted POS access confirmed — 2026-11-20

The user approved restricted Manager access to the POS application. This supersedes all earlier pending/awaiting-confirmation notes about whether Manager may enter POS.

**Manager may:**
- Sign into the POS application only; no Admin panel access.
- View and supervise branch operational orders and preparation/status.
- Oversee dispatch and assign/reassign riders.
- Confirm physical returned deliveries and record the return outcome/reason.
- View only the operational fields and branch-scoped history needed for these duties.

**Manager may not:**
- Access the Admin panel or its administration APIs.
- Manage categories, products, variants, modifiers, deals, menu publication or prices.
- Manage staff accounts/roles or invitations.
- Change delivery areas, listed fees, Not Listed default fee, or sensitive settings.
- Delete orders or records.
- Reject/cancel orders unless that authority is separately approved; deny by default for now.
- Access full payment reconciliation or unrelated rider/customer records.

**Other confirmed role boundaries remain:**
- Admin (the user) and Owner: equivalent full Flame Chick business access, with distinct identities and audit attribution.
- Cashier: POS only; process orders, assign/reassign riders, and reject newly received/unaccepted orders with an audit reason. Cannot delete orders. Cancellation of accepted/in-progress orders remains unapproved and denied by default.
- Rider: Rider portal only; may accept/reject only their own offers and update only their own assigned delivery. Must not view another rider's offers/assignments.
- No role, including Admin/Owner, physically deletes orders through normal business applications. Rejections, cancellations, corrections and returns are state transitions with append-only audit events.

**Return confirmation security contract:** Rider can report failed delivery/physical return; Manager confirms physical return. The confirmation must be a transactional, server-authorized command recording order/task, previous and new state, authenticated actor derived from verified JWT, actor role, server timestamp, reason/outcome and request/correlation ID. No client-supplied actor ID is trusted.

**Implementation implications:** POS route guards must admit Manager but expose only approved operational capabilities; Admin routes/APIs must reject Manager independently of UI; SQL grants, RLS, Edge Functions/RPCs and Realtime subscriptions must enforce branch scope and the same capability set. Add adversarial tests for Manager direct API/RPC calls, attempted catalog/staff/settings access, order deletion, cross-branch reads and unauthorized rejection/cancellation.

**Current Stage 3 next action:** finish field/status/API compatibility mapping against the source audit, complete RLS/grant and command-authorization matrix, and resolve remaining non-delivery decisions: rejection/failure reason requirements, Not Listed locality, publication/price authority, deal choices, schedule recurrence/branch scope, branch-specific menu needs, Kitchen/inventory scope and returned-order notification/payment treatment. Manager POS, Rider lifecycle and Website-only order quota are confirmed. Universal idempotency applies to Website and POS; POS is exempt from the customer website quota. No Production SQL or live app deployment is authorized.

## Owner decision — delivery lifecycle confirmed (2026-11-20)

The owner has now confirmed all five delivery lifecycle choices. This supersedes the earlier open delivery lifecycle questions in Section 13 and any earlier draft alternatives:

1. **Rider rejects an offer:** mark that offer rejected and return the task to the POS dispatch queue. Cashier or Manager manually assigns another rider. Do not auto-offer the next rider.
2. **Rider does not respond:** offer expires after exactly **60 seconds** from server-recorded creation and returns to POS for manual reassignment.
3. **Delivery fails:** the assigned Rider may report failure and choose to return the order. This only starts a return-pending-physical-confirmation state; it does not mean the restaurant has received the order.
4. **Delivery succeeds:** Rider marks delivered and the order completes immediately in the same transaction. No Cashier/Manager confirmation or OTP/photo proof is required in V1.
5. **Physical return confirmation:** either Cashier or Manager may confirm the returned order has physically arrived. The Rider cannot self-confirm receipt.

### Lifecycle design implications

- Keep order status and delivery-task status separate. A successful delivery is a delivered/completed order. A confirmed return is a distinct returned/failed terminal order outcome; never mark it delivered.
- Preserve each offer attempt (pending/accepted/rejected/expired), with server `offered_at` and `expires_at = offered_at + 60 seconds`. A rejection/expiry does not erase the offer; the next dispatch creates a new offer attempt.
- The database accept command must reject at or after `expires_at`, regardless of delayed background expiry processing. Use atomic row locking/conditional transitions so accept, reject and expiry cannot race into conflicting outcomes.
- Expiry processing is idempotent and updates the POS dispatch queue; missed Realtime events are recovered by POS normal fetch/15-second polling. Only the addressed Rider sees/responds to an offer.
- Rider acceptance atomically activates the single current assignment. Rider-only commands govern pickup, out-for-delivery, delivery success and failed-delivery/return intent.
- Return confirmation is a narrow POS command for Cashier or Manager, valid only after return is pending. It atomically closes the task and updates the order to returned/failed, appending immutable audit/history with task/order, prior/new states, verified JWT actor and role, server timestamp, reason/outcome and correlation ID. Duplicate confirmation must not duplicate effects.
- This specific Cashier permission does not confer Admin-panel access or general authority to cancel accepted/in-progress orders. Existing hard-delete prohibition remains for all roles.

### Updated design documents

- `docs/architecture/production-erd-v1.md`: lifecycle states, offer expiry, atomic acceptance, immediate delivered completion and return confirmation model.
- `docs/architecture/security-access-matrix-v1.md`: role capabilities; Cashier and Manager can confirm physical return, Rider cannot.
- `docs/architecture/database-application-contract-map.md`: event-to-application/database contract.

All are design-only updates on `work/production-source-audit`. No SQL migration was authored/applied, no Production schema/data/functions/settings changed, and no Vercel deployment or `main` branch change occurred.

### Next schema-design work

1. Reconcile the ERD's delivery-task, offer and assignment state model into a precise transition table, including order/task atomicity and event/audit payloads.
2. Specify exact offer-expiry execution: database-enforced 60-second acceptance cutoff plus idempotent expiry sweep/event delivery, without assuming a paid Supabase plan or depending on Realtime for correctness.
3. Complete the field-level table/column/constraint/index/RLS/grant specification and function contracts for delivery commands.
4. Finish the remaining business decisions that materially affect schema: cashier rejection reason requirement; Not Listed locality field; menu publish/price authority; deal choice model; schedule recurrence/branch scope; branch-specific menu needs; kitchen role/inventory needs. Preserve the already-confirmed decisions and do not reopen them.
5. Only after the schema specification is reviewed, create isolated test migrations. Production remains read-only until explicit approval.


## Delivery schema design checkpoint — 2026-11-20

- Added `docs/architecture/delivery-lifecycle-contract.md` (commit `5fa5392fba6968fc59996316b6c338a5c2b7f9d3`) as the field-level proposal for delivery tasks, immutable offer attempts, assignments, append-only delivery events, command authorization, transitions, expiry and adversarial tests.
- The conceptual ERD, schema blueprint and security matrix now link to/summarize that contract. The contract separates order state from task state; rider failure/return intent is not physical receipt; successful delivery completes the order immediately; confirmed physical return closes it as returned.
- Expiry correctness does not depend on a scheduler: accept checks database time against the exact 60-second deadline. A bounded idempotent expiry sweep on POS dispatch-queue fetch makes expired offers visible; optional scheduled processing is only an optimization and must be verified against the actual Free plan before use. POS polling remains the recovery path when Realtime is missed.
- No SQL migration has been authored or applied. Production remains read-only; no Vercel deployment, main branch, original source repo or live app was changed.

### Current next action

Complete the remaining field-level schema dependency matrix (tenant/branch identity, orders, order snapshots, delivery, publication, catalog and role/audit), then reconcile the outstanding business decisions: rejection/failure reason requirements; Not Listed locality field; publication/price authority; deal choice model; schedule recurrence and branch scope; branch-specific menu requirements; Kitchen role/inventory needs; returned-order notification/payment treatment. Do not reopen the five confirmed delivery lifecycle decisions or the confirmed role/offline-order policies. Once the schema spec is internally consistent, present it for review before authoring isolated test migrations. Production DDL still requires separate explicit approval.

### Schema consistency pass — 2026-11-20

- Added the detailed delivery lifecycle specification: `docs/architecture/delivery-lifecycle-contract.md`, commit `5fa5392fba6968fc59996316b6c338a5c2b7f9d3`.
- Linked the delivery contract from the Production ERD (commit `782b9d20ab458279133fd25e41027c43df817d15`). Updated the schema blueprint to mark the lifecycle confirmed (commit `cac6c3ce0b755e062104734d0456aec345d3a581`) and the security matrix with the narrow Cashier/Manager return-confirmation permission (commit `8195c32e36d5d46ce39834bce8b2c331f63c99ef`).
- Corrected superseded open-decision wording: Manager restricted POS access, Rider lifecycle and offline stale-catalog policy are confirmed, not pending. Relevant consistency commits: `4f41085bd82805f7708708250cbcef0bb2cdefee` (security matrix), `4a8a02571a4b9feb4d1805656cf72ec0181c7e43` (schema blueprint), `d655088af126a97de5d81ab44955297b7907c4a1` (ERD), and `a556e0c5a0fb1666f9db58362ab093f845d93a97` (handoff next action).
- No Production SQL, database, Supabase settings, Edge Functions, Storage, users, Vercel deployment, `main`, or original source repository was changed.

## Field-level schema + Free-plan security checkpoint — 2026-11-20

### New canonical design document

- Added `docs/architecture/production-field-level-schema-v1.md` on `work/production-source-audit`.
- File creation commit: `b7dd21ff4fd96940fd3440464c32a512bc62a3c7`.
- Verified the saved file exists, has all 21 expected sections, includes rate-limiting and Edge Function budget guidance, and contains no SQL DDL statements. Latest verified file blob SHA at verification: `19b979d77075987f62e3a7929b3ca9e3ccbc0025`.
- It defines candidate fields/types/constraints for tenant/branch, staff roles, catalog, modifiers, deals/schedules, immutable menu publications, delivery pricing, orders and snapshots, payments (without inventing a payment gateway), delivery tasks/offers/assignments/events, internal notification outbox, private rate-limit buckets, RLS/grants, indexes, migration order and tests.
- It deliberately leaves unresolved business decisions marked open; it does not seed menu data or infer GST/inventory/payment refund rules.

### Supporting documents updated

- `docs/architecture/production-erd-v1.md` — links to the field-level schema. Commit `0b4e0696823e56ac409a05d562143346528c2e35`.
- `docs/architecture/production-schema-blueprint.md` — adds Free-plan and rate-limit implications. Commit `9def86b47face3ab7fec2587aee13bf5551ae27e`.
- `docs/architecture/database-application-contract-map.md` — records function/read path budget. Commit `3fc860aba51c516423e1c96a69900280bb47644a`.
- `docs/architecture/performance-security-operations-plan.md` — records current invocation limits, rate-limit proposal, usage thresholds and official references. Commit `39472371c485ade276d11ddd668df68abac69c5a`.

### Free-plan / Edge Function design decisions

- Retain the four existing domain functions: catalog, order, delivery and staff-admin. No function-per-CRUD, no function chaining, no extra worker for V1.
- Current official Free allowance checked 2026-11-20: 500,000 Edge Function invocations/month; function count ceiling 100/project; 256 MB memory; 2 seconds CPU/request; 150 seconds worker wall clock. Invocation allowance is shared at organization usage level, so inspect usage by project. A function 401/403/429/500 still counts; CORS preflight OPTIONS is not billed.
- High-frequency POS 15-second polling and safe Rider reads should use RLS-protected Data API reads, not Edge invocations. Rider gets own-offer/assignment filtering; POS Realtime stays branch-filtered. Order History remains normal paginated fetch/manual refresh.
- Cache immutable published catalog by version/checksum. Coordinate any combined health+catalog response with an API schema-version change; preserve last-known-good POS IndexedDB cache until new cache is fully staged and atomically switched.
- Retain Supabase Auth native rate limits. The owner-approved customer phone quota is Website-only (source=website): 3 committed orders per rolling minute, 3 per rolling 10 minutes, 15 per rolling hour. POS is explicitly exempt, including POS delivery. Universal idempotency remains required for Website and POS. Any additional Rider/dispatch/staff rate limits remain test proposals, not approved Production policies. Use private HMAC subject digests where applicable; do not store raw IP/phone/email. Do not add Redis/Upstash or continuous workers at current scale.
- Candidate test thresholds for non-order actions only (not Production enforcement): Rider 20 actions/min; staff dispatch 30/min; staff invitations 5/hour. Customer website-order caps are separately owner-approved as 3/rolling minute, 3/rolling 10 minutes and 15/rolling hour per normalized phone. This supersedes earlier generic guest-order thresholds.
- Validate actual trusted client-IP header at Supabase ingress with spoofed forwarding-header tests before relying on IP rate buckets. If trust cannot be established, don't claim IP rate limiting works; use actor/phone limits and consider verified Turnstile step-up after evidence. Application 429 does not save function invocation quota; sustained volumetric abuse needs upstream/platform mitigation.
- Warning thresholds: 50%/250k invocations investigate; 70%/350k optimize; 85%/425k prepare degradation response; 95%/475k stop nonessential calls while protecting essential order/delivery writes. These are internal manual thresholds, not platform alerts.

### Safety / state

- Documentation-only changes on the review branch. No Production SQL, schema, data, secrets, Supabase settings, Auth users, Storage, Edge Functions, Vercel deployment, `main`, or original source repo was changed.
- No migration file has been created or applied. Production remains read-only.

### Next work (in order)

1. Conduct a consistency review of the new field-level specification against the current four application source contracts and existing schema/ERD. Fix any mismatched fields, enum/status values, request/response payloads or permission assumptions before writing SQL.
2. Resolve the remaining owner decisions: rejection/failure reason requirements; Not Listed locality label; menu price/publish/rollback authority; deal choice model; schedule recurrence/branch scope; branch-specific menu/pricing needs; Kitchen/inventory needs; returned-order payment/customer-notification treatment; Rider arrival event.
3. Produce the complete RLS/grant/function authorization matrix and adversarial test matrix from the field-level spec.
4. Review the schema with the owner. Only then create isolated test migrations. Check project slot availability; use local Supabase if no safe Free test project slot exists.
5. Production remains read-only until the user explicitly approves a specific reviewed migration batch.

## Source/schema audit and owner correction — website-only quota — 2026-11-20

### Correct customer order limit scope

The owner clarified that the three customer phone limits apply **only to customer website checkout**:
- 3 committed website orders per rolling minute.
- 3 committed website orders per rolling 10 minutes.
- 15 committed website orders per rolling hour.
- Keyed by server-normalized customer phone with server-side HMAC digest.
- POS orders are exempt, including POS delivery orders that use the shared Order API. Authenticated staff-entered phone/WhatsApp/manual/third-party sources are also exempt.
- Do not rate-limit POS by customer phone. The Website quota branch is invoked only for a server-verified source=website route.
- Count only successful new website orders that commit. Exact idempotent replay is free; later restaurant reject/cancel does not refund a committed order slot; invalid/rolled-back attempts do not consume it.
- This is per phone number entered, not verified human identity; no OTP/SMS requirement is being added.

### Universal idempotency is separate and applies to Website + POS

- Website retains its stable pending idempotency key and payload in sessionStorage until confirmed success.
- POS retains its stable idempotency key derived from localOrderId across network retry, page/device restart and offline resubmission.
- Both sources use server-generated canonical request fingerprints and unique database scope (restaurant, branch, source, idempotency_key).
- Exact same key + same canonical payload returns the existing order without duplicate order items, task, payment, status event or notification. Same key + changed payload returns HTTP 409.
- Retry after timeout reuses the same key; clients do not create a new key merely because the response was lost.
- Command IDs/deduplication also required for retryable status, dispatch, Rider, return, staff and catalog mutations. Notifications use unique transactional outbox keys.
- POS remains exempt from the website phone quota while retaining all idempotency, authorization, transactional and price-validation controls.

### Source/schema consistency audit

- Added [source-schema-consistency-audit-v1.md](docs/architecture/source-schema-consistency-audit-v1.md). Latest audit correction commit: 5cd9f953d8dec540b41e12c8c43900ec9a11cb90.
- Created [production-database-security-reliability-controls-v1.md](docs/architecture/production-database-security-reliability-controls-v1.md). Commit: a9ad95d50ce900ba6eb165a3fd1608333f62eb56.
- Updated [production-field-level-schema-v1.md](docs/architecture/production-field-level-schema-v1.md). Latest idempotency/quota scope commit: a4fbf4350748678e93000feee019015d8497e80b.
- Updated [performance-security-operations-plan.md](docs/architecture/performance-security-operations-plan.md). Latest quota clarification commit: f986d4b5d014a93baa197f9b75158e2f1ec7b3d5.
- Updated [database-application-contract-map.md](docs/architecture/database-application-contract-map.md). Website-only scope and reliability link commit: a91ed837e0231187eeffdf4dd4e2ebd21860fdb0.

### Security/reliability items added to the design

- Universal order idempotency: stable source-scoped keys, server canonical fingerprints, database uniqueness, transaction locks, exact replay behavior, 409 on changed payload, concurrency/ambiguous-timeout tests.
- Command idempotency for status, dispatch, Rider, return, staff, publish/rollback and payments/webhooks when implemented.
- RLS default-deny for every public app table, verified branch/tenant checks, Rider own-resource isolation, Manager Admin denial, explicit SECURITY DEFINER hardening, and explicit service_role grants after existing default-privilege revocation.
- Immutable order/item/fee/catalog snapshots; append-only status/delivery/staff audit events; no normal-app hard deletion.
- Atomic multi-row order/dispatch/return/publish commands; DB row locks and database time for transition rules.
- Transactional notification outbox with uniqueness and bounded retry; notification failure cannot roll back a committed order/delivery event.
- Bounded retry/backoff, stable offline POS localOrderId, preserve queue until server confirmation, and last-known-good catalog cache with atomic switch.
- Server-side money calculation, delivery area/default fee validation, idempotency and catalog-version checks; no client-supplied authority.
- Encrypted off-project DB and Storage backups, restore tests, additive expand/migrate/contract migrations, and security/concurrency/recovery verification gates.
- Free-plan-conscious read paths, pagination, focused indexes, narrow Realtime and four-function architecture.

### Safety and current implementation status

These are design and documentation updates only. The source audit was read-only; no application code was modified. No Production SQL/schema/data, Auth users, settings/secrets, Edge Functions, Storage, Vercel, main branch or original source repository was changed. No website quota is active yet. No universal idempotency hardening has been deployed yet; the existing source already has client order keys and an order idempotency mechanism, but the stronger canonical fingerprint, transaction-safe all-source verification and command-level idempotency remain implementation requirements. Production remains read-only.

### Next actions

1. Resolve exact application schema names/status mappings and introduce versioned DTO adapters rather than blindly renaming fields.
2. Complete the exact RLS/grant/function execution matrix and test cases against the security access matrix.
3. Define the service-only atomic order RPC: universal idempotency for Website and POS; website-only HMAC phone quota; POS bypass.
4. Finalize remaining menu/deal/schedule/branch/locality/return-payment decisions.
5. Only after owner schema review, create isolated test migrations and test against local Supabase or a verified safe test project. Production requires explicit separate approval.

## RLS, grants and Edge Function authorization matrix — 2026-11-20

- Added [production-rls-grant-function-matrix-v1.md](docs/architecture/production-rls-grant-function-matrix-v1.md), initial commit 3d7b43707f80d26c7ba763a3a2eadd809863dd5a; Manager permission corrections commits 589dd1273b3b5e3fb21b429e5173550165869888 and final Cashier-only POS order-create boundary b67356f390c539d047b81756375384405e1952ae.
- It maps public roles, all schema table groups, direct Data API grants, private service-only tables, four Edge Function action gates, RLS policy rules and adversarial verification.
- It explicitly grants full Admin + Owner business authority, denies Manager Admin API and general cashier order-processing rights, allows Manager approved branch operational monitoring/dispatch/reassignment/return confirmation, and keeps Cashier order processing/new-order rejection/dispatch/return confirmation without deletion.
- Website public order creation is the only phone-quota path. POS, including POS delivery, bypasses that quota but still uses universal order idempotency, verified staff/branch checks, server-side prices/fees and database transactions.
- Source mismatches remain documented, including the current Admin UI Manager route guard, staff-admin Owner-only behavior that must align with Admin + Owner authority, source DTO field/status differences, direct Admin REST multi-request writes and Rider return wording. No source code was changed by the audit.

### Next design/implementation gate

Finish field/status compatibility and decide the remaining business details. Then prepare a migration-specific RLS/grant inventory and SQL only for an isolated test database. No Production SQL, RLS, grants, Edge Function changes or deployments are authorized yet.


## 2026-11-20 — Customer website security threat model added

User clarified that security review must not blindly enforce only previously stated preferences or ignore additional risks. Treat security as a system-wide, defense-in-depth objective: the owner's requirements are constraints and business decisions, not a complete threat model. Independently identify threats, make security recommendations, explain trade-offs, and verify controls before claiming the website is secure. No "fully secure" guarantee.

New canonical document:
- \`docs/architecture/website-security-threat-model-v1.md\`

This document establishes a customer-website threat model covering assets and trust boundaries; public API validation; secret leakage; broken access control/IDOR; source and role spoofing; server-side price/fee validation; replay/idempotency; bot/volumetric abuse; SQL/HTML injection and XSS; CSRF/CORS; order enumeration; PII/log leakage; Storage abuse; webhook replay (future); dependency/deployment risks; database resource exhaustion; availability/backup/restore; audit integrity; security headers/CSP; release gates and tests.

Important distinctions:
- Existing owner-approved website-only quotas remain 3/minute, 3/10 minutes, 15/hour per normalized submitted phone; POS remains exempt. These controls do not prevent Edge Function invocation exhaustion or verify phone ownership.
- Evaluate trustworthy IP signals carefully; do not trust client-supplied X-Forwarded-For. Consider managed challenge only if measured abuse justifies friction/dependency/cost.
- Public site should expose published catalog only, never raw customer orders or order history. Any future customer tracking endpoint requires separate high-entropy expiring capability design.
- All prices, discounts, delivery fees, availability and state transitions must be computed/validated server-side. No browser-supplied actor, role, branch or source authority.
- Add/verify CSP, HSTS (after domain/HTTPS checks), nosniff, Referrer-Policy, Permissions-Policy, frame policy, exact CORS allowlists, cache isolation and source-map hygiene.
- Audit third-party scripts, dependencies, secrets, build artifacts, Git/Vercel permissions and deployed headers.
- No Redis/Upstash/OTP/SMS/WAF/Turnstile or other paid/dependency addition is assumed; assess cost and evidence first.
- Threat model is design only, not evidence the controls currently exist. Actual live headers, dependency/XSS audit, route security tests, isolated implementation and release testing remain outstanding.
- No live application, Production database, Supabase function/Storage policy/secret, Vercel setting, header, domain or deployment was changed. Work remains confined to documentation on \`work/production-source-audit\`.

Next recommended work: perform a focused source-level review of the customer website and public Order API for XSS sinks, unsafe DOM rendering, third-party scripts, exposed config/secrets, PII leakage, CORS/input/body bounds and cache behavior; then inspect deployed response headers and build artifacts. Keep Production read-only and do not implement or deploy changes without explicit approval.

## 2026-11-20 — Website security audit deferred until database integration

The owner explicitly deferred the detailed customer-website audit. Do not spend the current work stage auditing or modifying website code. Continue the Production database design and validation work first: schema consistency, field/status/API mapping, RLS/grants/function authorization, transactional commands, idempotency, auditability, migration safety and adversarial/recovery tests.

**Mandatory integration-stage gate:** When the project is ready to connect/attach the customer website to the database (or enable its live database-backed ordering path), remind the owner and stop before integration. Perform the full website security audit from `docs/architecture/website-security-threat-model-v1.md`, including website source, public Order API, deployed headers/build artifacts and end-to-end authorization/input/cache tests. Do not silently skip this gate, and do not claim website security based on the threat-model document alone. No website audit or code changes are authorized in the current database-focused stage.

**Current next work:** continue the database-only consistency pass: reconcile actual application DTOs and status/field names with the proposed schema using versioned adapters; identify exact command boundaries and transaction invariants; then finish the RLS/grant/function matrix and executable adversarial test plan. Resolve only business choices that materially affect schema shape. After design review, prepare isolated test migrations; Production remains read-only and requires separate explicit approval.

## 2026-11-20 — Database-first continuation and authority consistency correction

- The owner reiterated: defer the website audit until the website is being attached/connected to the database. The integration-stage security audit is a mandatory stop-gate; do not audit or modify website code during the current database-focused stage. This reminder is recorded here for future chats; no calendar date was specified because the trigger is a project milestone.
- Continue database work now: schema/DTO consistency, tenant and branch integrity, transactional command boundaries, RLS/grants/function authorization, idempotency, audit invariants, and isolated adversarial/recovery tests.
- During a targeted consistency read, found one stale sentence in `production-field-level-schema-v1.md` that still said to preserve Owner-only staff role assignment. This contradicted the owner's explicit Admin + Owner full-business-authority model and the RLS matrix. Corrected it: both Admin and Owner can invite, assign/change roles and branches, and deactivate staff; all actions remain transactionally audited and guarded against self-escalation and removal of the last active Owner. Manager/Cashier/Rider remain barred from staff administration.
- Schema correction commit: `a67ce86245d92cd4f5f7882f5166721204974637`.
- Handoff reminder/gate commit: `53adbe2baf140e91c98ec1fd01b0f8e92f9c901e`.
- No website audit/code change, application code change, SQL migration, Production DDL/data/settings change, Edge Function deployment, Storage change, Vercel deployment, `main` change or original-repository change was made.

**Next database-only action:** continue targeted cross-document consistency review, starting with staff-role and tenant/branch constraints, then catalog publication/version integrity and order/delivery transaction boundaries. Record each correction in the canonical design docs and this handoff. Do not begin migrations until the schema and authorization contracts are internally consistent and reviewed; any test migration must be isolated from Production.

## 2026-11-20 — Database integrity review progress

Continued database-only review as requested. Re-read the canonical handoff, field-level schema, ERD, delivery lifecycle contract, application/database contract map and RLS/function matrix before making targeted edits. No broad source rescan and no website audit were performed.

### Changes committed on `work/production-source-audit`
- `d66a26236696a281a54443d763e58600296fb4df`: aligned the contract map's staff-admin target with Admin + Owner authority and explicitly recorded unresolved branch-specific catalog/pricing scope.
- `7b97e79f96b208bfea2be38d78d5c28cccca068b`: strengthened field-level schema with Admin/Owner catalog publish authority, atomic publication pointer/revision requirements, trusted canonical snapshot checksum, strict listed-area/Not-Listed consistency, and bounded/versioned server-side idempotency fingerprint requirements.
- `8fb9b2f643be497180f202a32c1fdfc9ace8d92b`: serialized last-active-Owner protection with a restaurant-level staff-authority lock to prevent concurrent demotion/deactivation races.
- `db4410242ffe1d55d5caaa4aa49999788be0e234`: documented staff invitations as a recoverable idempotent workflow across Supabase Auth and PostgreSQL; no false claim of one cross-system ACID transaction.
- `d6e93fc37d64a415de17ec97b56597c2e46c4010`: prevented anonymous website idempotency replay from becoming an order-data disclosure/lookup mechanism.
- `84a1c2d74c27b6cfd9740e7a6ceb18f133a5b71c`: added `docs/architecture/database-integrity-review-v1.md` with tenant/branch invariants, catalog/order/delivery/staff transaction rules, adversarial tests and schema-freeze blockers.

### Key findings / blockers before schema freeze
1. Define how the public website resolves exactly one branch; never trust arbitrary browser branch IDs.
2. Decide whether menu/prices/availability are restaurant-wide or branch/channel-specific; current proposal has restaurant-level publication pointer but branch-level delivery pricing.
3. Confirm deal choice structure, Not Listed locality input, returned-order payment/notification behavior, arrival event, POS local-only order scope and staff role multiplicity.
4. Validate that every composite FK, RLS predicate, grant, SECURITY DEFINER execution grant, command transaction and audit/outbox effect is represented in executable migration tests.

### Next database work
- Continue targeted contract review for role multiplicity, branch resolution and catalog publication scope.
- Reconcile decisions that alter key structure before schema freeze.
- Then create a clean migration plan and test only on a verified isolated database. Production remains read-only and requires separate explicit approval.

### Safety / deferred website audit
The customer website security audit remains deferred until the website is about to be attached to the database. At that milestone, stop and run the complete website threat-model audit before integration. No website source was audited or changed in this step. No SQL/migration, Production schema/data/Auth/settings, Edge Function deployment, Storage, Vercel, `main`, or original repository was changed.

## 2026-11-20 — Customer drop-off pin scope clarified

Owner clarified that Flame Chick will **not** collect Rider live location and does **not** want continuous customer location tracking. The earlier customer live-location draft was therefore superseded.

### Approved future feature
- Customer may optionally provide one fixed delivery destination pin: either one-time device coordinate (with browser permission) or manually placed map pin.
- Written delivery address remains required; pin is optional and declining location permission never blocks checkout.
- Assigned Rider and authorized POS staff may view that fixed pin and open a Google Maps directions link generated by the server/app from validated latitude/longitude.
- Store at most one current pin per delivery order in private `app_private`, bound by composite tenant/branch/order/task keys. No arbitrary customer-supplied maps URL.
- Rider can read only their own current active assignment; POS access is role/branch-scoped. Reassignment immediately removes previous Rider access.
- No Rider GPS, continuous customer GPS, location sessions, update streams, movement history, background tracking, location polling, location Realtime channel, geofencing or route tracking.
- Proposed precise-coordinate retention is 24 hours after terminal delivery state; confirm operational/legal need before implementation.

### Documentation
- New canonical design: `docs/architecture/customer-dropoff-pin-data-contract-v1.md` — commit `97188d00922ea0ad2cf1985f5ecb4a5bebfd0bb6`.
- V1 product decisions updated with the static drop-off pin rule — commit `343ed113b4d8f16441dbe8dbbfebcfc218316555`.
- The previous `docs/architecture/customer-live-location-data-contract-v1.md` is an obsolete draft. Do not implement it; the new static drop-off pin contract supersedes it. If possible, rename/archive it in a later docs hygiene pass; no live tracking design should remain normative.

No application code, SQL/migrations, Production schema/data/settings, Edge Functions, Realtime, Vercel, `main`, or original source repository was changed. Website security audit remains deferred until immediately before website/database integration and is a mandatory stop-gate.

**Next database action:** incorporate the static drop-off location row and narrow Rider/POS read permissions into the canonical ERD and RLS/function matrix. Do not add any live tracking or location-stream structures. Continue documentation/test design first; Production remains read-only.


## 2026-11-20 — Static customer drop-off pin integrated into database design

Completed the next database-only step for the owner-approved one-time customer delivery pin. Re-read the handoff and canonical schema, ERD, RLS matrix, integrity review, product decisions and drop-off pin contract before editing. No website audit was performed.

### Exact approved feature
- Customer may optionally share one fixed delivery destination pin using one-time device coordinates or a manually placed map pin.
- Written delivery address remains required; skipping the pin or denying GPS permission must not block checkout.
- The assigned Rider and authorized POS staff can retrieve the same point and open Google Maps directions generated from validated coordinates.
- No Rider GPS/live location, no continuous customer tracking, no location update streams, no movement history, no geofencing, no location Realtime, no polling, no background tracking.
- Coordinates are private and bound to the exact restaurant, branch, order and delivery task. At most one current pin per delivery.
- Rider can read only their current active assignment; reassignment removes the previous Rider's access. POS Manager/Cashier access is branch-scoped; Admin/Owner access follows restaurant-wide business authority.
- Public clients cannot read private coordinates. Optional pin writes are part of the existing validated website order transaction; no direct table write or separate location endpoint.
- Google Maps URL is generated from validated coordinates; arbitrary customer-provided URLs are never persisted/opened.
- Proposed precise-coordinate retention is 24 hours after terminal delivery outcome; confirm support/legal needs before implementation.

### Documentation updated
- docs/architecture/customer-dropoff-pin-erd-authorization-addendum-v1.md — commit d9625236ece0110e8647e9e767502dd57ec6d780.
- docs/architecture/production-erd-v1.md — ERD relationship extension, commit 3d4bbd259865faa9b74afc765db1b118ef7b13ee.
- docs/architecture/production-field-level-schema-v1.md — private table/constraints/transaction/retention, commit 7b8ed35fb05314efcc5b5512fcf5d024d2aa29a9.
- docs/architecture/production-rls-grant-function-matrix-v1.md — no direct grants; narrow Rider/POS read rules, commit 23e4ab00c45b8ddb6434ffa3c0260555965f6212.
- docs/architecture/database-integrity-review-v1.md — integrity invariants and adversarial tests, commit fc3dd7affa88430ea1255d8e84e3e48f97420e20.
- docs/architecture/customer-live-location-data-contract-v1.md — explicitly marked OBSOLETE / DO NOT IMPLEMENT, commit 668b746718bb369d217d17820daab92eb15dde0f. Use only the static drop-off pin docs as normative.
- This handoff entry records the integration.

### Remaining design checks
- Confirm whether Admin/Owner can access pin after terminal state for customer support; default is no Rider access and operational POS access ends with terminal task.
- Confirm 24-hour coordinate retention against actual support/legal requirements before migration.
- During SQL design, ensure matching composite unique keys exist on orders/tasks to support tenant/branch/order/task foreign keys without weakening isolation.
- Add precise pin only to the authorized Rider/branch POS delivery-detail projection; verify existing Delivery API DTO does not accidentally return customer coordinates to any other role.
- Website security audit remains a mandatory stop-gate immediately before attaching website to database.

No application source, SQL migration, Production schema/data/Auth/settings, Edge Function, Realtime publication, Storage, Vercel, main, or original source repository was changed. Production remains read-only.

**Next database-only step:** complete a cross-document consistency check for the static pin design and then proceed with the wider migration-readiness/test plan. Do not implement continuous location tracking.



## 2026-11-20 — Database V1 consistency and migration-readiness review

Completed a database-only consistency pass across the canonical field-level schema, ERD, RLS/function matrix, product decisions, delivery lifecycle/pricing contracts, integrity review and existing handoff.

### Resolved design now reflected in schema/ERD/RLS
- Website branch resolution: one eligible branch auto-resolves; multiple eligible branches require customer choice; zero fail closed; branch ID is revalidated server-side.
- Restaurant-wide products/deals/base prices with branch-specific variant/deal availability and delivery pricing. Orders bind publication version and branch availability revision. No branch price override in V1.
- One role identity per user per restaurant. Manager/Cashier/Rider may hold same role in multiple branches; Admin/Owner is restaurant-wide and exclusive. Same-role-across-branches requires serialized command + database guard; partial unique index alone is insufficient. Last active Owner protected under restaurant lock.
- Curated deal choices only, explicit non-negative surcharge, no category pools/free-text substitutions; ambiguous variant resolution rejected.
- Returned order settlement: COD not collected -> closed-uncollected/no refund; actual collection immutable; refund is a separate append-only ledger entry only after payout, Admin/Owner only, idempotent and locked against over-refund.
- Optional fixed customer drop-off pin only; no Rider GPS or continuous customer tracking.

### Documents updated
- `docs/architecture/production-field-level-schema-v1.md` — branch capabilities, role identity/consistency, branch availability overlays/revision, payment collection/refund ledger and remaining open holds. Latest commit `3c8c0e362da3b4a67d10d619dc926585b5e08590`.
- `docs/architecture/production-erd-v1.md` — resolved decisions and remaining true open questions. Commit `3d85728c3731cf2cf00c6c3ca47408d97476ef60`.
- `docs/architecture/production-rls-grant-function-matrix-v1.md` — role/branch invariants, branch availability and payment/drop-off access controls. Commit `74e27f33c98abd678d57c5f13a680a3bf1905ffd`.
- `docs/architecture/database-integrity-review-v1.md` — reconciled resolved decisions, blockers and new concurrency/privacy tests. Commit `fe8df898cfb4bdca6dd164ece69d54673f5e2a65`.
- New `docs/architecture/database-v1-migration-readiness-review.md` — consolidated security baseline, migration sequence, engineering blockers, test plan and Production boundary. Commit `9a1a1d4069f011df2950fb3964e577cc2c3bbc05`.

### Remaining genuine holds
1. Not Listed locality/mohalla label in addition to full address.
2. Deal schedule recurrence/overnight/timezone/overlap/branch semantics.
3. Kitchen role approval and exact access (deny by default).
4. Ingredient inventory (excluded unless approved).
5. Rider arrival-at-restaurant as separate event vs pickup next.
6. Drop-off pin retention (proposed 24 hours after terminal state) and exceptional Admin/Owner access after terminal state.
7. Exact legacy source/status/fulfillment/payment DTO mapping and API versioning.
8. Website security audit remains intentionally deferred, mandatory immediately before website/database integration.

### Migration-readiness outcome
The design is ready for the next **controlled DDL specification and isolated migration prototype**, not Production. Next begin with read-only verification of the already-applied baseline, then write exact SQL for private schema/privilege rules, tenant/branch keys and identity/role foundation. First confirm an isolated local/test database; do not use Production for tests. Verify backup/restore of both PostgreSQL and Storage. Production remains read-only and every Production change requires separate explicit approval.

No SQL migration was created or applied. No app source, Edge Function, Auth, Storage, Realtime, Vercel, main or original source repository was changed.



## 2026-11-20 — Batch 0 read-only Production baseline verified

After the migration-readiness review, performed read-only verification against Flame Chick Production project ref `adkrxfnawdiljhjaavnj`.

Verified:
- Project ACTIVE_HEALTHY; PostgreSQL 17.12.0; Mumbai ap-south-1.
- Exactly one application migration: `20261119125153 flame_chick_postgres_default_privileges_hardening`. Never reapply.
- No application base tables in `public`; `app_private` schema does not exist yet.
- No app tables published to Realtime.
- Only public routine is `public.rls_auto_enable()`; its current EXECUTE ACL is postgres only.
- Security, performance and health advisors each returned zero lints during this read-only check.
- Extensions observed: pg_stat_statements, pgcrypto, plpgsql, supabase_vault, uuid-ossp.
- Public schema USAGE exists for anon/authenticated/service_role; this is not itself table DML access.

**Important residual risk confirmed:** pg_default_acl still has broad anon/authenticated/service_role defaults for objects created by internal role `supabase_admin` in public. The applied hardening has removed application-role defaults for objects created by normal `postgres`, but does not remove the internal `supabase_admin` defaults. No application tables currently exist, so no application data exposure was observed. Before first migration, prove migration sessions create application objects as `postgres`; verify object owner, ACL and RLS on every created object. Never create Flame Chick application objects as `supabase_admin`. Do not try to alter Supabase-managed internal defaults without a supported approved route.

Read-only queries and advisors only. No SQL writes, migrations, Production settings, app source, functions, Auth, Storage, Realtime, Vercel or deployments changed.

### Current readiness status
- Database V1 business decisions reconciled.
- Migration-readiness review written.
- Batch 0 read-only baseline verified.
- Production remains read-only; zero advisor lints are not proof of future schema security.
- Next: prepare the exact DDL/constraint/index/trigger/function/grant specification for private schema, tenant/branch foundation and role identity. Before isolated testing, confirm the local/test environment and verify migration execution role. No Production SQL without separate explicit approval.



### Follow-up consistency corrections and latest verification

- Application/database contract map updated to remove resolved business questions from its open list and align branch catalog/role/payment decisions — commit `bf5e50e6299cb865d83ddb648ade8fc7e8bf3398`.
- Field-level schema restored explicit cross-links/reminders for the website-only quota, universal Website/POS idempotency and static drop-off pin after the V1 open-decision section — commit `f9f717046dd02cfc9f00010f8ac85f11ca8202fc`.
- Migration-readiness report appended with actual Batch 0 read-only Production findings and the internal `supabase_admin` default-ACL caveat — commit `348041f9df6a48d334f00c8cc6f658c3b1377bb1`.
- Latest readiness report path: `docs/architecture/database-v1-migration-readiness-review.md`.
- Latest handoff commit after recording Batch 0: `ba0ad951b68f41dfc8054d26f1a807671c386b30`.

The nine principal schema/readiness/location/handoff documents were fetched again after edits. Core branch/role/payment/pin decisions and Batch 0 findings were verified. Some simple keyword checks were inconclusive because headings/phrasing differ; content was inspected directly where needed. No SQL writes were made.



## 2026-11-20 — Foundation DDL specification prepared (Batches 1–3)

Prepared `docs/architecture/database-v1-ddl-spec-batches-1-3.md` — commit `bef7937c885b44599a28d5a75426c67f34abb2c6`, then tightened invitation parent keys and role lifecycle consistency — latest commit `024924d932a91dab42b28d2ba99e1c1d5f9d0638`.

The specification covers:
1. Private `app_private` schema, privilege boundary, postgres-owned default ACL expectations and exact public RPC wrapper policy.
2. Restaurant/branch tables, website eligibility flags, composite tenant keys and no seed data.
3. User profiles, one-role-per-user/restaurant rule, same-role multi-branch assignments, serialized role changes, last-active-Owner protection, append-only staff audit and normalized private invitation workflow.

No SQL migration file has been created or applied. The document is a reviewed DDL specification, not executable SQL.

### Test-environment constraint
The current execution environment did not expose a local Supabase CLI, Docker or psql binary. Do not create a Supabase cloud branch/project without checking Free-plan availability/cost and obtaining the required user confirmation. The Production project must not be used as a migration test target.

### Next action
Before turning this specification into SQL migrations, establish a verified isolated local/test database and prove migrations run as `postgres`, not `supabase_admin`. Then implement/test Batch 1 first, inspect object ownership/default ACL/RLS/grants, and continue to Batches 2–3 only after passing. Website audit remains deferred until immediately before website/database integration.



## 2026-11-20 — Owner confirmed migration execution-role safeguard

The owner agreed to the following mandatory rule for all Flame Chick application migrations:
- Run migrations using the normal `postgres` migration owner role.
- Never create Flame Chick application objects as internal `supabase_admin`.
- After every migration, verify object ownership, RLS enabled state for exposed tables, table/schema grants, function EXECUTE ACLs and default ACL behavior.
- If the migration session role cannot be proven to be `postgres`, stop before applying SQL.
- Do not attempt unsupported changes to Supabase-managed internal `supabase_admin` defaults.

This is an owner-confirmed safety gate, not an instruction to change Production. Production remains read-only unless separately approved.



## 2026-11-20 — Isolated database test-environment assessment

No database test environment has been created and no SQL has been executed.

Execution environment inspection:
- Linux x86_64, kernel 6.18.57.
- glibc 2.41.
- Node.js 22.16.0 and npm available.
- Supabase CLI, Docker, Podman, psql and pg_isready are not installed.
- Docker socket unavailable.
- Approximately 5.8 GiB RAM and 30 GB free disk at inspection time.
- Attempt to query the npm registry for the current Supabase CLI timed out; no CLI installation was performed.

Current safe route:
- Supabase documents an experimental native local runtime for Linux x86_64/arm64 that does not require Docker, provided the CLI version is at least 2.119.0 and experimental stack mode is enabled.
- This execution environment meets the documented OS/architecture/glibc floor, but the runtime has not yet been installed or tested.
- Hosted Preview Branching is not included in the Supabase Free plan and can incur compute/usage charges. Do not create a hosted branch or incur cost without explicit review and approval.
- Prefer the no-cost local native runtime. If the CLI cannot be obtained or the runtime proves unsuitable, stop and present alternatives before using any cloud resources.

Next action:
1. Obtain the official current Supabase CLI without changing the application repository or Production.
2. Verify CLI version and native-runtime support from official documentation.
3. Initialize/use a local-only test stack in a disposable workspace, not the Production-linked project.
4. Test Batch 1 before proceeding to Batches 2–3.
5. Record test results and update this handoff after each meaningful milestone.

Production remains read-only. No migration files were added to the deployable migrations directory, no test branch/project was created, and no application SQL was applied.


## 2026-11-20 — Batch 1 rollback-only privilege probe

The owner approved proceeding carefully against the connected Flame Chick Supabase project because it is pre-launch, has no business data/application tables, and is on the Free plan. The connected project was used only for disposable, rollback-only SQL probes—not as a persistent application schema deployment.

### Read-only preflight
- Project `adkrxfnawdiljhjaavnj` ACTIVE_HEALTHY, PostgreSQL 17.12, Mumbai `ap-south-1`.
- SQL execution identity verified as both `current_user=postgres` and `session_user=postgres`.
- Existing migration remains exactly `20261119125153 flame_chick_postgres_default_privileges_hardening`; it was not reapplied.
- No application relations exist in `public` or `app_private`; `app_private` absent.
- Existing `ensure_rls` event trigger and `public.rls_auto_enable()` were inspected read-only; no trigger/function altered.
- Existing broad `supabase_admin` default ACL caveat remains; application migrations must never run as `supabase_admin`.

### Rollback-only probe results
- Probe A used a uniquely named temporary schema, schema revokes and schema-specific default ACL revokes, created disposable table/sequence/function/type, then intentionally raised an exception.
- Probe A showed client schema USAGE/table SELECT/sequence USAGE denied, but client function EXECUTE and type USAGE unexpectedly remained **true** due PostgreSQL's implicit global PUBLIC defaults.
- Probe B repeated the test with global postgres-creator default revokes for function EXECUTE and type USAGE from PUBLIC, plus private-schema role-specific revokes. All tested client privileges were **false** and every disposable object owner was postgres.
- Both probes intentionally rolled back. A follow-up read-only check confirmed the probe schema and relations do not exist and no probe default ACL changes remain. No persistent DB change was made.

### Specification correction
- Corrected `docs/architecture/database-v1-ddl-spec-batches-1-3.md`: Batch 1 now calls for global default revocation of implicit PUBLIC EXECUTE on future postgres-created functions and PUBLIC USAGE on future postgres-created types, plus private-schema-specific client role revokes.
- Important scope: these global defaults affect all future objects created by postgres in every schema. Any intentionally callable public RPC must receive explicit reviewed EXECUTE grants.
- Detailed report: `docs/architecture/batch1-rollback-privilege-probe-2026-11-20.md`.

### Advisor results and boundaries
- Supabase Security Advisor: zero lints.
- Performance Advisor: zero lints.
- Health Advisor: zero lints.
- These checks do not replace custom privilege tests.
- No migration applied, no persistent schema/default privilege change, no business data write, and no Auth, Edge Functions, Storage, Realtime, website, POS, Rider, Vercel or deployment changes.

### Next
Review the broader implications of the global function/type default revokes and test explicit public RPC grant behavior in another rollback-only probe. Then complete Batch 1 acceptance tests. Do not persist the foundation schema until the corrected specification and all test cases are reviewed. Production/live launch safeguards and the deferred website audit remain unchanged.



## 2026-11-20 — Explicit public RPC grant probe

A second rollback-only test validated the public wrapper permission pattern:
- Created a disposable SECURITY INVOKER function in `public` as `postgres`.
- Explicitly revoked EXECUTE from PUBLIC, anon and authenticated.
- Explicitly granted EXECUTE only to service_role.
- Verified PUBLIC ACL entry absent; anon=false; authenticated=false; service_role=true; owner=postgres; SECURITY DEFINER=false.
- All assertions passed. Intentional exception rolled back the function.
- Follow-up read-only check confirmed the probe function does not exist.
- Security, Performance and Health advisors each returned zero lints.
- Detailed report: `docs/architecture/batch1-public-rpc-grant-probe-2026-11-20.md`.

### Current Batch 1 status
The two key PostgreSQL default-privilege semantics are now experimentally validated:
1. Global default revokes are required to suppress implicit PUBLIC EXECUTE on future postgres-created functions and PUBLIC USAGE on future postgres-created types.
2. An explicitly granted public SECURITY INVOKER wrapper can be callable by service_role while remaining unavailable to PUBLIC, anon and authenticated.

No persistent DB changes were made. The project remains pre-launch and has no application tables. Next: complete the Batch 1 acceptance matrix with rollback-only probes for schema exposure, PostgREST exposure, Realtime publication absence, default ACL behavior for all object types, and exact ownership; review whether global function/type default revokes have any implications for Supabase-managed objects created by postgres before preparing the first persistent foundation migration. Do not proceed to Batch 2/3 until Batch 1 acceptance passes and the owner has reviewed the migration plan.


## 2026-11-20 — Batch 1 acceptance probe

### Disposable DB acceptance test
A single rollback-only acceptance probe created a uniquely named temporary schema plus table, sequence, function and enum type; applied candidate schema-specific defaults and the tested global PUBLIC revokes; enabled RLS on the disposable table; and asserted effective permissions/ownership/Realtime membership.

All assertions passed:
- anon/authenticated/service_role have no schema USAGE, table SELECT/INSERT/UPDATE/DELETE, sequence USAGE/SELECT/UPDATE, function EXECUTE or custom type USAGE.
- Schema and all objects owned by postgres.
- RLS enabled on the disposable table.
- No Realtime publication membership.
- No PUBLIC EXECUTE on the test function or PUBLIC USAGE on the test type.
- Intentional exception rolled back all DDL/default ACL changes. Read-only verification confirmed probe schema absent, zero probe relations, app_private absent, zero Realtime tables, and zero application relations in public/app_private.

### Additional platform observations
- Realtime publication is not set to publish all tables and currently contains zero published tables.
- Existing postgres default ACL rows include public and storage. The global revokes remove implicit PUBLIC defaults; they do not remove existing explicit schema-specific storage grants to anon/authenticated/service_role. Supabase-managed storage ACLs are not to be modified as part of Batch 1.
- Existing supabase_admin default ACLs remain broad across Supabase-managed schemas. Never create Flame Chick application objects as supabase_admin.
- Supabase Data API exposed-schema configuration cannot be proven through available SQL catalog access. Supabase docs say custom schemas must be separately added in Project Settings → API → Exposed schemas. Manual gate: verify app_private is not exposed, and after its creation test negative PostgREST access.
- Existing ensure_rls event trigger must not be assumed to cover app_private. DDL spec now explicitly requires RLS enabled on each app_private table as defense in depth.

### Specification and report
- Updated DDL spec with manual API exposure verification and explicit private-table RLS requirement.
- Detailed report: `docs/architecture/batch1-acceptance-probe-2026-11-20.md`.
- Advisors after rollback: Security 0, Performance 0, Health 0.

### Decision
Database-side Batch 1 rollback-only acceptance probe passes. This is not approval to persist the migration yet. Before persistent foundation DDL: manually verify Data API exposed schemas, review final migration SQL, and establish a suitable recovery/backup plan. Production schema remains empty; no persistent database changes, no Auth/Edge Functions/Storage/Realtime/Vercel/app code changes.


## 2026-11-20 — Batch 1 pre-deployment review, candidate SQL and recovery plan

### Dashboard/API exposed-schema gate
- The currently connected browser Dashboard tab was inspected read-only. It belongs to the separate organization `hfp supabase` (org ref `xzdklhvmheiewpnnqgsa`) and lists Flame Chick Demo, HFP and Pizza Bite projects; it is NOT the `Flamechic` organization (`ydlbinhyoutdqueilxnd`) containing Flame Chick Production.
- Therefore no API exposed-schema setting was inspected or changed. Do not use the HFP org tab as evidence. Correct production Dashboard path still must be checked: Project Settings → API → Exposed schemas; `app_private` must not be listed.
- The SQL integration remains connected to Flame Chick Production ref `adkrxfnawdiljhjaavnj` for read-only and rollback-only database checks.

### Important narrowing of privilege plan
- Initial rollback-only probes showed schema-specific default ACL revokes do not remove PostgreSQL implicit global PUBLIC EXECUTE on new functions or PUBLIC USAGE on new types.
- A prior proposed global revoke for postgres-created functions/types would affect every schema, not only Flame Chick `app_private`. On review, this broad global change is rejected for Batch 1.
- Candidate design is now narrow: schema-specific defaults for app roles, private schema has no client USAGE, and every future `app_private` function/type migration must immediately revoke PUBLIC and all client roles on that exact object and assert effective permissions. Public RPCs receive only exact explicit grants after review.
- DDL specification updated accordingly. This is a deliberate correction: previous acceptance probe proved global revokes work, but not that global scope is appropriate for this project.

### Candidate SQL and recovery
- Added review-only candidate SQL: `docs/drafts/batch1-private-schema-bootstrap-candidate.sql`. It is NOT under `supabase/migrations`, has not been applied, and creates only the empty `app_private` schema plus scoped defaults.
- Added recovery plan: `docs/operations/database-batch1-recovery-plan.md`.
- Supabase Free plan does not include automatic daily database backups per current official documentation. Before persistent migration, preferred protection is a Supabase CLI schema-only logical dump stored encrypted off-site; available environment currently has no Supabase CLI, Docker or pg_dump, and no backup artifact has been created.
- If external backup cannot be created, this limitation must be explicitly accepted before the schema-only transactional change. Candidate is intentionally narrow and empty; recovery uses a guarded `DROP SCHEMA ... RESTRICT` only while no objects exist. Never use CASCADE.

### Current status / next gate
- Historical pre-apply status (superseded): Batch 1 has since been applied and verified as recorded at the top of this handoff. Do not treat this earlier checkpoint as current.
- Historical pre-apply gate (superseded): the user later confirmed Exposed schemas are exactly `graph_ql` and `public`, approved applying Batch 1 without an external dump, and Batch 1 was applied and verified.


## 2026-11-20 — User-confirmed API exposed schemas and exact candidate rollback

### API exposure gate
User checked the correct Flame Chick Production Project Settings → API screen and reported exactly two exposed schemas: `graph_ql` and `public`. `app_private` is absent. Treat this as user-confirmed Dashboard evidence; no setting was changed.

### Exact candidate transaction test
Executed the current candidate SQL file's statements against connected Production, changing only its terminal `COMMIT;` to `ROLLBACK;` so the entire candidate transaction was reverted. This was a rollback-only rehearsal, not a migration apply.

Post-test read-only verification:
- `current_user=postgres`, `session_user=postgres`.
- `app_private` does not exist.
- app_private default ACL rows: 0.
- app_private Realtime publication rows: 0.
- public application relations: 0.
- no additional application migration history row beyond the existing baseline.

This confirms the candidate can execute under the connected role and its schema/default ACL statements roll back cleanly. It does not prove PostgREST negative request behavior, because no schema was left behind to test; however user-confirmed exposed-schema configuration already excludes app_private.

### Decision status
The exposed-schema gate is now satisfied. Exact candidate rollback rehearsal passed. Persistent Batch 1 remains unapplied pending explicit user authorization to create the empty private schema and its scoped default ACLs. External encrypted backup has not been produced: this environment does not provide Supabase CLI, Docker or pg_dump. Because the target is empty and Batch 1 is schema-only, this is a low-impact change, but user must explicitly accept proceeding without an external dump or arrange a dump first.

No Auth, Storage, Realtime, API settings, Functions, secrets, Vercel or application code changed.


## Batch 2 review artifacts

- DDL spec review/tightening commit: `a1916ac74c20568a4a967e15d5e2b16f20021449`.
- Field-level tenant/branch alignment commit: `f752603a1337be948e4734be04d96c992d2de9d7`.
- Handoff Batch 2 review record commit: `0245fc66ae84f59fdb12951f7f1168ffdf644769`.
- Batch 2 remains design-only. No SQL migration file has been created and no Production DDL has been executed.


## 2026-11-20 — Batch 3 candidate complete (NOT applied)

Candidate: `docs/drafts/batch3_staff_identity_roles_candidate.sql` (commit `c336e74202d335dc71857eacc452f892f56042dc`). Acceptance review: `docs/drafts/batch3_staff_identity_roles_acceptance_review.md` (commit `8e95b40d6d4d2d00d220daa0b041883339934f0f`). Working branch: `work/production-source-audit`.

Five candidate tables: `public.user_profiles`, `public.user_roles`, `public.staff_role_audit`, `app_private.staff_invitation_requests`, and `app_private.staff_invitation_branch_targets`. The design enforces one active role identity per user/restaurant, same-role multi-branch operational assignments, restaurant-wide Admin/Owner, postgres-only initial bootstrap, serialized role changes, last-active-Owner protection, append-only role audit, tenant-safe branch FKs, and a recoverable private Auth invitation workflow. All five tables are RLS-enabled, postgres-owned, deny-by-default, without client grants, policies, or Realtime membership; app_private remains unexposed.

Disposable DDL-only and behavioral rollback tests passed. They covered bootstrap, actor checks, role conflicts, multi-branch role assignments, cross-tenant branch rejection, last-Owner guard and transfer, profile deactivation, invitation target consistency, Auth email confirmation, duplicate open invitations, audit immutability, and TRUNCATE denial. Every test was rolled back. Follow-up Production state: 0 Auth users, 0 restaurants, 0 branches, 0 Batch 3 tables; migration history unchanged (baseline, Batch 1, Batch 2 only).

**Remaining gate:** true parallel two-session testing of concurrent last-Owner changes has not been performed; run in isolated staging before Production approval. The Staff Admin API, JWT actor derivation, invitation orchestration, projections and exact command grants are later work. **Batch 3 has NOT been applied. Separate explicit owner approval is required.** No app source or Vercel settings/deployments changed.


## Next catalog implementation handoff

The core catalog schema and all 15 FK indexes are applied and independently verified in Production. The next work is the secure Admin/Owner catalog authoring API, not enabling the legacy Admin direct REST writes. See `docs/handoffs/2026-11-21-secure-catalog-authoring-api.md` for the source audit, Production state, command boundaries, publication design, and security stop-gates. The catalog UI remains disabled; no catalog rows are seeded and no catalog Edge Function is deployed.


---

## CURRENT OVERRIDE — 2026-11-21: combo deals and time-based offers design

This section supersedes earlier statements that deal structures and schedules were still awaiting domain design.

Owner agreed to extend the menu foundation for combo deals, customer-selected components, scheduled offers and broader promotions. Reviewed design committed at:

- `docs/architecture/catalog-deals-promotions-scheduling-v1.md`
- Design commit: `0f7c026b4d1a6a7e6b330698f98b0de0746a831e`
- Updated secure catalog handoff commit: `174fd8b1a3dbacbe2fa4a1c901a75de5103d7049`

### Approved design scope

- First-class combo/deal entities, purchasable deal variants, component groups, exact product-variant allowlists, quantities, required/optional choices and explicit per-choice pricing.
- Fixed-price bundles and base-plus-selected-items bundles; included, fixed surcharge and selected variant price treatments.
- Existing product modifier groups remain available within deal components (e.g. crust, spice, toppings, sauces).
- Separate promotion domain for percentage, fixed amount and fixed price discounts, target scopes, Website/POS channels, coupons, branch scope and deterministic stacking.
- Reusable schedules with explicit IANA timezone, multiple weekday windows, overnight windows, effective dates, one-off date/time windows, branch override/fallback and clear boundary semantics.
- Database-time runtime schedule evaluation; no cron jobs toggling deal active flags.
- Immutable publication snapshots include deal/promotion/schedule definitions; checkout re-evaluates eligibility and all prices server-side.
- Historical order receipt snapshots preserve exact deal selections, modifiers and discounts after later catalog changes.

### Safety and exclusions

- No direct app-role table grants or permissive policies; RLS remains deny-by-default.
- Admin/Owner only authoring; verified actor from JWT and server-side membership.
- Atomic aggregate writes, expected draft revision, idempotency and append-only audit.
- No client-calculated prices or discounts; missing price rules are never treated as free.
- Promotion usage caps require a future atomic order-linked redemption ledger; do not expose them before order transaction integration.
- GST remains deferred. Inventory, allergens, BOGO, loyalty, referral and customer-segment promotions are not included in this slice.

### Current execution truth

This is design-only. No new Production tables, migrations, RPCs, Edge Functions, UI changes, seed data or deployments have been made. Production remains at the previously verified 11 empty catalog tables and 15 FK indexes, all catalog tables deny-by-default. Continue on `work/production-source-audit`; do not touch main, create a Supabase branch, upgrade the plan or apply Production DDL.

### Next stage

Prepare a review-only migration candidate on the working branch from the design contract, including deal/promotion/schedule entities and publication integration. Then run isolated/rollback-only structural, pricing, schedule, security and concurrency tests. Review the exact migration and recovery plan before any separate request for Production approval. Keep Admin catalog/deal/promotion UI disabled until secure commands and publication are complete.


## 2026-11-21 — Menu-specific live schema reconciliation

**Source of truth:** uploaded upcoming Flame Chick menu and detailed read-only reconciliation at \`docs/handoffs/2026-11-21-menu-schema-reconciliation.md\`.
**Architecture update:** \`docs/architecture/flame-chick-menu-driven-catalog-v1.md\`.
**Reconciliation commit:** \`bfacf5f015bdb2d6710437cd49554e3ef18addc3\`.
**Menu architecture update commit:** \`1a12c1c5989dc6a23fb86142b7068f7492e4806d\`.

Read-only inspection reconfirmed Production ACTIVE_HEALTHY, PostgreSQL 17.12, Mumbai ap-south-1, and 12 applied migrations including catalog foundation and FK indexes. The 11 catalog tables remain empty and deny-by-default with prior verified ownership/RLS/ACL/index posture. No SQL write, seed, deployment, or config change occurred.

### Existing schema that should be reused
- \`categories.category_kind\` already distinguishes \`menu\` and \`deal\`; do not add it again.
- \`product_variants.price\` is nullable NUMERIC(12,2); NULL must remain TBD, distinct from explicit zero.
- \`drink_options.volume_ml\` exists and is nullable; do not invent regular beverage volume.
- Branch product/variant availability overlays already exist.
- \`restaurants.timezone\` exists as IANA timezone.

### Required menu-specific schema work before authoring
1. Typed variant metadata for portion/flavour/pack/volume and an explicit standalone-sellable vs deal-only distinction. Retain a one-dimensional variant model; no generic multi-axis variant matrix is required for this menu.
2. Replace modifier price rule authoritative key \`product_id + size_key\` with exact \`product_variant_id\` and same-tenant/product composite FK.
3. Add normalized deal collections, deal records, component groups and exact variant allowlist options; add branch deal availability. The six printed offer rows are individual deals; Flame Hour and Kids Deals are collection headings.
4. Add reusable schedule sets/windows, overnight/effective-date logic and optional branch timezone override. Flame Hour 3 PM–5 PM is known, weekdays are not; publication must wait for weekday configuration.
5. Add draft revision, append-only audit, immutable compiled publication snapshots and atomic current pointer.

### Confirmed source blockers
- Public catalog Edge Function references missing \`deals\` and \`deal_components\`, reads mutable authoring tables, omits \`category_kind\`, and converts NULL variant prices to zero. It must not be deployed as production catalog until corrected.
- Admin app contains direct REST CRUD, legacy-ID deal category classification and sequential writes to the old deal-component shape. Replace with authenticated atomic commands; never loosen table grants/RLS for compatibility.
- Existing product variant Admin editor treats all variants as generic sizes; update it for menu-driven typed variant forms.
- Modifier price rules are currently selected by \`size_key\`; exact variant UUID must become authoritative.

### Menu facts still unresolved
Flame Hour weekdays; eligible drinks/burgers for each deal; intended Flame Feast 1L drink; exact six-piece nugget choice; Fries/Juice products and deal-only status; Whole Chicken Broast flavour representation; Platter contents; regular drink volume. Do not invent these or seed guesses. TBD prices remain NULL.

### Next stage
Prepare a single review-only migration candidate for variant metadata, exact variant-scoped modifier pricing, deal collections/deals/component groups/options, schedules, branch deal availability, draft revision/audit and immutable publication snapshots/pointer. Then add schema/pricing/schedule/role/concurrency golden tests and reconcile the Admin/public catalog DTOs. Keep catalog/deal Admin UI disabled. Do not apply Production DDL, seed menu data, deploy functions or Vercel until a separate review and explicit owner approval.


### Menu V1 relational object contract prepared

**Design commit:** \`1e8bf9a1d7dd27c8f8841c5b3578674ec1050cb9\`.
**Document:** \`docs/architecture/menu-v1-database-object-contract.md\`.

This is the detailed proposed table/column/FK contract for the next migration candidate:
- Typed product variants with portion/flavour/pack/volume meaning and explicit standalone-sellable flag.
- Exact product_variant_id modifier price-rule key.
- Deal collections, individual deal records, component groups, exact variant component options and branch deal availability.
- Schedule sets/windows with restaurant timezone fallback and optional branch timezone override.
- Draft revision, append-only catalog audit, immutable compiled publication snapshots and current-publication pointer.
- RPC command boundary, pricing rules and migration QA gates.

The contract deliberately excludes generic coupon/stacking engine, inventory, allergens, nested deals and GST for this menu-first V1. It is design-only and does not authorize Production DDL.


### Current vs upcoming menu comparison completed (2026-11-21)

**Comparison handoff:** \`docs/handoffs/2026-11-21-current-vs-upcoming-menu-reconciliation.md\`
**Comparison commit:** \`26521d44e003804ea72f9140e0ef6f2500611698\`.

Both supplied menu images are now the source references for transition planning:
- Current published menu is the compatibility baseline.
- Upcoming menu is the target catalog, subject to final owner approval.

The comparison records all visible current products/prices/descriptions, upcoming products/prices/TBD entries, price deltas, products not shown in the upcoming image, new categories, six deals, and unresolved deal choices. In particular:
- Current menu shows Classic Chick, B-B-Q Wrap and six flavoured drinks not shown in the upcoming menu. Do not retire them until the Owner confirms.
- Upcoming menu adds Whole Chicken Broast flavours, Flame Beef, Flame Fish, Shakes and six structured offers.
- Existing Platter composition is visible only on the current menu; do not assume unchanged target composition.
- Current image explicitly states prices are exclusive of applicable GST; upcoming image does not repeat this. GST remains deferred pending explicit confirmation of target display and checkout policy. Do not silently infer inclusive/exclusive status.
- TBD remains NULL, and no guessed component choices, weekdays, drink volume or recipe data may be seeded.

The schema must preserve historical catalog/order snapshots when current products are archived or prices change. No Production DDL, menu seed or deployment occurred during this comparison.


### Menu V1 migration candidate prepared (2026-11-21)

**Migration:** \`supabase/migrations/20261121120553_flame_chick_menu_v1_catalog.sql\`
**Migration scaffold workflow:** https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/44902193577 (success; pinned Supabase CLI v3.2.0; no DB credentials).
**Candidate SQL commit:** \`d4ea1d292aa326859167b49034f4dff30941e248\`
**FK index follow-up:** \`1550cbfab89584948c8daa9004804061c1dd70d9\`
**Review handoff:** \`docs/handoffs/2026-11-21-menu-v1-migration-candidate-review.md\`
**Review handoff commit:** \`35006a01d96b6fd371841c67a33a1abb694a668b\`.

Candidate covers typed variants, exact variant-scoped modifier pricing, branch timezone override, schedule sets/windows, deal collections/deals/component groups/options, branch deal availability, draft revision, append-only audit, immutable publication snapshots and current pointer. New public tables are RLS-enabled, postgres-owned and explicitly revoked from app roles. No menu data or catalog command functions are included.

The migration was prepared using read-only live schema facts and contains strict preflight checks. **It has not been applied and is not yet declared production-ready.** Required next step is a clean disposable Supabase local migration-chain run, then security/ACL/FK-index/tenant-isolation/immutability tests and DTO reconciliation. Production remains untouched.


### Menu V1 schema migration applied to pre-launch Production project (2026-11-21)

- Project: \`adkrxfnawdiljhjaavnj\` (Mumbai, Free).
- Git source: \`supabase/migrations/20261121120553_flame_chick_menu_v1_catalog.sql\`.
- Supabase migration ledger version: \`20261121125542\`, name \`flame_chick_menu_v1_catalog\`.
- Post-apply QA: 11 new tables exist; all postgres-owned; RLS enabled; zero policies; no anon/authenticated/service_role CRUD privileges; no missing child-side FK indexes; append-only audit/publication UPDATE/DELETE/TRUNCATE protections verified.
- Exact variant modifier pricing conversion is in place: \`modifier_price_rules.product_variant_id\` required; old \`size_key\` removed.
- Branch timezone override is in place and falls back to restaurant timezone.
- No restaurant/branch/menu/deal/staff/Auth seed data inserted.
- No catalog command, pricing or public catalog functions created yet.
- Detailed QA and remaining blockers: \`docs/handoffs/2026-11-21-menu-v1-migration-candidate-review.md\`.

The migration was applied successfully to the existing pre-launch project, not to a running customer system. The schema foundation is ready for the next implementation phase, but Admin catalog editing, pricing, publication, schedules and public catalog delivery are not yet operational. Replace Admin direct REST writes and reconcile the public catalog DTO before enabling the catalog UI.


### Secure Edge API, POS/Rider Realtime and Free-tier architecture (2026-11-21)

Architecture baseline: \`docs/architecture/edge-api-realtime-free-tier-v1.md\`.

Verified:
- Supabase org \`Flamechic\` is Free; project \`adkrxfnawdiljhjaavnj\` is ACTIVE_HEALTHY, Mumbai, Postgres 17.12.
- Zero Edge Functions deployed.
- Current order/delivery/rider tables are absent. The current catalog function references legacy tables/columns and must not be deployed.
- Realtime publication currently has no business tables; no \`realtime.messages\` policies exist.
- Existing POS subscriptions include unfiltered delivery offer/assignment listeners. Rider has user-filtered Postgres Changes. Both are legacy and must be replaced/secured before launch.
- Supabase documented Free allowances: 500k Edge Function invocations/month, 2m Realtime messages/month, 200 peak Realtime connections, 5 GB egress, 500 MB DB size/project, 1 GB Storage, 50k MAU. See architecture doc links and monitor actual organization usage.

Implementation already made:
- Removed redundant \`/auth/v1/user\` round-trip from Staff Admin function; it remains \`verify_jwt=true\`, and database command independently derives \`auth.uid()\` and enforces Admin/Owner.
- Commit: \`6e21262ce052189e196332db464014b02435b3fc\`.
- Added CI assertion for this contract: \`95f56d26f2124b42992c7c49107d6ed828082d8a\`.
- Static CI run: https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/44907048541 (check final status before claiming green).

Architecture decisions:
- Keep four domain functions (catalog, order, delivery, staff-admin), not per-action functions.
- User JWT + publishable key for authenticated calls; secret key only server-side.
- DB RPC is authoritative for role/branch/tenant checks, pricing, idempotency and status transitions.
- Guest website create only unauthenticated; atomic website-only rate limiting.
- POS private branch topic, rider private per-user topic; minimal event payloads with IDs/version only; clients refetch authorized data.
- Prefer transactional outbox + private Broadcast for operational events; no unfiltered Postgres Changes.
- Rider Presence is ephemeral; no 120-second Edge Function heartbeat. Persist only explicit availability preference and real lifecycle changes.
- No frequent polling; bounded paginated snapshots on reconnect.
- Do not enable Realtime until private channel authorization policies and project private-only settings are configured.

Next implementation order:
1. Shared API helpers and endpoint contracts.
2. Catalog Admin/Owner command RPCs + immutable publication compiler; adapt public catalog.
3. Order schema and atomic quote/submit/status RPCs.
4. Delivery/rider schema and atomic commands.
5. Private Realtime authorization + outbox publisher.
6. Migrate POS/Rider/Admin clients away from direct sensitive table access.
7. Role/branch/rider isolation, idempotency, race, reconnect and Free-tier usage QA.
8. Deploy only after source/schema contracts align.

Do not deploy any current draft Edge Function yet; order/delivery tables and RPCs do not exist. No new business schema was applied in this architecture phase.

---

## Latest session checkpoint — 2026-11-23: V3 synthetic preview verified; new-chat handoff

**Current continuation note:** `docs/handoffs/2026-11-23-new-chat-continuation-handoff.md`  
**Handoff commit:** `eb945532e55b490ff3b20389d97d341efba7610d`  
**Exact source commit tested:** `95fca5b825ff05d88899b4d13855a95f1e0f850e` on `work/production-source-audit`.  
**GitHub Actions:** [Website Static Checks run 45107009218 — completed / success](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45107009218), verified against the exact source SHA above.

### Verified locally by the user in the pinned archive

- Archive extracted under the user's Music folder into the directory documented in the continuation handoff.
- `node --test`: **136 tests, 136 pass, 0 fail, 0 skipped**.
- Local synthetic preview opened successfully; menu items appeared.
- Reload catalog restored/re-rendered items.
- Pickup displayed items.
- Burger Meal preview choices validated successfully with optional Extra Cheese omitted; confirmation explicitly stated that no quote or order was created.
- The older Downloads copy was out of sync (125 pass / 10 fail). Do not patch it or mix files with the pinned archive.

### Current state and next step

The standalone V3 preview remains synthetic/non-ordering. The next task is a **read-only production catalog integration audit** from the database publication/compiler/read RPC through the catalog Edge Function, V3 client/validator, branch/fulfilment flow and product/deal rendering. Verify current live state read-only; produce evidence-backed gaps and a sequenced plan before proposing changes.

No production/Supabase write, migration, seed, Edge Function deployment, catalog publication, Vercel deployment, domain change, storefront cutover or checkout activation occurred in this session. Keep `main` untouched and continue on `work/production-source-audit`. Do not treat synthetic preview tests as live integration or release approval.

For the complete immediate continuation instructions, exact local folder/command, project invariants, upcoming phases and assistant working rules, read `docs/handoffs/2026-11-23-new-chat-continuation-handoff.md` first, then this full historical handoff.


# LATEST MENU DECISION OVERRIDE — 2026-11-23


The user's latest clarifications supersede any older notes about the newly published Flame Chick menu:

- Whole Chicken Broast is **three separate individual products**, not one product with flavour variants: Simple Injected — Rs. 2,499; Nashville — Rs. 2,699; Cheetos Butter — Rs. 2,799. Do not model these as variants/flavours of one product.
- GST system implementation is explicitly deferred. Do not add GST calculations, tax fields, checkout tax logic, tax rates or tax rounding behavior now. The menu transcription included a GST statement, and the user previously asked to display the statement below the large MENU heading and replace the old GST heading; that is display copy only, not authorization to implement a GST system. If there is any conflict in how the old heading should be handled, do not implement tax functionality.
- Existing confirmed deal decisions remain: Flame Hour Injector + Rs.120 Cold Drink at Rs.699; Flame Hour Quarter Broast + OG Crunch + Rs.120 Cold Drink at Rs.1,599; Flame Duo 2 OG Crunch + Quarter Broast + two Rs.120 Cold Drinks at Rs.2,099; Flame Feast Half Broast + 3 OG Crunch + restaurant-managed 1L drink at Rs.3,599; Mini Flame 6 Classic Nuggets + deal-only Fries + restaurant-managed Juice at Rs.399; Little Crunch 6 Classic Nuggets + OG Crunch + deal-only Fries + Rs.120 Cold Drink at Rs.999. No burger substitutions. Fries, juice and Flame Feast 1L drink are deal-only; do not create standalone priced products.
- Kids deal nuggets are Classic Nuggets. Mini Flame juice choice/details remain restaurant-managed. Flame Feast 1L drink remains restaurant-managed. Platter is Rs.1,499; leave description blank for restaurant completion.
- Flame Hour is scheduled every day 3:00 PM–5:00 PM Asia/Karachi. Outside this window the deal remains visible but greyed out and cannot be ordered; its popup must also prevent ordering outside the schedule.
- The Smash is one product with a required popup patty selector: Single Patty Rs.799 or Double Patty Rs.999.
- Do not add GST system logic now. Keep all production catalog records empty until user separately approves the reviewed import plan. No production write/deployment/publication is authorized by these decisions.


## CURRENT MENU OVERRIDE — 2026-11-23: approved deal labels, separate broast products, GST deferred

The detailed specification is `docs/handoffs/2026-11-23-newly-published-menu-catalog-spec.md` (commit `e519e42d19978f845fba93d93b992073dcc73902`). It is the menu-preparation source of truth for the newly published menu and supersedes any conflicting earlier menu assumptions.

Latest user decisions:
- Deal descriptions and customer-facing deal component labels must use generic **"Burger"** wherever the deal wording says Burger. Do not replace the printed generic label with "OG Crunch". The fixed internal product mapping remains OG Crunch for Flame Hour's Quarter Broast + Burger, Flame Duo (2 Burgers), and Flame Feast (3 Burgers); there are no selectable burger choices. Little Crunch explicitly names OG Crunch and retains that name. Flame Hour's first deal explicitly uses The Injector.
- Whole Chicken Broast contains three separate products: Simple Injected (Rs. 2,499), Nashville (Rs. 2,699), Cheetos Butter (Rs. 2,799). Do not model them as flavour variants of one product.
- The Smash is one product with required Single Patty (Rs. 799) / Double Patty (Rs. 999) product-popup variant selector.
- GST system is explicitly deferred. Do not add GST schema, calculations, tax inclusion logic or checkout tax processing. No GST work should block menu/catalog preparation.
- Flame Hour runs daily 3 PM–5 PM Asia/Karachi. Outside the schedule it remains visible and greyed out; customers may open read-only details, but all ordering actions are disabled. Trusted backend must independently enforce schedule.
- Kids deals use Classic Nuggets. Mini Flame Juice is restaurant-supplied; Little Crunch drink and Flame Duo drinks are the Rs. 120 Cold Drink. Flame Feast 1L drink is restaurant-supplied and deal-only. Fries and Juice are deal-only; no standalone products/prices or portion selectors.
- Platter remains Rs. 1,499 with blank description until restaurant supplies it.

The V3 deal schema links each component option to an internal product/variant and has a customer-facing `dealComponentGroups.nameEn`. For generic Burger components, keep the fixed OG Crunch product binding and set/display the group label "Burger". The current UI still renders productName + variantLabel and requires manual option selection, and it disables the popup when deal.available=false. These are source implementation gaps to fix and test before the catalog can be entered/published: support fixed preselected/locked deal components, generic group labels, and schedule-closed read-only popup details distinct from orderability. Do not weaken backend validation or use browser clock for schedule enforcement.

No production writes, catalog seed, publication, deployments or checkout activation are authorized by these decisions. Keep Production catalog empty until the supplied menu is converted into a reviewed import plan and a separate write approval is given.


## Latest source checkpoint — fixed deal preview rules implemented (2026-11-23)

Detailed menu rules and source changes: `docs/handoffs/2026-11-23-newly-published-menu-catalog-spec.md`.

- Customer-facing generic deal wording remains **Burger**. For Flame Hour Quarter Broast + Burger, Flame Duo (2 Burgers), and Flame Feast (3 Burgers), the published component group label is "Burger" while the exact component option is internally bound to OG Crunch. No burger substitutions or choices. Little Crunch explicitly says OG Crunch and stays named OG Crunch.
- Three Whole Chicken Broast products are separate products, not flavours/variants. The Smash is one product with required Single/Double Patty variants.
- GST system deferred entirely.
- V3 deal view now separates branch eligibility from orderability. A scheduled deal remains visible and grey when out of schedule; its details can open read-only while ordering actions remain disabled. Fixed one-option deal component groups are preselected/locked; generic single-option display uses the customer-facing group label.
- Regression tests cover the new behaviour.

CI [run 45124549443](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45124549443) passed on exact commit `9b3698f0e03f00f5999bf1090d662c70db53b42b` (syntax, core catalog tests, preview tests, inline script parsing).

These changes affect only source and the isolated non-ordering preview. The live customer storefront remains V2/legacy, Production catalog remains empty, and no database write, migration, publication, deployment or checkout enablement occurred. Next: verify required product-popup variant selection and manually smoke-test the preview before any menu import preparation.


## Additional catalog blockers discovered — 2026-11-23

The catalog specification identifies a schema/validator mismatch for deal-only items. Production table constraints allow nullable `product_variants.price`, but the V3 snapshot validator requires every variant price to be non-null and publication validation rejects any active variant with NULL price. Fries, Juice, Flame Feast's restaurant-supplied 1L drink and the 6-piece Classic Nuggets deal portion have no standalone menu prices. Do not invent a zero price. Before catalog entry, make a narrowly scoped source/migration change: allow NULL only for non-standalone variants referenced exclusively by active deal component mappings with INCLUDED pricing; keep standalone variants price-required and reject unreferenced/surcharge/standalone null-price variants. Update validator, publication validation and preview mapping, with tests. No Production migration has been applied.

The current V3 preview displays product variant selection inline on cards, not in a product popup. The required Smash Single/Double popup selection is therefore not yet implemented. Build/test the accessible product detail popup (or approved equivalent) before storefront cutover. The full menu specification records this.

Latest source CI remains run 45124549443 success on `9b3698f0e03f00f5999bf1090d662c70db53b42b`. Documentation commits after that do not change runtime code. Production remains untouched.

## Latest user decision — retain linked deal products (2026-11-23)

**Decision:** Do not use the proposed text-only included-content model. Retain the existing V3 product/variant-linked deal architecture. Any item that appears in a deal but is not a standalone item on the newly published menu must be represented as a **deal-only product** and linked through the existing `deal_component_options` product/variant references.

This is the user's chosen simpler operational model. It supersedes the earlier conversational proposal for a separate text-only included-content structure. Do not create a new text-only deal-content table for this menu.

### Deal-only product rules

- Deal-only items are real internal catalog product/variant records, but they are **not independently sellable** and must never appear as standalone menu cards, standalone search results or customer-selectable products.
- Keep the existing fixed deal component mappings and `pricingTreatment = INCLUDED`. The deal's printed fixed price is the only amount charged. Component prices must not be added to the deal, exposed as individual charges, or used to calculate a second total.
- Do not invent standalone prices or insert Rs. 0 merely to satisfy validation. A deal-only included variant may have a NULL price only after a narrowly scoped, tested source/migration change proves it is non-standalone and referenced exclusively by valid included deal mappings. Standalone variants remain price-required. Reject orphaned NULL-price variants and NULL-price variants used for standalone/surcharge treatment.
- Fixed bundle contents remain preselected and locked. No substitutions or customer-facing component selectors are introduced.
- Keep immutable order snapshots of the resolved component product/variant IDs, customer-facing names and quantities when the future order API is implemented. Do not rely on a live catalog join to reconstruct historical order contents.
- Generic deal wording is not evidence of a specific standalone product. Do not map a generic Burger to OG Crunch just to satisfy the foreign key; create the deal-only Burger product below.
- Deal-only products should be shared across deals only where the restaurant wording and operational identity are the same. Do not guess recipes, brands, flavours or further composition.

### Required mapping for the published offers

**Existing standalone products/variants reused as deal components:**
- The Injector — Flame Hour first offer.
- Cold Drink, the exact menu entry priced Rs. 120 — Flame Hour both offers, Flame Duo and Little Crunch.
- Quarter Broast — Flame Hour second offer and Flame Duo.
- Half Broast — Flame Feast.
- OG Crunch — Little Crunch only, because that deal explicitly names OG Crunch.

**Create deal-only product/variant records (non-standalone):**
- **Burger** — generic burger component for Flame Hour's Quarter Broast + Burger offer, Flame Duo (quantity 2), and Flame Feast (quantity 3). Do not map this product to OG Crunch.
- **Classic Nuggets (6 pcs)** — the six-piece included portion in Mini Flame and Little Crunch. Keep it separate from the standalone Classic Nuggets 12-piece pack; do not represent six pieces as six 12-piece packs.
- **Fries** — included component in Mini Flame and Little Crunch. No size/portion selector.
- **Juice** — included component in Mini Flame. Restaurant decides what is supplied; do not invent a brand/flavour.
- **1L Drink** — included component in Flame Feast. Restaurant decides what is supplied; do not create a standalone drink entry or selectable choice.

The deal quantities stay as printed: Flame Hour first offer (1 The Injector + 1 Rs.120 Cold Drink); Flame Hour second offer (1 Quarter Broast + 1 Burger + 1 Rs.120 Cold Drink); Flame Duo (2 Burgers + 1 Quarter Broast + 2 Rs.120 Cold Drinks); Flame Feast (1 Half Broast + 3 Burgers + 1 1L Drink); Mini Flame (6-piece Classic Nuggets portion + Fries + Juice); Little Crunch (6-piece Classic Nuggets portion + 1 OG Crunch + Fries + 1 Rs.120 Cold Drink).

### Required source/schema work before catalog entry

1. Inspect the actual current migrations, product/variant fields, deal component constraints, catalog write commands, publication validator, compiled snapshot, V3 snapshot validator, view models and preview renderer. Follow the existing architecture; do not invent a parallel model.
2. Confirm the product/variant non-standalone field semantics and ensure deal-only records are excluded from all standalone product surfaces, while remaining resolvable through deal component mappings.
3. Implement the narrow NULL-price rule for deal-only variants with INCLUDED treatment only, consistently in SQL publication validation and the TypeScript snapshot validator. Standalone, orphaned, and surcharge-priced NULL variants must fail closed. Preserve all existing RLS, grants and immutable snapshot guarantees.
4. Keep deal component presentation fixed and customer-friendly. Generic Burger displays as Burger; the Little Crunch component displays as OG Crunch. Included deal components must not show separate component prices or a browser-calculated deal total.
5. Add synthetic fixtures and regression tests for all six offers, checking product IDs, variant IDs, quantities, included treatment, standalone exclusion, NULL-price acceptance/rejection, generic Burger versus OG Crunch identity, and the exact fixed deal prices.
6. No Production SQL, migration application, seed/import, catalog publication, Edge Function deployment, website deployment, or checkout activation is authorized by this decision. These remain separate explicit approval gates. GST remains deferred.

**Current safe boundary:** documentation decision only. The live Production catalog remains empty and unpublished. No database, deployment, or checkout changes were made for this decision.

## Latest pricing and future deal-selector clarification — 2026-11-23

This clarification supersedes any earlier wording that limited nullable deal-only component variants to `INCLUDED` mappings or implied that deal components must always remain fixed forever.

### Core pricing rule

A deal has its own authoritative base selling price. **A component product's normal standalone price is never automatically added to a deal.** The deal variant's component mapping explicitly controls the pricing treatment:

- `INCLUDED`: component is part of the deal at no additional charge, regardless of whether its product variant has a standalone price.
- `SURCHARGE`: add the explicit `unit_surcharge` configured for that option in that deal variant. This surcharge is deal-specific and is not derived from the component product's standalone price.
- `STANDALONE`: use the component variant's own price only where the deal pricing mode permits it (the current validation disallows STANDALONE options in `FIXED_BUNDLE`). Do not use this treatment implicitly.

Therefore, a regular standalone product can keep its ordinary menu price and still be included in a deal at zero extra charge, or have a deal-specific upgrade surcharge. A deal-only product/variant can have no standalone price.

### Product and variant price optionality

- Standalone-sellable active variants must have a price.
- Non-standalone deal-only active variants may have a NULL price (or an optional stored price if a future operational need is established); their product price is not used by `INCLUDED` or `SURCHARGE` deal mappings.
- Publication must fail closed if a NULL-priced active variant is not non-standalone and referenced by an active deal component option with a valid active deal-variant mapping using `INCLUDED` or `SURCHARGE`.
- A NULL-priced variant must never be allowed for a `STANDALONE` mapping. A variant marked standalone-sellable must remain price-required even if it is also used in a deal.
- Do not create fake zero prices. Keep the product editor's optional price input semantics, but implement the narrow matching SQL publication validation and V3 snapshot validator rules. Snapshot schema should accept `price: null` where the database publication rules permit it.
- The customer storefront must exclude non-standalone variants from standalone product cards, while deal component mappings can still reference and render them.

### Current menu versus future configurable selectors

The newly published menu's current deal compositions remain fixed as already approved. Do not add selector choices or surcharges to the current offers unless the restaurant publishes them or the user separately instructs it.

The catalog model must nevertheless support a future Admin-configurable deal selector without a schema redesign. Use the existing deal component group, component option, and per-deal-variant option mapping model:

- Configure a group with quantity bounds for required or optional selection.
- Add the exact allowed product/variant options for that deal only.
- Configure each option's treatment and (where applicable) explicit per-unit surcharge on its deal-variant mapping.
- The Admin can later enable/disable choices, make a group optional/required, and set the upgrade amounts for each deal.

**Illustrative future burger selector** (example only; not current menu authorization):
- OG Crunch — `INCLUDED`, Rs. 0 extra.
- The Injector — `SURCHARGE`, Rs. 50 extra.
- Nashville Fire — `SURCHARGE`, Rs. 100 extra.

In that example, the deal's own base price remains unchanged. The normal standalone prices of OG Crunch, The Injector and Nashville Fire are not used to calculate the bundle; only the explicit deal mapping surcharge applies. The server quote/order API must validate the current publication, selected IDs, quantities, pricing treatments and surcharge amounts, then calculate the authoritative amount. The browser configurator may collect IDs and quantities but must not become a pricing authority.

### Current scope and future work

1. Keep all six currently published offers fixed exactly as approved, with deal-only products where required and existing standalone products reused where explicitly named.
2. Update the publication validator and snapshot validator to allow NULL only for eligible non-standalone variants; allow valid `SURCHARGE` mappings as well as `INCLUDED` mappings for those deal-only variants. Keep the stronger prohibition on NULL-priced `STANDALONE` options.
3. Verify component pricing treatment is preserved in the immutable publication snapshot and is resolved by the trusted server quote/order path. No product variant price should leak into a fixed deal total unless the selected mapping explicitly says `STANDALONE`.
4. Add regression tests covering standalone product reused as INCLUDED, standalone product used with deal-specific SURCHARGE, null-priced deal-only INCLUDED, null-priced deal-only SURCHARGE, and rejected null-priced STANDALONE/orphan/standalone-sellable variants.
5. Add future-selector tests for one required selection and an optional group, including the illustrative burger upgrade mapping. Keep the present menu offers fixed in current catalog data.
6. No Production migration/write, product seed/import, catalog publication, Edge Function deployment, storefront deployment or checkout activation is authorized by this clarification. GST remains deferred.

**Decision meaning:** deal contents remain trackable product/variant references. Product standalone pricing is independent from deal pricing. Future deal-specific choices and surcharges are supported through the existing deal builder, not by adding a second product-pricing system.

## Deal-only product pricing implementation — verified 2026-11-23

The requested source implementation is now complete and passed both website CI and the full disposable Supabase migration-chain QA.

### User-approved current behaviour

- Keep all six deals as fixed, pre-priced bundles with fixed component quantities. The deal variant `base_price` is the bundle price.
- Current component mappings are `INCLUDED`; normal product/variant prices are never added to the fixed deal price.
- No selectable burger/flavour/product alternatives, no optional upgrade controls and no +price choices are enabled now.
- Active standalone-sellable variants must have a price.
- Active non-standalone deal-only variants may have `price = NULL`, but must be referenced by an active deal component and active deal-variant mapping.
- Future explicit `SURCHARGE` is supported by the existing model only as a future capability. It must use its deal-specific `unit_surcharge`, never infer the surcharge from the component's standalone price. The only surcharge use in the current SQL fixture is rolled back during QA; it is not current menu data or a customer-facing selector.
- Generic **Burger** is a separate deal-only product, not OG Crunch. OG Crunch is used only where the published menu explicitly names it (Little Crunch).

### Verified source changes

- `supabase/migrations/20261123150000_flame_chick_deal_only_variant_pricing_v1.sql`: append-only candidate; source guard pins validator/compiler baseline `f179cc3b...` / `1cee9543...`, preserves and verifies SECURITY DEFINER ownership, empty search_path and ACLs, requires standalone prices and active deal mappings for non-standalone variants.
- `apps/flame-chick-website/js/catalog-v3.js`: snapshot `price` is `nullableMoney`; standalone NULL price is rejected; non-standalone variants need a valid active `INCLUDED` or future explicit `SURCHARGE` mapping; `STANDALONE` cannot be used for null-priced/non-standalone variants.
- `supabase/tests/catalog_publication_validation_fixes_v1.sql`: rollback-only fixture proves deal-only NULL-price acceptance, standalone NULL-price rejection, future surcharge compatibility, snapshot null serialization, and rejection when the active deal mapping is removed.
- `tests/catalog-v3-contract.test.mjs`, `tests/catalog-v3-view.test.mjs`, `tests/catalog-v3-deal-view.test.mjs`: cover snapshot constraints, standalone menu exclusion, inclusion price independence and deal popup resolution of null-priced deal-only components.
- `ops/recovery-migrations/catalog-publication-validation-restore-v1.sql` and `.github/workflows/qa-catalog-publication-validation-fixes-v1.yml`: recovery guard updated to recognize the candidate validator source; recovery still verifies the exact original helper baseline after compensation.

### Passing CI evidence

- [Website Static Checks — run 45128810592](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45128810592), success. Syntax, catalog contract/client/view/deal tests, preview tests and inline scripts passed.
- [Disposable migration-chain QA — run 45128650772](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45128650772), success. Full local migration replay, rollback-only catalog fixture, forward compensation, helper source/security verification, zero residual test tenant, migration ledger count and local stack shutdown all passed.

### Safe boundary and remaining phases

No Production migration was applied. No Production products, variants, deals or publication data were inserted. No catalog was published; no Edge Function or website deployment occurred; checkout remains disabled.

The V3 catalog authoring UI and reviewed data-entry package for the real published menu have not yet been completed. The existing `apps/flame-chick-admin/app.js` still references legacy `deal_components` / `bundle_price` paths and requires product prices; do not use that legacy surface as the V3 deal-only authoring editor. The next safe phase is to integrate the secured V3 catalog command API with the Admin panel, then prepare a synthetic, reviewed draft for all standalone items and six fixed deals. The draft must include deal-only Burger, Classic Nuggets (6 pcs), Fries, Juice and 1L Drink; keep every current deal group fixed with `INCLUDED` mapping. The Smash's required Single/Double popup remains a separate website UI blocker before storefront cutover.

GST remains deferred. Production changes and publication remain separate explicit approval gates.
## Published menu V3 review draft — validated 2026-11-23

A source-only, review-only catalog draft and a synthetic snapshot test suite have been added. **No Production rows have been written.**

### Draft file

ops/catalog-drafts/flame-chick-published-menu-2026-11-23.v3-draft.json

- Status: REVIEW_ONLY_NOT_IMPORTED
- 8 categories (7 menu categories + Deals).
- 25 product records: 20 standalone menu products + 5 deal-only products.
- 28 product variants: 23 standalone variants + 5 deal-only variants.
- 6 fixed-price offers across 6 deal records.
- 18 fixed deal component groups/options/mappings.
- All current deal component mappings are INCLUDED, surcharge = 0.
- The draft uses stable natural keys, not generated database UUIDs. No product or deal is seeded from this file automatically.

Deal-only products: Burger, Classic Nuggets (6 pcs), Fries, Juice, 1L Drink. Their variants are standaloneSellable=false and price=null; each is linked into the appropriate fixed deal. Generic Burger never maps to OG Crunch. Little Crunch maps to the named OG Crunch standalone product.

### Flame Hour model detail

The two printed Flame Hour packages are represented as two separate deal entries under the same deals collection and the same daily Asia/Karachi 15:00–17:00 schedule:
- Flame Hour — The Injector + Cold Drink, Rs. 699.
- Flame Hour — Quarter Broast + Burger + Cold Drink, Rs. 1,599.

Reason: V3 component groups belong to a deal record, not to an individual deal variant. Putting both packages as variants of one deal record would make each variant have to satisfy both package component groups. Separate deal records keep each fixed composition independently valid and orderable, with the same schedule. This creates two clearly named offer cards; it does not introduce a selector.

### Synthetic full-menu validation

- tests/fixtures/flame-chick-published-menu-v3-fixture.cjs creates a deterministic V3 snapshot from the review JSON draft without mutating the draft.
- tests/published-menu-v3-draft.test.mjs verifies the full V3 snapshot contract, 20 visible standalone products vs five hidden deal-only products, standalone prices and variants (including The Smash pricing data), all six exact offer prices and fixed contents, Burger vs OG Crunch product identity, Flame Hour daily schedule and after-hours read-only configurator behavior.
- CI is wired to run the new tests and include the draft/fixture in the path filter.

**Passing CI:** [Flame Chick Website Static Checks run 45129861610](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45129861610), head 9b568bcf98fb7bd55eaca43e744dda142782bc4c, success. All 96 core catalog/preview checks passed, including the new end-to-end published-menu draft suite.

### Current implementation boundary and next phase

The pricing contract and full published-menu review draft are source-tested. The next source implementation phase is to connect the Admin panel to the secured V3 catalog command API. The current apps/flame-chick-admin/app.js still uses legacy deal_components / bundle_price REST paths and product-price-required UI; it must not be used to enter this V3 draft. Inspect the V3 command functions and role checks first, then build an Admin V3 editor that supports:
- standalone products with required prices;
- non-standalone deal-only products with optional NULL prices;
- fixed deal variants with fixed component groups/mappings using INCLUDED only for these six current offers;
- no current selectable +price or product/flavour upgrade options.

After the Admin V3 authoring UI and draft review are complete, add a source-only command/preview test for all six real offers. The Smash's required product popup remains a separate storefront UI blocker. No Production migration, catalog import, publication, Edge Function deployment, website deployment or checkout activation has been performed or authorized. GST remains deferred.

## Catalog V3 Admin authoring workspace — source implemented and CI verified (2026-11-23)

A dedicated V3 authoring page has been added to the Admin source on this branch. It uses only the existing authenticated Staff Admin Edge Function and its finite catalog command allow-list. It does not perform direct PostgREST table writes, use service-role keys in the browser, or expose publish/rollback actions.

### Added source files

- `apps/flame-chick-admin/catalog-v3-admin.js` — product/category/fixed-deal authoring workspace and validation helpers.
- `apps/flame-chick-admin/catalog-v3-admin.css` — responsive workspace styling.
- `tests/catalog-v3-admin.test.mjs` — validation and API-contract regression tests.

### Existing Admin files updated

- `apps/flame-chick-admin/index.html`: Catalog V3 navigation entry, page root, stylesheet and module links.
- `apps/flame-chick-admin/app.js`: Catalog V3 workspace is mounted through the existing signed-in Staff Admin API request path, with current draft revision and per-mutation request IDs.
- `.github/workflows/ci-admin-static.yml`: syntax checks, Catalog V3 tests, static asset and page-wiring checks.

### Security and role boundaries

- Catalog V3 navigation is enabled only after the existing authenticated context returns `actor_role` of `admin` or `owner`. Manager/Cashier/Rider cannot access this screen.
- The workspace's action names are finite and match the allow-listed actions in `supabase/functions/flame-chick-staff-admin/catalog-actions.mjs`.
- Every mutation goes through the existing Staff Admin Edge Function, carrying `expected_revision` and a request ID. The database command functions remain actor-scoped, role-checked, revision-checked, idempotent and audited.
- No generic RPC/table proxy, browser service-role credential, publish action or rollback action has been added.
- The legacy menu/deal REST editors remain separate and must not be used for the V3 draft.

### Current Admin V3 authoring behavior

- Product form supports standalone variants with required prices and deal-only variants with `is_standalone_sellable=false` and optional NULL price. Pack metadata is validated.
- Fixed-deal form supports a deal-owned base price and fixed components linked to exact product variant IDs. Component quantity is fixed in min/max bounds; each component has exactly one option.
- Mapping creation is intentionally fixed to `INCLUDED` with zero surcharge. It does not create selectable alternatives, product/flavour selectors, optional upgrade choices or +price controls.
- Flame Hour checkbox creates/reuses a seven-day Asia/Karachi 15:00–17:00 schedule and assigns it to the new deal.
- A new deal is initially saved inactive. Before activation, the workspace re-reads and verifies the exact deal price, component names/quantities/variant IDs, all active INCLUDED mappings with zero surcharge, and Flame Hour schedule assignment. It then activates the deal and reads it back once more to verify activation. A failure leaves the deal inactive and exposes its ID to prevent blind duplicate creation.
- Deal inspection reads the database's actual `product_name_en` and `variant_label` detail DTO fields.
- This is an initial create/edit product + create fixed deal workspace. It does not yet provide an automated import of the review JSON draft, a deal-edit workflow, or a browser-driven end-to-end smoke test. Use the review-only JSON draft as the source of truth; do not infer content.

### Verification

**Admin Static Checks passed:** [run 45132136238](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45132136238), head `489d42fd5e9627ba2c65a8b8e9a6bd3e1ed5cc02`.
- JavaScript syntax check passed.
- Catalog V3 Admin unit tests passed (nullable deal-only prices, standalone price requirement, pack metadata, fixed groups, INCLUDED-only mapping builder, exact action allow-list and DTO contract, Admin/Owner-only navigation, read-back/activation verification).
- Static asset and navigation/script/style wiring checks passed.

### Crucial deployment limitation and next work

The production/deployed `flame-chick-staff-admin` Edge Function is still version 1, and the Admin app is not deployed with these source changes. This branch work does not make the live Admin page available. Do not attempt to use the new UI against the live site until the updated Edge Function source has a separate review, QA, deployment approval and deployment; then deploy the Admin website only after that review. The current V3 catalog remains unseeded and unpublished in Production.

Next safe source phase: implement a reviewed, idempotent draft-import/authoring workflow for `ops/catalog-drafts/flame-chick-published-menu-2026-11-23.v3-draft.json` using the same finite command API, with preflight/reference checks, safe staged writes, complete read-back and no auto-publication. Keep the six current offers fixed and INCLUDED. Then add a source-only end-to-end synthetic workflow. The Smash popup remains a separate storefront blocker. No Production migration, catalog import, publication, Edge Function deployment, Admin website deployment or checkout activation has been performed or approved. GST remains deferred.

## Resumable published-menu importer — source implementation and Admin CI verified (2026-11-23)

A confirmed, review-only Catalog V3 menu importer is now linked to the Admin V3 workspace. **It has not been executed against Production or any database.**

### Source files

- `apps/flame-chick-admin/catalog-v3-importer.js` — validates the authoritative review JSON, preflights existing identities/conflicts, imports sequentially through finite secured catalog commands, and performs read-back verification.
- `apps/flame-chick-admin/flame-chick-published-menu-2026-11-23.v3-draft.json` — Admin-served copy of the authoritative review draft.
- `tests/catalog-v3-importer.test.mjs` — review draft validation, price/standalone rules, stable identity rules, fixed INCLUDED mapping validation, staged/active deal read-back validation, and a full mocked catalog command API import/resume simulation.
- `apps/flame-chick-admin/catalog-v3-admin.js` — adds the deliberate "Import published menu draft" Admin action, a confirmation prompt, progress feedback and interruption guidance.
- `apps/flame-chick-admin/index.html` — loads the importer before the Admin V3 workspace.
- `.github/workflows/ci-admin-static.yml` — syntax/tests/static asset verification and byte-for-byte comparison of the Admin-served menu JSON against the authoritative draft. Its path filter now includes both Catalog V3 Admin and importer test files.

### Importer safety behavior

1. Validates the exact approved V3 draft (PKR, Asia/Karachi, 8 categories, 25 products, 28 variants, 6 offers, 18 fixed components).
2. Performs read-only preflight of category/product identities, product variant details, target Deals collection and its existing deal identities, and the Flame Hour daily schedule. It stops on unrelated records, duplicate identities, conflicting names, unexpected schedules or mismatched existing product/deal data.
3. Uses stable `legacy_id` values scoped to this published-menu draft for category, product, variant and deal records. Retrying after an interruption re-reads those stable identities instead of blindly creating duplicates.
4. Writes sequentially through only the existing authenticated Staff Admin catalog command allow-list. Every mutation carries the current draft revision and a fresh request ID. No browser direct table writes, service-role key, generic RPC proxy, publication action or rollback action is used.
5. Deal records and their variants are initially inactive. It writes fixed component groups and exact product variant links, writes only `INCLUDED` mappings with zero surcharge, and sets the Flame Hour schedule where needed.
6. It reads the deal back and verifies exact bundle price, variant identity, component names, fixed quantities, linked variant IDs, active mappings, zero surcharge and schedule assignment. Only then does it activate the deal and its fixed-price variant together, then read them back again.
7. An already-active deal on retry is accepted only if it fully matches the approved fixed deal and is order-available. Any unexpected or ambiguous state halts for manual inspection.
8. The Admin button requires explicit user confirmation and describes that the operation writes only to the unpublished catalog draft. It does not publish, deploy, enable checkout or create selectable +price upgrades.

### Verification

**Admin Static Checks passed:** [run 45136997505](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/45136997505), head `2a2dca9e2078d88d553b2b0af968beabe4c881f8`.
- JavaScript syntax checks passed.
- All **51 tests passed; 0 failed**.
- The full mock command-API import test passed: creates 8 categories, 25 products, 28 variants, one Deals collection, one daily Flame Hour schedule, six deals/offers and fixed INCLUDED component mappings; a second complete importer pass makes no additional writes and produces no duplicates.
- Static Admin page asset checks passed.
- Admin-served menu JSON matched the authoritative `ops/catalog-drafts/flame-chick-published-menu-2026-11-23.v3-draft.json` byte-for-byte.
- [Admin Preview workflow](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/45136997508) was **skipped**; no Admin deployment occurred.

### Current safe boundary

The importer test is a deterministic mock of the finite catalog command API. It is not a live or disposable-Postgres integration test of the complete catalog write sequence. The next verification step before deployment should exercise the actual finite catalog commands against a fresh local/disposable Supabase stack using the full migration chain, run the importer against that isolated database, verify the resulting compiled snapshot and publication validation, and run the importer a second time to confirm database-level idempotent resume. This QA must not connect to Production.

The Production catalog remains empty/unpublished and checkout remains disabled. No migration was applied to Production, no Production catalog data was written, and no Edge Function, Admin website, or customer website was deployed. The current deployed Edge Function/Admin site must not be assumed to contain these branch-only changes. Their deployment requires separate code review, disposable QA and explicit approval. GST remains deferred; the six current deals remain fixed and use INCLUDED/zero surcharge only.

## Real local Supabase Catalog V3 importer integration — passed (2026-11-23)

The review-only menu importer has now passed a real PostgreSQL integration run using the complete migration chain and the actual finite Staff Admin catalog RPC map. This was executed only against the workflow's disposable local Supabase stack.

**Passing run:** [QA Flame Chick Catalog V3 Menu Importer run 45138765293](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45138765293), head `7b6c84218e81c8b24f369c8b1acc92385acf8d08`, conclusion success.

### What the run actually did

- Started a fresh local Supabase stack, installed the hosted-only helper compatibility stub used by previous local QA, and applied the complete migration history with `supabase migration up --local`.
- Created a disposable local tenant and synthetic Admin identity. Each read/write was routed through `buildCatalogRpcCall` from `supabase/functions/flame-chick-staff-admin/catalog-actions.mjs` and invoked as Postgres role `authenticated` with transaction-local JWT subject/role claims. No service-role shortcut was used for catalog commands.
- Ran the importer end-to-end through all 39 progress steps: 8 categories, 25 products (23 standalone variants + 5 deal-only variants; 28 variants total), one Deals collection, one Flame Hour schedule, and six fixed deals/offers with 18 component groups/options/mappings.
- Read back every product and deal and confirmed the six deals and six deal variants were active only after exact component and price verification.
- Verified the generic Burger product and Little Crunch's explicitly named OG Crunch link separately.
- Confirmed 5 nullable, non-standalone deal-only variants and 0 nullable standalone variants.
- Confirmed 2 Flame Hour schedule assignments and 7 daily schedule windows.
- Confirmed 0 non-INCLUDED/surcharge component mappings, 0 publication rows, and no catalog current-publication pointer was changed.
- Compiled the catalog from the database and validated the V3 schema after adding a QA-only publication envelope in memory (checksum is generated by Postgres using the same canonical `jsonb::text` SHA-256 procedure as the publish path; the synthetic publication UUID/number are not written to the database).
- The V3 snapshot contract returned `ok: true`.
- Ran the importer a second time: **0 additional mutations**, unchanged draft revision and row counts. The command idempotency table stayed at 61 records from the first 61 mutations.
- Discarded the local Supabase stack with `supabase stop --no-backup`; cleanup step passed.

### Logged database counts from the passing run

- Categories: 8
- Products: 25
- Product variants: 28
- Deals / deal variants: 6 / 6
- Component groups / options / mappings: 18 / 18 / 18
- Deal-only NULL-price variants: 5
- Standalone NULL-price variants: 0
- Active deals / active deal variants: 6 / 6
- Schedule sets / windows / assignments: 1 / 7 / 2
- Included-surcharge violations: 0
- Publication rows: 0
- First-run catalog writes / reads: 61 / 95
- Second-run mutation count: 0

### Final strict publication-validation gate — passed

The follow-up [local Supabase QA run 45139264349](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45139264349), head `37bd8557be42a6c1e6bfd70896742a24c508d085`, completed successfully.
- Full migration replay passed.
- Real authenticated importer and deal read-back passed.
- Compiled database snapshot passed the V3 snapshot contract.
- SQL publication validator returned `ok: true` with **zero errors**.
- Second full import made **zero mutations** and did not increment the draft revision.
- No publication rows were created.
- Disposable local Supabase stack stopped successfully.

The earlier `45139118409` attempt failed only at the QA script syntax check due a literal escaped-newline formatting typo; the source was corrected before the successful run.

### Safe boundary remains unchanged

This successful real-DB integration was local/disposable only. No Production migration, product/category/deal writes, catalog publication, Edge Function deployment, Admin website deployment, customer website deployment or checkout activation occurred. Production catalog remains empty and unpublished. The Admin import button is source-only and not available in the deployed version until separate review and approval. GST remains deferred; current deals remain fixed and use INCLUDED/zero surcharge only.


## Admin menu-import action integration QA — 2026-11-23

### What was added

- Extended `scripts/qa-catalog-v3-importer-db.mjs` to load the actual `apps/flame-chick-admin/catalog-v3-admin.js` workspace module and invoke its registered Import button handler.
- The test serves the exact review-only JSON draft through a same-origin fetch stub and uses the normal authenticated catalog RPC request handler against disposable local Supabase.
- First interaction dismisses the confirmation; the test asserts **zero catalog mutation RPCs** were issued.
- Second interaction confirms and runs the import through the Admin workspace's actual `importPublishedMenuDraft()` path. Assertions require successful read-back, explicit unpublished state, and confirmation copy stating that publication and selectable +price upgrades are not performed.
- Existing follow-up assertions continue to validate the compiled snapshot, strict SQL publication validator, zero validation errors, exact menu/deal mappings, and retry idempotency.
- The importer QA workflow now includes `catalog-v3-admin.js` as a trigger and verifies the workspace module and `createWorkspace` test hook are present.

### Verification

- Run **45140258871** passed on script commit `2afcb6a3c03e9ccc25a5a2811b44ebce0d6aaaac`. Full migration replay, Admin workspace cancellation/confirmation path, actual authenticated importer, database snapshot validation, strict SQL publication validation, retry idempotency and local stack cleanup all passed.
- The run again observed transient Docker image-registry `toomanyrequests` messages during startup; it recovered and the run passed. This is runner infrastructure rate limiting, not an application/database failure.
- Latest workflow-only commit `afc1540e9ad41738c9d837bc79a4ca4098831d28` passed in run **45140263708**. The complete migration replay, Admin workspace action integration, authenticated importer, snapshot contract, strict SQL publication validation (zero errors), idempotent retry and disposable-stack cleanup all passed. The only later commits are documentation updates.
- This is a **module-level workspace interaction test with a mocked root element and same-origin draft fetch**, not a full Chromium/real-browser E2E test. Browser rendering/navigation and a real authenticated Admin session remain separate QA work.

### Current safe boundary

All Admin action and database integration checks above target disposable local Supabase. No Production catalog writes, Production migration, publication/current-pointer change, Edge Function deployment, Admin or customer Website deployment, Vercel domain change, or checkout activation occurred. The only Git writes were to `work/production-source-audit`; `main` was not written. Current deals remain fixed-price with INCLUDED/zero-surcharge mappings; selectable product/flavour upgrades and +price charges remain future-only. GST remains deferred.


## Catalog V3 authoring and product-detail UX implementation — 2026-11-23

### Admin Catalog V3 authoring changes

- The existing V3 Admin workspace now supports editing menu/deal categories through the authenticated `catalog_category_upsert` command. Category kind is immutable in this editor; no direct PostgREST writes were introduced.
- Product create/edit continues through the finite authenticated product command and supports optional standalone price only when `is_standalone_sellable=false`.
- Existing fixed deals can now be edited through a dedicated `deal-edit` action. The editor only accepts the currently approved shape: one `FIXED_BUNDLE` deal variant, one product-variant option per active component group, fixed quantities, `INCLUDED` mapping and zero surcharge.
- Fixed deal edits preserve deal, variant, group, option and mapping IDs for retained records. Removed groups/options/mappings are retained but marked inactive; records are not deleted.
- Edit workflow: read current detail and capture draft revision; reject stale revisions; temporarily deactivate deal and variant; update fixed component groups; read the deal back; rebuild INCLUDED/zero-surcharge mappings including deactivation of removed mappings; preserve or change the supported Flame Hour global assignment; verify the inactive deal contents; restore its prior active state and prior availability; read back and verify again. Any error leaves a visible partial-operation warning with the exact deal ID/stage; it does not create a replacement deal.
- The edit form deliberately preserves the active state and lets the user change availability. It does not expose selectable flavours, product alternatives, surcharge fields or future `+Rs.` upgrades.
- Deal editing fails closed for non-fixed variants, selectable/variable groups, surcharge mappings, multiple/branch-specific schedules, or a schedule other than the exact currently approved Flame Hour schedule.
- Deal creation now fails closed when duplicate `Deals` categories/collections or duplicate `Flame Hour daily` schedule names exist. A pre-existing Flame Hour schedule must match exactly seven weekly windows, Monday–Sunday, 3 PM–5 PM, `Asia/Karachi`; the editor will not silently create a second schedule to bypass a conflict.

### Customer-facing V3 product detail preview

- The separate non-ordering V3 catalog preview now opens product details in an accessible `<dialog>`, rather than rendering the variant selector inline on each product card.
- Multi-variant products expose their product-variant selector inside the detail dialog. This supports the published The Smash Single Patty / Double Patty price choice in the correct product detail context.
- Single-variant products select their sole variant automatically in the dialog.
- Published option price and any published customization descriptions are shown individually. The preview does not calculate a cart subtotal/final checkout total, add to cart, quote, or submit orders.
- The preview dialog closes when branch/fulfilment context changes or the catalog reloads. The preview remains a separate no-index page and is not wired into the active V2 customer storefront.

### Verification

- Admin Static Checks run **45142741892**: 58 tests passed, zero failed; Admin asset/invitation wiring checks passed.
- Disposable local Catalog Importer QA run **45142711936**: complete migration replay passed; 25 products, 28 variants, 6 fixed-price deals and 18 component groups/options/mappings imported; snapshot valid; SQL publication validator returned zero errors; retry created zero further mutations; the no-op Flame Duo edit executed through the actual Admin workspace with 4 authenticated catalog mutation RPCs, preserved price/contents/availability/active state and left strict publication validation passing; publication rows remained zero; disposable stack cleanup passed.
- Later disposable local Catalog Importer QA run **45142711936** also applied the latest deal/schedule conflict guards and completed with success.
- Website Static Checks run **45143263591** passed: syntax, core catalog regression tests, preview regression tests and inline-script parsing.
- Earlier Admin/Website workflow attempts with failures were corrected; use the successful latest runs above as the current evidence. Deployment workflow jobs remain skipped by their explicit release gates.

### Remaining product work / release boundary

- The Admin workspace and V3 product-detail dialog are source changes. Neither the Admin preview nor customer Website preview was deployed; the deployment workflows were intentionally skipped.
- The product-detail dialog is on the separate read-only `catalog-preview.html` path, not yet the active customer storefront. The active `index.html` still has its old V2/static product/order contract.
- The current production order API/schema is not deployed/complete. Do not connect the old cart to V3 or enable customer ordering until server-side quote/pricing, order create, idempotency, availability, cancellation and delivery contracts are implemented and tested.
- No browser-based live Admin sign-in/E2E session has been run. Current Admin integration QA calls the actual workspace handlers with a mocked DOM root and a real disposable Supabase database.
- Production catalog remains empty and unpublished. No Production migration, catalog import, publication/current pointer change, Edge Function deployment, Vercel deployment/domain change or checkout activation was performed.
- The only source/documentation writes were on `work/production-source-audit`; `main` was not modified.
- Current deals remain fixed-price with INCLUDED/zero-surcharge components. Selectable deal products/flavours and +price upgrades remain future-only. GST remains deferred.


## Two-hour deployability sprint checkpoint — 2026-11-23

The POS and Rider apps are existing substantial applications; work is focused on API connections and targeted touch-ups, not replacement. Source on `work/production-source-audit` now routes POS/Rider role and operational reads through authenticated Edge Functions, uses production `user_roles.role_key`, scopes dispatch by server-resolved branch, and rejects ambiguous Rider multi-branch access. Direct browser reads of private role, order, delivery and rider tables were removed from the affected POS/Rider paths.

Latest static verification:
- POS/Rider Static Checks #16 passed, including API-only reads, explicit delivery-selection payloads, and missing-vs-zero area-fee handling.
- Website Static Checks #144 passed, including the delivery selection and missing-vs-zero fee checks.
- Admin Static Checks #82 passed.
- Edge Function Static Checks #40 passed.

The detailed checkpoint and remaining release gates are in `docs/handoffs/2026-11-23-two-hour-release-readiness.md`. Full Production deployment remains NO-GO: the live Production DB has no order/delivery/payment/rider operational tables or RPCs; catalog counts and publications are zero; only Staff Admin Edge Function v1 is deployed; ordering flags are disabled; Storage and Realtime are empty; preview credentials/gates remain unconfigured. No Production writes or deployments were made.


# USER-APPROVED PRIORITY — ALL POS ORDER TYPES MUST SYNC TO DATABASE
**Confirmed:** 2026-11-24 (user clarification)

The highest-priority POS data requirement is that **every POS order type is persisted in the central Production database**: Dine-in, Takeaway, and Delivery. IndexedDB is the local-first working store and durable offline outbox, not a permanent destination for Dine-in/Takeaway orders.

Required behavior:
- Save every order locally first so the cashier can continue even with no internet.
- When online, automatically synchronize pending POS orders to Supabase. On an offline-to-online transition, resume automatically; no manual retry should be required.
- Keep unsynced order writes and payment/status mutations in a durable local outbox until the server confirms them.
- Use the stable local order ID as the idempotency identity. A timeout/lost response must be reconciled before retry; the same local order must never create a duplicate cloud order.
- Dine-in open checks must sync on first save and subsequent edits must update the same cloud order, not create a new order. Preserve table identity/name and any preorder scheduling data in the database (the current Production orders schema does not yet have table/scheduled fields; design an additive migration if needed).
- Takeaway maps to database fulfillment type `pickup`; preserve the POS-facing label `Takeaway` in the client/UI projection.
- Delivery must still enter the shared Online Orders workflow as a POS-source delivery order and create its delivery task. It must use the same durable sync/retry/idempotency guarantees as the other POS types.
- Do not let local payment method selection or a rider's Delivered status imply server-side payment collection. Actual collections must be represented by payment records. If a payment is taken while offline, queue the payment command durably and replay it idempotently after reconnection; only then mark the server order paid/completed and move it to history.
- Website order throttles apply to website traffic only, never POS sync.
- Keep catalog pricing validation and authoritative totals server-side; do not trust client totals or client-supplied branch/restaurant IDs.
- Preserve existing POS manual order-entry UX, table workflow, receipt confirmation, delivery board, staff role rules, and rider lifecycle. Do not rebuild the POS.

## Current implementation gap confirmed by source audit
- With `FLAME_CHICK_ORDER_API_READY=true`, `syncPending()` immediately delegates to `syncPendingPosDeliveryOrders()`.
- That specialized function intentionally filters to POS Delivery and explicitly leaves Takeaway/Dine-in local.
- Takeaway receipt finalization currently marks local status Completed/Paid and queues a generic local record, but the Supabase-ready sync path does not upload it.
- Dine-in open checks are locally queued and trigger sync, but the Supabase-ready sync path excludes them.
- Delivery has a separate immediate submission path; unify all three under a durable order outbox while preserving delivery's shared Online Orders board placement.
- Production already has `orders.local_order_id` and a unique idempotency constraint on (restaurant_id, branch_id, source, idempotency_key). Existing order item, deal-component, modifier, payment and status-history tables should be reused.
- Production `orders.fulfillment_type` supports `delivery`, `pickup`, `dine_in`; `orders.status` does not support local-only labels such as `Open` or `Scheduled`. Add an explicit safe mapping and persist table/scheduling data via a reviewed additive schema change if required.

## Next implementation stage
Design and implement a single authenticated POS sync contract and service-role-only transactional RPC for create/update of Dine-in, Takeaway and Delivery orders; persist order line snapshots/components/modifiers and table/schedule data; queue offline payment/status operations separately with idempotency; then update POS sync/reconnect handling and tests. Test all three order types online and offline, edit/replay, lost-response reconciliation, payment replay, duplicate/concurrent retries, and ensure no rider-delivered order is treated as paid. Keep Production schema/functions/deployments unchanged until the source migration and full disposable QA are reviewed and separately approved. Manual backups remain a prerequisite before accepting real customer orders.


# 2026-11-24 — Unified POS sync implementation checkpoint (IN PROGRESS / NOT READY)
- User's top priority: Dine-in, Takeaway and Delivery must all persist to Production database; IndexedDB is local-first storage and durable offline outbox; auto-sync when connection returns.
- New source-only candidate migration added: `supabase/migrations/20261124050000_flame_chick_unified_pos_order_sync_v1.sql`.
- Candidate introduces `flame_chick_sync_pos_order(jsonb)`, idempotent local order identity, local revision protection, item/component/modifier persistence, delivery task creation, table/scheduled dine-in fields, and optional queued payment ledger write. RPC is intended to be service_role-only SECURITY DEFINER with empty search_path. A follow-up source commit `e376d2c4c2e010409d079eba3676b70f318048a2` fixed a replay path so same-revision identical requests do not rewrite order item rows/history.
- This is an incomplete source candidate. It has NOT been integrated into Order API, POS sync worker, or end-to-end tests; do NOT treat as completed or deploy it. The current POS still filters cloud sync to Delivery only and still excludes Dine-in/Takeaway. The existing online event handler already calls `syncPending()`; keep it and extend the worker rather than replacing IndexedDB.
- Critical remaining work before any apply/deploy: Order API must derive restaurant/branch/actor from verified staff session; normalize old POS cart product IDs and legacy deal choices to current V3 publication IDs; invoke `calculateWebsiteOrder` server-side (including deals/components/modifiers) and build canonical payload with server totals/hash/revision; reconcile idempotency response; update board select/normalizer to actual Production columns; update POS local worker to all fulfillment types and keep all failed/unconfirmed records queued; preserve existing receipt confirmation and offline payment commands with stable request UUIDs; do not mark Paid based on payment-method selection; delivery rider Delivered remains unpaid until cashier collection.
- Candidate migration needs review/fixes before it can be considered QA-ready. Specifically verify transaction atomicity, constraints and idempotency under concurrent calls, stale-revision response handling, payment retry behavior, and all table/ordering edge cases. Add SQL tests and a real local Supabase/PostgREST/Edge API integration test covering dine-in, takeaway, delivery, edits, offline replay, lost response, concurrent retries, and payment replay.
- Latest push CI was triggered after the migration source change: run `45332812304` (workflow `QA Flame Chick catalog publication validation fixes V1`) and run `45332866711` (same workflow after replay fix) were pending/in progress at checkpoint; do not report success until inspected. Other triggered workflow run: `45332866786` pending.
- Production remains unchanged by this work: do NOT apply the candidate migration, deploy Order API/POS, set secrets, enable Realtime, or publish ordering until the complete source implementation passes disposable local QA and a separately reviewed Production rollout.
- User has a two-hour setup deadline. Prioritize a verified working core and report honestly if the deadline cannot be met safely; do not sacrifice the database/payment/offline safeguards or pretend a partial migration completes the requirement.


# 2026-11-24 — Unified POS sync continuation checkpoint (LATEST)

## User's explicit top priority
All POS order types — **Dine-in, Takeaway, and Delivery** — must be persisted in the Production database. IndexedDB remains the durable local-first store and offline outbox. If internet is unavailable, the order must remain safely in IndexedDB; when connectivity returns, sync must start automatically and reconcile with the database. Do not restrict cloud sync to Delivery. This is the current top priority.

## Exact repository state
- Repository: `itsfahadahmed1234-creator/flame-chick-platform` (owner spelling includes `ahmed`).
- Branch: `work/production-source-audit`.
- Latest commit: `897f943cff9a7a5568678a0a9c808a8a1da69808` — “Harden POS sync ledger balances and idempotent replay side effects”.
- New source-only candidate migration: `supabase/migrations/20261124050000_flame_chick_unified_pos_order_sync_v1.sql`.
- Updated handoff documents: `PROJECT_HANDOFF.md` and this continuation file. Read both first in the next chat.
- Production Supabase project: `adkrxfnawdiljhjaavnj`, Mumbai `ap-south-1`, Free plan.

## What was checked / workflow status
- Previous checkpoint workflows all succeeded on commit `e376d2c4c2e010409d079eba3676b70f318048a2`: staff role boundary QA run `45332866687`, catalog publication validation run `45332866711`, Catalog V3 importer local DB run `45332866786`.
- New workflows triggered on latest commit `897f943cff9a7a5568678a0a9c808a8a1da69808` and were **in progress** at last check: `45334043211` (catalog publication validation), `45334043248` (staff role boundary), `45334043208` (Catalog V3 importer). Recheck them before further edits; do not assume they passed.
- Production has NOT been modified by the unified-sync candidate. Do not apply this migration or deploy any new Edge Function until the candidate is corrected, API/POS integrated, and end-to-end QA passes. Prior seven operational migrations remain the only approved/applied set.

## Existing POS behavior discovered — preserve it
- POS has manual order creation, dine-in table checks, takeaway receipts, and delivery checkout already. Do not rebuild the POS.
- Current `syncPending()` starts with `if(FLAME_CHICK_ORDER_API_READY){await syncPendingPosDeliveryOrders();return;}`; the active delivery-only worker intentionally ignores dine-in and takeaway. This is the behavior to replace with unified sync.
- `saveLocalOrder()` saves manual orders to IndexedDB stores `orders` and `queue`; dine-in table checks are local and need to sync as mutable open orders. Takeaway is currently finalized as local completed/paid (must change: cashier receipt/payment confirmation is the only proof of collection; don't fabricate paid records from selected payment method). Delivery currently gets sent to the Online Orders board and must remain there as source POS.
- Existing online event handling already calls `syncPending()`; keep it and extend the worker. Ensure startup, online event, visibility/focus, and periodic retry all call a single idempotent outbox processor.
- Existing POS API routes support staff auth, board, status, cancellation/rejection and payment collection. Board currently has invalid select columns/relations (see below).

## Candidate migration status — NOT QA-READY
File: `supabase/migrations/20261124050000_flame_chick_unified_pos_order_sync_v1.sql`.
- Adds a proposed service-role-only SECURITY DEFINER RPC `flame_chick_sync_pos_order(jsonb)`, local order ID/idempotency, monotonic local revision, dine-in table/scheduled fields, line/modifier/component snapshots, delivery task creation, and optional payment ledger support.
- Latest commit `897f943...` improved balance_due maintenance, normalizes legacy payment method names to DB-supported values, and wraps delivery task/history writes so same-revision replay does not duplicate those side effects.
- Candidate is still a draft. The SQL RPC currently accepts client-supplied totals/item snapshots and only checks arithmetic consistency; it does **not yet** independently derive prices/discounts from current published V3 catalog. Never trust these amounts in Production. The API must canonicalize/prices items first; the RPC must only accept a trusted canonical payload from the server and should bind/hash it. Verify all column constraints, idempotency uniqueness, locking, stale revision handling, and SQL syntax against disposable local Supabase before applying.
- Recheck that payment writes occur only after an explicit cashier-confirmed payment action. A chosen payment method or printed receipt does not mean cash collected. Delivery marked Delivered is still unpaid until cashier collects. Partial collection updates balance; full collection completes and moves order to history. Do not send payment entries just because an offline local UI has a payment-method selection.

## Critical architecture gap: Catalog V3 vs current POS
- Catalog API returns immutable V3 snapshots and explicitly does not adapt them to legacy schema V2.
- Current POS `adaptFlameChickCatalog()` expects schemaVersion 2, fields such as `CategoryID`, `ProductID`, `VariantID`, `DealID`, and legacy compatibility rows. The published catalog API returns V3 and currently fails closed in POS. Do not change the API to lie about schema version.
- Current POS cart holds a mixture of legacy product variant IDs, deal IDs, and deal choice IDs. The trusted order API uses `calculateWebsiteOrder` plus `FlameChickCatalogV3` and `FlameChickCatalogV3DealView`; it expects canonical V3 product/deal/modifier selections.
- Implement/review a real POS catalog adapter from canonical V3 to POS UI, or change POS selection payload creation to retain V3 IDs and component option IDs. Do not guess legacy-to-V3 mapping. Ensure deals including fixed and choice components, product modifiers, size pricing, availability, and delivery area fee are handled server-side.
- Server must resolve branch/restaurant/actor from verified staff profile; do not accept body-supplied branch/restaurant as authority. POS delivery must be allowed by staff even if public website ordering flags are disabled.

## Order API integration still missing
- `supabase/functions/flame-chick-order-api/index.ts` currently calls missing DB RPCs `flame_chick_create_order` and `flame_chick_update_order_status`; implement the correct unified POS sync endpoint using `flame_chick_sync_pos_order` after canonical V3 pricing/validation is complete.
- Extend RPC allowlist/type and route; authenticate Admin/Owner/Manager/Cashier, derive actor/branch from `resolveStaffContext`, and use service-role-only RPC.
- Board `readOrderBoard()` currently selects nonexistent columns `table_id`, `table_number_snapshot`, `tax_amount`, `service_charge`, `tip_amount`, nested `order_items.tax_amount`, and nonexistent relation `order_item_components` (verify actual FK relation names before select). Production schema has `table_reference`, `table_label_snapshot` (candidate migration adds these), and no GST/tax/service-charge/tip fields; `order_item_components` is a real table and FK relation, but confirm PostgREST embed name/relationship. Remove unsupported columns, preserve product/deal snapshots and modifiers/components.
- Production `orders` supports fulfillment types `delivery`, `pickup`, `dine_in`; statuses include new, accepted, preparing, ready, out_for_delivery, delivered, collected, served, completed, rejected, cancelled, returned. It has check constraints: total = subtotal - discount + delivery_fee, delivery fee snapshot matches, customer phone currently has a NOT NULL/check constraint until candidate migration relaxes it, and payment method summaries are not the same as payments ledger methods.
- Production `order_item_components`, `order_item_modifiers`, `order_status_history`, and `payments` exist. `payments.payment_method` accepts only cash/card/bank/wallet/other; map bank_transfer→bank, cod→cash, online→other only for summary display, never claim payment is collected.

## Required implementation order in next chat
1. Re-read both handoffs, inspect branch head, inspect all workflow runs above. Do not ask user to repeat context.
2. Audit and fix candidate SQL against exact live schema/check constraints. Use a disposable local DB replay. Add a deterministic SQL fixture that covers dine-in, takeaway, delivery, update revision, identical replay, conflicting replay, concurrent duplicate, and partial/full payment semantics. Fix any constraint mismatch before API integration.
3. Resolve V3 catalog/POS compatibility correctly. Inspect catalog snapshot schema, POS UI selection model, deal configurator and pricing engine. Implement adapter or V3 payload path and tests; no legacy ID guessing.
4. Implement server-side POS quote/canonicalization using current published V3 snapshot and `calculateWebsiteOrder`/deal view, but do not apply website-only branch enablement or website phone rate limits to POS. Compute server totals, delivery fee, modifiers, deals, components, publication version, stable request hash. Verify current catalog sellability.
5. Implement Order API sync route and use only trusted server-derived actor/restaurant/branch. Use `flame_chick_sync_pos_order` only after the trusted canonicalization is in place.
6. Replace delivery-only `syncPendingPosDeliveryOrders()` early return with unified IndexedDB outbox sync for all three fulfillment types. Preserve unsynced rows until server confirms/reconciles; never delete queue row on timeout. Use stable local order ID + revision + request hash; on lost response, query by local identity/idempotency and retry safely. Backoff must not stop future automatic sync. Do not let stale in-flight response overwrite a newer local edit.
7. Distinguish local dine-in open check updates from takeaway and delivery finalization; sync edits and status/receipt state. All order types should appear in database and POS board/history according to lifecycle, source POS. Do not force dine-in and takeaway into delivery board if UI should show separate views; persistence is mandatory.
8. Payment semantics: order created unpaid by default; only explicit cashier collection records payment; delivery Delivered does not collect; partial balance remains; full payment completes. Offline payment actions need their own stable payment request UUID and queue, replay-safe. Do not report a payment as collected until the server acknowledges it.
9. Fix board query to exact schema and test PostgREST embeds/normalization for website + POS orders of all fulfillment types.
10. Run full local migration replay + Edge Function API/PostgREST/Postgres end-to-end tests including offline/reconnect, timeout/lost response, duplicate/concurrent retries, edited order, deal/modifier selections, delivery task, payment replay, branch/role boundaries. Then run all relevant GitHub Actions and inspect logs.
11. Update both handoffs with exact commits, workflow IDs/results, what's done, what remains, and explicit Production safety status.
12. Only after local QA passes, prepare a separate reviewed Production rollout. No Production migration apply, Edge Function deploy, secret setup, Realtime enablement, or customer-order activation without explicit authorization for that stage.

## Fixed business constraints — preserve
- Production is being built; no real customer orders currently operating.
- Free Supabase plan only; no paid upgrade without explicit approval.
- GST/tax fields and calculations deferred; do not add GST now.
- Rider lifecycle only Accept → Picked up → Delivered; no “At restaurant”.
- Rider Delivered does NOT mean payment collected. Cashier collection completes the order.
- Delivery offer expiry 60 seconds; reject/expire returns to POS for reassignment.
- Delivery failure: rider reports return; Manager physically confirms return; cancellation/return audit preserved.
- Roles: Admin + Owner full authority; Manager POS/return confirmation, no admin panel/deletion; Cashier POS/rider assignment/rejection/cancellation audit, no deletion; Rider only own assigned offers.
- Website order rate limits are website-only (3/min, 3/10 min, 15/hour), never POS.
- Manual backup/restore procedure deferred until before real customer orders are accepted; must be done then.
- Do not deploy Rider Web Push: push remains deliberately disabled/fail-closed (PUSH_NOT_CONFIGURED 503); polling/commands remain the current approach.

## Next-chat opening instruction
Continue on `work/production-source-audit` at latest branch head. Read `docs/handoffs/2026-11-23-new-chat-continuation-handoff.md` first, then `PROJECT_HANDOFF.md`. Start by checking workflow runs `45334043211`, `45334043248`, `45334043208`; then audit candidate SQL. The immediate target is unified offline-safe sync for Dine-in + Takeaway + Delivery, not a new POS UI. Proceed carefully without asking user to restate known requirements. Do not claim completion or touch Production until end-to-end tests pass and rollout is separately authorized.


# 2026-11-24 — Trusted POS V3 pricing foundation (SOURCE ONLY; sync still incomplete)

**Latest verified source commit:** `3b9c070c966b41509670f828764fa41be821911b`  
**Branch:** `work/production-source-audit`

## What changed in this slice
- Added an explicit `staffPos` dependency option to the shared V3 pricing engine. It is not read from the browser request; the future Order API must set it only after bearer-token verification, role authorization, and branch resolution.
- Trusted POS pricing now accepts all three canonical fulfilments: `delivery`, `pickup` (POS UI label Takeaway), and `dine_in`. Normal website calls still accept only `delivery` and `pickup`.
- POS pricing does not require website-ordering flags. It still requires the selected branch to exist in the current published V3 snapshot and still validates product/variant availability, deal schedule/branch availability, modifier rules, and server-side prices.
- POS walk-in customer phone may be omitted; a supplied phone is still validated. The API must continue requiring a phone for POS Delivery before RPC submission.
- V3 deal availability view accepts `dine_in` only when the internal `staffPos: true` option is passed. Public website callers cannot use that option.
- Added regression tests for dine-in pricing with website ordering disabled, optional walk-in phone, pickup POS pricing with website flags disabled, and rejection of unavailable published products.

## Verification
- Website static checks passed: run `45337053027`.
- Edge Function static/type/API/pricing checks passed on the successive source commits: `45337053042`, `45337060211`, `45337063925`.
- Existing disposable catalog-publication validation and full migration replay passed: run `45334043211`.
- Existing staff role boundary, operational schema, delivery commands/concurrency and actual Website Order API tests passed: run `45334043248`.
- Catalog V3 importer local database workflow passed: run `45334043208`.
- These green workflows do **not** test the new unified POS outbox/RPC end-to-end. The new pricing slice is covered by the Edge Function test job; it is not a claim that POS synchronization is complete.

## Still unfinished — immediate next work
1. Implement a staff-only POS sync API action. Authenticate the bearer token, resolve `resolveStaffContext`, derive restaurant/branch/actor exclusively from that trusted context, reject Rider role, and call `calculateWebsiteOrder(..., {staffPos:true})`. Do not trust browser totals, catalog IDs outside the published snapshot, actor, branch, or role.
2. Canonicalize POS cart rows to V3 product variant IDs, modifier-group selections, deal variant IDs, and exact component option IDs. The current POS catalog adapter still expects V2; the live catalog API returns V3. Do not guess legacy ID mappings.
3. Build the exact RPC payload expected by `flame_chick_sync_pos_order(jsonb)`, including server-derived totals, publication/version, item/component/modifier snapshots, request hash, stable local ID, and monotonic revision. For Delivery, validate current branch delivery area and Not Listed fee on the server.
4. Extend the RPC/API integration tests for authenticated staff POS create/update and verify exact production-column/constraint compatibility against disposable local Supabase.
5. Replace the delivery-only `syncPendingPosDeliveryOrders()` dispatch with one durable IndexedDB outbox processor for all three fulfilment modes. Preserve startup/online/visibility/focus retry, stable identity/revision, lost-response reconciliation, and queued rows until server acknowledgement.
6. Separate order sync from payment collection. Takeaway receipt printing/payment-method choice must not mark an order paid. Dine-in table close and Delivery Delivered must not imply payment collection. Add explicit cashier collection commands with their own stable request UUIDs; replay offline collections idempotently.
7. Fix and test `readOrderBoard()` against actual columns/embeds, then test board/history normalization for all POS fulfilment types.
8. Run full disposable local migration replay + SQL fixture + actual Edge API/PostgREST/PostgreSQL tests for Dine-in/Takeaway/Delivery, edits, offline/reconnect, lost response, concurrent retries, deals/modifiers, delivery task, partial/full payment replay, and staff/branch boundaries.

## Production safety
Production remains unchanged by this source-only work. The live migration ledger remains at 33 applied migrations; the candidate `20261124050000_flame_chick_unified_pos_order_sync_v1.sql` remains unapplied. Do not deploy functions, set secrets, enable Realtime, apply this candidate migration, enable website orders, or deploy Vercel as part of this step. No GST/tax fields or calculations. Free plan only. Keep IndexedDB; do not rebuild the POS.



# 2026-11-24 — POS V3 database-catalog adapter foundation (NOT YET WIRED INTO POS)

**User clarification:** Flame Chick Production is the intended production system being built. There is no live operation and no real customer/order production data. Continue building the real Production architecture; use disposable local Supabase for migration and integration tests. Do not seed fake operational data into the Production project.

**Catalog-source decision (explicit):** The POS must use the new published database-backed V3 catalog as its only menu source. Do not use the old V2 catalog or V2 legacy identifiers as a fallback. Keep the existing POS screen/workflow; replace its catalog integration, not the POS itself.

## Source files added
- `apps/flame-chick-pos/catalog-v3-adapter.js`: standalone V3-to-POS display projection. It validates the V3 snapshot through the shared catalog contract, resolves a branch, uses database time and the shared V3 deal view, carries V3 product/variant/category/deal/component-option IDs, respects branch availability and sellable/priced variant requirements, and does not map legacy IDs.
- `tests/pos-catalog-v3-adapter.test.mjs`: regression tests for V3 identity preservation, branch availability, null/non-standalone pricing, exact deal IDs, unavailable deals, multi-branch selection and fail-closed V2/time handling.

## Important current status
- These files are a separate adapter/test foundation only. The existing `apps/flame-chick-pos/index.html` has **not yet been wired to load/use this adapter** and still expects schema V2. Do not describe the POS as V3-integrated or operational.
- The test file has been added, but its execution has not yet been confirmed by a CI run. Existing successful POS static checks ran on the earlier adapter commit and do not validate this new adapter/test.
- The current published database snapshot read-only inspection returned schema V3, publication number 2, 1 branch, 8 categories, 25 products, 28 variants, 6 deals, 18 component groups/options/mappings. It currently has zero modifiers, zero modifier assignments/rules, zero delivery areas, and zero drink options. Do not infer that empty tables mean the POS can assume modifiers or delivery fee data exist; fail closed for any required unavailable setup.
- The single current branch has website ordering disabled; POS staff ordering must not depend on those website flags.

## Next exact work
1. Execute the new adapter test with the existing V3 fixture and correct any mismatches against the actual contract.
2. Wire the POS page to load the V3 contract, V3 deal view and adapter before the POS application code. Replace the V2 health/schema check and V2-shaped cache adapter with V3-only loading; persist the immutable V3 snapshot and a normalized display projection in IndexedDB. Keep V3 IDs in cart lines.
3. Replace the V2 modifier UI adapter with the shared V3 `buildProductModifierGroups` / `validateModifierSelections` contract. Keep size-specific modifier prices from V3 rules; do not infer FREE/FIXED/BY_SIZE fields.
4. Replace the old V2 deal UI with V3 `buildDealViewModel` variants/groups/options and `validateDealSelections`. Submit exact `deal_variant_id`, `component_group_id`, `component_option_id`, quantity and nested modifier IDs to server pricing.
5. Implement authenticated staff POS quote/create/update API. Derive staff, branch, source and permissions from the authenticated staff context; never trust browser totals or browser-provided `staffPos`. Use V3 server pricing and current publication/database time.
6. Integrate all three fulfilments with the durable IndexedDB outbox and the unified sync RPC; preserve stable local identity, revision conflict protection, server acknowledgement, lost-response reconciliation and offline retry.
7. Test dine-in table leases/uniqueness across two terminals, all three fulfilments, edits, modifiers/deals, delivery fee validation, payments, concurrency, realtime board and offline reconnect against disposable local Supabase.
8. Only after full disposable integration tests pass, review the migration and deploy/cut over deliberately. No unverified migration.

## Safety
No Production DB changes, test orders, customer records, function deployment, Vercel deployment or Realtime changes were made in this adapter step. No GST/tax changes. Free plan only. Keep the existing POS UI and IndexedDB offline-first design.


# 2026-11-24 — Cashier delivery-payment popup narrowed to requested methods

## User-confirmed workflow
After the Rider marks a Delivery order Delivered, the Cashier/Manager/Admin/Owner opens **Collect Payment**. A popup requires one method:
- **COD** → database payment method `cash`
- **Card** → `card`
- **Online/bank transfer** → `bank`

The cashier confirms the method only after receiving the **entire outstanding balance**. There is no editable partial amount and no Wallet/Other choice in this popup. On successful server confirmation of zero balance, the order must be `completed`, disappear from active Delivery orders, and appear in Order History. Rider Delivered remains delivery-only; it never collects payment or completes the order.

## Source changes
- Added `apps/flame-chick-pos/payment-collection.js`: strict three-method mapping and UUID/full-balance request validation.
- Updated `apps/flame-chick-pos/index.html`: removed editable payment amount and extra payment choices from the delivery collection popup; changed action label to **Confirm method & collect payment**; it uses the current authoritative server balance and the same idempotent request UUID on uncertain retries; it refuses a success response unless the server confirms `completed=true` and `balance_due=0`; after success it refreshes active orders and Order History.
- Added `tests/pos-payment-collection.test.mjs` for exact method options, database mapping, full-balance payload and invalid request rejection.
- Updated `tests/ops-source-hygiene.test.mjs` for the new collection UI contract.
- Updated `.github/workflows/ci-ops-static.yml` to run the new test.

## Existing backend reused, not duplicated
The existing source-only migration `20261124033426_flame_chick_payment_collection_v1.sql` and Order API already implement a service-role-only, security-definer, row-locked, idempotent payment transaction. It checks branch-scoped staff roles (Admin/Owner/Manager/Cashier), prevents over-collection, records the ledger and audit row, and completes the order only when balance reaches zero. That migration is not applied to Production. Do not add another payment RPC or duplicate ledger logic.

The existing backend also allows partial payments for other potential workflows; this requested Delivery popup now always sends the full current outstanding balance. No card gateway, bank API verification, wallet, or online gateway integration is implied by the label Online/bank transfer: it is a cashier-recorded method after receipt/verification outside this app.

## CI / current status
- An initial POS static workflow failed because its old source-hygiene test explicitly required the old editable partial amount and five-method popup. The assertions were updated to the new requirement.
- Latest run for the updated source-hygiene assertions: `45339760906` was queued at checkpoint time; poll it and inspect any failure logs before calling the tests passed.
- Admin static checks passed on earlier commits. POS preview deployment remains skipped by the configured fail-closed readiness gate.
- No Production database changes, function deployments, Vercel deployments, fake customers/orders, or Realtime changes were made.

## Still outstanding
The POS is **not yet wired to the V3 catalog adapter**; the existing page still has the legacy V2 catalog dependency. Continue the V3-only POS integration before claiming the POS is ready. Then implement and test the authenticated staff POS sync API, unified IndexedDB outbox for Dine-in/Takeaway/Delivery, real disposable local Supabase integration, offline/reconnect/revision/idempotency/concurrency tests, board/history correctness and payment migration validation. Do not apply any migration or deploy until all relevant disposable tests pass. Keep Production as the target system being built; it currently has no live customer/order operation. No GST changes; Free plan only.


# 2026-11-24 — POS published V3 catalog cutover (menu read path only; order path intentionally gated)

## Completed source integration
- POS now loads the shared website V3 catalog contract, V3 deal view, and `catalog-v3-adapter.js` before its main application code.
- Health responses are validated with `FlameChickCatalogV3.validateHealth`; catalog download must match V3 schema, publication ID and version hash.
- IndexedDB menu cache records schemaVersion 3 and the publication/version metadata.
- Existing V2 catalog cache is discarded from the menu/catalog stores at startup. Orders, tables and queue stores are not deleted by this cache reset.
- POS menu projection uses V3 category/product/variant IDs, published prices, branch product/variant availability, subcategories and database timestamp.
- Product modifier groups now come from the shared V3 `buildProductModifierGroups` logic for the selected product variant, with resolved V3 minor-unit prices. No V2 modifier tables or legacy IDs are used in this read path.
- Unavailable/scheduled/branch-unavailable deals remain visible in the menu as disabled entries; the POS no longer silently hides them.

## Fail-closed safety gates (important)
The current Order API `action=create` for staff still calls the older `flame_chick_create_order` RPC and does not invoke the V3 server-side quote/pricing path. The current local cart and delivery create payload are also still legacy-shaped. The old deal picker still expects V2 `dealComponents` and cannot correctly represent V3 deal variants/component groups.

Therefore:
- `saveLocalOrder()` now refuses order submission when the V3 catalog is loaded, with an explicit message that V3 staff pricing/sync must be connected first. This prevents V3 IDs being sent into legacy order RPCs or creating wrongly priced/structured records.
- V3 deal buttons remain disabled until the V3 deal variant/component selection and server payload are implemented.
- The menu can be read from the published V3 snapshot, but POS checkout is **not yet operational**. Do not remove these gates or call the POS complete until the next phase is finished.

## CI
- `tests/pos-catalog-v3-adapter.test.mjs` now runs in the POS static workflow.
- `tests/ops-source-hygiene.test.mjs` includes V3-only loader/cache, unavailable-deal display, V3 order fail-closed and V3 deal fail-closed assertions.
- Run `45340945412` passed on commit `8df0ef51e5b175e09aa34fe1933caaae49127bd7`, before the final order/deal gates were added. A new run for the latest commits must be checked; do not reuse the earlier pass as proof of the final tree.
- Older failed runs during test migration are historical; current verification is the latest workflow run for the final head SHA.

## Next exact implementation work
1. Implement a trusted staff V3 quote endpoint/action that resolves the authenticated staff identity, branch and fulfilment from trusted session context. Call shared `calculateWebsiteOrder` with `staffPos:true` only server-side. Never trust browser prices, branch IDs, totals, or `staffPos`.
2. Add a staff-only V3 order create transaction/RPC using the canonical priced result and idempotency key; preserve cashier actor, source, branch, POS device/register metadata and audit fields. Review the existing order tables/RPC and migration dependencies before drafting any migration.
3. Implement V3 product cart payloads (`kind: product`, `product_id`, `product_variant_id`, modifier group IDs and modifier IDs) and V3 deal selector/cart payloads (`kind: deal`, `deal_id`, `deal_variant_id`, exact component group/option/product/variant IDs and nested modifiers). Validate selections through shared V3 validators and let server pricing calculate totals.
4. Connect Dine-in, Takeaway and Delivery to one durable IndexedDB outbox with local UUID, stable idempotency key, revisions, server acknowledgement, retry and lost-response reconciliation. Current legacy `syncPending` short-circuits to Delivery sync; Dine-in and Takeaway are not yet on unified server sync.
5. Load delivery areas/fees from trusted branch delivery configuration (not the V3 catalog arrays, which the V3 contract explicitly requires empty). Do not infer a zero/default fee.
6. Add disposable local Supabase migration/integration tests for all fulfilments, pricing/modifiers/deals, payment collection, offline reconnect, duplicate retries, two-terminal table concurrency, revisions and history.
7. Only after tests pass, review/deploy migrations and function changes deliberately. No Production migrations, test orders, fake customer records, Edge Function deployments, Realtime changes or Vercel deployments have been made in this stage.

User priorities/constraints unchanged: Flame Chick Production is the system being built and has no live customer/order production data; no GST/tax implementation; Free plan only; no rebuild of existing POS UI; no unverified migrations.


# 2026-11-24 — Authenticated V3 POS sync API foundation (source-only; not deployed)

## Implemented on this branch
- Added Order API action `sync_pos_order` for authenticated staff POS synchronization.
- Verifies the bearer token through Supabase Auth, resolves active staff role and single authorized branch server-side, and derives `actor_user_id`, `restaurant_id`, and `branch_id` from that trusted context. Browser-supplied actor/branch values are ignored.
- Only Admin, Owner, Manager and Cashier may sync; Rider is denied.
- Reads the current published V3 catalog through the service-only catalog RPC and uses shared `calculateWebsiteOrder(..., { staffPos: true })` server-side. Browser prices/totals are ignored.
- Validates publication/version, product/deal identities, variants, modifiers, quantities and branch availability through the shared pricing contract.
- Delivery fees are re-read from branch `delivery_areas` and `branch_delivery_settings`; listed area ID and Not Listed locality are validated. Dine-in/Takeaway cannot include delivery fields or delivery fee.
- Builds a canonical POS request hash and stable idempotency key `flame-chick-pos-<local_order_id>`, then calls service-role-only `flame_chick_sync_pos_order(jsonb)`.
- Does not set an initial payment method: a newly created order remains unpaid, and payment is a separate cashier collection action.
- Added a synthetic route-level Deno test for staff auth, server-derived actor/branch, server V3 price replacing browser price, and unpaid order result.
- Corrected the unapplied candidate SQL to allow nullable phone for Dine-in/Takeaway walk-ins and to keep payment method null until payment is actually collected. Added Not Listed locality persistence and validation.
- Updated `.github/workflows/ci-edge-functions.yml` so changes to the candidate POS sync migration run the Edge API checks.

## Verification
- Edge Function type-check and route integration tests passed on run `45342361392`, head `908571b5f528bb338e77a96881d7956c4d3b7c5c`.
- Run URL: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45342361392
- The prior failed run `45342253061` was caused by the second test inheriting the first test's restored global fetch. The test now installs its own isolated synthetic fetch; the latest Edge workflow passed.
- The Admin static workflow for the same head was also triggered and must be checked before declaring all current-head workflows green.

## Critical boundary / not yet complete
- Candidate migration `supabase/migrations/20261124050000_flame_chick_unified_pos_order_sync_v1.sql` remains source-only. It has NOT been applied to Production or any live database. Do not deploy the Edge Function or connect the UI until this migration has passed a disposable local Supabase reset/integration test.
- The SQL RPC writes V3-priced item snapshots supplied by the trusted Edge Function and revalidates branch, delivery fee, role, revision, and monetary arithmetic. It is not a substitute for the required disposable DB tests.
- POS UI still has its V3 fail-closed checkout gate. It does not yet call `sync_pos_order`.
- V3 deal UI selection/cart serialization remains gated. Do not enable deal buttons until component selections serialize into the canonical V3 payload.
- The single unified IndexedDB outbox and automatic replay for Dine-in, Takeaway and Delivery are not yet implemented. Current legacy sync paths remain and must not be represented as the completed offline design.
- Existing payment collection API supports `cash`, `card`, `bank`, `wallet`, `other`; the POS cashier-facing labels should map COD→cash, Card→card, Online/bank transfer→bank. Keep payment collection separate from order creation; delivery is not complete merely because rider marks Delivered.
- No Production migration, Edge Function deployment, Vercel deployment, test order/customer or fake production record was created.

## Next exact work
1. Check all workflows on the latest head; fix any failures before proceeding.
2. Run the candidate migration only in disposable local Supabase, reset from all migrations, and add real SQL integration coverage for product/deal snapshots, three fulfilments, branch delivery fees, unpaid orders, revision conflicts, idempotency, status/payment collection, history, and two-terminal dine-in table concurrency. Inspect and fix any SQL/RPC issue before considering production.
3. Connect existing POS UI to the V3 payload and new API; implement deal component selection before enabling deals.
4. Replace legacy delivery-only sync short-circuit with one durable IndexedDB outbox for Dine-in, Takeaway and Delivery, with stable local UUID/idempotency, revision, pending/attempt state, server acknowledgement, retry/backoff, reconnect trigger, and reconciliation after lost responses.
5. Test offline order capture and automatic sync after reconnect, duplicate retry, network timeout, terminal concurrency and history/payment behaviour.
6. Only after disposable integration and current-head CI pass, review deployment/migration sequencing explicitly. Production is the system being built and currently has no live customer/order records. No GST/tax logic; Free plan only; preserve existing POS UI.


# 2026-11-24 — Disposable POS SQL QA run 63 diagnosis and fixture correction

- Run 63 failed in the behavioral SQL fixture before the POS sync RPC was called.
- Exact PostgreSQL error: `STAFF_ROLE_SELF_ASSIGNMENT_DENIED` at fixture insertion into `public.user_roles`.
- Cause: the synthetic Cashier/Rider rows listed the target user as `assigned_by`; the production staff-role trigger correctly prohibits self-assignment.
- Corrected `supabase/tests/flame_chick_pos_order_sync_v1.sql`: bootstrap a separate synthetic Admin using the approved `assignment_method='initial_bootstrap'` path, then assign the synthetic Cashier and Rider with that Admin as actor. Added cleanup assertion for all three test Auth users.
- No application authorization rule or production migration was weakened to accommodate the test.
- Re-run 64 was triggered from this corrected test on commit `038bb1c1b7680144a8ea2cb9e1cc5485378e966a`; it is currently in progress. Final SQL behavioral result is not yet verified; check the failing/passing step logs before proceeding.
- Full migration replay had succeeded on run 63 before the fixture test began. Run 63 failure does not establish that the POS sync behavior passed or failed.
- Production remains untouched; local fixture transaction is rolled back by the SQL test. No fake records were written to the hosted project.


# 2026-11-24 — POS behavioral QA run 64 diagnosis; run 65 rerun

- Run 64 passed the full disposable migration replay, then the POS behavioral SQL stopped at the first Dine-in create with `POS_STAFF_REQUIRED`.
- Root cause: `public.flame_chick_get_staff_role_rows` intentionally projects only staff rows for the canonical `flame-chick` restaurant slug; the fixture used `qa-pos-sync-flame-chick`. The production role boundary is correct.
- Corrected the disposable fixture to use slug `flame-chick` and added an explicit preflight assertion that the synthetic Cashier is visible through the real role-projection RPC. The test still creates synthetic Admin/Cashier/Rider identities and rolls all rows back.
- Run 65, URL https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45347377217, was triggered on commit `22b783518f8efbc9899ad019cd0305502e8fb5b0`. At handoff update time it had passed source checks and was starting disposable Supabase; behavioral SQL result is pending and must be inspected.
- Run 63's earlier self-assignment fixture error and run 64's slug mismatch are test fixture defects, not evidence of the POS sync RPC passing. Do not claim behavioral integration passed until run 65 or a later corrected run passes the SQL step.
- Production project was not changed. No migrations deployed and no operational records created there.


# 2026-11-24 — POS sync SQL run 65 diagnosis and generated-column correction

- Run 65 passed complete disposable migration replay and staff-role fixture checks, then the first Dine-in order insert exposed the next genuine migration defect:
  `cannot insert a non-DEFAULT value into column "balance_due"`; `balance_due` is generated as `greatest(total-paid_amount,0)`.
- Corrected candidate migration `20261124050000_flame_chick_unified_pos_order_sync_v1.sql`: removed `balance_due` from the initial INSERT, removed explicit assignments from the revision UPDATE and payment UPDATE. The database-generated column is now the only source of balance.
- Candidate migration remains unapplied to the hosted Flame Chick project. This change is source-only pending disposable verification.
- Run 66 has been triggered on commit `a4741f838de027d20b82e50f8a79f86e068e5b77`: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45347935015. At checkpoint time it was in progress. Inspect the full migration replay and behavioral SQL logs; do not report success until the SQL step passes.
- Run 65's full migration replay passed; behavioral SQL failed at the first order insert, so no downstream Dine-in/Takeaway/Delivery or payment assertions ran.
- No changes to hosted database, auth users, customer/order data, Edge Function deployment, or website deployment.


# 2026-11-24 — Run 66 had one failed step; run 67 cast correction

- Clarification: run 66 did **not** have multiple failures. Its migration replay, Edge Function static checks, catalog publication validation, and staff role-boundary workflow all passed. Exactly one step failed: `Exercise POS sync, all fulfilments, walk-ins, revisions, table lock and payment replay`.
- Exact test error: `could not determine polymorphic type because input has type unknown`, at test-only call `jsonb_set(payload,'{notes}',to_jsonb('changed at same revision'),true)`.
- This failure is in a SQL test literal, not a failure of migration replay. The candidate migration itself applied successfully to the disposable local database.
- Corrected both test strings passed to `to_jsonb` by casting them explicitly to `text`. No production constraints or database authorization were changed.
- Run 67 on commit `c2baa612ee9d1b3074291be132866402faee3e72`: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45348420225. It passed source-check setup and was starting the disposable local stack at handoff update time. Check the behavioral SQL step result; do not claim it passed until verified.
- Production remains untouched. No migrations deployed, Edge Function deployed, Vercel deployment, customer rows or order rows created.


## POS same-revision payload fingerprint regression — 2026-11-24

The unified POS sync behavioral workflow previously failed exactly one assertion: `POS_SAME_REVISION_CHANGED_PAYLOAD_NOT_REJECTED`. Root cause in the test fixture: it changed the order notes but reused the original `request_hash`, which represents an identical retry from the RPC's perspective. The trusted `flame-chick-order-api` recomputes SHA-256 over the canonical server-priced POS payload; a changed note/content therefore produces a different hash before the service-role-only sync RPC is called. The SQL behavioral test now models that contract by assigning a distinct fingerprint for changed content at the same revision, then asserting `POS_ORDER_REVISION_CONFLICT`. It also retains the exact-payload/exact-hash replay assertion and later-revision update assertion.

Added authenticated Edge Function regression coverage: identical POS request payloads must yield stable hashes; changed payload content at the same local order ID/revision must yield a different canonical hash. Changes committed on `work/production-source-audit`:
- SQL behavioral test commit: `973238aa675cf4a68288d12176d462a654d7af78`
- Edge Function regression test commit: `26e7b1b48ffb269d4aa1f4a0510f1d99d4349b01`

These commits update test coverage only; no migration, Production data, Edge Function deployment, Vercel deployment, Realtime configuration or secrets were changed. Wait for the newly triggered disposable-local-Supabase workflow and inspect the exact failed job/step/log if it fails again. Do not infer that SQL/edge tests passed merely from commits. The unified POS sync workflow must pass before moving to the agreed application/API/Edge Function/Realtime deployment phase. After infrastructure deployment, conduct the complete manual test-order rehearsal with test accounts before real restaurant go-live. Flame Chick has no live restaurant operation or existing production customer/order records; this is a new system being built.


Follow-up CI correction: the first Edge Function test run after adding the new regression coverage failed TypeScript control-flow analysis (TS2367), because Deno inferred the array length as a literal after a prior length assertion. The test now reads the count through `Array.from(posSyncPayloads).length` to avoid stale narrowing. Fix commit: `4ee773b75541f5d59b48eceb4fb58018072f901c`. Recheck the latest Edge Function workflow and unified POS behavioral SQL workflow before declaring this fix verified.


## Latest workflow verification — 2026-11-24 (after POS revision-fingerprint fix)

Latest relevant workflow results inspected directly, including job steps (not just run badges):

| Area | Latest successful run | Result |
|---|---:|---|
| Unified POS sync + V3 catalog import against disposable local Supabase | [#68 / 45349845108](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45349845108) | PASS — full migration replay, POS behavioral SQL (Dine-in/Takeaway/Delivery, walk-ins, exact retry, changed same-revision payload rejection, later revision, table lock, payment replay), catalog import/compile/validate/resume, disposable stack stopped |
| Edge Function TypeScript + API integration/static contracts | [#96 / 45349936949](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45349936949) | PASS — TypeScript check, actual Website Order API synthetic route tests, RPC/catalog/pricing/key contracts |
| Admin static checks | [#144 / 45349936893](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45349936893) | PASS |
| Staff Admin role boundary QA | [#103 / 45347935003](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45347935003) | PASS — role authorization and disposable SQL tests |
| Catalog publication validation fixes | [#89 / 45347934967](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45347934967) | PASS |
| POS/Rider static checks | [#56 / 45341289623](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/45341289623) | PASS |

The two immediately preceding failed attempts are historical and superseded:
- SQL workflow #67 failed because its test changed `notes` while reusing the same request hash. Corrected SQL behavioral fixture in #68 now supplies a distinct canonical fingerprint for changed same-revision content and the full workflow passed.
- Edge Function workflow #95 failed TypeScript check TS2367 because TypeScript narrowed a test array length to literal 2 before a later comparison with 3. The test assertion was changed to use `Array.from(posSyncPayloads).length`; Edge Function workflow #96 then passed all steps.
- Older failed runs #63–#67, #87–#95 and other earlier attempts are historical records from superseded commits. Do not mistake them for current branch failures; GitHub retains their audit history.

**Current verification checkpoint:** all relevant latest workflows inspected above are green. No remaining failed current run identified. No application or SQL behavior changes were needed after the green results; the follow-up was test-only. Do not claim production deployment or real-world manual rehearsal has occurred.

**Deployment gate remains:** after this successful unified behavioral SQL workflow, proceed to the planned infrastructure deployment of the apps, APIs, Supabase Edge Functions, Realtime and required integrations. This is deployment of the new system, not permission to start real restaurant operations. Before a restaurant go-live, conduct the complete manual rehearsal using test accounts and explicitly identified test orders: all three fulfilment types; online ordering and POS where applicable; IndexedDB offline queue and automatic reconnect sync; rider accept/pickup/delivered; Cashier collect-payment popup and COD/Card/Online-bank-transfer method; payment collection then completion/history; staff role boundaries; duplicate requests, network loss/retry, and failure recovery. Verify records and clean up test data. Only after the rehearsal passes may real restaurant operations begin. Flame Chick is being built from scratch; do not imply there are pre-existing production customers or orders.


## 2026-11-24 — First application deployment wave (protected Vercel previews)

User authorized starting deployment and requested the customer website hostname `flamechick.vercel.app`.

### Canonical website hostname
- Verified Vercel domain `flamechick.vercel.app` is already attached to the intended new Website project `flame-chick-website-production` and verified by Vercel. No registration or DNS change was needed.
- Corrected `docs/operations/admin-auth-deployment-configuration.md` from the old misspelling `flamechic.vercel.app` to `flamechick.vercel.app` (commit recorded separately).
- Do not move the custom hostname to a new preview deployment. It remains the intended customer website hostname; final production alias/cutover must wait for backend + manual test-order rehearsal and explicit go-live authorization.

### Vercel project inventory
All four existing projects belong to team `team_Rpf9jeGg9r3cmMguFXHtziqz` (Hobby plan) and link to `itsfahadahmed1234-creator/flame-chick-platform`. Existing project domains are verified:
- Website: `flamechick.vercel.app` (canonical customer hostname) and generated project alias.
- POS: `flamechickpos.vercel.app`.
- Admin: `flamechickadmin.vercel.app`.
- Rider: `flamechickrider.vercel.app`.

### Preview deployment results
The first API-created POS deployment was canceled because the project-level Ignored Build Step ran `exit 0`; this was a project build setting, not an application compile failure. Cleared the ignored-build-step command (set to null) for all four intended app projects and verified the project updates. Set the correct app root directories:
- `apps/flame-chick-website`
- `apps/flame-chick-pos`
- `apps/flame-chick-admin`
- `apps/flame-chick-rider`

Created isolated preview deployments from branch `work/production-source-audit`, commit `30d960c623d66e8a49a37c8180d5bb57f3919ab6`. These are **preview target=null**, not Production targets; no production alias/domain was assigned:
- Website: READY — https://flame-chick-website-production-7r06lrwbu-fahad-7455.vercel.app (deployment `dpl_HZ1Bz1qdww9jqSTiovkwRfLZLqU8`)
- POS: READY — https://flame-chick-pos-production-h5shek378-fahad-7455.vercel.app (deployment `dpl_2sjv8qVthWH1TaWJvXrrccnd4Vjj`)
- Admin: READY — https://flame-chick-admin-production-hol0gu7i4-fahad-7455.vercel.app (deployment `dpl_48CK9TiY468Tyvhc6zzMmxbDFWcd`)
- Rider: READY — https://flame-chick-rider-production-cn2l2gex4-fahad-7455.vercel.app (deployment `dpl_AoAJvNZQLsBamhBGNWEspcvv3hRU`)

Each build log shows Git clone, `vercel build`, output deployment completed. This is a successful static-app preview wave, **not** proof that live backend functions or full workflows work.

### Hosting blocker diagnosed
Earlier Git-linked project deployments were `BLOCKED` with Vercel's team-configuration troubleshooting link. The Hobby team has one OWNER (`itsfahadahmed1234-creator`), while the historical `main` commit author was `befahad1234-cmyk`. Do not transfer repository ownership, alter billing plan, or disable protection as an automatic workaround. API-created preview deployments from the explicitly selected repo/branch/commit are READY. Team remains on Hobby; no plan upgrade was performed.

### Supabase/backend status verified
Project `adkrxfnawdiljhjaavnj` remains ACTIVE_HEALTHY in Mumbai, Free plan. Migration history currently ends at `20261124033433`; the candidate unified POS sync migration `20261124050000` is not present in the hosted migration history. Read-only counts: 1 restaurant, 1 branch, 0 orders, 0 order_items, 0 payments, 0 delivery_tasks, and 0 tables in `supabase_realtime`. No test customer/order data was added. One Edge Function is currently deployed: `flame-chick-staff-admin` version 1. Catalog, order API and delivery API are not deployed yet.

### Deployment must pause at backend configuration gate
- Vercel Production env lists are empty for all four app projects.
- Required Supabase Edge Function secrets are not yet configured/verified through the available connector; do not attempt to deploy functions that fail closed without service secret, branch ID, HMAC quote secret/phone secret, staff allowed-origin and invite redirect configuration.
- Supabase Auth Site URL/redirect allowlist and Edge Function secrets must be configured for `https://flamechickadmin.vercel.app` and `https://flamechickadmin.vercel.app/accept-invitation.html`.
- Website config still contains an owner/contact phone destination and public catalog media base; do not treat a ready static preview as customer ordering being ready. Verify source config and menu media before enabling checkout.
- No operational Realtime tables are currently in `supabase_realtime`. Architecture requires private authorized Broadcast; POS currently has broad legacy Postgres Changes subscriptions and Rider user-filtered Postgres Changes. Do not simply publish operational tables or enable broad subscriptions. Implement authorized server-side Broadcast + channel policies first.
- No Production schema migration was applied by this deployment wave; no Edge Function was deployed/replaced; no Auth settings/secrets were changed; no Realtime publication/policies were changed; no Vercel production deploy or alias cutover was performed.

### Next steps
1. Finish and review the hosted candidate operational/POS sync migration chain only after checking exact diffs against the successful disposable run; apply via a controlled release step.
2. Configure the server-only Supabase Edge Function secrets securely without exposing values in chat, source, Vercel client variables or GitHub.
3. Deploy and smoke-test catalog, order, delivery and staff-admin Edge Functions with correct JWT modes and exact CORS/origin allowlists.
4. Implement authorized private Realtime Broadcast, channel policies, app subscriptions and polling fallback; test branch/own-rider isolation.
5. Configure Vercel production environment variables only with public values required by each app; verify the apps use only publishable keys client-side.
6. Validate the preview deployments in browser and run API integration tests. Do not attach customer-facing production domain to preview.
7. Run the full manual test-order rehearsal (Dine-in, Takeaway, Delivery; offline IndexedDB and automatic reconnect; rider delivery; cashier COD/Card/Online-bank transfer payment collection; completed/history; role isolation; retries/failure recovery).
8. Only after manual rehearsal passes and explicit go-live approval, create a production-target deployment from a reviewed release commit and assign `https://flamechick.vercel.app` to that tested Website deployment.

Remember: Flame Chick is a new system under construction. Existing restaurant/branch foundation rows are present, but there are no customer/order/payment/delivery operational records. Deployment of static preview apps is not real-restaurant launch.


## HFP / Flame Chick demo architecture review — 2026-11-24

User explicitly asked to inspect the existing HFP and Flame Chick demo implementations and determine what can be adopted for Production Edge Functions, APIs and Realtime. Completed pinned-source review and added:
`docs/architecture/hfp-demo-reference-adoption-review-2026-11-24.md`
(commit `ba01cbc5c28c641a17ada87ee9f6370179d268df`).

Reference repository: `befahad1234-cmyk/-hfp-supabase-PROJECT_HANDOFFS`.
- HFP main pinned ref: `1b26a263767f37a767449a7493f53b666cd14df3`.
- HFP rider offers pinned ref: `becf1a407224ed7546f51823c1719d2c54a8d506`.
- Flame Chick demo pinned ref: `e32943f928a905914b4aad7abc90feabf39c0c70`.

Decision: selectively adopt domain-separated APIs, finite action routing and stable errors, rider offer lifecycle semantics, atomic offer acceptance/idempotency concepts, Realtime client lifecycle (session token refresh, channel cleanup, debounce/coalesce, reconnect refetch/manual fallback), and IndexedDB persistence/retry/reconciliation UX concepts.

Do NOT copy code wholesale:
- Demo Order API is nearly line-for-line HFP Order API and contains HFP-specific branch/RPC conventions; not a Production V3 implementation.
- Demo Delivery API is more adapted but still has legacy HFP-named RPCs, old schema and wildcard CORS.
- Catalog functions are schema V2 multi-table readers; Production uses V3 immutable published catalog snapshots.
- HFP/demo Realtime uses Postgres Changes and includes broad/unfiltered POS subscriptions to delivery offers/assignments; Production must use private Broadcast topics and DB-enforced authorization.
- Rider user-filtered Postgres Changes is a useful UX pattern but a client filter is not the security boundary; Production uses private per-rider topics authorized against auth.uid(), role/profile and branch.
- HFP POS has IndexedDB queue stores, retry/backoff and lost-response reconciliation ideas, but current `syncPending()` short-circuits when its API-ready flag is true and explicitly says cloud sync is not enabled. Flame Chick demo POS explicitly says local POS orders remain on-device and cloud sync is not enabled. Neither proves unified cloud sync.
- Production still needs one unified IndexedDB outbox for Dine-in, Takeaway and Delivery with stable local ID, monotonic revision, server-computed hash, idempotency, reconnect/backoff, lost-response reconciliation and ack-before-removal.

No Production schema, function, secret, Auth, Realtime publication or Vercel configuration was changed during this review. This is a documented architecture assessment only.

Next: use the review to finish deployment safely. Preserve current V3 Catalog and Order API contracts; configure secrets; deploy/test the Production functions; implement private Broadcast/outbox and replace raw Postgres Changes; integrate the unified POS outbox; then manual test-order rehearsal before real restaurant go-live.


## 2026-11-24 — Unified POS sync migration applied to the empty Production database

Following the documented successful disposable local Supabase behavioral workflow #68, applied the reviewed unified POS sync migration to the hosted Flame Chick Production project `adkrxfnawdiljhjaavnj` via the controlled migration action.

- Applied migration version: `20261124082809`
- Migration name: `flame_chick_unified_pos_order_sync_v1`
- GitHub migration source: `supabase/migrations/20261124082809_flame_chick_unified_pos_order_sync_v1.sql`
- Source commit: `bb2bd26d6143383165076e320ca35952990d71cf`
- Removed superseded source-only candidate `20261124050000_flame_chick_unified_pos_order_sync_v1.sql` to prevent duplicate replay/conflicting migration history (commit `6eb1e3954cd78bd7946a049fa8eeb312476708cb`).

Post-apply verification:
- Hosted migration history records `20261124082809`.
- `public.flame_chick_sync_pos_order(jsonb)` exists.
- `service_role` can execute it.
- `anon`, `authenticated`, and `PUBLIC` cannot execute it.
- `service_role` has no direct INSERT/UPDATE on `public.orders`.
- Operational order/payment/delivery-task counts remain zero.
- No test customer, staff, order, payment or delivery rows were inserted.
- The Disposable SQL behavior suite was not run against hosted Production because its fixture preflight intentionally conflicts with the already-existing Flame Chick tenant. Workflow #68 remains the source of disposable behavioral verification; hosted verification was read-only.

Security advisor now reports 51 informational `rls_enabled_no_policy` notices across private/locked tables plus one warning for disabled Auth leaked-password protection. The RLS-enabled/no-policy pattern is intentional for tables with no direct browser access and tightly scoped server RPC access; do not add broad permissive policies to silence the linter. Review/record this distinction in final security readiness. Performance advisor reports unindexed foreign keys, including the new outbox branch FK; address with a reviewed index migration after the functional release. No security advisor error/high/critical finding was reported in this output.

### Deployment state update
- Catalog Edge Function deployed as version 1, `verify_jwt=false`, with both `index.ts` and `publication-read-contract.mjs`.
- Catalog deployment SHA: `9705e9a3da2609276f1bf0d5086a298cdeed8eb8d937f3c2c43ff1fc6269fbee`.
- Existing Staff Admin remains version 1, which is stale relative to current source: its deployed file set omits `catalog-actions.mjs` while current GitHub source imports it. It must be redeployed with the complete dependency bundle.
- Order and Delivery functions remain undeployed.
- Catalog publication #2 is V3 and present; branch ordering is disabled intentionally; only one active Admin role exists; there are no active Rider profiles. Do not enable website checkout or attempt live Rider workflow before branch/menu/role configuration.
- Realtime authorization baseline: `realtime.messages` exists with RLS enabled; zero policies and zero publication tables. No operational Broadcast implementation has been applied. Do not add broad policies or raw Postgres Changes publication.
- Required secrets cannot be safely inspected/set with the available Supabase connector. Do not deploy functions that depend on unverified secrets or echo secret values. Need secure dashboard/CLI secret configuration and exact environment names from source.


## 2026-11-24 — Production API rollout and POS integration audit (continued)

### Hosted database and functions
- Unified POS sync migration applied as `20261124082809_flame_chick_unified_pos_order_sync_v1`; see prior entry. The earlier duplicate candidate file `20261124050000_...` has been deleted from the current branch. It appeared in one earlier workflow run for commit `bb2bd26...` because that run was created before the deletion commit; it is not present at current branch HEAD.
- Catalog Edge Function deployed ACTIVE version 1 with its `publication-read-contract.mjs` dependency, `verify_jwt=false` for public read-only catalog.
- Staff Admin Edge Function redeployed ACTIVE version 2 with all three source files: `index.ts`, `origin-policy.mjs`, `catalog-actions.mjs`; `verify_jwt=true`.
- Order API and Delivery API are still not deployed. Their current sources use wildcard CORS. Before deployment, replace wildcard CORS with exact origin allowlists (website canonical origin, POS/Admin/Rider production origins, and only explicitly authorized preview origins) while preserving JWT + database role checks. Catalog is read-only and may retain public wildcard CORS.
- Order API needs `FLAME_CHICK_WEBSITE_QUOTE_HMAC_SECRET` and `FLAME_CHICK_ORDER_PHONE_HMAC_SECRET` for website quote/rate-limit features. Do not enable website checkout until these secrets and branch config are set. POS sync route uses `action=sync_pos_order` and server-derived Auth actor/branch.
- Supabase connector available here cannot set or safely verify Edge Function secrets. Do not guess secret values, echo them, put them in source/Vercel public variables, or deploy website checkout as ready without configuration.

### Latest CI results
Current branch head at this point: `6eb1e3954cd78bd7946a049fa8eeb312476708cb`.
- Edge Function static checks: PASS, run `45356673455`.
- Catalog publication validation QA: PASS, run `45356673371`.
- Catalog V3 importer/local database QA: PASS, run `45356673366`.
- Staff Admin role-boundary QA: run `45356673505`; all substantive steps passed (full migration replay, ACL/RLS, Admin/Owner/Manager/Cashier/Rider authorization, delivery lifecycle, website API idempotency/rate quotas, Rider Web Push fail-closed, actual Website Order API integration, simultaneous rider accept/decline/expiry race). At last poll, only disposable Supabase teardown/cleanup was still in progress. Recheck final run conclusion before proceeding.
- Earlier failures for commit `bb2bd26...` were caused by both old and replacement POS sync migration files being present simultaneously; the replacement's preflight correctly detected the RPC created by the old file. The current branch deletes the old file, and all three latest database/edge static workflows on `6eb1e395...` pass. Do not report the old-commit failures as current HEAD failures.

### Critical POS source audit — unified sync is not yet wired
Inspected `apps/flame-chick-pos/index.html`, `catalog-v3-adapter.js`, `payment-collection.js`, the current Order API, and `flame-chick-order-pricing.mjs`.
- POS already fetches and caches the published V3 catalog via Catalog API and `FlameChickPosCatalogV3.adapt`; old V2 cache is explicitly discarded. Product variants use V3 UUID IDs.
- However, `saveLocalOrder()` currently contains a guard that blocks placing orders whenever a V3 snapshot is loaded: “V3 staff order pricing and synchronization must be connected before placing orders; no legacy V2 order will be submitted.”
- Existing `syncPending()` returns early to `syncPendingPosDeliveryOrders()`; this only handles Delivery. Dine-in and Takeaway remain local-only. The legacy generic Apps Script sync branch is unreachable when `FLAME_CHICK_ORDER_API_READY=true`.
- Current POS Delivery submission still uses old `action:'create'` and a LOCAL-prefixed ID; the new Production API requires `action:'sync_pos_order'`, UUID `local_order_id`, positive `local_revision`, and V3 catalog publication/version IDs. Current POS local IDs are `LOCAL-...`, which fail the API UUID contract.
- Current V3 deal cards are intentionally disabled (`renderDealCard` sets `orderable=false`), and `openPOSDeal()` reads the legacy `catalogSnapshot.dealComponents` shape. The current published V3 snapshot has 25 products, 28 variants, 6 deals, 6 deal variants, 18 component groups, 0 modifier groups, 0 delivery areas. Deal selection must be updated to V3 component-group/option IDs before deal orders can sync.
- Product sync payload must use API contract fields `product_id`, `product_variant_id`, `modifiers:[{modifier_group_id,modifier_ids:[]}]`; deal sync uses `deal_id`, `deal_variant_id`, and `component_groups:[{component_group_id,components:[{component_option_id,product_id,product_variant_id,quantity}]}]`. Server recomputes prices from the immutable V3 publication; never trust POS prices.
- Dine-in maps to `dine_in`, Takeaway to `pickup`, Delivery to `delivery`. Dine-in additionally needs table reference/label and optional schedule fields.
- New local orders must use stable UUIDs and monotonic `local_revision`. Existing LOCAL-prefixed offline rows must be migrated in IndexedDB without loss (retain legacy ID for traceability), before they can be submitted. Keep the local order and queue until server confirms matching UUID + revision. Retry/lost-response reconciliation must use the new API/server local-order lookup, not the old Apps Script `syncCheck` or fingerprint fallback.
- Delivery creation must use the same unified `sync_pos_order` path as Dine-in/Takeaway. Rider delivery state remains in Delivery API; after Rider marks Delivered, cashier's existing popup (COD/Card/Online-bank transfer) calls `collect_payment`; order completes and moves to history only after server confirms zero balance. Do not collect delivery payment at Rider Delivered event.
- `payment-collection.js` already implements the three requested method labels and idempotent full-balance request contract; retain it and verify server completion/history transition.
- POS code references `startFlameChickRealtime()` / `stopFlameChickRealtime()` but no implementation definition was found in `index.html` or other app files. Add a real private Broadcast client lifecycle; do not leave login path calling undefined functions.
- Rider currently uses rider-filtered Postgres Changes subscriptions. Replace with private `fc:rider:<auth.uid()>` Broadcast subscription; retain token refresh, channel cleanup, debounced API refresh, reconnect/manual fallback. POS should subscribe to private `fc:branch:<branch_uuid>:pos`.

### Live project configuration blockers
- Current V3 catalog publication #2 exists. Branch website ordering remains disabled intentionally.
- No delivery areas are configured; there are zero rows in `public.delivery_areas` and the branch Not Listed default fee is NULL. Delivery order creation must remain blocked until Admin configures delivery fees.
- Only the Admin role exists; no Owner, Manager, Cashier or Rider profiles have been configured yet. Do not create roles/accounts without the user's approved invitations/setup process.
- Browser inspection of the previews showed: Website static preview had an unsupported/unavailable V3 catalog message and displayed legacy fallback menu items, with checkout failing before Catalog deployment. Recheck after Catalog deployment; remove/hide legacy fallback rather than presenting old menu data if V3 API fails. POS preview is behind Vercel Authentication/SSO. Rider preview showed Failed to fetch because Delivery API is not deployed. Admin preview loaded but is not proof of backend readiness.
- The existing `flamechick.vercel.app` tab still served the older public site. Do not assume custom domain has been cut over to the new preview. Keep it untouched until the new V3 website/API is validated and user explicitly approves production alias cutover.

### Exact next implementation sequence
1. Recheck final conclusion of run `45356673505` and current HEAD workflow status.
2. Implement POS V3 deal selection (variant + component groups/options) and one unified IndexedDB outbox for all three fulfillment types. UUID migration for legacy local IDs; revision/hash/idempotency; retry/backoff; lost-response reconciliation; no queue deletion until matching server acknowledgement.
3. Update POS receipt/payment flow: Dine-in saves open check then syncs; Takeaway syncs on receipt confirmation with appropriate cashier-confirmed payment; Delivery syncs unpaid and waits for Rider Delivered then cashier method selection and collection. Preserve the already built COD/Card/Online-bank popup.
4. Add automated client/API tests for all fulfillment types, deal selections, offline/reconnect, duplicate/reordered requests, local ID migration, payment idempotency and completed/history behavior. Run local disposable Supabase behavioral workflows before further Production changes.
5. Implement private Realtime RLS authorization + server-only Broadcast triggers/events and replace missing POS Realtime function and Rider Postgres Changes. Test branch isolation, own-rider isolation, no client publish, reconnect.
6. Fix exact CORS origins and configure Edge Function secrets securely; deploy Order and Delivery APIs only after these prerequisites.
7. Configure delivery areas/default fee and approved staff accounts; then test all four apps.
8. Run manual synthetic test-order rehearsal before real restaurant launch. Keep the real customer domain off the unverified preview and preserve the current empty operational dataset until rehearsal strategy is approved.

No customer/order/payment/delivery records were created in this stage.


## 2026-11-24 — POS unified V3 sync implementation and API deployment pass

### Implemented on `work/production-source-audit`
- Added `apps/flame-chick-pos/sync-v3.js`: a pure V3 payload/identity adapter. It preserves the existing IndexedDB `localOrderId` receipt key, adds a separate stable UUID `syncOrderId`, carries monotonic `localRevision`, maps Delivery/Takeaway/Dine-in to `delivery`/`pickup`/`dine_in`, and refuses stale publications, invalid product/variant/modifier IDs, invalid deal variant/component selections, and mismatched server acknowledgements. Client prices/totals are not submitted as pricing authority.
- POS now uses one `syncPendingUnifiedPosOrders()` path for all POS fulfilment types. IndexedDB orders and queue records are retained until the API confirms the same sync UUID and revision. Transient/network errors back off and retry; permanent 4xx/catalog conflicts are retained as `needs_review`, never silently deleted. Existing LOCAL receipt keys remain intact.
- Delivery is queued immediately and remains unpaid; the delivery payload takes its area UUID and fee from authenticated branch configuration, not the immutable menu publication. Not Listed requires a locality and a configured branch default fee.
- Takeaway is saved locally first and queued after cashier receipt confirmation; a selected counter payment is carried as a separate idempotent payment request in the same server sync command. Dine-in checks queue on save; table reference and scheduling fields are sent to the server. The existing Delivery post-delivery Cashier payment popup (COD/Card/Online-bank transfer) remains the separate collection path.
- Replaced disabled V3 deal cards with the V3 deal-view model and component-group/variant selection UI.
- Added a branch-scoped authenticated Order API view `pos_delivery_context` for delivery area/default-fee settings.
- Restored a POS Realtime lifecycle with a private branch channel and automatic polling fallback. Current hosted Realtime has no `realtime.messages` policies and no Broadcast publisher/triggers, so private subscription will not be considered operational until that separate authorization/publisher work is completed; polling fallback is the reliable current refresh mechanism.
- Added `tests/pos-unified-sync-v3.test.mjs`, deployment-bundle parity tests, POS source hygiene checks, and CI coverage for the disposable unified POS SQL behavior suite. The disposable SQL suite exercises Dine-in, Takeaway, Delivery, payment idempotency and rollback.

### CI verification
- POS/Rider static checks passed on commit `51805cd5e80067d4dbe2b25811c54b031b22476b`: run `45362269181`.
- Disposable Supabase full role-boundary + unified POS SQL behavior suite passed on commit `f438d4e0ec65251eb1f5f228f88d7002e3c5a0c0`: run `45362226277`. The unified POS behavior step passed.
- Latest Edge Function static/type/integration checks passed on commit `c35fd9af61cd5162f09e43faca78102b9beff426`: run `45363516078`.
- The preceding Edge check `45363246346` failed only because the new deployment-bundle test incorrectly expected side-effect imports to use `from`; corrected to `import "./..."`, and the later run passed.
- Latest branch HEAD after this pass: `c35fd9af61cd5162f09e43faca78102b9beff426`.

### Supabase Edge Functions deployed
Hosted Flame Chick project `adkrxfnawdiljhjaavnj`:
- `flame-chick-order-api`: ACTIVE version 1, self-contained five-file bundle (entrypoint, catalog V3 validator, deal-view module, trusted pricing module, quote-token module), `verify_jwt=false` because the handler performs its own publishable-key + Auth bearer-token validation.
- `flame-chick-delivery-api`: ACTIVE version 1, `verify_jwt=false` because the handler performs its own publishable-key + Auth bearer-token validation.
- The Order API source bundle now imports only same-function local files; parity CI verifies the bundle files stay byte-identical to canonical shared modules.
- These deployments are not yet declared production-operational: function secrets have not been securely verified/set through the available connector, CORS still uses wildcard origins, and no authenticated end-to-end invocation has been performed from the deployed POS.
- Catalog API remains ACTIVE version 1; Staff Admin remains ACTIVE version 2 with its required dependencies.

### Hosted Production remains empty
Read-only verification after deployment:
- `orders=0`, `order_items=0`, `payments=0`, `delivery_tasks=0`, `delivery_offers=0`.
- Active staff role rows: 1 (Admin only); active Rider profiles: 0.
- Active delivery areas: 0.
- Main branch website ordering/delivery/pickup flags are false; Not Listed delivery fee is NULL.
- No synthetic customers/orders/payments/delivery records were created in hosted Production.

### Explicit blockers — do not bypass
1. `public.flame_chick_update_order_status(jsonb)` is absent in hosted Production (read-only `to_regprocedure` check returned false). The Order API status route currently calls this missing RPC. Kitchen status buttons must not be treated as working until a reviewed row-locked, role/branch-authorized status migration + disposable tests are implemented and applied.
2. Delivery cannot be tested end-to-end until Admin configures at least one active delivery area and the Not Listed default fee; the branch currently has zero active areas and NULL default fee.
3. Rider workflow cannot be rehearsed until an approved Rider Auth user, role and active rider profile are configured.
4. Private Realtime currently has zero `realtime.messages` policies and zero tables in `supabase_realtime`; no server Broadcast publisher/trigger exists. The POS has polling fallback, not completed Realtime delivery.
5. Order/Delivery functions still use wildcard CORS. Before public app launch, restrict to verified Website/POS/Admin/Rider origins. Do not guess preview domains.
6. Do not enable public website ordering; branch flags are deliberately false. Website HMAC secrets for quote signing and phone digest must be set securely before checkout is enabled.
7. Vercel POS preview workflow remains skipped by its current guard; this pass deployed Supabase Edge Functions, not a Vercel app release or production alias cutover.

### Next exact steps
- Implement and test the missing order-status RPC using explicit state-transition/role rules from the approved operational workflow; run the disposable local Supabase suite first, then apply the versioned migration to empty hosted Production.
- Fix CORS and configure/verify Edge secrets through secure Supabase Dashboard/CLI handling (never print secret values).
- Complete private Broadcast policies + server-only publishers or keep polling as the supported fallback.
- Configure branch delivery areas/default fee and approved staff accounts.
- Deploy/validate POS preview, then run the manual synthetic-order rehearsal for Dine-in, Takeaway and Delivery (including offline/reconnect, payment and history) before any real restaurant launch.

No customer, order, payment or delivery rows were created in hosted Production during this pass.


## 2026-11-24 — Order status RPC implementation (in progress)

- Added versioned candidate migration `supabase/migrations/20261124101500_flame_chick_order_status_commands_v1.sql`.
- Implements service-role-only `public.flame_chick_update_order_status(jsonb)`, with row locking, branch-scoped staff authorization, validated transitions, audit history, request replay handling, and reason-required reject/cancel.
- Allowed staff kitchen transitions: new/needs_confirmation → accepted → preparing → ready. Ready Takeaway → collected; Ready Dine-in → served.
- Cashier cannot cancel; Admin/Owner/Manager can cancel only before rider dispatch and only with a reason. A paid order cannot be rejected/cancelled through this route. Delivery rider pickup/delivered/failed/return and payment collection remain in their dedicated RPCs.
- Updated POS board: Dine-in Ready now offers **Mark Served** (not Takeaway Collected); Served orders remain visible pending payment/completion.
- Extended disposable POS SQL behavior test with Dine-in kitchen transition, Served timestamp, request idempotency, Cashier cancellation denial, and Manager cancellation audit. Updated POS source-hygiene assertions.
- POS/Rider static checks passed on latest source commit `716ae15863794f0a1a5cc893be43ffccb2110c93`: run `45372567729`.
- Disposable full migration replay + unified POS behavior QA is running on that exact commit: run `45372567275`. Do not apply the candidate migration to hosted Production until this run passes.
- Previous migration replay failure on run `45372137450` was caused by the migration ACL assertion using uppercase role name `PUBLIC`; PostgreSQL requires lowercase `public` for `has_function_privilege`. Fixed in the latest candidate migration. That failed run predates the fix and is not the current validation result.
- Hosted Production remains unchanged by this status-command pass; no customer/order/payment fixtures were inserted.
- Next: obtain run `45372567275` result; fix any migration or behavioral test failure; only after green local disposable replay, apply the migration to empty hosted Production, verify RPC ACL and API status path, then continue delivery config, Realtime and manual synthetic order rehearsal.


## 2026-11-24 — POS order-status RPC applied to Production; verification checkpoint

**Production project:** `adkrxfnawdiljhjaavnj` (Flame Chick Production, ap-south-1, Free)  
**Repository:** `itsfahadahmed1234-creator/flame-chick-platform`  
**Branch:** `work/production-source-audit`

### Exact continuation and CI evidence
- The unfinished task was the missing `public.flame_chick_update_order_status(jsonb)` RPC used by the POS Order API status route.
- Candidate migration SQL was read from the branch and matched the disposable QA implementation.
- GitHub Actions disposable full role-boundary + unified POS behavior run **45372567275** completed with conclusion **SUCCESS** on implementation commit `716ae15863794f0a1a5cc893be43ffccb2110c93`. All listed steps passed, including complete migration replay, staff ACL/RLS, role authorization, delivery lifecycle/physical return, unified POS Dine-in/Takeaway/Delivery/payment idempotency, website order API integration, Rider push fail-closed, concurrency race tests and disposable stack cleanup.
- POS/Rider static checks run **45372567729** passed on the same implementation commit.
- The current branch head at time of handoff update had two later commits that changed only these two handoff documents; compare confirmed no implementation files changed after the tested implementation commit.
- The SQL migration was applied to hosted Production through the Supabase migration action. Supabase generated the authoritative migration version **`20261124102922_flame_chick_order_status_commands_v1`**. The candidate source file was then renamed to `supabase/migrations/20261124102922_flame_chick_order_status_commands_v1.sql`; the old `20261124101500_...` file was deleted. Do not restore or reapply the old filename.

### Post-apply Production verification — PASS
- Project status: `ACTIVE_HEALTHY`, PostgreSQL 17.12.
- Production migration ledger now contains 35 entries, including `20261124102922_flame_chick_order_status_commands_v1`.
- `public.flame_chick_update_order_status(jsonb)` exists.
- Function owner is `postgres`; `SECURITY DEFINER` is enabled; function config has an empty search path.
- EXECUTE is granted to `service_role`; EXECUTE is denied to `anon`, `authenticated` and `PUBLIC`.
- Required operational dependencies exist: orders, order_status_history, delivery_tasks, delivery_task_offers, delivery_task_events and `app_private.flame_chick_delivery_staff_role(uuid,uuid,uuid)`.
- Production order count and order-status-history count remain **0**. No test/business order was inserted.
- Security advisor currently reports 51 INFO `RLS Enabled No Policy` findings and 1 WARN for disabled Auth leaked-password protection. These are not to be described as zero lints; review/remediate separately without adding broad policies.

### Important verification boundary
The disposable behavioral workflow passed before the final migration filename was aligned to the server-generated version. The SQL body was not changed by the rename, and Production ACL/existence checks passed, but rerun the full disposable migration replay/behavior workflow against the renamed current branch before treating the current HEAD as fully CI-green. No live behavioral request has been sent to the new RPC; Production has no order fixtures and the RPC's role/state behavior remains supported by disposable QA, not a live order test.

### Exact next steps
1. Re-run the full disposable Supabase migration replay and unified POS behavioral workflow on current branch HEAD; inspect all job steps and fix any issue before more rollout.
2. Read the current Order API status handler and confirm the request payload maps exactly to the new RPC contract, including trusted actor ID, request UUID, status strings and error mapping. Do not change API behavior by assumption.
3. Add a safe authenticated synthetic fixture path in disposable QA to exercise the deployed SQL contract; do not create hosted Production test orders.
4. Continue launch blockers: verified CORS allowlists for Order/Delivery functions, securely set/verify required Edge secrets without displaying values, private Realtime authorization/publishers or documented polling fallback, delivery-area + Not Listed fee configuration, approved staff role setup, POS app deployment and manual synthetic end-to-end rehearsal.
5. Do not enable public website ordering, switch customer domains, or start real restaurant operations until the manual rehearsal is complete and the user approves. Keep the real customer domain untouched. GST remains deferred.
6. Preserve the payment rule: Rider Delivered is not payment collection; Cashier selects COD/Card/Online-bank transfer and confirms full collection before order completion/History.

**No real customer orders, payments or delivery records were created by this status-RPC rollout.**


## 2026-11-24 — POS status RPC idempotency payload integration fix (CI pending)

- Read the currently deployed `flame-chick-order-api` version 1 source, not just the handoff. The handler authenticates the staff user through Supabase Auth and derives `actor_user_id` from the verified Auth response; it calls `flame_chick_update_order_status` through service-role PostgREST using `p_payload`.
- Audited the POS `updateOnlineOrderStatus()` call site. It previously sent order ID/status/reason but omitted the optional RPC `request_id`, causing the SQL function to generate a fresh UUID server-side.
- Corrected `apps/flame-chick-pos/index.html`: each status mutation now creates `requestId: crypto.randomUUID()` and includes `request_id: mutation.requestId` in the Order API request. No database schema or live data changed.
- Added a source-hygiene test in `tests/ops-source-hygiene.test.mjs` asserting the status mutation creates and sends the request UUID.
- Commits: POS source change `89c950785bbf73ff5ae0a6a3870fba8da21337ce`; test addition `8f64002dd4ec31a2acaa76099cf64e706d4fefa7`.
- **CI for these two latest commits has not yet been inspected/confirmed.** The earlier static check `45372567729` and disposable behavior run `45372567275` passed on `716ae15863794f0a1a5cc893be43ffccb2110c93`, before the UUID integration fix and Production-generated migration filename alignment. Re-run/inspect the current-HEAD static and full disposable migration + POS behavioral workflows before declaring the current branch green.
- The deployed Order API version 1 still uses wildcard CORS and required Edge Function secrets have not been securely verified/set; this small POS payload fix does not resolve those deployment blockers.


## 2026-11-24 — Production system build rollout: database migrations and public V3 menu

**Important terminology:** This is the build-out of the Flame Chick Production system. No restaurant operation is currently running. Hosted Supabase is the intended production environment, but its empty operational tables are not evidence of live restaurant operations.

### Database migration state
- Verified hosted Supabase project `adkrxfnawdiljhjaavnj` migration ledger contains **35 applied migrations**.
- The repository currently contains the matching 35 versioned SQL migration files. The final applied version is `20261124102922_flame_chick_order_status_commands_v1`.
- The full operational schema is installed: catalog, staff roles, operational orders, delivery, payments, website order API, unified POS sync and order status commands.
- The catalog publication is already live in the database: Flame Chick publication **#2**, schema V3, **25 products, 28 variants, 6 deals**, checksum `8062b1961ee2c9e7668ed4039c9d2396c0fe66a7571a2591b1146eea113913c5`.
- Main branch is intentionally not accepting website orders yet: `website_ordering_enabled=false`, `website_delivery_enabled=false`, `website_pickup_enabled=false`; active delivery areas=0 and Not Listed default fee=NULL. Do not flip these flags until branch fulfilment and end-to-end checkout rehearsal are completed.
- No customer/order/payment/delivery operational fixtures have been created. The current environment is still being built and rehearsed.

### Public website catalog publication
- Root homepage `apps/flame-chick-website/index.html` previously loaded the legacy V2 catalog client against the published V3 API and fell back to hard-coded legacy menu markup. That stale embedded menu and its legacy catalog loader have now been disabled; homepage menu/CTA links point to the current published V3 menu.
- Added `apps/flame-chick-website/menu.html` and `js/public-menu-v3.js`: read-only public menu page. It fetches the immutable V3 publication through the public catalog API, verifies publication metadata/checksum using the existing V3 client/validator, renders current products/variants and scheduled deal variants, and offers branch selection. It contains no cart, quote, checkout, or order-write path.
- This keeps the public menu visible without exposing a checkout that cannot yet accept orders safely. Homepage copy now states that online checkout is not enabled yet; do not claim customer ordering is live.
- Added the new public menu JavaScript to website syntax CI.
- Website static workflow **45377068545** passed on homepage-correction commit `5653713cd6a41f6efe3954691a41f9c573d721ac`; all syntax, catalog regression, preview regression and inline-script checks passed.
- Website static workflow **45376873630** also passed for the initial V3 public-menu module.
- Vercel Production deployment **READY**: `dpl_GCFHz8afyKw4d7z95ofwBZJoQZ2B`, commit `5653713cd6a41f6efe3954691a41f9c573d721ac`. Production aliases now map to this deployment, including public custom domain **`https://flamechick.vercel.app`** and `flame-chick-website-production-six.vercel.app`.
- Public menu URL: **`https://flamechick.vercel.app/menu.html`**. Root homepage URL: **`https://flamechick.vercel.app/`**.
- A staging build `dpl_HvRANAF51hQoZbjLzoVbx7gdfCGZ` also reached READY before the Production deployment. The current Production deployment was built from the exact reviewed branch commit, not promoted from staging.
- Verification boundary: Vercel reports the Production deployment READY and the custom-domain alias assigned. Website static tests passed. A browser-level visual/network smoke test of the newly live `/menu.html` has **not yet been recorded**; do not claim that runtime rendering has been manually verified until that check is done.

### POS status request idempotency integration
- `apps/flame-chick-pos/index.html` now generates a UUID for each status mutation and sends it as `request_id`.
- `tests/ops-source-hygiene.test.mjs` checks the UUID is created and sent.
- POS/Rider static workflow **45375639994** and Staff Admin role-boundary QA **45375639906** passed on commit `8f64002dd4ec31a2acaa76099cf64e706d4fefa7`.

### Exact next steps
1. Perform a browser-level smoke test of `https://flamechick.vercel.app/` and `https://flamechick.vercel.app/menu.html`: verify the live V3 publication loads, all product categories/variants and deals render, no V2 fallback or stale hard-coded prices appear, and branch switching works if applicable.
2. Finish app/API launch readiness: CORS allowlists, secure Edge secrets, Admin/POS/Rider deployment verification, staff account setup, delivery area/default fee configuration and private Realtime or supported polling fallback.
3. Keep website checkout disabled until all checkout/fulfilment configuration is complete and a manual synthetic end-to-end rehearsal passes.
4. Run the complete manual rehearsal with clearly identified test orders and test accounts: Dine-in, Takeaway, Delivery, offline POS queue + automatic IndexedDB sync after reconnection, status transitions, Rider accept/reject/expiry/delivery, physical return, Cashier payment collection with COD/Card/Online-bank transfer, idempotent retries and Order History.
5. Preserve the rule: Rider Delivered does not mean payment collected. Cashier must explicitly select collection method and confirm full collection before the order is completed and moved to History.
6. GST remains deferred. Do not enable public order intake or represent the system as operational until rehearsal and user approval.

**No live restaurant operation or real customer transaction was started by this deployment.**


### Homepage final navigation correction — CI pending
- After the first Production website deployment, a final source review found that the homepage's dormant legacy Add/Cart action still routed to `order-online-v3.html`. Changed every legacy homepage action redirect to `menu.html`, relabelled the header control as Menu, and changed the bottom bar text to Browse the published menu. This ensures old embedded controls cannot lead customers to the unconfigured checkout route.
- Commit: `2c48be760af08d7242790eb7f5967109c1fb47a5`.
- Website static workflow **45377334847** and preview deploy workflow **45377334883** were triggered on this commit; at handoff update time CI is still running and preview workflow guard may skip it. The previous Production deployment `dpl_GCFHz8afyKw4d7z95ofwBZJoQZ2B` is READY on prior commit `5653713cd6a41f6efe3954691a41f9c573d721ac`. After current static workflow succeeds, create a fresh Vercel Production deployment for commit `2c48be760af08d7242790eb7f5967109c1fb47a5` so these final navigation corrections are live.


### Final public homepage navigation deployment — READY
- Current homepage final correction commit `2c48be760af08d7242790eb7f5967109c1fb47a5` passed Website Static Checks workflow **45377334847** (all syntax, core catalog regression, preview regression and inline-script steps successful).
- A fresh Vercel **Production** deployment was created from that exact commit and reached **READY**: `dpl_YJbH18Kd2MH9nkTb6rbfQVKYoK78`.
- Vercel confirms the custom domain alias `flamechick.vercel.app` is assigned to this newest deployment. Public menu remains `https://flamechick.vercel.app/menu.html`.
- This latest release includes the final change routing all homepage legacy Add/Cart controls to the read-only V3 menu and labels the header control as Menu.
- The deployment is published. Runtime browser-level menu rendering smoke test remains the outstanding website verification; static tests and Vercel READY/alias are not a substitute for that visual/network test.


## 2026-11-24 — Homepage V3 catalog + website checkout rollout (supersedes older disabled-checkout notes)

### User-approved storefront requirements
- The customer catalog must be embedded directly on the existing homepage, immediately below the large **Menu** heading. Do not route customers to `menu.html` or `order-online-v3.html`; no separate Menu-page button. The sentence “Browse the current published Flame Chick catalog, including current sizes and deals.” must not appear.
- Preserve the original V2 homepage visual identity and illustrated product-card treatment, but render names, descriptions, variants, prices, availability and deals from the current immutable V3 publication. No hard-coded catalog prices.
- Homepage V3 checkout must support both Delivery and Pickup.
- For now, customer-entered/unlisted delivery localities use a temporary **Rs. 150** fee. The server reads this from `branch_delivery_settings.not_listed_delivery_fee`; the browser does not submit a fee. The Owner will later configure named delivery areas and their individual fees through Admin. At this point Main has zero active named areas, so customers use the Not Listed / Other locality input and enter their locality/address.
- Existing secure quote → signed short-lived quote token → idempotent create order flow remains authoritative. Customer must see server-verified total before Place Order.

### Source changes and checks
- Homepage V3 checkout/catalog now occupies the Menu section and reuses V2 classes and card visual treatment (`cat`, `cat-pill`, `items`, `card`, `art`, `body`, `foot`), with product artwork from published image paths where available and Flame Chick product media/fallback illustrations otherwise.
- V3 product customizer, modifier selections, deal configurator, branch/fulfilment selection, delivery area/locality/address, cart, server quote, order submit, retry, and success UI are mounted on the homepage.
- Homepage header/menu/hero/feature CTAs now scroll to the embedded Menu section or cart. Removed the legacy V2 `js/catalog.js` loader and old page redirects. No links or redirects to `menu.html` or `order-online-v3.html` remain in the homepage.
- Removed the requested catalogue intro sentence. Kept the printed-menu GST notice; GST calculations remain deferred.
- V3 cart count is synced to the existing homepage cart badge.
- Replaced old website-source-hygiene assertions with V3 homepage integration tests, including dependency order, homepage embed, V2 visual card classes, server quote/commit flow, delivery locality selection, server-side fee validation, idempotent retry, and API CORS/branch flags.
- Website Static Checks workflow **45384177022** passed on commit `0a4394fe1533171cf9506cff980dad1e9fa28479`. All steps passed: JavaScript syntax, core catalog tests, preview tests, homepage inline-script parsing.
- Homepage HTML source audit: no duplicate element IDs; no separate menu/order page links; requested intro sentence absent.

### Hosted Supabase production changes
- Main branch `84b1b6dc-4fd1-45fa-8d9b-23d203b36cfd` now has `website_ordering_enabled=true`, `website_delivery_enabled=true`, and `website_pickup_enabled=true`.
- `branch_delivery_settings.not_listed_delivery_fee=150.00` on Main. No named active delivery areas exist yet. Server-side Order API reads the fee from this table; never trust client-supplied fees.
- Deployed `flame-chick-order-api` version **2** and `flame-chick-catalog` version **2**, both ACTIVE, using exact current repository source and their bundled local dependencies. The Order API CORS handler supports OPTIONS, GET and POST; previous 404 OPTIONS log entries were from before this redeployment.
- Do not change Edge Function JWT settings: these public APIs use their own publishable-key checks / public-read contract; Order API remains `verify_jwt=false` as before.

### Latest public Production deployment
- Vercel Production deployment **READY**: `dpl_J5y1tZeoBZfRAfxVkmjLTZ72jq6i`, source commit `0a4394fe1533171cf9506cff980dad1e9fa28479`.
- Vercel confirms alias `https://flamechick.vercel.app` is assigned to this deployment, along with the deployment's production aliases.
- Public root homepage: `https://flamechick.vercel.app/`. The customer catalog and checkout are embedded on this homepage below Menu.
- This deployment is the new source of truth and supersedes the earlier read-only `menu.html` rollout and all notes saying website checkout is disabled.

### Remaining verification — do not overstate readiness
- Browser-level live smoke test of the latest Production homepage and real network checkout was not completed in this session. The connected browser only had the older `/menu.html` tab open; the browser connector available here could read tabs but not navigate them. Container DNS/network access was unavailable. Do not claim that a real order was submitted or that live quote/create has passed.
- Earlier Supabase logs recorded OPTIONS 404 responses before Edge Function version 2 was deployed. After deployment, no fresh API request logs were returned in the checked window. Re-test browser preflight, `website_context`, catalog load, quote and create flow on the live site before treating customer checkout as fully verified.
- Do not create real orders during smoke tests. Use explicit disposable/test customer data and clearly mark test orders if the order API creates records.
- Check whether Admin exposes Owner-managed named delivery-area fees and test that saving one updates the same `delivery_areas` records read by the website.
- Run the full manual synthetic restaurant rehearsal before real operations: Delivery and Pickup website checkout; POS receive; offline POS queue and automatic sync; status workflow; rider accept/reject/expiry/delivery; return; Cashier payment collection with COD/Card/Online-bank transfer; idempotent retry; history. Rider Delivered is not payment collected; Cashier collection confirmation is still required before completion/history.
- Existing security advisor reports INFO `rls_enabled_no_policy` on 51 tables (including many private/internal tables intended to be inaccessible directly) and WARN leaked-password protection disabled. Review grants/RLS and Auth setting in the broader production-readiness pass; do not blindly add public policies to clear the informational lint.
- GST remains deferred. No real restaurant operations were started by this deployment.

### Exact next action
1. Open `https://flamechick.vercel.app/` in a browser and verify the embedded V3 menu/cards and Delivery/Pickup selection.
2. Verify the browser network preflight and Order API `website_context`, then perform one clearly labelled test quote/order in a safe test flow and verify the resulting order reaches POS. If any request fails, fix that exact blocker before enabling actual customer traffic.
3. Inspect Admin's named delivery-area management and Owner permissions, then complete the full manual rehearsal above.


## 2026-11-24 — Verified POS status workflow and launch checkpoint

- **Branch HEAD at checkpoint:** `da6d9c1b7b6e1df50d907c1287458e567a497174` before this documentation commit.
- **Status RPC:** Production migration `20261124102922_flame_chick_order_status_commands_v1` is applied. Production object/ACL verification passed; RPC is postgres-owned SECURITY DEFINER with empty search_path and service_role-only EXECUTE. Production operational order/status-history counts remain zero.
- **POS idempotency:** `89c950785bbf73ff5ae0a6a3870fba8da21337ce` added request UUID to each status mutation; `8f64002dd4ec31a2acaa76099cf64e706d4fefa7` added static coverage.
- **CI:** POS/Rider Static Checks **45375639994** PASSED and full disposable Staff Admin Role Boundary QA **45375639906** PASSED on `8f64002dd4ec31a2acaa76099cf64e706d4fefa7`. The full run replayed the migration chain and executed the POS sync SQL test, which covers status RPC presence, Dine-in Accepted → Preparing → Ready → Served, served timestamp, request replay, Cashier cancel denial, and Manager cancel audit. It also passed staff ACL/role boundaries, delivery lifecycle/physical return, POS sync/payment idempotency, website order API/quota, and delivery concurrency checks.
- This supersedes older notes saying full QA after UUID integration was pending. A diff from `8f64002...` to `da6d9c1...` shows no subsequent POS, status migration, Order API status handler or POS behavior-test changes; later changes were website files/workflow and handoff documentation.
- Website Static Checks **45384177022** PASSED on `0a4394fe1533171cf9506cff980dad1e9fa28479`. Vercel Production deployment `dpl_J5y1tZeoBZfRAfxVkmjLTZ72jq6i` was recorded READY for that commit. Homepage V3 catalog/checkout is embedded below Menu; Delivery/Pickup are supported in source and Not Listed delivery fee is Rs. 150 server-side.
- **Not yet restaurant-ready:** live browser checkout and order-to-POS verification, staff access, delivery area and rider setup, verified CORS/secrets, Realtime or polling confirmation, offline/reconnect and full manual Dine-in/Takeaway/Delivery/rider/return/payment/History rehearsal remain. User reported inability to enter Admin, POS and Rider; treat authentication/role routing as the immediate next blocker. Do not weaken role permissions to work around it.
- Payment rule: Rider Delivered is not payment collected. Cashier must explicitly collect the full amount using COD, Card or Online/bank transfer before completion/History. GST remains deferred. No unlabelled test order or real restaurant operation.

**Next:** diagnose existing staff sign-in/session/role routing for Admin, POS and Rider; then run controlled live browser checks and the full labelled synthetic restaurant rehearsal. Do not rebuild POS or apply unverified migrations.


## 2026-11-24 — Staff access/CORS recovery

- Auth logs confirm the existing Admin identity `itsfahadahmed1234@gmail.com` successfully authenticated at 11:27:02Z, 11:27:25Z and 11:28:03Z. Earlier failures at 11:26Z were invalid credentials, but the later successful Auth /token and /user responses prove the Admin password is valid at those later attempts.
- Staff Admin Edge Function v2 returned OPTIONS 403 on three preflights immediately after those logins. Root cause was Staff Admin's exact-origin CORS allowlist failing closed when its optional environment allowlist was absent/misconfigured.
- Added tested `parseStaffAdminOrigins()`: canonical Admin origin `https://flamechicadmin.vercel.app` is always included; explicitly configured exact HTTPS origins may be merged; wildcard/path origins remain rejected. Deployed **Staff Admin Edge Function v3**, retaining `verify_jwt=true` and including the helper modules.
- CI on `23bf0f96e9416e8e3c3822edab5b70ec668e0bdb`: Admin Static Checks **45387619860 PASSED**; Edge Function Static Checks **45387619991 PASSED**.
- Verified canonical app domains: `https://flamechicadmin.vercel.app`, `https://flamechicpos.vercel.app`, `https://flamechicrider.vercel.app`. Browser had open generated Vercel deployment URLs; use canonical domains for browser smoke tests. Staff Admin CORS intentionally only allows canonical Admin origin, not generated preview hosts.
- Read-only Production counts: 1 active restaurant, 1 active branch, 1 Admin role; 0 Owner, Manager, Cashier, Rider assignments; 0 active Rider profiles. Admin role is accepted by POS resolver. Rider needs a separate active branch-scoped Rider role and active rider profile. Do not reset Admin password, duplicate Auth user, or assign Admin the Rider role.
- No business migration applied during CORS recovery. Production role query was read-only. The edge function update was source-tested before deployment.

**Next:** sign in on canonical Admin domain, verify Staff & Riders page and Staff Admin calls; then sign in on canonical POS domain using the existing Admin account. Only create other staff after their real work emails are confirmed; provision Rider profile as a separate step. Then complete the labelled full manual rehearsal before real operations.


## 2026-11-24 — Password recovery guidance (no password reset performed)

- The Rider app contains a public `Set / reset password` action and handles Supabase Auth `recovery` callbacks. After password update, it reads the user's active Flame Chick staff roles: Rider continues into Rider profile; Admin/Owner/Manager/Cashier is explicitly signed out of the Rider app and told to use the POS portal. This makes the Rider reset route a shared staff-password recovery route, not permission to use Rider as an Admin.
- If the existing Admin password is forgotten, open canonical Rider domain `https://flamechickrider.vercel.app`, enter the existing Admin account email, select `Set / reset password`, follow the newest recovery email on the same device, and save a new password of at least 8 characters. Then sign in to canonical Admin `https://flamechicadmin.vercel.app` and POS `https://flamechickpos.vercel.app` with that same account/email and new password. The recovery route validates the actual role and will not grant Rider access to an Admin account.
- No recovery email was requested or sent by the assistant; no password was changed. Avoid creating duplicate Auth users or granting Rider role to Admin.
- Earlier Auth logs showed successful Admin password login at 11:27–11:28Z, but that does not prove the user still remembers the password now. The subsequent Admin browser blocker was CORS and has been fixed in Staff Admin Edge Function v3. POS's previously displayed invalid-credentials error may be a mistyped password; re-test after recovery if needed.
- Production currently has one Admin role assignment, zero separate Rider role assignments, and zero active Rider profiles. Rider portal sign-in requires a separate real Rider account with active branch-scoped role plus rider profile.


## 2026-11-24 — Rider portal 404 / domain alias repair

- User reported `https://flamechickrider.vercel.app` returned Vercel `404 DEPLOYMENT_NOT_FOUND`. This was not an authentication/password error.
- Vercel audit found Rider project `flame-chick-rider-production` had the canonical custom domain registered and verified, but the domain had no deployment alias. Latest production-target deployment `dpl_CH2pMCcn9Rvm7Me6aD5nDoNEmftJ` on main was BLOCKED by Vercel team-configuration protection. Newer deployment `dpl_AoAJvNZQLsBamhBGNWEspcvv3hRU` from branch `work/production-source-audit`, commit `30d960c623d66e8a49a37c8180d5bb57f3919ab6`, was READY but had only a generated preview alias.
- Compared source from Rider deployment commit to current branch: no Rider app source changes since the READY deployment. Other changed files included POS, website, order API, migrations/tests and handoffs; those do not alter Rider app bundle. Do not promote the blocked main deployment.
- Repaired routing by assigning canonical alias `flamechickrider.vercel.app` to READY deployment `dpl_AoAJvNZQLsBamhBGNWEspcvv3hRU`. Vercel confirmed alias mapping: canonical domain -> that READY deployment ID. This fixes the identified missing alias. A direct external page fetch was not available from the inspection tool, so user must confirm browser rendering.
- User should hard-refresh/open `https://flamechickrider.vercel.app` now. If it renders login, password recovery can be initiated using the existing Admin email; the Rider app's recovery route routes non-Rider staff away from Rider after reset and does not grant Rider permissions. Rider sign-in still needs separate Rider role and active rider profile (Production previously had zero of each).
- Admin and POS links have not been re-verified in this repair. Keep using their canonical domains and diagnose separately if they fail.


## 2026-11-24 — Admin portal 404 / canonical alias repair

- User reported canonical Admin URL `https://flamechicadmin.vercel.app` returned Vercel `404 DEPLOYMENT_NOT_FOUND`. Verified Vercel project showed the domain registered/verified but no canonical alias assigned to a deployment. Root cause is deployment alias routing, not Auth credentials or CORS.
- Admin project latest READY deployment: `dpl_48CK9TiY468Tyvhc6zzMmxbDFWcd`, branch `work/production-source-audit`, commit `30d960c623d66e8a49a37c8180d5bb57f3919ab6`. The main production-target deployment was BLOCKED. Admin application source has not changed since the ready deployment; Staff Admin Edge Function CORS fix was separately deployed to Supabase v3.
- Assigned `flamechicadmin.vercel.app` to the READY Admin deployment. Verified Vercel alias lookup maps the canonical domain to `dpl_48CK9TiY468Tyvhc6zzMmxbDFWcd` (state READY). User must hard-refresh and confirm browser rendering.
- POS custom domain is also registered/verified but no canonical alias is currently present. Do NOT assign the existing ready POS deployment from commit `30d960c`: current branch has substantive later changes to `apps/flame-chick-pos/index.html` (+470/-402) and new `apps/flame-chick-pos/sync-v3.js` (+280), so it is stale. Build/deploy POS from current audited branch and validate CI before assigning canonical POS domain. POS latest ready deployment is not proof current POS source is deployed.
- Rider canonical alias was separately repaired earlier to its READY deployment from `30d960c`; its app source itself has no later source changes in current compare. Rider portal still needs actual browser confirmation and separate Rider role/profile.


## 2026-11-24 — POS canonical deployment alias repaired

- User confirmed canonical Admin portal opens after Admin alias was assigned to READY deployment `dpl_48CK9TiY468Tyvhc6zzMmxbDFWcd`.
- POS project `flame-chick-pos-production` had verified custom domain `flamechicpos.vercel.app` registered but no deployment alias, causing the same Vercel 404. POS app source had changed substantially after the older READY deployment, so that stale build was not assigned.
- Confirmed POS/Rider static workflow passed at commit `8f64002dd4ec31a2acaa76099cf64e706d4fefa7` (run `45375639994`). Compared that commit to current branch HEAD `1bbbd45f597847d03a7ec6cda0c64be16fd54661`: no POS or Rider app source changed after the passing workflow; only website, Staff Admin CORS, tests and handoffs changed.
- Created Vercel deployment `dpl_GVqLwxp6aLumC9eN5xhjsRMERmj7` from the current branch HEAD `1bbbd45f597847d03a7ec6cda0c64be16fd54661`, inheriting the existing POS project configuration/environment. Vercel build completed and state is READY.
- Assigned canonical alias `flamechicpos.vercel.app` to this READY deployment. Verified Vercel alias lookup maps the domain to `dpl_GVqLwxp6aLumC9eN5xhjsRMERmj7` and the deployment state is READY.
- User must now open `https://flamechicpos.vercel.app` and confirm login screen loads; then test sign-in using the existing Admin email/password (or password reset already described). A READY build and alias mapping are not equivalent to a browser login/functional smoke test.
- Do not claim full POS production readiness until POS login, incoming order board, order status RPC, payment collection and offline IndexedDB-to-Supabase sync are manually exercised.


## 2026-11-24 — POS login/order-board failure: missing tax_amount column fixed

### Root cause verified against Production
- User reported POS displayed `column order_items_1.tax_amount does not exist` after sign-in, then returned to the login gate.
- Production information_schema confirms neither `orders.tax_amount` nor `order_items.tax_amount` exists. GST/tax was explicitly deferred and no tax fields should be introduced now.
- Production Edge Function logs showed `flame-chick-order-api` version 2 returning HTTP 500 to authenticated `GET ?board=active&limit=100` at 12:36–12:37Z on Nov 24.
- Root cause: `readOrderBoard()` selected legacy/unimplemented parent and child fields: `orders.tax_amount`, `order_items.tax_amount`, as well as non-existent `service_charge`, `tip_amount`, `table_id`, and `table_number_snapshot`. Production uses `table_reference` and `table_label_snapshot` instead.

### Source fix, regression tests and deployment
- Updated `supabase/functions/flame-chick-order-api/index.ts` order-board select to match the existing operational schema. Removed tax/charge/tip and unimplemented table IDs/number fields; selected current table reference/label snapshots instead. No table/schema/business migration was applied.
- Added a contract regression test in `tests/edge-function-contract-hygiene.test.mjs` to require current fields and reject unsupported/tax fields in the order board select.
- Edge Function Static Checks run **45394870964 PASSED** on commit `3b786f76930d704b8b5168d9441465f6783e1ab2`; includes Deno type-check, synthetic actual Order API quote/checkout tests and Node contract tests. Admin Static Checks run **45394870914 PASSED** on the same commit.
- Production Supabase `flame-chick-order-api` successfully deployed as **version 3**, retaining `verify_jwt=false` (the function validates its own public/staff auth contract, unchanged from v2). Deployed bundle includes `index.ts`, `catalog-v3.js`, `catalog-v3-deal-view.js`, `flame-chick-order-pricing.mjs`, `website-order-quote-token.mjs`.
- Verified deployed function reports ACTIVE v3 and the corrected order-board select. A read-only comparison of all selected columns against Production `information_schema.columns` returned no missing columns for `orders`, `order_items`, `order_item_modifiers`, `order_item_components`, or `delivery_tasks`.

### Important POS UI behavior and remaining live check
- POS browser sign-in saves the authenticated staff session before loading the online order board. Its current catch block may still display the login gate when a downstream order-board request fails, even though the staff session was already saved. The original reported DB 500 is fixed in the server API; do not interpret a later downstream error as invalid password without checking status/logs.
- User must hard-refresh the canonical POS domain `https://flamechicpos.vercel.app` (Ctrl+Shift+R), sign in using the existing Admin account, and verify the login gate stays closed and the Online Orders board loads. This live authenticated test has not yet been confirmed after Edge Function v3 deployment.
- No real orders were created by this test. No business migrations or database writes were performed; only read-only schema inspection, source/test updates and Edge Function deployment occurred.
- GST remains deferred. Never add `tax_amount` or tax/charge fields merely to satisfy an old query. Do not rebuild the POS.

**Exact next action:** user hard-refreshes canonical POS, signs in with existing Admin credentials, confirms whether Online Orders board loads. If it still shows an error, inspect fresh version-3 Edge Function logs and exact response before changing code.


## 2026-11-24 — POS V3 catalog loading recovery

### User-visible issue and diagnosis
- User confirmed Admin login and POS login/order board work, but POS local catalog remains empty with notice `Menu could not be refreshed. Retry when online.`. The customer website's published V3 menu loads successfully.
- Production `flame_chick_catalog_public_read('flame-chick')` was checked read-only: published=true, publication #2, draft revision 92, schema V3, matching snapshot schema V3, valid 64-character SHA-256, valid UTC databaseNow, 25 products, 28 variants and 8 categories. No catalog republish or menu data changes were needed.
- Catalog Edge Function `flame-chick-catalog` is ACTIVE v2. POS browser log showed GET `action=health` returned HTTP 200. No subsequent POS `action=catalog` request was recorded, so the POS stops between health response and full-snapshot request; this is a POS frontend runtime/assets/configuration issue, not unavailable published menu data or staff credentials.
- POS source had been loading shared V3 contract/deal modules using paths `../flame-chick-website/js/catalog-v3.js` and `../flame-chick-website/js/catalog-v3-deal-view.js`, outside the independent POS Vercel project root. To make POS self-contained, copied the exact canonical files into `apps/flame-chick-pos/catalog-v3.js` and `apps/flame-chick-pos/catalog-v3-deal-view.js`, changed POS script tags to local `./catalog-v3.js` and `./catalog-v3-deal-view.js`, kept adapter loaded afterward, and updated test imports accordingly.
- Added regression test to `tests/pos-catalog-v3-adapter.test.mjs`: asserts both POS-local V3 bundles are byte-for-byte identical to website canonical modules and POS loads them before adapter without cross-project paths. Updated old source-hygiene assertions in `tests/ops-source-hygiene.test.mjs` to expect local paths.
- POS Vercel project setting corrected to `rootDirectory=apps/flame-chick-pos`, `sourceFilesOutsideRootDirectory=false`. No database migration/table changes; no catalog/menu publication changes.

### Verification and deployment
- POS/Rider Static Checks workflow **45402935904 PASSED** on commit `4d75c49126e46f2735c5daf9c49273ce835c3e82`; the Node source and POS catalog adapter suite completed successfully.
- Fresh Vercel POS deployment `dpl_ERAfkR984GdURXKnJ9WpP99T5QqZ` from branch `work/production-source-audit`, commit `4d75c49126e46f2735c5daf9c49273ce835c3e82`, reached READY.
- Canonical alias `flamechicpos.vercel.app` was reassigned from previous deployment `dpl_GVqLwxp6aLumC9eN5xhjsRMERmj7` to `dpl_ERAfkR984GdURXKnJ9WpP99T5QqZ`. Vercel alias lookup confirms canonical domain points to new READY deployment.
- Full disposable Staff Admin Role Boundary QA run **45402935896** on commit `4d75c491...` remains IN PROGRESS at last check. Do not mark full system rehearsal or database QA complete based on the POS static workflow.
- The browser still needs an actual post-deploy refresh and UI confirmation. User should Ctrl+Shift+R at `https://flamechicpos.vercel.app`, keep/sign back into the existing Admin account if required, then confirm Menu shows products. No POS order has been created for this test.

**Exact next action:** wait for the user to hard-refresh POS and confirm V3 products appear. If not, inspect fresh browser-visible notice and new Catalog Function logs; check whether the second `action=catalog` request is now present and its status. Do not change catalog data, create tax fields, apply migrations or rebuild POS without new evidence.


## 2026-11-24 — POS published deals missing after catalog recovery

### Diagnosis (Production read-only checks)
- User confirmed product catalog now appears in POS but published deals are absent. Customer website menu continues to load.
- Read-only Production RPC `public.flame_chick_catalog_public_read('flame-chick')` confirms published V3 snapshot contains 6 deals, 1 deal collection, 6 deal variants, 18 component groups, 18 component options and 18 variant-option mappings. Existing deal names include Flame Hour — The Injector + Cold Drink; Flame Hour — Quarter Broast + Burger + Cold Drink; Flame Duo; Flame Feast; Mini Flame; Little Crunch. No menu/catalog data changes or republish needed.
- Catalog Edge Function logs show POS health GET and full `action=catalog` GET both HTTP 200 at 2026-11-24 13:28:35–36Z. So the previous missing-script/asset issue is resolved; the POS now downloads the snapshot.
- Confirmed data-shape mismatch in POS renderer: the raw V3 snapshot uses canonical lower-camel fields such as `dealId`, `dealCollectionId`, `title`, and collection `categoryId`. POS renderer expects projected legacy display fields `DealID`, `Title`, `CategoryID`, `Active`, `Available`, etc. `catalog-v3-adapter.js` already correctly generates that display projection as `adapted.deals`, but POS was rendering/filtering `catalogSnapshot.deals` (raw rows), which have no `Active===true` or display `CategoryID` fields. Therefore product rows displayed while deal cards were filtered out.

### Source fix on branch
- Commit `560a30ab79ae0d96c63bb4d93ba81fe09f7d18dd`: introduce dedicated `posDeals` state, derive it from `adaptFlameChickCatalog(saved).deals` when restoring local IndexedDB snapshot, and assign `adapted.deals` on successful cloud refresh.
- Updated category grouping, category counts, and deal rendering to read `posDeals`, never raw `catalogSnapshot.deals`.
- Added regression test to `tests/pos-catalog-v3-adapter.test.mjs` requiring local and refreshed projection initialization and rejecting raw snapshot deal rendering.
- Test update commit `b4dd721d2f4f5a1cae27514e5b681194641dd5a5` (branch HEAD at handoff write).
- No database schema/migrations/data edits; no menu republish; no order created. GST/tax remains deferred.

### CI / deployment status at handoff update
- New POS/Rider static workflow run **45404679429** on commit `560a30a...` was IN PROGRESS at last check; Admin static workflow **45404679927** succeeded; full disposable Staff Admin Role Boundary QA **45404679684** was IN PROGRESS. Must retrieve final conclusions before deployment.
- Previous commit's POS/Rider Static Checks **45402935904** and Staff Admin Role Boundary QA **45402935896** passed, but those precede this deals fix and do not validate it.
- Do NOT deploy the deals fix until run **45404679429** passes. If it fails, inspect logs and fix tests before deployment.
- After CI passes, create a fresh Vercel POS deployment from current branch HEAD (the later test commit `b4dd721...`, not old `4d75c491...`), wait for READY, assign canonical alias `flamechicpos.vercel.app`, verify alias points to the new deployment, then ask user to hard-refresh and confirm deal cards and deal configurator.
- Important: previous POS Vercel project root is configured as `apps/flame-chick-pos`. Preserve this root setting and the local V3 runtime bundles.

**Exact next action:** check GitHub Actions run 45404679429. Only after success deploy current HEAD to POS and validate Flame Hour / Flame Duo / Flame Feast / Mini Flame / Little Crunch deal cards plus at least one deal configurator. Keep database untouched.


### 2026-11-24 follow-up — POS deal projection fix passed and deployed
- POS/Rider Static Checks **45404684277 PASSED** on latest commit `b4dd721d2f4f5a1cae27514e5b681194641dd5a5`, including the new test that POS uses the V3 adapter's projected deal rows rather than raw snapshot deals.
- Admin Static Checks **45404679927 PASSED** on commit `560a30a...` (shared source state before the final test-only commit).
- Fresh POS Vercel deployment **`dpl_Gj67JUEpNrUSuvKkG8DUyHV4r5HA` READY**, built from latest commit `b4dd721...` on `work/production-source-audit`. POS Vercel root directory setting remains `apps/flame-chick-pos`.
- Canonical alias `flamechicpos.vercel.app` was assigned to this new READY deployment. Alias lookup confirms `deploymentId=dpl_Gj67JUEpNrUSuvKkG8DUyHV4r5HA`.
- Staff Admin Role Boundary QA run **45404679684** was still IN PROGRESS at the last check (on parent source commit `560a30a...`). Must retrieve final status; do not claim full QA/rehearsal complete.
- User-facing confirmation still required: hard-refresh `https://flamechicpos.vercel.app`, open Menu, verify Deals category and six published deal cards appear, then open at least one deal and verify component choices/configurator work. Do not place an order as part of this check.
- No Production DB/schema/migration/catalog publication changes were made for the deals fix. The six deals were already present in the immutable published snapshot. GST remains deferred.


## 2026-11-24 — POS visual and order-type correction

- User-provided POS screenshot identified crowded product/deal cards, overlapping long unavailable-deal buttons, low-visibility white wordmark, hidden Dine-in button, and Dine-in incorrectly selected on fresh startup.
- POS markup now exposes all order-type buttons in Delivery → Takeaway → Dine-in order. POS init() and setupCashierControls() default to Delivery. Existing Dine-in table/check open/reopen routines are intentionally preserved. Delivery area/address fields now show on a fresh POS open; table and Dine-in Mode/scheduling controls remain conditional on selecting Dine-in.
- Added responsive product/deal card refinements, readable typography, consistent thumbnails, aligned price/action footer and compact Unavailable now status instead of long disabled deal button copy. Existing deal IDs, prices, choices and configurator remain unchanged.
- Existing Flame Chick SVG brand asset is retained and given a red CSS color filter for stronger header visibility.
- UI implementation commit: c35073a7b356130c77646fb0a310a0c41ee7747d. Test matcher corrections culminated in final UI/test source commit 72f2977adf0d3b64d8a3e67edc2761ab4da39e9.
- POS/Rider Static Checks **45407482554 PASSED** on exact source commit 72f2977... Tests include POS initialization default, all three order types visible, card status layout and red brand styling. Earlier failures were from overly broad/incorrect assertions; logs were inspected and those assertions were corrected before the passing run.
- Deployed to existing Vercel project flame-chick-pos-production (prj_gh1UnkZKnFnehWEs5eYhiXa40Xj5) using existing rootDirectory apps/flame-chick-pos. Deployment **dpl_9qb42tx35mD3qcb57c4B7zAMhVur READY** from work/production-source-audit commit 72f2977.... Canonical alias **flamechicpos.vercel.app** reassigned from older deployment dpl_Gj67JUEpNrUSuvKkG8DUyHV4r5HA and independently verified in deployment aliases.
- No database change/migration, RPC, Edge Function, catalog publication, order or payment changes; no test order created. GST/tax remains deferred.
- **Still needs user verification:** Ctrl+Shift+R at https://flamechicpos.vercel.app. Confirm red logo, improved product/deal card alignment, no unavailable-label overlap, Delivery selected by default, visible order selector in correct order, Delivery fields on load, Takeaway hiding delivery-only fields, Dine-in revealing Table/Mode fields, and existing table/check reopen behavior. Deployment readiness and CI do not substitute for a manual browser test or full restaurant rehearsal.


## 2026-11-24 — Delivery configuration admin command and POS layout follow-up

- User reported delivery totals showing “Not configured”, requested branch-specific named area fees and an Admin-configurable Not Listed / Other default fee, plus a three-card desktop POS grid and right-aligned Choose Deal / Add actions.
- Read-only Production inspection confirmed Main branch has zero configured delivery areas and `branch_delivery_settings.not_listed_delivery_fee=150`. The older Admin UI wrote a separate `restaurant_settings.DefaultDeliveryFee` value, which the Order API does not use. Existing POS Order API endpoint `view=pos_delivery_context` already reads the authoritative branch settings.
- **Production change:** a new authenticated Admin/Owner-only function was created through Supabase MCP and recorded by the remote ledger as `20261124142950_flame_chick_delivery_configuration_admin_v1`. It supports list, area upsert, and default fee set, with tenant/branch validation and authenticated role check. Read-only verification confirmed both function objects exist, owner postgres, internal SECURITY DEFINER with empty search_path, wrapper SECURITY INVOKER, execute ACL only postgres/authenticated; existing Rs. 150 and zero area rows unchanged. **Important deviation:** this function was applied before disposable QA, contrary to the source-first rollout rule. No further production migrations or writes are approved until this function is source-reconciled and QA'd. Exact SQL remains retrievable from `supabase_migrations.schema_migrations` version `20261124142950`; mirror it into the source migration directory before local replay.
- Working tree source edits prepared in this continuation: Admin delivery page now reads/writes through the secure RPC, delivery nav is enabled, area creation/edit uses command RPC; POS desktop catalog grid is three columns, mobile remains two, action buttons align right; when no named areas exist POS preselects Not Listed if the saved default fee is available. These source changes still require commit, static tests, deployment and live verification.
- Still not completed: selectable Burger component options (requires changing the V3 deal-component draft to real product variant IDs, validating, then publishing); fixed-item deal selector cleanup; image propagation from published catalog snapshot to POS; Storage bucket provisioning and image upload. Production currently has no uploaded catalog images/bucket objects, so do not claim images are live.
- No deal/menu publication, order, payment, GST or tax change. GST remains deferred. No real order was created.
- Latest known POS baseline remains commit `72f2977adf0d3b64d8a3e67edc2761ab4da39e9e`, CI `45407482554` passed; latest POS deployment at that baseline is READY. New source edits above are not deployed.

**Next:** retrieve exact SQL from remote migration ledger and mirror to source; add disposable SQL/role-boundary tests for Admin/Owner allowed and Manager/Cashier/Rider/anon denied, plus fee/area validation; run Admin/POS static checks. Only then proceed with deploy preview and verify canonical Admin/POS pages. Do not publish catalog burger changes until the deal selection payload passes the existing order-pricing/checkout contract.


### CI correction after delivery/POS source commit
- GitHub Actions POS/Rider Static Checks **45421158015 FAILED** on commit `b41ccd7b60e06624ce4cb38c56105d8ca2ab1e4d`. Exact failure: stale visual regression assertion expected the old `auto-fill/minmax(280px)` grid; the new three-column desktop grid intentionally changes this. 46/47 tests passed; no runtime/functional test failed.
- Admin Static Checks **45421158036 PASSED** on `b41ccd7...`.
- Staff Admin Role Boundary QA **45421157997 PASSED** on `b41ccd7...`, including full disposable migration replay and Admin/Owner vs operational-role boundaries, but this run predates the newly reconciled migration file commit `6bf4dfdc8d0696b68bc03f0bf4133af0b168a452`; therefore it does not validate that new source migration yet.
- Updated the POS visual test to assert three desktop columns, two mobile columns and right-aligned action button. This test fix is queued for a new CI run against the migration-reconciled branch head.
- No Vercel deployment was triggered (preview workflows skipped); do not deploy until the exact latest POS/Admin checks and full role-boundary QA pass.


### 2026-11-24 — POS shared media projection and deal picker UI refinement
- POS V3 adapter previously omitted product `imageCurrentPath` and `imagePublished` fields even though POS image renderer already used the same public `flame-chick-media` bucket URL contract as Admin. Added published image metadata to product/category display projections. This only enables existing uploaded assets to render; Production Storage inspection previously showed no bucket objects, so no actual menu photos have been provisioned and image display still needs Storage setup and live check.
- POS deal configurator source now displays single-option fixed groups as an included fixed-quantity summary without disabled +/- controls. Multi-option groups render selectable image cards with included/surcharge labels and selection count/removal actions. The existing V3 option IDs, group min/max validation, price computation and final component payload remain the source of truth.
- Burger option records in current Production published catalog are still only the generic placeholder “Burger — Included” for Flame Duo (2), Flame Feast (3) and Flame Hour Quarter Broast (1). The actual sellable burger products and variants exist (OG Crunch, The Injector, Nashville Fire), but they have not yet been added to those published deal component groups. UI alone does not create these menu options; next step is a reviewed V3 draft component update and publish through Admin after QA.
- These changes are source-only and not yet committed/deployed. Tests added for image metadata projection and deal picker behavior. No catalog publication, Storage bucket, order or payment mutation occurred.


### Latest source verification — 2026-11-24
- POS/Rider Static Checks **45421823037 PASSED** on `bcd5b643e7cf7c1458a6de50fc84bbb9b030afef`; this validates the 3-column desktop grid, 2-column mobile grid and aligned action buttons after correcting the stale visual assertion.
- On current source commit `a2d7b2bee07a9fc4ff76dfea7e924ed357794f9b`, POS/Rider Static Checks **45422823037 PASSED** and Admin Static Checks **45422823030 PASSED**. Full disposable Staff Admin Role Boundary QA **45422823136** is still running and includes the new `20261124142950` migration replay.
- Read-only Production smoke test impersonating the actual authenticated Admin role successfully called `public.flame_chick_delivery_configuration_command('list', ...)` and returned Main branch, no named areas, Not Listed fee Rs. 150. This was a read-only transaction rolled back; no data changed. The current branch POS default now also calls `updateOrderFieldsByType()` when auto-selecting Not Listed so the locality input is shown together with the fee.
- No Vercel production deployment or live order was made for these new changes. Wait for role-boundary QA to pass, then deploy previews and test Admin delivery settings and POS delivery quote before any production alias change.


## 2026-11-24 — QA complete and preview deployments READY (no production alias promotion)

- Final branch source commit: `c109be13b46aab92875e3e94dff9735e0b119017` on `work/production-source-audit`.
- GitHub Actions on exact commit `c109be13...`: POS/Rider Static Checks **45423182302 PASSED**; Admin Static Checks **45423182023 PASSED**; Staff Admin Role Boundary QA **45423181956 PASSED**. Role-boundary workflow replayed the full migration history, verified ACL/RLS baseline, exercised Admin/Owner and operational-role authorization, and completed disposable POS sync, website-order/idempotency/quota, rider-delivery/return and race checks. This QA uses a disposable local Supabase stack, not Production test orders.
- Read-only live Production RPC check using the existing authenticated Admin user succeeded: `flame_chick_delivery_configuration_command('list')` returned Main branch, zero named delivery areas, and `not_listed_delivery_fee=150`. The test was run in a rolled-back transaction; it did not write a delivery area, fee, order or payment.
- Vercel POS preview deployment **READY**: `dpl_EfVdNLPvNLfAvL1URmndn2xscyNv`, URL `https://flame-chick-pos-production-eajk9d0dd-fahad-7455.vercel.app`, from exact commit `c109be13...`, existing project `flame-chick-pos-production`, root `apps/flame-chick-pos`.
- Vercel Admin preview deployment **READY**: `dpl_5MC1VJos5W4Ftkgk9WSMeauJUGkB`, URL `https://flame-chick-admin-production-fxdrq9od9-fahad-7455.vercel.app`, from exact commit `c109be13...`, existing project `flame-chick-admin-production`, root `apps/flame-chick-admin`.
- These are immutable preview URLs only. Canonical production aliases `flamechicpos.vercel.app` and the Admin production domain have NOT been changed. A direct web-open probe could not access these preview URLs in the tool environment, so browser-level login/visual/interaction is still pending user verification.
- The Admin delivery page now uses the authenticated RPC and supports adding/editing branch areas (English/Urdu name, fee, sort, active) and setting the branch's Not Listed fee. The existing Rs. 150 remains configured. Because no named areas exist yet, POS defaults the area field to Not Listed when a default fee is available and reveals the locality field; cashier/customer must still provide the actual locality and full address.
- POS layout: three desktop columns, two mobile columns, right-aligned Add/Choose Deal actions. Deal configurator: fixed one-option bundle items display as fixed included summaries, while variable groups use selection cards. Product image metadata is carried through the POS adapter and resolves against the same public `flame-chick-media` bucket path as website/Admin.
- **Still not done / do not claim complete:** Production Storage bucket is absent/empty (no catalog image objects); therefore actual product photos will not appear until the bucket is safely provisioned and images uploaded. Generic Burger groups in the published catalog still point to the placeholder Burger option; OG Crunch, The Injector and Nashville Fire exist as sellable products but are not yet mapped into deal groups. The new POS card selector is ready for multi-option groups, but the actual burger choice requires an Admin-reviewed V3 draft component change, local validation, publication and end-to-end order-pricing verification.
- No catalog publication or real order/payment created. No GST/tax implementation. No production alias promotion. No restaurant operations sign-off.

**Next exact steps:** open the two preview URLs in a real browser, verify existing Admin login and delivery configuration page, add/modify no actual delivery data unless Owner/Admin chooses the intended areas/fees, then sign in to POS and verify delivery total shows Rs. 150 for Not Listed, locality input, three-column layout, fixed deal summaries and selectable deal cards. After that, provision the shared Storage bucket with reviewed access policy and upload actual catalog images; update the V3 Burger deal groups through the Admin catalog workflow; validate pricing and order payload in disposable tests. Only then consider canonical production alias promotion and a full manual restaurant rehearsal. Do not create a test customer order on the live system.


## 2026-11-24 — Admin preview login blocked by exact-origin CORS rejection

- Browser context showed the Admin preview rendering its login form but displaying **“Failed to fetch”**. The existing production Admin domain remains signed in and working.
- Supabase unified function logs directly confirmed the cause: `OPTIONS | 403` for `/functions/v1/flame-chick-staff-admin` at 2026-11-24 15:23:29Z and 15:23:47Z from the preview browser. Deployed `origin-policy.mjs` only always included `https://flamechickadmin.vercel.app`; the Admin preview hostname was not on its exact CORS allowlist. This is not an Admin account, role or password error.
- Vercel project SSO protection remains enabled for non-custom aliases, but browser context reached the page; the verified immediate blocker is Supabase exact-origin CORS.
- Source update pins exactly two Admin preview origins: immutable preview `https://flame-chick-admin-production-fxdrq9od9-fahad-7455.vercel.app` and branch alias `https://flame-chick-admin-production-git-work-product-0d7cc4-fahad-7455.vercel.app`. No wildcard is added and other preview apps/subdomains remain blocked. Regression tests check exact matching.
- **Not yet deployed:** wait for Admin static checks on exact source commit, then deploy all three Staff Admin Edge Function files from that branch. Refresh Admin preview and confirm `OPTIONS` becomes 200 and Staff Admin context loads. Do not change production Admin domain or auth accounts.


- CI caught a source-edit omission before deployment: `parseStaffAdminOrigins` referenced the pinned preview list before its export was present. The failing Admin Static Checks run was inspected; failure was a module import error, not a runtime or permission issue. Added the missing explicit export. No Supabase function was deployed from the failing commit.


## 2026-11-24 — Admin preview CORS fix deployed

- Root cause confirmed from Production Supabase function logs: Admin preview `OPTIONS` preflights to Staff Admin returned HTTP 403 because only the canonical production Admin origin was always included in the exact-origin allowlist.
- Updated `supabase/functions/flame-chick-staff-admin/origin-policy.mjs` to include only two explicitly pinned Admin preview origins (the immutable preview URL and its branch alias). No wildcard `*.vercel.app`, no public bypass, no changes to Auth/RLS/role checks, and the canonical production Admin origin remains allowed.
- Regression tests now assert that both exact preview hosts receive CORS and unrelated Vercel hosts remain rejected.
- GitHub Actions for commit `921660992fcebe67a910b3f7480edb91e28315c4`: Admin Static Checks **45426074111 PASSED**; Edge Function Static Checks **45426073813 PASSED**; Catalog Admin API QA **45426073950 PASSED**. Earlier failing commit `3cde294...` was not deployed; its import/export test failure was corrected before deployment.
- Deployed Supabase Edge Function `flame-chick-staff-admin` successfully as **version 4**, still `verify_jwt=true`. Files deployed: `index.ts`, `origin-policy.mjs`, `catalog-actions.mjs`.
- After deployment, no new preview request had yet appeared in Supabase logs at the time of this handoff update. Browser-level login is therefore **not yet confirmed fixed**. Next action: refresh `https://flame-chick-admin-production-fxdrq9od9-fahad-7455.vercel.app` (Ctrl+Shift+R), attempt login with the existing Admin credentials, then inspect logs for preview-origin `OPTIONS 200` followed by authenticated Staff Admin `GET 200`. If it still fails, capture the exact on-screen error and inspect the new log entries. Do not reset password or alter the account unless the app now returns an actual Auth credential error.
- Production Admin alias `https://flamechicadmin.vercel.app` was not changed. No production user data, delivery settings, orders, or payments were modified.


### User confirmation — Admin preview login successful (2026-11-24)
- User has confirmed: “i entered the admin panel” after Staff Admin Edge Function v4 deployment.
- Post-deploy Supabase function logs show Staff Admin endpoint `OPTIONS 200`, `GET 200`, and multiple `POST 200` requests at 2026-11-24 15:31:08Z–15:31:36Z, replacing the previously observed preview-origin `OPTIONS 403`. This independently corroborates successful browser-to-API access.
- Existing Admin account was retained; no password reset, Auth account mutation, or role change occurred.
- Next: have user open **Delivery areas** in Admin preview and inspect whether Main branch, Rs. 150 Not Listed fee and area list load from the secure branch configuration command. Do not save fees or add area rows until UI read is confirmed. If values fail to load, inspect browser console and function logs for `flame_chick_delivery_configuration_command` call result. Do not promote the preview or alter production Admin alias yet.


## 2026-11-24 — Delivery areas tab role-gating correction

- User entered Admin preview successfully but reported only Staff & Riders and Catalog V3 Draft available.
- Root cause is in `apps/flame-chick-admin/app.js` bootstrap: after verifying Admin/Owner role, the UI hard-coded `allowed=["staff","catalog-v3"]` and disabled every other tab. This overrode the enabled Delivery button in `index.html` and hid the already implemented Delivery management screen from Admin/Owner.
- Changed the Admin/Owner navigation allowlist to `["staff","catalog-v3","delivery"]`. Delivery calls the existing authenticated Admin/Owner-only `flame_chick_delivery_configuration_command` RPC via `loadDeliveryConfig`. No table grants, roles, RLS, or APIs were widened. Dashboard, Orders, Menu, Categories, Deals, Website Images and Website Settings remain disabled pending their secure APIs.
- Added `tests/admin-navigation-access.test.mjs` and included it in Admin static CI. This explicitly checks Admin/Owner bootstrap and Delivery route wiring, and confirms the unfinished modules stay gated.
- Source change is not deployed yet. Await exact CI pass, then create a fresh Admin preview deployment and reassign the already CORS-allowlisted branch preview alias. Do not change the canonical production Admin domain.

- First CI run for the Delivery tab update failed one existing Catalog V3 Admin navigation test because it asserted the previous two-tab allowlist literally. The new Delivery-specific test and remaining 84 tests passed. Updated the old assertion to expect the new three-tab Admin/Owner allowlist; no application logic change beyond Delivery access was made in this correction. Await rerun before deployment.


## 2026-11-24 — Delivery Areas Admin navigation deployed to preview

- Admin Static Checks run `45427676653` completed **successfully** for exact branch HEAD `0787a008f396c76a24c471ebf8d3021f256bde5c`.
- Created fresh Vercel deployment in the existing Admin project `flame-chick-admin-production`, project ID `prj_kPEqsepRzivOJhNeA32Io3netjav`, from that exact branch and commit.
- Deployment `dpl_EKANAZKxB4Lzr3y9LZz98uwUQqXc` reached `READY`. Branch preview alias: `https://flame-chick-admin-production-git-work-product-0d7cc4-fahad-7455.vercel.app`.
- This is a preview deployment (`target=null)); canonical production Admin alias `https://flamechickadmin.vercel.app` was not promoted or changed.
- User should open the branch preview alias and hard-refresh (Ctrl+Shift+R). Expected Admin/Owner tabs: Staff & Riders, Catalog V3 Draft, Delivery Areas. Confirm the Delivery Areas tab appears and loads configuration before any settings are saved.
- Delivery Areas access is UI-enabled only for verified Admin/Owner sessions and continues to call the existing authenticated Staff Admin command. Other unfinished tabs remain disabled. No DB migration, fee change, delivery-area insert, or production data change was made.


## 2026-11-24 — User confirmed Admin delivery settings saved successfully

- User reports they can access Admin preview, save the default delivery fee, and add a delivery-area row for testing; screenshot unavailable due upload limit. Direct read-only Supabase Production inspection independently confirms the saves succeeded.
- Main branch delivery configuration now reads:
  - Not Listed / Other branch default fee: **Rs. 100**.
  - Active test delivery area: **Comsats University**, fee **Rs. 0**.
  - Area creation and setting updates were attributed to the existing authenticated Admin account through `created_by` / `updated_by`.
- The Order API source was inspected: it selects active named areas and reads each area's `delivery_fee`; `not_listed` selection uses `branch_delivery_settings.not_listed_delivery_fee`. Therefore the current intended quote values are Comsats University = Rs. 0 and Not Listed / Other = Rs. 100 (plus the order subtotal). No test order was created and no quote endpoint was invoked on a customer order.
- **Operational warning:** Comsats University is currently active with a zero fee. Any delivery order selecting this area will be charged no delivery fee until Admin edits/pauses the area. This may be intentional for testing; do not modify without user confirmation.
- No screenshot needed; text confirmation and direct DB read are enough. No further changes performed. Next: user should confirm whether Rs. 0 on the test area is intentional or whether it should be changed/paused before accepting real orders. If they wish to test calculation safely, use the read-only configuration values first and do not create a live order until the test area fee is deliberate. Both handoffs include this exact state.


## 2026-11-24 — User explicitly confirms Comsats University test fee is Rs. 0

- User explicitly confirmed: **“zero delivery is intentional.”** This supersedes the earlier open question in the immediately preceding note.
- Keep the active **Comsats University** test-area fee at **Rs. 0**. It is an intentional test configuration, not an accidental missing fee. Do not change, pause, or re-price it based on the earlier warning.
- Production read-only verification at this checkpoint: Main branch active; website ordering, Delivery and Pickup flags all enabled; Not Listed / Other default fee **Rs. 100**; Comsats University active fee **Rs. 0**. The Order API reads these same branch settings and named-area rows. Any order selecting Comsats will therefore receive a Rs. 0 delivery fee, as intended for this test area.
- No live orders, payments, order items, delivery tasks or delivery offers existed at inspection (all counts 0). No order or payment was created in this continuation.

## 2026-11-24 — Production deployment-readiness audit checkpoint

### Verified live Production state
- Supabase project `adkrxfnawdiljhjaavnj` is `ACTIVE_HEALTHY` in Mumbai (`ap-south-1`), PostgreSQL 17.
- Exact Production migration ledger count is **36**; the latest applied migrations are unified POS order sync (`20261124082809`), order-status commands (`20261124102922`) and Admin delivery configuration (`20261124142950`). No migration was applied during this audit.
- All four Production Edge Functions are ACTIVE: Order API v3 (`verify_jwt=false`, with its own request authentication contract), Catalog v2, Delivery API v1, Staff Admin v4 (`verify_jwt=true`).
- Current live branch flags are `website_ordering_enabled=true`, `website_delivery_enabled=true`, `website_pickup_enabled=true`. The website is therefore configured to accept both Delivery and Pickup orders; do not treat an untested checkout as verified merely because these gates are enabled.
- Current live staff-role query found one active Admin assignment and zero active assignments for other role keys. Active Rider profile count is **0**. A Rider session cannot operate until a separate real Rider staff user is assigned the branch-scoped Rider role and has an active Rider profile. Do not grant Rider role to the Admin account.
- Production Storage has **no buckets** at this checkpoint. Product image metadata can be projected by the apps, but actual product images are not provisioned.
- Published V3 deal groups still contain the generic Burger placeholder for certain deals; the selectable-card UI does not replace the underlying catalog mapping. Do not publish guessed burger substitutions. A reviewed catalog decision, draft validation and pricing/checkout verification remain required.
- Production order, order-item, payment and delivery-task counts were all zero at inspection. No real or test order was created during this audit.

### CI and deployments reconciled to exact commits
- Latest Admin Static Checks **45427676653 PASSED** on Admin app commit `0787a008f396c76a24c471ebf8d3021f256bde5c` (Delivery Areas navigation is enabled for Admin/Owner).
- POS/Rider Static Checks **45423182302 PASSED** on `c109be13b46aab92875e3e94dff9735e0b119017`; full Staff Admin Role Boundary QA **45423181956 PASSED** on that same commit. POS/Rider application source has no later changes recorded in the handoff.
- Website Static Checks **45384177022 PASSED** on website implementation commit `0a4394fe1533171cf9506cff980dad1e9fa28479`.
- Edge Function Static Checks **45426073813 PASSED** and Catalog Admin API QA **45426073950 PASSED** on `921660992fcebe67a910b3f7480edb91e28315c4`.
- Relevant Vercel deployments are READY: website `dpl_J5y1tZeoBZfRAfxVkmjLTZ72jq6i` from `0a4394fe...`; POS `dpl_EfVdNLPvNLfAvL1URmndn2xscyNv` from `c109be13...`; Admin preview `dpl_EKANAZKxB4Lzr3y9LZz98uwUQqXc` from `0787a008...`; Rider `dpl_AoAJvNZQLsBamhBGNWEspcvv3hRU` from `30d960c623d66e8a49a37c8180d5bb57f3919ab6`. A current Vercel deployment-alias lookup returned 403, so this checkpoint does not independently re-certify the custom-domain-to-deployment mappings; retain the earlier handoff's last successful alias verification and do not change aliases based on this failed lookup.
- Current branch HEAD at start of this audit was documentation-only commit `5ecb252d225ef6956fcec6573396f7640a0057ea`; it has no new app-code CI run. The Admin app commit above is the latest relevant Admin code checked by CI.

### Outstanding release gates — do not mark restaurant-live
1. Complete an actual browser smoke test of the deployed website: `website_context`, published catalog/branch selection, server-side quote, and a clearly labelled safe test checkout reaching the POS. The checkout and order-to-POS path were not exercised in this audit; do not create an unlabelled production/customer order.
2. Verify, without displaying or copying secret values, that Production Order API server-side HMAC secrets are present and valid. The code expects `FLAME_CHICK_WEBSITE_QUOTE_HMAC_SECRET` and `FLAME_CHICK_ORDER_PHONE_HMAC_SECRET`; their Production presence was not independently verified in this audit.
3. Provision and verify a separate real Rider account, active branch-scoped Rider assignment and Rider profile before Delivery can be rehearsed end-to-end. Push notifications are not launch-verified; Rider Web Push is designed to fail closed pending an encrypted implementation, so rely only on the verified supported dispatch/polling behavior.
4. Rehearse the full cashier/operations path with labelled test data: POS receipt; Delivery, Takeaway and Dine-in statuses; offline queue/reconnect sync; Rider offer accept/reject/expiry; pickup/delivery; failed-delivery physical return and Manager confirmation; Cashier collection using COD, Card or Online/bank transfer; idempotent retry and History. Rider Delivered is not payment collected; do not mark an order financially complete until Cashier records collection.
5. Review the remaining published Burger placeholders with the menu owner before changing deal component IDs. Provision the missing Storage bucket and upload/review actual menu assets before claiming product photography is live.

### Security and scope notes
- Supabase Security Advisor currently reports 51 informational `rls_enabled_no_policy` findings (RLS enabled with no policies) and one warning that leaked-password protection is disabled. These are recorded, not silently treated as fixed; review them through normal security hardening without broadening direct table access.
- GST/tax remains explicitly deferred. Do not add tax columns or tax calculation logic.
- No Production schema, migration, catalog publication, Storage, auth account, role, order, payment, delivery fee or deployment alias was changed in this audit.
- Deployment in the restaurant within the requested one-hour window cannot responsibly be certified from the current evidence: the code/deployments are substantially present, but the browser checkout-to-POS test, Rider provisioning and full manual operational rehearsal remain open. Keep the system in controlled test mode until those gates pass and the operator approves live use.


## 2026-11-24 — POS deal Add action and live delivery-fee display fix (source + CI verified; deployment blocked)

- User reported that the POS Deals “Add” action did not add deals to the cart and that the delivery fee/total still displayed “Not configured” even though delivery areas had been completed.
- Inspected the current POS source and connected browser. The POS was still rendering the Area / Mohalla as a free-text input, even though the authenticated `pos_delivery_context` endpoint and both backing Production reads returned HTTP 200. The Production rows are intact: Main branch, active Comsats University area at **Rs. 0**, and Not Listed / Other default at **Rs. 100**. User's intentional zero test fee remains unchanged.
- Updated `apps/flame-chick-pos/index.html`:
  - Replaced the free-text area input with a real select populated from the authenticated branch delivery configuration.
  - Shows the saved fee beside each area; explicitly includes the zero-fee Comsats row and the configured Not Listed / Other default.
  - Preserves the current area only when it still exists in the refreshed branch configuration; rejects stale cached configuration from a different branch.
  - Refreshes options after staff sign-in and on startup, and recalculates subtotal/delivery/total immediately on area selection.
  - Replaces the ambiguous “Not configured” placeholder with “Choose area” before selection or “Fee unavailable” for a stale/invalid selection. Takeaway and Dine-in show Rs. 0 delivery and subtotal-based total.
  - Delivery order validation and authoritative server-side fee calculation remain in place; the client still does not submit its own delivery fee as pricing authority.
  - Strengthened the Add Deal button's direct click handler, prevents default/bubbling, validates the deal price and selected component group quantities before cart insertion, and shows an explicit toast on errors rather than silently failing. Existing V3 deal IDs and cart/sync payload contract are retained.
- Added regression coverage in `tests/ops-source-hygiene.test.mjs` for fee-labelled branch options, zero/default fee handling, branch-cache mismatch, immediate recalculation and direct Add Deal action/error handling.
- Exact commits: POS source `75169652e6eb0b98623e85894f99cf5fe8dd8ab9`; tests `52e769a34c02ab00936771564bcb09bee7b4fe8d`.
- GitHub Actions POS and Rider Static Checks run **45435483767 PASSED** on exact test commit `52e769a34c02ab00936771564bcb09bee7b4fe8d`; job `static-checks` completed successfully, including the new regression tests and inline JavaScript parse. The earlier source-only run `45435438400` also passed.
- The automatic POS preview deploy workflow `45435438209` was skipped because its repository gate `FLAME_CHICK_POS_PREVIEW_DEPLOY_ENABLED` is not true. A direct Vercel preview deployment request against the known POS project was rejected with **403 Forbidden / not authorized**. No deployment was made and no alias was changed. Do not claim the fix is live yet.
- Next action: deploy this exact verified branch commit `52e769a34c02ab00936771564bcb09bee7b4fe8d` to the existing POS Vercel project as a **preview only**, using an authorized Vercel CLI/session or by having the repository's preview deployment gate explicitly enabled by an authorized project owner. Do not promote production or change `flamechicpos.vercel.app` until the preview browser test passes.
- After preview deployment, sign in to POS, select Deals, open Flame Duo (or another currently available deal), verify selectable options and Add Deal inserts the correct deal/price/components into cart, then verify delivery selector shows Comsats University — Rs. 0 and Not Listed / Other — Rs. 100. Select each option and verify total = subtotal + the selected fee. Test Takeaway/Dine-in show zero delivery. No Production order is required for these UI calculations; do not submit a live order just to verify the display.
- No Production migration, schema, delivery area, fee, order, payment, user, role, catalog publication or deployment alias was changed by this work.


## 2026-11-24 — POS deal cart error and Burger dropdown (source update; burger catalog mapping still required)

- User reported the preview Add Deal action fails with `contents is not defined`, and requested a selectable Burger dropdown so a deal with one Burger lets cashier choose a specific item from the Burger category.
- Root cause confirmed in `apps/flame-chick-pos/index.html`: the handler declared `const content = ...` but inserted `contents` into the cart object. Changed the declaration to `const contents = ...`, matching the existing cart schema.
- Added Burger-slot dropdown UI for a V3 deal component group named Burger when the published deal view supplies multiple canonical options. Dropdown choices use each published option's exact component-option ID, product ID, and product-variant ID. The selection updates the existing V3 component-group selection state; normal POS sync and server pricing validation remain authoritative. When repeat selection is disabled, already-selected burger options are disabled in other slots. Existing multi-unit groups render one selector per required/allowed slot.
- Added regression assertions in `tests/ops-source-hygiene.test.mjs` for the contents variable mismatch and dropdown option identity/sync wiring.
- Source commit: `ad5959d172d620d558d138b4779c86759685ac8f`; test commit: `1e896e1ff4127affaa81068a36e4e2252be144f4`.
- Existing Production catalog was inspected read-only. Chicken Burgers category currently contains active/available standalone products: OG Crunch (Rs. 599), The Injector (Rs. 649), Nashville Fire (Rs. 699). There is also a generic deal-only placeholder product named Burger (not standalone sellable). Existing published Flame Duo and Flame Feast burger groups reference this single placeholder option (Flame Duo group min/max 2; Flame Feast min/max 3); Flame Hour Burger group min/max 1. Other deals may also include one Burger.
- Critical limitation: the dropdown only appears when a deal's published V3 snapshot contains multiple active canonical options for its Burger group. Current Production published groups still contain only the placeholder Burger option. The Admin catalog editor currently only supports fixed groups with one option; its secured catalog command API and DB command already support multiple component options, but a dedicated reviewed Admin workflow to populate those option records and their INCLUDED variant mappings has not yet been implemented. Do not present a UI-only list of burgers as orderable: the server rejects component-option IDs not present in the immutable published catalog.
- Do NOT directly mutate Production tables or publish a new catalog automatically. Next work: implement an Admin/Owner-only draft workflow using the existing authenticated `catalog_deal_components_upsert` and `catalog_deal_variant_options_upsert` commands. For every active Burger group, add the real Chicken Burgers variants as INCLUDED options with zero surcharge, preserve group min/max/repeat limits and the existing deal base price, read back exact IDs/mappings, run catalog/admin/website/POS tests, then obtain explicit approval before catalog publication. The current Admin helper `buildFixedComponentGroups` assumes one option per group and must not be weakened; add a separate selectable-burger path with strict validation and read-back.
- The POS-only UI source change can be preview-deployed after the latest CI run passes, but real Burger dropdown choices cannot be tested end-to-end until the published catalog contains multiple options. The delivery area selector/fee changes are unchanged and should remain untouched.
- No Production DB writes, catalog publication, deal price changes, migrations, delivery fee changes, real orders, payments or deployment alias changes were made during this task.


---

## 2026-11-24 — Compact Burger selector preview checkpoint

User requested a compact burger selection UI for deals, shared between customer website and POS, with mobile-friendly layout. Implemented on work/production-source-audit:

- apps/flame-chick-website/js/catalog-v3-deal-configurator.js: Burger component groups with multiple published options render as a collapsed native disclosure row showing required burger count, selected count and selected names joined with +. Edit expands into one labeled dropdown per required slot (Burger 1, Burger 2, Burger 3, etc.). Each choice uses the exact published component option ID; existing setOptionQuantity, modifier validation, component group bounds and toPayload contract remain authoritative. Repeated choices are disabled when allowRepeatOption is false. Variant changes reset slot state.
- apps/flame-chick-website/index.html: compact summary/editor styling, responsive mobile single-column dropdown layout.
- apps/flame-chick-pos/index.html: same collapsed one-row summary + Edit disclosure, selected names joined with +, expanded dropdowns; keeps exact published option IDs and group constraints. Selection summary and expanded state are maintained across rerenders.
- tests/ops-source-hygiene.test.mjs: source regression checks for compact collapsed POS selector, website disclosure UI, slot choices, repeat rules, summary and responsive layout.
- Source commits: configurator d9d736a9b767d4a6f7c509c5476e85e7d7a5f91f; website styles 5a19eaac1b6534007448d2ba0e3374bb299bb687; POS cbb9af2644b919b0a7f7d485a35438c3bb1022d4; tests 6a7937e3f1636d526a8b41cccd61e6d87d4ebde5, regex correction 0e507a6ffae5a0cef41161c456f0eb36646840f8.
- No catalog draft or published catalog rows were changed; no Supabase migrations, Edge Function changes, Production aliases or application data changed.
- Preview attempts against exact source SHA 0e507a6ffae5a0cef41161c456f0eb36646840f8:
  - Website dpl_2HMDN4KGxfs9J1zC2xZcQSrF9uck, URL flame-chick-website-production-eosd8clzv-fahad-7455.vercel.app, state BLOCKED.
  - POS dpl_HPwmsmATstxP1ppBSdKc3MRvsru7, URL flame-chick-pos-production-4lak0tmfg-fahad-7455.vercel.app, state BLOCKED.
  - Both Vercel deployment details point to https://vercel.com/docs/deployments/troubleshoot-project-collaboration#team-configuration. This is a team configuration / collaboration gate, not a recorded app build failure. Do not retry unchanged or claim READY. User/team owner must resolve Vercel collaboration/team configuration before preview can be opened. No Vercel CLI fallback is available in this session.
- GitHub combined status for the attempted SHA returned no check statuses; the GitHub commit-run wrapper returns only PR-triggered runs and returned none. Do not claim GitHub CI passed. After resolving the Vercel block, rerun tests/catalog-v3-deal-configurator.test.mjs, tests/ops-source-hygiene.test.mjs, website static checks and POS/Rider static checks, then inspect preview on mobile and desktop and verify actual deal burger options are published. Existing published Burger groups still have one placeholder option; real multiple-choice options must be configured through secure Admin/Owner Catalog V3 draft commands and read back before customer/POS selections can use them. Never bypass V3 server validation or write Production catalog rows directly. Explicit user approval is still required before publishing catalog changes.


---

## 2026-11-25 — Burger choice editor save checkpoint (latest state)

Canonical continuation: `docs/handoffs/2026-11-25-burger-choice-editor-save-checkpoint.md`. This dated note is the authoritative detailed checkpoint for the November 25 Burger choice editor work.

- Current application source commit: `68dcbab806a511640f458bd1febdfb5e36b95b12`; Admin static checks run `45531200000` SUCCESS.
- Admin Preview deployment `dpl_F1u84RnNLBKBEiEeveRiXEedspUj` is READY. Stable branch preview alias: `https://flame-chick-admin-production-git-work-product-0d7cc4-fahad-7455.vercel.app/`. No production alias was changed.
- User saved the editor while it was actually open on **Flame Feast**, not the intended Flame Hour deal. Read-only DB and audit-log inspection confirm Flame Feast deal `90899197-8bf3-4b1e-af73-9c358b678def` was saved and reactivated at draft revision 96. Price remains Rs. 3,599; availability and other component groups were preserved.
- **Saved Burger configuration is incorrect:** required quantity 3 and repeat enabled, but group `max_units_per_option=1`; active choices are OG Crunch Regular, The Injector Regular, and **Nashville Regular** (the whole chicken broast product, not Nashville Fire burger). Each option mapping is `INCLUDED`/zero surcharge but has `max_quantity_per_deal=1`; desired limit for each is 3.
- Current draft revision **96**; published revision **92**. No publication occurred; customer Website/POS catalog snapshots remain unchanged.
- Immediate next task: investigate/fix Admin editor's deal identity/Edit handler, burger product filtering, `max_units_per_option` form value collection/submission, per-option mapping max quantities and strict read-back verification. Do not ask the user to save again until these are corrected and tested. Then deploy Preview only and perform one controlled correction, verifying read-only DB state after save.
- Detailed exact product IDs, variant IDs, deal IDs, target constraints for Flame Feast/Flame Duo/Flame Hour, audit revisions, safety boundaries and step-by-step next actions are in the dated handoff file linked above. Do not edit the separate `Flame Hour — The Injector + Cold Drink` deal.
- Continue all existing project boundaries: Free Supabase plan, no GST/tax, no direct catalog table writes or service-role bypass, no publication or production alias promotion without explicit user approval, preserve existing apps, and keep handoffs current.


---

## 2026-11-25 — Admin deal editor correction Preview

Canonical continuation: `docs/handoffs/2026-11-25-admin-deal-editor-correction-preview.md`. The source fix is committed at `dd6151e3bd86d9abd67cfce24b221dd4b5af3f8e`; Admin static checks run `45534384936` SUCCESS; Preview deployment `dpl_7kEfiQME3TzbV69QnA6Pj61nVKAt` is READY. No catalog data was written, and no catalog publication or production alias promotion occurred. See the dated handoff for findings, exact test status, preview URLs and the single controlled Flame Feast correction steps.


---

## 2026-11-25 — Burger selector clarification / placeholder exclusion

Latest source commit `3b1475a4879931ecb51618a90b8a57d18259a7f5`; Admin static checks SUCCESS (run `45534964386`); Website static checks SUCCESS (run `45534888577`). Latest Admin Preview is READY at https://flame-chick-admin-production-k6edsdg4y-fahad-7455.vercel.app/ (deployment `dpl_EJwtuE7r5XruzyjcXCCbEWJovm9m`). Burger slot dropdowns already each offer the full configured burger alternatives; repeat is controlled by the group/option caps. Admin now excludes the exact placeholder product name `Burger` from Burger group selectors without deleting or editing the underlying catalog product. See `docs/handoffs/2026-11-25-admin-deal-editor-correction-preview.md` for the precise inspection and controlled-save procedure. No catalog changes or publication performed.


## 2026-11-25 — Preview access troubleshooting

The one-off Preview host `flame-chick-admin-production-k6edsdg4y-fahad-7455.vercel.app` is not included in the Staff Admin function's exact CORS origin list, causing `Failed to fetch`. Vercel confirms the stable branch Preview alias `flame-chick-admin-production-git-work-product-0d7cc4-fahad-7455.vercel.app` points to the latest READY deployment commit `3b1475a4879931ecb51618a90b8a57d18259a7f5` and is already CORS-allowlisted. Use the stable alias only. Keep Vercel SSO and exact-origin CORS protection enabled. Detailed diagnosis and next step are in `docs/handoffs/2026-11-25-admin-deal-editor-correction-preview.md`.


## 2026-11-25 — Flame Duo selectable Burger placeholder UX

Latest source commit `e7f3e2bdb50e122371df743218446f099494ea51`; Admin static checks run `45536317355` SUCCESS; Admin Preview deployment `dpl_Bnph8psJFixeapqHjiEzXXtmMDLt` READY. Read-only inspection confirmed Flame Duo's only active Burger mapping points to the exact “Burger” deal-only placeholder (variant label “Included”), not an actual chicken burger. The Admin editor now displays a specific placeholder explanation, requires product/variant selection, populates variants after product choice and guides adding other burger alternatives. Latest Preview must be opened using the stable branch alias and hard-refreshed. No catalog changes were made; no save/publication. Detailed IDs and controlled setup steps are in the dated handoff.


## 2026-11-25 — Burger selector layout bug

Latest Admin source commit: `70d018de8483949d40c1951809696a231a1f873b`. The user supplied screenshot showed the Burger product and variant selectors squeezed into very narrow controls. Root cause: the choice row defined three grid columns while its inline helper-text `small` became an implicit grid item and expanded the third `auto` column. CSS now defines two equal-width selector columns, moves helper text and Remove button to full-width rows, and stacks all controls in one column at widths ≤800px. Regression test added to `tests/catalog-v3-admin.test.mjs`; Admin static checks run `45536813430` SUCCESS. Preview deployment `dpl_2aFHYwqA9i32NuC7j1yQ1ZB9Aevc` is READY, exact commit above, target Preview (`null`), alias unchanged. User should hard-refresh the stable branch Preview URL to load the corrected CSS. No catalog data saved or published. Full details in the dated handoff.


## 2026-11-25 — Category-driven Burger selector Preview and live draft audit

- Latest branch head: `work/production-source-audit`, commit `71e1de4dad57b09b3609437acc59634508aa22a4`.
- Latest Admin Preview deployment: `dpl_7kJeNYEsvX9xxgkp6xnzZZ2h5kAY`, READY, built from exact commit above, Vercel target `null` (Preview).
- Existing stable branch Preview alias `https://flame-chick-admin-production-git-work-product-0d7cc4-fahad-7455.vercel.app/` now resolves to this deployment. No production deployment/alias was changed.
- Admin, Website, POS/Rider and Edge Function source now implement category-driven Burger selection. Customer Burger slots present the placeholder text `Select a burger` and are populated from the active, available standalone product variants in the `Chicken Burgers` menu category; the deal-only product `Burger` / variant `Included` is an internal source anchor and never appears as a selectable product. Per-slot repeat policy and max-per-choice limits come from the anchor's deal-group/mapping. Category products resolve to their actual product and variant IDs; pricing remains INCLUDED with zero deal surcharge. Website/POS source tests cover this.
- Admin editor shows a `Customer burger choices` category-source panel for Burger groups. It intentionally no longer renders per-product `Remove choice` or `+ Add choice` controls inside Burger groups. To remove a burger from every category-driven deal selector, deactivate/unavailable the product or variant in the Chicken Burgers menu category. Manual non-Burger component choices still use individual choice rows; their Remove choice click path now reads the form with validation disabled before removing the row, so unrelated incomplete form fields cannot block removal.
- CI: Admin static checks SUCCESS at `3ed78d6d0f30de1e00dbda36c2a58f0bbab6b743`; POS/Rider static checks SUCCESS at same commit; Website static checks SUCCESS at `8e41d3357d63fc25c9fb0a0f2d22afe27a30e43a`; Edge Function static checks SUCCESS at `e6ed5ce59888e2b8912ed6fb0a1cd7e47992f074`; importer database QA SUCCESS on latest HEAD `71e1de4dad57b09b3609437acc59634508aa22a4`.
- Read-only production draft state is now revision `108`; latest published catalog is publication `2`, from draft revision `92`. No publish was performed in this session. Audit revisions 97–108 are all Admin-role catalog actions on Flame Feast only; do not infer more from the prior revision-96 checkpoint.
- Current Burger draft mappings (read-only):
  - Flame Duo: quantity 2, repeat enabled, cap 2; exactly one active anchor product `Burger`, variant `Included`, INCLUDED / zero surcharge. Already category-driven.
  - Flame Hour — Quarter Broast + Burger + Cold Drink: quantity 1, repeat disabled, cap null/1; exactly one active `Burger / Included` anchor, INCLUDED / zero surcharge. Already category-driven.
  - Flame Feast: quantity 3, repeat enabled, cap 3; price Rs. 3,599 and availability active. Still has three explicit product mappings (OG Crunch Regular, The Injector Regular, Nashville Fire Regular), all INCLUDED / zero surcharge. These are now the correct three real burger names, but the deal is not yet category-driven because it needs the single internal `Burger / Included` anchor row. A controlled save in the latest Admin Preview will convert this group to the anchor; keep Half Broast and 1L Drink unchanged.
  - Flame Hour — The Injector + Cold Drink remains its separate named-product group and must remain untouched.
- User's clarification: they do not want fixed product alternatives configured per deal. Every Burger slot must allow the customer to select any eligible burger from Chicken Burgers; required burger count + repeat/max cap are configured per deal. Do not instruct user to create OG Crunch / Injector / Nashville Fire option rows in each deal.
- Next step: user opens latest stable Admin Preview and edits Flame Feast. Verify the UI shows the `Customer burger choices` source panel for Chicken Burgers, Burger quantity 3, repeat enabled, max 3, price Rs. 3,599 and unchanged Half Broast / 1L Drink. Because Flame Feast's saved data still has three explicit rows, perform only one controlled save via authenticated Admin/Owner Catalog V3 command flow after these are visually confirmed, then verify read-only DB: one Burger anchor row, mapping INCLUDED/0 surcharge, quantity 3/repeat/cap 3, price 3599, and unrelated component rows unchanged. No publish.


## 2026-11-25 — Website and POS category-Burger previews deployed

- Website Preview: `dpl_41n22sQCEHKtRQ2KR1Rez4bR1kqf`, READY, target Preview; exact source commit `71e1de4dad57b09b3609437acc59634508aa22a4`. Existing branch Preview alias `https://flame-chick-website-production-git-work-produ-f251d5-fahad-7455.vercel.app/` verified mapped to this deployment.
- POS Preview: `dpl_8kVsz7UYvWbXZ1GfSVcASu4Z7mKR`, READY, target Preview; exact same source commit. Existing branch Preview alias `https://flame-chick-pos-production-git-work-productio-675169-fahad-7455.vercel.app/` verified mapped to this deployment.
- Admin Preview remains READY: `dpl_7kJeNYEsvX9xxgkp6xnzZZ2h5kAY`; stable alias maps to it.
- All three builds are Preview target (`target:null`); no production target, alias promotion, or catalog publication. Use team SSO when opening protected previews.
- User testing order: open latest Admin Preview and inspect Flame Feast's `Customer burger choices` category-source panel; then test Website deal slots show `Select a burger` and the Chicken Burgers list; test POS deal slots use the same category-backed choices. Actual customer selections/quotes/orders need end-to-end test orders only in a controlled rehearsal; do not create live restaurant orders.


## 2026-11-25 — POS category-driven delivery sync production hotfix

- Source branch: `work/production-source-audit`; current source commit at this stage: `aaa60949aa42f1ef43482fe2506d3af46095d40f`.
- Production blocker reported by user: local POS Delivery order `LOCAL-20261125062605-53b1248b`, Rs. 2,099, reached `needs_review` with 6 retries and server error `An option is not allowed or is duplicated in this component group.`
- Supabase Edge logs show Order API 400 responses at `2026-11-25T06:26:05.550Z`, `06:26:15.462Z`, `06:26:31.817Z`. The order had not been accepted by the cloud Order API. Read-only query of `public.orders` by that local ID returned no rows. Keep the original IndexedDB receipt and retry it; do not recreate the order.
- Root cause verified by fetching the deployed Edge Function bundle: live `flame-chick-order-api` v3 had stale `catalog-v3-deal-view.js` (22,369 bytes; missing `buildCategoryBurgerChoiceSet`). Repository source used by POS/Website had the category-driven helper (26,482 bytes). The browser sent actual Chicken Burgers product-variant IDs, while the stale server model allowlist only knew the internal placeholder option ID. Live `index.ts` and pricing module were byte-equivalent to repository; the deal-view bundle alone was stale.
- Production hotfix deployed through Supabase Edge Function deployment (no database/catalog writes): `flame-chick-order-api` version `4`, status ACTIVE, deployed function checksum `6896c4d5c9f831a07ca8e5f693bef0a2ae04bd89597bd0c54cdffb121dfa3acb`. Re-fetched deployed function after rollout and confirmed deployed `catalog-v3-deal-view.js` length 26,482 and contains `buildCategoryBurgerChoiceSet`.
- Function deployment bundle is from source files at branch commit `aaa60949aa42f1ef43482fe2506d3af46095d40f` and includes `index.ts`, `catalog-v3.js`, `catalog-v3-deal-view.js`, `flame-chick-order-pricing.mjs`, `website-order-quote-token.mjs`. `verify_jwt=false` preserved; the function performs its own API-key + Supabase Auth staff verification, and function name/URL unchanged.
- Added Deno integration test in `supabase/functions/flame-chick-order-api/index_test.ts`: actual Order API route with synthetic Supabase responses tests POS Delivery using three different category-selected burgers and repeated same burger three times. It verifies server-calculated fixed deal base price + configured delivery fee and normalized Burger component snapshots at zero surcharge. This test writes only to a fake RPC in the harness.
- GitHub Edge Function workflow run `45561951036`: SUCCESS. `deno check`, all three Deno route tests (3/3), Node static/pricing/contract/token/bundle suite (49/49) passed. Admin static workflow on this commit also SUCCESS; prior POS/Rider static suite was SUCCESS at `3ed78d6d0f30de1e00dbda36c2a58f0bbab6b743`.
- Read-only staff check for authenticated POS actor `327528e6-ea13-4f18-bd44-f4a8c7ce636a` confirms active global `admin` role (branch_id null). One active Main branch exists; branch context correctly maps global Admin to its sole branch. Existing role projection allows `owner/admin/manager/cashier` for POS order creation/sync and board operations. No cashier/manager role was created in this stage.
- Read-only delivery configuration: Main branch active, timezone `Asia/Karachi`, one active delivery area, Not Listed default fee Rs. 100. No delivery-area settings changed.
- No order was inserted/repaired by this hotfix. No SQL migrations, schema, catalog draft/published data, delivery fee, rider assignment, payments, Vercel aliases/deployments, catalog publication or live operations changed.
- Immediate user action: in the existing POS session open System & Data → Local POS Orders and use `Retry Production sync` once for `LOCAL-20261125062605-53b1248b`. Expected result is a single server order and appearance in the shared Online Orders board with POS source badge. Do not create a replacement order. After the user reports the outcome, verify the order and its delivery task using read-only queries.
- POS readiness is **not yet approved for live operations**. Remaining gate: user-confirmed single retry; verify the resulting POS delivery order appears in Online Orders, then controlled rehearsal of accept → preparing → ready → rider offer/accept → pickup/out-for-delivery → delivered → cashier collects outstanding balance, including cancellation/rejection restrictions and audit actor. Do not record real payments or invite staff without user authorization. Only Admin is active at present; future Owner, Manager and Cashier roles must be assigned through Staff Admin authenticated workflow.
- Vercel POS Preview from prior stage remains `dpl_8kVsz7UYvWbXZ1GfSVcASu4Z7mKR` (READY, Preview target, commit `71e1de4dad57b09b3609437acc59634508aa22a4`) at existing branch Preview alias `https://flame-chick-pos-production-git-work-productio-675169-fahad-7455.vercel.app/`. No new POS app build or production alias promotion was performed in this hotfix. Keep the Preview alias and existing production aliases unchanged.


## 2026-11-25 — POS History, Delivery-only Online Orders, and Payment Collection checkpoint

Detailed latest checkpoint: `docs/handoffs/2026-11-25-pos-history-delivery-payment-checkpoint.md`.

- Current source commit before this handoff pointer: `1528dc38f3c9acc80285b9430cea51a44ba87241` on `work/production-source-audit`.
- Fixed the strict-mode History `ReferenceError` by declaring `historyActiveTab`, `historyLoading`, and `historyServerRows`; regression assertions were added. Fix commit `91f34d362661733f141a44128b46fc1e63a9a05c`; test commit `1528dc38f3c9acc80285b9430cea51a44ba87241`.
- Aligned the live Order API with the POS Delivery-only filter. API v5 is ACTIVE; all five deployed function files are byte-for-byte identical to the source files at the test commit. It now parses and applies the `fulfillment_type` query filter server-side.
- Existing POS Preview deployment `dpl_EUrXHvN1y5dHr9sfodsA9LQk4Keo` is READY (Preview target `null`) at `https://flame-chick-pos-production-k6odt27ve-fahad-7455.vercel.app/`, built from exact commit `1528dc38f3c9acc80285b9430cea51a44ba87241`. Preview HTML returned HTTP 200 and contains the fixed History page/state and Delivery-only filter.
- Payment UI offers COD, Card and Online/bank transfer for full-balance staff collection after Delivery status Delivered. This is manual/staff-recorded collection, not a card gateway or automated bank verification.
- No GitHub Actions success status was returned for this new checkpoint; the new regression test is committed but not claimed as run. Signed-in interactive click verification remains with the user.
- No Production aliases, catalogue publication, database/schema/order/payment records, staff, delivery settings or Realtime changes occurred. The only live change was Order API function deployment v5. Production remains pre-launch; see detailed handoff for next verification and release gates.

---

## Latest checkpoint — QZ Tray / iTech 900UL printer (2026-11-25)

Focused details: `docs/handoffs/2026-11-25-rider-access-admin-main-branch-fix.md`.

QZ Tray source integration is staged on `work/production-source-audit`: public certificate chain, server-side staff-authenticated SHA-512 signing endpoint, Windows printer discovery, opt-in direct receipt printing and browser fallback. User's iTech 900UL 80 mm is installed in Windows as `Generic / Text Only`; both USB and LAN are plugged in but active Windows port is unknown. The implementation discovers the installed queue rather than assuming the connection type. Kitchen remains disabled; no cutter command is sent.

The leaf certificate key pair and root chain were verified. Sensitive `QZ_SIGNING_PRIVATE_KEY` exists only in Vercel Preview environment scoped to this working branch; no private key is in GitHub or the restaurant package.

**Release blocker:** Vercel Preview deployment creation returned HTTP 402 `api-deployments-free-per-day` (daily API deployment quota exceeded; retry after 24 hours). No Preview deployment was created; the new code has not been runtime-tested. Production deployment/domain aliases remain unchanged. Do not install/trust the certificate or enable direct printing on the restaurant PC until a Preview is deployed and the signer handshake passes. After that, physically test Generic / Text Only and ask user to confirm output before any Production release. Flame Chick remains pre-launch.


---

## 2026-11-25 — Alternate Vercel POS Preview deployment path

- Context: the connected Vercel Hobby team `befahad1234-7050` uses GitHub login namespace `befahad1234-cmyk`. The Flame Chick source repository `itsfahadahmed1234-creator/flame-chick-platform` is owned by a different personal GitHub account; the Vercel-connected identity is only a collaborator. Native Vercel Import Git Repository does not expose the Flame Chick repository under this ownership/connection arrangement. Do not disconnect HFP's existing GitHub connection.
- Existing Vercel team: `team_lrFy9ILYEz9umsBy98GCyQjI` (Hobby / Free).
- Isolated Preview project created in this team: `flamechickpos`, project ID `prj_Ce8GbSsG5VZApCyEVCh9zC0qfeRv`, root intended as `apps/flame-chick-pos`. It currently has no deployment and no custom domains. Deployment protection shows SSO enabled; do not weaken it. Do not add `flamechickpos.vercel.app` or any production aliases here.
- User created a Vercel access token in the `befahad...` account and confirmed adding it as the GitHub repository Actions secret `VERCEL_TOKEN`. Never retrieve, print, store or commit its value. Token scope/validity has not been independently read.
- Preview workflow `.github/workflows/deploy-flame-chick-pos-preview.yml` on `work/production-source-audit` is configured for manual dispatch and pushes affecting POS source/workflow. It runs only on that branch and requires repository variable `FLAME_CHICK_POS_PREVIEW_DEPLOY_ENABLED == 'true'`. It writes a temporary `.vercel/project.json` pinned to the Preview project ID/team ID, runs Vercel CLI `65.17.0` with explicit `--target=preview`, and does not attach aliases or promote Production.
- Workflow code corrections committed:
  - `457e338837b8a11e5ca03e4c1d15f4de9976dc10` — point at new team/project, manual dispatch, correct paths.
  - `850a8719503aa64d85c1a1eebb66268008f8e4c8` — fix shell escaping in Preview URL parsing.
  - `b291816e183794a23f686ea6bef1635cc82f2809` — remove conflicting GitHub Environment secret scope and explicitly write the intended project link at run time.
- Current status: workflow remains fail-closed because repository variable has not yet been enabled. No GitHub Actions run was triggered; no Vercel deployment, domain assignment, production alias change, production migration, Supabase mutation or real order occurred in this setup stage.
- Next step: in repository Settings → Secrets and variables → Actions → Variables, create repository variable `FLAME_CHICK_POS_PREVIEW_DEPLOY_ENABLED` with value `true`. Then use Actions → Deploy Flame Chick POS Preview → Run workflow, selecting `work/production-source-audit`. Verify the job's Vercel target is Preview and record the generated Preview URL/commit. If the run fails, inspect build logs before any retries.
- Preserve all production boundaries: no main/master merge; no production target or alias; no custom domain change; no service-role secrets in client; no Production Supabase writes/test orders; GST deferred; Free plans only unless explicitly approved.


---

## 2026-11-25 — Vercel isolated Preview bootstrap blocker

- The new `flamechickpos` project in the current Hobby team is isolated, with no deployments and no custom domains. SSO protection is enabled. Vercel API read confirms no deployment records for this project.
- GitHub Actions can access the private repository and the Vercel CLI token is accepted through the workflow's non-secret-presence check. Both runs reached the Vercel CLI deployment command; there are no successful deployments.
- Run `45659445956` exposed and fixed the monorepo path issue: the Vercel project root is `apps/flame-chick-pos`, so CLI now runs from the repository root, with `.vercel/project.json` pinned to the isolated project.
- Corrected run `45659658008` then reached Vercel and returned: `Can't create a Preview deployment. This project has no deployments yet, and a project's first deployment is assigned to Production. To deploy to Production, retry with --prod. Later deployments can use --environment preview.`
- Do NOT change the command to `--prod` without explicit user approval. User's current request is Preview only; a Production-targeted bootstrap would exceed that scope, even though this is an isolated project with no custom domain.
- Workflow `.github/workflows/deploy-flame-chick-pos-preview.yml` was therefore changed to manual dispatch only and now also requires repository variable `FLAME_CHICK_POS_PREVIEW_PROJECT_READY=true` in addition to existing `FLAME_CHICK_POS_PREVIEW_DEPLOY_ENABLED=true`. This prevents routine POS pushes and manual runs from repeatedly attempting a Preview that Vercel refuses.
- Existing user-created repository secret `VERCEL_TOKEN` and deploy-enable variable are preserved. Do not expose, rotate or re-create token without reason. No Vercel deployment, domain assignment, production alias, Supabase mutation or test order was created.
- Current safe paths: continue coding/committing and run GitHub static/test workflows; once the old Vercel team's daily quota is restored, use its already-established Flame Chick project for Preview; or ask the user to explicitly authorize a single isolated Production bootstrap deployment (SSO-protected, no custom domain, no production alias), after explaining it is technically Production. Alternative hosting requires a separate provider account/credentials and explicit preview URL decision.


---

## 2026-11-25 — Temporary isolated POS Production bootstrap approval

- User approved one temporary first deployment to Production on the isolated Vercel project only, solely because Vercel does not allow a first deployment on a project to target Preview. This approval does NOT authorize deployment to the existing live POS project, moving its aliases, or connecting production restaurant domains.
- Isolated Vercel team: `team_lrFy9ILYEz9umsBy98GCyQjI` (Hobby / Free); project `flamechickpos`, ID `prj_Ce8GbSsG5VZApCyEVCh9zC0qfeRv`; root directory `apps/flame-chick-pos`; Node.js set to 22.x.
- Verified project has SSO protection enabled (`all_except_custom_domains`) and exactly one verified Vercel system domain, `flamechickpos.vercel.app`; no custom domains / existing live Flame Chick aliases were assigned. Existing live POS domain `flamechicpos.vercel.app` is a distinct hostname and must not be added or reassigned.
- Added exact QZ signing CORS origin `https://flamechickpos.vercel.app` in `apps/flame-chick-pos/api/qz/sign.js` (commit `e5b6afcbb70c0bb314ce910dc2c7d6afafef0849`). QZ private signer key is not configured on this new project; direct QZ printing will return not-configured until a fresh, matching private key/certificate setup is completed. Do not reuse/decrypt old-team secrets.
- One-time workflow created: `.github/workflows/bootstrap-flame-chick-pos-isolated-production.yml`. GitHub's `workflow_dispatch` only works when the workflow file exists on default branch `main`; we are not modifying `main`. It is therefore restricted to a push on `work/production-source-audit` that changes only this workflow file, and the job is skipped unless repo variable `FLAME_CHICK_POS_TEMP_BOOTSTRAP_ENABLED=true`. After the user creates that variable, the agent makes one small workflow-file commit to trigger the one-time `vercel deploy --yes --prod` from the repository root. It uses repo secret `VERCEL_TOKEN` and hard-coded isolated team/project IDs. After successful deployment, the user must set the one-time variable to `false`, then enable Preview using `FLAME_CHICK_POS_PREVIEW_PROJECT_READY=true`. Workflow file commits: `4d8682c80a0e5ecb362ee533f008668fbd7df9bb`, `1ebcda50d2c452d658330e1844f1d25ff3f763ec`, and trigger-gate commit `99a9f8e0ce216c2d3d7caa9f07fd89b5a8d54084`.
- Existing Preview workflow `.github/workflows/deploy-flame-chick-pos-preview.yml` remains Preview-only and now is manual-only, gated by repository variables `FLAME_CHICK_POS_PREVIEW_DEPLOY_ENABLED=true` and `FLAME_CHICK_POS_PREVIEW_PROJECT_READY=true`. Do not set PROJECT_READY until the one-time bootstrap has succeeded and the isolated project's first deployment can be read back as READY.
- This workflow has NOT yet been run. No new Vercel deployment or domain alias change has occurred in this stage. The user must manually open GitHub Actions → `Bootstrap Temporary Isolated Flame Chick POS Deployment`, select branch `work/production-source-audit`, enter the exact confirmation phrase, and run it. Then verify Vercel shows a READY Production deployment on this isolated project before enabling Preview workflow.
- No HFP project, existing live POS domain/deployment, Supabase configuration/data, or restaurant orders were changed.


## POS sync/payment repair — CI and Preview state (2026-11-27)

Latest source fix commit: `76b1b7980b36f5c8e6ee0d0729c1a5ac0cb36e72`. POS/Rider CI run `45931459757` passed. One READY Vercel Preview is available at https://flame-chick-pos-development-br2jk4hll-faha-d.vercel.app (deployment `dpl_Hi7thZMHjsPhfr4pjpaka3btfwMz`), built from that exact SHA. The original Ignored Build Step was restored to `exit 0`.

Production is unchanged: `flamechick-pos.vercel.app` still aliases READY deployment `dpl_6VuqJfbd89a7f1V6TTV6L6n2CEjP`, SHA `f6ce0ea49aeb165fec382280dcc3f90c4747a706`. No Supabase production rows, migrations or Edge Functions were mutated/deployed.

The Preview has a separate browser origin and separate IndexedDB; it cannot see pending local queue records from the Production hostname. Do not recreate the reported orders to copy them. Recovery of the two local orders on the originating browser requires the reviewed fix to be released to Production under a separate explicit approval.


## Dine-in revision/content repair — pending CI and Preview

Production FC-261127-0007, correlated with the user's PKR 5,346 local check, remains PKR 4,647 on Table 3, `new/unpaid`, revision 1, with no payment ledger entry. The POS reused revision 1 after local cart content changed.

Working-branch repair fingerprints accepted content, compares older orders against Production read-only, bumps revisions for changed editable checks, preserves revision/catalog for unchanged served payment-only closes, and blocks item edits after server advancement. Receipt success now requires synced + paid + completed. CI/Preview pending; Production untouched.


## Dine-in payment revision fix — CI and Preview ready (2026-11-27)

Working branch `work/production-source-audit` final source/test commit: `72ef877cc9c5956b15395bc7f65234db8d2f7d51`. POS/Rider Static Checks run `45936014733` passed. One READY Vercel Preview is available at https://flame-chick-pos-development-xvmiukqrq-faha-d.vercel.app (deployment `dpl_HTgEAgGjMPBnZkzthV5hLcXDUKAo`), built from that exact SHA. The project Ignored Build Step was restored to `exit 0`.

Production remains unchanged: `flamechick-pos.vercel.app` still routes to READY deployment `dpl_6VuqJfbd89a7f1V6TTV6L6n2CEjP` on SHA `f6ce0ea49aeb165fec382280dcc3f90c4747a706`. No database rows, migrations, Edge Functions or aliases were changed.

Important: the Preview browser origin has a separate IndexedDB, but the app uses the shared Production Supabase backend. Do not create QA customer orders or payments from Preview. A safe end-to-end transaction rehearsal needs an approved isolated test backend or separately approved Production test plan. FC-261127-0007 remains `new/unpaid` for PKR 4,647 with no payment; the user's local PKR 5,346 pending order is still only in the original Production browser's IndexedDB and must not be recreated.


## Dine-in incremental Save Table and final payment lifecycle — verified in automated QA (2026-11-27)

Confirmed intended workflow: a cashier may repeatedly open the same Dine-in table, add items and Save Table. Each save updates the same check (stable local/server order identity, next content revision) and leaves it open/unpaid. The final Complete Payment step attaches an idempotent payment request to the latest accepted revision; only a confirmed paid/completed response releases the table.

A full lifecycle regression was added to `tests/ops-source-hygiene.test.mjs`: three Save Table rounds → revisions 1, 2, 3 → one retained check and occupied table → payment on revision 3 → completed/paid → one payment ledger record → queue drained/table released → finalization replay does not duplicate payment. GitHub Actions POS/Rider Static Checks run `45938023376`, job `140305632811`: 86 passed, 0 failed.

Preview: `https://flame-chick-pos-development-keghy8uq6-faha-d.vercel.app`, deployment `dpl_TSCPgDhiZm4pokMgWB2RRd5cv2Ru`, READY, branch `work/production-source-audit`, source `e385d3246276847395330cb064e3471072b62cff`. This Preview contains the latest Dine-in checkout source repair; the latest change was QA-only. Vercel's original Ignored Build Step has been restored to `exit 0`.

No Production deployment, DB changes, migrations, Edge Function changes, alias switch, or order/payment writes were made. Simulated lifecycle QA does not replace safe end-to-end transaction rehearsal with an isolated test backend.



## History paging, Delivery payment preference and log-load reduction — implementation in progress (2026-11-27)

- The strict-mode History failure was the undeclared `HISTORY_LIST_LIMIT`. The POS now uses a fixed `HISTORY_PAGE_SIZE = 15`; each tab fetches its own first page only. Summary rows omit item/modifier/component/delivery-task nesting. The API uses branch/source/cancelled filters, keyset cursor `(created_at,id)`, no OFFSET and no COUNT. A **Load 15 more orders** action fetches the next server page only when requested. The search placeholder states that it searches loaded rows. Full order details are fetched by order ID only when a row is opened. Existing local IndexedDB merge and legacy duplicate matching have been retained.
- Manual Delivery's chosen COD/Cash/Card/Online is recorded as a proposed preference, not a collection. Server-normalized POS rows now expose `ProposedPaymentMethod`; unpaid cards and receipts say payment is not collected and display the preference separately. The actual summary and payment ledger remain reserved for confirmed Cashier collections.
- Log-load source changes use the private staff-context projection, 15-second warm-isolate cache, and coalesced branch expiry sweep. Auth user validation still occurs for every request; the rider offer expiry deadline and Realtime fallback schedule are unchanged.
- A control-flow error in the Order API context cache was caught during review and repaired in commit `43cf1b579801b8395aad7ab103e2a7780a3c4d18`. The cache now stores a constructed `StaffContext` before returning it.
- These changes remain source-only. No migration has been applied, no Edge Function deployed, no Production order/payment created, and no Vercel Production deployment performed. Do not use the current Production backend to functionally test Preview until the migration and both Edge Functions are separately approved and deployed.


## Flame Chick POS — Cloudflare live verification and next UI task (2026-11-27)

**Current hosting state**
- POS login was successfully tested by the user on the Cloudflare-hosted POS.
- User confirmed a takeaway receipt print request reached the printer. The print popup did not close automatically after the print request and required the user to click its X; this is the next UI fix.
- POS Worker: `flamechickpos`; live URL: https://flamechickpos.itsfahadahmed1234.workers.dev.
- Active Cloudflare Worker version: **6**, version ID `a3999f9d-65fc-48a3-9f89-0c26ac45c940`, 100% traffic. QZ signer isolate-cache source commit: `136c8fe8a5dcaa9d47968b6b6e4e663f2a874914`. Successful exact-source push build: `5e6997c3-fad4-4c1d-b6f7-d9addfcc36ea` (version 5); subsequent successful manual build: `18002a21-c249-4f2d-a5a2-a0fb309d48f6` (version 6).
- The QZ signing private key remains stored as Cloudflare Worker secret `QZ_SIGNING_PRIVATE_KEY`; it was not exposed, read or rotated.
- Keep the existing Vercel POS URL as fallback. No DNS or alias cutover is authorized.

**QZ signer CPU measurements**
- From 19 complete user-supplied Cloudflare invocation log entries for `POST /api/qz/sign` after version 6 became active: average displayed CPU time approximately **2.42 ms**, median **2 ms**, maximum **7 ms**; no complete sample exceeded the 10 ms Workers Free allowance. A separate 16-row batch averaged approximately **2.06 ms**, maximum **4 ms**. A truncated final row was excluded.
- These are encouraging sample observations, not a guaranteed maximum or a full distribution. Wall time was materially higher (approximately 117 ms–1.09 s in the supplied rows) because it includes elapsed network/service waiting and is not equivalent to CPU time. Continue watching CPU, especially after isolate restarts; no further signer optimization is presently justified by the sample.
- User's successful physical receipt print confirms the existing QZ request reached the printer. It does not mean the print popup lifecycle is correct; automatic close after successful printing remains a defect.

**Next task — Manual Delivery and receipt popup UX**
- Work on the existing POS source in `itsfahadahmed1234-creator/flame-chick-platform`, branch `work/production-source-audit`, app root `apps/flame-chick-pos`. Read the current source and all relevant handoffs/tests before editing.
- Manual Delivery's **Place Order** button currently has no circular loading animation when clicked and allows a risk of rapid double-click submission. Fix by showing loading while the existing async order creation is pending, disabling the control immediately, and guarding the handler against re-entrant/rapid duplicate calls. Preserve current order/idempotency/payment preference and validation behavior; restore the control on failure.
- The receipt print popup successfully sends the print request, but stays open after success. Close it automatically only when the existing QZ print operation reports successful completion. On failure/cancellation keep it open and display error feedback. Guard against repeated print clicks while a print is pending. Do not change receipt contents, QZ crypto contract or printer route.
- Create a separate feature branch from the latest `work/production-source-audit` commit before changing POS source. This production branch is configured in Cloudflare Workers Builds with path filtering on `apps/flame-chick-pos/**`; pushing POS source changes to it can immediately deploy to the live Worker. Do not push source changes to the production branch until reviewed, focused tests pass, and the user explicitly approves release.
- Add mocked regression tests for one-submit-only under rapid clicks, loading/disabled/recovery behavior, popup auto-close on successful print, popup remaining open on failure, and one print dispatch per in-flight attempt.
- Do not create additional real Production orders/payments or send more physical print jobs during QA. Use mocked/synthetic tests; do not clear local IndexedDB/browser storage. No Supabase, Website, Admin, Rider, Vercel, DNS, or unrelated Cloudflare resource changes.
- Do not deploy during development. Report files changed and test results first; deploy only after explicit release approval.

See `docs/handoffs/2026-11-27-cloudflare-pos-hosting-continuation.md` for the detailed current continuation instructions and historical deployment record.


## Ongoing project minutes and continuity archive

- Keep a dated, chronological project-minutes log for this long-running Flame Chick project. At the end of every work session, record the date/time (Asia/Karachi), task, decisions, files/commits changed, tests and results, deployments/versions if any, unresolved issues, and the exact next step.
- Keep the readable source-of-truth in the repository under `docs/handoffs/` and update `PROJECT_HANDOFF.md` with a short current-status pointer.
- The user also requests a Cloudflare-side archive. At the start of the next task, inspect whether an appropriate **private** Cloudflare storage resource already exists. If none exists, evaluate a private R2 bucket for the minutes archive and confirm its current free allowance/cost implications before provisioning. Do not incur charges or enable a paid plan/add-on without the user's explicit approval.
- Never put internal project minutes, credentials, personal/customer data, or private operational notes in `apps/flame-chick-pos/dist`, Workers Static Assets, a public URL, or the POS Worker's public response. Do not bind the minutes archive to the live POS Worker or alter its runtime for note storage.
- Keep backups synchronized: add/update the Markdown minutes in GitHub and, once a private Cloudflare destination is safely available, copy the same version there. Record the Cloudflare bucket/object path and last-sync timestamp in the handoff. Do not claim the Cloudflare copy exists until it has been verified by reading it back.


---

## CURRENT CONTINUATION — POS receipt confirmation and Manager Flame Hour production release (2026-12-03)

See `docs/handoffs/2026-12-03-pos-receipt-manager-integration.md` for the detailed implementation, verification and release record. PR [#29](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/29) was squash-merged into `release/pos-rider-delivery-optimization-2026-11-28` as `b4f0e92e1de95aa60639bf5b69e352942246958d`. The existing POS Worker is now deployed as **v19**, version ID `cbc4ec87-650e-4d56-acfe-6c1517340dab`, with **100% production traffic**. Deployment ID: `5be0741c-46b1-4ce3-9cb9-a524d863ea1d`. Production POS URL remains https://flamechickpos.itsfahadahmed1234.workers.dev.

The receipt-confirmation and Manager Flame Hour changes passed their POS/Edge checks and the production Worker deployment workflow. Rider, order API and website deployments were not changed. No Production orders/payments, migrations or database writes were created. The prohibition on Supabase log queries and all log facilities remains absolute. Physical printer acceptance of the new receipt-confirmation flow is still outstanding.


## COMPLETED TWEAK — POS favicon 404 (2026-12-05)

The previously deferred favicon fix was included in POS release PR #43 and deployed in Worker v20 on 2026-12-05. The POS now declares `/assets/flame-chick-receipt-mark.svg` as its browser favicon. It was bundled with the POS logo-tab and Storage image refresh instead of a separate cosmetic deployment.

Detailed record: `docs/handoffs/2026-12-05-pos-brand-media-refresh.md`.


## CURRENT PRODUCTION POS — branding and Storage image refresh (2026-12-05)

PR [#43](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/43) was squash-merged to `release/pos-rider-delivery-optimization-2026-11-28` as `803f514eeb330b21cdac1f7f5dabc4ae38889c8f`. The dedicated POS Cloudflare production release succeeded.

- Live POS Worker: **v20**, version ID `439c9009-2e02-422f-9e0f-f0c9a3a0f40e`
- Deployment ID: `24021c71-cfa0-474f-bf9b-aae6d647ce2e`
- Traffic: **100%** to v20
- POS URL: https://flamechickpos.itsfahadahmed1234.workers.dev
- GitHub `main` remains unchanged at `1036954de8dc9e1ed696069187bd350ffda4968a`

The release adds the Flame Chick mark to the POS Orders tab, explicit favicon, a shared safe Storage image URL resolver for product/deal/deal-choice cards, and a background published-catalog version refresh when a local catalog is already cached or when the browser reconnects. The `flame-chick-media` bucket remains public with no visibility/policy changes. Existing ASSETS and QZ_SIGNING_PRIVATE_KEY bindings remain present; the secret was not read or changed. All five dedicated POS/Rider release regression workflows passed. A separate preview build for the different `flame-chick-platform` Worker failed; it was not the live POS deployment and did not block the dedicated release.

Detailed record: `docs/handoffs/2026-12-05-pos-brand-media-refresh.md`. The user's already-open POS browser tab predates the deployment and needs a hard refresh (`Ctrl+Shift+R`) before visual acceptance. After refresh, verify the tab mark/favicon and product/deal imagery on the live POS. No test order is needed. Keep GitHub `main` untouched; Supabase logs and Log Ingestion remain absolutely prohibited.

## CURRENT POS PRODUCTION — V3 product-schedule catalog compatibility fix (2026-12-05)

PR [#45](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/45) has been squash-merged into `release/pos-rider-delivery-optimization-2026-11-28` as `b454aff5ad31ad64fe18f7ec23ccc44332520d63`. It fixes the V3 schema rejection of the published `productScheduleAssignments` collection that blocked the POS published-catalog refresh. The canonical V3 contract and matching POS / Order API copies now validate this collection strictly; regression tests cover row structure, references, duplicate scopes, timezone scope and POS adaptation.

The POS CI passed (full POS tests, build, Wrangler dry-run): [run 47543882827](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47543882827). The production release workflow also passed all stages: [run 47544621392](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47544621392).

**Live POS Worker v21**
- Version ID: `9739548b-6490-47b1-9e4a-467e5bb3e263`
- Deployment ID: `68cf1184-5c3a-4851-b4e3-6ed99168d20a`
- Traffic: **100% to v21**
- POS URL: https://flamechickpos.itsfahadahmed1234.workers.dev
- Compatibility date `2026-11-27`, usage model `standard`, and existing `ASSETS` / `QZ_SIGNING_PRIVATE_KEY` bindings remain unchanged. QZ secret value was not read or altered.
- GitHub `main` remains unchanged at `1036954de8dc9e1ed696069187bd350ffda4968a`.

No database migrations or writes, Storage changes, order/payment/rider changes, Vercel releases, or paid upgrades were performed. Supabase log queries and all other log facilities were not used.

Detailed record: `docs/handoffs/2026-12-05-pos-product-schedule-catalog-fix.md`. The user's already-open browser tab predates v21; hard-refresh the live POS (`Ctrl+Shift+R`) and verify that publication #47 refreshes and its 20 published product images load. Five products have no published image and will retain the existing placeholder. No test order is required.


## CURRENT PRODUCTION POS — productKind V3 catalog compatibility fix (2026-12-05)

The further product-row schema mismatch was corrected in PR [#46](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/46), squash-merged to `release/pos-rider-delivery-optimization-2026-11-28` as `b386143736a007c9959365ab13806742e0dbd6ac`. The strict V3 contract now requires `productKind` and validates the exact 10-value enum enforced by the live database. The POS, Website and Order API contract copies remain byte-identical. Tests cover all allowed values and missing/unsupported values.

CI and deployment:
- PR POS CI [47545821963](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47545821963): passed.
- Post-merge POS CI [47546437895](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47546437895): passed full POS regression suite, asset build and Wrangler dry-run.
- POS production release [47546437808](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47546437808): all stages passed.

**Live POS Worker v22**
- Version ID: `1c6bd9ed-80b4-4f5e-8edf-11bd3c379a0b`
- Deployment ID: `f79aa7ee-4534-4f59-b28f-a143c00e1386`
- Traffic: **100% to v22**
- POS URL: https://flamechickpos.itsfahadahmed1234.workers.dev
- Compatibility date `2026-11-27`, usage model `standard`, and existing `ASSETS` / `QZ_SIGNING_PRIVATE_KEY` bindings are intact. The QZ signing secret value was not read or changed.
- GitHub `main` remains untouched.

Read-only checks confirmed the published catalog #47 uses the expected keys and the image URL responds with HTTP 200 / `image/png`. No database writes, Storage changes, production orders/payments/rider changes, Vercel deployments, or paid upgrades were performed. Supabase log and Log Ingestion facilities were not touched.

**Remaining browser acceptance:** hard-refresh the live POS (`Ctrl+Shift+R`), verify the cache updates to publication #47 (`sha256:e35572...`) and the 20 published product images appear. Five products have no published image and retain the existing placeholder. No test order is needed.

Detailed record: `docs/handoffs/2026-12-05-pos-product-kind-catalog-compatibility.md`.


## POS SESSION, FLAME HOUR AND DINE-IN CHECKOUT CORRECTION — PRODUCTION RELEASE — 2026-12-08

- **Correct release baseline:** `release/pos-rider-delivery-optimization-2026-11-28`, the isolated POS release line that produced live Worker v22. Do not use stale `cloudflare/rider-production`, rejected v23, or v24 as the baseline. User confirmed v23/v24 were the build rolled back the previous night.
- The source line already contains Flame Hour Manager/Cashier/Admin/Owner override UI from merged PRs #21 and #29. The deployed Order API v20 already contains schedule-override validation/audit logic (`OUTSIDE_DEAL_HOURS`, `posScheduleOverride`, `staffPosRole`). The earlier omission was caused by building assets from the wrong, stale Cloudflare source branch; no new database rule is required for this feature.
- Ported PR #52's staff-session reliability implementation onto the correct release branch without replacing the rest of the POS HTML. It preserves tab-scoped `sessionStorage`, proactive access/refresh token rotation, one refresh in-flight, Realtime auth update, focus/pageshow/visibility/online resume, transient Auth error preservation, one retry only after explicit pre-write `STAFF_AUTH_REQUIRED`, and all four POS roles.
- Also ported the early credential-query guard, explicit POST login form method and native-submit cancellation. The browser address bar/history removes old `email` and `password` query parameters while preserving unrelated parameters and the hash.
- Dine-in correction: after the local payment/order queue write, POS attempts the idempotent unified POS sync and waits for Production to confirm `status=completed`, `payment_status=paid`, and zero balance before releasing the local open table. Thermal/browser printing is now attempted only after server confirmation. A printer failure leaves the already-paid/closed check committed and allows a print retry from history; a failed/unavailable sync keeps the table open and payment safely queued for retry.
- Stable payment request ID is retained from the existing `pendingPayment` contract on retry; no second payment entry should be created after an ambiguous response.
- Regression tests added: `tests/pos-session-refresh.test.mjs` and `tests/pos-dinein-completion.test.mjs`. POS package test workflow includes both. New PR/push promotion gate runs full POS/catalog tests, builds the allowlisted public asset set and Wrangler dry-run. Production deploy is still separately controlled by the existing isolated release workflow, which is triggered only after merge to the release branch.
- Production Edge Function `flame-chick-order-api` v20 already supports the Flame Hour schedule override and existing unified POS sync/payment RPC. No Supabase deployment/migration or schema/data change is included in this correction.
- QZ signer `worker.mjs`, public certificate, and existing `QZ_SIGNING_PRIVATE_KEY` binding are preserved. The secret value is not read, modified, regenerated or re-entered.
- No test order/payment/table operation will be issued by the release checks. Final browser acceptance requires an authorised user to verify: outside-hours Flame Hour add with an authorised staff role; Dine-in payment confirmation, table release and Order History; session recovery on a backgrounded tab; no email/password query parameters. Do not fabricate test data.
- GitHub `main`, Website, Admin and Rider production deployment paths remain untouched. No Supabase Logs Explorer, log-query or log-ingestion surface was accessed.
- **Source merge:** PR [#53](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/53) merged to this release branch at `e618e23f9fb87c858c53e14b8c7ed6d2d3c8d1e2` on 2026-12-08 08:25:42 UTC. GitHub `main` was not changed.
- **Production release:** existing isolated POS release workflow [run #16](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48019476866), run ID `48019476866`, completed successfully. Its POS regression suite, allowlisted asset build, Wrangler dry-run and deploy steps all passed.
- **Active Cloudflare Worker:** `flamechickpos` version **25**, version ID `0cd0c03d-58a2-438a-9630-a7227889ccbc`, deployment ID `7bf694cc-80c2-45bf-8b1f-1f2de57305b6`, created 2026-12-08 08:26:16 UTC, **100% traffic** in the read-only deployment check. This is the version built from the correct release branch; do not restore v22 or source from the rejected v23/v24 or stale Cloudflare branch without a new explicit diagnosis.
- **Runtime integrity:** version 25 retains `ASSETS` and the `QZ_SIGNING_PRIVATE_KEY` secret binding; the QZ route remains Worker-first at `/api/qz/sign`. Compatibility date `2026-11-27` and usage model `standard` remain. Only the existence/type of the signing secret binding was verified; the secret value was never read or changed.
- **Checks:** PR #53 checks passed (runs `48019259906`, `48019259873`, `48019259839`). A separate post-merge offline-history run `48019476840` exposed a test-only assertion error: the burger fixture also contains a drink row. Follow-up commit `ef8f6525a039705751c48cc7c04690e90dcdc8ec` corrected that assertion only; follow-up run `48019626034` passed. No application runtime file changed in that follow-up commit, so the production Worker v25 remains the deployed app source from `e618e23`.
- **Still required:** user-authorised browser acceptance for normal login and credential-free URL, background-tab/session resume, outside-hours Flame Hour with an authorised role and eligible branch, and a real Dine-in payment confirmation followed by table release and Order History reconciliation. Do not create synthetic orders or payments for acceptance.
- No Supabase migration, Edge Function deploy, secret change, production data mutation, test order/payment, or unrelated app deployment was part of this release. GitHub `main`, Website, Admin and Rider remain untouched. No Supabase Logs Explorer, log-query or log-ingestion surface was accessed.

## CURRENT POS CANDIDATE — TABLE 7 EXACT CHECK VERIFICATION + DINE-IN ADD-ON ITEMS — 2026-12-09

- Work is isolated on branch `fix/pos-dinein-table-amendments-2026-12-09`, based on the established release branch `release/pos-rider-delivery-optimization-2026-11-28`. Draft PR [#61](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61) is open for review. It is **not merged**.
- The latest user-provided production handoff says Worker v28 is live at 100% traffic after PR #58. This candidate has not been deployed; live POS, GitHub main, Website, Admin and Rider were not modified.
- Table 7 payment verification now uses an exact order-ID lookup, not the newest 15 POS History rows. A separate branch-scoped active Dine-in board includes Served checks and returns the order's full item/modifier/component details.
- Existing remote table checks can be reopened and reconstructed from the Production item snapshots. Local unsynchronized edits and pending payments are preserved when a newer remote revision is discovered.
- Server-linked Dine-in amendments are append-only: previously saved kitchen lines cannot be removed, changed or reduced. New items and quantity increases are V3-priced on the server; the service-role-only database RPC validates the base revision, table/order identity, unpaid active state and full-total reconciliation, inserts only the new item lines and writes an audited `pos_dine_in_items_added` event.
- Both paths are supported: Save Table (append and leave unpaid/open) and Take Payment & Close (append plus full-balance payment in one transaction). Table closure requires Production's exact paid/completed/zero-balance acknowledgement. Revision, amendment, payment and cross-staff retries are idempotent.
- Security: owner/admin/manager/cashier remain authorized through the existing staff context; Rider cannot amend/sync POS checks. Paid or terminal orders cannot be amended. Existing V3 publication pricing, branch scope, delivery preference, Free Delivery waiver fields, QZ signing material and secret bindings are preserved.
- Validation passed on the isolated branch:
  - Disposable local Supabase full migration + SQL behavioral regression (append preservation, stale revision, save-then-pay, atomic append-and-pay, cross-staff retry): [run 48284869675](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48284869675).
  - Order API `deno check` and mocked API regressions (existing POS sync, full-cart V3 append pricing/payment, exact Table 7 lookup and branch-scoped Dine-in board): [run 48284988619](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48284988619).
  - Full POS/cloudflare tests, asset build and Wrangler dry-run (no deployment): [run 48284632734](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48284632734).
- The local Supabase test stack excludes log services. No hosted Supabase migration/data write, synthetic Production operation, Worker deployment, Vercel deployment or secret change was performed.
- **User acceptance still required before merge/deployment:** verify exact Table 7 lookup on an authorised POS terminal; add a new item then Save Table and reopen; add a new item then Take Payment & Close and verify one full-balance payment/table release; test a table created on another POS; verify partial-paid/terminal checks remain locked. Do not create synthetic Production orders/payments.
- **Log restriction:** Supabase log query quota was exceeded. Do not use Supabase Logs Explorer, Supabase log query APIs, `supabase_logs`, log ingestion inspection or another Supabase log retrieval surface. Continue with repository source, disposable local tests, API mocks, GitHub Action status/output and safe read-only checks.
- Detailed handoff: `docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md`.
- Next: review Draft PR #61, perform authorised browser acceptance, and wait for explicit approval before merging to the release branch. Use the existing isolated POS release workflow only after approval; no direct deployment from this candidate branch.

- **Additional PR check note (2026-12-09):** the four project-owned GitHub Actions checks on PR #61 passed. Cloudflare's separate `Workers Builds: flame-chick-platform` check failed because its branch trigger executes `npx wrangler preview` while the separate `flame-chick-platform` Worker's Wrangler configuration has no `previews` block. Read-only Cloudflare build metadata confirms this stopped before any preview URL/artifact was created; its Worker deployment list remains the same two existing 2026-11-27 dashboard-template deployments. This does not indicate a POS test failure or a deployment of the live `flamechickpos` Worker. The Cloudflare build trigger/configuration was intentionally not changed; enabling previews requires a separate resource/binding-isolation review. See the detailed Dec 9 handoff above.


## December 10, 2026 — Dine-in offline payment and half-synced order recovery

- Continued only on fix/pos-dinein-table-amendments-2026-12-09; PR #61 remains Draft/open/unmerged and targets release/pos-rider-delivery-optimization-2026-11-28. Main remains untouched.
- Dine-in only: saved unpaid tables can use a verified cached Production check after temporary connectivity failure. Multiple offline add-on saves queue immutable revision-linked deltas. An explicit cashier confirmation commits Paid/Completed locally and atomically stores the order/payment in IndexedDB before releasing that table on this POS. The receipt distinguishes PAID LOCALLY · SYNC PENDING from Production-confirmed payment.
- Reconnection serializes each append revision, attaches payment to the final amendment (or replays the exact last accepted revision for payment-only retry), and clears the local pending-close state only after exact Production acknowledgement of Completed/Paid, amount/method and zero balance. Stable request UUIDs and DB idempotency protect retry from duplicate items/payment records.
- Initial Dine-in create snapshots are saved before POST. If the create reaches Production but its response is lost, an authenticated branch-scoped exact lookup by local_order_id recovers the same Production order; identity/revision/catalog and original payload are checked before local additive differences are appended. Ambiguous/conflicting states retain local data for Manager review instead of creating duplicates or overwriting newer server state.
- Same-device table reuse is immediate after local payment confirmation. Its newer local check waits behind the previous offline-paid check in the sync queue. Other terminals continue to see the existing Production table as occupied until it syncs; disconnected devices cannot see each other's unsynced work.
- Online Delivery is unchanged: rider dispatch/delivery remains followed by cashier-entered payment method/amount and Production confirmation. No offline payment shortcut or table release was added to Delivery.
- The outbox is browser/device-local IndexedDB. It is not replicated between terminals before sync; clearing site data or loss/corruption of the device before sync can lose queued records. Preserve the POS browser/device until pending sync resolves.
- Latest completed runtime verification before the test-only follow-up: [POS layout/chime run 48482761461](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48482761461), [offline history run 48482761456](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48482761456), [Dine-in promotion run 48482761486](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48482761486), [disposable local Supabase Dine-in recovery run 48482761521](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48482761521) all passed. A later test-only commit strengthens table-release/Delivery assertions; confirm checks on that exact head before merge.
- No hosted Supabase migration/data write, Production test order/payment, deployment, QZ secret edit, or merge. No Supabase Logs Explorer/log query/log usage surface was accessed.
- Browser acceptance still required for Table 7, multiple offline add-ons, local payment/table release, same-device reuse, separate-terminal occupancy, reconnection/idempotent payment, and half-synced initial creation. Do not use synthetic Production orders/payments without authorization.
- Detailed handoff: docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md (see December 10 section).


## December 10, 2026 — new-chat and latest POS Dine-in pointer

Read `docs/handoffs/2026-12-10-new-chat-master-continuation.md` on `cloudflare/admin-production` for the cross-branch starting point. Current POS candidate is Draft PR #61 on `fix/pos-dinein-table-amendments-2026-12-09`, latest head `bd60cb54a0e2d099257585dd34dc64761b307a12`. The project-owned checks pass; review-only Cloudflare version upload fails on masked Actions token authentication (HTTP 400 / code 9106) on the first attempt, before the workflow interpolation correction. That failure was fixed and the isolated POS review version 29 was subsequently published successfully; the live POS remains on version 28 at 100% traffic. Full deployment details and the review URL are in `docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md`. The active December 10 offline Dine-in local payment/table-release requirement supersedes earlier wording in this long file. See that detailed handoff. Do not touch `main`, merge/deploy, mutate Production data or access any Supabase log surface without explicit user authorization.


## CURRENT POS DINE-IN REVIEW BUILD — ISOLATED CLOUDFLARE VERSION 29 — 2026-12-10

- The offline Dine-in work remains isolated on `fix/pos-dinein-table-amendments-2026-12-09`, Draft PR #61. It is not merged to `release/pos-rider-delivery-optimization-2026-11-28`.
- Corrected the review-version workflow's escaped GitHub Actions expressions and shell variable references. Workflow-only commit: `32cec33f837f2cff99cd5897d40ff4571d967d87`. The fix changed only `.github/workflows/deploy-flame-chick-pos-review-version.yml`.
- The POS-only review workflow passed its regression suite, allowlisted asset build and Wrangler dry-run, then uploaded **Worker version 29** to the existing `flamechickpos` Worker with preview alias `dinein-review`.
- **Review URL:** https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev
- Version ID: `601b7644-b374-4ace-87a1-b351368fd22f`; Cloudflare metadata reports `has_preview=true`, alias `dinein-review`, source commit `32cec33f837f2cff99cd5897d40ff4571d967d87`.
- **Live POS remains unchanged:** Cloudflare's deployment list shows the active deployment at 100% on version 28 (`955d7b9d-9cbd-4e97-8045-9062771930ef`). Version 29 was uploaded as a preview version only; no traffic deployment or percentage change was created.
- **Preview hostname enabled:** Cloudflare's subdomain configuration is now `enabled=true`, `previews_enabled=true`. The primary `workers.dev` route remains enabled; only aliased/version preview URLs were enabled. The review alias hostname is `https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev`. This does not deploy version 29 to live traffic; version 28 remains the active 100% deployment.
- Existing `ASSETS` and `QZ_SIGNING_PRIVATE_KEY` binding remain present. The signing-secret value was not read or changed. Compatibility date remains `2026-11-27`; usage model remains `standard`.
- The review version uses the existing live Production Supabase resources; it is not an isolated test database. No test order/payment/table operation or hosted database change is allowed without separate explicit approval.
- PR #61 remains Draft/open/unmerged. GitHub `main`, release branch, Website, Admin and Rider remain untouched. The unrelated Cloudflare build failure for the separate `flame-chick-platform` Worker is not this POS review upload.
- External DNS resolution was unavailable in the execution environment, so the public review hostname was not browser-fetched here. Cloudflare's authenticated read-only API confirmed the successful preview version, alias and unchanged live deployment. Open the URL to confirm browser reachability.
- Absolute Supabase log-query/Logs Explorer restriction remains in force; no Supabase logs or Log Ingestion were accessed.

Detailed continuation and browser-acceptance constraints: `docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md` (December 10 review-build section).


## 2026-12-10 — POS Dine-in backend rollout status

The Dine-in backend deployment requested for browser testing is complete on Supabase Production project `adkrxfnawdiljhjaavnj`: migration `flame_chick_pos_dinein_append_v1` is recorded as migration version `20261210103056`, and Edge Function `flame-chick-order-api` is ACTIVE at version 22 (`verify_jwt=false` preserved). The five deployed function files match Draft PR #61 branch head `ffac5e43b6c562d8afd16b62670e20818ed65794`. Database verification confirms append/audit behavior, original Dine-in placed time, and the service-role-only RPC privilege boundary. All four project-owned PR validation workflows passed. PR #61 remains Draft/open/unmerged. Review POS URL: `https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev`; preview only, no live traffic change. It shares Production Supabase, so saved test orders/amendments/payments are Production writes. No test order/payment was created by deployment. No Supabase logs were queried. External HTTP reachability could not be smoke-tested from the runtime because DNS resolution was unavailable. See `docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md` for full details. This supersedes earlier wording that the backend migration and function were still pending.


## 2026-12-10 — latest POS Dine-in offline reliability continuation

- Continue only on Draft PR [#61](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61), branch `fix/pos-dinein-table-amendments-2026-12-09`. Before the documentation-only follow-up, the validated code/test head was `d9c43acb3186c5a55a87b38df4f482772d4a7c64`; the latest detailed continuation is `docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md`, section **December 10, 2026 follow-up — offline table visibility and safe sync recovery**.
- POS table-board fix: remote Production rows are suppressed only by a real non-empty immutable order UUID/local-order UUID match on a local Dine-in record. Invalid/failed Production board responses no longer appear as empty tables. Known occupied tables survive offline via the last valid branch snapshot; unverified previously-empty tables are disabled until Production is live. This POS can still reuse a table it has explicitly closed locally while payment sync remains pending.
- POS sync fix: explicit classifier retries transient network/auth/5xx/uncertain acknowledgement failures without replacing the stable request/payment IDs; role denials and real 4xx business/table/revision conflicts remain in Needs review. Unknown old Needs review records are not mass-cleared.
- All four project-owned PR workflows passed on code/test head `d9c43acb3186c5a55a87b38df4f482772d4a7c64`: Promotion `48562748036`, Arrival/Layout `48562747970`, Offline History `48562748060`, disposable local Supabase Dine-in recovery `48562748125`.
- Realtime code was inspected but not speculatively rewritten: current behavior has exponential reconnect (5s start, capped 60s), 30s fallback polling, and 120s Live safety refresh. A Fallback status means the Realtime channel is not currently subscribed; polling continues. Sustained Fallback still needs browser-side lifecycle/status evidence from the updated review build before changing socket code.
- Existing Cloudflare review alias `https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev` is an older version 29 and does **not** contain this latest follow-up. No new preview upload was made. The alias uses shared Production Supabase; any operational test writes real Production data. Do not create/amend/close checks or collect payments until the user authorizes the new review build and test scope.
- No merge, live Worker traffic change, hosted Supabase change, Production order/payment write, Website/Admin/Rider edit, or `main` edit in this follow-up. PR #61 remains Draft/open/unmerged.
- Supabase Logs Explorer/log-query remains prohibited; do not access it. Browser-side diagnostics must avoid secrets and do not substitute Supabase log querying.


## 2026-12-10 — POS review build 33 available

- Latest POS application source published for review: commit `af82114ac3be5ba4a7b70725298f9810851c05b9`.
- Cloudflare Worker `flamechickpos` review version **33**, version ID `9d6e779b-bc9a-419b-88e2-99089520c890`; preview alias `dinein-review`.
- Review URL: https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev
- Successful upload workflow: `48582989916`; full POS regression, allowlisted asset build and Wrangler dry-run passed. All four PR validation workflows passed on the exact source commit (`48583006139`, `48583006262`, `48583006020`, `48583006051`).
- Cloudflare read-only verification confirms alias and preview metadata. Latest live deployment remains version **28 at 100% traffic**; version 33 is a version upload only, not a deployment or traffic shift.
- Existing bindings/settings retained; QZ private signing-secret value was not read or changed.
- HTTP reachability caveat: independent GET to the review hostname returned 403 from the execution runtime, and the web fetcher could not load it. The user must open the URL in their browser to confirm page reachability. Do not claim page rendering was independently verified.
- Preview uses Production Supabase. No test order, amendment, payment or table-close write was created by the upload. Do not perform operational writes until the user authorizes a specific test.
- PR #61 remains Draft/open/unmerged; no live Worker traffic, hosted database, Edge Function, Website/Admin/Rider or `main` changes were made. No Supabase Logs Explorer or log-query surface was accessed.
- Detailed build/validation/acceptance instructions: `docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md`, section **Cloudflare review version 33 published for the latest POS fixes**.

### Immediate user review

Open the review URL, sign in, confirm page loading and inspect the Tables view read-only. First verify known occupied checks remain visible and an old-empty table is unverified/disabled offline. Do not create or save orders, append items, close tables or collect payments until the user explicitly authorizes the Production test actions.


## 2026-12-10 — latest POS review version 35: remote table line restore + Dine-in recovery diagnostics

- Continue on Draft PR #61 only: `fix/pos-dinein-table-amendments-2026-12-09`, base `release/pos-rider-delivery-optimization-2026-11-28`. After this handoff update, latest branch head is `d78258185e2442b0477e0743c2011aac0e4b62d4`; deployed review code head remains `2088c713d33e1fa887b8c5de6425ff3b1e84ab2c`.
- User reported remote Tables 2, 5 and 7 failed to reopen with “A saved table contains an unsupported order line. Nothing was changed”, while Table 10 remained selectable. Root cause: POS required `order_items.line_kind`, but the trusted Order API GET projection omitted that field. The database CHECK constraint guarantees product rows have product+variant IDs and null deal ID, or deal rows have deal ID and null product/variant IDs.
- Fixed using one shared strict resolver, `FlameChickPosSyncV3.remoteOrderLineKind`, which infers only from that complete, exclusive UUID FK shape when `line_kind` is absent. A supplied discriminator must agree; ambiguous/malformed rows still fail closed. Production table reopening and initial-create recovery comparison now use the same helper. No Production API projection or database change was made.
- User also reported an existing `needs_review` local Dine-in row with “The initial Dine-in order changed beyond append-only additions before Production confirmed it.” Replaced strict formatting comparison with `getInitialDineInCoreChanges` which normalizes null/empty/whitespace/numeric/UUID-case differences and reports only changed core field names. A genuine table/customer/notes/discount/catalog change remains fail-closed; the saved local order, append and payment data remain preserved, and the guard still stops before a replacement Production create POST.
- The existing needs-review IndexedDB row was not modified/deleted/cleared or forcibly synced during implementation. Do not retry blindly, collect payment again, delete the row or create a replacement order. The next diagnostic reports field labels only (not PII). A genuine difference must be deliberately reconciled before Production write is approved.
- Validation: all four project-owned PR workflows passed on functional/test commit `fa2d40e5c33a0f2c97265a5748e198173a7e8913`: arrival/layout `48596982683`, offline history `48596982734`, promotion `48596982671`, disposable local Supabase Dine-in recovery `48596982672`. Later upload head `2088c713d33e1fa887b8c5de6425ff3b1e84ab2c` passed full POS regression/build/Wrangler dry-run/version upload [`48597382008`] and push promotion/build/dry-run [`48597382007`]. The 2088 commit is a comment-only clarification on top of fa2d code/tests.
- Latest Cloudflare review version **35**, ID `58b8d96a-4ba9-4960-87d5-e821b8d0829d`, alias `dinein-review`: https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev
- **Live POS remains version 28 at 100% traffic** (version ID `955d7b9d-9cbd-4e97-8045-9062771930ef`). Version 35 was a version-only preview upload. Existing ASSETS/QZ secret binding presence, compatibility date and usage model were retained; QZ secret value was never read or changed.
- The review Worker shares Production Supabase. The upload created no test order/payment/table change. Do not create/amend/close checks or collect payment during initial browser verification; first inspect Tables 2/5/7 and the Local POS Orders diagnostic only. Hard refresh the browser (Ctrl+Shift+R) after opening the existing review URL so version 35 assets load.
- No hosted Supabase migration/function/API/RLS/RPC change, Production order/payment write, merge, live traffic shift, Website/Admin/Rider/main/release change or Supabase log query was made. Supabase Logs Explorer/log-query remains prohibited.
- Detailed root cause, tests, code files and browser acceptance instructions: `docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md`, section **December 10, 2026 — remote Dine-in line restoration and initial-create recovery diagnostics**.


## December 11, 2026 — POS initial Dine-in table-transfer snapshot repair

- Root cause: the offline table-transfer handler changed the current unsynced Dine-in check's table ID/label without updating the saved initial-create recovery snapshot. This generated the exact `table ID` / `table label` conflict; it did not prove that a destination table was occupied.
- Added a guarded snapshot-rebase helper for unsynced, unpaid, not-locally-closed Dine-in checks when and only when table identity fields differ. Existing local revision, original item baseline and later additions are preserved. Server-linked checks and other core changes remain protected.
- Added a Manager/Admin/Owner-only **Reconcile table snapshot** action in the Local POS Orders queue. It appears only for exactly the table ID + table label mismatch. It writes only to local IndexedDB, preserves Needs Review and does not run sync. A separate explicit retry may create a Production test order if the exact lookup finds no matching order; review and approve that Production write separately.
- Latest code/test head at this record: `12febf5f0c5373b4feeb232afec65fba66daac2f`; handoff update commit: `42060c76a977187129601255a0ad2d93c3a71463`.
- Confirmed green: POS promotion push [48814070361], PR POS promotion [48814083031], PR arrival/layout [48814083063], PR offline-history [48814083026]. Disposable local-Supabase recovery [48814083009] was still running when this note was written; confirm its result before calling validation complete.
- Review upload from the earlier test head failed before Worker upload because a test assertion was double-escaped. No new version was produced by that run. Latest review version remains **35** at the `dinein-review` alias; live POS remains **version 28 at 100% traffic**. A fresh review-only upload is required after all checks pass.
- PR #61 remains Draft/open/unmerged. No live traffic shift, Production order/payment write, hosted migration, merge, Website/Admin/Rider change, main/release update, QZ secret change or Supabase log-query access occurred. The Supabase Logs/Logs Explorer/Log Ingestion restriction remains absolute.
- Detailed implementation, failure analysis and exact browser acceptance procedure: `docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md`, section **December 11, 2026 — initial Dine-in table-transfer snapshot mismatch repair**.


### December 11, 2026 — Dine-in snapshot repair review build

- Review build is now **Cloudflare Worker version 38**, version ID 0b52eba8-6cf4-4492-ac02-5d7c0e60ab26, alias dinein-review: https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev
- Upload workflow [48814472692](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48814472692) passed full POS regression, allowlisted asset build, Wrangler dry-run and version-only upload. All four project-owned PR workflows passed on source head 1b624086d0ce98a101fc722e4c027fb7228c1afa: [promotion 48814484641], [offline history 48814484893], [arrival/layout 48814484777], [disposable local Supabase recovery 48814484680].
- Read-only Cloudflare metadata verified version 38 as preview version; latest live deployment remains version **28 at 100% traffic**. No live deployment or traffic change occurred.
- The Manager/Admin/Owner **Reconcile table snapshot** control exists only for the exact table ID + table label mismatch. It updates local IndexedDB, keeps Needs Review and sends no Production request. The later Retry Production sync is separate and can create an order in Production if the exact lookup finds none; do not retry until that Production write is explicitly approved.
- Browser acceptance remains outstanding. Open the review URL, hard-refresh, sign in with an authorized Manager/Admin/Owner account, inspect the existing queue row, verify the current table, then use only the local reconciliation action. Do not click Retry yet.
- PR #61 remains Draft/open/unmerged. No hosted Supabase change, Production order/payment write, merge, main/release update, Website/Admin/Rider change, QZ secret change, or Supabase Logs/Logs Explorer/log query occurred.


### December 11, 2026 — review version 39

- Added visible Table column to Local POS Orders so the current local Dine-in table label can be verified before local snapshot reconciliation (runtime commit 105ebf04a13195bbc6f8f302afa7d7d1cd73392b; test commit 55c10a4f8ed98a364f116c33a8d7f232bb2d012a).
- Cloudflare review Worker is version **39**, ID 8e99b6e6-bff5-46cf-82f4-d0d3fc95f34c; version-only upload [48816818730] passed. Review URL: https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev
- Latest source/test PR runs green at this update: promotion [48816859982], offline history [48816859958], arrival/layout [48816860190]. Local-Supabase recovery [48816827648] still in progress at time of note; confirm before marking complete.
- Live POS remains version **28 at 100% traffic**. PR #61 is Draft/open/unmerged. Browser acceptance of the queue label and local reconcile action remains outstanding. Reconcile only changes IndexedDB; Retry Production sync remains a distinct write which may create a Production test order if no same-ID order is found.
- No Supabase logs/Logs Explorer/log query, hosted Supabase mutation, Production payment/close, merge, live traffic shift, main/release update, Website/Admin/Rider change, or QZ secret change occurred.

## December 11, 2026 — POS Dine-in offline-first correction (latest continuation)

- Active isolated branch: fix/pos-dinein-table-amendments-2026-12-09; Draft PR #61 remains open/unmerged against release/pos-rider-delivery-optimization-2026-11-28. Latest POS implementation/test source head: f28ed6693fdb56878f694d3e5fcf4264ee4275d7. The latest branch tip after this note contains handoff-only documentation commits.
- **Read first in a new chat:** docs/handoffs/2026-12-11-pos-dinein-offline-first-correction.md. Chronological technical record: docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md, latest dated addendum.
- POS implementation changes: apps/flame-chick-pos/index.html (offline single-POS empty-table selection, outbox retries for pending/zero-attempt and stale syncing rows, focus/reconnect/catalog-ready recovery, accurate attempt counting); apps/flame-chick-pos/sync-coordinator.js (shared retry timestamp/due policy); tests/pos-dinein-completion.test.mjs (offline tables, retry and no-kitchen amendment regression coverage).
- Product rule confirmed by the user: after the initial Dine-in kitchen workflow, **subsequent items saved with Save Table are database-only append revisions; never send them to kitchen, print another ticket/KOT or dispatch them**. Keep same order and table Open/Unpaid. Take Payment & Close remains separate. Delivery lifecycle is unchanged. Single POS terminal only; no multi-device infrastructure.
- Latest validation on source/test head f28ed6693fdb56878f694d3e5fcf4264ee4275d7 is green: push promotion 48840566230; PR promotion 48840579867; PR arrival/layout 48840579930; PR offline history 48840579861; disposable local-Supabase Dine-in revision/payment/replay/table-release regression 48840579851. Full promotion suites reported 90/90, 44/44, 61/61; asset build and Wrangler dry-run passed. Local Supabase workflow explicitly excluded log services.
- The previous review-only Cloudflare upload failed before upload on an intermediate test head; no new review version contains this correction. Review alias remains on version 39, stale relative to the branch. Live POS remains Worker version 28 at 100% traffic. No live deployment, traffic change, merge, Production order/payment write, or hosted Supabase mutation was done by this correction.
- Existing Table 2 POS_ORDER_REVISION_CONFLICT (“This revision was already used with different order details”) remains a separate unresolved data/reconciliation issue. Do not retry, replace, recollect payment or release table without exact order/payment verification. The old Table 4 pending row with zero attempts should be eligible after this source is hosted; inspect current IndexedDB status before assuming it remains.
- Absolute restrictions continue: zero Supabase Log Query / Logs Explorer / Logs / Log Ingestion access; no Vercel; no live Worker changes, no other app edits, no main/release updates or merge without approval. The review alias uses live Production Supabase, so any review order/addition/payment/close is a real Production write requiring explicit authorization.

## December 11, 2026 — final POS Dine-in offline-first review build (supersedes earlier upload-pending notes)

- Latest POS implementation/test head: 13eab79ad5105913432b24a0ea8a86bcd6b5c826. This source includes the offline single-POS table selection, complete pending/stale outbox retries, reconnect/focus/catalog recovery, accurate attempt counting and regressions confirming add-on Save Table never dispatches to kitchen.
- Read first in a new chat: docs/handoffs/2026-12-11-pos-dinein-offline-first-correction.md. Detailed chronology: docs/handoffs/2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md.
- Review-only Cloudflare upload [48841496502](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48841496502) passed regression, allowlisted assets build, Wrangler dry-run and version-only upload. Uploaded Worker Version ID: b0f9bfcc-dddf-4f43-8819-7fdfd7c5491b. Version preview URL: https://b0f9bfcc-flamechickpos.itsfahadahmed1234.workers.dev. Existing dinein-review alias: https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev.
- The upload was version-only and explicitly made no production traffic percentage change. Live POS remains Worker version 28 at 100% traffic per last verified record. PR #61 remains Draft/open/unmerged.
- Latest head CI green: push promotion 48841496491; push offline history 48841496490; PR promotion 48841506319; PR arrival/layout 48841506303; PR offline history 48841506298; disposable local-Supabase Dine-in revision/payment/replay/table-release validation 48841506310. The local database stack excluded log services and was not the user's hosted Production database.
- Table 2 POS_ORDER_REVISION_CONFLICT remains unresolved and has not been retried/replaced/recollected. It needs exact safe order/payment verification before action. Previous Table 4 zero-attempt row should become auto-eligible once hosted; inspect its actual IndexedDB state rather than assuming it remains.
- Review alias uses live Production Supabase. View only until explicit approval for any Save Table/item/payment/close write. No test orders/payment writes, hosted Supabase changes, merge, live deployment, Website/Admin/Rider edits, or Supabase Log Query / Logs Explorer / Log Ingestion access occurred.
- Continue on fix/pos-dinein-table-amendments-2026-12-09 only. Single POS terminal; no device leases/registration. Never send add-on revisions to the kitchen. No Vercel deployments. No main/release changes without explicit approval.
