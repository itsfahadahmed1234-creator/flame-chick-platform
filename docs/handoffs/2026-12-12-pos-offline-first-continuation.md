# Flame Chick POS — current continuation handoff
**Last updated:** December 13, 2026  
**Read this document first when starting a new chat on the POS offline-first reliability work.**  
**Implementation plan:** [POS offline-first reliability correction plan](2026-12-12-pos-offline-first-reliability-plan.md)

## Current GitHub state
- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Working branch: `fix/pos-dinein-table-amendments-2026-12-09`
- Draft PR #61: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61
- Base branch: `release/pos-rider-delivery-optimization-2026-11-28`
- Current PR head (documentation progress update): `6ad891e344ca1126546c0d7c63c2bc9fb21df130`
- Latest source/test head: `d0a89d530c8c7ac2141919042a7eab00f5d4a2f4`
- PR #61 remains **open, Draft, and unmerged**.
- Work applies only to `apps/flame-chick-pos`, its Order API, migration and regression tests. Do not switch branches or overwrite newer commits.

## User's current direction and scope
The user approved implementing the audit correction plan and explicitly deferred **staff offline access**. Do not implement offline staff grants, offline login/cold restart, role caching, token/refresh redesign, or service-worker/app-shell caching. That is a later, separate project.

Current active work:
1. Dedicated Dine-in payment-only settlement for an existing Production-linked Dine-in order, without resending order contents.
2. Atomic local order+outbox persistence for confirmed Takeaway/Delivery receipts.
3. Finish local disposable database validation and recovery tests.

Later phases:
- Recovery of historical confirmed receipts that lack queue rows, only when persisted evidence proves receipt confirmation and valid identity/payload.
- A gradual common operation/outbox model for order types.
- Trusted historical catalog publication and Delivery configuration snapshots so legitimate offline orders survive subsequent configuration changes.

## Non-negotiable boundaries
1. **Absolutely never access Supabase Logs, Logs Explorer, Log Query, or Log Ingestion.** Zero usage. Do not open or query any of these services.
2. Work only on this branch / PR #61. Never alter `main` or the release branch.
3. Do not merge PR #61, deploy/promote a Worker, alter Cloudflare live traffic, or perform any hosted Supabase writes without separate explicit user approval.
4. The review Worker alias `https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev` uses live Production Supabase. Never write-test it.
5. Never create Production test orders/payments/tables. Never blindly retry, replace, cancel, close, or recollect an existing Needs Review payment. Confirm exact Production state only via a safe read-only Order API route or user-provided data.
6. No Vercel attempts, paid upgrades, staging Supabase, or rebuilds.
7. Preserve server-authoritative V3 pricing, role checks, request fingerprints and exact acknowledgements.
8. Online Delivery stays unchanged: Rider marks Delivered; authorized Cashier/Manager/Admin/Owner records payment after delivery. Do not collect payment on the Rider delivery action.
9. Dine-in add-ons remain append-only and must not create duplicate kitchen tickets/KOTs or additional printing/dispatch.
10. Single POS terminal only; no multi-device leases or lock infrastructure.
11. No GST, guessed catalog seed data, or legacy direct-table CRUD in Admin.
12. Staff offline access is deferred as described above.

## Findings that motivated the plan
- **Dine-in payment-only conflict:** An existing server-linked Dine-in with no pending append could submit the full order again at an already-used local revision. The database validates the stored request fingerprint before reaching payment handling, so a reconstructed payload with any differing canonical field is rejected as `POS_ORDER_REVISION_CONFLICT`. The client comparison missed some canonical fingerprint fields. The exact differing field in earlier Table 2 / Table 5 cases was not proven.
- The existing `flame_chick_collect_order_payment` RPC is explicitly Delivery-only (Delivery must already be `delivered`). It must not be reused for Dine-in.
- **Takeaway/Delivery local outbox gap:** receipt finalization used separate IndexedDB writes for `STORES.orders` and `STORES.queue`, leaving a crash window.
- Catalog publication / Delivery area or fee changes can make a valid offline order conflict after the configuration changes; keep server-side validation and address with trusted historical versions later.
- Cold offline app restart still requires online staff verification; this remains deferred.

## Implemented changes on the branch

### 1. Dedicated Dine-in payment-only settlement
**Database migration:** `supabase/migrations/20261212100000_flame_chick_pos_dinein_payment_v1.sql`
- Adds `public.flame_chick_pos_settle_dinein_payment(jsonb)`.
- Service-role-only SECURITY DEFINER function with postgres owner and empty search path.
- Locks exact branch/restaurant/order/local-order identity and verifies `source='pos'`, Dine-in fulfillment, current server revision and an allowed unpaid state.
- Derives authorized roles (Owner/Admin/Manager/Cashier) through existing staff helper.
- Requires exact full outstanding balance (no partial collection).
- Uses stable payment request UUID; advisory transaction lock protects branch-level request ID reuse. Changed amount/method/order reuse is rejected.
- One transaction inserts payment ledger row, changes payment/status timestamps and appends status history. It does not mutate order items or increment `local_revision`.
- Exact retry returns original payment ID and acknowledgement; lost response does not add another payment.

**Authenticated Order API:** `supabase/functions/flame-chick-order-api/index.ts`
- Adds `settle_dinein_payment` action.
- Auth-derived actor, restaurant and branch; client-supplied actor/branch/restaurant are ignored.
- Validates request and checks exact returned order ID, local order ID, revision, Dine-in type, completed/paid status, amount, method, payment ID and zero balance.

