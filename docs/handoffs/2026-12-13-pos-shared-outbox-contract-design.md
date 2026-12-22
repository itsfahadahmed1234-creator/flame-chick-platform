# POS shared durable outbox — Phase 3 design
**Date:** December 13, 2026  
**Status:** Design/audit complete. Step 3.1 operation contract and Step 3.2 transactional adapter are implemented. Runtime integration is incremental: Takeaway create-only and server-linked Dine-in append dispatchers are wired; other operation kinds remain separate.  
**Branch:** `fix/pos-dinein-table-amendments-2026-12-09` / PR #61.

## December 14, 2026 — Step 3.2 adapter implementation update

Implementation/test head at this update: c8ed7a9c5bb105ba3f44f72f2c7baaecc9cedbda. See the dedicated [December 14 adapter handoff](2026-12-14-pos-transactional-outbox-indexeddb-adapter.md) and current [continuation handoff](2026-12-12-pos-offline-first-continuation.md).

- Added apps/flame-chick-pos/order-outbox-store.js using only the existing orders and queue IndexedDB stores; no IndexedDB version/store migration.
- Added apps/flame-chick-pos/tests/order-outbox-store.test.cjs (17 tests) and registered it in test:cloudflare.
- Adapter exposes atomic order+queue persistence, lazy legacy envelope conversion, append/update, exact acknowledgement and read operations. It retains the acknowledgement sequence watermark when the pending operation list becomes empty.
- Hardened order-outbox.js to reject malformed versioned envelopes and inconsistent acknowledgement watermarks.
- Node transaction-model adapter suite passed 17/17. Native-browser Chromium IndexedDB verification is not complete because headless Chromium could not start in this environment.
- Three PR workflows passed on c8ed7a9: 49273239023, 49273238965 and 49273239006. Disposable local-Supabase workflow 49273239091 completed successfully. All four PR workflows passed on implementation/test head c8ed7a9.
- Critical: the adapter is not loaded by index.html and not connected to the sync dispatcher. Existing runtime and server contract remain unchanged. No SQL, API, hosted database, Production data or Worker traffic changes.
- Next: complete the native IndexedDB/restart/refresh evidence and audit all existing order/queue writes before beginning Step 3.3 migration one fulfillment at a time. Do not dispatch operations[] yet.

## December 14, 2026 — operation acknowledgement map and integration gate

See the [operation-to-acknowledgement map](2026-12-14-pos-operation-acknowledgement-map.md) for the source-backed endpoint/request/response matrix.

The current sources and validated response-correlation migration establish:
- `create_order` is based on the V3 `sync_pos_order` request; `syncOrderId` is sent as `local_order_id`, and the server builds `flame-chick-pos-${local_order_id}` as its idempotency key.
- `dinein_append` uses the saved append request UUID and exact base/target revision. The forward patch echoes `amendment_request_id` and, for same-revision replay, checks the UUID against the exact `pos_dine_in_items_added` audit row.
- `dinein_settle` remains on its dedicated API/RPC with exact response validation.
- Append-with-payment now returns append and payment correlation fields; the authenticated API verifies the payment request ID, amount, method and payment ID against the prepared command before returning success.
- Delivery collection remains an Online Orders modal flow outside the local order queue. Its forward-patched SQL response returns order/request IDs on both first success and idempotent replay; the API checks exact order/request/amount/method/payment UUID and financial state, while the UI requires full-balance paid/completed/zero-balance state.
- The existing direct Delivery-create helper has no in-file call site. Do not treat it as the active shared-outbox route without re-audit.
- Remote order/history reconciliation still cannot consume a pending command without operation-specific identity evidence. Scheduled cancellation and server-linked table-transfer semantics remain unresolved.

**Runtime gate:** do not connect the storage adapter to the old dispatcher. The old dispatcher still consumes queue snapshots and deletes rows without updating the operation sequence watermark. In addition, the legacy-to-envelope converter retains an order projection rather than a frozen, replay-ready V3 request. Response correlation, immutable payload design, and adapter/dispatcher migration must be implemented and tested together before any versioned operation is dispatched.

## December 16, 2026 — fulfillment create routes and shared outbox status

The existing branch now has three create wrappers over the immutable POS create dispatcher: Dine-in initial create, Takeaway (API pickup), and Delivery (API delivery). Dine-in create is built from the saved initial snapshot; additions made before or during the first POST are exposed as append revisions only after exact create acknowledgement. Delivery create rejects premature payment; Rider Delivered and Cashier payment collection remain on the separate Online Orders path.

