# Delivery assignment failure — 2026-12-01

## Operating context

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Source base: `release/pos-rider-delivery-optimization-2026-11-28`
- Work branch: `fix/delivery-assignment-error-2026-12-01`
- Production Supabase project: `adkrxfnawdiljhjaavnj` (Mumbai, Free)
- The only configured/active operating branch is **Main** (`branch_code=main`, `Asia/Karachi`). There is no second branch. Do not introduce second-branch setup, selection, or testing; keep defaults on Main.

## Read-only Production findings

Snapshot taken 2026-12-01; these are point-in-time observations, not permanent configuration:

- Exactly one delivery task needed dispatch: task status `dispatch_pending`, linked order status `ready`.
- That task had no current assignment and no offered/expired offer rows.
- Main had three rider profiles: one inactive/offline; one active Rider offline with an old heartbeat; and one active Rider online/available, accepting jobs, with a recent heartbeat (~210 seconds at check time) and no current delivery assignment.
- The global Admin role is active. The one available Rider meets the database's current freshness, role, branch, and no-active-assignment prerequisites. No order/task/rider rows were modified.
- The single Main branch was confirmed from `public.branches`; no second branch was present.
- Production Delivery API was deployed from this reviewed branch on 2026-12-01 and verified ACTIVE at version **6**, `verify_jwt=false`. The live source contains the safe delivery-error allowlist, preserves known business codes/messages, and sanitizes unexpected SQL/PostgREST errors.

## Confirmed error-formatting defect

In `supabase/functions/flame-chick-delivery-api/index.ts`, `callDeliveryRpc()` correctly reads the Postgres/RPC `err.code` for HTTP status, but the response body then incorrectly tries to parse a machine code from `err.message` and strips the message by splitting on colons. The assignment RPC returns separate `error.code` and a plain-language `error.message`, so safe business failures are converted to generic `DELIVERY_API_ERROR: The delivery action could not be completed.`

This defect masks the exact failure and prevents staff from seeing whether a Rider is offline, not accepting jobs, assigned already, or the order/task state has changed.

## Staged source changes

The separate work branch contains:

1. An allowlist of known, safe delivery business-error codes. Known business errors retain their own code and user-safe message; unknown SQL/PostgREST failures remain sanitized.
2. A Deno mocked API regression within the existing API test harness: a safe `RIDER_NOT_AVAILABLE` result is passed through to POS, while an unknown SQL error remains generic and does not leak internal details.
3. POS rider-picker freshness aligned from 4 minutes to the database's 10-minute Rider freshness window.
4. POS dispatch labels/toasts aligned from 60 seconds to the database's 3-minute offer lifetime.
5. Node source regressions for the 10-minute and 3-minute POS/API contract.

No SQL migration, new branch record, production order write, rider-profile write, offer creation, rider assignment, payment, or deployment is part of this change.

## Deployment status — 2026-12-01

- The Delivery API portion is deployed and verified: function `flame-chick-delivery-api` is ACTIVE at version **6**, `verify_jwt=false` remains unchanged, and the deployed source contains the safe error-code allowlist and sanitized fallback.
- The POS static asset portion is **not deployed**. The active Cloudflare Worker remains at production version **17** (`flamechickpos.itsfahadahmed1234.workers.dev`).
- The Cloudflare static-assets direct-upload sequence was inspected. It requires a short-lived upload JWT in a custom `Authorization: Bearer` header for each asset upload. The available Cloudflare connection supports request paths, query, body and content type but does not expose custom headers, so it cannot complete that authenticated asset-upload step. No Worker asset version was created or traffic switched.
- PR #22 remains open and draft; it was not merged. The GitHub merge/ready-for-review actions returned repository-not-found errors.
- No SQL migration, production order/task/rider/offer/payment mutation, or second branch was created.
- The POS changes remain queued: 10-minute heartbeat picker eligibility and 3-minute offer messaging. They should be deployed through the existing Wrangler project (`apps/flame-chick-pos/wrangler.jsonc`) from an authenticated deployment environment, preserving `ASSETS`, `QZ_SIGNING_PRIVATE_KEY`, `/api/qz/sign` worker-first routing, `compatibility_date=2026-11-27`, and existing observability settings.
- Keep unrelated receipt-checkout and Manager Flame Hour schedule override changes out of this release.
- Do not use Supabase Logs Explorer, log-query APIs, or Log Ingestion.

## Verification status

Source inspection and read-only Production metadata/state checks completed. Regression coverage is committed, but a passing Actions run has not yet been verified. Production Delivery API version 6 was inspected after deployment; no real staff assignment or delivery offer was created as a smoke test.
