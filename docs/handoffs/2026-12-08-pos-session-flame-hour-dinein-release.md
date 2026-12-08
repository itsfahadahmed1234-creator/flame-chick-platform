# POS Session, Flame Hour and Dine-in Checkout Release — 2026-12-08

## Intended source baseline

- Work from `release/pos-rider-delivery-optimization-2026-11-28`, the isolated production release branch that produced restored POS Worker v22.
- Do not use the stale `cloudflare/rider-production` POS page, rejected Worker v23, or Worker v24 as a source baseline. The user confirmed v23/v24 were the build rolled back the previous night.
- Current recorded pre-change working POS Worker v22: `1c6bd9ed-80b4-4f5e-8edf-11bd3c379a0b`; active deployment before this candidate: `f0a777e7-e12e-475d-bfc7-0f8d553475e0`.

## Diagnosed regressions

### Flame Hour override absent in the mistaken Worker

- POS release branch contains merged PR #21 and #29, which include POS Manager/Cashier/Admin/Owner override UI outside scheduled Flame Hour hours.
- The release branch renders an “Outside Flame Hour · POS only” indication and permits authorised staff to add the item when the branch is available, while public Website ordering remains time-restricted.
- Supabase Order API v20 already contains the matching server-side staff role/time override validation and audit snapshot (`OUTSIDE_DEAL_HOURS`, `staffPosRole`, `posScheduleOverride`).
- The prior wrong build used the stale Cloudflare branch which lacked these UI changes. This correction retains the correct release-branch POS UI; no new Supabase rule is needed.

### Dine-in payment / table not released

- Existing Dine-in completion attached an idempotent `pendingPayment` and wrote the order into the local queue, then called `printThermalReceipt` before `syncPending`.
- Browser printing may return “completion cannot be confirmed”, especially without a connected QZ Tray direct printer. The early return then prevented the POS from sending the queued order/payment to Production. The local check remained Open and was not written/settled in the database.
- Unified POS sync RPC in `20261124082809_flame_chick_unified_pos_order_sync_v1.sql` already accepts Dine-in payment and on full payment updates the order to `completed`, `paid`, records payment and status history. Tables view already excludes completed status from occupancy.
- Correction: Dine-in completion now syncs first and verifies the server response reflected completed/paid/zero-balance before freeing the local table. Only then does it print. If printing fails, the completed payment/table closure stays committed and the receipt can be retried from history. If server confirmation is missing, the open table remains open and the idempotent payment remains queued for retry. No payment request ID is rotated on an existing pending payment because the helper preserves the saved request ID.

## Changes in this release candidate

- Ported PR #52 session-reliability changes to this release source rather than replacing the POS page wholesale:
  - 2-minute pre-expiry refresh, single in-flight refresh, rotated access/refresh pair saved together.
  - Realtime `setAuth` updated after rotation.
  - pageshow/focus/visibility/online resume and 30-second transient retry.
  - Preserve saved login on temporary Auth/network failure; sign out only for clearly invalid/revoked refresh token.
  - Safe one-time retry after explicit pre-write `STAFF_AUTH_REQUIRED` only.
  - Continue tab-scoped `sessionStorage` and Owner/Admin/Manager/Cashier allowlist.
- Added early URL guard that strips legacy email/password query params and form POST/native-submit safeguards.
- Dine-in print/commit ordering corrected as described above.
- Flame Hour override UI and the established receipt workflow remain present.
- New regression tests: `tests/pos-session-refresh.test.mjs` and `tests/pos-dinein-completion.test.mjs`.
- The production release workflow remains unchanged: test, build allowlisted static assets, Wrangler dry-run, then deploy existing `flamechickpos` Worker on merge into this release branch.
- A new PR/push promotion workflow runs the full POS/catalog/test suite and dry-run without production deployment.

## Scope/safety

- No Supabase deploy, database migration/schema change, production data mutation, staff mutation, order/payment/table/rider action, or payment test has been performed by the code changes.
- Edge Function `flame-chick-order-api` v20 already contains the Flame Hour override and the current unified POS Dine-in payment sync logic.
- QZ signer module and secret binding are preserved; the private key was not read/altered.
- GitHub `main`, Website, Admin and Rider remain untouched.
- No Supabase Logs Explorer/log-query/log-ingestion surface was accessed.

## Release validation — completed 2026-12-08

