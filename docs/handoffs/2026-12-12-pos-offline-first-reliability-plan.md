# POS offline-first reliability correction plan
**Date:** 2026-12-12  
**Status:** Approved implementation plan; work begins on the existing isolated POS PR branch.  
**Owner direction:** Staff offline access is explicitly deferred and is not part of this plan.

## December 16, 2026 — fulfillment create integration and queue overwrite hardening

**Validated source/test head:** 5c0b21b510f8436bdfe04fe7866ac952f337fa31 on existing Draft PR #61.

- Normal Dine-in, Takeaway and Delivery creates now use dedicated operation-specific dispatchers over the existing outbox. The original Dine-in snapshot is the create baseline; pre-sync/in-flight additions become append revisions after create acknowledgement.
- Create request descriptors are frozen before dispatch; exact response identity/revision/fulfillment is checked; local order plus acknowledgement watermark commit in one IndexedDB transaction.
- Delivery create remains unpaid. Rider Delivered then Cashier collection stays in the existing Online Orders lifecycle. The V3 server remains authoritative for area fee/pricing.
- Dine-in append/payment-only settlement remain distinct. Payment on the last new append is reconciled within the same acknowledgement transaction; payment after a frozen create with no append becomes same-revision settlement.
- Scheduled-order and paid-order recovery paths now use the shared persistence helper instead of raw queue writes or split order-write/queue-delete operations.
- **All four PR checks passed:** Promotion 49719169934, Offline History 49719169987, Arrival/Layout 49719169997, and disposable local-Supabase 49719170010. Promotion included native Chromium IndexedDB acceptance and non-deploying Worker bundle validation. Local Supabase ran without log services and was stopped.
- PR #61 stays Draft and unmerged. No hosted database or Production data changes, deploy, promotion or live traffic change. Staff offline access remains deferred.

Next, audit backup restore, scheduled cancellation/send-now semantics, server-linked table transfer/cancel, statusQueue and remaining direct IndexedDB mutations. Keep each command separate until its request identity and acknowledgement rules are explicit. Historical catalog/Delivery-area snapshot validation is Phase 4 and remains unstarted.

## December 15, 2026 — Dine-in append outbox slice integrated

**Tested source/test head:** `51e42b3bc6b524c71879ef6771dd6adb88c0fa5b` on Draft PR #61.

- The existing Takeaway create-only dispatcher is joined by a server-linked Dine-in append dispatcher. Initial/unlinked Dine-in create, payment-only settlement and Delivery collection remain separate.
- Dine-in append uses immutable saved full-order snapshots and append UUIDs, frozen requests before send, one-at-a-time per-order dispatch, exact response correlation, and atomic order projection + acknowledgement watermark.
- The adapter reconciles newly saved tail add-ons transactionally, so an add-on saved during an in-flight append is retained and sent after the first exact acknowledgement.
- Core/table drift and outstanding local Dine-in payment/append state block remote table refresh and local table transfer. History reconciliation preserves pending operations; empty acknowledged watermarks survive and are not counted as pending when the order is synced.
- Native Chromium IndexedDB test includes a mocked Dine-in append. No Production API call or Production order/payment/table write was made.
- **PASS** POS Promotion [49578264781](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578264781), Offline History [49578265003](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578265003), Arrival/Layout [49578264748](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578264748). Local-Supabase PR run [49578265080](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578265080) was running at last check; workflow excludes log services.
- PR #61 remains Draft, open and unmerged. No merge, hosted DB change, deployment or live traffic change. User clarified no current Production orders and POS is serving in Production; not authorization for live test writes.
- **Never access Supabase Logs, Logs Explorer, Log Query or Log Ingestion. Zero usage.**

## Latest progress update — December 14, 2026 (response-correlation fixes implemented)

**Tested source/test head:** `aca84ad02e8e4c705889b5e5f0492dfa94a3c8c2` on Draft PR #61.

