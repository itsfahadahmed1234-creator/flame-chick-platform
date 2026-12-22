# POS Table 7 check verification and Dine-in add-on orders — 2026-12-09

## Status

**Draft PR #61**: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61  
**Work branch**: `fix/pos-dinein-table-amendments-2026-12-09`  
**Latest POS implementation/test source head**: `13eab79ad5105913432b24a0ea8a86bcd6b5c826`  
**Target branch**: `release/pos-rider-delivery-optimization-2026-11-28`  
**Target base SHA at PR creation**: `690694b0853a74c505f917082060874f25997b68`

The draft PR is a review gate only. It has **not** been merged. The release branch, GitHub main, live POS Worker and hosted Supabase database have not been changed by this work. No Production order, payment, table, staff, delivery area or other business data was written.

The latest user-provided handoff reports POS Worker v28 at 100% traffic after PR #58. This feature has not been deployed to that Worker.

## User-reported issues and intended behavior

1. Some Dine-in checks fail at Take Payment & Close with:  
   `Could not verify the current Production check. Nothing was changed; reconnect and retry payment.`  
   Table 7 is the reported example.
2. After a table is saved, an authorised POS role must be able to reopen it, add more items while the customer is dining, then either save the updated table and leave it open or take payment and close it.

## Implementation in the isolated branch

### Exact Production check verification

- `fetchServerOrderById()` reads one order by the immutable server order UUID instead of searching only the newest paginated POS History rows.
- The Order API applies the authenticated staff user's branch and POS-source filters to that exact lookup.
- The Tables view has a separate `open_dinein` board covering active Dine-in states including Served; it does not use the first History page as the source of table occupancy.
- Before opening or closing a server-linked check, POS verifies the exact order ID, local sync identity, Dine-in fulfilment, table reference, server revision and unpaid/active state.
- Missing, mismatched, paid or locked checks fail closed: no payment is submitted and no table is released.

### Reopen checks across POS terminals

- The Tables view can open an active check created on another POS terminal.
- It reconstructs saved product lines, product modifiers, deal variants and deal component groups from the authoritative order rows.
- It refuses to hydrate if the returned order lacks its local sync identity, revision, catalog publication/version, full item rows or if the saved catalog publication does not match the current V3 publication.
- If the remote revision has changed, existing local edits or queued payment/add-on work are preserved; POS does not silently overwrite unsynchronized local state.

### Append-only Dine-in amendments

- For an existing server-linked check, saved kitchen lines cannot be removed, changed or decreased in quantity. The cashier can increase an existing quantity or append new menu items.
- POS computes a delta containing only the additional quantities/lines and keeps the original saved cart as the full final order.
- The Order API independently validates both the delta and the full final cart against the currently published V3 catalog and authenticated staff role. Client-provided prices are not trusted.
- The database RPC checks the active unpaid Dine-in state, base server revision, next revision, table/customer/notes/catalog identity and full-total reconciliation under the order row lock.
- The database inserts only the delta item rows at the next line numbers. Existing order-item, modifier and component rows remain intact.
- The addition writes an `pos_dine_in_items_added` history event with the amendment request UUID and revision metadata.
- The check remains in its current kitchen/served status after adding items.

### Save Table and Take Payment & Close

- Save Table queues the append-only delta and leaves the Dine-in check active and unpaid.
- Take Payment & Close can submit the append and the full-balance payment in one RPC transaction. The database computes the outstanding balance from the newly updated total and records the payment against that balance.
- The table closes only when Production acknowledges the completed/paid order and zero balance.
- Amendment retries use the same revision and content fingerprint; payment retries use the same immutable payment request ID. An exact retry, including one resumed by another authorised cashier/manager, must not duplicate order lines, payment ledger rows or audit events.
- Paid/partially paid, completed, cancelled, rejected, returned or otherwise locked checks cannot receive further items.

## Security boundaries preserved

- Existing staff authentication and role authorization remain server-enforced. POS roles are owner, admin, manager and cashier; Rider is not permitted to sync or amend a POS check.
- Branch scope and server order UUID are required for exact order retrieval.
- V3 publication identity and server-side V3 pricing remain mandatory.
- The append migration preflights the existing service-role-only SECURITY DEFINER RPC, owner, empty search path and execute grants. It refuses unexpected RPC definitions or privilege state.
- Ordinary non-append POS edits retain the later delivery-payment preference and Free Delivery waiver fields introduced by the existing migrations.
- QZ signing, Worker secret bindings, Website, Admin, Rider, catalog publication and Storage configuration were not changed.

## Validation completed

All validation below ran on the isolated work branch. The database suite uses a disposable local Supabase instance; the workflow explicitly excludes log services and does not query or access Supabase logs.

| Validation | Result | GitHub Actions run |
|---|---|---|
| Disposable local Supabase: full migration history including the new append migration | Passed | [48284869675](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48284869675) |
| Disposable SQL behavior: revision replacement before kitchen, Served table append, original-line preservation, stale revision, save-then-pay, atomic append-and-pay, cross-staff retry and no duplicate rows | Passed | [48284869675](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48284869675) |
| Order API Deno type-check | Passed | [48284988619](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48284988619) |
| Order API mocked tests: existing POS sync, append/full-cart V3 pricing, atomic payment payload, exact Table 7 order lookup, branch-scoped active Dine-in board and existing Website/Delivery routes | Passed | [48284988619](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48284988619) |
| Full POS/cloudflare test suite, including POS Dine-in source regressions | Passed | [48284632734](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48284632734) |
| Allowlisted Cloudflare asset build | Passed | [48284632734](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48284632734) |
| Wrangler production Worker bundle dry-run | Passed; no deployment | [48284632734](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48284632734) |

## Remaining acceptance before merge/deployment

An authorised user still needs to browser-accept the behavior using the real POS UI against a reviewed build:

1. Open Table 7 and confirm the existing unpaid Production check is found by its exact server ID; verify the preflight does not depend on whether the order is among the newest History rows.
2. Open a saved table, add a new item, choose Save Table, reopen it and confirm both the original and additional items remain with the updated total.
3. Open a saved table, add an item and choose Take Payment & Close; confirm the full updated balance is collected once, Production shows Paid/Completed and the table is released only after acknowledgement.
4. Repeat on a check opened from another POS terminal and with more than one authorised POS role.
5. Confirm a partially paid or terminal check is locked and that printer failure does not reverse a successfully confirmed payment.