- PR #53 merged into `release/pos-rider-delivery-optimization-2026-11-28` as `e618e23f9fb87c858c53e14b8c7ed6d2d3c8d1e2`.
- Pre-merge PR checks passed: runs `48019259906`, `48019259873`, and `48019259839`.
- Existing isolated POS production release workflow [run #16](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48019476866) passed all steps: POS regression suite, allowlisted public asset build, Wrangler dry-run, and production Worker deployment.
- Active Cloudflare Worker: `flamechickpos`, **version 25**, ID `0cd0c03d-58a2-438a-9630-a7227889ccbc`; deployment `7bf694cc-80c2-45bf-8b1f-1f2de57305b6`; 100% traffic in the read-only deployment check at 2026-12-08 08:26 UTC.
- Version 25 retains `ASSETS`, the existing `QZ_SIGNING_PRIVATE_KEY` secret binding, and Worker-first `/api/qz/sign` route. Compatibility date remains `2026-11-27`; usage model remains `standard`. The secret value was not read or changed.
- A separate post-merge offline-history workflow `48019476840` initially failed on one inaccurate fixture assertion (it included a DRINK row in an all-BURGER assertion; the other six tests passed). Test-only follow-up commit `ef8f6525a039705751c48cc7c04690e90dcdc8ec` corrected the assertion to distinguish the drink row from burger rows. The rerun `48019626034` passed. This follow-up changed only the test file, not the deployed application code.
- Production source on Worker v25 is the app source from merge commit `e618e23`; current release branch HEAD is `ef8f6525` due solely to the test-only follow-up commit.
- **Browser acceptance remains pending:** refresh the normal POS URL (not a credential-bearing URL), sign in through the staff form, verify no email/password query parameters, background and return to the same tab to confirm session renewal, test the out-of-hours Flame Hour override with an authorised staff role and eligible branch, then complete an authorised real Dine-in payment and confirm the server-side paid/completed state, table release, and Order History entry. Do not generate artificial orders/payments for this check.
- No Supabase function deployment, migration, schema/data mutation, staff mutation, order/payment/table/rider action, or secret change was made by this release. GitHub `main`, Website, Admin and Rider deployments are unchanged. No Supabase Logs Explorer/log-query/log-ingestion surface was accessed.

The implementation is deployed. Treat it as browser-accepted only after the remaining authorised live checks above pass.

---

## Dine-in payment queue follow-up — 2026-12-08

The reported receipt state was traced to an in-flight POS sync race, not to receipt printing. A sync that had already sent an unpaid order snapshot could finish after the cashier queued a payment. The old re-entry guard also returned immediately to a concurrent caller rather than waiting for the required follow-up sync.

**PR #56** contains the correction and is open against the existing release branch:
https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/56

- Continuation branch: `fix/pos-dinein-payment-queue-2026-12-08`
- Latest PR head including handoff updates: `70427ab48691b44ccd182bab1b58da7fb5bf5c75`; application code/test head validated by CI: `09bd37eb18139025407bdb7a3776224f0a7dfcf7`.
- Payment-only intent does not bump the immutable order revision.
- The single-flight coordinator waits for follow-up sync passes.
- Queue deletion now requires exact payment intent acknowledgement (request ID, amount, method) and Production `completed` / `paid` / zero balance.
- Existing Dine-in server payment RPC and receipt-after-payment ordering are retained; no database migration or Edge Function redeployment is part of this fix.

**Automated validation passed:** push run [48032334355](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48032334355) passed the full POS test suite, allowlisted asset build and Wrangler dry-run. All three PR check workflows also passed on the same code head.

**Production deployment completed:** PR #56 was merged into `release/pos-rider-delivery-optimization-2026-11-28` as `14ecd11f12fee976e0d9d10c63df7511375496d6`. The existing release workflow [run 48032833428](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48032833428) passed tests, allowlisted build, Wrangler dry-run and deployment. Cloudflare now reports POS Worker **version 26** (`7bdac825-dee6-48f3-92f0-9adfffcc392e`) at **100% traffic**, deployment `8d21dd0c-4dc3-4b81-8455-1c40828b9cec`. Existing `ASSETS` and `QZ_SIGNING_PRIVATE_KEY` bindings are retained; no secret value was read.

**Live acceptance remains pending:** after deployment, an authorised operational Dine-in payment must confirm completed/paid/zero-balance in Production, free the table and appear in History. Do not create artificial test orders/payments. Keep the table open if Production confirmation is missing. The original generic error may also conceal a separate Postgres RPC exception; do not inspect Supabase logs under the absolute no-log-access restriction.

---

## Superseding finding — database revision persistence and Flame Hour checkout (2026-12-08)

The previous PR #56 handoff attributed the remaining generic Dine-in error to the POS sync queue and stated no database migration was needed for that queue correction. Subsequent read-only inspection of the live database function found an independent, earlier failure: the initial `orders` INSERT omitted `local_revision`, so PostgreSQL stored its default 1 even when the POS sent a later revision. A later sync after Served/settlement can then hit `POS_ORDER_NO_LONGER_EDITABLE` before payment replay. The earlier conclusion was incomplete and is superseded by PR #57.

The Flame Hour card/role UI and trusted Order API pricing already supported the authorised outside-hours override. The POS sync adapter rejected the deal locally before the request reached the server. PR #57 corrects this adapter gate while keeping server-derived staff authorization, database schedule time and audit snapshot authoritative.

See the complete continuation handoff:
`docs/handoffs/2026-12-08-pos-dinein-revision-flame-hour-fix.md`

PR #57 remains open. Its timestamped SQL migration is validated against disposable local Supabase but **has not been applied to Production**, and its POS code has **not been deployed**. Current production Worker remains v26. Production migration application and PR merge/deployment require separate approval.
