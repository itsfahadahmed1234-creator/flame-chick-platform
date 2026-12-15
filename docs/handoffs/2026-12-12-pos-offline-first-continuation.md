# Flame Chick POS — current continuation handoff
**Last updated:** December 15, 2026  
**Read this document first when starting a new chat on the POS offline-first reliability work.**  
**Implementation plan:** [POS offline-first reliability correction plan](2026-12-12-pos-offline-first-reliability-plan.md)
**Phase 3 shared-outbox design:** [Backward-compatible shared operation/outbox contract](2026-12-13-pos-shared-outbox-contract-design.md)
**Latest Step 3.2 adapter handoff:** [Transactional IndexedDB outbox adapter — December 14, updated December 15](2026-12-14-pos-transactional-outbox-indexeddb-adapter.md)
**Latest operation map:** [POS operation-to-acknowledgement map — December 14, updated December 15](2026-12-14-pos-operation-acknowledgement-map.md)

## December 15, 2026 — current progress and resume point

**Tested implementation head:** `1f9e83e2f0cf62e56dd50ba5e75ea23a97dae616`. Draft PR #61 remains open, unmerged, and based on `release/pos-rider-delivery-optimization-2026-11-28`.

### Phase 3 exact request freeze is now implemented
- Added immutable per-operation request descriptor and fingerprint to `apps/flame-chick-pos/order-outbox.js`.
- The descriptor holds only the exact Order API route alias, POST method, no query, and exact frozen V3 JSON body. It never stores tokens, Authorization headers or secrets.
- Create, append and Dine-in settlement request types have route/identity/revision/payment validation. Delivery collection is explicitly forbidden from this local-order queue.
- `selectNextOperation()` now returns no legacy operation until it has a frozen request descriptor. Only the first pending operation may be prepared. A prepared request cannot be replaced under the same operation ID.
- The IndexedDB adapter now exposes `attachRequest()`, committing the frozen request into the existing queue store via a readwrite transaction before a future request send. `acknowledgeOperation()` refuses unprepared requests. Append-plus-payment preserves the payment request on the final append only.
- These files remain **storage/contract-only**: neither `order-outbox.js` nor `order-outbox-store.js` is loaded by POS `index.html`; current dispatcher and direct queue mutations remain unchanged.

### Native-browser acceptance now passes
- Added `apps/flame-chick-pos/tests/order-outbox-indexeddb-browser.test.cjs` and made it a required step in `.github/workflows/pos-session-dinein-promotion-checks.yml`.
- Actual headless Chromium loads the real modules via CDP on a local HTTP origin and tests request freeze, real IndexedDB commit, database close/reopen, atomic order+ack watermark persistence, and abort/no-partial-write behavior.
- POS Promotion run [49525359972](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49525359972) passed: core POS suite 139/139, catalog contract 44/44, session/Dine-in/payment suite 65/65, native browser suite 1/1, asset build and Wrangler dry-run.
- Offline History [49525360025](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49525360025) passed. Arrival/Layout [49525359918](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49525359918) passed.
- PR disposable local-Supabase workflow [49525359904](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49525359904) was still in progress at the time of handoff refresh. Check the final conclusion before claiming every PR gate passed. This workflow starts disposable local Supabase with log services excluded and stops it afterward; it does not touch hosted Production Supabase.

### Review upload safeguard / deployment incident
- The branch's previous automatic push-triggered review-version workflow did upload a review-only Worker version: `ee082725-1101-4ca0-9220-9702932f556d`, preview URL `https://ee082725-flamechickpos.itsfahadahmed1234.workers.dev`, alias `https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev`.
- The run reported version upload only and no Production traffic percentage change. Outbox modules are not loaded by POS runtime, so the new outbox logic was not activated. This still was a review deployment, and must be disclosed, not described as “no deployment”.
- The workflow now requires manual `workflow_dispatch` with `approve_review_upload=true`; push trigger executions are skipped. Verified by workflow run [49524415212](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49524415212).
- The user clarified there are currently no Production orders and POS is serving in Production. Do not use Production or the `dinein-review` alias for test order/payment/table writes; that alias uses live Production Supabase.