Do not create synthetic Production orders/payments for these checks. Use a genuine authorised operational test only with the user's approval. Do not merge or deploy without explicit approval.

## Absolute log restriction

The Supabase log query quota was exceeded. Do not use Supabase Logs Explorer, Supabase log queries, `supabase_logs`, log-ingestion inspection or any other Supabase log retrieval path. Continue with repository source, migrations, disposable local tests, focused API mocks and safe read-only checks. GitHub Actions workflow logs are separate from Supabase logs.

## Next continuation

Start from Draft PR #61 and branch `fix/pos-dinein-table-amendments-2026-12-09`. Review the nine-file diff and PR checks, complete the authorised browser acceptance, then wait for explicit approval before merging to `release/pos-rider-delivery-optimization-2026-11-28`. The existing isolated POS release workflow remains the only deployment route; do not deploy the candidate directly.


## Cloudflare PR status check note — 2026-12-09

The PR head `f6fa8ef7d366ff2a487e66b7661b0afadb57a259` has all four project-owned GitHub Actions checks green (local database regression, Order API/offline-history regression, POS promotion/build/dry-run, and POS arrival/layout checks). The additional Cloudflare check **Workers Builds: flame-chick-platform** is red for a separate preview configuration issue.

Read-only Cloudflare build metadata for build `7bee4131-f84b-4a05-8669-141b3729532d` confirms:
- It was triggered by a push to `fix/pos-dinein-table-amendments-2026-12-09`, commit `f6fa8ef7d366ff2a487e66b7661b0afadb57a259`.
- The configured deploy command is `npx wrangler preview`.
- Wrangler stopped because the current `flame-chick-platform` configuration has no `previews` block. No preview URL/artifact was created.
- The latest deployment list for the `flame-chick-platform` Worker still contains only its two existing dashboard-template deployments from 2026-11-27. No new Worker deployment was created by this failed preview build.

This is not one of the POS CI/dry-run gates and does not indicate a failed POS source test. The preview trigger and Wrangler configuration were deliberately left unchanged: adding `previews: {}` would enable a new preview environment, which should be reviewed separately for resource/binding isolation before enabling. Do not confuse this separate `flame-chick-platform` Worker build check with deployment of the live `flamechickpos` POS Worker. No production Worker traffic was changed by this failed preview command.


---

# December 10, 2026 — Local-first Dine-in payment, table release and half-synced recovery

This section supersedes the earlier Dine-in-only statement that a table must remain occupied locally until Production acknowledges payment. The revised requirement is **local table release immediately after the cashier explicitly confirms that payment was collected**, with the order and payment retained durably for later synchronization.

## Required cashier behavior

1. A saved Dine-in check can be reopened from Tables when the terminal has a previously verified, active, unpaid Production check cached locally and the request fails because of a temporary connectivity error. Authorization errors, stale revisions, paid/terminal status, incomplete identity, and other business errors remain fail-closed.
2. While disconnected, the authorized cashier can add new items or increase quantities, then choose Save Table. The additions remain in this device's IndexedDB queue. Existing kitchen-sent lines cannot be silently deleted or changed.
3. After the customer pays, the cashier explicitly confirms **Confirm Payment & Close Table**. POS creates one stable payment request ID, amount and method; atomically writes the locally Completed/Paid check and its sync-queue record in one IndexedDB transaction; then releases the table on this POS immediately. The receipt says **PAID LOCALLY · SYNC PENDING** until Production confirms it.
4. Printer failure or an unavailable network must not undo the local payment record or re-occupy the table on this POS.
5. When connectivity returns, the order, queued item additions, and payment synchronize. Production remains the authority for central payment/history state. The local sync-pending flag is cleared only after an exact response confirms completed, paid, the expected amount/method, and zero balance due.

## Offline revision and retry design

- Additional table saves are immutable, ordered append operations. Each carries its own request UUID, base Production revision, next local revision, appended item delta and full final-order snapshot. Each operation is acknowledged before the next is sent.
- The payment is attached only to the final queued append. If the add-on had already been acknowledged before payment, POS safely replays the exact last accepted append revision with the same stable request identity and the payment request. The existing database request-hash and payment idempotency rules prevent duplicate line inserts or duplicate payment-ledger entries.
- A locally closed table blocks synchronization of a newer local order for the same table until its earlier order/payment sync has been resolved. This prevents a reused table's new check reaching Production before the previous offline-paid check.
- Before an initial Dine-in create request, POS stores an immutable initial sync snapshot locally. If the server accepted the create but the response was lost, reconnection performs an exact branch-scoped lookup by the POS local order UUID (local_order_id) and verifies the original V3 payload, table/customer/catalog identity and revision. Only safe additive differences become a new append. Missing snapshots, changed identity, non-additive differences, revision mismatch or terminal/partial-payment conflicts preserve the local data and require Manager review; the system does not silently create a second order or overwrite Production.
- API recovery lookup requires an authenticated staff session and retains the existing branch scope and source=pos filter.

## Table visibility and other terminals

- On the terminal holding the locally paid order, the order is locally Completed/Paid and excluded from its local open-table list. When the still-open Production row is returned, its matching local UUID/server order identity causes that terminal to suppress the old remote occupancy. The table is therefore available immediately on that terminal.
- A different terminal has no matching local closed record. It continues to display the Production check as occupied until the database receives the payment and closure. This is intentional: disconnected terminals cannot share state they have not synchronized.
- If another terminal changed, paid or closed the check during the outage, revision/payment guards reject unsafe replay. Local queue and payment data remain present in needs_review; no silent overwrite or second payment is allowed.

## Online Delivery is unchanged

The offline-local-paid-and-release behavior is restricted to POS Dine-in. Online Delivery still follows the existing path: online order enters POS, cashier dispatches the rider, rider marks Delivered, cashier records the actual payment and method, then Production confirms payment and completes the order. No offline auto-payment, table release, or payment shortcut was added to Delivery.

