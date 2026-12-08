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


## Credential query-string protection — 2026-12-08

### Finding
- The staff login form had named email and password fields but no explicit form method. HTML therefore defaults to GET; if the JavaScript submit handler is not attached or does not intercept a submission, the browser can serialize those fields into the current URL.
- The normal flameChickStaffSignIn handler does not redirect to a credential-bearing URL. It sends credentials to Supabase Auth in a JSON POST body, verifies the user and role, then opens the POS UI. The native form fallback is the likely source of the observed query parameters.

### Source correction
- An early inline guard now removes email and password query parameters, case-insensitively, from the current browser history entry using history.replaceState before POS app libraries load. It preserves other query parameters and the hash.
- The staff login form now explicitly uses method=post and has a native-submit cancellation fallback. The existing JavaScript sign-in handler and field IDs remain unchanged.
- Two regression tests cover the legacy URL cleanup and guard against a credential-bearing GET fallback.
- CI is passing on the corrected source/test commit: push run [47998417804](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47998417804) and PR run [47998422661](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47998422661), each with 16 tests passed and 0 failures.

### Release boundary
- Still source-only in draft PR #52. No merge, Cloudflare upload/deployment, Supabase change, or production business action was performed. Known-good POS Worker v22 remains unchanged.
- Any credentials previously placed in a URL should still be treated as exposed; URL cleanup cannot undo earlier browser-history, request, or infrastructure exposure. Rotate the affected staff password through the approved staff-account process.


## Merge and production release status — 2026-12-08

- **Merged:** PR #52 was marked ready and squash-merged into `cloudflare/rider-production` as `4f5a8029b357b18681ce1f15e4cbbf63687f30d7`. GitHub `main` is untouched.
- CI: push run `47998417804` and PR run `47998422661` each passed all 16 tests (0 failures). Final commits after the tested source/test commit only changed handoff documentation.
- Source changes now in the target branch include the session refresh lifecycle and the credential-query-string form/history safeguards described above.
- **Not deployed:** Cloudflare `flamechickpos` remains at active Worker version 22 (`1c6bd9ed-80b4-4f5e-8edf-11bd3c379a0b`) with 100% traffic. Version 23 is present in history but not active.
- Read-only Worker metadata confirms the existing `ASSETS` binding, `QZ_SIGNING_PRIVATE_KEY` secret binding and Worker-first QZ route remain. The signer secret value was not accessed, rotated, or re-entered.
- Cloudflare Worker Builds API reports no build configuration associated with `flamechickpos` (HTTP 404/code 12040). No configured Cloudflare Git build will automatically publish the merged POS file.
- The static POS HTML is an asset served by the existing Worker. The current connected API workflow did not provide a verified raw/binary asset-upload method for the newly generated static asset bundle. Therefore no speculative upload, Worker version creation, deployment or traffic shift was attempted. Keep version 22 active until the asset upload is performed through a supported, verified deploy path.
- Browser-level login/idle-session validation has not yet been performed. The release remains pending until the merged asset is published and the normal POS URL is tested with a clean address bar, sign-in, a background-tab resume and safe authenticated reads.
- No Supabase settings/schema/data/Edge Function changes, secret changes, staff account mutations, orders, payments, delivery-task/assignment changes, or other app deployments occurred. No Supabase Logs Explorer, log query, or log ingestion surface was accessed.


## Cloudflare asset staging checkpoint — 2026-12-08
- The POS source change is merged into `cloudflare/rider-production` as `4f5a8029b357b18681ce1f15e4cbbf63687f30d7`. GitHub `main` remains untouched.
- Created a Cloudflare upload session for exactly 10 public POS assets from the merged branch: HTML entrypoint, six browser JS modules, two public SVG brand assets, and public QZ leaf certificate. Server-side Node QZ signer code, tests, README and private root trust material were excluded.
- Cloudflare reused nine unchanged assets and requested the changed `/index.html`; its transfer completed with HTTP 201. The one-time completion token was not exposed in project notes and was not attached to a Worker version.
- No Worker version was created and no production traffic was shifted. Active POS Worker `flamechickpos` remains version 22 at 100% traffic. Existing ASSETS binding, QZ signing secret binding, and Worker-first QZ signing route are unchanged.
- Version 22 and version 23 have different Worker script etags. The exact version-22 signer module source is not present in the repository and cannot be obtained from the version metadata endpoint. Do not replace version-22 source with version 23 or generate a speculative signer module.
- Release is still pending: recover the exact v22 signer module/source artifact (or otherwise verify an equivalent signed-source backup), then create a new staged Worker version using current asset manifest, preserve both bindings securely without reading the secret, and confirm static routing for `/api/qz/sign`. Validate the staged version before 100% traffic deployment.
- The source tests remain passing (16/16). No Supabase settings/data/Edge Functions, secrets, POS orders/payments, Rider assignments, or other application deployments changed. No Supabase Logs Explorer, log-query, or log-ingestion surface was accessed.


## Intended POS Worker deployment — version 24 — 2026-12-08

The user clarified that version 23 was the intended current POS Worker source, and version 22 was only a rollback that should not be used as the baseline. The open POS tab was confirmed on the `flamechickpos.itsfahadahmed1234.workers.dev` hostname.