Linked Dine-in append and same-revision payment-only settlement remain operation-specific. All create/append/settlement requests are durably attached before send, retried unchanged, and acknowledged with an atomic local order + sequence watermark update. Scheduled-order transitions and paid-order recovery now preserve existing versioned queue envelopes via the same persistence adapter.

Validated source/test head 5c0b21b510f8436bdfe04fe7866ac952f337fa31 passed PR Promotion 49719169934 (including native Chromium IndexedDB), Offline History 49719169987, Arrival/Layout 49719169997 and disposable local-Supabase 49719170010. No hosted Production writes or deployment. See [December 16 fulfillment handoff](2026-12-16-pos-fulfillment-outbox-integration.md).

## December 15, 2026 — first operation-specific runtime slices are live in branch source

**Current tested source/test head:** `51e42b3bc6b524c71879ef6771dd6adb88c0fa5b`. See the current [continuation handoff](2026-12-12-pos-offline-first-continuation.md), [transactional adapter handoff](2026-12-14-pos-transactional-outbox-indexeddb-adapter.md), and [operation map](2026-12-14-pos-operation-acknowledgement-map.md).

- Takeaway create-only outbox dispatch remains wired.
- Server-linked Dine-in append now uses the immutable `dinein_append` operation: saved full snapshot + append delta, frozen exact V3 request, first-pending-only sequential send, strict order/append/revision correlation, optional exact append-plus-full-payment acknowledgement, and atomic order+ack watermark commit.
- Adapter reconciliation adds a later saved append into the current envelope transactionally; acknowledgement callback reads the latest order so an add-on saved during the first request remains in the queue and is dispatched next.
- Non-additive Dine-in core/table drift fails closed. Table transfer and remote table refresh are blocked while local append/revision/payment commands are unacknowledged. History reconciliation keeps pending operations and empty acknowledgement watermarks.
- Initial/unlinked Dine-in create remains on its legacy path; payment-only settlement remains the dedicated `settle_dinein_payment` endpoint; Delivery collection stays in Online Orders after Rider Delivered. Scheduled cancellation, server-linked table transfer commands and statusQueue are not migrated as generic operations.
- Native Chromium IndexedDB acceptance uses a local fixture and mocked sender, not Production. No Production order/payment/table writes, hosted DB changes, merge or deployment.
- Current head checks passed: Promotion [49578264781](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578264781), Offline History [49578265003](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578265003), Arrival/Layout [49578264748](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578264748), and push Offline History [49578250974](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578250974). The local-Supabase run [49578265080](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/49578265080) was in progress at last check and excludes log services.
- PR #61 remains Draft, open and unmerged. **Never access Supabase Logs, Logs Explorer, Log Query or Log Ingestion. Zero usage.**

## December 14, 2026 — response-correlation gates closed; runtime gate remains

- Forward-only migration: `supabase/migrations/20261214130000_flame_chick_pos_operation_ack_correlation_v1.sql`.
- Current tested head: `aca84ad02e8e4c705889b5e5f0492dfa94a3c8c2`. Push local-Supabase run `49306753357` passed migrations and Dine-in revision/payment/replay/table-release SQL tests with log services excluded. PR checks `49306766219`, `49306766279`, and `49306766438` passed.
- Matching PR local-Supabase check `49306766284` initially hit a parallel-run port collision on 54322 before migrations; rerun attempt 2 passed. All four required PR workflows passed on tested source/test head `aca84ad02e8e4c705889b5e5f0492dfa94a3c8c2`.
- This closes the response-correlation gaps only. The adapter remains disconnected from the legacy dispatcher; legacy conversion still needs to freeze a full replay-ready V3 request, native-browser IndexedDB tests remain outstanding, and dispatcher/acknowledgement must be migrated as one transactional unit.

## Objective
Unify the POS's local durability and operation ordering for Dine-in, Takeaway and Delivery without flattening their distinct business rules or replacing currently working endpoints. Preserve the one-terminal model and all stable identities. This is an incremental adapter/format migration, not a new checkout flow.

## Current state observed in code
Relevant source:
- `apps/flame-chick-pos/index.html`: IndexedDB `orders` and `queue` persistence, receipt finalization, unified sync pass.
- `apps/flame-chick-pos/dinein-offline-queue.js`: immutable Dine-in append queue and local payment acknowledgement.
- `apps/flame-chick-pos/sync-coordinator.js`: single-pass serialization and retry classification/backoff.
- `apps/flame-chick-pos/sync-v3.js`: stable local sync identity, revisions and canonical V3 order payload construction.
- `apps/flame-chick-pos/payment-collection.js`: stable payment request construction and validation.
- `supabase/functions/flame-chick-order-api/index.ts`: current server command adapters.