### Next work
1. Confirm final result of local-Supabase PR run `49525359904`; check current head again.
2. Begin one operation kind at a time only when its request builder can be bound to the exact frozen source snapshot and the operation is persisted, dispatched, response-validated, and acknowledged with one safe atomic IndexedDB commit.
3. Do not wire adapter by itself. Migrate persistence helper, dispatcher, all queue readers/pending counts and acknowledgement/order projection transaction together for the chosen operation.
4. Preserve legacy dual-read, Needs Review protection, empty watermark semantics, first-operation-only ordering and existing sync coordinator.
5. Resolve table transfer and scheduled cancellation contracts separately; Delivery collection remains in Online Orders.
6. Continue to defer staff offline access.

## Current GitHub state
- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Working branch: `fix/pos-dinein-table-amendments-2026-12-09`
- Draft PR #61: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61
- Base branch: `release/pos-rider-delivery-optimization-2026-11-28`
- Verify the current PR head before editing; this file is itself updated in the PR.
- Latest tested implementation head as of December 15: `1f9e83e2f0cf62e56dd50ba5e75ea23a97dae616` (the branch tip may advance with handoff-only commits; verify before editing).
- PR #61 remains **open, Draft, and unmerged**.
- Work applies only to `apps/flame-chick-pos`, its Order API, migration and regression tests. Do not switch branches or overwrite newer commits.

## User's current direction and scope
The user approved implementing the audit correction plan and explicitly deferred **staff offline access**. Do not implement offline staff grants, offline login/cold restart, role caching, token/refresh redesign, or service-worker/app-shell caching. That is a later, separate project.

Current active work:
1. Phase 1 Dine-in payment-only settlement and Phase 2 Takeaway/Delivery atomic receipt persistence plus strict legacy receipt-confirmation recovery are implemented.
2. Phase 3 Step 3.1 pure operation envelope is implemented with 21 tests.
3. Phase 3 Step 3.2 transactional IndexedDB adapter is now added with 17 focused tests and included in the normal POS Cloudflare test command. It is not yet loaded by index.html or connected to the dispatcher.
4. Response-correlation fixes are implemented on the current branch: exact append request UUID replay validation and echo; append-plus-payment request/payment fields; Delivery collection order/request IDs on first success and retry; API and UI exact-response validators.
5. Push local-Supabase workflow `49306753357` passed the current migration history and Dine-in revision/payment/replay/table-release tests (log services excluded). Current-head PR checks `49306766219`, `49306766279` and `49306766438` also passed. The matching PR local database check `49306766284` initially encountered a parallel-run port-54322 collision before applying migrations; rerun attempt 2 passed. All four required PR workflows passed on tested source/test head `aca84ad02e8e4c705889b5e5f0492dfa94a3c8c2`.
6. The direct queue-write inventory and operation map are complete. Do not wire the adapter alone or switch the dispatcher: the old dispatcher still deletes queue rows without advancing sequence acknowledgements, and the legacy create converter still does not freeze a complete replay-ready V3 request.

Later phases:
- Recovery of historical confirmed receipts that lack queue rows, only when persisted evidence proves receipt confirmation and valid identity/payload.
- A gradual common operation/outbox model for order types.
- Trusted historical catalog publication and Delivery configuration snapshots so legitimate offline orders survive subsequent configuration changes.

## December 14 update — Phase 3 Step 3.2 adapter implementation added
Read the dedicated [December 14 adapter handoff](2026-12-14-pos-transactional-outbox-indexeddb-adapter.md) for files, contract, tests, CI and exact next steps.

- Existing branch/PR #61 remains open, Draft and unmerged.
- Implementation/test head at this update: c8ed7a9c5bb105ba3f44f72f2c7baaecc9cedbda.
- Three PR checks passed: 49273239023, 49273238965, 49273239006. The disposable local-Supabase workflow 49273239091 also completed successfully. All four checks on implementation/test head c8ed7a9 passed.
- Added order-outbox-store.js and its 17-test suite; hardened envelope validation and added that suite to test:cloudflare.
- Adapter is storage-only and not loaded by POS runtime. DB version 6 and existing object stores are unchanged.
- No merge/deploy/live traffic change/Production write/hosted Supabase mutation was performed.
- Native-browser IndexedDB smoke was attempted but Chromium failed even for about:blank; do not claim browser-native verification.
### Direct queue write audit — completed read-only
- Source head audited: c8ed7a9c5bb105ba3f44f72f2c7baaecc9cedbda.
- Found 11 direct queue mutation statements plus the bulk backup-restore path. Writers include scheduled-order check/cancel/table assignment/send-now, Dine-in table transfer, openOrStartTable terminal/paid cleanup, saveLocalOrder draft cleanup, paid-order reconciliation, direct Delivery create completion, retryLocalOrderSync, history reconciliation, and importBackup.
- The shared persistPosOrderAndQueue helper still writes raw order objects into queue atomically; it must become envelope-aware before migrated runtime paths use it.
- Queue readers/UI counts also need to ignore empty sequence-watermark envelopes.
- Do not replace queue deletes mechanically. Some paths represent exact server acknowledgements, some are draft-only cleanup, and some are broad reconciliation. Each must map to an immutable operation result or a safe non-committed draft path. No runtime write-path changes were made in this audit.

