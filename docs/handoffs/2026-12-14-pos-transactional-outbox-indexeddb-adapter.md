# Flame Chick POS — Phase 3 Step 3.2 transactional outbox adapter handoff
**Original date:** December 14, 2026  
**Status:** Updated December 15. The Takeaway create-only and server-linked Dine-in append outbox dispatchers are wired as separate operation-specific slices. Initial/unlinked Dine-in create, payment-only settlement and Delivery collection remain separate/legacy paths.  
**Read this after the current continuation handoff when resuming this work.**

## December 16, 2026 — current operation integration update

The storage adapter is now used by all normal create routes as an operation store, not just a storage-only Takeaway/append foundation. Dedicated Dine-in initial-create, Takeaway create and Delivery create dispatchers now freeze requests before POST and atomically acknowledge the order projection plus sequence watermark. Dine-in append and payment-only settlement remain separate operation-specific dispatchers. The adapter's acknowledgement transaction also exposes the next Dine-in append or settlement when a create finishes while the table has newer local work.

Delivery create uses the V3 Delivery payload and remains unpaid until Rider Delivered; Cashier collection stays in Online Orders. Scheduled order transitions and paid-order recovery use the same adapter helper to avoid replacing a versioned queue envelope with an order snapshot or splitting an order update and queue delete.

**Validated source/test head:** 5c0b21b510f8436bdfe04fe7866ac952f337fa31. All four PR workflows passed: Promotion 49719169934 (native Chromium IndexedDB and non-deploying Worker validation), Offline History 49719169987, Arrival/Layout 49719169997 and local-Supabase 49719170010. The local workflow excluded log services, used a disposable stack and stopped it.

Remaining separate audit: backup restore, scheduled cancellation/send-now semantics, server-linked table transfer/cancel, statusQueue and any remaining direct IndexedDB mutation. Do not assume these are generic outbox commands. See [December 16 fulfillment integration handoff](2026-12-16-pos-fulfillment-outbox-integration.md).

## December 15, 2026 — first Dine-in append runtime slice integrated

**Current tested source/test head:** `51e42b3bc6b524c71879ef6771dd6adb88c0fa5b`. PR #61 remains open, Draft and unmerged.

- The pre-existing Takeaway create dispatcher remains wired; this step adds a separate dispatcher for **server-linked Dine-in append** only.
- Each append request is built from its immutable `fullOrderSnapshot`, append delta, full order lines, saved base/target revisions and stable append UUID. It is attached to the outbox before send; retry reuses the exact descriptor.
- The dispatcher sends one append at a time per order, validates the exact server order UUID, fulfillment, append request UUID and target revision, and validates exact full-balance payment evidence when payment is attached to the final append.
- The adapter appends newly saved tail revisions into the existing versioned envelope in the same IndexedDB order+queue transaction. Acknowledgement updates the latest order within that transaction, pops only the acknowledged append, and advances the sequence watermark atomically. An add-on saved while an earlier append is in flight is preserved and dispatched next.
- Non-additive core-field drift is rejected. Local table transfer and remote table refresh are blocked while pending append/revision/payment commands remain. History reconciliation preserves pending operations and acknowledgement watermarks; it does not infer acknowledgement from a matching server history row alone.
- Queue counts ignore empty acknowledged envelopes for synced orders. Needs Review rows remain protected.
- Native Chromium / IndexedDB verification includes a local Dine-in append fixture and mocked request sender; no request reaches Production.
- **PASS** current Promotion [49578264781](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578264781), Offline History [49578265003](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578265003), Arrival/Layout [49578264748](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578264748), and push Offline History [49578250974](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578250974). PR disposable local-Supabase run [49578265080](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578265080) was still in progress at last check; it excludes log services and uses a disposable local stack.
- Initial/unlinked Dine-in create remains on the legacy create path; payment-only settlement remains the dedicated endpoint; Delivery collection remains in Online Orders. Scheduled cancellation and table-transfer command semantics are not migrated.
- No Production orders/payments/table writes, hosted Supabase changes, merge or deployment. User clarified there are no Production orders and POS is serving in Production; this is not authorization to create test data or deploy. The review alias uses live Production Supabase and must not be used for test orders.

