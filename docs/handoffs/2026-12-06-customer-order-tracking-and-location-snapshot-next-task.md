# Customer Order Tracking + Checkout Location Snapshot — Next-Chat Handoff

**Date:** 2026-12-06 (Asia/Karachi)  
**Status:** Planning only. No application code, database, Edge Function, secret, Cloudflare setting, customer order, or production deployment was changed for this task.  
**Documentation branch:** `handoff/customer-order-tracking-location-2026-12-06`  
**Repository:** `itsfahadahmed1234-creator/flame-chick-platform`

## 1. User request and agreed direction

The next project task is to plan, inspect, then safely introduce two additive customer Website features:

1. **On-demand order status tracking.** After placing an order, a customer can press **Check Order Status** and retrieve the status of that specific order using an individual, unguessable tracking credential for that order. It must be read-only and must never allow order-number guessing or access to another customer's order.
2. **Optional one-time delivery-location snapshot.** During delivery checkout, the customer can explicitly press **Use My Current Location**, grant the browser permission, and attach one point-in-time location snapshot to the order. This is not continuous/live GPS tracking.

The user prefers a low-resource solution compatible with the existing Cloudflare Pages + Supabase Free setup. The intended direction is to reuse the existing order backend/Edge Function where the architecture supports it, make tracking requests only when the customer taps the button, and avoid Realtime, recurring polling, background tracking, paid map APIs, or additional infrastructure unless a demonstrated need justifies them.

The previous discussion estimated approximately **5–8 focused hours** for both features, subject to source/schema audit. One hour may be enough for an initial inspection or prototype, but is not a credible estimate for a production-safe implementation and validation.

## 2. Absolute project rules — read before doing anything

### Zero Supabase log access

The user has explicitly prohibited all Supabase log-query usage. This is an absolute instruction for every assistant, agent, branch and future chat:

- Do **not** run, test, sample, troubleshoot, or otherwise use any Supabase log query, including a tiny or filtered query.
- Do not open Supabase Logs Explorer, use `query_logs`, log-query APIs, CLI, connectors, dashboards, SDKs, or another indirect interface to retrieve or inspect logs.
- Do **not** inspect or modify Log Ingestion, log drains, retention, routing or logging configuration.
- Do not generate Production traffic to create logs.
- Use source inspection, migrations, static tests, local/disposable tests and safe browser-visible error information instead.
- Only the user can explicitly change this prohibition.

### Production safety and continuity

- **Do not modify `main`.** This handoff is on its own documentation branch. Do not merge it to `main` or push feature changes to `main`.
- Modify the existing apps; do not rebuild or replace them.
- Do not push source changes directly to a production-watched branch. First inspect branch protections, Cloudflare Pages/Workers build triggers and path filters. Use a dedicated feature branch and reviewable PRs.
- No Production Supabase schema/data/RLS/function/secret changes, Edge Function deployment, Cloudflare production settings change, release, alias change or domain change without the user's explicit approval for that action.
- No Vercel deployment, upgrade or quota workaround. Cloudflare is the active hosting path.
- Keep the existing Supabase Free plan. Do not add a paid service, subscription, API or map provider.
- There is no separate Production-like Supabase staging project. Prefer the repository's disposable local Supabase/CI fixtures and mocked browser/API tests.
- Never put a service-role key, Supabase secret key, signing secret or other server credential in browser code, Git, test output or chat. Browser code may use only the existing project URL and publishable key.
- Keep customer, order, staff and rider data out of Git and test fixtures unless synthetic.
- No real Production test orders, payments, delivery assignments or rider task mutations during QA unless the user separately authorizes a specific rehearsal.
- Preserve existing POS, Admin, Rider and Website workflows. Keep scope narrow and document every shared dependency before modifying it.

## 3. Important existing architecture and token distinction

The older Website handoffs document an existing signed **checkout quote token**:

- It is an HMAC-SHA-256 credential with a short three-minute lifetime.
- It binds the pre-order quote to the canonical cart, prices, branch, fulfilment and delivery fee.
- The Order API revalidates the quote and current authoritative database state before committing an order.
- The browser keeps quote/checkout data in page memory and uses a random checkout request UUID for idempotent retry.