## December 14, 2026 — response-correlation fixes validated on current branch

- Current tested source/test head: `aca84ad02e8e4c705889b5e5f0492dfa94a3c8c2`; PR #61 remains open, Draft and unmerged.
- Added forward-only migration `20261214130000_flame_chick_pos_operation_ack_correlation_v1.sql`.
- Exact append UUID is now proven against the matching Dine-in append history row during same-revision replay. Append response echoes the append ID; append-plus-payment response includes payment request/amount/method/payment ID. The Order API validates those values before forwarding success.
- Delivery collection SQL returns canonical order/request IDs on first success and idempotent replay. Order API and POS modal validate exact order/request/amount/method/payment ID and consistent paid/completed or delivered/partially-paid state.
- SQL regression tests cover append/payment correlation, wrong append UUID rejection without duplicate item/payment rows, and Delivery success/replay acknowledgements. Deno route and POS UI regression tests cover the response contract and mismatch rejection.
- **PASS** push local-Supabase workflow `49306753357`: migrations applied and Dine-in revision/payment/idempotent replay/table-release SQL tests passed; temporary local stack stopped with log services excluded.
- **PASS** current-head PR workflow `49306766219` Offline History/Order API; **PASS** `49306766279` Session/Dine-in Promotion; **PASS** `49306766438` Arrival/Inbox Layout.
- The current-head PR local-Supabase workflow `49306766284` first hit a local port-54322 collision because of overlapping push/PR runners before it could apply migrations; it has been re-run. Check the latest attempt state before treating PR required checks as fully green.
- No hosted Supabase writes, Production data, deployment or traffic changes.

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

## Phase 3 Step 3.1 — completed; Step 3.2 next
- Pure helper: `apps/flame-chick-pos/order-outbox.js`.
- Unit suite: `apps/flame-chick-pos/tests/order-outbox.test.cjs` (21 focused tests), included in `test:cloudflare`.
- It validates operation envelopes, immutable payload fingerprints, stable legacy IDs, ordered Dine-in append/payment operations, Delivery-only payment eligibility and exact acknowledgements.
- It is not loaded in the POS runtime yet. Existing sync behavior is unchanged; no DB/API schema change.
- Full contract and acceptance matrix: [shared outbox design](2026-12-13-pos-shared-outbox-contract-design.md).
- Next: Step 3.2 transactional IndexedDB adapter, preserving all old queue fields and IDs. Do not integrate the dispatcher until adapter/restart/replay tests pass.

## Next tasks
1. Re-check PR #61 head before editing. All four PR workflows on implementation/test head c8ed7a9 completed successfully (49273239023, 49273238965, 49273239006, 49273239091).
2. Add/run native IndexedDB browser tests when a working browser environment is available; Node transaction-model tests and passing CI do not replace this browser acceptance.
3. Use the completed direct-write inventory to define immutable operation types and exact acknowledgement mappings for scheduled transitions, table assignment/move, retry, payment/create completion, reconciliation and draft cleanup. Do not mechanically replace queue deletes or treat mere server-row presence as an acknowledgement.
4. Make persistPosOrderAndQueue envelope-aware and update queue readers/UI counts so empty sequence-watermark envelopes are not treated as pending work.
5. Continue Phase 3 incrementally, migrating one fulfillment path at a time after adapter/browser/recovery tests pass. Preserve legacy reads, stable request IDs, retry identity, Dine-in append/payment rules and the existing Delivery lifecycle.
6. Plan Phase 4 trusted historical catalog publication and Delivery configuration/fee snapshots without weakening server-authoritative pricing or role checks.
7. Keep staff offline access deferred. No merge/deploy/promote/Production writes without separate explicit approval.
**Absolute reminder: zero Supabase Logs / Logs Explorer / Log Query / Log Ingestion access.**
