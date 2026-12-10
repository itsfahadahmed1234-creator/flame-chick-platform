# Website Catalog Version Divergence — New-Chat Handoff

Date: 2026-12-10
Repository: `itsfahadahmed1234-creator/flame-chick-platform`

## Finding

**Yes: the repository default branch still expects the legacy V2 catalog. The current Cloudflare Website source branch is on V3.** This is branch divergence; it does not mean the current live Website has reverted to V2.

## Verified repository default branch: `main`

- Repository metadata confirms `main` is the default branch.
- File: `apps/flame-chick-website/index.html`, blob `e40d903e5924e8dd545ae605d5ae2c6b04c60df2`.
- It includes `<script src="js/catalog.js"></script>`.
- Its loader checks `window.HfpCatalog` / `window.HFP_CONFIG`, calls `window.HfpCatalog.load()`, and invokes `fcLoadLiveCatalog()` at startup.
- The `main` Website JS directory contains `catalog.js` but no `catalog-v3.js`, `catalog-v3-client.js`, `website-order-v3.js`, or the V3 rendering/fulfilment modules.
- This is the V2 client/bootstrap shape, not the current V3 production source.

## Current Cloudflare Website source branch: `work/website-reliability-phase1-review`

- Latest verified branch head at inspection: `6a2a8fe0b96ceebf6b281f599c5d012a4f49c652` (December 5, 2026).
- Customer-facing Cloudflare Pages address: [https://flamechick.pages.dev](https://flamechick.pages.dev).
- File: `apps/flame-chick-website/index.html`, blob `d0a2859543d9ea3a29ccbb14c7ea1884eb1cb4a2`.
- It loads the V3 catalog/ordering scripts: `catalog-v3.js`, `catalog-v3-client.js`, `branch-fulfilment-v3.js`, `catalog-v3-view.js`, `catalog-v3-deal-view.js`, `catalog-v3-deal-configurator.js`, `preview-checkout-guard.js` and `website-order-v3.js`.
- Its main client uses `FlameChickCatalog` and the V3 ordering integration. The `js/catalog.js` file still exists on this branch, but it is not included by the current production `index.html` script list.
- The inline `fcLoadLiveCatalog()` helper in this branch also references `FlameChickCatalog.load()`; it is V3, not the old `HfpCatalog.load()` V2 client.

## Decision and safeguards

1. Treat `work/website-reliability-phase1-review` as the existing V3 Website production source line.
2. Treat `main` as stale V2 source until a separate alignment PR is reviewed.
3. Do not modify `main`, merge the entire Website branch blindly, or change Cloudflare Pages project settings/production aliases as part of this source discrepancy.
4. First compare the full Website dependency graph, asset references, catalog contracts, checkout modules, tests and branch commits. Then prepare the smallest reviewed PR to bring the default-branch Website into V3 parity if the user authorizes that work.
5. Do not change catalog data, publication state, delivery settings, backend functions, orders, payments or storage as part of the front-end branch reconciliation.
6. No source changes, database mutations, deployments or checkout/order submissions were made during the 2026-12-10 inspection.

## Related handoffs

- Cross-project starting point: `docs/handoffs/2026-12-10-new-chat-master-continuation.md` on `cloudflare/admin-production`.
- Existing Website implementation/reliability context: `docs/handoffs/2026-11-27-website-ui-reliability-next-session.md`.
- December 5 Website UI refinements are recorded in `docs/handoffs/2026-12-05-website-category-nav-scrollspy.md`, `docs/handoffs/2026-12-05-website-product-and-dialog-polish.md`, and `docs/handoffs/2026-12-05-deal-dialog-sticky-add-action.md`.

## Exact source links

- Default branch: [`main/apps/flame-chick-website/index.html`](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/blob/main/apps/flame-chick-website/index.html)
- V3 source branch: [`work/website-reliability-phase1-review/apps/flame-chick-website/index.html`](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/blob/work/website-reliability-phase1-review/apps/flame-chick-website/index.html)
