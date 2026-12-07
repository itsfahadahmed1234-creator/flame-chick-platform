# Rider Web Push implementation — 2026-12-07

## Status

- The user chose to retain the existing Rider website/PWA and implement browser Web Push only. An Android APK/native FCM is not part of this change.
- All source changes are on fix/rider-session-resume-reliability-2026-12-06.
- Pull request #48: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/48
- PR base: cloudflare/rider-production.
- PR is open and has not been merged. Rider Pages and Delivery API production releases are still pending.
- Functional source has since been refined for multi-device partial-send retries. CI must be rechecked against the current PR head after these refinements.
- Earlier baseline GitHub Actions Rider Reliability Checks run #34 (47782919852) passed. A new run (#62, 47794158622) is validating the later fan-out, expiry TTL, worker payload and final migration-test refinements; its result must be checked before merge.

## Architecture decision

- Keep a single deployed Supabase Edge Function: flame-chick-delivery-api.
- Do not create a separate notification Edge Function.
- Keep push-specific helpers in the same Edge Function source module.
- Use EdgeRuntime.waitUntil() to dispatch queued push notifications after the original Delivery API request has returned. This does not create a second Edge Function invocation.
- Use the existing app_private.notification_outbox table. The normal delivery assignment RPC already records delivery_offer_created in the same transaction that creates the offer.
- Add bounded short-delay retries inside that same Edge Function invocation. A later Delivery API request can also drain retry entries. No separate scheduled worker/cron or extra Edge Function has been introduced.
- The notification payload is intentionally minimal: version and opaque offer UUID only. It does not include customer name, phone number, address, delivery instructions, or order details. Rider opens the portal and fetches current authoritative offer state from the API.

## Source changes in PR #48

### Rider website

- Reuses the existing installed Rider website/PWA and sw.js service worker.
- Adds a Rider-facing Delivery notifications opt-in/disable control.
- Requests notification permission from the explicit button gesture, not on login/page load.
- Uses the server-provided public VAPID key and browser PushManager subscription.
- Reconciles this browser's subscription after sign-in; unsubscribe removes the server registration and local browser subscription.
- Sign-out best-effort deactivates the device subscription before clearing the local session.
- iPhone/iPad users are told to add Rider to the Home Screen and open it as a web app before enabling push.

### Delivery API Edge Function

- Adds authenticated Rider-only view=push-config, push_subscribe, and push_unsubscribe routes.
- Uses @daaku/webpush@0.2.0 (Deno-compatible, WebCrypto-based, dependency-free) for Web Push AES-128-GCM message encryption and VAPID signing.
- Keeps the VAPID private JWK, encryption key and VAPID subject in Supabase Edge Function secrets; only the public VAPID key is returned to the browser.
- Encrypts endpoint, P-256 public key and auth secret with AES-256-GCM before database persistence. Authenticated additional data binds each encrypted field to the restaurant, branch, Rider user and field name. Stores only a SHA-256 endpoint hash plus encrypted fields; no plaintext endpoint or subscription keys are written to the table.
- Restricts endpoints to HTTPS and known browser push-provider domains.
- Claims a bounded number of outbox rows, sends only if the associated offer is still offered, its task is still in the offering state, the order remains ready, the Rider profile is active, and the offer has not expired.
- Uses row locks with SKIP LOCKED, bounded attempts, short in-request retries, and disables subscriptions that return HTTP 404/410 or fail authenticated decryption. If any active device has a temporary send failure, the outbox event is retried even when another device succeeded.
- Caps provider TTL to the offer's remaining validity (at most 120 seconds) and skips offers that expire after claim but before send.
- Service worker validates the opaque offer UUID, uses fixed notification text, and always opens the Rider app scope rather than trusting a URL from a push payload.
- Runs in the original Delivery API request's background lifetime via EdgeRuntime.waitUntil().

### Database migration (applied and verified)

