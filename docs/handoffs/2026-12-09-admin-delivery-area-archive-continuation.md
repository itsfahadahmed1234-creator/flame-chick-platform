# Admin Delivery Area Deactivation and Reversible Archive — Continuation Handoff

Date: 2026-12-09
Repository: `itsfahadahmed1234-creator/flame-chick-platform`
Production Admin branch: `cloudflare/admin-production`
Working branch: `work/admin-delivery-area-delete-2026-12-09`
Base commit: `c1e96e33780ce1c01bd6e681226dc6b747232aab`
Initial implementation commit: `91521544c3f3a426ab689b63d0f239307526c35e`
Admin Static Checks checkpoint: `c2435034f9c3bfd1366887a330bec720f77e11de`
Latest source/workflow checkpoint: `f05b2a8d9674c3fb8ec531ada6e9aaf0a8aee46b`
Supabase Production project: `adkrxfnawdiljhjaavnj` (Mumbai, Free)

## User-approved behavior

The user explicitly chose three separate delivery-area states:

1. **Active delivery areas** — the main list; only `is_active=true` and `is_archived=false`.
2. **Deactivated delivery areas** — a separate, visible section directly below the main list. Temporarily deactivating an area changes only `is_active=false`; it moves to this section and is unavailable at Website checkout. Reactivating it sets `is_active=true` and returns it to Active.
3. **Deleted delivery areas** — a separate section hidden behind a “Show deleted delivery areas” button. This follows the existing Staff & Riders collapsed inactive-roles pattern. Delete is a reversible soft archive, not a physical deletion.

Archive is independent of active status. Archiving an active area preserves `is_active=true` but sets `is_archived=true`; restoring it returns it to Active. Archiving a deactivated area preserves `is_active=false`; restoring it returns it to Deactivated. Restore never silently re-enables deliveries.

## Read-only source and Production findings

- Delivery-area list/create/edit/default-fee operations already use the authenticated `public.flame_chick_delivery_configuration_command(text,jsonb)` RPC. Its private implementation derives the actor from `auth.uid()` and checks an active restaurant-wide `admin` or `owner` role.
- The existing Admin edit dialog's “Accept deliveries here” checkbox controls `is_active`.
- The customer Website Order API reads `delivery_areas` using active-only filtering. The implementation now adds `is_archived=eq.false` too.
- `orders` has a restrictive FK to delivery areas. No delivery-area or order rows, IDs or snapshots should ever be deleted by this feature.
- A prior read-only Production check found the current area “Comsats university” with zero linked orders. No Production state was modified.
- Admin and Owner are already the permitted roles at both route and RPC layers. Keep all operations on the existing authenticated RPC; no direct browser table writes or service-role key.

## Implementation committed to the draft PR

- Replaced the permanent-delete draft with an additive migration `supabase/migrations/20261209104705_flame_chick_delivery_area_archive_v1.sql`.
- Migration adds `is_archived boolean NOT NULL DEFAULT false`; existing rows remain unarchived by default.
- Added finite authenticated RPC action `area_archive_set`, requiring `branch_id`, `area_id`, and boolean `is_archived`. It changes only `is_archived` and `updated_by`, not `is_active`, and has no physical delete statement.
- RPC list response includes `is_archived`.
- Admin shows Active areas, visible Deactivated areas, and a collapsed Deleted / archived area list with Restore.
- Active and Deactivated rows can be edited, deactivated/reactivated, or archived. Archived rows can be edited without altering their preserved active/deactivated setting, and restored separately.
- Archive and deactivation each require confirmation. Archive confirmation explicitly says it is reversible and preserves history.
- The existing customer Order API now requires both `is_active=true` and `is_archived=false`.
- Existing Orders FK, RLS, user permissions and other Edge Functions remain unchanged.
- The original permanent-delete migration and static test were removed from the PR branch; archive replacements are `20261209104705_flame_chick_delivery_area_archive_v1.sql` and `tests/delivery-area-archive.test.mjs`.

## Files changed in current implementation commit

- `apps/flame-chick-admin/app.js`
- `apps/flame-chick-admin/index.html`
- `apps/flame-chick-admin/styles.css`
- `supabase/functions/flame-chick-order-api/index.ts`
- `.github/workflows/ci-admin-static.yml`
- `supabase/migrations/20261209104705_flame_chick_delivery_area_archive_v1.sql` (applied to Production; ledger version `20261209104705`)
- `tests/delivery-area-archive.test.mjs`
- `PROJECT_HANDOFF.md`
- This handoff file.

## PR and verification