- Added forward-only migration `20261214130000_flame_chick_pos_operation_ack_correlation_v1.sql`. It binds a Dine-in append replay to the UUID stored in the exact order/revision history row, returns append correlation and attached payment identifiers, and returns Delivery payment order/request IDs on both initial success and idempotent replay.
- Updated the authenticated Order API to compare database response values against the requested append/payment/Delivery identities and amounts. Updated the Delivery collection UI to require exact full-balance confirmation before closing the modal.
- Added SQL, Deno route and POS UI regression assertions for exact identities, mismatches and idempotent retries.
- **PASS** push local-Supabase run `49306753357` (migrations plus Dine-in revision/payment/replay/table-release tests); **PASS** PR runs `49306766219`, `49306766279` and `49306766438`. The disposable Supabase stack excluded log services.
- The matching PR local-Supabase workflow `49306766284` initially hit a local port-54322 collision before migrations ran; rerun attempt 2 passed. All four required PR workflows passed on tested source/test head `aca84ad02e8e4c705889b5e5f0492dfa94a3c8c2`.
- The adapter remains storage-only and is not connected to the dispatcher. Native-browser IndexedDB verification remains outstanding. No Production writes, hosted Supabase changes, merge, deployment or live traffic change.
- Absolute zero Supabase Logs / Logs Explorer / Log Query / Log Ingestion usage.

## Latest progress update — December 14, 2026 (Phase 3 Step 3.2 adapter added)

**Implementation/test head:** c8ed7a9c5bb105ba3f44f72f2c7baaecc9cedbda on the existing Draft PR #61 branch.

- Phase 1 and Phase 2 remain implemented as described in the dated progress notes below.
- Phase 3 Step 3.1 pure operation-envelope helper remains in place (21 focused tests).
- Step 3.2 adds apps/flame-chick-pos/order-outbox-store.js, a storage-only adapter for the existing orders and queue IndexedDB stores. It preserves legacy fields/IDs, validates order and queue identity, writes projection + outbox in one transaction, protects Needs Review rows and pending operations, and retains an empty acknowledgement watermark.
- Added apps/flame-chick-pos/tests/order-outbox-store.test.cjs with 17 focused transaction-model tests and included it in apps/flame-chick-pos/package.json test:cloudflare. The pure outbox normalizer was also hardened against malformed versioned envelopes and inconsistent acknowledgement watermarks.
- The adapter is not loaded by index.html and is not connected to the sync dispatcher. No runtime flow changed; DB version remains 6; no SQL/API/hosted database changes were made.
- On this head, PR checks 49273239023, 49273238965 and 49273239006 passed. Disposable local-Supabase run 49273239091 completed successfully; all four PR workflows passed on this head.
- Node transaction-model adapter tests passed 17/17. Native Chromium IndexedDB verification is still unverified because headless Chromium could not start even on about:blank in this environment.
- Full detail and exact continuation steps: docs/handoffs/2026-12-14-pos-transactional-outbox-indexeddb-adapter.md.
- No merge, deploy, live traffic change, Production order/payment/table writes or hosted Supabase mutation. Absolute zero Supabase Logs / Logs Explorer / Log Query / Log Ingestion use.

## Earlier progress update — December 14, 2026 (operation map completed; response gaps subsequently closed)

The complete source-backed operation and acknowledgement matrix is in [POS operation-to-acknowledgement map](2026-12-14-pos-operation-acknowledgement-map.md).