**POS client:** `apps/flame-chick-pos/index.html`
- For an existing server-linked Dine-in order, when payment is the only outstanding operation, uses `settle_dinein_payment` instead of rebuilding/reposting full order content.
- Validates server/local UUID identity, matching local/server revision and stable payment intent before calling.
- Requires exact server acknowledgement before removing the queued payment.
- Pending append + payment continues through existing append sequence; initial create/replay flow is preserved.

**Regression coverage:**
- `supabase/functions/flame-chick-order-api/index_test.ts`: authenticated test for staff context spoofing, cashier settlement, exact replay, altered request rejection, invalid amount, Rider denial and mismatched acknowledgement.
- `supabase/tests/flame_chick_pos_order_sync_v1.sql`: disposable SQL test creates and serves an unpaid Dine-in order; verifies full settlement, unchanged order items/revision, exact replay/no duplicate ledger or status history, altered amount/method, stale revision, already-paid state, cross-order request key reuse, wrong balance and Rider denial.
- `tests/pos-dinein-completion.test.mjs`: verifies client chooses dedicated settlement only for payment-only path and append operations remain ahead of it.

Relevant source/test commits:
- Migration initial + lock/hardening: `7a1ede0878609498b4ce764a9e6919bf6cdce940`, `1a212b0f0409ba6ccce884aadbfbec6e5ef23dab`, `9aeb2c321e13ae9306b9d407bec53fd2fbb8b36e`
- Authenticated API action: `140a18c43dd839fc8345252564874941919dec7d`
- Client payment-only route: `d289f715d2a7e86d1fb893e39e2a3d6f38fd6f76`
- API and SQL tests plus fixes: `675a0a7a79269384059b28ba040c36442e3a7a9f`, `5ec1a08c2fd1c0c5db7a462c509c00a64642f782`, `d733bb04b3dd23da0d613e7edb365d3303c5e457`, `1d1e3844ed99b94751535358434b2cae9cbbcc4f`
- Client static regression: `d0a89d530c8c7ac2141919042a7eab00f5d4a2f4`

### 2. Atomic Takeaway/Delivery local order + outbox
- In `apps/flame-chick-pos/index.html`, `finalizeReceiptOrder()` now calls `await persistPosOrderAndQueue(current,true)`.
- This uses the existing single IndexedDB readwrite transaction over orders+queue, instead of two independent `put()` commits. Sync and printing continue only after successful transaction completion.
- Commit: `d7192ae78db7b0a2ba646316d8d232be16113fb2`.
- `apps/flame-chick-pos/tests/pos-manual-delivery-receipt-ux.test.cjs` now simulates a successful two-store commit and an aborted transaction where neither row is committed; receipt test verifies atomic commit before sync/print. Test harness fixes: `e156d4ba1d62bb3fc2b2f622bbf45327ddeea57e`, `35db0b26249c11820901ff5988eade0b2a13af6a`, `f5f433519100c96de7e056d915b0b48a7f48dd3d`.
- **Still outstanding:** do not assume historical orphaned confirmed orders will recover; no orphan-recovery code is implemented. Design and test it only for provably confirmed orders, never drafts.

## CI validation as last checked
For source/test head `d0a89d530c8c7ac2141919042a7eab00f5d4a2f4):
- **PASS** — `49081879791`, POS Offline History Reconciliation Regression. POS source regressions, Order API Deno type-check, mocked Auth/POS/Website route regression all passed.
- **PASS** — `49081879863`, POS Arrival Chime and Compact Inbox Status. Full POS Cloudflare/UX regression suite, POS public asset build and Wrangler bundle validation without deployment passed.
- **PASS** — `49081879824`, POS Session and Dine-in Production Promotion Checks. Full POS/release regression, public asset build and non-deploying Worker bundle validation passed.
- **PENDING / IN PROGRESS at last check** — `49081879847`, QA POS Dine-in Revision and Payment Recovery on Local Supabase. Source preflight passed; the workflow was starting a disposable local Supabase stack with log services excluded. It still needed to apply full migrations and exercise the Dine-in SQL integration test. Poll this run before claiming database validation is complete.
- Earlier CI attempts exposed two test-only failures (Deno literal narrowing and overly literal static action assertion); both were corrected. The three passing runs above include the corrections.

No workflow ran against hosted Supabase. No Supabase Logs or log services were used.

## Next tasks
1. Poll run `49081879847`. Inspect its GitHub Actions job steps/logs if needed. These are GitHub Actions logs, not Supabase log services. Never use Supabase Logs/Log Query.
2. If local migration/integration fails, fix migration/test in the same isolated branch and rerun; never apply this migration to hosted Supabase.
3. After validation, update this handoff and `PROJECT_HANDOFF.md` with final outcome and exact SHA / run IDs.
4. Implement Phase 2 legacy orphan recovery only after defining safe evidence and tests.
5. Then plan Phase 3 common operation/outbox model and Phase 4 trusted historical catalog/Delivery configuration versions.
6. Keep staff offline access deferred.
7. No merge/deploy/promote/Production writes without separate explicit approval.

**Absolute reminder: zero Supabase Logs / Logs Explorer / Log Query / Log Ingestion access.**
