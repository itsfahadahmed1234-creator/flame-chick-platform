# Flame Chick POS — operation-to-acknowledgement map
**Original date:** December 14, 2026  
**Status:** Operation map completed. Exact acknowledgement fixes are validated. Runtime now includes the Takeaway create-only and linked Dine-in append operation slices; other operation kinds remain separate.  
**Source branch:** `fix/pos-dinein-table-amendments-2026-12-09`  
**PR:** #61 (open, Draft, unmerged)  
**December 15 tested implementation head:** `1f9e83e2f0cf62e56dd50ba5e75ea23a97dae616` (frozen request descriptors, transactional request persistence, acknowledgement gating, and native-browser IndexedDB CI).

## December 16, 2026 — current operation mapping and route status

**Validated source/test head:** 5c0b21b510f8436bdfe04fe7866ac952f337fa31 on Draft PR #61.

- create_order: Takeaway → API pickup; Delivery → API delivery (no payment at create); initial Dine-in → API dine_in from initialDineInSyncSnapshot. All three use frozen V3 requests, stable syncOrderId, exact response/fulfillment/revision checks and atomic order + watermark acknowledgement.
- Dine-in create with later local additions: after create ack, enqueue the next append revision in the same transaction; preserve append request UUID and exact base/target revision.
- Dine-in append-plus-payment: only the final append carries the exact full-balance local payment intent and it must be echoed by the API.
- dinein_settle: payment-only linked Dine-in close remains same-revision and uses the dedicated settlement endpoint when no append tail is present.
- delivery_collect: not a local-order outbox operation. Rider Delivered precedes Cashier collection in Online Orders. Delivery create cannot contain a pre-delivery payment.
- Scheduled cancellation/send-now, server-linked table transfer/cancellation and statusQueue remain separate command surfaces pending explicit command/acknowledgement contracts. They must not be inferred from a general create/append response.

Scheduled-order and legacy paid-order recovery paths were also changed to preserve versioned queue rows using the transactional adapter. All four PR workflows passed on this head: 49719169934, 49719169987, 49719169997 and 49719170010. See the [December 16 fulfillment handoff](2026-12-16-pos-fulfillment-outbox-integration.md).

## December 15, 2026 — operation dispatch status after first runtime slices

**Current tested source/test head:** `51e42b3bc6b524c71879ef6771dd6adb88c0fa5b`.

- `create_order`: Takeaway create-only dispatcher is wired. Initial/unlinked Dine-in create and Delivery create are not yet migrated into this dispatcher.
- `dinein_append`: server-linked append dispatcher is wired. It builds the request from the immutable append snapshot, freezes it before send, enforces per-order sequence, validates exact order/append/revision correlation, and commits the latest order projection plus acknowledgement watermark atomically.
- Append-plus-payment remains the final append operation only and requires exact append plus full-payment acknowledgement. Payment-only linked Dine-in close remains the dedicated `settle_dinein_payment` action and is not treated as an append or create.
- Delivery collection remains in Online Orders after Rider Delivered and stays outside the local-order outbox.
- Table/core-field drift, pending append transfer, remote refresh during pending Dine-in work, and history reconciliation that cannot prove the operation identity are fail-closed. Empty acknowledgement watermarks are retained and excluded from pending counts when synced.
- Native Chromium acceptance includes a mocked linked Dine-in append fixture against real IndexedDB. No Production data was written.
- CI on the tested head: Promotion [49578264781](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578264781), Offline History [49578265003](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578265003), Arrival/Layout [49578264748](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578264748) passed. Local-Supabase PR workflow [49578265080](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578265080) was running at last check; log services are excluded.
- PR #61 remains open, Draft and unmerged. No Production order/payment/table writes, hosted DB changes, merge or deploy. Absolute zero Supabase Logs/Logs Explorer/Log Query/Log Ingestion access.

## December 15, 2026 — frozen request and acknowledgement gate

At implementation head `1f9e83e2f0cf62e56dd50ba5e75ea23a97dae616`:
- The pure helper and adapter have a validated immutable request descriptor and `attachRequest()`.
- Legacy queue conversions are still dual-readable, but they are not dispatchable until a canonical request has been durably attached. This prevents retry from silently rebuilding the network body from a newer mutable order projection.
- An acknowledgement is rejected until the exact descriptor exists. The adapter's future dispatcher must validate response identity and financial state, then atomically commit both the order projection and watermark.
- Append-plus-payment attaches the payment to the last pending append only. A payment-only linked Dine-in close remains the separate `settle_dinein_payment` operation. Delivery collection remains outside the local dispatcher.
- POS CI: Promotion [49525359972](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49525359972) passed including native Chromium IndexedDB; Offline History [49525360025](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49525360025) passed; Arrival/Layout [49525359918](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49525359918) passed. PR disposable local-Supabase revision/payment/replay/table-release run [49525359904](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49525359904) remained in progress at this update. It uses disposable local Supabase with log services excluded.
- Review upload guard: the branch review-only uploader now requires manually dispatched `approve_review_upload=true`; its automatic push invocation was verified skipped. An earlier run uploaded review-only version `ee082725-1101-4ca0-9220-9702932f556d` to the `dinein-review` alias. It reported no Production traffic shift. Do not use that alias for test orders; it is backed by live Production Supabase.
- User clarification December 15: no Production orders currently, POS is serving in Production. No Production data writes are authorized by this clarification.

