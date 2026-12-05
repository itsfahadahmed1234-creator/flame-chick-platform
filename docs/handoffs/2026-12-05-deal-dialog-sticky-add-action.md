# Deal Popup Sticky Add Action — 5 December 2026

**Status:** Implemented on a dedicated Website feature branch for review. Not merged or deployed.

## User request

When a deal includes a long list of included items, the Add to cart action must stay visible in the popup. Customers should not have to scroll to the bottom of a long options list to find the action.

## Implementation

- The deal configurator renders its title, variant choices, included-item groups, modifier details and deal quantity inside a dedicated independently scrollable content area.
- Deal price summary, validation status and Add to cart/Continue action are grouped in a separate non-scrolling footer.
- The popup uses a bounded responsive height and a flex-column layout; the footer remains visible while the options list scrolls.
- The footer accounts for mobile safe-area insets and remains part of the same dialog, so existing backdrop close, keyboard controls, option selection, pricing estimates and order payload behavior are unchanged.

## Scope and safety

Only the customer Website deal configurator, Website CSS, static regression tests and handoff notes are changed. Catalog data, deal pricing, cart payload, checkout, backend, Supabase records, Admin, POS, Rider and deployment configuration are unchanged. No orders were submitted. No Supabase logs or Log Ingestion were accessed.

## Branch

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Base production branch: `work/website-reliability-phase1-review`
- Feature branch: `fix/website-deal-dialog-sticky-add-2026-12-05`

The user has not yet requested deployment of this new change. Keep production untouched until explicitly authorized.
