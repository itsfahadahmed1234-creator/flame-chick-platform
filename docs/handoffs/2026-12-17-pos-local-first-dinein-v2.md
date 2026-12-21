# Flame Chick POS — Local-first Dine-in V2 decision and implementation plan

**Date:** December 17, 2026  
**Repository:** itsfahadahmed1234-creator/flame-chick-platform  
**Branch:** fix/pos-dinein-table-amendments-2026-12-09  
**PR:** #61 (keep open, Draft, unmerged)

## Decision

Replace the new Dine-in lifecycle with independent local-first orders. Do not rebuild the POS, replace IndexedDB, or change Takeaway/Delivery.

A physical table is a local POS selection and a historical reference on each order. It is not a server-owned reservation or an order container. The same table may have multiple independent local Dine-in orders, each with its own `localOrderId` and `syncOrderId`. Separate terminals may create separate order identities for the same table without coordinating or merging them.

The table is locally OPEN while this browser profile has one or more active local Dine-in orders assigned to it. It becomes AVAILABLE on this terminal when all of those local orders are completed/cancelled. This is a terminal-local display; it is not a cross-terminal occupancy assertion.

## New Dine-in lifecycle

1. **Open / create:** select a table and create a new independent local Dine-in order. Persist it to IndexedDB only. Do not create a Production order, queue an outbox operation, read the Production table board for occupancy, or run order synchronization.
2. **Add / edit:** reopen a specific local order, add items or change its current local items, and persist locally. Do not create append revisions, send server requests, or print on additions.
3. **Initial counter ticket:** after the first successful local save of a new order, attempt exactly one Counter Receipt print. Kitchen KOT remains disabled. The print attempt must happen after the local transaction commits and must never control whether the order is saved. No automatic reprint on reopen/additions/reload; allow explicit manual reprint.
4. **Close:** the existing “Take Payment & Close Table” flow collects the full balance locally. Persist the Completed/Paid local projection and the pending payment identity atomically with a single final `create_order` outbox operation. Do not sync a Dine-in order while it remains open.
5. **Freeze before network:** prepare and persist the exact V3 create request at the local close boundary using the same catalog publication/version that priced the order. Retrying after reconnect must reuse this frozen body and payment request ID, even if the current menu publication changed.
6. **Sync:** after closure, send one `sync_pos_order` create request with the final items, table ID/label snapshot, and exact full-payment request. Production stores the completed order/payment and acknowledges the immutable identities. A lost response replays the same frozen request; do not collect or create a second order.
7. **Optional final customer receipt:** after local closure is durably committed, show a receipt preview with **Print Receipt** and **Skip**. Printing is optional. Skip only closes the popup; it must not undo closure, remove the outbox item, or cancel synchronization. Printer failure never reopens the order or table.

## Catalog price changes and delayed synchronization

- Each V2 local check is pinned to the exact immutable V3 publication and snapshot that priced it. That snapshot covers product/variant prices and the modifier, add-on and deal data used by the pricing engine.
- Publishing a new burger, drink, modifier or other menu price changes the catalog for **new checks only**. An already-open or completed local check keeps its pinned snapshot; additions to that same check also use the original snapshot.
- On synchronization, the Order API resolves the exact historical publication ID saved on the order and calculates from that snapshot. It must never substitute the current catalog or silently reprice the order.
- The signed catalog authorization is issued with a 24-hour window, but that expiry is **not a synchronization deadline**. Once a local check has its signed proof, the proof remains valid for eventual sync after expiry, subject to HMAC, restaurant, branch, publication, checksum and issue-before-supersession verification.
- The signed subject identifies the original cashier who authorized the cached catalog; it is retained in the order's `cashier_id` and `created_by_user_id` fields, not used as an exclusive ownership lock. The currently authenticated Cashier, Manager, Admin or Owner who performs synchronization remains recorded as the actor in order-status history. Any such staff member authorized for the same restaurant and exact branch can resume synchronization. Cross-branch staff and roles without POS sync permission remain rejected.
- A menu price change or elapsed 24-hour window must not send a saved order to Manager Review, require staff to refresh/rebuild/reprice it, or interrupt automatic retry. New checks still require a currently authorized catalog.

## Table board behavior

- The board reads local IndexedDB orders for local availability; Production does not reserve or release tables.
- Each table shows the count of locally open checks. Selecting a table opens a list of its independent local checks and a **New Order** action.
- Reopening must target a selected `localOrderId`, never “the first order for this table”.
- The same table remains locally OPEN until its last active local check is closed.
- Legacy Production-linked Dine-in checks are a compatibility path only. Keep their existing exact-order recovery/edit/settlement path available as a separately identified legacy entry; do not overlay them onto or silently convert a V2 local order.
- Do not restore scheduled Dine-in/preorder functionality. Product/deal availability schedules remain unchanged.

## Production contract and migration boundary