### Next safe steps
1. Confirm PR local-Supabase run `49578265080` and recheck current PR head.
2. Audit the next operation independently (initial Dine-in create versus dedicated payment-only settlement); do not broaden this dispatcher to Delivery or status commands.
3. Keep native Chromium acceptance, exact request freezing, first-operation-only ordering, response correlation, atomic acknowledgement/order update, legacy dual-read and Needs Review protection mandatory.

## December 15, 2026 — exact request freeze and native IndexedDB acceptance

**Tested implementation head:** `1f9e83e2f0cf62e56dd50ba5e75ea23a97dae616`  
**PR #61:** open, Draft, unmerged. The working branch/base are unchanged.

### Implemented in the existing branch
- `order-outbox.js` now stores an immutable `request` descriptor and `requestFingerprint` on each operation. The descriptor is deliberately minimal: `endpoint: 'flame-chick-order-api'`, `method: 'POST'`, `query: null`, and the exact frozen V3 JSON `body`. It contains no Authorization header, access token, secret or transport credentials.
- Request validation enforces the Order API route and operation-specific semantics: create identity/revision/catalog version and V3 body; Dine-in append base/target revision, append request UUID and full-order items; dedicated Dine-in settlement identity/payment; Delivery collection is rejected from the local-order dispatcher.
- The first operation only may be prepared. A legacy operation without a frozen request stays in the outbox but `selectNextOperation()` returns `null`. A request cannot be replaced under the same operation ID. Retry metadata may change without changing the payload/request fingerprint.
- The final queued Dine-in append receives the locally saved payment intent when append-plus-payment is being committed. The same append operation retains its original append UUID and revision chain.
- The transactional adapter now exposes `attachRequest(localOrderId, operationId, request)`. It validates and persists the descriptor in a readwrite transaction over the existing `orders` and `queue` stores before a future caller may send it.
- `acknowledgeOperation()` now rejects unprepared operations with `POS_OUTBOX_ACK_UNPREPARED`. The exact HTTP request must be frozen first; operation-specific response validation and atomic order-projection + acknowledgement commit are still required in the later dispatcher integration.
- No runtime wiring was made: neither outbox module is loaded from POS `index.html`; the legacy dispatcher and direct queue mutations are unchanged. This is important because the old dispatcher deletes queue rows and cannot yet advance watermarks safely.

### Regression coverage and CI
- Pure outbox contract suite: 26 tests expected (21 previous + 5 request-freeze/acknowledgement additions).
- Transactional adapter suite: 21 tests expected (17 previous + 4 request-preparation/transaction tests).
- POS promotion workflow on this head: [49525359972](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49525359972) — **success**. Core POS regression command reported 139 passed / 0 failed; V3 catalog contract 44 passed / 0 failed; session/Dine-in/payment suite 65 passed / 0 failed. The separate native Chromium test reported 1 passed / 0 failed.
- POS Offline History / Order API workflow: [49525360025](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49525360025) — **success**.
- POS Arrival / Inbox Layout workflow: [49525359918](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49525359918) — **success**.
- PR disposable local-Supabase Dine-in revision/payment/replay/table-release workflow [49525359904](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49525359904) was still running at the time this addendum was written; check its final result before treating all PR gates as green. Its workflow starts a disposable local Supabase stack and explicitly excludes log services. It is not the hosted Production project.

### Native-browser test
`apps/flame-chick-pos/tests/order-outbox-indexeddb-browser.test.cjs` runs in actual headless Chromium using a local HTTP origin and Node's WebSocket/CDP connection. It loads the actual outbox modules, prepares a real IndexedDB request, closes/reopens the database and verifies exact request persistence, commits an exact acknowledgement/order projection, reopens and verifies the sequence watermark, then submits an invalid revision and verifies the IndexedDB transaction abort leaves the original order/queue untouched. The test is a separate POS CI step, not merely a mocked IndexedDB test.

