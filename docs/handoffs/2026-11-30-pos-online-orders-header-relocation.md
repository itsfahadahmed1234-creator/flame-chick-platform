# POS Online Orders header relocation — 2026-11-30

## Production rollout

**Merged and deployed to Production on 2026-11-30.**

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Release branch: `release/pos-rider-delivery-optimization-2026-11-28`
- Pull request [#18](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/18)
- Merge commit: `f3d0c8c34af660c4e2e1477b167022facf3061a2`
- POS Cloudflare Worker: `flamechickpos`, **version 14**
- Version ID: `bb9ccb02-8981-4c5e-b3f0-fda3fa2ab233`
- Production deployment ID: `8c17459e-bd95-4cf7-b5c9-78a622cf0639`, **100% traffic** on version 14.
- Canonical POS URL: https://flamechickpos.itsfahadah1234.workers.dev
- No Supabase, database, Order API or Rider changes.

## User-requested layout

- Removed the visible boxed `Online Orders` title/subtitle strip completely.
- Relocated the existing Live/Refreshing/Fallback/Offline status light and refresh icon into a small, transparent, right-aligned toolbar at the top of the Online Orders page, directly below the global navigation. This aligns them with the right-hand/top Online indicator area shown in the user's screenshot.
- No additional section, card, or panel was introduced.
- Preserved the existing global `.top` navigation height of **68px** and did not alter any navigation control dimensions.
- Status/count text remains in a visually hidden `aria-live` region so existing status updates and screen-reader announcement behavior are retained.
- The three kanban columns now start directly under the compact toolbar and reclaim the removed vertical space on desktop.
- On narrow screens the toolbar is reduced to 28px and the existing single-column/mobile board behavior remains unchanged.

## Verification

- PR-specific workflow [46468686795](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46468686795) passed the dedicated sound/status/layout regression tests, full POS Cloudflare/UX suite, asset build and Wrangler dry-run.
- PR-specific workflow [46468686794](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46468686794) passed offline History and Order API regression checks.
- Release-wide POS Worker workflow [46468806249](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46468806249) passed all steps, including the Worker deployment.
- Release UI workflow [46468806143](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46468806143) passed the dedicated POS tests, build and dry-run.
- Release offline-history workflow [46468806095](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46468806095) passed.
- Release Rider/Delivery workflow [46468806080](https://github.com/itsfahadah1234-creator/flame-chick-platform/actions/runs/46468806080) passed.
- Cloudflare metadata independently confirms version 14 and 100% traffic.

## Scope and safety

- No production orders, customers, payments or delivery tasks were created or changed.
- No database migration or Supabase Edge Function deployment.
- No incoming-order chime behavior, Realtime behavior, offline sync behavior, Rider panel or website checkout changes.
- No Supabase Logs Explorer, log-query system, or Log Ingestion access.
- Supabase Free plan, current services and GST deferral are unchanged.