- Production receives only final closed Dine-in orders from the new V2 flow. It stores table ID and table-label snapshot as historical metadata with the order.
- Production does not manage terminal-local table occupancy.
- Drop the partial unique index `orders_one_active_dine_in_check_per_table_idx` in a forward-only migration. It is a cross-terminal Production reservation: a legacy unfinished check can reject a new V2 create at INSERT time, before the same transaction applies its full payment and marks the V2 order completed. The database must retain table metadata for history but must not reserve tables or block independent order identities.
- Keep branch/staff authorization, published V3 catalog validation, item/modifier/deal validation, price snapshots, payment ledger/idempotency, exact acknowledgement and replay protection.
- Final order and full payment must remain one database transaction. The current Order API/RPC path already supports create-plus-payment; reuse it and verify the actual table metadata in its acknowledgement.
- No new cross-terminal lease, table lock, shared IndexedDB, or server reservation system.

## Compatibility and recovery

- Tag new local checks with an explicit lifecycle version (for example `dineInLifecycleVersion: 2`) and persist the authorised `dineInBranchId`. Local table boards show only checks from the active branch. Editing, payment, and sync must use the original branch; changing staff branch only pauses the saved order until the original branch is active again.
- Existing rows without that marker, especially rows with `serverOrderId`, pending append queues, `dinein_settle`, Manager Review state, or a previously accepted create with a lost acknowledgement, remain on the legacy recovery path.
- Never delete/rewrite legacy pending operations, payment request IDs, operation IDs, frozen request bodies, acknowledgement watermarks, or Needs Review rows as part of V2 migration.
- V2 closed orders may sync independently even when an earlier V2 order for the same table is still awaiting acknowledgement. Legacy ordering/recovery guards remain for legacy records only.
- Takeaway and Delivery dispatchers and workflows are unchanged.

## Implementation sequence

1. Add catalog-publication snapshot retention keyed by publication/version so an open/offline order can be finalized and its exact request frozen against the catalog that priced it.
2. Add the Dine-in final-create preparation path to the existing outbox dispatcher. Preparation is local-only; dispatch remains the current authenticated Order API route.
3. Add local-only V2 Dine-in create/add/save and independent per-table order selection. Stop Production table-board hydration from determining V2 local availability. Preserve a separately visible legacy Production-check entry.
4. Add local full-payment close, atomically queue the final create, and prepare/freeze the exact request before allowing the operator to leave the receipt flow.
5. Apply print rules: Counter Receipt once on first local save; no print on additions; optional final customer receipt with Skip after closure. Kitchen KOT remains disabled.
6. Add a forward-only migration dropping the obsolete cross-terminal active-table unique index. Extend the disposable local Supabase SQL test to prove a new fully-paid V2 create can complete while a legacy active order uses the same table; do not apply the migration to hosted Production here.
7. Add/adjust tests for offline save/reopen/addition, multiple checks per table, last-check release, zero Dine-in sync before closure, initial print only, no addition print, optional receipt Skip, full-payment create acknowledgement, frozen replay after catalog change, concurrent same-table completed order creation, and legacy recovery preservation.
8. Run the full four required PR workflows and inspect all changed files. Keep PR #61 Draft. No merge, review upload, deployment, hosted migration, Production order/payment/table writes, or live traffic changes.

## Printing details

Current System settings keep Kitchen KOT disabled. Use the existing Counter Receipt path for the initial Dine-in ticket and optional final customer receipt. Do not enable Kitchen KOT or print addition/amendment tickets. A browser print-dialog fallback is an attempted print, not proof of physical printing; retain manual reprint capability and never use print success as the order/payment commit boundary.

## Acceptance criteria

- Creating/saving a new Dine-in order while offline succeeds using the cached V3 catalog and creates no Production order or outbox row.
- Reopening it after reload returns the same local order and its latest additions.
- Adding to it does not print and does not contact Production.
- A table can have multiple distinct local open order IDs. It stays locally OPEN until every local order on that terminal is completed/cancelled.
- A second terminal can independently create another local order for the same table; neither terminal's local table state is overwritten by the other's Production board.
- Closing one order records the full local payment once, releases only that order, creates one frozen final create+payment command, and displays Print Receipt / Skip.
- Skip closes the optional receipt without affecting payment/order state or the sync queue.
- Exact retry after a lost response or catalog refresh produces one Production order and one payment ledger entry with matching table metadata.
- If the menu price changes after a local check was opened/completed, that check and its later additions retain the pinned prices. Synchronization after more than 24 hours still succeeds from the exact historical publication without staff repricing or manual review.
- A different currently authorized POS staff member on the same branch can synchronize the saved check when the original cashier is no longer signed in; a different branch cannot.
- Old server-linked Dine-in records and their pending outbox operations remain recoverable without reinterpretation.
- Takeaway and Delivery regression tests remain unchanged and pass.