## Purpose and non-negotiable rule
This document maps the current POS source paths to durable outbox operation kinds, identities, revisions and the server evidence needed before an operation may be acknowledged. It does not authorize a runtime switch by itself.

**Never remove a queued operation because a related order row exists, because the order looks paid/completed, or because a history row has a matching revision.** Consume an operation only after its own request has been accepted (or exact idempotent replay verified), its exact order identity/revision is confirmed, and any attached payment intent is independently proven.

The outbox's `operationId` is a client idempotency identity. It is not automatically interchangeable with the server order ID, local display ID, payment ledger ID, or revision.

## 1. Active operation mapping

| Operation | Current POS intent / request path | Stable operation ID | Revision rule | Exact acknowledgement requirements |
|---|---|---|---|---|
| `create_order` | Initial Takeaway, Dine-in or Delivery snapshot through `sync_pos_order` and the V3 sync payload builder | `syncOrderId` (UUID); it is sent as API/RPC `local_order_id` | `targetRevision = localRevision`; no base revision | `ok === true`; response `local_order_id` equals the operation's `syncOrderId`; response `local_revision` equals the exact target; `order_id` is a UUID. Reject a stale-revision result. The request must be the frozen V3 payload for this operation, including the exact order/payment intent. |
| `dinein_append` | Add-only Save Table for an already server-linked Dine-in check, through `sync_pos_order` with `amendment_mode='append'` | The append's existing `requestId` UUID (sent as `amendment_request_id`) | `baseRevision = baseServerRevision`; `targetRevision = baseServerRevision + 1` | Exact server order UUID; `local_order_id` equals `syncOrderId`; `local_revision` equals the append target; successful response to this frozen append payload; and exact append request-ID correlation. The forward-only acknowledgement migration now echoes `amendment_request_id`; on same-revision replay the SQL function first verifies that UUID against the `pos_dine_in_items_added` audit row for the same order, target revision and base revision. A different UUID is rejected as `POS_DINE_IN_APPEND_REQUEST_MISMATCH` rather than echoed. |
| `dinein_settle` | Payment-only close for an existing server-linked Dine-in check, through the dedicated `settle_dinein_payment` action/RPC | The saved `pendingPayment.requestId` UUID | Base and target are both the unchanged `serverLocalRevision`; payment does not bump the order-content revision | Verify `order_id`, `local_order_id`, `local_revision`, `fulfillment_type='dine_in'`, `status='completed'`, `payment_status='paid'`, `total=amount`, `paid_amount=amount`, `balance_due=0`, `request_id`, `amount`, `payment_method`, and UUID `payment_id`. The Order API currently forwards these values, and the POS client already performs these exact checks. |
| `dinein_append` with attached payment | A pending add-on revision and locally confirmed Dine-in payment are submitted together on the final append; this preserves the existing server contract | The append's `requestId`; the payment retains its separate `pendingPayment.requestId` inside the same operation payload | Append base/target as above; payment does not create another order revision | Require both: exact append identity/revision and exact full-payment acknowledgement (request ID, method, amount, paid status, zero balance, payment ID). The SQL response now returns the append UUID and payment UUID/amount/method/payment ID; the Order API verifies these against the prepared immutable request and only then returns the correlation fields. Do not consume the append if either proof fails. The current operation API returns order/payment status and balances as well; the attached payment is full-balance and must be completed/paid with zero balance before the local Dine-in payment is acknowledged. |
| `delivery_collect` | Cashier collection for a server-origin Delivery order after Rider marks it `Delivered`; current flow is the Online Orders modal, not the local POS order queue | The modal's stable `requestId` UUID | No order-content revision; collection is a financial operation on the server order | Require exact server `order_id`, echoed `request_id`, exact requested full-balance `amount`, normalized `payment_method`, UUID `payment_id`, `completed=true`, `order_status='completed'`, `payment_status='paid'` and `balance_due=0`. The forward-only migration now returns order/request identity on both first success and idempotent replay. The authenticated Order API validates those fields against its request and verifies a consistent paid/completed or delivered/partially-paid response; the POS modal additionally requires its full-balance completion result before closing. Note that for an order with earlier partial collections, resulting `paid_amount` is cumulative and need not equal this individual request amount. |

