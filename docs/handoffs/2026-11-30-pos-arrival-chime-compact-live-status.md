# POS arrival chime and compact Online Orders status — 2026-11-30

## Production rollout

**Merged and deployed to Production on 2026-11-30.**

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Release branch: `release/pos-rider-delivery-optimization-2026-11-28`
- Pull request [#16](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/16)
- Merge commit: `58130f07294be084c27ae4465b8a0bc9128c4de2`
- POS Cloudflare Worker: `flamechickpos`, **version 13**
- Version ID: `66d8fbd8-532f-4c50-9357-a90e013ef0db`
- Production deployment ID: `a9273b73-3fa5-4c8e-9c36-8133f00a4a86`, with **100% traffic** assigned to version 13.
- Canonical POS URL: https://flamechickpos.itsfahadahmed1234.workers.dev
- Supabase Order API and database were not changed.

## Delivered

### Incoming Website order sound

- Replaced the old short two-pitch alert with a rising three-note, bell-style chime with soft octave overtones.
- Phrase lasts approximately 1.2 seconds versus the prior 0.30-second beep.
- Existing enable/disable preference, Test Sound control, user-interaction audio unlock, deduplication by unseen Website order ID, and pending-alert behavior are retained.
- POS-origin orders and later status changes remain silent.

### Compact Online Orders connection controls

- Removed the long `Realtime active · event-driven updates` and `Connected · manual refresh available` labels from the visible toolbar.
- Added a small status light and short label in the existing top-right Online Orders header; no new panel or section.
- States:
  - Green: `Live` — private Realtime channel connected; the existing 2-minute safety refresh remains.
  - Yellow: `Refreshing` or `Fallback` — refresh in progress or automatic polling fallback.
  - Red: `Offline` or `Connection issue`.
  - Neutral: `Connecting` or `Sign in`.
- Detailed explanation is retained in the status tooltip.
- Replaced the wide text Refresh button with a compact accessible refresh icon; it spins and disables while the inbox refresh is running.
- Reduced header spacing and reclaimed vertical space above the order columns on desktop. Existing responsive mobile behavior remains in place.

## Tests and deployment verification

All final checks passed:

- POS arrival chime and compact status dedicated workflow: [run 46466049254](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46466049254) — success.
- POS offline History / Order API regression: [run 46466049124](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46466049124) — success.
- Isolated POS/Rider release regression: [run 46466049242](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46466049242) — success.
- Cloudflare POS production release: [run 46466049442](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46466049442) — success. POS tests, asset build, Wrangler dry-run and Worker deployment all passed.
- Cloudflare API metadata confirms Worker version 13 and 100% traffic.

## Safety / scope

- No production orders, customers, payments, delivery tasks or menu records were created or changed.
- No database migration, Order API deployment, Rider behavior or website checkout changes were made.
- No Supabase Logs Explorer, log-query system, or Log Ingestion was accessed.
- Supabase Free plan and existing POS/Rider infrastructure remain unchanged.
- GST remains deferred.
