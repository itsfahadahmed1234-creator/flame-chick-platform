# Flame Chick POS — current continuation handoff
**Last updated:** December 13, 2026  
**Read this document first when starting a new chat on the POS offline-first reliability work.**  
**Implementation plan:** [POS offline-first reliability correction plan](2026-12-12-pos-offline-first-reliability-plan.md)
**Phase 3 shared-outbox design:** [Backward-compatible shared operation/outbox contract](2026-12-13-pos-shared-outbox-contract-design.md)

## Current GitHub state
- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Working branch: `fix/pos-dinein-table-amendments-2026-12-09`
- Draft PR #61: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61
- Base branch: `release/pos-rider-delivery-optimization-2026-11-28`
- Verify the current PR head before editing; this file is itself updated in the PR.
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

### 2. Atomic Takeaway/Delivery local order + outbox, including legacy orphan recovery
- In `apps/flame-chick-pos/index.html`, both receipt-finalization paths use `await persistPosOrderAndQueue(current,true)`. Order projection and durable queue row commit together in one IndexedDB readwrite transaction before sync or printing.
- Main receipt-confirmation change: `d7192ae78db7b0a2ba646316d8d232be16113fb2`; legacy recovery and fallback-path transaction conversion: `45b218b5d4075a1fc513852e1415abe0f687ca5a`.
- New final receipts persist `receiptConfirmedAt`.
- Legacy crash-window recovery uses `isRecoverableConfirmedLocalReceiptOutboxGap(order)`. It accepts only POS Takeaway/Delivery records in the exact confirmed-but-unsynced state: `checkoutPending===false`, `status='Pending'`, `syncStatus='pending'`, no server order ID, valid `syncOrderId` UUID, non-empty local ID/items, valid revision, V3 catalog publication ID/version, finite total and no stored sync error. The missing outbox is restored atomically before candidate selection.
- Drafts (`checkoutPending===true`), Dine-in, server-linked/synced, terminal, Needs Review and malformed rows are excluded.
- `apps/flame-chick-pos/tests/pos-manual-delivery-receipt-ux.test.cjs` covers two-store commit/abort and the eligibility matrix; `tests/pos-dinein-completion.test.mjs` verifies recovery runs before sync candidate selection.
- Recovery test commits/fixes: `3d68b40237cb067fdaf4a557d3c709e54c880832`, `69eab640df16653360dd53dc01fae044036991fc`, `1fd78fd19e2e1ae9451a8e2294d9b22e837616ca`, `74c2e41948aca3366187627397a69c2f6313ea8d`.

## CI validation — all gates PASS
Validated against tested source/test head `74c2e41948aca3366187627397a69c2f6313ea8d`:
- **PASS** — `49082466175`, POS Offline History Reconciliation Regression: source checks, Deno API TypeScript check and authenticated Order API route tests.
- **PASS** — `49082466194`, POS Arrival Chime and Compact Inbox Status: full POS Cloudflare/UX regression, public POS asset build and non-deploying Wrangler bundle validation.
- **PASS** — `49082466181`, POS Session and Dine-in Production Promotion Checks: full POS/release regression, allowlisted asset build and non-deploying Worker bundle validation.
- **PASS** — `49082466168`, QA POS Dine-in Revision and Payment Recovery on Local Supabase: disposable local Supabase started with log services excluded, full migrations applied, Dine-in served-check payment/replay/table-release tests passed, local stack stopped.

All checks completed successfully. No workflow ran against hosted Supabase. No Supabase Logs, Logs Explorer, Log Query or Log Ingestion were used.

## Phase 3 architecture audit — design committed
- Design: [2026-12-13 shared durable outbox contract](2026-12-13-pos-shared-outbox-contract-design.md), commit `31ca9b3f00e037dc6c9e08d76c4e76d7743fcc62`.
- Existing Dine-in appends use `pendingDineInAppends[]` with stable request IDs and revision sequence. Dine-in payment stores a separate pending payment request. Takeaway/Delivery queue rows are full current-order snapshots. The shared coordinator serializes sync passes and applies per-order retry state, but there is no first-class immutable operation sequence.
- Proposed compatibility strategy: add versioned `operations[]` to the existing per-order queue row while retaining current projection fields; lazily wrap legacy snapshot rows and translate Dine-in append/payment intents without changing their IDs or payloads. Avoid a new IndexedDB store/version initially.
- Operation sequence is independent of content revision. First operation adapter work will be pure helpers and tests only; existing server endpoints and role/pricing rules remain unchanged. No Phase 3 source code has been changed yet.

## Phase 3 Step 3.1 — completed in isolated helper
## Phase 3 Step 3.1 — pure shared outbox module added
- Latest PR head when this handoff update began: `c510e072a73a339e89865e0ec598e5b4977dcdde`. This is still the isolated draft PR #61; the PR remains unmerged.
- Added `apps/flame-chick-pos/order-outbox.js`, a deterministic UMD/CommonJS helper with no IndexedDB, network, clock, random ID generation or UI calls. It exports versioned envelope validation, stable serialization/fingerprinting, legacy queue conversion, immutable append/update helpers, first-operation selection and exact acknowledgement handling.
- Added `apps/flame-chick-pos/tests/order-outbox.test.cjs` with 21 focused Node tests. Added this file to `apps/flame-chick-pos/package.json` `test:cloudflare` so CI actually executes it.
- Legacy conversion preserves existing identities: create uses `syncOrderId`; Dine-in append uses its existing `requestId`; Dine-in settlement and Delivery collection retain the pending payment request ID. Append+payment stays attached to the last append operation, preserving current server contract.
- Conversion rejects unconfirmed Takeaway/Delivery drafts, unsupported fulfillment types, invalid payment request IDs/amount/methods, Dine-in payment without an exact server revision, Delivery payment before Rider Delivered, and gaps/mismatches in the append revision chain. Retry metadata changes cannot alter the payload fingerprint; acknowledgements only consume the exact first operation.
- `order-outbox.js` is **not loaded by `index.html` and not used by the sync dispatcher yet**. Existing queue behavior remains unchanged; no IndexedDB or database schema was changed in Step 3.1.
- Next is Step 3.2: design and test a backward-compatible IndexedDB adapter that preserves the envelope across all current queue writes and acknowledgements before any dispatch migration. Do not wire it into runtime until adapter crash/restart/ack tests pass.

### CI on current PR head
- `49083751909` POS Offline History Reconciliation Regression: **completed/success**.
- `49083751876` POS Arrival Chime and Compact Inbox Status: **completed/success**.
- `49083751899` POS Session and Dine-in Production Promotion Checks: **completed/success**.
- `49083751886` QA POS Dine-in Revision and Payment Recovery on Local Supabase: **completed/success**.
- `49083746097` POS Session and Dine-in Production Promotion Checks: **completed/cancelled**.
- `49083746063` Flame Chick POS Dine-in Review Version (no production traffic): **completed/success**.


## Next tasks
1. Implement/test legacy orphan recovery only after defining robust evidence that the saved receipt was confirmed, the order identity is valid and no cancellation/completion makes it ineligible. Never requeue drafts.
2. Then plan Phase 3 common operation/outbox model as an incremental migration (not a big-bang rewrite).
3. Plan Phase 4 trusted historical catalog publication and Delivery configuration/fee snapshots without weakening server authoritative pricing or role checks.
5. Keep staff offline access deferred.
6. No merge/deploy/promote/Production writes without separate explicit approval.

**Absolute reminder: zero Supabase Logs / Logs Explorer / Log Query / Log Ingestion access.**