### Initial create and payment rules
- An initial Takeaway or Dine-in receipt may include a confirmed payment intent in the initial create request. That is one `create_order` operation with its payment embedded; it is not a later `dinein_settle`.
- An initial Dine-in order that accumulated offline additions while its first create was unresolved must first recover/submit its original `initialDineInSyncSnapshot`. Only after that exact create acknowledgement may the later additions be emitted as `dinein_append`. Do not replace the original create payload with the current cart or create a second order.
- Delivery must not contain a POS-side pending collection payment at initial create. The Rider marks Delivered; an authorized Cashier/Manager/Admin/Owner then collects the Delivery balance.
- The V3 `sync_pos_order` route constructs the server-side idempotency key as `flame-chick-pos-${local_order_id}`; for this path, `local_order_id` is the stable `syncOrderId` UUID, not the POS display/local record key. Preserve both identities distinctly.
- `sync-v3.js` currently checks the create response's `ok`, exact `local_order_id`, exact `local_revision`, and UUID `order_id`. This is the only generic create response contract currently accepted by the POS client; do not weaken it.
- `flameChickCreatePosDeliveryOrder()` builds a separate `action:'create'` request with `idempotency_key='flame-chick-pos-'+localOrderId`. The source audit found only the function definition and no in-file call site in `index.html`. Treat it as an unreferenced/legacy path, not the active shared-outbox Delivery route. Re-audit before reviving it; its current success check only requires `result.order.id`.

## 2. What is local projection editing, not a new server operation
These paths currently mutate the same queued order snapshot before its initial create; they do not have separate server command endpoints or immutable request IDs:
- Scheduled Dine-in state transitions in `checkScheduledOrders`, `assignScheduledTable`, and `sendScheduledToKitchenNow`.
- Assigning a table to a scheduled, not-yet-created check.
- Draft editing and draft abandonment: drafts are not committed order operations and must never be promoted to the outbox merely because an order row exists.
- A pre-create Dine-in table change can rebase the original snapshot only while its create outcome is still safely known. Once a create might have reached Production, do not silently replace the immutable create payload; use exact lookup/recovery or Manager review.
- A scheduled-order cancellation currently changes the local order status to `Cancelled` and writes both order and queue rows. Its intended server semantics are not sufficiently proven by this audit. Do not silently classify it as draft deletion, create cancellation, or `status_command`; resolve the expected business outcome and endpoint before migration.

### Existing Production Dine-in table transfer
`transferActiveDineCheckToTable()` can rebase an unlinked initial snapshot, but the audited API has no dedicated server-linked table-transfer operation. A server-linked table move must not be turned into an ordinary create or a generic status command. Keep this path out of the new outbox until an explicit API/database contract, authorization and acknowledgement are designed and tested.

## 3. Separate status and dispatch queues
- IndexedDB `statusQueue`, `compactStatusQueue()`, `pendingOrderStatus`, `statusIntentVersions` and `statusWriteChains` belong to the Online Orders status/inbox workflow. They are separate from the POS order queue. Do not fold them into `status_command` in this migration.
- Delivery rider assignment and return confirmation use the Delivery API and delivery-task identity. They are not POS order-content operations. Rider delivery status does not collect payment.
- Any future status-command outbox needs its own source audit, command ID, allowed transitions, actor rules, endpoint and exact acknowledgement response.

## 4. Queue deletion and reconciliation paths that are NOT acknowledgements
The following current paths cannot consume a new outbox operation without stronger request-specific evidence:
1. `openOrStartTable()` can see an exact remote Dine-in order marked paid/terminal and delete the local queue row. A remote order/payment state is not proof that a specific pending append/payment request was accepted.
2. `reconcileAlreadyPaidPosOrder()` compares order identity, status, totals and method, but the History result used there does not expose the saved `pendingPayment.requestId`. It cannot acknowledge a particular payment intent.
3. `reconcileLocalHistoryOrders()` matches POS sync identity and revision, not the specific create/append/payment operation ID. A matching server row/revision does not prove which queued command was consumed.
4. Draft cleanup is safe only when the row is still an editable uncommitted draft and no committed outbox operation exists. Never let draft code remove an operation envelope.
5. Bulk `importBackup()` must preserve and validate both the order projection and the entire versioned queue envelope (including operations and acknowledgement watermark). Do not truncate the queue to its legacy mirror fields or partially replace one store.

A server history/status lookup can inform a review decision; unless it returns and proves the operation-specific idempotency key, it is not permission to acknowledge or delete an outbox command.

## 5. Outbox envelope and dispatcher integration status

