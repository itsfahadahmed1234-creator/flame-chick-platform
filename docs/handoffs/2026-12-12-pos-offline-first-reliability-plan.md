# POS offline-first reliability correction plan
**Date:** 2026-12-12  
**Status:** Approved implementation plan; work begins on the existing isolated POS PR branch.  
**Owner direction:** Staff offline access is explicitly deferred and is not part of this plan.

## Progress update — 2026-12-13
**Reviewed source/test head:** `d0a89d530c8c7ac2141919042a7eab00f5d4a2f4` (subsequent commits in the branch may update documentation only).  
**PR #61:** Open, Draft, unmerged.  
**Implementation status:** Phase 1 client/API/database code and Phase 2 atomic local outbox commit are implemented on this branch. Full local-Supabase SQL validation and the promotion gate are not yet confirmed.

- Phase 1: dedicated `flame_chick_pos_settle_dinein_payment(jsonb)` migration, authenticated `settle_dinein_payment` Order API action, and client payment-only retry branch are present. Payment-only retry does not resubmit order content or increase the order revision. Dine-in append-plus-payment still uses the existing append operation path.
- Phase 1 coverage: new authenticated Deno API test and disposable SQL regression covering Served/unpaid settlement, no item/revision mutation, exact replay, changed request details, stale revision, cross-order key reuse, wrong balance, and Rider denial.
- Phase 2: Takeaway/Delivery receipt confirmation now calls the existing `persistPosOrderAndQueue(current,true)` transaction helper instead of writing `STORES.orders` and `STORES.queue` separately. A transaction test covers both-store commit and abort.
- Pending part of Phase 2: no legacy orphaned confirmed-order recovery has been implemented yet. It must only recover proven receipt-confirmed orders, never drafts.
- Phase 3 common operation/outbox architecture and Phase 4 historical catalog/Delivery-configuration snapshots have not started.
- Staff offline access, offline staff grants, cold-offline login/start and app-shell caching are explicitly deferred.

**CI on source/test head `d0a89d530c8c7ac2141919042a7eab00f5d4a2f4`:**
- PASS — run `49081879791`, POS Offline History Reconciliation Regression. Node source regressions, Order API Deno type-check and mocked Auth/POS/Website route tests all passed.
- PASS — run `49081879863`, POS Arrival Chime and Compact Inbox Status. Full POS Cloudflare/UX regression suite, public POS asset build and Wrangler bundle validation (no deployment) passed.
- PENDING — run `49081879824`, POS Session and Dine-in Production Promotion Checks.
- PENDING — run `49081879847`, QA POS Dine-in Revision and Payment Recovery on Local Supabase. This is the disposable local database test; no hosted Supabase is used.
- An earlier attempt failed because a new static test expected the wrong literal location for the composed sync action; that assertion was corrected. The latest two PASS runs include the correction.

No source or test has been pushed to `main` or the release branch. No merge, Production deployment, Worker traffic change, hosted Supabase write, or Supabase Log/Logs Explorer/Log Query/Log Ingestion access has occurred.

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

### Phase 3 — Common durable order-operation/outbox contract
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