Versioned source files:
- `supabase/migrations/20261207093110_flame_chick_rider_web_push_v1.sql`
- `supabase/migrations/20261207093144_flame_chick_rider_web_push_uuid_pattern_fix.sql`
- `supabase/migrations/20261207094736_flame_chick_rider_web_push_no_outbox_cleanup.sql`

Production migration history records all three versions. The second version corrects the UUID validator in the outbox claim RPC. The obsolete pre-versioned file was removed from the feature branch so future migration syncs do not try to reapply it.

- Grants only service_role the insert/update privileges needed for encrypted subscription upserts.
- Adds service-role-only SECURITY DEFINER RPCs for bounded outbox claiming and completion/retry.
- Public/anon/authenticated execution is revoked; only service_role can call the RPCs.
- The final claim routine selects only current, unexpired, actionable offers. It updates only selected, eligible outbox rows into processing state. Ineligible historical rows are neither selected nor rewritten.
- Before any push sending, a read-only eligibility audit found 15 pending historical delivery-offer events and zero currently actionable offers. All 15 rows remain pending and unchanged. The final claim routine filters on offered status, future expiry, offering task, ready order and active Rider.
- Migration 20261207094736 replaces the earlier claim function with the final no-cleanup implementation. The older two definitions remain in migration history but no dispatcher ever called them before the final replacement.
- Verification confirmed RLS and FORCE RLS remain enabled on the subscription table and outbox; service_role has subscription SELECT/INSERT/UPDATE; anon/authenticated cannot execute either outbox RPC; service_role can execute both. The outbox rows have not been claimed or changed.
- The applied migrations create the secure claim/finish RPCs, correct the UUID validator, remove the earlier stale-row cleanup clause, and grant service-role subscription writes. No subscription rows were added.

## Required secrets before activation

The existing flame-chick-delivery-api needs these server-side secrets set separately through Supabase's secret management. No values are present in Git:

- FLAME_CHICK_PUSH_VAPID_PRIVATE_KEY: generated P-256 VAPID private JWK JSON.
- FLAME_CHICK_PUSH_ENCRYPTION_KEY: base64/base64url encoding of exactly 32 random bytes for AES-256-GCM.
- FLAME_CHICK_PUSH_VAPID_SUBJECT: an HTTPS site URL or mailto: contact identifying the application.

Never place any of these values in browser code, a migration, a handoff, or the repository.

## Browser constraints

- Push requires HTTPS, an active service worker, and explicit browser notification permission.
- On iOS/iPadOS 16.4 or later, Web Push is supported for Home Screen web apps; the rider must add the website to the Home Screen and launch it from that icon. Safari on macOS 13 or later also supports Web Push.
- If permission is denied or the browser does not support Push API, Rider continues to work in the foreground with the existing in-app/Realtime flow.
- Web Push is a notification hint, not the source of truth; offer acceptance still uses the authenticated Delivery API and server-side expiry/assignment validation.

## Release boundary and current production status — updated 2026-12-07

The owner confirmed the three required Supabase Edge Function secrets are configured. Secret values were never read, retrieved or exposed.

- The existing `flame-chick-delivery-api` is deployed and ACTIVE at production version 10 (previously version 9). The live bundle was verified to contain the three server-only secret lookups, Rider-only push configuration/subscribe/unsubscribe endpoints, the outbox dispatcher and pinned Web Push dependency. No secret values were inspected or printed.
- The latest PR head before this documentation update (`78380b6f9cfe276e099f1c2c64eada86ead94633`) passed Rider Reliability Checks run `47794821291`: Deno 2.9.8 Delivery API type-check and Node.js 22 Rider tests both succeeded.
- PR #48 remains open and mergeable into `cloudflare/rider-production`. Rider UI has not been merged or deployed to Cloudflare Pages; this remains a separate production release gate requiring explicit approval.
- Authenticated Rider `view=push-config` has not yet been smoke-tested with a real Rider session. It should return only the public VAPID key. Browser subscription persistence and real-device delivery/click-through are not yet verified.
- No subscription rows were added, no outbox claim was executed, and all 15 previously audited historical pending rows remain unchanged. No order/payment/task/assignment data was created or mutated.
- No Cloudflare Pages deployment, GitHub `main` or POS branch change, Supabase Logs Explorer, log-query API, or log-ingestion surface was used.

