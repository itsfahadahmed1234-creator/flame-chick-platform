# POS Production Check Verification Fix — 2026-12-08

**Status:** Source fix prepared on PR #58. Production remains on Cloudflare POS Worker v27; this patch is not merged or deployed. No Production order or payment was created or modified.

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Release branch: `release/pos-rider-delivery-optimization-2026-11-28`
- Fix branch: `fix/pos-history-response-shape-2026-12-08`
- PR: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/58
- Production baseline: Worker v27, version ID `f3d6a8bb-ef3f-47cb-9045-ff54a2a3eba0`, deployment ID `54f5d8b2-c6c1-4f93-9237-6311bf52f2b3`, 100% traffic.

## Reported symptom and verified source cause

The cashier selected **Take Payment & Close Table** and received:

> Could not verify the current Production check. Nothing was changed; reconnect and retry payment.

Read-only source inspection of the deployed release branch found the exact failure in `apps/flame-chick-pos/index.html`:

- `fetchServerHistory(tab,cursor)` returns a paginated result object with the shape `{ rows, hasMore, nextCursor }`.
- The `takePaymentAndCloseTable()` preflight previously assigned that object to `rows` and called `rows.find(...)`. Since the result is an object, not an array, this raises a TypeError.
- The catch handler displayed the generic Production-check message and returned before `prepareLocalPosSyncOrder()`, `put(STORES.orders,...)`, `put(STORES.queue,...)`, or payment-intent creation. This specific failure is therefore before the local payment commit boundary.
- Four other consumers had the same stale array assumption: Production table occupancy, legacy-order reconciliation, already-paid reconciliation, and active-table conflict lookup.
- Those five lookups passed uppercase `'POS'`, but the history helper checks lowercase `'pos'` before applying the POS-only source filter. Uppercase therefore omitted that filter.

This is a POS client-side response-shape bug, not an identified database payment rejection. No payment retry or mutation was performed during diagnosis.

## Narrow correction

All five consumers now read `.rows` from the paginated result and request lowercase `'pos'`. The shared History pagination contract and Order API remain unchanged.

Regression coverage in `tests/pos-dinein-completion.test.mjs` checks:
- The helper's paginated `{ rows, hasMore, nextCursor }` return contract and lowercase POS filter.
- All five consumers use the returned rows array.
- The preflight's verification failure occurs before the local order/payment persistence boundary.

## Validation

- PR-triggered POS offline-history regression [48050174109](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/48050174109): **success** on head `c75ed9e2e2ce5b31f558c412a9967cef6239dcf7`.
- POS promotion and arrival/layout full suites passed their test steps and were completing Wrangler dry-runs at the time of this handoff update. Do not report those workflows as complete until their final conclusions are checked.

## Production and safety boundary

- No Supabase migration, SQL write, data mutation, Edge Function deployment, secret change, Cloudflare Worker deployment, or `main` branch change was performed for this patch.
- Current live POS stays Worker v27 until a separately authorised PR merge/release.
- No Supabase Logs Explorer, log-query API, or Log Ingestion surface was accessed.
- The user should not repeatedly click Take Payment to work around this failure. Do not collect twice on a check already marked paid/completed.
- After an authorised release, browser acceptance should use the existing open Production check (no synthetic order/payment): confirm it can be read, then proceed only with the normal cashier payment action and verify completed/paid/zero-balance, released table, and History entry.

