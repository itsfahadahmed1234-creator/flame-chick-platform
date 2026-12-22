# Flame Chick POS — current continuation handoff
**Last updated:** December 16, 2026  
**Read the latest December 16 implementation handoff first; this document is the continuity overview and earlier plan context.**  
**Latest implementation handoff:** [December 16 fulfillment outbox integration and schedule removal](2026-12-16-pos-fulfillment-outbox-integration.md)  
**Implementation plan:** [POS offline-first reliability correction plan](2026-12-12-pos-offline-first-reliability-plan.md)  
**Phase 3 shared-outbox design:** [Backward-compatible shared operation/outbox contract](2026-12-13-pos-shared-outbox-contract-design.md)  
**Latest transactional outbox handoff:** [Transactional IndexedDB outbox adapter](2026-12-14-pos-transactional-outbox-indexeddb-adapter.md)  
**Latest operation map:** [POS operation-to-acknowledgement map](2026-12-14-pos-operation-acknowledgement-map.md)


## December 16, 2026 — review preview refreshed

- Updated the existing POS review alias to Worker version **63** (`0b9f9338-6080-4a11-b8a9-424d25623c81`). Preview URL: https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev
- Upload workflow: [run 49778252551](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49778252551), source commit `d0ad1cb4cbb9eb5312c3f9a1e42240df7740d716`. It completed the full POS regression suite, allowlisted asset build and Wrangler dry-run before uploading 6 changed assets as a version-only review candidate.
- Cloudflare version metadata confirms alias `dinein-review` points to version 63. The live Production deployment remains on its existing version at 100%; no Worker deployment or traffic percentage was changed.
- **Important backend boundary:** this review version uses the existing live Production Supabase resources. Use it for visual/read-only inspection only. Do not submit test orders, payments, table saves, cancellations or other writes from the preview.
- The one-time push trigger used to run this upload has been reverted. The review workflow is back to its manual approval input; routine pushes do not upload a review version.

## December 16, 2026 — replay-safe cross-fulfillment outbox checkpoint

Latest tested source/test head: 807005951be7380b06b68df586af88790d61afbb. PR #61 remains open, Draft and unmerged on fix/pos-dinein-table-amendments-2026-12-09.

- Takeaway/Delivery create and Dine-in initial create/append retry now reuse the exact frozen request; the POS does not re-price an accepted request against a newer catalog before retry.
- Delivery V3 requests carry the original configured fee snapshot (pre-waiver for Free Delivery). An unaccepted stale receipt is rejected for cashier confirmation; an already-accepted exact request replays the saved database acknowledgement and original total.
- A new migration stores the exact POS client request hash on initial create, later revision and Dine-in append. The Order API can verify exact accepted order, append audit and payment ledger records before repairing a lost/malformed response. Changed details at the same revision remain conflicts.
- POS-origin Delivery payment collection after Rider Delivered now uses durable delivery_collect: same request ID/amount/method survives reload; local pending payment and operation are stored atomically; exact Production order/payment-ledger acknowledgement clears it and advances the outbox watermark. Website-origin payment remains on the existing direct Online Orders route.
- Four required PR workflows passed on this head: Promotion 49770352859, Offline History 49770352897, Arrival/Layout 49770352884, disposable local-Supabase regression 49770352876. Push Promotion  also passed. The local DB run used a disposable stack without log services and stopped it after completion. Native Chromium IndexedDB additionally verifies POS Delivery payment save, real database close/reopen, exact frozen-request retry and atomic acknowledgement.
- Remaining: supervised offline/reload/reconnect/manual acceptance for all fulfilments; status_command is still unmapped; Production-linked table transfer remains blocked pending a dedicated server command; staff offline access remains deferred.
- No Production writes, hosted migrations, live deployment or traffic promotion occurred. The only Worker upload is the version-only review preview documented above; the live Production deployment remains at 100%. Supabase Logs / Logs Explorer / Log Query / Log Ingestion remain strictly prohibited.

## December 16, 2026 — latest continuation checkpoint (supersedes older resume points)

**Latest tested code/test head:** 807005951be7380b06b68df586af88790d61afbb.  
**Current PR #61:** open, Draft, unmerged; branch `fix/pos-dinein-table-amendments-2026-12-09`; base `release/pos-rider-delivery-optimization-2026-11-28`.  
**Current documentation branch head:** see the live PR; later commits updated handoffs only.

### Current implementation status