- Draft PR #60: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/60.
- Branch: `work/admin-delivery-area-delete-2026-12-09`; target `cloudflare/admin-production`; base `c1e96e33780ce1c01bd6e681226dc6b747232aab`.
- Feature implementation commit: `91521544c3f3a426ab689b63d0f239307526c35e`.
- Admin Static Checks run #575 (ID `48278010753`) completed successfully on `c2435034f9c3bfd1366887a330bec720f77e11de`. The workflow's JavaScript/Node test step (including all six new archive tests), Admin static asset/invitation wiring, and POS/Rider inline-script parsing all passed.
- Edge Function Static Checks run #160 (ID `48278863843`) completed successfully on latest source/workflow commit `f05b2a8d9674c3fb8ec531ada6e9aaf0a8aee46b`. Deno type-checking, synthetic Website Order API quote/checkout route tests, and existing Flame Chick pricing/RPC/key-contract tests all passed.
- The Edge workflow did not initially include this working branch in its push branch filter. The branch was added, which triggered run #160 above.
- The separate Cloudflare Worker preview build for this feature branch failed with a Wrangler preview-configuration complaint and produced no preview artifact or deployment. This is unrelated to the Admin Static Checks and Edge Function Static Checks and did not deploy Admin Pages or the Order API. Do not modify Worker configuration for this task.
- Earlier Admin Static Checks #572 passed 249 tests for the superseded hard-delete proposal; it is not relevant to acceptance of this archive design.
- The additive migration was applied to Production on 2026-12-09 and is recorded in Supabase migration history as version `20261209104705` (`flame_chick_delivery_area_archive_v1`). The migration added `is_archived boolean NOT NULL DEFAULT false`; verification confirmed the one existing delivery-area row remains unarchived, RLS remains enabled, the Admin/Owner-only RPC permissions remain intact, and the Orders restrictive FK remains unchanged. No delivery-area/order row was mutated.
- PR #60 remains open, unmerged and draft. The additive Production migration is applied; PR merge, Admin Pages deployment and Order API deployment have not been authorized or performed.
- No delivery-area/configuration/order/customer/auth/catalog/storage business row or secret setting was changed by the deployment. No Supabase logs were accessed.

## Production migration and Order API deployment checkpoint

- Production schema migration applied successfully on 2026-12-09; Supabase migration ledger version `20261209104705`.
- Verified the `is_archived boolean NOT NULL DEFAULT false` column; the single existing delivery-area row remained unarchived; RLS, authenticated-only public wrapper permissions and Orders `RESTRICT` FK remained unchanged.
- Existing `flame-chick-order-api` deployed as **version 21 ACTIVE**, keeping `verify_jwt=false`. Deployment was based on the actual version 20 deployed bundle and changed exactly one line: `query.set("is_archived","eq.false");` directly after `is_active=eq.true` in the customer delivery-area query. The same five files were kept. Read-back confirmed this filter exists exactly once and function version/config are correct.
- Important source drift: the current deployed version 20 bundle is not identical to the newer Order API source on the PR base branch. The PR diff itself adds only the archive filter, but the base branch contains other Order API updates not present in Production. We intentionally did not deploy those unrelated changes. Before any future Order API replacement, reconcile and review the deployed version 21 snapshot versus repository code.
- No runtime endpoint invocation was performed in this deployment step because the available connector exposes deploy and read-back but no safe function-invocation action; no browser/customer order or payment action was used. Existing synthetic Order API CI remains the automated route check. Do not use Supabase logs for validation.
- No real customer order, quote submission, archive action, delivery-area status change or other database row mutation was performed.

## Remaining release steps

1. Obtain separate explicit approval to merge/release PR #60 and deploy Admin Pages with the three-list UI.
2. After Admin Pages is deployed, verify grouping and controls in the browser. Do not press archive/deactivate/restore on the existing Production area unless a separate test plan and approval explicitly cover that data change.
3. Keep source/deployment reconciliation for Order API as a tracked task before any later Edge Function upgrade.



This source changes both Admin and the customer Order API. A future release must:
1. Production migration is applied and verified (ledger version `20261209104705`).
2. Obtain separate explicit approval to deploy the existing Order API with the `is_archived=false` filter; validate its endpoint without creating a real customer order.
3. Obtain separate explicit approval to merge/release PR #60 and deploy Admin Pages with the three-list UI.
4. Exercise area archive and restore only using an explicitly approved test area after agreeing on how to avoid changing real Production delivery choices.

Do not deploy only the Admin UI before the database column/RPC exists. Do not deploy the Order API archive filter before the column exists; that would make area query fail closed.

## Hard guardrails

- Never use Supabase Logs Explorer, log-query APIs, Log Ingestion, log drains, or any alternate Supabase log interface.
- Do not modify `main`.
- Do not merge PR #60 or deploy the Order API/Admin Pages without separate explicit approval. The Production migration is already applied.
- Keep Supabase Free; no staging project or paid upgrade.
- Do not alter POS or Rider.
- Preserve all historical orders and delivery-area rows permanently.
