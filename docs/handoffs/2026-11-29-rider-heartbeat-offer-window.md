# Rider heartbeat and offer-window optimization — 2026-11-29

## Scope

Focused Rider/Delivery change based on the live release branch. No Website, Admin, POS UI, Order API, Catalog API, Staff Admin, Cloudflare account, Auth secret or environment changes.

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Base: `release/pos-rider-delivery-optimization-2026-11-28`
- Feature branch: `feature/rider-heartbeat-offer-window-2026-11-29`
- Latest CI commit: `5e2f89d9dc257a30545ad6d64e9f9d2abcf69789`
- Pull request [#12](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/12) was merged into `release/pos-rider-delivery-optimization-2026-11-28` at `88af1e021f0b719e23ed08f540c637accecb25e0`; the production rollout is recorded below.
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

## Production rollout — completed 2026-11-29

- PR #12 merged into `release/pos-rider-delivery-optimization-2026-11-28` at merge commit `88af1e021f0b719e23ed08f540c637accecb25e0`.
- The migration's final verification assertions were corrected to PostgreSQL `pg_catalog.strpos` before Production application. The original invalid attempt failed and rolled back; the corrected migration applied successfully as Supabase migration version **`20261129165532`**, name `flame_chick_rider_heartbeat_offer_window_v1`.
- Post-apply read-only verification confirmed:
  - Both freshness gates are 10 minutes.
  - Offer creation, response/acceptance expiry, and bounded expiry sweep use the 3-minute window; old 60-second rules are absent from the deployed function bodies.
  - All delivery functions remain owned by `postgres`, `SECURITY DEFINER`, empty `search_path`; public RPCs remain callable only by `service_role`, and the private Rider response helper remains inaccessible to `service_role` directly as well as anon/authenticated.
- Release regression CI after the SQL correction: [run 46286748985](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46286748985) — **success** (Node source contracts and mocked Deno Delivery API tests).
- The Cloudflare Pages production project is `flamechickrider`; production branch is `cloudflare/rider-production` (not the diverged release branch).
- A separate Rider-only PR [#13](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/13) merged the single timer change into `cloudflare/rider-production` at `38a955ccb0c1009e5b203ed2c859963b4b85672d`. It changes only the background sync interval from 120000 ms to 300000 ms.
- Cloudflare Pages Production deployment **succeeded**: deployment `23f407e0-409d-4d9a-bb1f-264e773be04a`, URL `https://23f407e0.flamechickrider.pages.dev`, all stages including deploy succeeded, source commit `38a955ccb0c1009e5b203ed2c859963b4b85672d`. This is now the canonical production deployment.
- Realtime remains primary; the existing 30-second fallback remains unchanged.
- Expected reduction for one Rider panel continuously connected 24h: scheduled heartbeat/sync component 720 → 288/day (432 fewer, 60%). This excludes startup/resume, Realtime refreshes, business actions and fallback traffic; it is an estimate of scheduled sync calls, not measured total Edge Function usage.
- No Rider delivery Edge Function runtime logic was changed or redeployed; its delivery behavior is enforced by the DB RPCs. Existing Delivery API version remains in service.
- No Production test orders, synthetic traffic, payments, customer/staff/rider data modifications were made. One pre-existing `new` order observed during read-only checks was a dine-in order from Nov 27, not an active delivery; there were zero active delivery tasks/offers.
- Supabase Free plan remains unchanged; no Supabase branch was created. No Supabase Logs Explorer, log queries, or Log Ingestion were accessed.

## Verification limitations

- The disposable SQL behavioral fixture `supabase/tests/flame_chick_delivery_commands_v1.sql` was not executed against a disposable database because none was available and no paid/database branch was created. Production migration application included in-transaction function-definition and privilege assertions; read-only post-apply checks confirmed the production function bodies and grants. No order mutation was used as an acceptance test.

## Files changed

- `apps/flame-chick-rider/index.html`
- `supabase/functions/flame-chick-delivery-api/index.ts` (comment only; no runtime logic change)
- `supabase/migrations/20261129163000_flame_chick_rider_heartbeat_offer_window_v1.sql`
- `supabase/tests/flame_chick_delivery_commands_v1.sql`
- `tests/rider-heartbeat-offer-window.test.mjs`
- `.github/workflows/ci-rider-heartbeat-offer-window.yml`