### Existing order types are not using one operation model
| Order type / command | Current local representation | Retry identity / ordering |
|---|---|---|
| Initial Dine-in create | Full order projection in `orders`; queued order mirror in `queue` | `syncOrderId` + `localRevision`; initial full-order sync contract |
| Dine-in add-on | `pendingDineInAppends[]` embedded in the order projection; queue row mirrors that order | Each append has `requestId`, `baseServerRevision`, `localRevision`, new `items`, `fullItems`, `fullOrderSnapshot`, `createdAt`; acknowledgement consumes the first append |
| Dine-in payment/close | `pendingPayment` plus local Paid/closed flags and queued order row | Stable payment `requestId`; now uses dedicated `settle_dinein_payment` if no append is pending |
| Takeaway / Delivery create | One full current-order snapshot row in `queue` after receipt confirmation | `syncOrderId` + `localRevision`; payload is rebuilt from the queued snapshot |
| Delivery payment after Rider Delivered | Server/payment command and local pending-payment state | Delivery-only `collect_payment`; Rider action remains separate from Cashier collection |

The common `sync-coordinator.js` serializes a sync pass and applies retry state per queued order. It does not currently define a first-class immutable operation sequence. A queue row is primarily a mirror of the latest order projection; Dine-in append commands and payment intent are stored in other order fields.

## Design principles
1. **Order projection and outbox command commit together.** Every user action that changes a future server state persists its local projection and operation in the same IndexedDB readwrite transaction.
2. **One stable operation identity per action.** Retries must resend the same operation ID and byte-equivalent semantic payload; never mint a new request ID because a response was lost.
3. **Order sequence is independent from content revision.** Content revision still protects item edits; sequence orders create, append, settlement and other commands, including commands that do not change order content.
4. **Operations are immutable.** A payload change under an existing operation ID becomes a conflict / Manager Review, never an in-place edit.
5. **Per-order sequential execution.** A later operation cannot pass an earlier pending, syncing, failed or Needs Review operation. Different orders remain independent.
6. **Server authorization and validation stay authoritative.** The outbox is not permission to trust client totals or roles. Existing branch roles, V3 pricing, historical configuration policy and exact server acknowledgements remain enforced.
7. **Backward compatibility first.** Existing IndexedDB orders and queue rows must continue to sync. Convert legacy shapes lazily and deterministically without changing their IDs or request fingerprints.
8. **No multi-device coordination.** The business operates one POS terminal; do not add leases, device registries or distributed locks.

## Proposed operation envelope
The initial implementation should embed a versioned `operations[]` array in the existing per-order `STORES.queue` row, while preserving the current queue-row fields as a compatibility mirror. This avoids introducing a new IndexedDB store or bumping the DB version in the first step. It also lets old code continue to read the current projection fields until dispatch is fully migrated.

Illustrative shape (types are conceptual; exact field names must be finalized in code review):
```js
{
  ...orderMirrorFields,             // existing sync fields kept during migration
  outboxSchemaVersion: 1,
  operations: [
    {
      operationId: "stable UUID",
      localOrderId: "local key",
      syncOrderId: "stable order UUID",
      sequence: 1,                   // monotonic within this order
      kind: "create_order",
      baseRevision: null,
      targetRevision: 1,
      payload: { /* immutable command payload */ },
      payloadFingerprint: "canonical local fingerprint",
      state: "pending",             // pending | syncing | failed | needs_review
      attempts: 0,
      nextAttemptAt: 0,
      createdAt: "ISO timestamp",
      lastAttemptAt: null,
      lastError: null
    }
  ],
  lastAcknowledgedSequence: 0
}
```

Important constraints:
- `operationId` should be the existing stable request UUID wherever one already exists: Dine-in append `requestId`, Dine-in payment `pendingPayment.requestId`, and Delivery collection's request identity. Do not replace stable production IDs merely to fit the new envelope.
- Initial create currently uses `syncOrderId` / local-order identity and the existing initial request fingerprint. In the first compatibility pass, represent that as a legacy-compatible `create_order` operation and use the existing stable identity/idempotency fields. Introduce a separate create operation UUID only when the server adapter can persist and enforce it end-to-end.
- The local fingerprint is for detecting accidental client mutation and exact retry; the server must independently calculate and validate payload fingerprints.
- Do not store credentials, bearer tokens, or secrets in the outbox.
- Do not copy sensitive card/bank credentials into an operation payload. Store only currently supported method/reference fields.

