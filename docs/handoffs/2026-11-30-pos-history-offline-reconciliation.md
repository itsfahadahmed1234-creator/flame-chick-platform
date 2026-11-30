# POS offline history and sync reconciliation — 2026-11-30

## Production rollout

**Merged and deployed to Production on 2026-11-30.**

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Release branch: `release/pos-rider-delivery-optimization-2026-11-28`
- Pull request [#15](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/15), merge commit `29621e7e14e2b31f24465c0612992da1866e425e`.
- POS Cloudflare Worker `flamechickpos`: **version 12**, version ID `026804bc-b0c6-42c4-baee-a5e30b1d0355`.
- Worker production deployment: `2851b738-159e-4094-a8be-e1231da2c48a`, **100% traffic** to version 12.
- Canonical POS address: https://flamechickpos.itsfahadahmed1234.workers.dev
- Supabase Order API `flame-chick-order-api`: **ACTIVE v14**, `verify_jwt=false` retained unchanged; deployed bundle hash `c52c403317815dbb9d2a8bcf39212c42469643f3f76a471a9f7aecf8a788d6a0`.
- No schema migration or database change was required.

## Root cause

The specific Hanzala order `78d23df5-13d2-47ed-a0ec-9ccce0741bdf` existed in Production and had all three `order_items` rows. The UI issue was caused by local/server History reconciliation and summary loading:

1. Compact History responses intentionally omit nested item details, but the POS mapper previously marked the summary as if item data had loaded.
2. The POS History join did not consistently use the stable POS `syncOrderId` (the same identity stored in server `orders.local_order_id`), so a server-confirmed local order could remain duplicated/mislabeled as waiting to sync.
3. The History summary did not include `local_revision`, so safe acknowledgement reconciliation could not compare the server revision with the offline copy.

## Delivered changes

- Compact History responses now include `local_revision`.
- Local/server History matching includes server order ID, local receipt ID and the stable POS sync UUID.
- Summary-only records are marked `itemsReady=false`; opening one retrieves the full server order including item/modifier/component details.
- The sync label is revision-aware: a server-backed current revision shows Synced; a server-backed order with a newer local edit is shown as `Server saved · local update pending`.
- History refresh can reconcile an already accepted POS revision and clear its local retry-queue entry only when:
  - the stable sync UUID matches;
  - the server revision is at least the local revision;
  - neither the local order record nor its queue copy has a newer revision, a mismatched sync UUID, or pending payment collection.
- Both IndexedDB copies are re-read immediately before reconciliation. Newer local edits and pending payments stay queued.

## CI and verification

All final checks passed:

- PR regression run [46447535598](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46447535598): five POS offline-history source regressions, Order API TypeScript check, mocked Auth/POS sync/Website route tests — success.
- Release history regression run [46447676535](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46447676535) — success.
- Isolated release regression run [46447676781](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46447676781) — success.
- POS Worker production deployment workflow [46447676615](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46447676615) — success, including tests, asset build, Wrangler dry-run and deploy.
- Supabase function metadata independently confirms Order API v14 is ACTIVE and retains `verify_jwt=false`.
- Cloudflare metadata independently confirms Worker v12 has 100% traffic.

## Safety / remaining manual check

- The specific Hanzala order and its item rows were read only; no order, payment, customer or delivery data was changed.
- No test orders, synthetic traffic, customer records, or payments were created.
- No migration, table, RLS policy, or database record was modified.
- No Supabase Logs Explorer, log-query system, or Log Ingestion was accessed.
- User should refresh/reopen POS History and open the Hanzala order to confirm that item details load and the sync label reflects the reconciled server revision.
- This release fixes the History false-pending/detail-loading/reconciliation path. Continue monitoring genuine offline queue entries through the POS System & Data queue; newer local revisions and pending payments intentionally remain queued.
- GST remains deferred.