### Remaining release sequence

1. After explicit approval, merge PR #48 into `cloudflare/rider-production` to publish the updated Rider UI through the existing `flamechickrider` Pages project.
2. Sign in with an active Rider account, verify authenticated `view=push-config` returns only the public VAPID key, enable notifications, and confirm subscription persistence.
3. Test foreground/background notification delivery, click-through, expiry, disable and sign-out on real Android Chrome and supported iOS/iPadOS Home Screen installations using a controlled, explicitly approved delivery offer.

The production Delivery API groundwork is deployed, but Rider Web Push is not considered fully released until the UI is deployed and real Rider/device tests pass.


## FINAL PRODUCTION RELEASE STATUS — 2026-12-07

This is the latest canonical status and supersedes earlier statements in this handoff that PR #48 was still open, the Rider UI deployment was pending, or the production deployment had not happened.

- **PR #48 merged:** `e55595567b8f0905472f16c61bf6a95e2f35873b` merged the feature branch `fix/rider-session-resume-reliability-2026-12-06` into `cloudflare/rider-production` on 2026-12-07. The merge was gated on current PR head `7d7a591d76805903543f5354e9b5c060f48f9b48`, successful Rider Reliability Checks run `47796594293`, mergeability, and zero submitted reviews/review threads.
- **Cloudflare Pages production deployment succeeded:** existing project `flamechickrider`, production hostname `https://flamechickrider.pages.dev`, production branch `cloudflare/rider-production`. Deployment ID `fffd4fe0-05b3-42ea-972e-d6bfdaa8c58e` (short ID `fffd4fe0`) deployed merge commit `e55595567b8f0905472f16c61bf6a95e2f35873b`. Cloudflare reports `environment=production`, `status=success`; queued, initialize, clone, build and deploy stages all succeeded. The deployment URL is `https://fffd4fe0.flamechickrider.pages.dev`. Project configuration remains root `apps/flame-chick-rider`, path include `apps/flame-chick-rider/*`, preview deployments disabled and production deployment enabled.
- **Supabase Delivery API:** existing `flame-chick-delivery-api` is ACTIVE at version 10. The three push secrets were configured by the owner; their values were not read or exposed. Live source was verified for secret lookups, Rider push-config/subscribe/unsubscribe endpoints, outbox dispatcher, and pinned `jsr:@daaku/webpush@0.2.0`.
- **CI:** Rider Reliability Checks run `47796594293` succeeded on the final pre-merge PR head, including Deno 2.9.8 Delivery API type-check and the Node.js 22 Rider regression suite.
- **Runtime/browser validation is still outstanding:** the connected Rider browser tab inspected during release was last opened before the production deployment was created, so its contents do not establish that the newly released UI has been refreshed and loaded. Reload `https://flamechickrider.pages.dev` on a Rider device before checking the new Delivery notifications control. An authenticated active-Rider `view=push-config` check, notification opt-in, and subscription persistence have not yet been verified.
- **Real-device push validation remains outstanding:** test foreground/background delivery, notification click-through, offer expiry, disable and sign-out on Android Chrome and supported iOS/iPadOS Home Screen installations. Use a controlled offer only after the owner explicitly approves the operational action. Do not create or assign a live order/task as part of routine technical verification.
- **Data and safety:** no browser push subscriptions were created in this deployment workflow; the 15 audited historical pending outbox rows remain pending and unchanged, with no outbox claim performed. No order, payment, rider task or assignment was created or mutated. GitHub `main` and POS branches were untouched. No Supabase Logs Explorer, log query API or log-ingestion surface was used.
- **Unrelated failed build notice:** an earlier Cloudflare GitHub comment referred to the separate `flame-chick-platform` Worker and showed `Failed / Not deployed`. That is not the `flamechickrider` Pages project; the Rider Pages production deployment listed above succeeded. Do not modify or deploy the unrelated Worker as part of this Rider release.

