# Flame Chick POS — QZ Thermal Receipt Production Release

## CANONICAL CLOUDFLARE POS HOSTNAME — VERIFIED 2026-11-29

- Cloudflare account configuration confirms the Workers subdomain is exactly **`itsfahadahmed1234`**. The `flamechickpos` Worker has its workers.dev subdomain enabled.
- The one correct production POS address is **https://flamechickpos.itsfahadahmed1234.workers.dev**.
- This hostname includes the complete **`ahmed`** spelling. Never shorten it to `itsfahadah1234`.
- The GitHub repository owner is a separate identifier: **`itsfahadahmed1234-creator`**. The GitHub-only suffix `-creator` must NEVER be appended to a Cloudflare `workers.dev` hostname.
- Reject these incorrect hostname forms: `flamechickpos.itsfahadah1234.workers.dev` and `flamechickpos.itsfahadahmed1234-creator.workers.dev`.
- Use only the canonical address above in future POS links, handoffs, browser instructions, support messages and new chats.


**Date:** 2026-11-29 (Asia/Karachi)  
**Status:** DEPLOYED — physical print verification pending

## Canonical source and repository

- Canonical repository owner: `itsfahadahmed1234-creator` — the handle must include `ahmed`.
- Repository: https://github.com/itsfahadahmed1234-creator/flame-chick-platform
- Production release branch: `release/pos-rider-delivery-optimization-2026-11-28`
- Source release commit: `179bbae8e12f57f620f21993cd1f26c995c5afd3`
- Receipt revision was developed and tested on `pos-qz-receipt-layout-revision-2026-11-28`, then applied to the POS production release branch.

## Production deployment

- Cloudflare Worker: `flamechickpos`
- Production URL: https://flamechickpos.itsfahadahmed1234.workers.dev
- Active version: **10**
- Version ID: `a49fe0b3-e770-4c46-a642-969b89f59302`
- Deployment ID: `1c24c5d0-7274-4a87-93b5-f783c83048b7`
- Deployment timestamp: 2026-11-29 05:59:07 UTC (10:59:07 Asia/Karachi)
- Cloudflare confirms the deployment assigns **100% traffic** to version 10.
- Previous production version retained for rollback: **version 9**, ID `8b2f6ac4-0df4-4f74-84d2-c3f2b68c51d4`; previous deployment ID `ca57b6b0-bcdb-4ade-9c92-657fa613dafe`. No rollback was performed.

## Release validation

GitHub Actions production release workflow [46231411504](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46231411504) completed successfully. All steps completed successfully:

1. Pinned Wrangler installation.
2. POS Worker and refresh regression tests.
3. Build allowlisted public POS assets.
4. Wrangler production dry-run.
5. Deploy existing Flame Chick POS Worker.

The separate receipt-revision regression workflow [46161109273](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46161109273) also passed the mocked receipt/UI checks, QZ diagnostics, payment/catalog/sync contract tests, full POS receipt suite, build and Wrangler dry-run.

## Receipt behavior now deployed

- Uses the November 25 physical receipt as typography/layout reference.
- Existing Flame Chick logo is converted to black-on-transparent in the temporary raster canvas for printing on white thermal paper; the source logo asset is unchanged.
- Uses centered printer alignment and bold double-height (not double-width) ESC/POS emphasis for the brand, Original Bill, fulfillment heading, table number, Grand Total and PAID/UNPAID status.
- Includes business email `hanzlaawanx@gmail.com`; P-NTN is excluded.
- Formats stored payment values such as `cash_on_delivery` as readable `Cash on Delivery`.
- Preserves delivery customer information, Delivery Charges, discounts, totals, payment/balance status, paper feed and partial-cut command.
- Does not reintroduce a Surcharge row.

## QZ trust and binding preservation

Cloudflare version 10 metadata confirms the expected bindings remain:
- `ASSETS` — static assets.
- `QZ_SIGNING_PRIVATE_KEY` — `secret_text`.

The existing QZ private key value was not read, rotated, overwritten or deleted. The existing connection, printer configuration, public certificate, signer route and cutter/feed commands were preserved.

## Deployment platform constraints

- Cloudflare is the application hosting/deployment platform.
- Do not use Vercel Preview or Production deployments. Legacy Vercel project Preview deployment settings were disabled earlier; no Vercel deployment was triggered for this release.
- A separate Cloudflare Workers Builds GitHub check on release commit `179bbae8e12f57f620f21993cd1f26c995c5afd3` failed because that legacy build integration remains pinned to `work/production-source-audit`. It did not run this release. The dedicated GitHub Actions production release above is the successful deployment path. The legacy Workers Builds branch/configuration was not changed; do not modify it casually.
- No Supabase log query or Supabase Log Ingestion access was used.

## Physical test and next work

The user explicitly requested that physical printer testing be done later. Therefore:
- The new receipt revision is live and available for later testing.
- **Do not mark the visual receipt as physically accepted yet.**
- When the user prints and supplies the next sample, compare it with the November 25 reference and make narrowly scoped POS receipt tweaks if required.
- The user wants to move on to other POS tweaks meanwhile. Inspect production source and the relevant current handoff before each change; keep POS-only scope and update this handoff after a completed stage.

## Scope

No Website, Admin, Rider, Supabase schema/data/Auth/Edge Function, shared order API, order/payment calculations or staff-role changes were part of this receipt release.
