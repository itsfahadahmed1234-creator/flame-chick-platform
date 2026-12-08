# POS Dine-in Revision Persistence and Flame Hour Checkout — 2026-12-08

**Status: Production migration `20261208110756` applied and verified; PR #57 remains open and not deployed. Final CI is being rerun after aligning the migration filename and its regression-test reference. Production POS remains Cloudflare Worker v26.**

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Release/base branch: `release/pos-rider-delivery-optimization-2026-11-28`
- Working branch: `fix/pos-dinein-flame-hour-2026-12-08`
- PR: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/57
- Current application/test head at validation: `22368b5afeaebabc0404cf6a2dfbb7ac2a5efcb6`
- Migration: `supabase/migrations/20261208110756_flame_chick_pos_order_revision_insert_v1.sql`
- Current production baseline: `flamechickpos` Worker v26, 100% traffic. No Worker deployment was triggered by this PR.

## Final CI rerun note — 2026-12-08

- Production migration version and repository filename are synchronized as `20261208110756_flame_chick_pos_order_revision_insert_v1.sql`.
- The first post-synchronization run exposed one stale filename reference in `tests/pos-dinein-completion.test.mjs`; the reference was corrected in commit `1f3575ef595e39b4003ca818639c13cc82eaae11`. This is a regression-test path correction only; application runtime code and migration SQL are unchanged.
- Do not merge until all required workflows pass on the final PR head after this test-path correction.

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

## Latest validation on final PR head before filename alignment

- PR head before the migration filename synchronization: `ff9cfa658150cd58bb2d9db351cfae15fe7a3e6a`.
- Disposable local Supabase database regression [48043158913](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48043158913): **success**; full migration history, revision 2 → 3, Served payment, exact replay, no duplicate payment and table release all passed.
- POS promotion validation [48043158663](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48043158663): **success**, including full POS regression suite, allowlisted build and Wrangler dry run.
- POS arrival/layout [48043158873](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48043158873): **success**.
- POS offline-history [48043158851](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48043158851): **success**.
- Production Supabase migration ledger reports `20261208110756 flame_chick_pos_order_revision_insert_v1`; live function checks returned both revision-persistence assertions true and preserved the RPC security boundary.
- The migration filename was then synchronized to the Production version; the SQL contents were not changed. CI must pass again on the resulting updated PR head before merge.

## Production safety and exact next steps

- PR #57 is open and targets only the existing POS release branch. Do not merge to `main`.
- The reviewed Production migration `20261208110756` was applied and verified. No Edge Function deployment has been performed. No Production order/payment/table/staff record, secret, Website, Admin or Rider code was modified.
- No Supabase Logs Explorer, log-query API or Log Ingestion surface was accessed.
- **Completed:** (1) applied migration `20261208110756` to Production; (2) verified the live RPC and migration ledger read-only. **Remaining:** merge PR #57 only after its final checks pass; the existing isolated release workflow will then deploy the POS Worker. After deployment, browser-accept Flame Hour checkout with an authorised role and confirm an ordinary operational Dine-in payment reaches completed/paid/zero balance, table release and History.
- Do not create artificial Production orders or payments for acceptance. Do not charge a previously completed order again. Keep a table open whenever full settlement is not positively confirmed.

---

