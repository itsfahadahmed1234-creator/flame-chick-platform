# Flame Chick Website — Current Environment Index

> Entry point for continuing the customer Website. Read the linked handoffs and establish an overview before editing code.

## Latest status — 26 November 2026

The checkout fix has been released to the FahaD Website Production project. Read the latest release checkpoint at the top of the [26 November FahaD Website Production environment handoff](../operations/2026-11-26-new-vercel-website-production-handoff.md). Current Production source commit: `c57be50d1674e597693117d1f39867c4c042f43a`; deployment: `dpl_7EzwXVHFsjG91oGixcWbrfWkFSiy` (**READY**). Website static CI passed. No real Production order has been submitted; a controlled end-to-end order rehearsal still requires explicit approval.

## Read-first sequence

1. Read the repository root [PROJECT_HANDOFF.md](../../PROJECT_HANDOFF.md). It is a large historical record; search its current checkpoints and project-wide decisions instead of treating old statements as current.
2. Read this index.
3. Read the current [26 November FahaD Website Production environment handoff](../operations/2026-11-26-new-vercel-website-production-handoff.md).
4. Read the complete [25 November Website parallel-development audit](2026-11-25-website-parallel-audit.md) for the Website architecture and file map.
5. Use the earlier [Preview/one-step checkout addendum](../operations/2026-11-26-website-preview-one-step-checkout.md) as historical context only; its Vercel project/team/host details are superseded.

**Before making changes:** provide the user with a concise, evidence-based project overview, state which exact deployment and branch are active, identify relevant dependencies and unresolved risks, and confirm the proposed Place Order fix scope. Do not start by rebuilding the Website or making speculative edits.

## Repository and branch