### Review uploader safety correction — disclose on resume
The existing review-only upload workflow previously auto-triggered on pushes to this branch. It successfully uploaded a **review-only** Worker version while the outbox work was still isolated:
- Worker version ID: `ee082725-1101-4ca0-9220-9702932f556d`
- Version URL: https://ee082725-flamechickpos.itsfahadahmed1234.workers.dev
- Review alias: https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev
- The workflow reported version upload only and no Production traffic percentage change. The POS outbox modules remain unloaded, so this did not activate their runtime integration.
- Workflow `.github/workflows/deploy-flame-chick-pos-review-version.yml` was then changed to require a manual `workflow_dispatch` input `approve_review_upload=true`; push-triggered executions are skipped. This gate was verified by run [49524415212](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49524415212), conclusion `skipped`.
- **Do not use the review alias for order/payment/table tests:** its backend is the live Production Supabase project. No Production order, payment or table write was performed.

The user clarified on December 15 that there are currently no Production orders and that the POS is serving in Production. Treat that as context, not authorization for live writes, review-alias test traffic, deployment, promotion or traffic changes.

### Current next safe steps
1. Confirm the final result of PR local-Supabase run `49525359904` and verify the current PR head.
2. Keep the real-browser test as a mandatory regression gate.
3. Plan a single-operation-kind runtime migration. The first candidate must explicitly bind the exact descriptor builder to the frozen source snapshot and implement the order+queue transaction, request send, exact response validation and atomic acknowledgement/order projection update as one compatible unit. Do not send any legacy request until converted and prepared.
4. Preserve legacy dual-read, Needs Review rows, empty acknowledgement watermarks, per-order sequencing and the current sync coordinator. Update queue readers and pending counts so empty watermarks are not treated as work.
5. Do not migrate scheduled cancellation or server-linked table transfer until their server command/actor/acknowledgement contracts are designed. Keep Delivery collection in Online Orders, outside the local-order dispatcher.
6. Do not connect the adapter alone or mechanically replace the direct queue writes/deletes. The current dispatcher is not yet safe for versioned outbox envelopes.

### Absolute user constraints
- **NEVER access Supabase Logs, Logs Explorer, Log Query, or Log Ingestion. Zero usage.**
- No Production order/payment/table writes or hosted Supabase changes.
- No merge, production Worker deployment/review upload, Worker promotion or live traffic changes without separate explicit user approval. Review upload now has a manual approval gate.
- No Website/Admin/Rider/main/release changes.
- No Vercel attempts, paid upgrades, new/staging Supabase project, or project rebuild.
- Staff offline access remains deferred; retain single-terminal behavior and all Dine-in/Delivery business rules.

## Repository / branch / PR
- Repository: itsfahadahmed1234-creator/flame-chick-platform
- Branch: fix/pos-dinein-table-amendments-2026-12-09
- PR: [#61](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61) — open, Draft, unmerged.
- Base: release/pos-rider-delivery-optimization-2026-11-28
- Implementation/test head for this adapter: c8ed7a9c5bb105ba3f44f72f2c7baaecc9cedbda.
- December 15 tested implementation head: `1f9e83e2f0cf62e56dd50ba5e75ea23a97dae616`. PR docs may advance branch tip; re-check PR head and file SHAs before editing.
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
1. Verify final PR run `49525359904` and refresh the exact branch tip.
2. Keep native Chromium IndexedDB request persistence/abort/reopen verification in the required POS CI workflow.
3. Implement one operation kind in the runtime only as a complete compatibility unit: exact request preparation, transactional order/queue persistence, first-operation dispatch, exact acknowledgement validation, and atomic order-projection + watermark commit.
4. Preserve legacy dual-read and update all queue readers/pending counts to ignore empty watermark envelopes. Do not let old dispatcher deletes consume versioned operations.
5. Resolve scheduled-order cancellation and server-linked table transfer separately; keep Delivery collection in Online Orders and out of the local-order dispatcher.
6. Do not activate the adapter merely because its standalone tests pass. Keep Phase 4 historical catalog/Delivery configuration trust separate.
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
