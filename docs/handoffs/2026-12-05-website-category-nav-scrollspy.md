# Website Category Navigation and Deals Heading — 5 December 2026

**Status:** Merged and deployed successfully to the Customer Website Cloudflare Pages Production project on 5 December 2026.

## User-reported issues

The mobile screenshot showed an empty pill shape and horizontal divider beneath the main Deals heading. The customer also reported that the sticky horizontal category bar did not move its selected tab into view/center when navigating through the menu.

## Root cause

- The Deals renderer created a collection heading for every published deal collection, even if the collection title was empty. The empty title left only the decorative pill and line.
- The V3 storefront rendered horizontal category chips and handled a click-to-scroll action, but did not track the visible section while the customer manually scrolled. It did not update `aria-current` or horizontally center the active chip.

## Changes

- Only render a deal-collection heading when its trimmed title is non-empty. The primary Deals heading remains unchanged.
- Add scroll-linked active-category state for each product category and the Deals section.
- Mark the active chip with `aria-current="true"` and automatically center it inside the horizontal tab strip.
- Tapping a chip smoothly scrolls the page to the matching section and centers the selected chip.
- Keep the category strip sticky, touch-scrollable and horizontally scroll-snapped.
- Throttle document-scroll updates with `requestAnimationFrame` so the navigation does not recalculate on every raw scroll event.

## Scope

Changed:
- `apps/flame-chick-website/js/website-order-v3.js`
- `apps/flame-chick-website/index.html`
- `tests/website-source-hygiene.test.mjs`
- `.github/workflows/ci-website-static.yml` (adds only this feature branch to Website static-check triggers)
- `docs/handoffs/WEBSITE_PARALLEL_CONTEXT_INDEX.md`
- this handoff

No catalog/product/deal records, prices, images, publication pointer, cart/order payload, checkout/Order API, Supabase schema/records, Admin, POS, Rider, delivery settings, domains or secrets are changed. No order is submitted. No Supabase Logs Explorer, log queries or Log Ingestion are accessed.

## Branch and release

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Cloudflare Pages Website project: `flamechick`
- Production branch: `work/website-reliability-phase1-review`
- Production deployment at the start of this task: commit `98b37f20ba1839a46c855ea19e8d014baf6a3793`
- Feature branch: `fix/website-category-nav-scrollspy-2026-12-05`

The source branch is separate from the Cloudflare Pages production branch. The user explicitly requested that these changes be deployed after implementation. Once checks pass, merge the feature PR into the configured production branch and verify the resulting Cloudflare Pages deployment and alias `https://flamechick.pages.dev`.


## Completed release record

- Pull request: [#41 — Fix sticky category navigation and empty Deals divider](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/41), squash-merged.
- Production source branch commit: `808e3b761130ec4880aa9575eb3b46a04fe8112f`.
- Website Static Checks: run [47506947096](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47506947096), **success**. Active production JS syntax, website regression tests and inline-script parsing all passed.
- Cloudflare Pages project: `flamechick`; production deployment ID `f5b1b778-875b-4741-b2d3-71ad8b8de758`.
- Deployment URL: `https://f5b1b778.flamechick.pages.dev`.
- Deployment trigger: GitHub push on `work/website-reliability-phase1-review`, exact merge commit above. Queued, initialize, clone, build and deploy stages all completed successfully. Cloudflare's canonical Production deployment pointer now references this deployment.
- Customer alias: `https://flamechick.pages.dev/`.

**Visual acceptance note:** this session did not reload the user's browser tab after deployment, so a real-device visual result is not claimed. The previously open browser tab was loaded before the release. Hard-refresh the customer alias on the phone (close/reopen the page or use the browser's reload control and clear cache for a forced refresh) to load the new scripts/styles, then scroll through each category and into Deals to confirm the active tab centers. No other branch/app was deployed; the separate product-dialog PR #40 remains open and was not included in this release.
