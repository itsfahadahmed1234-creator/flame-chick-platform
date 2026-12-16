# Flame Chick POS — fulfillment outbox integration handoff
**Updated:** December 16, 2026  
**Purpose:** Resume the existing POS reliability work without rebuilding the app or replacing its database architecture.

## Current repository state

- Repository: itsfahadahmed1234-creator/flame-chick-platform
- Existing working branch: fix/pos-dinein-table-amendments-2026-12-09
- Existing PR: #61, open, Draft, unmerged
- Latest fully tested source/test head: 807005951be7380b06b68df586af88790d61afbb.
- Base branch remains `release/pos-rider-delivery-optimization-2026-11-28`.
- A documentation-only commit will advance the branch head; re-read the PR head before further edits.




## December 16, 2026 — review preview refreshed

- Updated the existing POS review alias to Worker version **63** (`0b9f9338-6080-4a11-b8a9-424d25623c81`). Preview URL: https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev
- Upload workflow: [run 49778252551](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49778252551), source commit `d0ad1cb4cbb9eb5312c3f9a1e42240df7740d716`. It completed the full POS regression suite, allowlisted asset build and Wrangler dry-run before uploading 6 changed assets as a version-only review candidate.
- Cloudflare version metadata confirms alias `dinein-review` points to version 63. The live Production deployment remains on its existing version at 100%; no Worker deployment or traffic percentage was changed.
- **Important backend boundary:** this review version uses the existing live Production Supabase resources. Use it for visual/read-only inspection only. Do not submit test orders, payments, table saves, cancellations or other writes from the preview.
- The one-time push trigger used to run this upload has been reverted. The review workflow is back to its manual approval input; routine pushes do not upload a review version.

## December 16 update — replay-safe sync and POS Delivery collection

Validated source/test head: 807005951be7380b06b68df586af88790d61afbb. PR #61 remains open, Draft and unmerged.

### Reliability changes

- Frozen request replay: Takeaway and Delivery create retries no longer rebuild a prepared request against a newer V3 catalog. Dine-in initial create and append reuse the durable request body. Local order snapshot checks still reject real cashier edits after freezing.
- Delivery fee snapshots: every new V3 POS Delivery request carries the original configured fee (the pre-waiver fee for Free Delivery). A never-accepted stale receipt is rejected with a fee-change response; an already-accepted identical request can recover its original database acknowledgement and original saved total.
- Database request proof: migration 20261216100000_flame_chick_pos_frozen_request_replay_v1.sql stores a 64-character raw-client-request hash on POS create, later revision and Dine-in append updates. The Order API uses this hash plus the saved order, exact append audit event and/or payment ledger to repair a lost or malformed acknowledgement. Different details at the same revision remain conflicts. Legacy clients fall back to their canonical request hash.
- Delivery collection outbox: POS-origin Delivery payment collection after Rider Delivered now uses the reserved delivery_collect operation. The Cashier modal recovers the same request ID, amount and method from the local order after reload. The pending payment and operation are committed in one IndexedDB transaction; the exact frozen request is sent; only an exact order/request/amount/method/payment-ledger acknowledgement atomically clears the pending payment and advances the outbox watermark. Wrong acknowledgements preserve the same payment operation. A collection is refused if the order is not Delivered or the outstanding balance no longer matches.
- Website-origin Delivery payment remains on the existing direct Online Orders payment route. Rider delivery/status behavior is unchanged. Delivery create stays unpaid.

### Current validation on 80700595

All four required PR workflows passed:

- POS Session and Dine-in Production Promotion Checks — run 49770352859: success; includes full POS regression, native Chromium IndexedDB, asset build and non-deploying Worker-bundle validation.
- POS Offline History Reconciliation Regression — run 49770352897: success.
- POS Arrival Chime and Compact Inbox Status — run 49770352884: success.
- QA POS Dine-in Revision and Payment Recovery on Local Supabase — run 49770352876: success; applied full migration history on a disposable local stack without log services, ran Dine-in revision/payment/idempotent replay/table-release SQL checks and stopped the stack.

Additional focused regressions cover exact Delivery payment acknowledgement, lost-response retry with the same frozen request, invalid state/balance, idempotent IndexedDB enqueue, no duplicate operation IDs, and preservation of the Website payment flow. Native Chromium IndexedDB also commits the POS Delivery collection intent and operation together, closes/reopens the database, retries the identical frozen payment request, and verifies order/payment plus acknowledgement-watermark commit on tested head 807005951be7380b06b68df586af88790d61afbb.

### Remaining work and safety