- The existing Flame Chick POS project and PR #61 continue in place; no rebuild or new application/branch.
- Dine-in initial create, append-only additions and same-revision payment-only settlement use the existing operation-specific outbox and transactional IndexedDB adapter. Takeaway create uses API fulfilment `pickup`; Delivery create uses `delivery`, remains unpaid, and Rider Delivered/Cashier collection stays on the Online Orders path.
- The user directed that POS scheduled ordering not be used. There was no separate `schedule-order` Edge Function/route; it was an embedded scheduled Dine-in/preorder feature. Its order-entry controls, Tables scheduled list/actions, prep-time settings, auto-open timer and helpers have been removed. New Dine-in saves require a table, save as `Open`, and use immediate `kitchen_timing='now'`. Product/deal availability scheduling (including Flame Hour) remains.
- Legacy locally stored Scheduled Dine-in checks are not deleted or silently converted. A pre-dispatch guard stops them before all fulfillment dispatchers, including if they already have a Production order ID, preserving the local order and outbox row for Manager review. API parsing of old schedule fields remains for backward compatibility with an already-running older POS build; the new POS does not send those fields.

### Latest validation on code/test head `1dbe8d9`

All four required PR workflows passed:
- POS Session and Dine-in Production Promotion Checks: run `49740970922` — success; full regression, native Chromium IndexedDB, allowlisted POS asset build and Worker bundle validation without deployment.
- POS Offline History Reconciliation Regression: run `49740970505` — success.
- POS Arrival Chime and Compact Inbox Status: run `49740970477` — success.
- QA POS Dine-in Revision and Payment Recovery on Local Supabase: run `49740970672` — success; disposable local stack, explicitly without log services, stopped after the revision/payment/replay/table-release regression.
- Additional push promotion: run `49740964766` — success.

Current branch head advanced afterward with documentation-only commits. Re-read PR #61 for the exact head before every change. No hosted Production order/payment/table writes, hosted Supabase changes, merge, deployment, Worker upload or review upload occurred.

### Remaining tasks — do not restore scheduled ordering

1. Phase 4 catalog-publication and Delivery-area configuration acceptance. The server recalculates product/deal prices and current delivery fees; the SQL transaction also rechecks the fee under lock. What remains is comparing the cashier's original offline Delivery-fee snapshot at later sync. Any check must preserve exact idempotent replay when the order was already accepted and the acknowledgement was lost; do not add a naive pre-RPC stale-fee rejection.
2. The shared outbox has a `status_command` kind but no approved route mapping. Keep normal order status/cancel command integration separate from immutable create/append requests; define stable request identity, branch/role permissions and exact canonical acknowledgement before wiring it.
3. Production-linked Dine-in table transfer remains blocked locally until a dedicated server transfer command exists.
4. Complete local/manual cross-fulfillment acceptance: offline save, reload/reopen, reconnect, lost response after server acceptance, exact replay, retries, no duplicate orders/payments, correct server history/status/fees and catalog/config changes between save and sync. Do not test through live Production without explicit approval.
5. Staff offline access remains deferred.

### Safety boundaries

- NEVER access Supabase Logs, Logs Explorer, Log Query or Log Ingestion (zero usage).
- No hosted Production order/payment/table writes, hosted migrations or other hosted DB changes; no merge, deployment, review upload, Worker promotion or live traffic changes without separate explicit approval.
- Continue only on the existing POS branch/PR #61. No Website/Admin/Rider/main/release edits, no Vercel, paid upgrade, staging Supabase, rebuild, or multi-device conflict architecture.

## December 15, 2026 — current implementation and exact resume point

**Current tested source/test head:** `51e42b3bc6b524c71879ef6771dd6adb88c0fa5b`.  
**PR #61:** open, Draft, unmerged; base remains `release/pos-rider-delivery-optimization-2026-11-28`.

