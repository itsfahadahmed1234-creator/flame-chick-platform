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

