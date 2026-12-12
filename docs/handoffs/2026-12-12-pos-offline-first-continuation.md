# Flame Chick POS — current continuation handoff
**Date:** December 12, 2026  
**Read this file first when continuing this POS reliability work in a new chat.**  
**Plan:** [POS offline-first reliability correction plan](2026-12-12-pos-offline-first-reliability-plan.md)

## Current repository state at the start of this work
- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Work branch: `fix/pos-dinein-table-amendments-2026-12-09`
- Existing draft PR #61: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61
- PR base: `release/pos-rider-delivery-optimization-2026-11-28`
- Branch head before this plan's docs: `3aac2b7c0f828f8d92e5b6a8cd888331e39dcaf4`
- Latest POS implementation/test source before this plan: `13eab79ad5105913432b24a0ea8a86bcd6b5c826`
- PR #61 was open, Draft, unmerged; 135 commits and 20 changed files at the start of this work.
- Latest previous implementation handoff: [2026-12-11 Dine-in offline-first correction](2026-12-11-pos-dinein-offline-first-correction.md).
- Earlier product behavior and Dine-in implementation detail: [2026-12-09 Table 7 / Dine-in add-ons](2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md).

## User direction for this work
The user approved proceeding with the POS audit correction plan and explicitly deferred **staff offline access**. The current scope is reliable local persistence, cross-order-type sync durability, Dine-in settlement, and replay/recovery. Do not implement staff offline auth, offline staff grants, cold offline startup, token caching, or an offline application shell. That is a later separate project.

## Audit results carried forward
1. **Dine-in payment-only retry risk (highest priority):** An existing server-linked Dine-in order with no pending additions can still be sent through the ordinary full-order `sync_pos_order` path when payment is pending. The SQL migration checks the already-used order revision's request fingerprint before reaching the payment handler. If the reconstructed payload differs in any canonical content field, it rejects with `POS_ORDER_REVISION_CONFLICT`. The POS matcher `serverOrderMatchesSyncPayload` does not currently compare every canonical fingerprint field (notably catalog publication/version, schedule/prepare/kitchen timing and original POS-created timestamp). The exact differing fingerprint field in older Table 2 / Table 5 cases is not proven.
2. **Takeaway/Delivery local commit gap:** Receipt finalization writes order and queue separately using `put(STORES.orders,...)` then `put(STORES.queue,...)`; a process crash between writes leaves a confirmed local order without an outbox row.
3. **Persistence contract differs by type:** Dine-in has an atomic order/outbox helper and append-only operation records; Takeaway/Delivery use full-order queue snapshots.
4. **Catalog/config drift:** Current published catalog and active Delivery-area/fee settings can cause a legitimate offline order to become a non-retryable conflict after rules change. Keep server pricing/security; phase in trusted historical snapshot/version validation later.
5. **Staff session:** Browser restart while offline requires online Auth/staff verification and is a known limitation. Explicitly deferred; no work on it in this plan.

## Required business behavior
- Any authorised, already signed-in role with existing POS permission can create multiple separate Dine-in, Takeaway, and Delivery orders on the same POS terminal while the current tab/session remains usable offline.
- Each order must have its own stable local identity and durable queued intent. One failed order must not block independent orders.
- Dine-in Save Table persists Open/Unpaid and keeps the same table/order identity. Reopening restores the same items/order. Additions are append-only and never create a second kitchen ticket/KOT or print/dispatch.
- Dine-in Take Payment & Close is separate. For an offline payment, local Paid/closed state and the operation must be persisted first; sync later and only report Production-confirmed completion after exact acknowledgement. Never recollect due to a sync error.
- Takeaway receipt confirmation and Delivery receipt confirmation each need an atomic local order+outbox commit. Online Delivery payment behavior remains exactly as today: Rider marks Delivered; cashier collects payment.
- Retries reuse the exact operation ID and same payload. A changed payload under an already-used idempotency key becomes Manager Review, never a replacement order/payment.
- One POS terminal only. Per-order operations remain sequential; no multi-device lock/lease system.

