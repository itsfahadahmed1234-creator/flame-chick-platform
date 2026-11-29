# Rider heartbeat and offer-window optimization — 2026-11-29

## Scope

Focused Rider/Delivery change based on the live release branch. No Website, Admin, POS UI, Order API, Catalog API, Staff Admin, Cloudflare account, Auth secret or environment changes.

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Base: `release/pos-rider-delivery-optimization-2026-11-28`
- Feature branch: `feature/rider-heartbeat-offer-window-2026-11-29`
- Latest CI commit: `5e2f89d9dc257a30545ad6d64e9f9d2abcf69789`
- Draft pull request: [#12](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/12), target `release/pos-rider-delivery-optimization-2026-11-28`; GitHub reports it mergeable. It remains draft pending database-fixture rehearsal.
- CI: [run 46285363565](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46285363565) — success; Node source contracts and mocked Deno Delivery API test both passed.

## Implemented on the feature branch

1. Rider combined authenticated `action:"sync"` interval: 120 seconds → **300 seconds (5 minutes)**.
2. The two database staleness gates used by rider offer acceptance and staff assignment: 4 minutes → **10 minutes**. This gives the 5-minute heartbeat a five-minute tolerance while preserving server-side freshness enforcement.
3. Offer lifetime is now **3 minutes** in the authoritative PostgreSQL functions:
   - `app_private.flame_chick_respond_delivery_offer`
   - `public.flame_chick_manage_delivery` (creation, replacement/expiry and assignment checks)
   - `public.flame_chick_expire_delivery_offers` (lazy expiry and audit reasons)
4. Rider panel countdown still renders from the database-supplied `expires_at`; it does not decide whether an offer can be accepted.
5. Realtime remains primary; the existing **30-second fallback** when Realtime is unavailable remains unchanged.
6. Presence and jobs/offers remain combined in one authenticated sync. No client-side table writes or wider RLS grants were added.
7. Updated disposable SQL fixture to assert `expires_at - offered_at = interval '3 minutes'` and added Node source regression coverage.

## Expected invocation impact

For one Rider panel online continuously for 24 hours, the scheduled combined sync component changes from 720/day to 288/day, a reduction of 432 requests/day (60%). This excludes initial login/resume sync, Realtime-triggered refreshes, actions, and 30-second fallback calls. It is a source-based estimate, not a measured per-function usage result.

A 3-minute offer window changes how long an offer stays pending; it does not itself add Edge Function invocations.

## Security and behavior preserved

- Delivery API still validates the bearer token with Supabase Auth and resolves the active Rider role/branch before doing Rider work.
- Delivery API `verify_jwt=false` remains unchanged to preserve the existing internal Auth check and browser OPTIONS preflight.
- Rider queries remain scoped to that Rider's own identity and branch.
- Delivery RPCs remain SECURITY DEFINER with empty search_path, postgres ownership, and service_role-only public entry points. The private response helper remains unexecutable by service_role directly.
- Row-locking, idempotency, accept-vs-expiry serialization, explicit manual staff reassignment, private Realtime Broadcast and disabled push-notification behavior remain unchanged.
- No automatic offer rotation was introduced.
- No Production test orders, customer records or synthetic traffic were created.

## Verification and remaining rollout gate

- CI run 46285363565 completed successfully. All six workflow steps passed, including the Node source-contract test and mocked Delivery API Auth/presence/sync test.
- The SQL behavioral fixture was updated but **was not executed**: there is no disposable PostgreSQL/Supabase database available in this workflow. Node checks validate the migration content and expected contracts; they do not substitute for actually applying/rehearsing the SQL functions.
- No Supabase migration was applied, no Edge Function was deployed, no Rider portal was deployed, and no branch was merged.
- Before production rollout, execute the migration plus `supabase/tests/flame_chick_delivery_commands_v1.sql` against a disposable database, inspect the complete diff, then separately deploy the Rider static app and apply the migration during a quiet window. Do not use Production test orders as an acceptance substitute.
- Supabase plan remains Free. No Supabase branch was created, and no logs or Log Ingestion system was accessed.

## Files changed

- `apps/flame-chick-rider/index.html`
- `supabase/functions/flame-chick-delivery-api/index.ts` (comment only; no runtime logic change)
- `supabase/migrations/20261129163000_flame_chick_rider_heartbeat_offer_window_v1.sql`
- `supabase/tests/flame_chick_delivery_commands_v1.sql`
- `tests/rider-heartbeat-offer-window.test.mjs`
- `.github/workflows/ci-rider-heartbeat-offer-window.yml`