- POS session/login changes from PR #52 were merged into `cloudflare/rider-production` as `4f5a8029b357b18681ce1f15e4cbbf63687f30d7`.
- GitHub CI: push run 47998417804 and PR run 47998422661 each passed 16 tests, 0 failures.
- Public POS static asset manifest was built from the merged branch and attached to a new Worker version. Public bundle allowlist: `index.html`, `catalog-v3.js`, `catalog-v3-deal-view.js`, `catalog-v3-adapter.js`, `sync-v3.js`, `payment-collection.js`, `qz-printing.js`, two brand SVGs, and `qz/digital-certificate.txt`. Server-side Node signer, tests, README and private root trust material were excluded.
- **Deployed Worker version 24** at 100% traffic: version ID `55f12588-0097-4ef9-a958-4882e9dd4103`; deployment ID `a9f6dda9-26d3-4535-929d-1d58324ebb28`; timestamp `2026-12-08T07:30:17.212877Z`.
- Version 24 preserves the exact Worker script etag/fingerprint of intended version 23: `02d9d025608797fe34307df4a9acf0069e9a1ce30de9bb8985def1bc9fbd39fd`; only static assets were updated. Do not use version 22 as the source baseline.
- Version metadata confirms `ASSETS` and `QZ_SIGNING_PRIVATE_KEY` bindings and the existing Worker-first `/api/qz/sign` route. QZ signer module and secret were not read/changed/replaced.
- Production is deployed, but a fresh browser smoke test is pending: reload normal POS hostname without query parameters, verify no credentials reappear, authenticate through the login form, exercise background-tab session resume and confirm a safe order-board read. Do not create orders/payments for this test. Cloudflare Preview URLs are disabled and the available Browser connector is read-only; don't enable preview URLs just for this check without a separate justification.
- Passwords previously placed in a URL should be rotated using normal Staff Admin account management. URL cleanup cannot undo prior exposure.
- No Supabase settings/data/Edge Function changes, secret changes, staff account mutations, order/payment/assignment/task changes, or other app deployments occurred. No Supabase Logs Explorer/log-query/log-ingestion surface was accessed. GitHub `main` remains untouched.


## Correction: version 24 is not the intended working POS build — 2026-12-08

The user confirmed that the latest deployed version is the same build that had been rolled back the previous night and is not the intended current working POS version.

- Version 24 Worker source fingerprint/etag equals version 23 exactly (`02d9d025608797fe34307df4a9acf0069e9a1ce30de9bb8985def1bc9fbd39fd`). This was an invalid source-selection assumption: copying v23 did not establish that it was the intended working source.
- Version 24 (`55f12588-0097-4ef9-a958-4882e9dd4103`) is currently recorded at 100% traffic under deployment `a9f6dda9-26d3-4535-929d-1d58324ebb28`, but is rejected as the intended release by the user. Do not claim it is approved/correct.
- No further rollback, deployment, traffic adjustment, or asset replacement should be attempted until the intended working Worker is identified from the user-indicated browser tab/build and its precise Worker source + asset manifest.
- Browser inspection showed two POS tabs, but the read-only connector cannot identify the exact script version/static asset bundle loaded by the original tab. Page text/last-opened timestamp is not sufficient.
- Next action: ask the user to identify which of the two currently open POS tabs represented the working build before this incorrect deployment, or supply its exact version/build marker. Compare verified source, not a version-number guess. Do not use v23/v24 as the baseline; do not assume v22 is correct.
- Existing QZ signer module and secret binding must be preserved untouched. Never read, regenerate, or replace the private key. No Supabase, order, payment, Rider, Website, Admin, or GitHub main changes in this corrective investigation. No Supabase Logs Explorer/log queries/log ingestion access.


## Corrective restoration — version 22 active again — 2026-12-08

The user's correction established that Worker version 23 (and our version 24, which reused the same module etag) was the build rolled back the previous night. Version 23/24 must not be considered the intended working POS baseline.

- Restored the recorded post-rollback POS Worker version 22 to 100% traffic.
- Restore deployment ID: `f0a777e7-e12e-475d-bfc7-0f8d553475e0`; version ID: `1c6bd9ed-80b4-4f5e-8edf-11bd3c379a0b`; version number 22; deployment timestamp `2026-12-08T07:50:39.216067Z`.
- Confirmed version-22 etag `69de3a2bb067c6a0e92ce145d6f9488bcdd090b9b0340974fa2ec63895320f37`, distinct from version 23/24. Bindings `ASSETS` and `QZ_SIGNING_PRIVATE_KEY` remain present.
- No version-22 code, public assets, signer module or secret was changed. Version 24 remains in history but inactive.
- PR #52 session-refresh/login URL correction is merged and automated tests passed 16/16, but those source changes are not active on v22. The changes must be reapplied to the exact correct working baseline, validated and staged; do not reuse v23/v24 as baseline.
- The original POS browser tab was opened after the version-22 rollback and is the user's intended working reference. Browser connector is read-only and cannot establish the exact loaded script hash after deployment. User-side refresh/login verification remains required.
- No Supabase, orders, payments, assignments, Rider, Website, Admin, QZ secret, or GitHub main changes were made in this restoration.
