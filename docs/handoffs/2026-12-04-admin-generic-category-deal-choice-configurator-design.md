# Generic Category-Based Deal Choices — Admin Design Handoff

**Date:** 2026-12-04  
**Status:** User-approved design decisions; implementation is intentionally deferred until Website/Admin catalog connection and image workflow work are completed.  
**Scope:** Future Admin Menu → Deals configuration, published Website choice UI, authoritative order pricing, POS/receipt display and validation.

## Purpose

Replace the current Burger-specific choice configuration with one reusable category-based deal choice system. Admin must be able to choose eligible products and their individual variants for a deal component group, set a deal-specific surcharge for each variant, and control exactly what customers may select. Do not rebuild the Admin panel or create another catalog editor; extend the existing primary Menu workspace and its secure command/RPC architecture.

## Agreed Admin experience

The configuration hierarchy is:

**Deal → Deal variant → Component group → Source category → Product → Variant.**

1. Admin selects a source menu category for a choice group. Start with one source category per choice group unless a later user decision expands this.
2. The product list shows each product only once. A chevron/expand control and an options count signal that the product contains variants.
3. Expanding a product reveals its individual variants. Each variant has its own enabled/disabled checkbox and surcharge field.
4. Admin explicitly enables each variant that may be selected in that deal variant. The customer-facing list is the saved allow-list, not the entire live category.
5. A blank surcharge means **Rs 0 / Included**. Surcharge is non-negative, PKR, and specific to the deal variant; do not copy the product's standalone menu price into the deal.
6. The same reusable editor must work for future categories such as Chicken Burgers, drinks, sides and chicken products. It must not be hard-coded to the word "Burger".
7. New products or variants added to the source category later are not silently added to an existing deal. Admin deliberately enables each new variant and assigns its surcharge.

The same product is never repeated as a separate row for each variant in the initial product list. The variant controls are nested inside the expanded product.

## Agreed customer experience

1. A product appears once in the customer choice list.
2. If it has more than one enabled variant, show an arrow/chevron plus a cue such as "2 options". Selecting the product opens a focused product-specific variant popup/dialog (bottom sheet on mobile; dialog on desktop). It must not navigate away from the deal configurator.
3. Products with one enabled variant can still be expanded or clearly selected; the customer must understand what is being chosen.
4. Each variant option shows its name and deal-specific surcharge, for example "Included" or "+ Rs 100".
5. A quantity control is provided for each selected variant. Customers can mix different products/variants and can select the same product/variant more than once.
6. These two abilities are both **allowed by default**: repeat a choice and mix different choices. The required group quantity remains fixed. For a two-burger group, the customer must choose exactly two units, such as Smash Double × 2 or OG Crunch × 1 plus Smash Double × 1.
7. Surcharge is charged for every selected unit. Example: Nashville + Rs 100 selected twice adds Rs 200. Different variant surcharges are multiplied by their own selected quantities.
8. Only explicitly enabled and currently eligible choices are shown. The browser must never be authoritative for the surcharge or final order total.

## Product, category and variant lifecycle rules

| Main-menu change after deal configuration | Required deal behavior |
|---|---|
| Product becomes inactive | Its saved variants become unavailable to customers; retain the saved configuration and surcharge in Admin. |
| One variant becomes inactive | Only that variant becomes unavailable; other valid variants of the product remain available. |
| Product is moved to another category | **Keep its previously enabled deal variants** if the product remains active. Show a clear Admin warning that the product is no longer in the original source category. Do not silently remove it or erase its surcharge. |
| A new product is added to the source category | Do not auto-add it. Show it as a new eligible product for Admin to enable deliberately. |
| A new variant is added to an already configured product | Do not auto-add it. Mark it as new/unconfigured and let Admin enable it and assign an explicit surcharge. |
| Product/variant is reactivated | Its prior deal selection may become available again if the saved references remain valid and all other eligibility rules pass. |
| Product/variant is permanently deleted or its reference is broken | Flag it for Admin repair. Prefer deactivation/archiving over hard deletion to preserve historical orders and references. |

**Category semantics:** the category is the original source used to discover products when configuring the group. The saved enabled product/variant rows are a durable, explicit deal allow-list. Category membership is not a live filter that silently deletes prior choices.

Admin warnings are informational and must not clear or rewrite saved choices, quantities, or surcharges. A deliberately removed choice should require an Admin action.

## Availability, validation and publication

- Only active, valid, selectable variants satisfying the current catalog's existing eligibility rules can be offered to customers.
- A product-level inactive state makes all its configured variants unavailable; a variant-level inactive state affects only that variant.
- The choice group retains its fixed required quantity. Repeated selections count as separate units.
- Before publication, validate every deal variant and group against its currently valid allow-list. Block publication when a required group has no eligible choice or cannot satisfy its required quantity.
- If exactly one valid choice remains and repeats are allowed, it can satisfy the quantity. If repeats are disallowed in any later explicitly supported group, validate the available distinct choices and per-option limits against the required quantity.
- A category-move warning alone does not block publication if the explicitly saved product/variant remains active and valid.
- Saved Admin changes remain draft-only. The public Website must consume only the immutable published catalog snapshot. Publishing remains a separate, explicit action and must not happen as a side effect of saving a deal or uploading an image.

## Pricing and order trust boundary