**This checkout quote token is not an order-tracking token. Do not reuse it for tracking.** Its purpose, lifetime and security boundary are different. The existing quote and order-create flow must remain intact.

Read these historical design checkpoints before changing the Website/order backend:

- `docs/handoffs/2026-11-24-website-order-route-integration-v1.md`
- `docs/handoffs/2026-11-24-website-quote-token-v1.md`

The next chat must verify these contracts against the current deployed source and current schema; the older handoffs are architectural history, not proof that every old deployment prerequisite remains current.

## 4. Required first step: read-only architecture audit

Do not start by coding or creating a migration. First establish the current production baseline and inspect the following:

### Customer Website and order creation

- `apps/flame-chick-website`: checkout controller, order confirmation/success UI, tracking-related routes or state, API client, request/response shapes, CORS/origin guard and error handling.
- `supabase/functions/flame-chick-order-api`: current routes/actions, authentication/authorization, server-only secrets, idempotency, rate limiting, order creation and read operations.
- Current migrations and SQL/RPC definitions for order records, status history, delivery tasks and any existing tracking credential.
- Whether an existing order-specific token, public reference, signed status URL, or secure read-only lookup already exists. Reuse an appropriate existing implementation rather than creating duplicate fields or endpoints.

### POS, Admin and Rider read paths

- `apps/flame-chick-pos`: existing Online Orders status normalization and any safe delivery-location display patterns.
- `apps/flame-chick-admin`: authorized order detail and delivery-location read paths.
- `apps/flame-chick-rider` and `flame-chick-delivery-api`: assigned-order data contract and Rider authorization. A Rider must never see location data for an unassigned order.
- Identify the canonical existing status values and transition timestamps. Do not invent new statuses, modify the payment lifecycle, or infer payment from a delivery status.

### Deployment and branch safety

Before any write, re-check the current Cloudflare production deployment, production branch, source SHA, build path filters and open PRs for every affected app. A branch name or historical deployment ID in this note is a starting reference, not a substitute for a fresh check.

After the audit, report the architecture, what can be reused, exact proposed files/schema/API changes, deployment triggers, test strategy and risks to the user before implementing.

## 5. Feature A — on-demand customer order tracking

### Desired customer experience

- After a successful order, provide a clear **Check Order Status** action on the order confirmation view.
- On a deliberate customer click, request the status for that one order.
- Show a simple timeline using the **existing canonical order statuses and timestamps**. Confirm exact status labels from current code before presenting them.
- Provide a clear retry/error state when the network is unavailable. Do not interpret a network failure as an invalid order or a cancelled order.
- Do not add automatic refresh, polling, background requests or Realtime in the first version.

### Security requirements

- Each order must be linked to a cryptographically random, high-entropy, per-order tracking credential, unless the audit finds an existing equivalent that is safe to reuse.
- Prefer returning the raw credential only through the successful server-side order-creation response and storing only a cryptographic hash/digest server-side. Never store the raw credential in the order row.
- Decide how a customer can revisit the status after a page reload without leaking the credential through query strings, browser history, referrer headers, analytics, console output, or long-lived browser storage. Do not make this decision by casually putting a bearer token in a URL.
- The lookup must resolve exactly one order from the verified credential. An order ID or order number alone is not authorization.
- Return only the minimum customer-safe status fields (status and relevant status timestamps). Do not expose phone, full address, payment details, internal notes, staff/rider identifiers, other orders, or unrestricted order data.
- Keep direct anonymous table reads blocked. Do not weaken RLS or grant broad `anon` access. Any server-side lookup must be narrowly scoped and fail closed.
- Use the exact allowed Website origin for CORS. Validate input length/format and use consistent safe error responses for unknown, invalid, revoked or expired credentials.
- Consider abuse/rate limiting without changing the existing checkout order quotas or introducing expensive per-click multi-query work.
- The status route is strictly read-only: a tracking token must not place, update, cancel, pay, dispatch or otherwise mutate an order.
- Never expose or return the tracking credential itself from the status lookup response.