### Next safe validation sequence

1. Refresh the Rider site at `https://flamechickrider.pages.dev` and verify the notification enable/disable UI is present.
2. Sign in as an active Rider, confirm authenticated `view=push-config` returns only the public VAPID key, opt in via the explicit control, and verify the subscription is stored.
3. Verify notification delivery and click-through on supported physical devices using an explicitly approved controlled offer; verify expiry and disable/sign-out behavior. The normal Rider in-app/Realtime flow remains the source of truth.



## DELIVERY ASSIGNMENT / RIDER SYNC INCIDENT — 2026-12-07

### Reported symptoms
- Rider portal displayed `Could not sync deliveries` followed by the Delivery API supported-action list.
- POS assignment surfaced only the generic `delivery could not be completed` failure.

### Read-only root-cause findings
- Production Delivery API version 10 did not implement the Rider portal's existing authenticated POST action `sync`. The Rider page already sent `{action:'sync',online:riderWantsOnline}`; the server fell through to the generic mutation allowlist and returned the supported-action list. The correct fix is to implement the existing sync contract on the current Delivery API, not to add a separate notification function or require a second request. The new handler verifies the active Rider, refreshes presence without changing the saved accepting-jobs preference, and returns that Rider's active jobs and unexpired offers in the same response.
- POS assignment already sends the supported `assign` action. The database RPC returns domain rejections as separate `error.code` and `error.message` fields, but the Edge Function error adapter assumed every message contained a `CODE: message` prefix. That adapter discarded the safe domain message and replaced it with a generic error. The patch preserves the domain message and maps the known branch-role rejection to 403, while continuing to suppress raw PostgREST/Postgres transport errors.
- POS's rider picker considered a heartbeat fresh for only 4 minutes, while the Rider portal's existing background sync cadence is 5 minutes and the server's authoritative assignment validation accepts recent presence for up to 10 minutes. This could hide an otherwise eligible Rider in the POS picker between normal sync cycles. The patch increases the picker display tolerance to 8 minutes, still stricter than the server's 10-minute eligibility limit; server-side role, availability, task and order checks remain authoritative.

### Read-only database snapshot (2026-12-07)
- Three tasks passed the dispatch-pending/offering plus Ready-delivery-order checks in the sampled branch.
- Two Rider profiles were active and marked available; one had a heartbeat within the server's 10-minute window and one was stale. The stricter four-minute POS picker window showed zero profiles at the time of the later sample. One Rider passed the full database role/presence/no-current-assignment eligibility checks.
- The snapshot is time-sensitive and does not identify which exact Rider or task the POS user selected. It is not proof of the cause of a particular attempted assignment; the patched API will now return the safe domain rejection so a subsequent staff retry can distinguish state, role, or availability issues.
- No assignment attempt, order mutation, task mutation, Rider write, payment write, or outbox claim was run during this diagnosis.