## Storage and outage limitations

The offline queue is durable in this browser's IndexedDB, not shared automatically between terminals. Another terminal does not receive these changes until Production syncs. Clearing browser/site data, loss of the device, or storage corruption before synchronization can destroy unsent local records; keep the POS browser/device intact while sync is pending. A network outage cannot make cross-terminal changes conflict-free; the explicit policy is safe rejection plus reconciliation, not last-write-wins.

## Validation on the isolated feature branch

The following four project-owned GitHub Actions checks passed on runtime commit 4d238ae315de7ce09e8d03b36e0263750722d7cd:

| Validation | Result |
|---|---|
| POS arrival chime/layout regression | Passed — [run 48482761461](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48482761461) |
| POS offline history reconciliation regression | Passed — [run 48482761456](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48482761456) |
| POS session/Dine-in promotion checks | Passed — [run 48482761486](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48482761486) |
| Disposable local Supabase Dine-in revision/payment recovery suite | Passed — [run 48482761521](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48482761521) |

The local database workflow starts a disposable local Supabase test stack and excludes log services. These are repository-owned tests, not writes to the hosted Production project. The latest follow-up commit adds table-board and Delivery-boundary assertions; its own checks must also be confirmed green before merge. The separate Cloudflare Workers Builds check for flame-chick-platform remains an unrelated configuration failure: it invokes npx wrangler preview without a previews block and fails before a preview URL/artifact or deployment is created. Do not enable previews without a separate binding/resource-isolation review.

## Remaining acceptance before merge/deployment

An authorized operator must browser-test the actual POS UI before this change is treated as Production-ready. Do not create synthetic Production orders/payments without approval.

1. Open the existing Table 7 check and confirm exact Production identity/revision lookup.
2. On a saved check, go offline, add items in more than one Save Table operation, refresh/reopen on the same browser, and verify all original/additional lines remain.
3. While still offline, collect payment and confirm Close Table. Verify local Paid status, receipt text, immediate table availability on this POS, and that printer failure cannot reverse it.
4. Start a new local check on the just-released table. Verify it can be used on this POS but is queued behind the prior offline-paid check.
5. Reconnect and verify the original check, all additions, payment method/amount, ledger and History synchronize exactly once; then verify the new check syncs in order.
6. On a separate POS terminal, verify the old table remains occupied until Production sync completes. Verify partial-paid/terminal checks and any remote revision conflicts are rejected without losing local recovery data.
7. Test the half-synced initial-create case by safely interrupting connectivity during an authorized test save; reconnection must recover by local UUID instead of creating a duplicate order.

No hosted Supabase migration, Production order/payment mutation, POS Worker deployment, main-branch change, QZ secret change, or merge was performed for this continuation. PR #61 remains Draft and unmerged.

## Absolute Supabase log restriction

The Supabase log query quota was exceeded. Do not query Supabase logs, Logs Explorer, supabase_logs, log-ingestion usage or any other Supabase log retrieval surface. GitHub Actions output and disposable local tests are permitted and have been used instead.


## December 10, 2026 — Isolated Cloudflare Dine-in review build published

- Corrected the POS-only review-version workflow after its first upload attempt failed because the GitHub Actions YAML contained escaped variable expressions. The workflow now passes `${{ secrets.CLOUDFLARE_API_TOKEN }}` normally and uses normal shell expansion for the token check, commit SHA and step summary.
- Workflow-only correction commit: `32cec33f837f2cff99cd5897d40ff4571d967d87`. It changed only `.github/workflows/deploy-flame-chick-pos-review-version.yml`; no POS runtime source, other app, release branch or main branch was changed by this correction.
- The corrected POS review job completed its POS regression suite, allowlisted asset build and Wrangler dry-run, then successfully uploaded **Worker version 29** to the existing `flamechickpos` Worker with preview alias `dinein-review`.
- **Review URL:** https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev
- Cloudflare read-only version metadata: version ID `601b7644-b374-4ace-87a1-b351368fd22f`, version number `29`, created `2026-12-10T07:41:46.829429Z`, `has_preview=true`, alias `dinein-review`, source message includes commit `32cec33f837f2cff99cd5897d40ff4571d967d87`.
- **Live POS traffic was not changed.** The existing deployment remains 100% on Worker version 28 (`955d7b9d-9cbd-4e97-8045-9062771930ef`); no deployment was created for version 29.
- Version settings retain the existing `ASSETS` binding and `QZ_SIGNING_PRIVATE_KEY` secret binding, compatibility date `2026-11-27`, and usage model `standard`. Only the secret binding's presence/type was verified. Its value was never read, exposed, replaced or regenerated.
- The review version uses the existing live Production Supabase backend resources. Treat the URL as code-isolated review, **not** a test database. Do not create test orders, payments, table changes or other Production data during review without separate explicit approval.
- PR #61 remains Draft/open/unmerged and targets `release/pos-rider-delivery-optimization-2026-11-28`. GitHub `main`, the release branch, Website, Admin, Rider and hosted Supabase schema/data remain unchanged.

- **Preview hostname enabled:** Cloudflare's Worker subdomain setting now reads `enabled=true` and `previews_enabled=true`. The existing primary `workers.dev` route was already enabled and remains enabled; this change only permits the version/alias preview URLs. Cloudflare documentation confirms aliased preview URLs use `<ALIAS>-<WORKER_NAME>.<SUBDOMAIN>.workers.dev`. The configured review hostname is therefore `https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev`. The separate live deployment routing remains 100% on version 28.

- The public hostname could not be fetched from this execution environment because external DNS resolution was unavailable. Publication, preview availability, alias metadata and the unchanged live deployment were verified through Cloudflare's authenticated read-only API; browser reachability should be confirmed by opening the review URL.
- The Supabase log-query/Logs Explorer restriction remains absolute and was respected. No Supabase logs or Log Ingestion were accessed.

### Next browser review

Open the review URL above and sign in using an authorised POS account. Restrict the first review to page loading, Tables visibility, saved-check reopening/read-only inspection and UI state. The review Worker shares Production backend resources; do not save amendments, collect payments, close tables, create checks or otherwise write Production records until separately authorised. Do not merge PR #61 or change live traffic until browser acceptance and explicit approval.

