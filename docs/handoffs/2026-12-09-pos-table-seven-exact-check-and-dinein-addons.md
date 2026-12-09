# POS Table 7 check verification and Dine-in add-on orders — 2026-12-09

## Status

**Draft PR #61**: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/61  
**Work branch**: `fix/pos-dinein-table-amendments-2026-12-09`  
**Head commit**: `d021a6b88d4ac17cec85b84928918e8e1fd063ff`  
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