### Patch status / release boundary
- Draft PR #49: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/49
- Branch: `fix/rider-delivery-sync-and-assignment-errors-2026-12-07`, base: `cloudflare/rider-production`.
- Files changed: `apps/flame-chick-pos/index.html`, `supabase/functions/flame-chick-delivery-api/index.ts`, `tests/rider-session-recovery.test.mjs`, and `tests/rider-web-push.test.mjs`. The already-deployed Rider page's POST `sync` request remains intact; the API now implements that request.
- Latest code/test head `519b7c3d8234b2e89ef4fdc0aa965f9141502e90` passed Rider Reliability Checks run `47800413449`: Deno 2.9.8 Delivery API type-check succeeded and the Node.js 22 Rider/Web Push regression suite succeeded (25 tests passed).
- The PR is deliberately still a draft and is not merged. No production Edge Function deploy, POS Worker deploy, Rider Pages deploy, migration, secret change, or production data write has occurred for this incident.
- Before release, confirm deployment targets: the existing Supabase `flame-chick-delivery-api` requires a controlled deployment of the updated Edge Function; the POS freshness filter is source-only until the appropriate production POS Worker release is performed. Do not deploy or merge without explicit approval.
- After approved deployment, refresh Rider, confirm the sync error is gone and presence remains fresh; refresh POS, confirm the eligible Rider appears; then have staff retry the existing Ready delivery once and capture the safe domain rejection if it still fails. Do not create a new order/task solely for this test.

### Safety
- No Supabase Logs Explorer, log-query API, or log-ingestion surface was accessed.
- No orders, payments, assignments, delivery tasks, Rider profiles, or outbox rows were modified.
- GitHub `main`, existing Rider production deployment, and current live Edge Function version 10 were not changed.


### Latest read-only heartbeat recheck — 2026-12-07

This later sample supersedes the earlier count of one database-fresh Rider for current operational status:
- Active Rider profiles: 2.
- Profiles configured to accept jobs: 2.
- Profiles marked available: 2.
- Profiles with a heartbeat inside the database's 10-minute eligibility window: **0**; both latest heartbeats were older than 10 minutes.
- Consequently there were zero Riders currently eligible for assignment at the time of this latest sample, even though their saved availability preferences were on. No profile was edited to refresh the heartbeat during this audit.
- Temporary operational workaround on current production: an active Rider can use the existing availability control to go Offline and then Go available again. Those two explicit presence actions refresh `last_seen_at` and restore the rider's accepting-jobs preference to true. Use this only for a Rider intended to receive new deliveries; it is not a substitute for the code fix.
- After the pending API sync fix is approved and deployed, the existing five-minute Rider sync request will also refresh heartbeat automatically. The POS picker uses an eight-minute display tolerance in the pending source change, while the server's ten-minute check remains authoritative.


## RIDER SYNC / POS AVAILABILITY RELEASE — 2026-12-07 (POST-DEPLOYMENT)

This section supersedes the previous PR #49 draft / not-deployed status above.

### Release
- PR #49, **Fix Rider delivery sync and surface assignment rejections**, was merged into `cloudflare/rider-production` as merge commit `a3468f17f2c8f7c7749c6d46203fe5d9e3aca416`. GitHub `main` was not modified.
- Existing Supabase Edge Function `flame-chick-delivery-api` was deployed from that merged commit and is **ACTIVE version 11** (`verify_jwt=false`, unchanged because the function performs its own authentication).
- Live version 11 includes authenticated POST `action:"sync"`: verifies active Rider scope, refreshes presence without overwriting the saved accepting-jobs preference, returns that Rider's current tasks and unexpired offers, and schedules the existing push-outbox dispatch.
- Live version 11 also preserves safe delivery-assignment domain messages returned by the database RPC while suppressing raw PostgREST/Postgres transport errors.
- Existing Cloudflare POS Worker `flamechickpos` was updated to **Worker version 23**, deployment `4d0aed80-3196-4b04-a782-74742b82e107`, 100% traffic. Version ID: `a0eaf8d9-3e96-4fd6-b7b4-1cc4c5c02f0f`. Annotation source commit: `a3468f17f2c8f7c7749c6d46203fe5d9e3aca416`.
- Version 23 publishes the 10 allowlisted POS public files (HTML, required browser JS, two public SVGs, and public leaf QZ certificate; 569,224 bytes total). It uses the merged source's 8-minute POS Rider heartbeat display threshold, which is still stricter than the server's authoritative 10-minute assignment eligibility window.
- POS Worker runtime configuration remains on compatibility date `2026-11-27`, standard usage model, assets route-first only for `/api/qz/sign`. The current Worker QZ signer module was retained unchanged; `ASSETS` is attached and existing `QZ_SIGNING_PRIVATE_KEY` secret binding is inherited as `secret_text`. The secret value was not read, altered, or re-entered.
- Cloudflare account Workers subdomain `itsfahadahmed1234` and the `flamechickpos` Worker subdomain are enabled. Expected host: `https://flamechickpos.itsfahadahmed1234.workers.dev`. The existing Vercel POS host remains available as fallback.