## Hard project constraints
1. **Never query/open Supabase Logs, Logs Explorer, Log Query, or Log Ingestion.** Zero usage of these surfaces. Use code, tests, and non-log read-only sources only.
2. Work only on this branch / PR #61. Do not touch `main`, release branch, Website, Admin, or Rider.
3. No PR merge, Production deploy, Cloudflare traffic change, or hosted Supabase writes without explicit separate approval.
4. The review Worker alias `https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev` uses live Production Supabase. Do not create or mutate any test order/payment/table there.
5. Do not blindly retry, delete, replace, close, or recollect payment for an existing Needs Review order. Verify exact Production status/payment state through a safe read-only Order API path first.
6. No Vercel attempts, paid upgrades, staging Supabase, or Production test records.
7. No direct Admin CRUD, no GST, no guessed catalog seed data.
8. Keep the Online Delivery payment lifecycle and Rider behavior unchanged.
9. Preserve the single-terminal architecture; no multi-device leases or locks.
10. Staff offline access is deferred as stated above.

## Existing PR #61 Dine-in implementation and validation
PR #61 already contains:
- Exact server Dine-in order lookup by immutable UUID.
- Dine-in board checks and served-state handling.
- Append-only Dine-in add-ons using stable request IDs and server revisions.
- Server-side V3 pricing and role checks with request fingerprints.
- IndexedDB-backed offline Dine-in append queue and ordered sync.
- Idempotent payment/complete flow and exact acknowledgement checks.
- Local Paid/closed state and table release only after durable local persistence, with Production confirmation required to mark fully synced.
- Automatic retry/recovery for fresh pending rows, backoff for failed rows, stale syncing recovery, reconnect/focus/pageshow and catalog-ready.
- Same-table barrier while a prior offline-paid close is awaiting sync.
- Online Delivery behavior preserved.
- Previously passed test/workflow set is documented in the 2026-12-11 handoff. Those historical successes predate this plan's changes; rerun after implementation changes.

## Implementation order
Follow [the plan](2026-12-12-pos-offline-first-reliability-plan.md):
1. Add a dedicated idempotent Dine-in payment-only settlement operation. Do not reuse Delivery-only `collect_payment`. It must settle an existing Dine-in order without resending/replacing order content or advancing the content revision. Validate order identity, branch, Auth-derived role, status, revision, balance, amount, method, stable request ID; settle atomically and support exact replay/lost acknowledgement. Extend SQL/API/POS tests.
2. Make Takeaway/Delivery order+outbox persistence one IndexedDB transaction; add transaction-level crash atomicity/recovery tests.
3. Progress toward a common durable per-order operation contract without a risky big-bang rewrite.
4. Add trusted historical catalog and Delivery configuration version validation; do not weaken server-side pricing or role checks.
5. Staff offline authentication remains out of scope.

## Work status at handoff creation
- Read the 2026-12-11 handoff and the relevant current source sections.
- Confirmed PR #61 remained open/Draft/unmerged at head `3aac2b7c0f828f8d92e5b6a8cd888331e39dcaf4`.
- Created this plan and continuation handoff as documentation commits on the existing PR branch.
- **No application source/test changes or production changes had been made at the time this handoff was first written.** Update this section and the source/test commit SHAs as soon as implementation work begins.
- No Supabase Log/Logs Explorer/Log Query/Log Ingestion access.

## How the next chat should proceed
1. Read this continuation, then the plan, then the 2026-12-11 handoff before touching code.
2. Verify current PR #61 branch head and compare it with the SHAs in this file; never overwrite newer work.
3. Resume Phase 1 first. Read the existing API handler and SQL migration/security grants in full before designing the new Dine-in settlement operation.
4. Add regression coverage before/alongside implementation. Use only disposable local Supabase tests with log services excluded; do not run against the hosted project.
5. Then perform Phase 2 transaction work and focused tests.
6. Update this handoff after every meaningful source/test change with exact paths, commit/test heads, run IDs, success/failure, and what remains.
7. Do not merge PR #61 or deploy/release without explicit user approval.

**Absolute reminder: zero Supabase Log Query / Logs Explorer / Log Ingestion access.**