## Legacy conversion rules
1. **Old Takeaway/Delivery queue snapshot:** lazily wrap it as a `create_order` operation using its existing `syncOrderId`, `localRevision`, and exact saved snapshot. Do not rebuild the old payload from today's cart/catalog before first replay.
2. **Dine-in `pendingDineInAppends[]`:** map each saved append to an operation in array order. Preserve `requestId`, base/target revisions, items, full item snapshot and timestamp byte-for-byte. Keep the legacy array until the first operation is acknowledged and its removal is persisted atomically; a retry after lost acknowledgement uses the same request ID.
3. **Dine-in `pendingPayment`:** map to `dinein_settle` only when no append is pending. Preserve its exact request UUID, amount and method. If appends remain, the payment operation is sequenced after them and is attached to the final append under the existing append contract until server adapters explicitly support a separate queued payment command.
4. **Legacy order with no queue row:** only the strict receipt-confirmed recovery filter added in Phase 2 may recreate a queue row. Never infer confirmation from the mere existence of an order or its items.
5. **Unknown/out-of-policy legacy states:** preserve locally and set Manager Review rather than guessing or assigning a new operation identity.

## Server adapter mapping — do not change business semantics
- `create_order` → existing authenticated `sync_pos_order` initial create path.
- `dinein_append` → existing append contract in the POS Order API / Dine-in migration.
- `dinein_settle` → new authenticated `settle_dinein_payment` operation in the December 12 migration.
- `delivery_collect` → existing Delivery-only `collect_payment`, still only after Rider Delivered.
- Status/cancel/reject commands remain governed by their existing role and state-transition RPCs; do not silently fold them into item-sync snapshots.
- No new RPC, migration or schema change is required just to introduce the local envelope. Add server operation IDs/fingerprints only when a separate endpoint needs them and the contract is reviewed.

## Sequenced implementation steps
### Step 3.1 — pure operation-envelope module
Add a small testable module (suggested path `apps/flame-chick-pos/order-outbox.js`) with pure helpers:
- validate/normalize envelope version and operation shape;
- create or lazily wrap legacy snapshot operations;
- convert Dine-in append/payment shapes without changing IDs/payloads;
- append an immutable operation with the next per-order sequence;
- select the next eligible operation (strictly earliest sequence);
- apply an exact acknowledgement and remove/advance the head only after identity, sequence, revision, operation ID and response contract match;
- classify transient vs permanent failure without erasing payload or attempt history.

No IndexedDB access or network calls inside this pure module.

### Step 3.2 — IndexedDB transaction adapter
Use the existing transaction helper to update the local order and its queue-row envelope atomically. Add no new store / database version unless the pure contract proves an existing row cannot represent the queue safely. Add transaction abort, duplicate operation ID, stable retry and interrupted acknowledgement tests.

### Step 3.3 — migrate one fulfillment at a time
1. Takeaway/Delivery initial receipt confirmation → one `create_order` operation.
2. Dine-in append → ordered `dinein_append` operations preserving old request IDs.
3. Dine-in payment-only / append+payment → ordered settlement operation using the new API, with no double-send of payment.
4. Delivery collection → Delivery-only operation after Rider Delivered.
At each step, continue dual-reading old shapes and retain legacy fields until the adapter and test suite prove compatibility.

#### Runtime migration blocker — write-path inventory (December 14)
- Audited all queue mutations in index.html at c8ed7a9: 11 direct queue put/delete statements across scheduled-order transitions, table transfer, local retry, draft cleanup, completed/paid reconciliation, direct Delivery create acknowledgement, and history reconciliation, plus bulk backup restore.
- The atomic persistPosOrderAndQueue helper currently writes a raw order snapshot into queue and would overwrite a versioned envelope if used unchanged.
- Queue UI/count/dispatcher reads need to interpret versioned envelopes and ignore empty sequence-watermark rows.
- Each transition must have its own immutable command/ack semantics. In particular, a successful server response may consume only its exact operation; broad history reconciliation or merely seeing a related server order is not enough to discard a queued operation.
- Do not mechanically wire the adapter into these paths yet. Map commands and exact acknowledgements first, then migrate one flow at a time with tests. Details are in the December 14 adapter handoff.

## Step 3.4 — dispatcher + recovery
- Dispatcher selects the first unacknowledged operation for each order and processes the order sequence in strict order.
- Reuse `sync-coordinator.js` single-pass serialization and backoff; do not create a second concurrent worker.
- One failed order does not block independent order IDs.
- A response that is lost leaves the same operation pending. The server must replay by same request ID and return the same result.
- An acknowledgement mismatch never clears the operation; preserve it for Manager Review.
- UI sync counts are derived from pending operation heads without changing their meaning for existing receipts.

