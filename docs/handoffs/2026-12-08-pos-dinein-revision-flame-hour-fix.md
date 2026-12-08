# POS Dine-in Revision Persistence and Flame Hour Checkout — 2026-12-08

**Status: PR #57 merged; Production migration `20261208110756` applied and verified; Cloudflare POS Worker v27 deployed at 100% traffic. Authorised live browser acceptance of Flame Hour and normal Dine-in settlement remains pending.**

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Release/base branch: `release/pos-rider-delivery-optimization-2026-11-28`
- Working branch: `fix/pos-dinein-flame-hour-2026-12-08`
- PR: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/57
- Final PR head: `27bc937e53b85f43b7406ef3622acf9894bad56d`; merge commit: `6f32de699874254c84174b5199f6349c0c3b1b82`
- Migration: `supabase/migrations/20261208110756_flame_chick_pos_order_revision_insert_v1.sql`
- Current Production: `flamechickpos` Worker v27, version ID `f3d6a8bb-ef3f-47cb-9045-ff54a2a3eba0`, deployment `54f5d8b2-c6c1-4f93-9237-6311bf52f2b3`, 100% traffic.

## Final validation and Production release — 2026-12-08

- Final PR head: `27bc937e53b85f43b7406ef3622acf9894bad56d`; merge commit: `6f32de699874254c84174b5199f6349c0c3b1b82`.
- PR #57 merged into `release/pos-rider-delivery-optimization-2026-11-28`. GitHub `main` was not modified.
- PR checks all passed: local disposable Supabase regression [48047309072](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047309072), POS promotion [48047309075](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047309075), POS arrival/layout [48047309079](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047309079), and POS offline-history [48047309130](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047309130).
- Post-merge release checks all passed: isolated POS Worker production release [48047683053](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047683053), release-branch POS/Rider check [48047683295](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047683295), POS offline-history [48047683150](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047683150), POS arrival/layout [48047683187](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047683187), and Rider heartbeat/offer regression [48047683276](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48047683276).
- The release workflow passed the full POS Worker suite, allowlisted asset build, Wrangler production-bundle dry run, and deploy step.
- Cloudflare Production Worker `flamechickpos`: **version 27**, version ID `f3d6a8bb-ef3f-47cb-9045-ff54a2a3eba0`, deployment ID `54f5d8b2-c6c1-4f93-9237-6311bf52f2b3`, **100% traffic**. Cloudflare API readback confirms the deployment and version.
- Supabase migration ledger contains `20261208110756 flame_chick_pos_order_revision_insert_v1`; read-only post-apply RPC check confirmed the revision column/value fragments and preserved postgres ownership, SECURITY DEFINER, empty search_path, and service_role-only execute.
- Live browser acceptance remains pending: an authorised POS user should verify Flame Hour outside scheduled hours on an eligible branch, then confirm a normal operational Dine-in payment reaches `completed` / `paid` / zero balance, releases the table, and appears in History. Do not create synthetic Production orders/payments or collect again on an already paid order.
- No Edge Function deployment, secret change, Production order/payment/table/staff data mutation, Website/Admin/Rider code change, or Supabase log/log-ingestion access occurred.

## Verified Dine-in database defect

Read-only inspection of the live `public.flame_chick_sync_pos_order(jsonb)` function showed that its initial `INSERT INTO public.orders` omitted the existing `local_revision` column. The table default is 1, so a POS order sent at revision 2 or later was stored as revision 1. The creation history metadata still recorded the requested revision, but the order row did not.

This creates the following failure path:
1. POS sends a new order at revision 2.
2. Database stores the row at revision 1 because the INSERT omits `local_revision`.
3. Subsequent sync/retry at revision 2 no longer matches the stored revision.
4. Once the order has progressed to Served or payment has been recorded, the immutable-order guard returns `POS_ORDER_NO_LONGER_EDITABLE` before the normal payment idempotency replay path.

The Dine-in payment block itself explicitly allows payment for Served orders. The issue is that the initial revision mismatch routes the request into the edit guard first.

One observed Dine-in example had a single successful cash payment, `completed` order status and zero balance. The same order was no longer returned by a later read-only lookup; no attempt was made to mutate, recreate or collect payment again. Do not charge a completed/paid order again.

## Migration contents

The timestamped migration uses a guarded `pg_get_functiondef` patch to add:
- `local_revision` to the initial orders INSERT column list.
- The validated `v_revision` value to the corresponding INSERT values.

Preflight and postflight checks require the existing postgres-owned `SECURITY DEFINER` function, empty search_path, and service_role-only EXECUTE grants. The migration does not change grants, tables, policies, indexes, secrets, existing order rows, payments or history. There is no backfill. It only changes the function definition.