- Mapped create, Dine-in append, Dine-in payment-only settlement, append-with-payment, and Delivery collection identities/revisions and acknowledgement evidence.
- The source audit initially found three response-correlation gaps: append request UUID not echoed; append-plus-payment identifiers omitted by the Order API; Delivery collection order/request IDs omitted on first success and replay. **These gaps are now closed** by the forward-only migration `20261214130000_flame_chick_pos_operation_ack_correlation_v1.sql`, the authenticated Order API validators and the POS full-balance acknowledgement checks. See the newer response-correlation progress section above.
- The adapter must still not be wired alone: the legacy dispatcher deletes queue rows rather than acknowledging sequence operations, and legacy conversion does not freeze a fully built V3 request.
- Scheduled cancellation and server-linked table-transfer command semantics remain unresolved; `statusQueue` remains a separate workflow.
- The acknowledgement fix was validated using GitHub Actions and disposable local Supabase; no hosted database or Production order/payment/table data was changed.
- Next safe work: freeze replay-ready operation payloads; native-browser IndexedDB validation; then migrate persistence and dispatcher together one command at a time.
- No Supabase log services were accessed. All previously stated scope boundaries remain in force.

## Progress update — 2026-12-13 (Phase 1 + Phase 2 implemented and validated)
**Latest tested source/test head:** `74c2e41948aca3366187627397a69c2f6313ea8d` (the PR head may move again as these handoffs are refreshed).  
**PR #61:** Open, Draft, unmerged; base remains `release/pos-rider-delivery-optimization-2026-11-28`.  
**State:** Phase 1 Dine-in payment-only settlement and all Phase 2 local outbox durability corrections are implemented. All four latest CI gates passed.

- **PASS — `49082466175`** POS Offline History Reconciliation Regression; includes source checks, Deno API type check and authenticated Order API route tests.
- **PASS — `49082466194`** Full POS Cloudflare/UX suite, public asset build and non-deploying Worker bundle validation. Includes the recovery filter and atomic receipt tests.
- **PASS — `49082466181`** POS Session and Dine-in Production Promotion checks, full POS/release regression, public asset build and non-deploying Worker bundle validation.
- **PASS — `49082466168`** Disposable local-Supabase Dine-in revision/payment recovery regression. The workflow started local Supabase with log services excluded, applied the full migration history, exercised served-check settlement/idempotent replay/table-release integration, and stopped the local stack.
- Phase 2 includes strict recovery for the legacy receipt-confirmation split-write window: only POS Takeaway/Delivery rows in the exact confirmed-but-unsynced Pending state, with a valid stable sync UUID, local revision, V3 catalog publication/version and non-empty items, no server order ID and no existing sync error are requeued. Drafts, Dine-in, synced/server-linked, terminal, Needs Review and malformed records are excluded. New receipt confirmations now persist `receiptConfirmedAt`.
- **Phase 3 Step 3.1:** a deterministic pure operation-envelope helper and focused tests are implemented and included in `test:cloudflare`; not yet loaded by the POS runtime. Step 3.2 IndexedDB adapter is next. Design: `docs/handoffs/2026-12-13-pos-shared-outbox-contract-design.md`. **Phase 4** trusted historical catalog/Delivery configuration snapshots has not started.
- Staff offline access remains explicitly deferred.
- All validation used GitHub Actions and a disposable local Supabase stack. No hosted Supabase migration/write, Production order/payment/table mutation, merge, deploy, or Cloudflare traffic change occurred. No Supabase Log/Logs Explorer/Log Query/Log Ingestion was accessed.

An earlier rerun failed only because a static test over-escaped its match for the helper call; that test now uses direct source-string checks. The four PASS runs listed above include the correction.

---

## Progress update — 2026-12-13 (Phase 1, Phase 2 and Phase 3 Step 3.1)
**Current source/test head at handoff refresh:** `5e13cd8980ef0434d46a58e33fe46e4f8a067587`. PR #61 remains open, Draft and unmerged.
- Phase 1: Dine-in payment-only settlement implemented and validated with API/SQL replay tests.
- Phase 2: Takeaway/Delivery order+outbox atomic commit and strict recovery for proven confirmed orphaned receipts implemented; drafts excluded.
- Phase 3 Step 3.1: deterministic pure helper `apps/flame-chick-pos/order-outbox.js` and 21 tests are implemented; test file is in `test:cloudflare`. The helper is not loaded by POS runtime yet.
- Phase 3 Step 3.2: transactional IndexedDB adapter is the next step. Keep existing queue snapshots and Dine-in append/payment fields dual-readable until proven.
- Phase 4 historical catalog/Delivery configuration version snapshots not started.
- Staff offline access explicitly deferred.
- Latest branch CI status and run IDs are in `docs/handoffs/2026-12-13-pos-shared-outbox-contract-design.md`. The last full disposable local-Supabase Dine-in payment/replay run `49082466168` passed; Step 3.1 changes no SQL or database schema.
- No main/release changes, hosted Supabase writes, Production mutations, merge or live deployment. The branch automation's review Worker workflow is version-only; no Production traffic change.