## 2026-12-10 follow-up — Dine-in table hydration and original POS placement time

- Corrected remote-revision hydration to pass the selected table object (t) into openRemoteDineInCheck; this branch previously referenced an undefined table variable.
- Preserved HTTP 401 status/code from the Order API and added clear fail-closed messages for session, permission, missing order, revision conflict and service failures. Temporary network fallback remains limited to the existing safe cached-check predicate.
- POS Dine-in sync carries the immutable local creation time as pos_created_at. The trusted API validates it, and the existing protected sync RPC migration uses it only for orders.placed_at on initial insert. orders.created_at and orders.updated_at remain server timestamps; later revisions/retries do not overwrite original placed_at.
- Added POS UI, Order API and disposable SQL regression assertions for the table argument, error classification, timestamp validation and delayed-sync timestamp preservation.
- This work is isolated to fix/pos-dinein-table-amendments-2026-12-09 / Draft PR #61. The migration remains unapplied and the Edge Function remains undeployed. No Production Supabase schema/data, live Worker traffic, main/release branch, Website, Admin or Rider was changed.
- The review Worker continues to share Production backend resources. Do not create/amend orders, close tables or collect payment through its review URL.
- Re-run all project-owned workflows on the follow-up head. Browser acceptance and explicit approval remain prerequisites before any Production migration, Edge Function deployment, merge or live traffic change.


## 2026-12-10 follow-up — approved Production backend deployment

- Applied migration file `supabase/migrations/20261209100000_flame_chick_pos_dinein_append_v1.sql` to Supabase Production project `adkrxfnawdiljhjaavnj`. Supabase recorded the migration ledger entry as version `20261210103056`, name `flame_chick_pos_dinein_append_v1`.
- Post-apply database verification passed: append mode is installed, the `pos_dine_in_items_added` audit event is installed, initial Dine-in `placed_at` uses the validated POS creation time, and `flame_chick_sync_pos_order(jsonb)` remains owned by postgres with an empty search path and EXECUTE limited to `service_role`.
- Deployed `flame-chick-order-api` from PR #61 head `ffac5e43b6c562d8afd16b62670e20818ed65794`. Production reports version **22**, status ACTIVE, and `verify_jwt=false` unchanged. All five deployed files (index plus the four local modules) match the branch source byte-for-byte; no new environment variables or secrets were introduced.
- Read-only route compatibility checks confirmed the POS requests the `open_dinein` board with `source=pos` and `fulfillment_type=dine_in`, matching the Edge Function filters. Exact local-order lookup, append fields and `pos_created_at` are present in the deployed API source.
- Four project-owned PR workflows are green on the deployed source head, including the disposable local Supabase regression suite. No production order, payment, table amendment or customer-data write was created by this deployment.
- The Cloudflare review alias remains `https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev`; it remains a review-only version and no live Worker traffic was shifted. It uses the now-updated shared Production Supabase backend. Any test that saves an order, adds items, closes a table or collects payment therefore writes to Production; do not treat it as a disposable database.
- A public HTTP/browser smoke check could not be completed from the tool runtime because external DNS resolution was unavailable. Supabase's control plane confirms function version 22 is ACTIVE. Open the review URL in the browser to confirm reachability before testing the POS screens.
- The Supabase Logs Explorer/log-query prohibition remains in force and was respected. No Supabase log-query tool or Logs Explorer was used.
- PR #61 remains Draft/open/unmerged on `fix/pos-dinein-table-amendments-2026-12-09`. No `main`, release branch, Cloudflare live deployment, Website, Admin or Rider changes were made.

This deployment section supersedes earlier statements in this handoff that the migration was unapplied and the Order API was undeployed. The remaining acceptance step is browser verification of the review URL and POS flows; Production writes made during that test remain real Production records.


## December 10, 2026 follow-up — offline table visibility and safe sync recovery

