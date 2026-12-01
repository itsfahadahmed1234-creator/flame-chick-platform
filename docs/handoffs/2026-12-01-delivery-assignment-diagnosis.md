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

## Production deployment — 2026-12-01

### Supabase Delivery API

- Function `flame-chick-delivery-api` is **ACTIVE at version 6**.
- `verify_jwt=false` is preserved because the function performs its own publishable-key and Supabase Auth staff-session validation.
- Live version inspection confirms the safe delivery business-error allowlist, direct pass-through for approved public business errors, and generic sanitized fallback for unknown SQL/PostgREST failures.
- No database migration or schema change was required.

### Cloudflare POS Worker

- Existing Worker `flamechickpos` is **version 18**, deployment ID `a2b1b2a2-d007-4977-b816-119f81574c91`, with **100% production traffic**.
- Worker version ID: `7e4beddb-6e31-4151-8a05-66bd3cbd13b3`.
- Production hostname: `https://flamechickpos.itsfahadahmed1234.workers.dev`.
- Deployment was performed by the existing production Wrangler GitHub Actions workflow, not by a replacement script or manual traffic switch.
- The allowlisted public asset build and Wrangler dry-run completed successfully before deployment.
- Existing production settings were preserved: `ASSETS` static asset binding, `QZ_SIGNING_PRIVATE_KEY` secret binding, compatibility date `2026-11-27`, no compatibility flags, Standard usage model, and existing observability configuration.
- POS source now uses the database-aligned 10-minute heartbeat freshness tolerance and 3-minute offer lifetime messaging.

### Source release and CI

- Release branch: `release/pos-rider-delivery-optimization-2026-11-28`.
- Release commit: `e812a57ba58a7fd169abd6038819dd927e9819d1`.
- The release commit applied only the reviewed delivery-assignment/API, POS heartbeat/offer timing, regression-test, CI workflow and handoff changes.
- All five triggered GitHub Actions workflows completed successfully:
  - Rider/Delivery API isolated regression: [46672363658](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46672363658)
  - Rider heartbeat and offer window regression: [46672362335](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46672362335)
  - POS offline history reconciliation: [46672362168](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46672362168)
  - POS arrival chime/live status regression: [46672362126](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46672362126)
  - Cloudflare POS production release: [46672362237](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46672362237)
- The Cloudflare production workflow's test, asset build, Wrangler dry-run, and deployment steps all report success.
- PR #22 remains open and draft, not merged. Its reviewed changes were carried directly onto the POS release branch in the production commit above. It is retained as a review record, not as the deployment source.

### Scope and safeguards

- Main is the only configured restaurant branch. No second branch was created or used.
- No production order, delivery task, rider profile, rider offer, assignment, payment, or customer record was created or modified as part of this release.
- No Supabase Logs Explorer, log query, or Log Ingestion access was used.
- The separate draft/receipt final-confirmation checkout change and Manager Flame Hour out-of-hours override remain queued for a later POS release; neither is included here.

## Verification status

Source and Production control-plane verification completed. The Delivery API is ACTIVE at version 6 and the POS Worker is serving version 18 at 100% traffic. All five associated Actions workflows passed. No real staff assignment or delivery offer was generated as a smoke test, so no production order data was needed.
