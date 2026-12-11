# Flame Chick POS — Dine-in offline-first correction handoff
**Date:** December 11, 2026  
**Read this document first when continuing POS Dine-in work in a new chat.**

## Current source and review status

- Repository: \`itsfahadahmed1234-creator/flame-chick-platform\`
- Work branch: \`fix/pos-dinein-table-amendments-2026-12-09\`
- Draft PR #61: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61
- Base: \`release/pos-rider-delivery-optimization-2026-11-28\`
- Latest verified POS implementation/test source head: \`f28ed6693fdb56878f694d3e5fcf4264ee4275d7\`
- PR #61 remains Draft/open/unmerged. Do not merge, promote, or change \`main\` / release branches without the user's explicit approval.

This update is confined to the POS app, its POS regression tests, and handoff documents. No Website, Admin, or Rider files were changed. No new Supabase migration, Edge Function deployment, hosted database mutation, Production order/payment/test write, Cloudflare upload, live Worker deployment, or traffic change was performed by this correction.

## Mandatory project restrictions

1. **Never query or open Supabase Logs, Logs Explorer, Log Query, or Log Ingestion.** This restriction is absolute. GitHub Actions workflow logs are distinct and may be used.
2. Work only on the current POS feature branch and PR #61 unless the user explicitly directs otherwise. No changes to \`main\`, release, Website, Admin, or Rider.
3. No Vercel deployment attempts. Do not use paid upgrades, new staging Supabase, or guessed Production seed/test records.
4. The POS review alias uses the same live Production Supabase backend. Saving a review test order, adding an item, collecting payment, or closing a table changes Production. Do not perform those writes without explicit approval.
5. Do not blindly retry or delete an existing Needs Review row, replace its order, recollect payment, or release its table. Verify exact server order/payment state first through an authorized read-only Order API path.
6. Keep the current design **single POS terminal**. Do not add multi-device leases, registration, table ownership, or collision-control infrastructure.
7. Keep the current working production POS intact. The reported live POS is Cloudflare Worker \`flamechickpos\`, version 28 at 100% traffic. The review alias previously held version 39; version 39 does **not** contain this latest offline-first correction.
8. The long-term Electron + local database direction remains deferred until this browser POS Dine-in lifecycle is stable.

## Product rules — do not reinterpret

### Save Table
- Cashier chooses a table and saves its current cart.
- The order and sync outbox must be committed locally first and atomically.
- Online sync is background work; offline remains a durable local pending order.
- The check stays **Open and Unpaid** and that table stays occupied on this POS.
- Reopening later restores the same check, order identity, table, and all saved items.

### Repeated additions
- Cashier may reopen, add items, and Save Table repeatedly.
- Keep the same order ID and same table.
- Previously accepted item lines remain immutable. Only additions/increased quantities become append-only database revisions.
- **Do not send later revisions/additions to the kitchen. Do not print or dispatch a follow-up ticket/KOT.** Save Table only persists and synchronizes the changed check. The initial order's original kitchen workflow remains unchanged.
- Stable append request UUIDs and local/server revision sequence must be reused on retries. A lost HTTP response must not duplicate order lines.

### Take Payment & Close Table
- This is the separate final action. It collects the full amount for all saved items and additions.
- Persist a stable payment request ID and local Paid/Completed state before releasing this POS's table.
- Online confirmation must match the exact order identity, final revision, payment request ID, full amount/method, Completed status, Paid state, and zero balance.
- Offline completion must show \`PAID LOCALLY · SYNC PENDING\`; keep the payment request and all unsynced additions durable until exact Production acknowledgement.
- Payment is the last operation after all queued add-on revisions. Keep order-level operations serialized.

### Scope kept unchanged
- Online Delivery payment lifecycle is unchanged: payment remains a cashier action after Rider delivery confirmation. Do not add offline Delivery payment shortcuts.
- This is one POS terminal. Do not build multi-device sync/locking now.

## What this correction changed

### 1. Offline table selection
File: \`apps/flame-chick-pos/index.html\`

- On this single POS, a locally unoccupied table is selectable while offline or while the Production snapshot is stale/unavailable.
- Locally known open Dine-in checks remain occupied and cannot be selected as an empty table.
- The last saved Production table snapshot is still hydrated and retained; a fetch failure is not treated as an empty live branch.
- A locally paid/closed check may release its table on this POS only after the local order + outbox transaction succeeds.
- The table board describes the mode as single-POS offline availability. During table moves, the current table and tables with open checks remain disabled.

### 2. Pending and interrupted outbox recovery
Files: \`apps/flame-chick-pos/index.html\`, \`apps/flame-chick-pos/sync-coordinator.js\`

A shared retry policy now drives candidate selection and retry scheduling:

- Fresh \`pending\` records are due immediately, including rows with **zero recorded attempts**.
- \`failed\` rows respect their stored \`nextSyncAt\`.
- Interrupted \`syncing\` rows become eligible after a 180-second stale-attempt window; they are not replayed immediately while the prior request may still be in flight.
- \`needs_review\`, completed/cancelled, and already-synced rows are excluded from automatic retries.
- Retry resumes on normal startup/reconnect and after a visible-tab/focus/pageshow return, following staff-session resume.
- When the verified V3 catalog becomes available after refresh, queued POS orders resume without requiring the cashier to find and click each row.
- A same-table order blocked behind an earlier offline-paid close receives a retry time rather than spinning continuously.
- The durable attempt count increments before an actual POST and is not incremented a second time when that same POST fails.

### 3. Regression tests
File: \`tests/pos-dinein-completion.test.mjs\`

- Tests the single-POS offline table selector and preservation of known occupied checks.
- Tests pending-zero-attempt, failed-backoff, and stale-sync retry timing.
- Tests Save Table's local order/outbox persistence and Open/Unpaid state.
- Tests that the Save Table/add-on path contains no kitchen dispatch or printing function calls.
- Tests the actual migration's append branch and the distinction between append-only insertion and the separate replace branch.

The existing append queue, server-side V3 pricing, immutable order identity, full-cart reconciliation, exact acknowledgement, and idempotent payment mechanisms from PR #61 remain in place. This correction did not alter the database migration or the Order API.

## Validation — latest source head

The following checks were confirmed against implementation/test head \`f28ed6693fdb56878f694d3e5fcf4264ee4275d7\`:

| Workflow | Run | Result |
|---|---:|---|
| Push — POS Session and Dine-in Promotion | [48840566230](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48840566230) | **Passed** — regression suites 90/90, 44/44 and 61/61; allowlisted build; Wrangler dry-run |
| PR — POS Session and Dine-in Promotion | [48840579867](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48840579867) | **Passed** — same regression/build/dry-run stages |
| PR — POS Arrival Chime and Compact Inbox Status | [48840579930](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48840579930) | **Passed** — regression/build/dry-run |
| PR — POS Offline History Reconciliation | [48840579861](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48840579861) | **Passed** |
| PR — Dine-in Revision and Payment Recovery on disposable local Supabase | [48840579851](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48840579851) | **Passed** — disposable local Supabase startup without log services, full migration apply, Dine-in revision/payment/idempotent replay/table-release SQL tests, and clean shutdown |

The disposable database workflow explicitly starts local Supabase without log services. It is not the user's hosted Production project. Do not access any logs.

**Validation is now complete:** run `48840579851` completed successfully after this table was first written. All five workflows listed above are green on source/test head `f28ed6693fdb56878f694d3e5fcf4264ee4275d7`.

Earlier test runs failed because of newly added test matcher assumptions and a pre-initialization test-harness guard; these were corrected. The latest source-head push and PR promotion runs pass. The latest review-only upload workflow failed before build/upload on an earlier source head because its regression tests failed, so it did **not** upload a new Worker version.

## Existing unresolved user-reported Production/local queue issues

These are not automatically cleared by the correction:

1. A Table 2 attempt surfaced \`POS_ORDER_REVISION_CONFLICT\` / **“This revision was already used with different order details.”** It is different from the table-ID/table-label snapshot mismatch. The exact Production order/payment state was not read in this implementation. Do not blindly retry, issue a replacement order, collect again, or close/release until exact identity and payment state have been verified.
2. A previous local queue row was observed for Table 4: \`LOCAL-20261211155231-afa9110a\`, Rs. 1,797, \`pending\`, zero attempts. The new retry policy should resume eligible pending rows once this source is hosted and the staff session and V3 catalog are available. Check its current local queue status before assuming it still exists.
3. The prior Manager/Admin/Owner **Reconcile table snapshot** action is only for the exact *initial-create table ID + table label* mismatch and is local-only. It is not a fix for a revision-content conflict. Do not use it for Table 2's revision conflict.

## Hosting and user testing status

- Live POS: \`https://flamechickpos\` Worker, version 28 at 100% traffic, per the last verified handoff. No live Worker traffic change.
- Review URL: https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev
- Last confirmed review Worker before this correction: version 39. It is stale relative to source head \`f28ed66\`; do not treat it as containing these fixes.
- No version-only upload was completed for this correction. The automatic review workflow stopped at regression failure on the previous source head. No Cloudflare upload or traffic change occurred in this correction.
- CI Wrangler dry-runs do not deploy or change Cloudflare traffic.
- The review alias points at live Production Supabase. Do not use it to create/save/add/pay/close test orders without explicit user approval.

## New-chat starting checklist

1. Read this file first, then the detailed chronological handoff: [2026-12-09 POS Table 7 / Dine-in append handoff](2026-12-09-pos-table-seven-exact-check-and-dinein-addons.md), and the latest dated POS entry at the end of \`PROJECT_HANDOFF.md\`.
2. Verify PR #61 branch head and check whether run \`48840579851\` completed. If not, inspect only that GitHub Actions workflow/job; do not access Supabase logs.
3. Review the diff for \`index.html\`, \`sync-coordinator.js\`, and \`pos-dinein-completion.test.mjs\`. Do not refactor unrelated POS/Website/Admin/Rider features.
4. Before any preview upload, determine whether the user wants a version-only review build. Never route traffic to it. Do not use the live review backend for test writes.
5. Rehearse the complete lifecycle with a safe approved test approach: online first save; offline save; reopen; repeated online/offline additions; reconnect auto-sync; then one final full payment and close. Confirm no addon ticket/KOT prints, same order ID/table, correct totals, no duplicated lines/payment, and exact Production acknowledgement.
6. Do not merge PR #61 or promote the live Worker without the user's explicit approval.

**Absolute reminder: zero Supabase Log Query / Logs Explorer / Log Ingestion access.**