- Complete supervised manual acceptance across Dine-in, Takeaway and Delivery (offline save, refresh/reopen, reconnect, lost response after server acceptance, exact replay, correct status/fees/payments/history). No hosted Production test writes are authorized.
- status_command remains unmapped. Do not connect generic status/cancel actions until stable command IDs, permissions, durable retries and exact server acknowledgement are specified.
- Production-linked Dine-in table transfer stays blocked until a dedicated server transfer command exists.
- Staff offline access remains deferred.
- No hosted Production order/payment/table write, hosted migration, live deployment, traffic promotion or merge occurred. The version-only review upload above is the sole Worker upload; the existing 100% Production deployment was not changed. Supabase Logs / Logs Explorer / Log Query / Log Ingestion were not accessed.


## December 16 update — scheduled Dine-in removed; current PR validation

- Latest tested source/test head: `1dbe8d92995c37410ce379d9cc1f69201965cca7`. Existing PR #61 remains open, Draft and unmerged on `fix/pos-dinein-table-amendments-2026-12-09`.
- There was no standalone `schedule-order` Edge Function or separate API route on this branch. The feature was the embedded POS scheduled Dine-in/preorder flow. Removed its order-entry controls, scheduled-orders table panel/actions, prep-time settings, timer/auto-open functions, and scheduled-order reopening path.
- Product/deal availability scheduling remains intact, including Flame Hour. The Order API's legacy `scheduled_for`/`prepare_at` compatibility is intentionally retained for an older already-running POS build; the new POS no longer sends these fields and forces Dine-in `kitchen_timing='now'`.
- New Dine-in orders now always require a table and save as `Open`. Existing Dine-in append, payment-only settlement, no-kitchen-amendment and table-release semantics remain unchanged.
- Old locally stored Scheduled Dine-in checks are not deleted or silently converted. A top-level sync-pass guard runs before every fulfillment dispatcher, including for checks that already have a Production order ID, and preserves their order/outbox rows for Manager review.
- Regression coverage verifies removed UI/timer/actions, normal immediate table-bound Dine-in, immediate V3 payloads, legacy Scheduled row preservation/no request send, and the guard's ordering before dispatch.

### Validation on `1dbe8d9`

All four required PR workflows passed:

- POS Session and Dine-in Production Promotion Checks: run `49740970922` — success; includes full POS/release regression, native Chromium IndexedDB, allowlisted assets build and Worker-bundle validation without deployment.
- POS Offline History Reconciliation Regression: run `49740970505` — success.
- POS Arrival Chime and Compact Inbox Status: run `49740970477` — success.
- QA POS Dine-in Revision and Payment Recovery on Local Supabase: run `49740970672` — success; disposable local stack, explicitly without log services, used for migrations and Dine-in revision/payment/idempotent replay/table-release regression.
- The additional push promotion workflow `49740964766` also passed. No hosted Supabase migration, Production order/payment/table write, deployment, Worker upload or merge was performed.

### Updated unresolved work — no scheduled-order feature is to be reintroduced

1. Delivery configuration snapshot and exact replay are implemented and covered by API/dispatcher/SQL regression tests. New POS Delivery receipts carry their original fee; an unaccepted stale receipt is rejected for cashier confirmation, while an already-accepted exact request can recover its original acknowledgement.
2. status_command remains an intentionally unmapped outbox kind. Keep order-status/cancel command work separate from order create snapshots and give each command a stable request identity plus canonical acknowledgement before connecting it to the outbox.
3. Production-linked Dine-in table transfer remains blocked locally until a dedicated server transfer command exists. Do not retarget a frozen initial-create request.
4. Complete supervised manual/local acceptance for Dine-in, Takeaway and Delivery: offline save, refresh/reopen, reconnect, server-accepted/lost-response replay, retry, duplicate prevention, correct fees/status/payments and history reconciliation. User testing must not use the hosted Production site without explicit approval.
5. Staff offline access remains deferred.

### Next implementation step

Next: perform the supervised cross-fulfillment acceptance matrix. Preserve current create/append/settlement/Delivery-collection dispatchers; do not revive scheduled Dine-in or use raw queue writes. Then define the separate status_command contract and server-backed table transfer only as independent, reviewed operations. Re-read the actual PR head before every write.

## What is implemented in this checkpoint

The POS has not been rebuilt. Phase 3 work continues on the existing order and queue IndexedDB stores, with the existing versioned operation envelope and transactional adapter. The newest December 16 update below supersedes the earlier Delivery collection and fee-snapshot boundary notes.

### Create routes

All three normal POS fulfillment create routes now use operation-specific dispatchers built around the same frozen-request and acknowledgement contract:

