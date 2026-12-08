# POS Staff Session Refresh Reliability — 2026-12-07

## User-facing issue
Staff reported that a POS tab left open in Chrome (while another tab was used) could require a fresh sign-in after some idle time. The reported behavior was not caused by the cashier closing the POS tab.

## Confirmed source findings
- POS staff auth uses direct Supabase Auth REST calls and stores the access/refresh token pair in `sessionStorage` under `flame_chick_pos_staff_session_v1`.
- The POS previously attempted refresh only when restoring on page load. It had no recurring refresh scheduler and no `pageshow`, `focus`, `visibilitychange`, or `online` resume handling for staff auth.
- The existing Order API and Delivery API each verify the bearer token with Supabase Auth before dispatching the protected staff route. They return `STAFF_AUTH_REQUIRED` with HTTP 401 when the bearer cannot be verified.
- The existing Realtime client had `autoRefreshToken:false`; after a token rotation the browser must explicitly call `realtime.setAuth(newAccessToken)`.

## Source-only correction
- Draft PR #52: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/52
- Branch: `fix/pos-session-refresh-2026-12-07`
- Base: `cloudflare/rider-production`
- POS page: `apps/flame-chick-pos/index.html`
- New regression suite: `tests/pos-session-refresh.test.mjs`
- New CI workflow: `.github/workflows/pos-session-reliability-checks.yml`

The POS now:
1. Schedules refresh roughly two minutes before the access token's `expires_at`.
2. Reconciles session state after a background tab resumes via `pageshow`, `focus`, `visibilitychange`, and browser `online` events.
3. Uses one in-flight refresh promise so concurrent requests cannot race the rotating refresh token.
4. Persists the new access token and refresh token together and refreshes Realtime authorization with the new access token.
5. Preserves the saved login and retries later on network/temporary Auth service failures; it clears the session only for a response positively classified as an invalid/revoked refresh token (or a missing refresh token). The scheduled retry also repeats staff-context restoration when initial page-load verification was interrupted by a temporary outage.
6. Checks the session before protected Order API and Delivery API calls. For a confirmed `STAFF_AUTH_REQUIRED` response, it refreshes and retries the same request exactly once; both existing APIs authenticate before entering their staff write handlers.
7. Keeps `sessionStorage` and the existing Owner/Admin/Manager/Cashier role allowlist unchanged. It does not move POS auth into `localStorage`.

## Automated verification
- GitHub Actions workflow: **POS Session Reliability Checks**
- Run: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47991910483
- Node.js 22 suite: **14 tests passed, 0 failed**.
- Coverage: proactive refresh and token rotation, new token-pair persistence, Realtime setAuth update, refresh-timer rearming when a valid token is reused, no redundant refresh, single-flight concurrency, temporary Auth/network failures with an existing session preloaded in sessionStorage, invalid-refresh classification including underscore-separated codes, resume after visibility, scheduled recovery of incomplete startup verification, lifecycle event hooks, safe single retry on the documented pre-write auth rejection, no retry for unclassified 401, tab-scoped storage, retained role allowlist, and inline JavaScript parse.

## Release boundary / remaining validation
- This branch has not been merged.
- The live POS Worker was not modified or redeployed; its existing known-good Worker version 22 remains the release boundary from the previous rollback.
- No Supabase Auth settings, database schema, Edge Functions, secrets, orders, payments, delivery tasks, or assignments were changed.
- No staff credentials or real tokens were used in tests. No production Order API, Delivery API, Auth endpoint, or database request was sent by this implementation.
- No Supabase Logs Explorer, log-query API, or log-ingestion surface was accessed.
- Before any release, review the PR and perform browser validation on the existing POS environment: sign in with a test staff account, keep the tab open in the background beyond one access-token lifetime, return to it, confirm the staff UI and Realtime remain authenticated, then confirm a staff GET and an explicitly authorized safe action work. Do not create a test order/payment merely to test auth.
- Do not deploy this change until the source is reviewed and release is explicitly approved.
