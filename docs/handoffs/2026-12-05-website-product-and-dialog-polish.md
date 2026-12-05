# Website Product Cards, Product/Deal Dialog Polish — 5 December 2026

**Status:** Combined Website UI corrections staged on a feature branch. Not merged or deployed. Wait for the owner's final list of Website changes before releasing the combined batch.

## User-reported changes collected

1. Product-customization modal is too tall with a large blank region beneath Add to cart.
2. Product-customization text hierarchy is too small and visually flat.
3. Product-card Add buttons on mobile are too narrow.
4. Deal-popup Close button sits at the left; it should be at the top-right.
5. Clicking the dimmed transparent area outside either modal should close it.
6. The deal popup label "Current estimate for 1 deal(s)" is unnecessary for the current fixed/included pricing and should use plain wording.
7. Included components in deal configuration should stand out using the Flame Chick theme.
8. Product-popup header should be contextual: avoid saying “Customize product” for products with no customizable choices.

The separate navigation/empty Deals-divider change has already been released. This feature branch starts from the latest production Website source, including that category navigation fix.

## Changes staged

- Product modal now sizes to its actual content, with a bounded maximum height and an inner scroll area for genuinely long forms.
- Product modal title, description, price, quantity, and primary action use a stronger mobile type hierarchy. The customer-facing price label is **Price**.
- Products with no custom options no longer show the redundant "Selections are ready" status line. Configurable products retain accessible status/validation.
- Product-popup header now reflects the actual state: **Choose an option** before a required variant selection, **Customize product** only when modifier groups exist, and **Product details** when no customization is available. The generic fallback description that incorrectly promised customization is omitted when no product description is published.
- Mobile product-card Add buttons fill the card's available width and have a more usable touch height.
- The deal dialog header aligns the Close button to the upper-right.
- Clicking only the actual backdrop area outside the modal rectangle closes the product/deal dialog. Clicks within blank content areas or on controls do not trigger backdrop close.
- Deal total label is **Deal total**, replacing "Current estimate for N deal(s)". This changes display wording only; the existing non-authoritative price estimate, server-side price validation, surcharge calculation and order payload remain unchanged.
- Components with `pricingTreatment: INCLUDED` receive a separate gold Included badge and subtle warm-gold surface, while surcharged/standalone choices keep their published price labels and existing pricing logic.

## Scope and safety

Only the existing customer Website UI scripts/styles and static regression coverage are changed, plus handoff documentation and the static-check branch trigger. Catalog data, product/deal prices, publication pointer, order/cart payloads, checkout, Supabase schema/records, Admin, POS, Rider, secrets and Production settings are unchanged. No order was submitted. No Supabase log query, Logs Explorer, Log Ingestion or log drain was accessed.

## Branch

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Base: `work/website-reliability-phase1-review`
- Base checkpoint: `f51ba0e23ebff8434208ed85425827a909522323`
- Feature branch: `fix/website-product-and-dialog-polish-bundle-2026-12-05`

The owner requested a single future deployment after collecting further UI changes. This branch must remain undeployed until the owner confirms the list is complete and explicitly authorizes the one combined production release. Run Website static checks and review all final changes before merging.