### Verification and remaining live check
- GitHub Rider Reliability Checks run `47800413449` passed on the code/test commit: Deno 2.9.8 Delivery API type-check and all 25 Node.js 22 Rider/Web Push tests passed.
- Post-deploy Supabase listing confirms Delivery API version 11 ACTIVE; reading the live deployed function confirms the `sync` handler and domain-message fix are present.
- Cloudflare confirms POS Worker version 23 at 100%, its static-assets routing configuration, `ASSETS` binding, and inherited QZ secret binding.
- The connected tools' outbound HTTP sandbox blocked direct requests to the `workers.dev` hostname, and the web viewer could not open it. Therefore no claim is made that a physical browser session or authenticated cashier/Rider session was end-to-end smoke-tested from this run. Complete the user-side browser checks after refresh: Rider portal should no longer show the unsupported-sync action error; POS should show a Rider after the portal has refreshed presence; then staff may retry one existing Ready task and read the safe rejection if eligibility/state still blocks it. Do not create a test order/task to verify.
- Earlier read-only check found two active Riders configured available/accepting but both heartbeats older than 10 minutes, leaving zero DB-eligible Riders at that instant. Once the Rider portal is reloaded while signed in, the new five-minute sync call should refresh presence automatically. For an immediate refresh on an idle Rider, use the existing availability control to go Offline then Go available again; this toggles the saved preference back to accepting and refreshes presence.

### Safety / scope
- No schema/migration change, secret mutation, Rider Pages deployment, Website/Admin deployment, order/payment/task/assignment write, or notification outbox claim was performed as part of this release.
- No Supabase Logs Explorer, log-query API, or log-ingestion surface was accessed.
- The existing QZ signing key and POS signer settings were preserved; no physical/kitchen printing was enabled.
- Existing Website resources and `flame-chick-platform` Worker were untouched. Existing Vercel POS fallback remains; no Vercel deployment or alias cutover occurred.


## RIDER OFFER ASSIGNMENT FAILURE — ONE-MINUTE CONSTRAINT DRIFT — 2026-12-07

### Confirmed root cause
- The POS picker and live Rider portal both show the intended Rider as available. Read-only DB checks at the time of diagnosis showed one Rider fresh within the POS 8-minute and server 10-minute windows; the same profile's active Rider role check passed and it had no current assignment. Three delivery tasks were in `dispatch_pending` with their orders `ready`.
- Production constraint `delivery_task_offers_deadline_check` enforces `expires_at = offered_at + interval '1 minute'`.
- The live `public.flame_chick_manage_delivery(jsonb)` function instead used `v_now + interval '3 minutes'` in both the new offer INSERT and returned `expires_at` value. PostgreSQL rejects the new offer with a check-constraint violation; the transaction rolls back and the Delivery API safely returns the generic `The delivery action could not be completed.` message.
- The checked-in canonical migration `20261124033422_flame_chick_delivery_commands_v1.sql` and the authoritative handoff both specify a 60-second offer. The Production migration history additionally contains `20261129165532_flame_chick_rider_heartbeat_offer_window_v1`, but the matching SQL file is absent from the current repository branch. The live function retains its intentional 10-minute Rider heartbeat check while its offer TTL drifted to 3 minutes. The corrective migration is deliberately limited to the two TTL expressions and preserves the existing 10-minute heartbeat validation.
- The service-role execute grant, Rider active role, Rider availability, and database task eligibility were verified read-only. No assignment function was called, and no production task/offer/order/profile was changed during diagnosis.

