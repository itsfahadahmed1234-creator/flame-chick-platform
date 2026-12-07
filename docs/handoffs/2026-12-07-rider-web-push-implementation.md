# Rider Web Push implementation — 2026-12-07

## Status

- The user chose to retain the existing Rider website/PWA and implement browser Web Push only. An Android APK/native FCM is not part of this change.
- All source changes are on fix/rider-session-resume-reliability-2026-12-06.
- Pull request #48: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/48
- PR base: cloudflare/rider-production.
- PR is open and has not been merged or deployed.
- Latest functional source commit validated by CI: 27868a024ef6f09a6ee23c1ecf65382285c6ac2d. The subsequent commits updated only handoff documentation.
- GitHub Actions Rider Reliability Checks, run #34 (47782919852), passed on that functional source commit. It runs Deno 2.9.8 type-checking of the Delivery API and the Node.js 22 Rider invitation/session/Web Push regression tests.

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
- Uses row locks with SKIP LOCKED, bounded attempts, short in-request retries, and disables subscriptions that return HTTP 404/410 or fail authenticated decryption.
- Runs in the original Delivery API request's background lifetime via EdgeRuntime.waitUntil().

### Database migration (not applied)

New source file:
supabase/migrations/20261207082500_flame_chick_rider_web_push_v1.sql

- Grants only service_role the insert/update privileges needed for encrypted subscription upserts.
- Adds service-role-only SECURITY DEFINER RPCs for bounded outbox claiming and completion/retry.
- Public/anon/authenticated execution is revoked; only service_role can call the RPCs.
- Claims only current, unexpired, actionable offers. Historical/pending outbox records for expired or resolved offers are retired rather than shown to Riders.
- The production database currently has 15 older pending delivery-offer outbox rows from earlier operations. The claim migration filters them against current offer/task/order/Rider state and will not send stale alerts.
- This migration remains a reviewed source file only; it has not been applied.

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

## Release boundary and required sequence

Nothing has been activated in production. In particular:

- No Supabase migration applied or data written.
- No Edge Function deployed or configuration/secrets changed.
- No Cloudflare Pages settings or production deployment changed. Cloudflare's GitHub integration did attempt an automatic preview for the separate flame-chick-platform Worker; it reported Failed / Not deployed for commit 7681c0b8c8709bfdd0a5bef6a8a7c5d875aa84ce. No production deployment resulted.
- No main or POS release branch changes.
- No Supabase Logs Explorer or log-query APIs used.

After separate user approval, the release sequence should be:
1. Review and apply the new database migration.
2. Configure the three Edge Function secrets without exposing their values.
3. Deploy the updated existing flame-chick-delivery-api function.
4. Merge PR #48 into cloudflare/rider-production to publish the Rider UI through the existing Cloudflare Pages project.
5. Test on real Android Chrome and supported iOS/iPadOS Home Screen Rider installations using a controlled, approved offer. Verify opt-in, background receipt, click-through, server-side expiry and disable/sign-out behavior.

Until those steps are explicitly approved and performed, production push notifications remain unavailable and the existing live Rider site remains unchanged.