The runtime is integrated incrementally, one operation kind at a time. The Takeaway create and linked Dine-in append paths use the versioned outbox and transactional acknowledgement; this does **not** mean every POS queue writer has been migrated.
- The current `persistPosOrderAndQueue()` writes the raw order projection into `queue`, overwriting a versioned envelope if used unchanged.
- The current dispatcher reads queue-row existence as eligibility and deletes the queue row on completion. It does not call `acknowledgeOperation()` or advance the acknowledgement watermark.
- Wiring the adapter alone is unsafe: pending operations would either be rejected when the old code requests `queued=false`, or be lost if a legacy delete were allowed. The old dispatcher could also misinterpret an empty watermark row as pending work.
- `wrapLegacyQueueRow()` remains a compatibility conversion scaffold. Its create `payload:{order}` is still a legacy projection, not the immutable V3 HTTP request. The conversion now intentionally leaves `request:null`; `selectNextOperation()` refuses to select it. The dispatcher must call `attachRequest()` only after building the exact V3 Order API request from the correct persisted source snapshot.
- Each operation may now carry a frozen request descriptor: `{endpoint:'flame-chick-order-api',method:'POST',query:null,body:<exact V3 JSON>}`, with a stable `requestFingerprint`. Headers, access tokens and other credentials are never persisted. The helper validates create identity/revision/catalog fields; append base/target revision, append UUID and full-order lines; and dedicated Dine-in settlement order/payment identity. Delivery collection is deliberately rejected from this local-order dispatcher.
- Only the first non-Needs-Review operation can be prepared. A descriptor is immutable under its operation ID; the same descriptor may be attached idempotently. An operation cannot be acknowledged until its frozen request exists and its fingerprint matches (`POS_OUTBOX_ACK_UNPREPARED`). The final queued Dine-in append carries the exact saved payment intent for append-plus-payment.
- The transactional adapter now persists request preparation in a readwrite transaction over the existing order and queue stores. This preparation itself is not network dispatch and does not mutate the order projection.
- Those invariants are implemented for the current Takeaway create and linked Dine-in append slices. Any next operation must adopt the same exact-request, first-operation-only, response-validation and atomic acknowledgement pattern.
- Keep per-order sequence order. Different orders may progress independently. Empty envelopes with a non-zero acknowledged watermark are not pending and must be excluded from UI counts, retries and dispatcher candidates.
- Keep strict Needs Review behavior: do not auto-convert/dispatch or delete historical review rows.
- Migrate one flow at a time only after native-browser IndexedDB transaction/refresh tests run in an environment where Chromium is available.

## 6. Source files examined
- `apps/flame-chick-pos/index.html`
- `apps/flame-chick-pos/order-outbox.js`
- `apps/flame-chick-pos/order-outbox-store.js`
- `apps/flame-chick-pos/sync-v3.js`
- `apps/flame-chick-pos/dinein-offline-queue.js`
- `apps/flame-chick-pos/payment-collection.js`
- `supabase/functions/flame-chick-order-api/index.ts`
- `supabase/migrations/20261124082809_flame_chick_unified_pos_order_sync_v1.sql`
- `supabase/migrations/20261124033426_flame_chick_payment_collection_v1.sql`
- `supabase/migrations/20261209100000_flame_chick_pos_dinein_append_v1.sql`
- `supabase/migrations/20261212100000_flame_chick_pos_dinein_payment_v1.sql`
- `supabase/migrations/20261214130000_flame_chick_pos_operation_ack_correlation_v1.sql`

## 7. Next safe implementation sequence
1. Keep the current Takeaway create and linked Dine-in append slices stable; retain native Chromium IndexedDB acceptance and exact response/acknowledgement coverage.
2. Audit the next independent operation contract: initial/unlinked Dine-in create versus dedicated payment-only Dine-in settlement. Select one and migrate its exact request, persistence, dispatch, validation and atomic acknowledgement together.
3. Keep Delivery collection in Online Orders; do not add it to the local-order outbox without a server-origin Online Orders representation.
4. Keep scheduled cancellation, server-linked table transfer and statusQueue as separate commands until their identities, actor rules and acknowledgements are defined.

## 8. User constraints — mandatory in every handoff
- **NEVER access Supabase Logs, Logs Explorer, Log Query, or Log Ingestion. Zero usage.**
- No Production test orders, payment/table writes or hosted Supabase changes.
- No merge, deployment, Worker promotion or live traffic changes without separate explicit user approval.
- No changes to `main`, release branches, Website, Admin or Rider.
- No Vercel, paid upgrades, new/staging Supabase project, rebuilds or multi-device leases.
- Staff offline access remains explicitly deferred.
- Preserve append-only Dine-in add-ons, dedicated Dine-in payment-only settlement, Rider-delivered-then-Cashier-collected Delivery payments, server-side V3 pricing/role checks, stable IDs/fingerprints and single-terminal behavior.
