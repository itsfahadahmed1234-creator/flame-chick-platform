# Flame Chick POS — fulfillment outbox integration handoff
**Updated:** December 16, 2026  
**Purpose:** Resume the existing POS reliability work without rebuilding the app or replacing its database architecture.

## Current repository state

- Repository: itsfahadahmed1234-creator/flame-chick-platform
- Existing working branch: fix/pos-dinein-table-amendments-2026-12-09
- Existing PR: #61, open, Draft, unmerged
- Tested source/test head before this documentation update: 5c0b21b510f8436bdfe04fe7866ac952f337fa31
- Base branch remains release/pos-rider-delivery-optimization-2026-11-28.
- The documentation commit will advance the branch head; always re-read the actual PR head before further edits.

## What is implemented in this checkpoint

The POS has not been rebuilt. Phase 3 work continues on the existing order and queue IndexedDB stores, with the existing versioned operation envelope and transactional adapter.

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

- Scheduled-order state transitions (auto-open, cancel, assign table and send now) now call persistPosOrderAndQueue rather than writing a raw order snapshot directly into the queue store.
- The paid-order recovery path now uses the same persistence helper instead of writing the order and deleting its queue row in separate transactions.
- These changes preserve an existing versioned operation envelope and its acknowledgement watermark while retaining legacy queue compatibility for legacy rows.
- The ordinary sync catch path updates the first versioned operation state through the transactional adapter; transient failures keep the same frozen request, and permanent failures remain Needs Review.
- Delivery collection remains on the existing Online Orders path after Rider Delivered. The local Delivery create dispatcher rejects a pre-delivery cashier payment intent.

## Validation on tested source/test head 5c0b21b510f8436bdfe04fe7866ac952f337fa31

All four required PR workflows passed:

- POS Session and Dine-in Production Promotion Checks: run 49719169934 — success. Includes full POS/release regression, native Chromium IndexedDB commit/abort/reopen acceptance, POS public-asset build and Worker bundle validation without deployment.
- POS Offline History Reconciliation Regression: run 49719169987 — success.
- POS Arrival Chime and Compact Inbox Status: run 49719169997 — success.
- QA POS Dine-in Revision and Payment Recovery on Local Supabase: run 49719170010 — success. It started disposable local Supabase without log services, applied the repository migration history, exercised POS revisions, served Dine-in payment, idempotent replay and table release, and stopped the disposable stack.

Native Chromium acceptance now exercises the Delivery create acknowledgement and the initial Dine-in create-to-append handoff against real IndexedDB with mocked network responses. It also retains the prior Takeaway create, linked Dine-in append, payment-only settlement, abort and reload coverage. No test request reaches Production.

## What this does not mean

This is a meaningful reliability milestone, not permission to call the POS fully production-ready yet. No end-to-end manual verification was performed against the hosted Production POS in this task.

The following still need a deliberate audit or separately defined operation contract:

1. Explicit backup restore: currently a user-confirmed destructive replacement of local stores. Audit validation and restore crash recovery separately; do not mix it with normal sync dispatch.
2. Scheduled cancellation and changing a scheduled order to send now: queue-envelope overwrites are now prevented, but the server command/acknowledgement semantics for changing an already frozen scheduled request still need a dedicated review.
3. Server-linked table transfer and order cancellation/status changes: keep these distinct from append/create operations until their actor, request identity, revision and server acknowledgement are defined.
4. statusQueue remains a separate status command stream, not a local order outbox operation.
5. Continue the full direct IndexedDB write inventory. Normal create routes and the scheduled/recovery queue-overwrite paths in this checkpoint are covered; do not assume every historical/manual/restore writer is migrated.
6. Phase 4 historical catalog-publication and Delivery-area configuration validation remains separate and unstarted. Never trust a client-provided total or fee.
7. Keep the full cross-fulfillment acceptance matrix: offline save, refresh/reopen, network interruption after server acceptance, exact idempotent replay, reload, retry, server history match, payment state, no duplicate orders/payments, and catalog/Delivery configuration changes between save and sync.

## Business rules that must remain unchanged

- Dine-in: save/open a table without sending amendments to the kitchen; add-ons are append-only; payment-only close is a dedicated same-revision settlement; table release does not falsely imply server payment confirmation.
- Takeaway: local receipt and immutable create request must survive offline/reload and exact retry.
- Delivery: create as unpaid; Rider marks Delivered; Cashier/authorized staff collects payment afterward through Online Orders. Never collect at create time.
- Server V3 catalog pricing, modifier/deal validation, branch permissions and delivery-area pricing remain authoritative.
- Preserve one-terminal behavior. Do not introduce multi-device leases/device IDs as a shortcut.
- Staff offline access remains deferred.

## Immediate next work

1. Continue from this exact PR and branch after verifying the new documentation commit/head.
2. Audit explicit backup restore, scheduled command semantics, table transfer/cancel/statusQueue and all remaining direct IndexedDB writes.
3. Keep each next operation contract separate and migrate it end-to-end: frozen request, atomic order/outbox persistence, first-operation dispatch, exact server response, and atomic acknowledgement.
4. Re-run all four PR workflows on the final source/test head before asking for review deployment or merge approval.

## Absolute constraints

- NEVER access Supabase Logs, Logs Explorer, Log Query or Log Ingestion. Zero usage.
- No Production order, payment or table writes; no hosted Supabase changes or hosted migrations.
- No merge, deployment, review upload, Worker promotion or live traffic changes without separate explicit user approval.
- Do not change main/release branches or Website, Admin or Rider apps.
- No Vercel attempts, paid upgrades, staging Supabase project, application rebuild or multi-device conflict architecture.
- Staff offline access remains deferred.
