# Rider session and mobile-resume reliability — 2026-12-06

## Status

- Diagnosis and source changes are on `fix/rider-session-resume-reliability-2026-12-06`.
- Pull request: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/48
- PR base: `cloudflare/rider-production`.
- PR is open, mergeable, and not merged.
- GitHub Actions workflow `Rider Reliability Checks` passed on head commit `8c454588c6b1e45a37cbbb2d413e68fc4fc840ed` (run `47654305528`).
- No production Rider deployment has been made. Live Rider remains on the 2026-11-29 production deployment from commit `38a955ccb0c1009e5b203ed2c859963b4b85672d`.

## Confirmed recurring failure mechanisms

1. Rider startup's old saved-session restore flow caught every error from token validation, refresh and activation and called `saveSession(null)`. Temporary network failure, Auth/API 5xx or temporary profile-read failure could erase a still-valid saved session and force an unnecessary re-login.
2. Mobile browsers can suspend JS timers and WebSocket connections while a PWA is backgrounded. The previous visible-page handler only requested a job sync; it did not fully restart the heartbeat and Realtime connection path.
3. Web Push is not currently provisioned end-to-end. The deployed `flame-chick-delivery-api` explicitly returns `PUSH_NOT_CONFIGURED` for push configuration/subscription routes. The current Rider app therefore cannot guarantee new offers while closed or suspended; it must remain open and connected.
4. Rider hosting is deliberately isolated. Cloudflare Pages project `flamechickrider` deploys production only from `cloudflare/rider-production`, watches `apps/flame-chick-rider/*`, and disables preview deployments. Commits to the general POS release branch are skipped for this project (`path_config`) and do not release Rider code. This is a valid separation boundary, but changes must target the Rider branch specifically.

## Read-only production observations

- Supabase Edge Function `flame-chick-delivery-api` was active at version 6 during this audit. No function deployment occurred.
- A read-only aggregate query over `public.rider_profiles` showed one active profile marked available with a fresh heartbeat at `2026-12-06 13:12:37.755+00`; one separate active profile was offline/stale. This aggregate does not identify which rider is currently reporting the problem and does not establish a global outage.
- Cloudflare's canonical Rider deployment remained the 2026-11-29 deployment. More recent pushes to the general release branch were skipped by the Rider project's path/branch configuration.

## Code changes in PR #48

- Reuse an unexpired access token without an unnecessary Auth round-trip.
- Distinguish confirmed invalid/expired credentials from temporary network/API errors.
- Retain saved sessions after transient startup/login activation failures; add a Retry saved sign-in control.
- On app resume, focus, visibility return or reconnection, restart scheduled sync and reconcile current jobs, offers and presence; restart Realtime when disconnected.
- Display a clear Rider-facing note that the app must remain open/connected until Web Push is enabled.
- Add regression tests for valid-session reuse, transient 503, invalid refresh token, login/startup session preservation, mobile resume and inline JS syntax.
- Add the dedicated GitHub Actions Rider Reliability Checks workflow.

## Verification and safeguards

- Rider session-recovery tests and existing Rider invitation-acceptance tests passed in GitHub Actions.
- No Supabase Logs Explorer or log-query APIs were used.
- No Supabase migrations/schema changes/data writes, no Edge Function deployment, no order/payment/task mutations, no secrets, no Cloudflare production settings, and no Cloudflare production deployment.
- GitHub `main` and the POS release branch were not modified.

## Next release steps

1. Review and merge PR #48 into `cloudflare/rider-production` only after approval.
2. Verify the Cloudflare Pages production deployment for `flamechickrider` completes from the expected merge commit.
3. Verify login survives an interrupted connection, resume refreshes jobs/presence, Realtime reconnects, and offers still follow the existing 3-minute offer window. Avoid test orders and delivery-task mutations.
4. Treat Web Push as a separate future implementation, requiring encrypted subscription persistence, server-only key management, a trusted push sender and real-device validation. Until then, foreground/open-app operation is required for reliable offers.