### Step 3.5 — remove compatibility only after evidence
Do not remove `pendingDineInAppends`, legacy queue-row fields or snapshot sync adapters until all legacy state conversions, refresh/restart/reconnect tests and idempotent server replay tests pass. No forced IndexedDB wipe or reset of real orders.

## Required regression matrix
- Initial create for Dine-in, Takeaway, Delivery; transaction commits projection + operation or commits neither.
- Save multiple different orders offline; refresh; reconnect; independent orders sync; one failed order does not block another.
- Same order: create → one or more Dine-in appends → payment/close; sequence never overtakes.
- Lost response for create, append, settlement and Delivery collection; same operation ID / payload replayed; no duplicate order, item or payment.
- Changed payload with old operation ID is rejected and retained for review.
- Crash between server success and local acknowledgement persistence; retry replays same operation and applies exact ack.
- Legacy queue snapshot wrapping and legacy append queue conversion preserve all IDs, fingerprints and revisions.
- Drafts never become sendable operations; the Phase 2 strict orphan-recovery filter remains mandatory.
- Online Delivery remains Rider Delivered → Cashier payment collection only.
- Existing printing, table release, status lifecycle, role checks and V3 pricing remain unchanged.
- Run all current POS, API, promotion and disposable local-Supabase workflows.
  
## Current constraints
- Work only on PR #61's isolated branch; no `main` or release changes.
- No Production order/payment/table tests, hosted Supabase writes or deploy/merge without explicit approval.
- **Never use Supabase Logs, Logs Explorer, Log Query or Log Ingestion.**
- Staff offline authentication / cold offline startup remain deferred.
- Do not add multi-device locks or leases.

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


- Phase 1 dedicated Dine-in payment-only settlement is implemented and validated.
- Phase 2 atomic Takeaway/Delivery order+outbox commit and strict legacy orphan recovery are implemented and validated.
- Phase 3: current architecture mapped and this design written; **no Phase 3 source changes yet**.
- Phase 4 historical catalog/Delivery configuration versioning is not started.

## Phase 3 Step 3.1 — pure shared outbox module implemented
**Source/test head at this handoff refresh:** `5e13cd8980ef0434d46a58e33fe46e4f8a067587`. PR #61 remains open, Draft and unmerged.

- Added `apps/flame-chick-pos/order-outbox.js`: deterministic UMD/CommonJS helper. It performs no IndexedDB access, network calls, UI work, clock reads or random ID generation.
- Added `apps/flame-chick-pos/tests/order-outbox.test.cjs` with 21 focused tests and included it in the `test:cloudflare` script in `apps/flame-chick-pos/package.json`.
- Covered canonical payload fingerprints, create operation validation, legacy Takeaway/Delivery create conversion, rejection of unconfirmed drafts and unknown fulfillment, Dine-in append conversion preserving request IDs and revisions, append-plus-payment identity, payment-only Dine-in settlement identity/revision, Delivery collection only after Rider Delivered, malformed payment data, revision-chain continuity, ordering, retry-state changes, exact acknowledgement, duplicate IDs and envelope validation.
- Legacy operation IDs are preserved: initial create uses `syncOrderId`; Dine-in append uses append `requestId`; Dine-in settle / Delivery collect use the pending payment `requestId`. Append+payment remains on the final append to preserve the current server API contract.
- The module is **not yet loaded by `index.html`** and the sync dispatcher does not yet consume `operations[]`. Existing POS runtime behavior is unchanged. No IndexedDB version/store, SQL migration, API endpoint or Production behavior changed in Step 3.1.
- Next: Step 3.2 adapter design and tests. It must preserve existing queue mirror fields and old IndexedDB formats, transactionally convert/reconcile legacy rows, retain stable IDs and only advance on exact server acknowledgement. Do not change live dispatcher until crash/restart/replay coverage passes.

### Latest GitHub branch checks
- `49084013704` QA POS Dine-in Revision and Payment Recovery on Local Supabase: **pending** (commit `5e13cd8980ef`).
- `49084013698` POS Offline History Reconciliation Regression: **completed/success** (commit `5e13cd8980ef`).
- `49084013706` POS Session and Dine-in Production Promotion Checks: **in_progress** (commit `5e13cd8980ef`).
- `49084013702` POS Arrival Chime and Compact Inbox Status: **completed/success** (commit `5e13cd8980ef`).
- `49083746063` Flame Chick POS Dine-in Review Version (no production traffic): **completed/success** (commit `c510e072a73a`).

The previous Phase 1/2 disposable local-Supabase run `49082466168` passed with log services excluded. Step 3.1 changes only a pure JavaScript helper and tests; no SQL or database migration changed.
