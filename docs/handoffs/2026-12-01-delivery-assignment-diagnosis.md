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
- Production Delivery API was observed ACTIVE at version **5**, `verify_jwt=false`. It was not redeployed during this investigation.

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

## Release status and batching

- Not merged.
- Not deployed.
- No active Production function version changed.
- Keep the fix grouped with the previously queued POS work: the draft/receipt final-confirmation checkout flow and Manager access to the Flame Hour out-of-hours override.
- At the next coordinated release, deploy the POS Worker and the Delivery API source together, verify the production function version, then check Main dispatch with a controlled approved test. Do not create a Production order solely for testing without explicit authorization.
- Do not use Supabase Logs Explorer, log-query APIs, or Log Ingestion.

## Verification status

Source inspection and read-only production metadata/state checks completed. The repository includes source-regression coverage, but a passing Actions run has not yet been verified in this handoff. Do not report tests as passed until the corresponding workflow result is confirmed.