- Dine-in initial create: createDineInCreateDispatcher uses the original initialDineInSyncSnapshot, not a mutable latest order projection. It prepares and persists the exact V3 Order API request before sending it. It validates order identity, sync UUID, revision, fulfillment, non-additive core fields, and exact response correlation.
- Takeaway create: createTakeawayCreateDispatcher uses the shared create dispatcher with local Takeaway mapped to API pickup. It preserves the existing V3 payload builder and exact create acknowledgement rules.
- Delivery create: createDeliveryCreateDispatcher uses the shared create dispatcher with Delivery fulfillment. It sends the normal V3 Delivery selection/address payload; the server remains authoritative for the trusted delivery area fee. Delivery create is kept unpaid. Cashier payment collection is not embedded in this create.

For each create, the exact HTTP request body is frozen in the outbox before network dispatch. A retry reuses that same body and stable operation identity. The first operation is dispatched only after it has a durable request descriptor. The operation is consumed only after the exact order ID, local sync UUID, revision and API fulfillment are acknowledged. The local order projection and acknowledgement sequence watermark are committed together.

### Dine-in follow-on operations

- Local additions made before the first online sync or while the initial create request is in flight are compared against the original create snapshot and become append-only Dine-in revisions after the create is acknowledged.
- The create acknowledgement transaction advances the create watermark and exposes the next append operation in the same IndexedDB transaction.
- A locally closed table with new additions attaches its exact full-balance payment to the final newly reconciled append in the same transaction.
- If the create has no append tail, a payment taken after the create request was frozen becomes a same-revision dinein_settle operation.
- Existing server-linked Dine-in append and payment-only settlement dispatchers remain separate. Dine-in add-ons are not resent as a new order and are not re-sent to the kitchen.

### Queue and recovery protection

- The former POS scheduled Dine-in state transitions/list/timer were removed in the December 16 schedule-removal update above. Do not implement or restore scheduled Dine-in ordering. The separate product/deal availability scheduler remains supported.
- The paid-order recovery path now uses the same persistence helper instead of writing the order and deleting its queue row in separate transactions.
- The POS index and shared outbox modules were scanned for direct `orders`/`queue` writes. Remaining writes in the index are the pre-adapter fallback transaction (orders and queue changed atomically) and the dedicated `statusQueue` command writer. Queue/order projection writes otherwise use the transactional adapter.
- The ordinary sync catch path updates the first versioned operation state through the transactional adapter; transient failures keep the same frozen request, and permanent failures remain Needs Review.
- Delivery collection remains on the existing Online Orders path after Rider Delivered. The local Delivery create dispatcher rejects a pre-delivery cashier payment intent.

### Atomic local backup and restore

- Added `apps/flame-chick-pos/backup-restore.js` and wired the existing Backup/Restore UI to it. The existing `FLAME-CHICK-POS-backup-v1` file format is unchanged; no IndexedDB version bump or database migration was introduced.
- Backup export reads all nine local stores in one readonly IndexedDB transaction.
- Restore validates all nine arrays, row/key shapes, duplicate keys, queue-to-order links, supported outbox schema version, and versioned queue identity/fingerprint/watermark contract before opening a write transaction.
- Restore clears and repopulates all nine stores in one IndexedDB `readwrite` transaction and reports success only on transaction completion. Any write failure/interruption aborts the transaction, leaving the previous local database intact.
- `Needs Review` operations and acknowledgement watermarks are restored unchanged. Native Chromium IndexedDB tests cover valid restore, invalid backup rejection before writes, interrupted transaction rollback, exact all-store replacement and review-state preservation.

### Legacy status-command queue

- Removed a superseded duplicate `compactStatusQueue` implementation. The active compaction now reads, collapses, clears and rebuilds the status queue inside one `readwrite` transaction.
- Added `acknowledgeStatusQueueIntent`: after a status API acknowledgement, it compares the saved intent version and status and conditionally deletes the row in the same transaction. A newer cashier status selection cannot be erased by an older response.
- This remains a separate legacy status-command stream, not a generic order create/append/payment outbox. The existing Order API status/cancel route has request-ID idempotency and server-side role checks, but scheduled-order actions are not yet wired to a durable command/reconciliation contract.

### Dine-in table transfer guard

- The local table-transfer action now refuses to change a Production-linked check because no dedicated server table-transfer command is currently implemented.
- It also refuses a versioned/in-flight initial create, so a saved/frozen create request cannot keep an old table while the visible local order is silently rebased to another table.
- The pre-Production initial Dine-in table rebase remains available when no server identity or pending versioned create operation exists.

## Earlier validation baseline on source/test head `de50a87a0165a4d9e5ebb4a604b9fec54e474748`

All four required PR workflows passed:

- POS Session and Dine-in Production Promotion Checks: run `49729493017` — success. Includes POS/release regression, native Chromium IndexedDB acceptance, allowlisted POS asset build and Worker-bundle validation without deployment.
- POS Offline History Reconciliation Regression: run `49729492951` — success.
- POS Arrival Chime and Compact Inbox Status: run `49729492950` — success.
- QA POS Dine-in Revision and Payment Recovery on Local Supabase: run `49729493062` — success. It used a disposable local Supabase stack without log services, exercised the repository migration history, POS revision/payment/replay and table-release regressions, and stopped the stack.