### Low-resource implementation preference

First assess whether the existing `flame-chick-order-api` can safely accept one narrowly scoped tracking lookup action. Reuse it if that keeps authorization and server dependencies coherent. Create a separate Edge Function only if isolation or the existing API structure makes that materially safer.

A customer click should normally cause one small request and receive one compact response. Do not attach a Realtime listener, run a timer, or repeatedly call the endpoint. Edge Function reuse does not, by itself, reduce invocation counts; request discipline does.

## 6. Feature B — optional one-time delivery-location snapshot

### Customer interaction

- Add a clearly labelled **Use My Current Location** action during **Delivery** checkout only.
- Request browser geolocation permission only after the customer explicitly presses the action. Use the HTTPS browser Geolocation API, preferably `getCurrentPosition`, not `watchPosition`.
- Capture latitude, longitude, reported accuracy in metres and capture timestamp.
- Display a simple confirmation that the location pin was captured, with an option to retry or remove it before order submission.
- Keep the customer's manually entered delivery address as the primary/fallback address. Denying permission, unsupported browsers, timeouts, poor accuracy or unavailable GPS must never prevent checkout.
- Do not request location on page load, track a customer continuously, or describe a one-time point as live tracking.

### Storage and access requirements

- Before selecting a column/table, inspect the current order/delivery schema and API contract. Prefer the smallest compatible addition; do not create duplicate location models if an appropriate secure field already exists.
- Only save the snapshot for a Delivery order and only when the customer has consented.
- Validate finite numeric coordinates and ranges (latitude -90..90; longitude -180..180); preserve accuracy and capture time so staff can judge precision and age.
- Treat coordinates as sensitive customer data. They must not be exposed through public catalogue APIs or included in the general anonymous order-tracking response.
- POS/Admin may display the snapshot only through their existing authorized staff paths. Rider access must remain limited to the currently assigned delivery task/order, enforced server-side.
- Add a simple map/directions link from the saved coordinates without requiring a paid Maps API or a new provider key. Label it **Location captured at order time**, not live location.
- Establish the minimum appropriate retention and deletion behavior for this location data before Production rollout. Do not silently retain precise coordinates indefinitely without considering the platform's existing data-retention rules.

## 7. Resource-saving design

Preferred first release:

- One explicit tracking lookup request when the customer taps **Check Order Status**.
- No automatic polling or Realtime subscription.
- No continuous geolocation and no GPS watch.
- No paid geocoding/routing/map SDK. Use an ordinary map link from coordinates.
- Small response payload; fetch status only, not full order/cart/customer objects.
- Reuse the existing secure Order API if feasible; avoid creating another function just to wrap an existing route.
- No extra database reads in checkout unless they are necessary to preserve server authority.
- Keep the existing website order validation, pricing, delivery-fee checks, idempotency and rate limits unchanged.

Do not quote current Free-plan limits from memory or change service tiers as part of this task. If a resource comparison becomes necessary, verify current published plan limits separately; do not inspect usage via logs.

## 8. Required tests and acceptance criteria

Use automated unit/contract tests, mocked browser tests and the existing disposable local Supabase test path where possible.

### Tracking test cases

- Successful order creates/returns a valid credential and persists only its hash/digest.
- Valid credential retrieves only that order's allowed status fields.
- Unknown, malformed, invalid, revoked and expired credentials fail safely.
- A credential for order A never returns order B, including when order IDs/numbers are supplied or manipulated.
- No endpoint or response can update order status or payment.
- CORS/origin restrictions and rate limiting are verified.
- No plaintext token appears in persisted records, query strings, console output, analytics or test snapshots.
- Repeated button clicks are safely controlled; an uncertain network response can be retried without creating or changing an order.
- Status changes shown by the UI match the existing canonical backend state.

### Location test cases