- Deal base price remains fixed for the configured deal variant.
- Variant surcharge is per selected unit, in PKR, and may differ for the same variant across different deals or deal variants.
- Customer selection quantities are bounded by the component group's required quantity and any configured per-option limit.
- Website may show a calculated estimate for usability, but the Order API must resolve the published deal, enabled product/variant IDs, group quantities, and per-unit surcharge from the published catalog and recompute the authoritative total.
- Reject stale, inactive, disabled, cross-category-unapproved, or tampered option IDs and reject totals that do not reconcile. Do not accept surcharge or total values supplied by the browser as truth.
- Ensure the confirmed selection and per-unit surcharge are preserved through order records, POS, history and receipt display. Historical orders must retain their order-time item/variant/surcharge snapshots if the catalog changes later.

## Existing implementation state (must be re-audited before coding)

- The Admin is the simplified primary catalog workspace introduced in PR #28. Extend it; do not restore the retired V3 draft editor or add another Admin area.
- Current Admin source has a Burger-specific multi-choice editor. The editor presently restricts its allowed customer choices to included pricing with zero surcharge; there is no user-approved general product-category/variant surcharge editor yet.
- Existing Website V3 deal-view/configurator has category-driven Burger-slot behavior and repeat limits. It is not yet the agreed general product-once → expand → variant selection interface with mixed/repeated variant quantities and per-unit surcharge pricing.
- Existing schema and snapshot surfaces include `dealComponentGroups`, `dealComponentOptions`, and `dealVariantComponentOptions`; inspect actual constraints, write RPCs, validator, publisher/compiler and order-pricing code before designing any schema migration. Do not assume the current schema supports non-zero unit surcharge just because a field exists.
- The future implementation must cover the complete pipeline: Admin validation/UI and secure write command; database constraints/RPCs; published V3 snapshot contract/validator and publication checks; Website deal model/configurator and customer UX; Order API pricing/validation; POS order rendering/history and receipt; audit/recovery; tests.
- Writes remain through the authenticated finite Staff Admin command/RPC allow-list. No browser PostgREST CRUD, no service-role key in frontend, no direct public writes.
- Inspect and update all documentation/specs/contracts so Admin, Website, Order API and POS agree. Preserve unrelated product/category/variant data and historical orders.

## Existing deals to protect

Read-only review on 2026-12-04 at draft revision 122 established:
- **Flame Feast** (ID `90899197-8bf3-4b1e-af73-9c358b678def`) already contains one Burger group with OG Crunch, The Injector and Nashville Fire, each Regular and included in the fixed price. Do not rewrite or simplify it during the future migration.
- **Flame Duo** (ID `c2829d2f-f677-4e4f-8975-1d5bec15ecc8`) had a generic deal-only Burger choice and two other fixed groups at inspection time.
- **Flame Hour — Quarter Broast + Burger + Cold Drink** (ID `ead9e533-a775-469a-bbae-d120d358ac1a`) had a generic deal-only Burger choice plus fixed Quarter Broast and drink groups at inspection time.
- These inspections were read-only; no catalog records were saved or modified. Do not silently edit these deals when implementing the reusable editor. Any migration/backfill must preserve their existing semantics and receive separate approval before production data changes.

## Required delivery sequence

1. Re-read latest `PROJECT_HANDOFF.md` and current Admin/Website/Order API/POS source; inspect schema and applied migration ledger. Do not rely on old assumptions.
2. Design and review the schema/command/snapshot shape before writing code. Use existing tables and contracts where safe; do not create duplicate catalog structures.
3. Implement the reusable Admin hierarchy and exact validation in the existing Menu workspace.
4. Implement matching Website product-once/variant-expansion UI and repeat + mixed selections, quantity enforcement, live surcharge calculation and clear errors.
5. Implement server-authoritative validation and per-unit surcharge calculation; update persisted order snapshot, POS, history and receipt so no part of the pipeline drops the choice detail.
6. Add lifecycle warnings and publication validation for inactive, moved, new, deleted and reactivated products/variants.
7. Add unit, integration, contract and end-to-end tests for fixed and selectable groups, exact quantities, mixing, repeats, surcharges, stale/tampered selections, inactive/moved/new/removed records, catalog publication and POS receipt fidelity.
8. Review CI, security grants/RLS, rollback compatibility and production branch diffs. First prove on isolated branches; only apply migrations or modify production catalog after explicit review/approval.

## Non-negotiable project guardrails

- Modify the existing apps; do not rebuild.
- Do not modify `main`; work on isolated task branches and reviewed PRs.
- Keep Supabase Free. Do not create a second/staging Supabase project without approval.
- Never use Supabase Logs Explorer, log-query APIs, Log Ingestion or log drains. This restriction is absolute.
- Do not seed production menu rows or test orders.
- Do not publish/rollback the catalog, change production records, or upload/delete Storage objects without explicit authorization.
- Preserve existing deal prices and fixed component quantities unless the user approves a change.
- GST remains deferred.

## Immediate dependency

The production Website ↔ Admin auto-publication workflow is now implemented and deployed. The user approved that every successful Admin Save immediately publishes the fully verified final catalog revision to the real customer Website. The first publication is handled by a one-time signed-in Admin/Owner Menu bootstrap, locked to the exact approved draft revision 122 and verified current publication #2 / revision 92. This bootstrap fails closed if any revision, publication identity/hash or pending-recovery condition differs. Afterward every successful Save publishes its exact final revision. No separate Publish button or preview page is added.

PR #35 (automatic publishing) and PR #36 (guarded initial baseline bootstrap) are merged and deployed to Admin Production. See `docs/handoffs/2026-12-04-website-admin-and-image-workflow.md` for deployment IDs and the remaining one-step Admin activation: refresh `https://flamechickadmin.pages.dev/` and open Menu once in the signed-in Admin/Owner session. Only after that initial baseline is live and accepted should work begin on this generic deal configurator.

