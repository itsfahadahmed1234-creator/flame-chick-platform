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

## PR, CI and production release record — 2026-12-09

- PR #60: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/60.
- PR title: “Admin: separate delivery-area deactivation and reversible archive”.
- Source branch: `work/admin-delivery-area-delete-2026-12-09`; target: `cloudflare/admin-production`; base commit: `c1e96e33780ce1c01bd6e681226dc6b747232aab`.
- PR #60 was marked ready and squash-merged successfully. Merge commit: `e05f2c03ec9092352c811795dfe56a911082cab9`. PR is closed and merged.
- Admin Static Checks #575 (ID `48278010753`) passed on the feature implementation checkpoint; Admin Static Checks #579 (ID `48284904684`) passed after the migration filename and test path were aligned to the Production ledger.
- Post-merge Admin Static Checks run `48308465391` passed. Post-merge Edge Function type-check run `48308465361` passed.
- Cloudflare Workers Build check `148319482831` failed on Worker project `flame-chick-platform` because of the previously observed unrelated Wrangler preview configuration issue. It did not deploy the Worker. It did not block the separate Cloudflare Pages deployment, which succeeded. Do not change Worker configuration as part of this task.
- A static CI check does not replace a live Admin browser acceptance test. That visual acceptance remains outstanding.

## Production migration and Order API deployment checkpoint

- Production schema migration applied successfully on 2026-12-09; Supabase migration ledger version `20261209104705`, name `flame_chick_delivery_area_archive_v1`.
- Verified the `is_archived boolean NOT NULL DEFAULT false` column; the one existing delivery-area row remained unarchived; RLS, authenticated-only public wrapper permissions, internal `SECURITY DEFINER` and Orders `RESTRICT` FK remained unchanged.
- Existing `flame-chick-order-api` deployed as **version 21 ACTIVE**, keeping `verify_jwt=false`. Deployment was based on the actual version 20 deployed bundle and changed exactly one line: `query.set("is_archived","eq.false");` directly after `is_active=eq.true` in the customer delivery-area query. All five existing files were kept. Read-back confirmed this filter exists exactly once and function version/config are correct.
- Important source drift: the deployed version 20 bundle was not identical to the newer Order API source on the PR base branch. We intentionally excluded unrelated repository source changes from version 21. Before any future Order API replacement, reconcile the deployed version 21 snapshot against repository source.
- No runtime Order API endpoint invocation was performed because the available Supabase connector exposes deploy and read-back, but no safe function-invocation action. No browser/customer checkout, real order, payment, archive, deactivation or restore action was performed. Do not use Supabase logs for validation.
- No real customer order, quote submission or delivery-area/order business-row mutation was performed as part of this deployment.

## Admin Pages production deployment checkpoint

- Existing Cloudflare Pages project `flamechickadmin` automatically deployed the merge commit `e05f2c03ec9092352c811795dfe56a911082cab9`.
- Production deployment ID: `0962ef81-6e3a-486d-a695-420cc29e42cd`; canonical deployment URL: `https://0962ef81.flamechickadmin.pages.dev`; canonical project URL: `https://flamechickadmin.pages.dev/`.
- Cloudflare Pages check `148319078579` completed successfully. Cloudflare's deployment read-back confirmed all five stages—queued, initialize, clone_repo, build, deploy—succeeded and the deployment environment is `production`.
- The later handoff-only commit `0e39c042d31b208c20079e59b8c9f35159a73451` generated a Pages event that was correctly skipped by the project's `apps/flame-chick-admin/*` path filter (`is_skipped=true`, `skip_reason=path_config`). The canonical successful deployment remains `0962ef81-6e3a-486d-a695-420cc29e42cd`; the documentation-only update did not run another build or replace the deployed site.
- Existing Pages configuration remained unchanged: project `flamechickadmin`, production branch `cloudflare/admin-production`, root `apps/flame-chick-admin`, blank build command, output directory `.`, path include `apps/flame-chick-admin/*`, no Pages Functions. No environment variables or project settings were edited.
- The deployed Pages project still has only the existing domain `flamechickadmin.pages.dev`; no custom-domain/DNS change was made.

## Remaining live acceptance boundary

- The already-open Admin browser tabs were opened before the release and their captured page content is stale; they still show the old Delivery areas grouping. The current deployment is confirmed in Cloudflare, but fresh browser rendering of the new grouping has not yet been observed.
- Operator instruction: hard-refresh `https://flamechickadmin.pages.dev/` with **Ctrl+F5**, sign in as Admin or Owner, open **Delivery areas**, and visually verify:
  1. Active delivery areas in the main list.
  2. Deactivated delivery areas in a visible separate section immediately below Active.
  3. Deleted delivery areas behind “Show deleted delivery areas”.
- Do not click Deactivate, Reactivate, Delete/Archive or Restore on the existing Production area during this visual check. No dedicated disposable/test area was created. Any state-changing acceptance test needs its own explicit test plan and authorization to avoid changing actual checkout availability.
- The old open browser tab can contain stale authenticated UI state; refresh it before concluding whether the page is current. This handoff does not claim live UI acceptance.

## Hard guardrails

- Never use Supabase Logs Explorer, log-query APIs, Log Ingestion, log drains, or any alternate Supabase log interface.
- Do not modify `main`.
- Do not merge PR #60 or deploy the Order API/Admin Pages without separate explicit approval. The Production migration is already applied.
- Keep Supabase Free; no staging project or paid upgrade.
- Do not alter POS or Rider.
- Preserve all historical orders and delivery-area rows permanently.