- Permission granted and valid coordinates produce one snapshot with accuracy/time.
- Permission denied, unsupported browser, timeout, unavailable location and poor accuracy all preserve manual checkout.
- Invalid/out-of-range coordinates are rejected server-side.
- No location is requested or stored for Takeaway/Dine-in.
- The customer can remove/decline the optional pin and still place an order.
- POS/Admin can access the location only through their existing authorized context.
- Rider can access it only for a currently assigned order/task.
- Public Website catalogue and customer tracking response do not disclose the location.
- No `watchPosition`, continuous/background tracking or recurring location request exists.

### Existing-system regression gate

All existing checkout/order tests must continue to pass, including server-authoritative prices and delivery charges, quote validation, order idempotency/replay, duplicate/rate-limit protections, existing status transitions, POS receipt of Website orders, Rider assignment rules, payment collection semantics and History behavior.

A Rider marking Delivered does **not** collect payment. Do not change payment lifecycle or make delivery status synonymous with paid/completed.

### Release gate

- Keep all development isolated from production-watched branches.
- Run all relevant existing CI checks plus new tests and inspect the exact diff.
- Present changed files, schema changes (if any), test evidence, deployment effects and rollback/recovery plan.
- Do not apply a Production migration, deploy an Edge Function, merge a production PR, or deploy a Cloudflare app until the user explicitly approves the relevant release step.
- No Production test orders/payments are part of ordinary verification.

## 9. Known environment map — re-verify at task start

These are the latest verified project references available when this handoff was written. Re-check live deployment and branch heads before making changes.

| Component | Known production location / branch | Notes |
|---|---|---|
| Customer Website | `https://flamechick.pages.dev/` · `work/website-reliability-phase1-review` | Latest Website source checkpoint known here: `6a2a8fe0b96ceebf6b281f599c5d012a4f49c652`. |
| Admin | `https://flamechickadmin.pages.dev/` · `cloudflare/admin-production` | Latest deployment recorded here: `0fd624c7-4c57-4f26-a33c-bb0eb0fa6b32`, from merge commit `2748a2b6530857dbfd00f29640210384c39bfe84`. |
| Rider | `https://flamechickrider.pages.dev/` · `cloudflare/rider-production` | Production source last recorded as `38a955ccb0c1009e5b203ed2c859963b4b85672d`. PR #48 on `fix/rider-session-resume-reliability-2026-12-06` was open/unmerged and is unrelated to this feature; verify its current state and do not merge/change it without approval. |
| POS | `https://flamechickpos.itsfahadahmed1234.workers.dev` | Verify the live Worker version, source commit and actual build branch before touching POS. The general source audit branch is `work/production-source-audit`; do not assume it is identical to the active Worker without checking. |
| Supabase | Project `adkrxfnawdiljhjaavnj`, Mumbai `ap-south-1`, Free plan | Production project. No separate staging project. Do not upgrade or use another restaurant/project's URL or credentials. |

Relevant recent UI/hosting notes include:

- `docs/handoffs/2026-12-05-deal-dialog-sticky-add-action.md`
- `docs/handoffs/2026-12-05-website-product-and-dialog-polish.md`
- `docs/handoffs/2026-12-05-admin-disposable-failed-image-uploads.md`
- `docs/handoffs/2026-12-06-rider-session-resume-reliability.md`

These handoffs may live on their respective app branches rather than `main`. Fetch them by the recorded branch/ref where required. Do not merge their unrelated code changes into this feature.

## 10. Exact starting instruction for the next chat

Continue the existing Flame Chick project; do not rebuild it. Read `PROJECT_HANDOFF.md` and this handoff first. Obey the absolute zero-Supabase-log-query and zero-Log-Ingestion prohibition. Verify current production branches, deployments and deployment triggers read-only. Then audit the existing Website order-create/confirmation path, Order API, quote-token design, order/status schema, POS/Admin/Rider read paths and existing permissions. Determine whether an appropriate order-tracking credential/lookup already exists. Do not reuse the checkout quote token. Present the verified architecture and a minimal, resource-conscious implementation proposal before editing. Implement only on isolated feature branches, preserve all existing order/payment/delivery behavior, use local/mocked tests, and do not mutate or deploy Production without explicit user approval.
