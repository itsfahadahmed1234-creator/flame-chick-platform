# POS Favicon 404 Cleanup — 2026-12-04

## Reported issue

The user observed this browser-console message on the production POS:

```text
Failed to load resource: the server responded with a status of 404 ()
/favicon.ico
```

The request is for the browser's conventional root favicon path. The POS currently has no `/favicon.ico` file and no explicit favicon link in its HTML, so the browser falls back to requesting `/favicon.ico` and receives a 404.

This is a cosmetic browser-console issue. It does not affect POS order creation, synchronization, printing, or database operations.

## Agreed fix — deferred to the next planned POS deployment

- Add an explicit favicon link in the POS HTML document, using the existing brand asset:
  `/assets/flame-chick-receipt-mark.svg`.
- Confirm the path is correct in the production Worker asset build and that the browser can load the SVG successfully.
- Acceptance check after the next planned POS deployment: the page uses the Flame Chick favicon and the browser no longer requests a missing `/favicon.ico` (or otherwise receives a 404 for the favicon).
- Bundle this small correction with the next already-planned POS code release. **Do not create a separate production deployment just for this cosmetic issue.**

## Current status and boundaries

- Status: **documented / pending implementation**. No source code has been changed for this tweak yet.
- The existing SVG asset was identified in the POS source at `/assets/flame-chick-receipt-mark.svg`.
- This handoff records the requested change only; it does not authorize a deployment or unrelated POS changes.
- Preserve the production POS Worker, its existing `ASSETS` and `QZ_SIGNING_PRIVATE_KEY` bindings, and the established release workflow.
- GitHub `main` must remain untouched; continue on `release/pos-rider-delivery-optimization-2026-11-28`.
- Do not use Supabase Logs Explorer, log queries, log APIs, log sampling, or Log Ingestion. This absolute prohibition remains in force.
- No Supabase, order, payment, customer, Rider, or production data was accessed or changed for this cosmetic issue.

## Next action

When the next POS code change is being prepared for release, include this favicon link change in the same reviewed change set, run the focused POS asset/build checks, and verify the favicon response after that planned deployment. Do not deploy this tweak independently.