- Repository: [itsfahadahmed1234-creator/flame-chick-platform](https://github.com/itsfahadahmed1234-creator/flame-chick-platform)
- Website source branch: \`work/website-parallel-development\`
- Website root: \`apps/flame-chick-website\`
- Other work exists on \`work/production-source-audit\`; do not switch, merge, rebase, cherry-pick or overwrite it.

The current source checkpoint used by the selected Production deployment is recorded in the latest environment handoff. After documentation updates, the branch HEAD may move while the deployed Website remains on its previously verified source commit; always report both separately.

## Selected Vercel target

The user explicitly selected the exact READY Production-target deployment URL in the latest environment handoff. Continue reviewing that same URL. A separate Preview deployment was created from \`work/production-source-audit\`; it is not the user's selected target. Do not confuse the project's \`latestDeployment\` with the exact Production deployment the user named.

## Next task: diagnose and fix Place Order

The leading source-level finding is that the current exact-host checkout guard does not include the new FahaD Production deployment hostname. On the deployment's source commit, \`preview-checkout-guard.js\` allows only \`flamechick.vercel.app\` as a Production order host plus two old Preview hosts. The new deployment host is absent, so \`canSubmitOrders()\` will return false and the V3 controller blocks non-GET Order API requests. Verify this against the rendered page and browser runtime before changing the guard.

Inspect, at minimum:

- \`apps/flame-chick-website/js/preview-checkout-guard.js\`
- \`apps/flame-chick-website/js/website-order-v3.js\`
- \`apps/flame-chick-website/js/config.js\`
- \`apps/flame-chick-website/index.html\` and its script loading order
- \`supabase/functions/flame-chick-order-api/index.ts\`
- the Production SQL/RPC and deployed Edge Function state, read-only first.

Preserve the one-step contract: the browser submits one \`place_website_order\` request with catalog IDs and customer/fulfilment details; the server freshly validates the published menu, current prices, availability, branch and delivery charge, enforces idempotency/rate limits, and commits through the server-side database RPC. Retries must preserve the same request ID. Never accept a browser-supplied total as authoritative, bypass server validation, weaken RLS, expose service-role credentials or remove idempotency controls.

A successful Place Order request writes a real order to Production and sends it to the live POS. Do not submit an order during diagnosis without the user's explicit approval for that live test. For an approved rehearsal, keep the test marker \`[TEST ORDER - ADMIN DELETE]\`, confirm the user understands it is a real Production order, and have Admin remove rehearsal orders before the first customer is invited.

## Hard boundaries

- Minimal Vercel deployments. No deployment, promotion, domain switch or retry without explicit user approval. Git pushes to the connected repository may auto-trigger deployments; check this before pushing.
- Work only on the customer Website unless a shared-backend issue is found. Do not independently change POS, Admin, Rider, shared pricing/catalogue modules, Edge Functions, migrations or database schema without explaining the dependency and obtaining the required approval.
- The new Vercel environment is separate from the previous Vercel account/team. Do not reuse old project IDs or old team IDs.
- \`flamechick.vercel.app\` remains unattached/unresolved; do not claim it points to the new project.
- Production Supabase is the intended backend; there is no staging Supabase environment for this work.
- GST/tax implementation remains deferred.

## Completion criteria for this task

The Place Order button must behave correctly on the selected URL; the UI must explain validation failures accurately; one request must create at most one order; uncertain retries must not duplicate; server-side pricing and delivery checks must remain authoritative; and POS receipt of the order must be verified under an approved test procedure. Do not call it production-ready merely because the button becomes enabled.


## 27 November 2026 — UI reliability review in progress

- Isolated Website UI reliability work is on `work/website-reliability-phase1-review`, based on source checkpoint `6fccc8c958463ccc789a7b506faf6df95b10a37e`.
- Latest checkpoint commit: `a7b3fcb3407b25c06910248b4e11f516da888a05`. Read the Phase 1 section in [27 November Website UI reliability handoff](2026-11-27-website-ui-reliability-next-session.md) before continuing.
- Production remains on `work/website-parallel-development` commit `c57be50d1674e597693117d1f39867c4c042f43a`, deployment `dpl_7EzwXVHFsjG91oGixcWbrfWkFSiy`. Do not commit or push to that branch: Vercel Git auto-deploys it to Production.
- One earlier Static Checks run passed; a later run failed on a stale test label, corrected in `a7b3fcb...`. Confirm the latest run before calling Phase 1 validated.


## 27 November 2026 — Catalogue bootstrap repair (latest website reliability checkpoint)

- Latest review-branch checkpoint before the handoff-only update: `2dc27df810ef5340e6adeaa8a9f7db93a55a69e0`; application fix is in `e27bb4aa158518ea9d9109ba5c9009e4929d619f`.
- The stable review Preview URL is `https://flame-chick-website-production-git-work-website-r-07b9f9-faha-d.vercel.app/`; deployment `dpl_8XfUX4DR7XYnoFVNcbyQxn1WrVTV` is READY, target null.
- Root cause: malformed over-escaped regex literals prevented `website-order-v3.js` from parsing, so catalogue initialization did not run. Both URL helper expressions were corrected.
- GitHub Actions run `45953796619` passed: 151 core tests, 25 Preview tests, JavaScript syntax and inline-script parsing all green.
- Production catalogue read checks confirmed publication #2 contains 25 products / 28 variants; 23 variants are standalone-sellable. No DB/menu/availability mutation was made.
- Public Production is unchanged: deployment `dpl_7EzwXVHFsjG91oGixcWbrfWkFSiy`, source `c57be50d...`.
- User explicitly authorized real tagged rehearsal orders on the review Preview; preserve `[TEST ORDER - ADMIN DELETE]` and do not switch this Preview back to simulation/read-only. The user will manually delete test orders before customer handover. No order was submitted during catalogue diagnosis.
- Browser render verification is still pending: the already-open tab may be stale. Hard-refresh the stable review URL before assessing the repaired menu. Read the latest section of [the Website UI reliability handoff](2026-11-27-website-ui-reliability-next-session.md) before continuing.


## 1 December 2026 — Admin draft preview now deployed

- Private production preview: [Website Admin draft preview](https://flamechick.pages.dev/admin-draft-preview.html). Sign in with an existing Admin/Owner account; after saving in Admin, press **Refresh draft**. It reads the actual unpublished draft, including products, variant prices, drink metadata, categories, deals, modifier pricing, branch availability and schedules.
- It is a separate noindex route. Customer storefront still uses the published catalog; preview has no cart, checkout, Order API, writes or publish controls.
- Staff Admin version 20 is active with JWT verification enabled. Website origin can call only the fixed `catalog_preview` read resource endpoint; database RPCs still enforce Admin/Owner.
- Website merge: `11fa656973549b978e5f8bfecde9755e7caa9042`; Cloudflare deployment: `15669382-a36e-4f07-a4a5-5dff0ea2e5ab`, all stages successful. Website CI run [46686396869](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46686396869) passed.
- Full handoff: [2026-12-01 Website Admin draft preview release](2026-12-01-website-admin-draft-preview-production-release.md).
- Pending: user sign-in/browser acceptance and checking one saved existing draft-field change via Refresh. No test data was created and nothing was published.


## 5 December 2026 — Customer Website category navigation and Deals heading cleanup

- Source changes are isolated on `fix/website-category-nav-scrollspy-2026-12-05`, based on the current Cloudflare Pages Website production source commit `98b37f20ba1839a46c855ea19e8d014baf6a3793`.
- Untitled deal collections no longer render a decorative empty heading pill and divider under the main **Deals** heading.
- The existing sticky horizontal category bar now tracks scroll position for menu categories and Deals. The active tab is marked with `aria-current` and horizontally centered in the strip as the customer scrolls. Tapping a tab still smoothly scrolls to its section and keeps that tab centered.
- Horizontal tab-strip scrolling remains touch-friendly with scroll snapping.
- Existing catalog data, product/deal prices, order payloads, checkout and other apps are unchanged.
- Website static-check coverage is extended; visual browser verification and production deployment follow this review.
- Detailed checkpoint: [5 December category navigation and Deals heading cleanup](2026-12-05-website-category-nav-scrollspy.md).


## 5 December 2026 — Category navigation and Deals divider deployed

- PR [#41](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/41) was merged to the Cloudflare Pages Website production branch at `808e3b761130ec4880aa9575eb3b46a04fe8112f`.
- Website Static Checks run [47506947096](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/47506947096) passed.
- Cloudflare Pages Production deployment `f5b1b778-875b-4741-b2d3-71ad8b8de758` succeeded; all stages completed and the canonical Production pointer references it.
- Customer Website: https://flamechick.pages.dev/
- The blank untitled deal-collection header is suppressed; the sticky category strip follows the menu/Deals scroll position and centers the active category chip. Phone-browser visual acceptance still needs a forced refresh after deployment.
- Detailed record: [5 December category navigation and Deals heading cleanup](2026-12-05-website-category-nav-scrollspy.md).


## 5 December 2026 — Product card and product/deal dialog corrections (pending combined release)

- Current Website UI change batch is staged on `fix/website-product-and-dialog-polish-bundle-2026-12-05`, based on production source `f51ba0e23ebff8434208ed85425827a909522323`.
- Scope includes the product-popup empty-space/typography fix, full-width mobile Add buttons, top-right deal-popup Close, close-on-backdrop for product and deal dialogs, plain **Deal total** wording, and theme-aligned gold Included badges for included deal components.
- No deployment is made yet. The owner asked to collect remaining Website changes and deploy them together in one release. Do not merge/release until the owner confirms the requested change list is complete.
- Detailed checkpoint: [Website Product Cards and Dialog Polish — 5 December 2026](2026-12-05-website-product-and-dialog-polish.md).
- Additional request collected for the same pending batch: make the product-popup header contextual (Choose an option / Customize product / Product details based on the product's actual variant/modifier state), and remove the misleading generic customization fallback description. Staged in PR #42; still not deployed.

## 5 December 2026 — Deal popup sticky Add action (pending release)

- Added an independently scrollable deal-options area and a persistent bottom action footer so long included-item lists do not hide the Add to cart button.
- Footer keeps the deal total and validation message visible alongside the action; mobile safe-area padding is included.
- Feature branch: `fix/website-deal-dialog-sticky-add-2026-12-05`, based on the production Website branch after PR #42.
- Static regression coverage added. This change is not deployed; wait for user approval before merging.
- Detailed checkpoint: [Deal Popup Sticky Add Action — 5 December 2026](2026-12-05-deal-dialog-sticky-add-action.md).