Native Chromium acceptance now additionally verifies the atomic nine-store backup snapshot/restore, validation-before-write, rollback after an interrupted restore, and preservation of a `Needs Review` operation and its acknowledgement watermark. It also covers the Dine-in initial create-to-append handoff, Delivery create acknowledgement, Takeaway create, linked append, payment-only settlement, abort and reload. No test request reached Production.

A separate Cloudflare status named `Workers Builds: flame-chick-platform` reported failure on this branch. It is not one of the four required POS PR workflows; no direct Cloudflare build/deploy action was invoked and its deployment impact was not independently verified. The PR's `upload-review-version` job was skipped.

## What this does not mean

This is a meaningful reliability milestone, not permission to call the POS fully production-ready yet. No end-to-end manual verification was performed against the hosted Production POS in this task.

The following still need a deliberate audit or separately defined operation contract:

1. Explicit local backup/restore is now atomic and covered by native IndexedDB tests. This does not validate a backup against Production data or authorize restoring over another terminal/browser's current data.
2. The POS scheduled Dine-in workflow has been removed; no cancel/assign/auto-open/send-now work for that feature should be implemented. The distinct `status_command` outbox kind still has no approved route mapping. If normal POS status/cancel actions are later moved to the shared outbox, define their request IDs, permissions, idempotent server response and exact acknowledgement first.
3. Server-linked Dine-in table transfer is now blocked locally until a dedicated Production transfer command exists. Pre-Production rebasing is also blocked once the initial create is versioned/in-flight.
4. The legacy `statusQueue` compaction and exact-intent acknowledgement are transactional, but this queue remains a separate command stream. It is not evidence that a normal POS status/cancel command has been migrated to the shared order outbox.
5. The current POS index and shared outbox modules have had a direct order/queue IndexedDB write inventory; any newly discovered/manual recovery path must still use the transactional adapter. Do not bypass it with raw writes or deletes.
6. Delivery fee snapshot validation and accepted-request replay are implemented and covered by tests. Server-side V3 pricing and active-area/fee validation remain authoritative; a never-accepted stale snapshot is rejected, while an exact already-accepted request recovers its original order/fee/total/payment acknowledgement.
7. Keep the full cross-fulfillment acceptance matrix: offline save, refresh/reopen, network interruption after server acceptance, exact idempotent replay, reload, retry, server history match, payment state, no duplicate orders/payments, and catalog/Delivery configuration changes between save and sync.

## Business rules that must remain unchanged

- Dine-in: save/open a table without sending amendments to the kitchen; add-ons are append-only; payment-only close is a dedicated same-revision settlement; table release does not falsely imply server payment confirmation.
- Takeaway: local receipt and immutable create request must survive offline/reload and exact retry.
- Delivery: create as unpaid; Rider marks Delivered; Cashier/authorized staff collects payment afterward from Online Orders. POS-origin collections now use a durable delivery_collect outbox operation with exact payment-ledger acknowledgement and same-ID retry; Website-origin collections keep the direct Online Orders route. Never collect at create time.
- Server V3 catalog pricing, modifier/deal validation, branch permissions and delivery-area pricing remain authoritative.
- Preserve one-terminal behavior. Do not introduce multi-device leases/device IDs as a shortcut.
- Staff offline access remains deferred.

## Immediate next work

1. Continue from PR #61 and this branch only; re-read the actual head before changing files.
2. Continue Phase 4 with a Delivery-area fee/name/configuration snapshot and exact-retry design. The check must distinguish an unaccepted stale draft from an already accepted order whose original acknowledgement was lost; do not block the latter before idempotent recovery.
3. Keep `status_command` separate from create/append/settlement. Add normal POS status/cancel commands only after defining durable request identity, server permissions, offline retry and exact acknowledgement.
4. Keep Production-linked Dine-in table transfer blocked until a dedicated server transfer contract exists.
5. Re-run the four required PR workflows on the final source/test head before asking for review deployment or merge approval.

## Absolute constraints

- NEVER access Supabase Logs, Logs Explorer, Log Query or Log Ingestion. Zero usage.
- No Production order, payment or table writes; no hosted Supabase changes or hosted migrations.
- No merge, deployment, review upload, Worker promotion or live traffic changes without separate explicit user approval.
- Do not change main/release branches or Website, Admin or Rider apps.
- No Vercel attempts, paid upgrades, staging Supabase project, application rebuild or multi-device conflict architecture.
- Staff offline access remains deferred.
