# Admin Delivery Area Deactivation and Reversible Archive — Continuation Handoff

Date: 2026-12-09
Repository: `itsfahadahmed1234-creator/flame-chick-platform`
Production Admin branch: `cloudflare/admin-production`
Working branch: `work/admin-delivery-area-delete-2026-12-09`
Base commit: `c1e96e33780ce1c01bd6e681226dc6b747232aab`
Initial implementation commit: `91521544c3f3a426ab689b63d0f239307526c35e`
Latest pre-CI-fix checkpoint: `c2435034f9c3bfd1366887a330bec720f77e11de`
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

- Replaced the permanent-delete draft with an additive migration `supabase/migrations/20261209135000_flame_chick_delivery_area_archive_v1.sql`.
- Migration adds `is_archived boolean NOT NULL DEFAULT false`; existing rows remain unarchived by default.
- Added finite authenticated RPC action `area_archive_set`, requiring `branch_id`, `area_id`, and boolean `is_archived`. It changes only `is_archived` and `updated_by`, not `is_active`, and has no physical delete statement.
- RPC list response includes `is_archived`.
- Admin shows Active areas, visible Deactivated areas, and a collapsed Deleted / archived area list with Restore.
- Active and Deactivated rows can be edited, deactivated/reactivated, or archived. Archived rows can be edited without altering their preserved active/deactivated setting, and restored separately.
- Archive and deactivation each require confirmation. Archive confirmation explicitly says it is reversible and preserves history.
- The existing customer Order API now requires both `is_active=true` and `is_archived=false`.
- Existing Orders FK, RLS, user permissions and other Edge Functions remain unchanged.
- The original permanent-delete migration and static test were removed from the PR branch; archive replacements are `20261209135000_flame_chick_delivery_area_archive_v1.sql` and `tests/delivery-area-archive.test.mjs`.

## Files changed in current implementation commit

- `apps/flame-chick-admin/app.js`
- `apps/flame-chick-admin/index.html`
- `apps/flame-chick-admin/styles.css`
- `supabase/functions/flame-chick-order-api/index.ts`
- `.github/workflows/ci-admin-static.yml`
- `supabase/migrations/20261209135000_flame_chick_delivery_area_archive_v1.sql` (candidate only; not applied)
- `tests/delivery-area-archive.test.mjs`
- `PROJECT_HANDOFF.md`
- This handoff file.

## PR and verification

- Draft PR #60: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/60.
- Branch: `work/admin-delivery-area-delete-2026-12-09`; target `cloudflare/admin-production`.
- Current implementation commit: `91521544c3f3a426ab689b63d0f239307526c35e`.
- Earlier Admin Static Checks run #572 passed 249 tests for the superseded hard-delete proposal; do not treat it as validation for this archive design.
- Admin Static Checks run #575 (`48278010753`) completed successfully on the initial archived-area implementation commit `c2435034f9c3bfd1366887a330bec720f77e11de`. This validated the Admin source, static regression test, assets and existing POS/Rider parse checks.
- Edge Function workflow originally did not include this feature branch in its push branch filter. This update adds the branch; a new commit must now trigger Deno type checks and synthetic Website Order API route tests. Do not claim those have passed until the latest head's workflow run completes.
- This runtime has no local repository checkout or Supabase CLI; no local Node test, Deno test, or Postgres migration replay was performed. GitHub Actions is the immediate next verification gate.
- No PR merge, migration application, Admin Pages deploy or Order API deploy is included/authorized.
- No Production delivery-area/configuration/order/customer/auth/catalog/storage/secret setting was changed. No Supabase logs were accessed.

## Deployment and migration ordering for later approval

This source changes both Admin and the customer Order API. A future release must:
1. Review the additive DB migration and the security boundary in the existing authenticated RPC.
2. Apply the migration only after explicit user approval.
3. Deploy the Order API with the `is_archived=false` filter and validate its endpoint without creating a real customer order.
4. Deploy Admin Pages with the three-list UI and verify the grouping/restore controls.
5. Exercise area archive and restore only using an explicitly approved test area after agreeing on how to avoid changing real Production delivery choices.

Do not deploy only the Admin UI before the database column/RPC exists. Do not deploy the Order API archive filter before the column exists; that would make area query fail closed.

## Hard guardrails

- Never use Supabase Logs Explorer, log-query APIs, Log Ingestion, log drains, or any alternate Supabase log interface.
- Do not modify `main`.
- Do not merge PR #60 or apply/deploy its migration/API/Admin source without explicit separate approval.
- Keep Supabase Free; no staging project or paid upgrade.
- Do not alter POS or Rider.
- Preserve all historical orders and delivery-area rows permanently.