Source branch: `fix/pos-dinein-table-amendments-2026-12-09`
Draft PR: [#61](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61)
Code/test head validated: `d9c43acb3186c5a55a87b38df4f482772d4a7c64`

### Table visibility and offline safety

- Fixed Production-row suppression in `dinein-offline-queue.js`: a remote check is hidden only when a local **Dine-in** record matches a non-empty immutable server order UUID or POS local order UUID. Empty IDs no longer compare equal, and Delivery rows cannot suppress a Dine-in check.
- The Dine-in board now treats a missing/invalid Production response as unavailable rather than as an empty table list; it retains the last valid branch snapshot instead of replacing it with an empty result.
- While the connection is not live, known occupied checks from the last verified snapshot remain visible. Tables that were empty in that old snapshot are disabled as **UNVERIFIED**, because another terminal may have occupied them while this POS was disconnected.
- The local cashier-confirmed close exception remains intact: the same terminal can reuse a table it locally marked Paid/Completed while its payment sync is pending. Other terminals continue to treat the Production check as occupied until the backend acknowledges it.
- These safeguards are scoped to the POS table board and do not alter Dine-in payment semantics or the Online Delivery flow.

### Sync retry classification

- Added an explicit failure classifier in `sync-coordinator.js` and used it in the POS outbox handler.
- A `STAFF_AUTH_REQUIRED` 401/403 is treated as a retryable authentication/session failure; an actual role denial such as `STAFF_ROLE_REQUIRED` remains a manual-review error.
- Network failures, HTTP 408/425/429/5xx, and uncertain 503 acknowledgements (`POS_SYNC_ACK_MISMATCH`, `POS_DINE_IN_PAYMENT_ACK_MISMATCH`) remain retryable. They retain the same local order identity and stable request/payment idempotency IDs.
- Explicit 4xx business/validation/conflict errors, including Dine-in revision conflicts and `POS_TABLE_ALREADY_OCCUPIED`, remain in **Needs review**. The classifier does not blindly replay genuine conflicts.
- The legacy exact expired-session message migration remains narrowly scoped; unknown historic Needs review records are not automatically cleared.

### Realtime indicator interpretation — not yet browser-accepted

- The inspected implementation already schedules Realtime reconnect with exponential backoff (starting at 5 seconds, capped at 60 seconds), polls the order/delivery boards every 30 seconds while in Fallback, and uses a 120-second safety refresh when Realtime is subscribed. Session refresh updates the Realtime auth token when the client is present.
- Therefore **Fallback** means the Realtime channel is not currently subscribed; it does not mean the POS has stopped all automatic refresh. Polling fallback is intentional resilience behavior. A sustained fallback still needs browser-side diagnosis of the actual channel lifecycle/status and network/session conditions. Do not label the connection Live unless the channel reports `SUBSCRIBED`.
- No speculative Realtime/socket rewrite was made without an observed browser failure reason. The next step is to collect safe browser-side status evidence from the review POS (status transitions and non-secret error codes only), then address the proven cause. Do not use Supabase Logs, Logs Explorer, or any Supabase log-query surface.

### Validation on code/test head

All four project-owned PR workflows passed on `d9c43acb3186c5a55a87b38df4f482772d4a7c64`:
- POS session and Dine-in promotion: [run 48562748036](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48562748036).
- POS arrival/layout: [run 48562747970](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48562747970).
- POS offline-history reconciliation: [run 48562748060](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48562748060).
- Disposable local Supabase Dine-in revision/payment recovery: [run 48562748125](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48562748125).

The tests cover identity matching, cached occupied tables, unverified empty tables, same-terminal local table reuse, and transient-versus-permanent sync failure classification. The disposable database workflow is local-only; it did not query or write to hosted Production.

### Deployment and acceptance boundary

- The existing Cloudflare review URL is `https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev`, but the published version 29 predates the above `d9c43ac` follow-up. The new POS code has **not** been uploaded to a new review version in this follow-up.
- The review Worker uses live Production Supabase resources. Any saved check, amendment, payment or table closure through it writes to Production. Do not perform operational testing until the user authorizes the updated review build and the specific test actions.
- Live POS traffic remains on the existing live deployment; no Worker traffic shift, production migration/function change, Production order/payment write, PR merge, release-branch change, Website/Admin/Rider edit, or `main` edit was performed in this follow-up.
- PR #61 remains Draft/open/unmerged. Browser acceptance remains outstanding.
- Absolute Supabase log-query/Logs Explorer restriction was respected. GitHub Actions workflow logs are separate from Supabase logs.


## December 10, 2026 — Cloudflare review version 33 published for the latest POS fixes

- **Review URL:** https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev
- Worker: `flamechickpos`; version **33**; version ID `9d6e779b-bc9a-419b-88e2-99089520c890`.
- Preview alias: `dinein-review`; Cloudflare reports `has_preview=true`, `workers/triggered_by=version_upload`.
- Exact application source commit uploaded: `af82114ac3be5ba4a7b70725298f9810851c05b9` (`docs(pos): clarify idempotent outbox retry boundaries`). This is the latest POS branch head at the time of upload. The application changes include the offline table-visibility/identity safeguards and sync retry classifier; the final commit itself adds clarifying code comments without changing runtime behavior.
- GitHub review-version workflow: [run 48582989916](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48582989916), successful. It ran the complete `npm run test:cloudflare` suite, allowlisted public-asset build (13 files), Wrangler `deploy --dry-run`, and `wrangler versions upload --preview-alias dinein-review --strict`. Cloudflare reports two updated assets uploaded: `/index.html` and `/sync-coordinator.js`; the other 11 allowlisted assets were reused.
- All four POS PR validation workflows passed on the same source commit: promotion [48583006139](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48583006139), arrival/layout [48583006262](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48583006262), offline history [48583006020](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48583006020), disposable local Supabase Dine-in revision/payment recovery [48583006051](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48583006051).
- **Live POS unchanged:** Cloudflare's latest deployment record still assigns version 28 (`955d7b9d-9cbd-4e97-8045-9062771930ef`) 100% of traffic. Version 33 was uploaded only; no deployment/traffic percentage change occurred.
- Existing Worker settings were retained: compatibility date `2026-11-27`, usage model `standard`, bindings `ASSETS` and `QZ_SIGNING_PRIVATE_KEY`. Secret value was not read or changed.
- **Reachability caveat:** the version upload succeeded and Cloudflare returns the version/alias metadata, but a direct unauthenticated GET from the Cloudflare execution runtime returned HTTP 403, and the external web fetcher could not open the preview hostname. The page's public/browser reachability therefore still needs confirmation by opening the URL in the user's browser. Do not interpret the version upload metadata alone as proof that the application screen loaded successfully.
- The preview Worker continues to use existing live Production Supabase resources. This is not a disposable database. Page loading and read-only inspection do not intentionally write orders; saving checks, adding items, collecting payments or closing tables are real Production writes. No Production order/payment/table write was created as part of this upload.
- PR #61 remains Draft/open/unmerged. No live POS promotion, production traffic shift, Production DB or Edge Function change, QZ secret change, Website/Admin/Rider edit, or `main` edit occurred.
- Supabase Logs Explorer/log-query/Log Ingestion were not accessed; GitHub Actions logs were used only to verify the build workflow.

### Browser verification instructions

Open the review URL above in a new browser tab, sign in with an authorised POS account, and first verify only:
1. The POS page loads and login succeeds.
2. The Tables view renders.
3. Known occupied Dine-in checks remain visible.
4. A previously-empty table is shown as unverified/disabled when offline.
5. The review build shows the correct live/fallback connection state.

Do not create checks, append items, take payments, close tables or otherwise write Production until separately authorised. After page loading is confirmed, the planned online → offline → reconnect table-state test can be explicitly scoped.


## December 10, 2026 — remote Dine-in line restoration and initial-create recovery diagnostics

### User-reported review failures

While reviewing the version-33 POS candidate, the user reported that opening Production tables 2, 5 and 7 stopped with:
`A saved table contains an unsupported order line. Nothing was changed.`
Table 10 remained selectable. The Local POS Orders queue also showed a `needs_review` Dine-in order with:
`The initial Dine-in order changed beyond append-only additions before Production confirmed it.`

### Root cause and code correction — table reopening

- The trusted Order API's GET `orders` projection selected `order_items` fields such as `product_id`, `product_variant_id`, `deal_id`, quantity and item snapshots, but omitted `line_kind`.
- The Dine-in client hydrator had treated `line_kind` as mandatory. That made remote Production rows appear unsupported even though the database's `order_items_line_kind_check` constraint guarantees mutually exclusive shapes:
  - product line: non-null product ID + variant ID, null deal ID;
  - deal line: non-null deal ID, null product ID + variant ID.
- Added `remoteOrderLineKind(line)` in `apps/flame-chick-pos/sync-v3.js`. If the projection omits `line_kind`, it infers the kind only from a complete valid UUID FK shape. If a discriminator is supplied, it must agree with that shape. Ambiguous, incomplete or contradictory shapes still fail closed. It does not infer a line from product/deal names, prices, labels or client-controlled fields.
- Both Production table reconstruction (`index.html`) and exact initial-create recovery matching (`sync-v3.js`) now use the same resolver. This resolves the schema/API projection mismatch without changing or redeploying the Production Order API or database.

### Root cause handling — Needs review / initial Dine-in recovery

- The original recovery check compared immutable core fields with strict raw equality before retrying an initial Dine-in create after a lost response. Harmless representation differences (for example null versus empty phone, whitespace-only notes, numeric string versus number, or UUID letter casing) could be mistaken for a real non-additive edit.
- Added `getInitialDineInCoreChanges(current, baseline)` in `dinein-offline-queue.js`. It normalizes harmless empty/whitespace formatting, numeric values and UUID case, then returns only changed field names for table ID/label, customer name, phone, notes, discount and catalog publication/version. It never returns or logs the saved customer values.
- The former generic core-change message now reports only the differing field labels. It explicitly says the local order/additions/payment remain preserved and that this retry did not submit a replacement Production order.
- This is still deliberately fail-closed. A real difference in customer, table, notes, discount or catalog identity is not silently accepted; do not bypass it, clear the queue row or create a replacement order. The actual field-level mismatch for the user's existing local order is not known until the updated UI reports it.
- The existing Needs review row was not edited, deleted, cleared, force-synced or otherwise mutated by this code change. No Production order/payment was submitted by the implementation or deployment workflow.

### Regression coverage and CI

Functional/test commit: `fa2d40e5c33a0f2c97265a5748e198173a7e8913`.
The four project-owned PR workflows passed on that functional head:
- Arrival/layout: [48596982683](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48596982683).
- Offline-history reconciliation: [48596982734](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48596982734).
- POS session/Dine-in promotion: [48596982671](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48596982671).
- Disposable local Supabase Dine-in revision/payment recovery: [48596982672](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48596982672).

The subsequent `2088c713d33e1fa887b8c5de6425ff3b1e84ab2c` commit only clarifies the remote-kind inference code comment; it has no runtime behavior change. On that exact upload head:
- The review-version workflow [48597382008](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48597382008) passed the complete `npm run test:cloudflare` suite, allowlisted build, Wrangler dry-run and version-only upload.
- The POS promotion validation [48597382007](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48597382007) passed the complete POS/release suite, asset build and Wrangler dry-run.
- The disposable local Supabase regression on the functional head passed its full migration history and Dine-in revisions/served-payment/idempotent-replay/table-release scenario. It ran in an isolated local stack without Supabase log services; it did not access hosted Production.

### Latest review version — Cloudflare Worker version 35

- Review URL: https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev
- Worker `flamechickpos`, version **35**, version ID `58b8d96a-4ba9-4960-87d5-e821b8d0829d`, preview alias `dinein-review`, `has_preview=true`.
- Uploaded source: `2088c713d33e1fa887b8c5de6425ff3b1e84ab2c`.
- **Live POS remains version 28 at 100% traffic** (version ID `955d7b9d-9cbd-4e97-8045-9062771930ef`). Version 35 was uploaded only; no version deployment or traffic percentage change occurred.
- Existing `ASSETS` and `QZ_SIGNING_PRIVATE_KEY` bindings remain present. Compatibility date `2026-11-27` and usage model `standard` remain unchanged; private signing-secret value was not read or changed.
- The review Worker shares Production Supabase resources. Version upload/CI created no order, item amendment, payment or table-close data. Do not create/save checks, append items, take payment or close tables while reviewing without specific authorization.
- No Production migration, Edge Function update, API projection change, RLS/RPC change, merge, live traffic shift, main/release branch update, Website/Admin/Rider change or Supabase log query was made.

### User verification sequence

1. Open the existing review URL and hard-refresh (Ctrl+Shift+R) so the browser loads version 35's changed `index.html` and `sync-v3.js`.
2. Sign in and open Tables. Verify tables 2, 5 and 7 now reconstruct from Production and display their saved product/deal lines. Table 10 should remain as before. Stop at inspection; do not save table edits.
3. In Local POS Orders, preserve the existing needs-review row. Do not delete it, replace it, collect payment again or repeatedly retry it blindly. Its next retry may now report changed field names only; that message is the needed diagnostic. Share the exact field names, not customer values, before any reconciliation or Production write is approved.
4. The updated core-mismatch path fails before creating a replacement order. If it reports a genuine core-field difference, keep the record in Needs review for a deliberate reconciliation; do not bypass the conflict guard.

PR #61 remains Draft/open/unmerged. Browser acceptance of these two reported failures is outstanding.


## December 11, 2026 — initial Dine-in table-transfer snapshot mismatch repair

### Root cause

The local table-transfer handler changed the unsynced order's current `tableId` and `tableNumber`, but did not rebase the table identity stored in `initialDineInSyncSnapshot`. On reconnect, initial-create recovery compared those two snapshots, reported the changed fields as `table ID` and `table label`, and stopped before submitting a replacement Production order. This mismatch alone does not establish that the destination table was occupied.

### POS-only code changes

- `apps/flame-chick-pos/dinein-offline-queue.js`: added `rebaseInitialDineInTable()`. It accepts only an initial, unsynced Dine-in order with a valid original snapshot and table-identity-only differences. It rejects a server-linked order, a server local-order identity, pending payment, a locally closed check awaiting sync, or any non-table core-field difference.
- The helper updates only the current table identity and those two identity fields in the original snapshot. It preserves the original item baseline, later additions, other saved order/payment fields and the existing local revision.
- Preserving the local revision is intentional: the database sync RPC rejects a different request hash at an already-accepted revision. This avoids treating a table move as permission to overwrite an already-created server order.
- `apps/flame-chick-pos/index.html`: the table-transfer path now applies the safe rebase before writing the new table assignment. Recovery and the in-flight initial-create response path retain fail-closed core-field checks so a server-linked or concurrently changed check is not silently moved to another table.
- The Local POS Orders sync queue now offers **Reconcile table snapshot** only to Manager, Admin or Owner sessions and only when the two changed fields are exactly `tableId` and `tableNumber`. The action updates the order and queue atomically in local IndexedDB, preserves Needs Review, and does not call Production or trigger sync. The user must separately choose **Retry Production sync** after reviewing the table assignment.
- If a retry's exact lookup discovers an existing Production order under the original identity, the snapshot comparison remains fail-closed. If no matching Production order is found, the subsequent retry may create the test order in Production; treat that explicit retry as a Production write.

### Regression and deployment status at this checkpoint

- Added tests for the table-only snapshot rebase, unchanged local revision, preserved item baseline/additions, refusal on other core differences/server links/pending payment, first-create in-flight guards, and Manager-only local reconciliation with no sync call.
- Latest source/test commit: `12febf5f0c5373b4feeb232afec65fba66daac2f`. The runtime UI/helper changes are included by `d246eb2f6cdffb76ca5464f5864f86b35858ed99`; the latest commit fixes the source-test regex syntax.
- Passing checks currently confirmed: push POS promotion `48814070361`; PR POS promotion `48814083031`; PR arrival/layout `48814083063`; PR offline-history regression `48814083026`.
- Disposable local-Supabase Dine-in recovery workflow `48814083009` was still running at handoff update time. Do not mark validation fully green until that exact run completes successfully.
- The review upload associated with earlier test head `d246eb2` failed in its full regression step because of the then-double-escaped test assertion. That upload did not produce a Worker version. Re-run the review-only upload after the current full validation is green.
- Until a new upload is confirmed, the latest review Worker remains version 35 under alias `dinein-review`; live POS remains version 28 at 100% traffic. PR #61 remains Draft/open/unmerged. No live Worker traffic change, Supabase migration, Production order/payment write, main/release branch change, Website/Admin/Rider change, QZ secret change, or Supabase Logs/Logs Explorer/log query was made for this follow-up.

### Safe browser acceptance after a new review version is confirmed

1. Open the review URL and hard-refresh after the new version is uploaded.
2. Sign in as Manager, Admin or Owner and inspect the existing Needs Review row. For the exact table-ID/table-label conflict, verify **Reconcile table snapshot** is offered.
3. Use that action only after confirming the displayed current table assignment is the intended one. It is a local IndexedDB correction; it must leave the row in Needs Review and must not send a Production request.
4. Do not select **Retry Production sync** until the possible Production create has been explicitly approved. A retry may create the test order if the exact lookup finds no existing server order.
5. Do not repeat retries blindly, delete the row, collect payment again, or close the table as part of this snapshot repair.

The Supabase log-query / Logs Explorer / Log Ingestion restriction remains absolute.


### Final review upload and validation — December 11, 2026

The corrected table-snapshot repair and Manager-only local reconciliation are now uploaded as Cloudflare Worker **version 38** (0b52eba8-6cf4-4492-ac02-5d7c0e60ab26) under the existing dinein-review preview alias:
https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev

The version 38 upload workflow [48814472692](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48814472692) completed successfully after the full POS regression suite, allowlisted asset build and Wrangler dry-run. The four project-owned PR workflows on the same source head all passed: promotion [48814484641](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48814484641), offline history [48814484893](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48814484893), arrival/layout [48814484777](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48814484777), and disposable local-Supabase recovery [48814484680](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48814484680).

Cloudflare read-only version metadata confirms version 38 has a preview URL and retains the existing ASSETS and QZ_SIGNING_PRIVATE_KEY bindings, compatibility date and usage model. Cloudflare's latest deployment record still assigns **100% to live version 28** (955d7b9d-9cbd-4e97-8045-9062771930ef); version 38 is uploaded as a preview version only. PR #61 remains Draft/open/unmerged. No Production order/payment, migration, live traffic shift, merge, or Supabase log-query access occurred during this upload.

Browser acceptance of the existing stuck queue item remains outstanding. Use the version 38 UI procedure above; the local reconciliation action itself does not call Production. Keep the subsequent **Retry Production sync** as a separately approved Production write.


### Version 39 — queue table label visibility — December 11, 2026

A final safety refinement adds a **Table** column to Local POS Orders. For Dine-in rows it displays the current local table label (or Not assigned), so the Manager/Admin/Owner can inspect the destination before choosing Reconcile table snapshot. Non-Dine-in rows display an em dash. This does not change Production data or the reconciliation behavior.

- Runtime commit: 105ebf04a13195bbc6f8f302afa7d7d1cd73392b; regression assertion: 55c10a4f8ed98a364f116c33a8d7f232bb2d012a.
- Review Worker **version 39**, ID 8e99b6e6-bff5-46cf-82f4-d0d3fc95f34c, preview alias dinein-review. Upload workflow [48816818730](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48816818730) passed the full POS regression suite, asset build, Wrangler dry-run and version-only upload.
- On latest source/test commit 55c10a4, PR promotion [48816859982](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48816859982), offline history [48816859958](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48816859958), and arrival/layout [48816860190](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48816860190) passed. Disposable local-Supabase recovery run [48816827648](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48816827648), running on runtime commit 105ebf04, was still in progress at the time of this addendum; verify completion before marking that last suite green.
- Cloudflare read-only deployments list still shows live version 28 at 100% traffic. Version 39 is a review-only upload. PR #61 remains Draft/open/unmerged.

Browser acceptance: hard-refresh the existing review URL, then inspect the queue row's Table column. Use Reconcile table snapshot only after confirming that label is the intended assignment. The action updates local IndexedDB only and keeps Needs Review. Retry Production sync is a separate possible Production order write; do not click it unless the user explicitly approves that write.

## December 11, 2026 — offline-first Save Table and single-POS recovery correction

**Current canonical handoff for the next chat:** [2026-12-11 POS Dine-in offline-first correction](2026-12-11-pos-dinein-offline-first-correction.md). Read that document first; this addendum is the chronological pointer.

### Implemented on the existing PR #61 branch

The latest POS implementation/test source head for this correction is f28ed6693fdb56878f694d3e5fcf4264ee4275d7. Files changed in the implementation:
- apps/flame-chick-pos/index.html
- apps/flame-chick-pos/sync-coordinator.js
- tests/pos-dinein-completion.test.mjs

Changes:
- A locally empty table stays selectable offline for the user's current **single POS terminal**. Locally known open checks from the cached board remain occupied. The old stale-snapshot UNVERIFIED lockout of all empty tables is removed.
- Outbox scheduling now includes new pending rows even when attempts are zero, failed rows at their nextSyncAt, and interrupted syncing rows only after a 180-second stale window. Needs Review and completed/synced orders are excluded.
- Sync resumes after startup/reconnect and focus/pageshow/visibility return (after staff-session resume). A verified V3 catalog refresh also kicks pending sync so the cashier does not have to locate each queued row manually.
- Attempt counters are recorded once before the actual POST; the error handler no longer increments the same network attempt a second time.
- A same-table order delayed by an earlier offline-paid close is rescheduled rather than hot-looped.
- Regression tests cover offline selection/occupied checks, retry timing, Open/Unpaid Save Table persistence, database-only append revisions, and no kitchen/print function calls from the amendment Save Table path.

### Kitchen rule confirmed

The original initial Dine-in order keeps its existing kitchen workflow. **Later additions saved with Save Table are not sent to the kitchen, do not create another KOT/ticket, and are not printed or dispatched.** They are synchronized as append-only changes to the same database order. Payment/close remains a distinct cashier action.

### Validation on source/test head f28ed6693fdb56878f694d3e5fcf4264ee4275d7

- Push promotion workflow 48840566230: passed. Three regression groups reported 90/90, 44/44, 61/61; allowlisted build and Wrangler dry-run passed.
- PR promotion workflow 48840579867: passed.
- PR arrival/layout workflow 48840579930: passed.
- PR offline-history workflow 48840579861: passed.
- PR disposable local-Supabase revision/payment recovery workflow 48840579851: passed, including full migration apply and Dine-in append/payment/replay/table-release SQL tests. Local stack excluded log services. No hosted Production DB writes or log access took place.
- Earlier CI attempts on intermediate commits failed due test matcher/pre-initialization harness issues. Those issues were corrected; the listed latest-head workflows pass.

### Deployment and Production safety

- No new review Worker version was uploaded by this correction. The previous review alias remains version 39 and does not contain the latest source. The automatic review upload triggered on the intermediate source head stopped at the regression step before build/upload.
- Live POS remains Worker version 28 at 100% traffic per the last verified handoff. No live traffic change, PR merge, release update, new Supabase migration/Edge Function deployment, Production test order/payment, Website/Admin/Rider change, or QZ change occurred.
- The review Worker shares live Production Supabase. Any review Save Table/addition/payment/close is a Production write; require explicit user approval before conducting test writes there.

### Existing issue not silently repaired

The previously reported Table 2 POS_ORDER_REVISION_CONFLICT (“This revision was already used with different order details”) is **not** the same as the initial-create table-ID/table-label snapshot mismatch. This correction does not requeue or overwrite that row. Its exact Production order/payment state was not queried. Do not retry it, create a replacement, collect payment again, or release the table until the exact order and payment status have been safely verified. The previous Table 4 local row with zero attempts should now be eligible for automatic sync when this source is hosted, but confirm its current IndexedDB queue state first.

PR #61 remains Draft/open/unmerged. Keep all work on fix/pos-dinein-table-amendments-2026-12-09. The full next-chat starting checklist and all hard restrictions are in the canonical handoff above.
## December 11, 2026 — final version-only review upload and CI recheck

This update supersedes earlier notes in this handoff that say the correction had not yet been uploaded. It is a review-only version upload, not a production deployment.

- Latest POS source/test head: 13eab79ad5105913432b24a0ea8a86bcd6b5c826. The last commit is a clarifying comment after the fully tested functional changes.
- Cloudflare version-only upload workflow [48841496502](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48841496502) passed the full POS regression suite, allowlisted public asset build, Wrangler dry-run and upload.
- Uploaded Worker Version ID: b0f9bfcc-dddf-4f43-8819-7fdfd7c5491b.
- Version URL: https://b0f9bfcc-flamechickpos.itsfahadahmed1234.workers.dev
- Updated review alias: https://dinein-review-flamechickpos.itsfahadahmed1234.workers.dev
- Workflow upload log states version-only mode, with no production traffic percentage or live deployment change. Live POS remains Worker version 28 at 100% traffic per last verified deployment record.
- On source head 13eab79, push promotion [48841496491](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48841496491), push offline history [48841496490](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48841496490), PR promotion [48841506319](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48841506319), PR arrival/layout [48841506303](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48841506303), PR offline history [48841506298](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48841506298), and PR disposable local-Supabase recovery [48841506310](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48841506310) all completed successfully.
- Disposable local Supabase excludes log services and passed full migration application plus Dine-in revision, served payment, idempotent replay and table release tests. This was not the hosted Production Supabase project.
- PR #61 remains Draft/open/unmerged. No live POS traffic shift, merge, hosted migration/Edge Function update, Production order/payment write, other app edit, or Supabase log query occurred.
- Production conflict still unresolved: Table 2 POS_ORDER_REVISION_CONFLICT was not automatically repaired or retried. Verify exact Production order and payment state before any retry, replacement, payment or table closure.
- The review alias uses live Production Supabase. UI viewing is safe; any Save Table, item addition, payment, or close writes live Production. Do not conduct test writes there without explicit approval.

New-chat starting document: 2026-12-11-pos-dinein-offline-first-correction.md. Read it first; it includes the final source head, current review version ID, all restrictions, tested lifecycle, CI state, and browser acceptance checklist.