**Applied to Production as migration `20261208110756` on 2026-12-08.** Read-only post-application verification confirmed both INSERT fragments are present and preserved the postgres owner, `SECURITY DEFINER`, empty `search_path`, and service_role-only EXECUTE grants.

## Flame Hour checkout defect

The POS deal card already displayed the out-of-hours override for authorised roles, and the trusted Order API pricing module already implemented the server-side schedule/branch/role gate and `OUTSIDE_DEAL_HOURS` audit snapshot.

The POS sync adapter nevertheless rejected every deal where `available !== true`, before it could call the Order API. This local-only rejection made the visible override impossible to check out.

PR #57:
- Passes the signed-in staff role to the POS sync adapter for local payload eligibility.
- Mirrors the narrow schedule override predicate (Admin, Owner, Manager, Cashier; branch available; valid assigned schedule; currently outside schedule; valid schedule source/set ID).
- Sends only the deal/variant/component IDs and selections. It does not trust or send a client-created authorization audit.
- Leaves the Order API authoritative. It independently derives the actor role from the verified Auth user, recalculates against database time, prices from the published V3 snapshot, and creates the override audit snapshot. Website ordering remains time-restricted.

## Regression coverage

The disposable SQL behavioral test now:
- Creates a Dine-in order at revision 2 and asserts that both the response and database row persist revision 2.
- Edits the pending order to revision 3 and verifies the update.
- Advances it through kitchen statuses to Served.
- Collects the full Dine-in balance using the same unified sync RPC at revision 3.
- Retries the same payment request and verifies a single payment ledger row and one completion history event.
- Confirms zero balance and that the table becomes available only after settlement.

The POS adapter test verifies that all four authorised roles can construct an out-of-hours deal request, while Rider/no-role and branch-unavailable cases remain rejected. The server audit remains the authority.

## Validation

- Push disposable database workflow [48042529559](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48042529559): **success**. A local Supabase stack was started with log services excluded; full migration history applied; `supabase/tests/flame_chick_pos_order_sync_v1.sql` passed. All fixture data is inside BEGIN/ROLLBACK.
- POS promotion workflow [48042665319](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48042665319): **success**. Full POS regressions, allowlisted asset build and Wrangler dry run passed.
- POS arrival/layout workflow [48042665218](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48042665218): **success**.
- POS offline-history regression [48042665283](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48042665283): **success**.
- PR-triggered local database workflow [48042665240](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48042665240): **success** on the same application/test head. A further duplicate run [48042937290](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48042937290) was queued by subsequent documentation-only PR-head updates and was still starting the disposable local Supabase stack at the time of this update; no application/SQL test source changed after the two successful database runs.

## Historical validation snapshot before migration filename alignment

- PR head before the migration filename synchronization: `ff9cfa658150cd58bb2d9db351cfae15fe7a3e6a`.
- Disposable local Supabase database regression [48043158913](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48043158913): **success**; full migration history, revision 2 → 3, Served payment, exact replay, no duplicate payment and table release all passed.
- POS promotion validation [48043158663](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48043158663): **success**, including full POS regression suite, allowlisted build and Wrangler dry run.
- POS arrival/layout [48043158873](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48043158873): **success**.
- POS offline-history [48043158851](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48043158851): **success**.
- Production Supabase migration ledger reports `20261208110756 flame_chick_pos_order_revision_insert_v1`; live function checks returned both revision-persistence assertions true and preserved the RPC security boundary.
- This is a historical validation snapshot from before filename alignment. See “Final validation and Production release” at the top of this handoff for the completed later checks and Production deployment.

## Production safety and exact next steps

- PR #57 is merged into the existing POS release branch as `6f32de699874254c84174b5199f6349c0c3b1b82`. GitHub `main` remains untouched.
- The reviewed Production migration `20261208110756` was applied and verified. No Edge Function deployment has been performed. No Production order/payment/table/staff record, secret, Website, Admin or Rider code was modified.
- No Supabase Logs Explorer, log-query API or Log Ingestion surface was accessed.
- **Completed:** migration `20261208110756` applied and verified; PR #57 merged; POS Worker v27 deployed at 100% traffic. **Remaining:** authorised browser acceptance of out-of-hours Flame Hour and an ordinary operational Dine-in payment, verifying completed/paid/zero balance, table release and History.
- Do not create artificial Production orders or payments for acceptance. Do not charge a previously completed order again. Keep a table open whenever full settlement is not positively confirmed.

---

