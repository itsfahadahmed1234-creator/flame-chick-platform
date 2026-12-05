# Website Product Customization Dialog — 5 December 2026

**Status:** Source correction prepared on an isolated feature branch. Not merged and not deployed to the customer Production alias.

## User-reported issue

The customer supplied a mobile screenshot of the “Customize product” dialog. The dialog had a large empty region below **Add to cart**, while the product description, price caption, quantity label, selection status and button typography felt too small and visually flat.

## Root cause in the existing Website

The open product dialog was positioned as a fixed element with all four edges set to zero while its height was automatic. That caused the dialog itself to occupy the available viewport height, up to its maximum. Its shared inner content area also used `flex:1 1 auto`, stretching the content to fill the remaining space even when a product only had an image, description, price, quantity and Add button.

Mobile compact-control rules further reduced some product-dialog text to 10–12px.

## Source changes

- The product dialog alone is centered using 50% positioning and translate, with `height:fit-content` and a bounded maximum height. The deal configurator keeps its existing geometry.
- The product dialog content now uses `flex:0 1 auto` and remains vertically scrollable when a product genuinely has many modifier choices.
- Mobile type hierarchy and spacing are improved: 24px product title, 14px description, 23px price, 14px quantity label, 18px quantity value and a 52px Add to cart button. Narrow 320px layouts use a slightly smaller thumbnail and title.
- The internal-sounding customer caption **Published price** is simplified to **Price**.
- Products with no modifier groups no longer show the redundant “Selections are ready” line. Products with custom options retain their accessible live status and existing validation.

## Scope and safety

Only these existing Website files are changed, plus regression coverage and handoff documentation:
- `apps/flame-chick-website/index.html`
- `apps/flame-chick-website/js/website-order-v3.js`
- `tests/website-source-hygiene.test.mjs`
- `docs/handoffs/WEBSITE_PARALLEL_CONTEXT_INDEX.md`
- this handoff

No product/catalog data, price, publication state, cart payload, checkout/Order API behaviour, Supabase schema or records, Admin, POS, Rider, domains or Production settings are changed. No order was submitted. No Supabase log query, Logs Explorer, Log Ingestion or log drain was accessed.

## Branch and validation

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Base branch: `work/website-reliability-phase1-review`
- Base commit: `98b37f20ba1839a46c855ea19e8d014baf6a3793`
- Feature branch: `fix/website-product-dialog-polish-2026-12-05`

Regression assertions were added to verify the content-sized product dialog, retained scroll behaviour, readable typography hierarchy and conditional selection status. GitHub Actions checks and a visual browser pass remain pending; no local Node/Playwright environment was run in this session.

The feature branch is intentionally separate from the Cloudflare Pages Production branch. Do not merge or deploy without explicit production release approval.