### Corrective patch — pending release
- Branch: `fix/rider-offer-expiry-constraint-2026-12-07`.
- Adds migration `20261207112844_flame_chick_rider_offer_expiry_60_seconds_alignment.sql`. It reads the current function definition, requires exactly two three-minute expiry expressions (or exactly two already-correct 60-second expressions on a fresh database), replaces only those two strings, and fails closed on any unexpected function shape.
- The migration does not relax or replace `delivery_task_offers_deadline_check`, alter tables, or touch any existing delivery data.
- Adds a regression test to `tests/rider-web-push.test.mjs` confirming the canonical 60-second intent and guarded two-expression replacement.
- CI / PR / Production migration status: pending. Do not mark resolved until the migration is reviewed, the Rider Reliability Checks pass, the migration is applied to Production, and the resulting live function is confirmed to contain exactly two 60-second expiry expressions and retain its 10-minute heartbeat check.
- No Supabase Logs Explorer, log-query API or log-ingestion surface was used. No orders, payments, offers, assignments, tasks, Rider profiles or notification outbox rows were mutated in diagnosis.


## RIDER OFFER EXPIRY CONSTRAINT CORRECTION — PRODUCTION APPLIED — 2026-12-07

### Root cause and source change
- PR #50, "Fix Rider offer expiry constraint mismatch", merged into `cloudflare/rider-production` as merge commit `a884b995b8843c7058054e67a329d018b7bbf18b`.
- Targeted Rider Reliability Checks run `47810661607` passed on PR head `69867a8749719a49c21f3007f516ee4be40f03d3`.
- The Production constraint `delivery_task_offers_deadline_check` requires `expires_at = offered_at + interval '1 minute'`, but the live `public.flame_chick_manage_delivery(jsonb)` function contained two `v_now + interval '3 minutes'` expressions. This caused assignment offer insertion to fail and the transaction to roll back.
- The merged guarded migration `20261207112844_flame_chick_rider_offer_expiry_60_seconds_alignment.sql` changes only those two expressions to 60 seconds. It leaves the constraint, the ten-minute Rider heartbeat rule, grants, tables and data unchanged.

### Production application and verification
- Applied successfully to Supabase Production project `adkrxfnawdiljhjaavnj` on 2026-12-07 using the Supabase migration tool. Supabase assigned remote migration version `20261207124421` (the version differs from the source filename timestamp).
- Independent read-only verification after application: three-minute expression count **0**; 60-second expression count **2**; ten-minute heartbeat check **present**; deadline constraint still exactly one minute.
- Remote migration history now records `20261207124421_flame_chick_rider_offer_expiry_60_seconds_alignment`.
- The correction changes only the assignment RPC definition; it did not create/assign an offer, update a task/order/payment, change Rider profiles, or claim notification outbox rows.
- No Delivery API redeploy, POS Worker deployment, Rider Pages deployment, secrets change, or unrelated app changes were needed for this SQL function correction.

### Remaining live operational validation
- The database function/constraint mismatch is corrected and verified. A real assignment has intentionally **not** been submitted by this workflow because it would create a production offer/assignment and notify a Rider.
- After refreshing Rider and POS, retry assignment on one existing Ready delivery only when the operator is ready to send that real offer. Confirm the Rider receives the offer and can accept it within the 60-second offer window. Do not create a new test order.
- If the assignment still fails, capture the exact safe message from POS and continue with read-only source/metadata checks; do not access Supabase Logs or Log Ingestion.
- GitHub `main`, Website, Admin, existing QZ signer secrets and unrelated Cloudflare resources remain untouched.
