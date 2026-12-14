# Flame Chick POS — Phase 3 Step 3.2 transactional outbox adapter handoff
**Date:** December 14, 2026  
**Status:** Adapter and regression suite added; response-correlation SQL/API/client fixes implemented and validated. Runtime integration has not started.  
**Read this after the current continuation handoff when resuming this work.**

## Repository / branch / PR
- Repository: itsfahadahmed1234-creator/flame-chick-platform
- Branch: fix/pos-dinein-table-amendments-2026-12-09
- PR: [#61](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61) — open, Draft, unmerged.
- Base: release/pos-rider-delivery-optimization-2026-11-28
- Implementation/test head for this adapter: c8ed7a9c5bb105ba3f44f72f2c7baaecc9cedbda.
- Latest source/test head for response correlation: aca84ad02e8e4c705889b5e5f0492dfa94a3c8c2. Re-check PR head and file SHAs before editing.
- No new branch, project, Supabase project, or application was created.

## User direction / scope
The user approved continuing the offline-first reliability correction plan and explicitly deferred staff offline access. Do not add persisted offline staff grants, offline login, cold offline startup, role cache/token changes, or service-worker/app-shell work.

The goal remains one reliable offline-first local ordering and synchronization foundation for Dine-in, Takeaway and Delivery. Do not flatten their separate business rules. Continue incrementally in the existing POS codebase.

## Completed before this handoff
1. **Phase 1 — Dine-in payment-only settlement:** a dedicated idempotent Dine-in settlement command was implemented. It avoids resubmitting an already-used order-content revision when closing an existing server-linked Dine-in check without new items. It is separate from the Delivery-only collection endpoint. Exact retry identity and authenticated staff/branch checks are preserved.
2. **Phase 2 — atomic Takeaway/Delivery receipt persistence:** confirmed local order and queue writes use the existing persistPosOrderAndQueue two-store IndexedDB transaction. Strict legacy recovery only restores proven receipt-confirmed pending Takeaway/Delivery orders with valid identity/payload; drafts and uncertain/review/terminal rows are excluded.
3. **Phase 3 Step 3.1 — pure operation envelope:** apps/flame-chick-pos/order-outbox.js plus 21 focused tests were added earlier. It preserves legacy request IDs, fingerprints immutable payloads, orders create/append/payment/Delivery collection operations, and checks exact acknowledgements.

## Step 3.2 — adapter now added (not wired to runtime)
### New files
- apps/flame-chick-pos/order-outbox-store.js
- apps/flame-chick-pos/tests/order-outbox-store.test.cjs (17 focused tests)

### Updated files
- apps/flame-chick-pos/order-outbox.js: strict validation of versioned envelope shape and acknowledgement watermark. It now rejects a missing operations[] array, missing or inconsistent acknowledgement sequence/ID, and re-use of the immediately acknowledged operation ID in the pending sequence.
- apps/flame-chick-pos/package.json: the new adapter suite is included in test:cloudflare.

### Adapter contract
The adapter is a UMD/CommonJS module. It takes the existing IndexedDB database handle, existing orders and queue store names, and the pure FlameChickPosOrderOutbox helper.

It exposes:
- persistOrderAndQueue(order, queued)
- ensureEnvelope(localOrderId)
- appendOperation(localOrderId, nextOrder, operation)
- updateOperation(localOrderId, operationId, changes, orderChanges)
- acknowledgeOperation(localOrderId, acknowledgement, orderChanges)
- read(localOrderId)

Implementation safeguards:
- Uses one IndexedDB transaction over the existing orders and queue stores. No new store, schema version bump, SQL migration, API endpoint, or server contract was added.
- Does not await inside an IndexedDB transaction. It reads both rows, performs synchronous validation/mutation in request callbacks, stages writes in the same transaction, and resolves only on transaction completion.
- Verifies local order identity and stable sync UUID match the queue row.
- Preserves compatibility mirror fields, legacy payloads, stable create/append/payment request IDs, retry data and operation fingerprints.
- Legacy Needs Review rows remain legacy and are not guessed into sendable operations. Existing review records are protected from queue deletion and operation promotion until explicitly reconciled.
- Missing queue rows are not recreated by ensureEnvelope; orphan recovery remains restricted to the separate Phase 2 receipt-confirmation evidence check.
- Pending operations cannot be deleted by a queued=false save.
- Empty acknowledged versioned envelopes are retained as per-order sequence watermarks, so later operations do not restart at sequence one. The future dispatcher/UI integration must treat an envelope with no pending operations as not pending, rather than relying only on row existence.
- Acknowledgement mismatch leaves the operation in place; a lost local acknowledgement transaction leaves the same operation ID and payload to replay.
- No multi-terminal leases or device registry were added.

### Adapter regression coverage
The 17 tests cover:
1. Receipt confirmation creates the stable create operation with the order.
2. Transaction abort commits neither the order nor the outbox.
3. Legacy Dine-in append conversion retains its request ID, revision and full payload.
4. Existing Needs Review rows are not auto-converted.
5. Queue mirror updates preserve existing operation array and acknowledgement watermark.
6. New operation sequence follows the last acknowledgement.
7. Duplicate operation IDs are rejected.
8. Retry metadata may change without changing operation ID, payload or fingerprint.
9. Lost local acknowledgement commit leaves the operation available for exact replay.
10. Exact acknowledgement advances the sequence and allows a subsequent operation.
11. Mismatched acknowledgement does not consume the operation.
12. Legacy pending create cannot be removed before acknowledgement.
13. A no-pending legacy row becomes an empty sequence-watermark envelope.
14. Needs Review queue rows cannot be deleted.
15. Needs Review orders without queue rows are not promoted to creates.
16. Missing queue rows are not invented by ensureEnvelope.
17. Identity mismatch and malformed versioned envelope abort without mutating records.

Manual focused command (from apps/flame-chick-pos):
    node --test tests/order-outbox-store.test.cjs

The adapter suite passed 17/17 in the local Node transaction model before this handoff. The pre-existing pure helper suite contains 21 tests.

**Native-browser caveat:** a Chromium IndexedDB smoke harness was attempted, but headless Chromium failed to start even with about:blank in this environment. Therefore browser-native IndexedDB verification is not claimed. The adapter tests use a transactional IDB model; the browser test remains an acceptance gap.

## CI on implementation/test head c8ed7a9
PR workflow checks:
- [49273239023 — POS Offline History Reconciliation Regression](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49273239023): completed / success.
- [49273238965 — POS Arrival Chime and Compact Inbox Status](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49273238965): completed / success.
- [49273239006 — POS Session and Dine-in Production Promotion Checks](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49273239006): completed / success.
- [49273239091 — QA POS Dine-in Revision and Payment Recovery on Local Supabase](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49273239091): in progress at last check. It starts a disposable local Supabase stack with log services excluded, applies migration history, runs SQL/API revision/payment/idempotent replay tests, and stops the local stack. Confirm the final conclusion before declaring this head fully validated.

All four PR workflows completed successfully on implementation/test head c8ed7a9.

## December 14 response-correlation fixes — implemented and validated

Forward-only migration: `supabase/migrations/20261214130000_flame_chick_pos_operation_ack_correlation_v1.sql`.

- Dine-in append same-revision replay now verifies that the submitted `amendment_request_id` matches the `pos_dine_in_items_added` history row for the same order, target revision and base revision. Wrong request UUID returns `POS_DINE_IN_APPEND_REQUEST_MISMATCH`; the Order API maps it as a conflict.
- Successful `sync_pos_order` responses now include `amendment_request_id` for append and the payment `request_id`, `amount`, `payment_method` and `payment_id` when an attached payment was processed. The Order API validates each returned value against the prepared request before acknowledging it to the client.
- Delivery collection SQL now includes canonical `order_id` and `request_id` on first success and idempotent replay. The Order API validates exact request identity, amount, method, payment UUID and the resulting full/partial financial state. The POS full-balance modal verifies exact order/request/amount/method/payment identity plus completed/paid/zero-balance status.
- SQL integration coverage now asserts append and attached-payment correlation, rejects a different append UUID at a used revision without duplicate lines/payments, and asserts Delivery first-success/replay fields. Deno route tests cover exact success/replay and response mismatches; a POS UI source regression asserts the full-balance acknowledgement checks.
- **Current-head validation:** push local-Supabase workflow `49306753357` passed: full migration history applied, Dine-in revision/payment/idempotent-replay/table-release tests passed, temporary stack stopped. Three PR checks on the same head passed: `49306766219` Offline History/Order API, `49306766279` POS Session/Dine-in Promotion, and `49306766438` Arrival/Inbox Layout.
- The matching PR local-Supabase workflow `49306766284` initially failed before migration because a parallel workflow already occupied local port `54322`; this was an infrastructure port collision, not a SQL assertion failure. Rerun attempt 2 passed. All four required PR workflows passed on tested source/test head `aca84ad02e8e4c705889b5e5f0492dfa94a3c8c2`.
- No hosted Supabase changes, Production writes, Worker deployment or traffic change occurred. Local validation ran with Supabase log services excluded.

## Critical current state — runtime unchanged
- order-outbox.js and order-outbox-store.js are not loaded by index.html.
- The shared dispatcher does not yet consume operations[].
- Existing POS sync flow continues using its old queue/snapshot and Dine-in append/payment adapters.
- No runtime behavior changed from this Step 3.2 work.
- Existing DB version remains 6; no store/schema migration.
- No Production orders, payments, tables, hosted Supabase state, live Worker traffic, or deployment was changed.
- PR #61 remains Draft/open/unmerged.


## Read-only runtime write-path inventory completed (source head c8ed7a9)
An audit of apps/flame-chick-pos/index.html found 11 direct queue mutation statements across the current runtime, plus the bulk backup-restore path. These must be accounted for before the new adapter is connected:

- Queue put / mirror update paths: checkScheduledOrders (line 3629), cancelScheduledOrder (4669), assignScheduledTable (4703), sendScheduledToKitchenNow (4728), transferActiveDineCheckToTable (4853), retryLocalOrderSync (6906).
- Queue deletion paths: openOrStartTable after remote terminal/paid verification (4917); saveLocalOrder while saving an editable draft (5337); reconcileAlreadyPaidPosOrder after its payment checks (5491); flameChickCreatePosDeliveryOrder after the Delivery create API response (6661); reconcileLocalHistoryOrders after history reconciliation (7426).
- Bulk local backup restore clears and recreates queue rows (6296). The restore path must preserve a versioned envelope or safely convert a legacy row; it must not strip operations/watermarks.
- Order-only writes requiring review alongside those queue paths: openOrStartTable (4916/4921), saveLocalOrder (5327), reconcileAlreadyPaidPosOrder (5490), flameChickCreatePosDeliveryOrder (6660), openRemoteDineInCheck (7179), and reconcileLocalHistoryOrders (7425).
- The existing persistPosOrderAndQueue helper (2616-2624) is atomic but currently writes the raw order object to queue. It must become envelope-aware before it can be used after runtime outbox migration.
- Queue readers and sync UI currently count/read queue rows. Empty envelopes retained for acknowledgement watermarks must be excluded from pending counts and dispatcher candidates.

These paths have different meanings. A status/table edit may need a new immutable status command; a server-confirmed create/payment must consume only the exact matching operation acknowledgement; a draft delete must not delete committed work; and reconciliation must not clear an operation merely because a related server row exists. Do not mass-replace direct calls with persistOrderAndQueue or queued=false.

Runtime integration remains blocked until each path has an explicit operation/ack mapping, legacy dual-read behavior, and regression coverage. The dispatcher must continue using the existing sync coordinator and per-order ordering; do not create a second worker.

## December 14 operation/acknowledgement map — response contract fixes validated; runtime still gated

Read the dedicated [operation-to-acknowledgement map](2026-12-14-pos-operation-acknowledgement-map.md) before touching the dispatcher.

The request identity and acknowledgement rules are now implemented in the forward-only migration `20261214130000_flame_chick_pos_operation_ack_correlation_v1.sql` and the Order API/client:
- Initial Takeaway/Dine-in/Delivery `sync_pos_order` create uses `syncOrderId` as `local_order_id`, with the exact requested `local_revision` and server idempotency key `flame-chick-pos-${local_order_id}`. Takeaway/Dine-in initial payment remains embedded in this one create operation.
- Dine-in append uses persisted `requestId` as `amendment_request_id`; success returns it, and same-revision replay verifies it against the exact order/revision audit history row. Wrong UUID reuse is rejected.
- Dedicated `settle_dinein_payment` retains its separate exact payment acknowledgement.
- Append-plus-payment now returns append and payment correlation fields; the Order API compares request ID, amount, method and payment UUID against the prepared command before returning success.
- Delivery collection SQL now returns canonical order/request IDs on first success and idempotent replay. The API and POS modal validate exact request identity, amount, method, payment UUID and financial state. Delivery collection remains an Online Orders modal flow, not a local POS outbox row.

Validated source/test head: `aca84ad02e8e4c705889b5e5f0492dfa94a3c8c2`.
- PASS — push local-Supabase run `49306753357`: full migration history applied and Dine-in revision/payment/idempotent replay/table-release tests passed; log services excluded and temporary stack stopped.
- PASS — PR runs `49306766219`, `49306766279`, `49306766438`.
- The matching PR local-Supabase run `49306766284` initially hit a port-54322 collision due to a parallel runner; it was rerun after the push job ended. Check the latest rerun state if PR required checks are being considered.

Remaining integration blockers:
- The old dispatcher still deletes queue rows without calling `acknowledgeOperation()`; adapter-only wiring is unsafe.
- `wrapLegacyQueueRow()` still wraps a mutable order projection for create, not the exact frozen V3 HTTP request.
- The existing direct Delivery-create helper has no in-file call sites; do not treat it as the active path.
- Scheduled-order cancellation and server-linked table transfer remain unresolved command semantics.
- Remote terminal/paid checks and History reconciliation do not prove a specific queued request ID; they must not acknowledge or delete a pending operation.

## Next exact steps
1. Re-check PR #61 and the rerun of the infrastructure-blocked PR local-Supabase job; current-head push local-Supabase, POS History/Order API, POS Promotion and Arrival/Layout checks passed.
2. Keep the native-browser IndexedDB transaction/reload regression as an open acceptance gate; headless Chromium previously could not start even on `about:blank`.
3. Freeze the exact V3 route and canonical request payload for initial create, append, and append-with-payment; do not persist a mutable order projection as the immutable network request.
4. Do not wire the adapter alone. Migrate the persistence helper, dispatcher, atomic acknowledgement/order projection transaction, queue readers and pending UI counts together for one operation kind; preserve legacy dual-read.
5. Resolve the separate scheduled-cancellation and server-linked table-transfer semantics before adding commands. Keep Delivery collection outside the local-order dispatcher until server-origin Online Order durability is designed.
6. After these gates pass, migrate one operation kind at a time. Keep Phase 4 historical catalog/Delivery configuration trust separate.
## Business rules and safety boundaries
- Dine-in add-on Save Table is append-only database sync; never print/re-send KOT or send added items to kitchen again.
- Dine-in payment-only close is its own idempotent settlement; do not resend the entire order at an already-used revision.
- Delivery remains Rider Delivered, then cashier/authorized POS staff collects payment. Never collect during Rider delivery.
- Existing Cashier/Manager/Admin/Owner POS authorization and server-side pricing/role checks remain authoritative; Rider is not made a POS order creator by this work.
- Single POS terminal; no leases/distributed multi-device sync.
- Keep existing Production Needs Review orders untouched. The known Table 2 and Table 5 local Paid/Completed but server New/Unpaid cases must not be blindly retried or collected again; reconcile only through a separately approved, evidence-based process.

## Absolute constraints — repeat in every handoff
- **NEVER access Supabase Logs, Logs Explorer, Log Query, or Log Ingestion. Zero usage.**
- Do not perform Production order/payment/table writes or hosted Supabase changes.
- No merge, production Worker deploy/promotion/live traffic changes without separate explicit user approval.
- No Website/Admin/Rider/main/release changes.
- No Vercel attempts, paid upgrades, new/staging Supabase project, or project rebuild.
- Staff offline access stays deferred.