---

## Repository and scope
- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Working branch: `fix/pos-dinein-table-amendments-2026-12-09`
- Existing draft PR: [#61](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61)
- Base: `release/pos-rider-delivery-optimization-2026-11-28`
- POS app: `apps/flame-chick-pos`
- The initial source/test head before this plan: `13eab79ad5105913432b24a0ea8a86bcd6b5c826`; PR branch head at plan start: `3aac2b7c0f828f8d92e5b6a8cd888331e39dcaf4` (three documentation-only commits after source/test head).

This plan improves order persistence, synchronization, idempotency, and recovery across Dine-in, Takeaway, and Delivery. Work is incremental; do not combine unrelated UI or platform work into the patch.

## Non-negotiable constraints
1. **Never access Supabase Logs, Logs Explorer, Log Query, or Log Ingestion.** Zero log-query usage. GitHub Actions workflow results are allowed; Supabase log surfaces are not.
2. Work only on the current POS feature branch / PR #61. Do not modify `main`, release branches, Website, Admin, Rider, or Production Worker traffic.
3. Do not merge, promote, deploy, or change live traffic without explicit user approval.
4. No Production test orders, payment collections, order mutations, or table mutations. The review Worker alias uses live Production Supabase and is not a safe write-test environment.
5. No Vercel attempts, paid plan upgrades, new staging Supabase project, synthetic Production seed data, or project rebuilds.
6. Keep the current single-terminal POS model. Do not introduce multi-device leases, device registration, table locks, or distributed coordination infrastructure.
7. Online Delivery behavior remains unchanged: Rider marks Delivered; an authorised cashier/manager/admin/owner records payment. Never collect Delivery payment when Rider reports delivery.
8. Dine-in additions remain append-only. Do not print, dispatch, or send a new kitchen/KOT ticket for later additions.
9. Existing identity, role checks, authoritative server pricing, exact acknowledgement, and payment idempotency are security boundaries. Do not replace them with blind trust in the browser.
10. **Staff offline access is out of scope and deferred.** Do not implement persisted offline staff grants, offline login, role caching, token changes, or an offline application shell as part of this work.

## Audit findings this plan addresses
- **Dine-in payment-only conflict:** When an existing server-linked Dine-in check has no pending append, the POS currently uses the normal full-order sync path to send payment at the current local revision. The database checks the existing revision's request fingerprint before reaching its payment handler. If the reconstructed order content does not exactly reproduce the original fingerprint, it returns `POS_ORDER_REVISION_CONFLICT` ("This revision was already used with different order details.") and never processes the payment. The current client-side `serverOrderMatchesSyncPayload` matcher is incomplete: it does not compare all canonical fingerprint inputs (including catalog publication/version, schedule/prepare/kitchen timing, and original POS-created timestamp). This makes a false "unchanged" decision possible. The exact mismatching request-hash field for prior Table 2 / Table 5 cases has not been proven.
- **Takeaway/Delivery local commit gap:** Initial order receipt finalization writes the local order row and sync-queue row in separate IndexedDB transactions. A crash between them leaves a locally committed order without an outbox entry, so the normal queue-driven sync scan may never send it.
- **Different persistence contracts:** Dine-in has an atomic local order/outbox helper and an append-operation queue; Takeaway and Delivery currently queue full-order snapshots. Recovery logic is therefore uneven.
- **Catalog / Delivery configuration drift:** A legitimate order saved offline may be rejected after catalog publication, Delivery-area active state, or fee settings change. Server-authoritative pricing and configuration checks should remain; future correction should validate a stable historical order snapshot/reference rather than trust client prices or strand legitimate sales.
- **Offline staff session limitation:** Cold restart while offline is not supported because role restoration depends on online Auth/staff verification. This is acknowledged but intentionally deferred.

## Target operating contract
For every order type, the POS must persist local intent before attempting network sync:
- A stable local order identity is retained across reconnects/retries.
- The local order projection and every command required to produce the next server state are durably committed together.
- Each command carries a stable idempotency/request ID and an order-local sequence/revision.
- Retry is at-least-once from the client but exactly-once in its server-side effect through idempotency.
- The server confirms the exact order identity, operation ID, amount/revision, resulting status, and balance. A transport success alone is not sufficient.
- An ambiguous result remains visible and recoverable; never silently discard an operation, create a replacement order, or duplicate a payment.
- Operations for one order run sequentially. Independent orders may sync separately. No multi-device coordination is introduced.

## Implementation sequence

### Phase 1 — Dine-in payment-only settlement (highest priority)
**Goal:** Settle an already-synced open Dine-in order without re-submitting or mutating its order-content revision.

1. Add a dedicated, explicit Dine-in payment/close operation in the authenticated POS Order API contract. It must be separate from normal order-content sync and separate from Delivery's `collect_payment` RPC.
2. The server must resolve the existing order by immutable server order UUID plus local order identity and branch/restaurant scope; derive actor and role from the verified Auth user.
3. Validate Dine-in fulfillment, an allowed unpaid status (including the supported Served state), exact expected current local/server revision, exact current total and remaining balance, allowed payment method, positive amount, and a stable payment request UUID.
4. Process payment and order completion atomically in the database. Persist/replay the exact payment request identity so an identical retry returns the same acknowledgement and never creates a second ledger row. Reuse of the same request ID with different order/amount/method must be rejected.
5. The operation must not replace order items, rewrite canonical order content, bump the order revision, or re-run the initial order request fingerprint comparison.
6. Only acknowledge success when the exact order ID, payment request ID, amount, method, completed status, paid status, and zero balance are returned.
7. Keep local Paid/closed state and table release durable before sending; do not recollect. Preserve `needs_review` and manager reconciliation for uncertain mismatches.
8. Extend disposable local-Supabase SQL tests and POS integration tests for:
   - Existing synced Dine-in check with no additions → payment/close.
   - Identical request retry and lost acknowledgement → one payment row / one completion event.
   - Same request ID with changed amount/method/order → rejection.
   - Wrong order, branch, fulfillment, revision, balance, or role → rejection.
   - Served/unpaid settlement is allowed; already paid/completed cannot collect again.
   - Pending append operations still run in order, with payment on the last append; the payment-only operation is used only when no append is pending.
9. Correct the client matcher to include every canonical request-hash input so it cannot misclassify changed order content as unchanged. This matcher is a guard, not a substitute for the dedicated payment-only contract.

**Safety:** The existing Delivery-only `collect_payment` endpoint must not be repurposed for Dine-in. A code-only workaround that blindly accepts any same-revision payment is not acceptable.

### Phase 2 — Atomic Takeaway/Delivery local order + outbox commit
**Goal:** Eliminate the crash window between saving a confirmed local order and its sync queue row.

1. Use the existing `persistPosOrderAndQueue(order, true)` IndexedDB transaction (or an equivalent transaction that includes both stores) in the initial Takeaway/Delivery receipt-finalization path.
2. Keep the existing receipt confirmation, idempotency identity, role checks, pricing, printing behavior, and Online Delivery collection lifecycle intact.
3. Treat transaction completion as the local commit boundary. If it aborts, do not claim the order is durably queued or start sync/print flows that assume the commit succeeded.
4. On startup/reconciliation, detect any historical eligible confirmed local order with no queue row and recover it only when its saved state proves that it was committed/confirmed and has a valid identity/payload. Never requeue a draft or already completed/cancelled order.
5. Add a true IndexedDB transaction test that verifies both stores commit together or neither does; do not rely only on call-order mocks.

#
### Step 3.2 integration blocker — direct runtime write inventory
- Read-only source audit of index.html at c8ed7a9 found 11 direct queue mutation statements plus bulk backup restore. They span scheduled order transitions, Dine-in table transfer, terminal/paid cleanup, draft cleanup, payment and history reconciliation, direct Delivery create completion, retry, and backup import.
- Existing persistPosOrderAndQueue remains an atomic raw-snapshot writer and must become envelope-aware. Queue readers/UI counts must exclude empty watermark envelopes.
- Each write/delete must be assigned to a safe immutable operation or exact acknowledgement before runtime integration; no mechanical delete/put replacement is safe. See docs/handoffs/2026-12-14-pos-transactional-outbox-indexeddb-adapter.md.
- No runtime integration was started as part of this audit.

## Phase 3 — Common durable order-operation/outbox contract
**Goal:** Standardize the infrastructure without flattening fulfillment-specific business rules.

- Model local orders as the current UI projection plus an ordered list of immutable operations.
- Operations include initial create, Dine-in append, Dine-in payment/close, and supported non-Dine-in confirm/update events. Each has a stable operation UUID, operation type, local order ID, base/result revision where applicable, payload fingerprint, creation time, and state.
- Do not rewrite history in-place; retry the same operation ID and same payload. A changed payload requires a new operation or explicit Manager Review.
- Keep order sequencing and per-order serialization; do not add multi-terminal locks.
- Migrate one order type at a time with backward compatibility for existing local IndexedDB rows. Keep Dine-in append semantics and Delivery lifecycle unchanged.
- Add recovery/replay tests for mixed Dine-in, Takeaway, and Delivery orders saved offline, refreshed, and reconnected.

### Phase 4 — Historical catalog and Delivery configuration validation
**Goal:** Preserve secure server validation while allowing an offline-created order to settle under the rules that were valid when it was accepted locally.

- Capture catalog publication ID/version and Delivery configuration version/fee snapshot at order creation.
- Define server policy for historical snapshots (immutable retained publication or server-verifiable signed snapshot/reference and a bounded acceptance window).
- Validate product/deal IDs and historical prices against the referenced trusted snapshot; never trust a client-submitted total.
- For Delivery, validate the original area identity, name/fee/selection snapshot against a trusted historical config version. Do not silently substitute a new fee or permit an inactive area for new orders.
- Return explicit conflict classifications so a valid historical order is not confused with an invalid or tampered order.
- Keep this phase separate from the initial transaction and payment fixes.

### Phase 5 — Shared regression / release gate
Run and record:
- Dine-in create, append-only add-ons, payment-only settlement, retries, lost response and table release.
- Takeaway and Delivery confirmed local commit atomicity, queued retry, and no missing outbox.
- Mixed fulfillment orders created offline on an already-authorised live tab, reload/restore, reconnect/replay, and no duplicate orders or payments (no staff cold-offline test in this phase).
- Catalog/area changes between save and sync.
- Existing website ordering, rider delivery/payment responsibilities, printing, KOT rules, roles, and POS history regressions.
- Full POS promotion, offline-history, arrival/layout, and disposable local-Supabase integration workflows.

## Deferred work
- Offline staff authentication, cached role grants, cold offline start after browser restart, token/refresh behavior, and static app-shell/service-worker caching.
- Any Electron/local database migration.
- Multi-device / multi-terminal conflict management.
- Changes to Website, Admin, Rider, or Delivery payment semantics.

## Completion gates
A phase is not complete until its source changes and regression tests pass, the new-chat handoff records the exact implementation/test head, and no Production or out-of-scope changes occurred. Do not merge or deploy from this plan; ask the user for separate approval after review and safe acceptance testing.
