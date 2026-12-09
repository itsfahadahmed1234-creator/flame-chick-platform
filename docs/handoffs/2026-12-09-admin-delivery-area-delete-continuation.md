# Admin Delivery Area Delete — Continuation Handoff

Date: 2026-12-09
Repository: `itsfahadahmed1234-creator/flame-chick-platform`
Production Admin branch: `cloudflare/admin-production`
Working branch: `work/admin-delivery-area-delete-2026-12-09`
Base commit: `c1e96e33780ce1c01bd6e681226dc6b747232aab`
Supabase Production project: `adkrxfnawdiljhjaavnj` (Mumbai, Free)

## User request

Add a Delete option beside Edit for each delivery-area row in the existing Admin Delivery areas page. Both restaurant-wide Admin and Owner can use it; Managers, Cashiers and Riders must not gain this action or access.

## Production findings — read-only

- The existing Admin page already restricts its workspace to active restaurant-wide `admin` and `owner` actors.
- Delivery area create/edit/list/default-fee operations use the existing `public.flame_chick_delivery_configuration_command(text,jsonb)` RPC with the signed-in user's JWT. Its private implementation derives `auth.uid()` and checks an active restaurant-wide Admin/Owner role. Do not add direct browser table access or a service-role key.
- `orders` has a composite foreign key to `delivery_areas` with `ON DELETE RESTRICT`. This is deliberate historical protection.
- A read-only count found one current area, **Comsats university**, with **zero linked orders**. No production row was changed or deleted.
- The website order API reads active delivery-area rows from `delivery_areas`; deleting a row with no order references removes it from future checkout choices. An area referenced by even one order must not be deleted.

## Proposed behavior implemented on this branch

- Add a **Delete** control beside **Edit** for all area rows in the existing Admin/Owner-only workspace. Existing edit, pause/reactivate, create, and Not Listed default-fee controls remain.
- Show a confirmation explaining permanent removal from new checkout choices and protection of saved orders.
- Call the same existing protected delivery-configuration RPC using a new finite `area_delete` action. The SQL independently checks the same actor role, exact tenant and active branch, validates the payload, locks the target area row, checks for all existing order references, and only then deletes the exact row.
- If any saved order references the area, refuse deletion with `DELIVERY_CONFIG_AREA_IN_USE`. Admin receives a clear message to edit the area and disable “Accept deliveries here” instead. This prevents historical order IDs, snapshots and fees from being damaged.
- The row lock serializes deletion against concurrent order insertion; the existing restrictive FK remains the final database-level guard.
- No new Edge Function, table grant, RLS policy, table column or unrelated app endpoint is introduced.

## Files changed

- `apps/flame-chick-admin/app.js`
- `apps/flame-chick-admin/styles.css`
- `.github/workflows/ci-admin-static.yml`
- `supabase/migrations/20261209120300_flame_chick_delivery_area_delete_v1.sql`
- `tests/delivery-area-delete.test.mjs`
- `PROJECT_HANDOFF.md`
- This handoff file.

## PR and CI checkpoint — 2026-12-09

- Draft PR #60: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/60.
- Latest PR head after the regression-test correction: `84d9da9bb405d62b0492488ae44304ca6663f7cd`.
- Admin Static Checks run #572, ID `48249518528`: **passed**. Test report: `249 passed, 0 failed`; static Admin asset/invitation wiring passed; POS and Rider inline browser scripts parsed successfully.
- Initial Admin Static Checks run #571, ID `48249402543`, first exposed a typo in the new test assertion (the migration declares `v_actor uuid := auth.uid()`). The assertion was corrected in test-only commit `84d9da9`; application and SQL code were not changed in that correction. The subsequent #572 run passed.
- Separate Cloudflare Workers Builds check for the initial branch commit `493e775b0cf25882d08c8549d521a08e2d1a2ddc` failed before creating a preview artifact. The Worker build ran `npx wrangler preview` and Wrangler reported that the Worker configuration lacks the required `previews` block. No preview URL was produced; this check does not deploy the Admin Pages application and is unrelated to the Admin Pages release. Do not alter Worker configuration for this Admin-only request.

## Validation and release boundary

- A new Node static-contract test checks the authenticated Admin/Owner boundary, exact branch/tenant scope, row-lock → order-reference guard → delete ordering, preserved restrictive FK, UI confirmation, error mapping, and unchanged create/edit/pause/default-fee paths.
- A local repository and Supabase CLI are not available in the connected runtime, so `supabase migration new`, local Postgres migration replay and Deno/browser runtime tests are unavailable here. The migration candidate is named using the repository's timestamped migration convention; it has **not** been applied to Production.
- No PR has been merged. No Admin Pages deployment or Edge Function deployment has been authorized or performed.
- No Supabase SQL writes, migrations, staff/account changes, orders, areas, customer records, Storage objects, secrets, or settings have been changed.
- Website, POS and Rider source/deployments are untouched. `main` is untouched. No Supabase logs were accessed.

## Next step

Review the PR and passing CI, then separately authorize Production DB migration and Admin Pages release. Do not delete the current Comsats University area as part of feature implementation; the delete action should remain unused until the user explicitly chooses an area in Admin.