### Implemented and wired on the existing POS branch
- Phase 1 Dine-in payment-only settlement remains on its dedicated endpoint; no full-order resend for payment-only close.
- Phase 2 atomic Takeaway/Delivery receipt and queue persistence plus strict confirmed-receipt recovery remain implemented.
- Phase 3 frozen request descriptors/fingerprints and transactional IndexedDB adapter remain in the existing `orders` and `queue` stores; DB version remains 6.
- The existing Takeaway create-only outbox dispatcher is wired.
- **New in this turn: server-linked Dine-in append dispatcher.** It creates the exact V3 append request from each immutable saved append snapshot, durably attaches the frozen request before send, sends only the first per-order append, validates order ID / append UUID / revision and attached-payment evidence, and commits order projection plus acknowledgement watermark atomically.
- If a second add-on is saved while the first is in flight, it is added as the next immutable revision inside the same IndexedDB transaction. The first acknowledgement updates the latest stored order so the tail add-on is retained and then dispatched sequentially.
- Non-additive core/table drift fails closed. Local table transfer and remote table refresh are blocked while append/revision/payment work awaits exact acknowledgement. History reconciliation no longer treats a matching server revision as proof that a pending operation was acknowledged, and it preserves empty acknowledgement watermarks.
- Empty versioned envelopes are excluded from pending-order counts when the order is synced. Needs Review rows remain protected.

### Latest CI on the current code/test head
- **PASS** POS Session and Dine-in Production Promotion: [49578264781](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578264781) — full POS/release regression, native Chromium IndexedDB transaction/abort/reopen test, public asset build and non-deploying Worker bundle validation.
- **PASS** Offline History / Order API: [49578265003](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578265003).
- **PASS** Arrival / Inbox Layout: [49578264748](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578264748).
- **PASS** push Offline History / Order API: [49578250974](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578250974).
- PR disposable local-Supabase Dine-in SQL/payment/replay/table-release run [49578265080](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578265080) was still running at the last status check. It starts disposable local Supabase **without log services**; check the final result before saying all four PR checks passed.
- The native browser test uses an in-memory local test order and a mocked request sender. It does not call the live Production API or create a Production order.

### Not yet migrated — do not imply full outbox coverage
- Initial/unlinked Dine-in create and its legacy recovery flow remain on the existing dispatcher.
- Payment-only Dine-in close remains on its separate dedicated endpoint; it is not sent as an append or a create operation by the new dispatcher.
- Delivery collection remains in Online Orders after Rider Delivered; it is not part of the local-order outbox dispatcher.
- Scheduled-order cancellation and server-linked table-transfer command semantics remain separate. Table transfer is blocked while local operations/payment are pending; do not map these commands into a generic append.
- This is an incremental operation-specific integration, not a wholesale migration of every queue writer or status command.

### Production and review safety
The user clarified that there are currently no Production orders and the POS is serving in Production. This does not authorize Production test writes or deployment. No Production orders/payments/tables were created or changed in this work. The review alias `dinein-review` is backed by live Production Supabase and must not be used for tests. No merge, deployment, Worker promotion or live traffic change was performed.

### Next safe work
1. Check the final conclusion for local-Supabase run `49578265080` and refresh PR #61 head before editing.
2. Continue with one distinct operation at a time: audit whether the next safe slice is initial Dine-in create or the dedicated payment-only settlement, then freeze its exact request and migrate persistence/dispatch/acknowledgement together.
3. Keep Delivery collection separate; do not alter scheduled cancellation, server-linked table transfer, or the status queue without a separate operation contract.
4. Preserve legacy dual-read, first-operation-only sequencing, immutable retries, exact acknowledgements, Needs Review protection and empty watermarks.
5. Continue to defer staff offline access.

### Current GitHub state
- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Branch: `fix/pos-dinein-table-amendments-2026-12-09`
- Draft PR #61: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61
- Base: `release/pos-rider-delivery-optimization-2026-11-28`
- Always verify current PR head before editing. Handoff-only commits can advance the branch after the tested source/test head.

### Absolute user constraints — repeat in every handoff
- **NEVER access Supabase Logs, Logs Explorer, Log Query, or Log Ingestion. Zero usage.**
- No Production test orders, payments or table writes; no hosted Supabase changes.
- No merge, deployment, review upload, Worker promotion or live traffic change without separate explicit approval.
- No `main`/release branch changes; no Website/Admin/Rider changes.
- No Vercel, paid upgrades, new/staging Supabase project, rebuilds or multi-device leases.
- Staff offline access is explicitly deferred.
- Preserve one-terminal behavior, append-only Dine-in add-ons, no kitchen reprint/re-send for add-ons, payment-only Dine-in settlement endpoint, and Rider-delivered-then-Cashier-collected Delivery payment flow.


## Historical implementation notes

The notes below record earlier phases and are retained for provenance. Where they describe the adapter as storage-only or the Dine-in runtime as unwired, they are superseded by the December 15 current status above.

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
