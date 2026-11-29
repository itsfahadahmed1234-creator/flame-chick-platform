# Flame Chick Admin — Primary Catalog Editor Continuation (NOT Catalog V3 Draft)

**Date:** 2026-11-29  
**Next task:** Build the main Admin Panel Catalog Editor tabs so Admin/Owner can manage the actual Flame Chick menu.  
**Important:** This task is explicitly **not** to continue or extend the separate “Catalog V3 draft” workspace.

## 1. User direction and intended outcome

The next work session must focus on the primary menu editor in the existing Admin Panel. The user wants to control menu content from those main editor tabs: item/product names, descriptions, pictures, categories, subcategories, prices, sizes/options and the related menu structure.

The primary scope is:

- **Menu & Products:** create/edit/archive menu items; English and Urdu names; descriptions; category/subcategory; current image and safe replacement/restore; active/available/featured status; display order; single price or multiple size/portion variants.
- **Categories:** create/edit/archive categories; English and Urdu names; image; visibility and display order.
- **Subcategories:** parent category, English/Urdu labels, visibility and order; maintain the POS category-filter relationship.
- **Deals & Offers:** deal title/type/description/image/price/order/visibility and their bundle components, quantities, fixed choices, drink options and schedules. Existing order-linked components must be preserved.
- **Related catalog controls:** modifier groups/options (extras, toppings, sauces where applicable), per-size pricing rules, drink-size options and branch availability, only after the existing schema and approved menu rules have been mapped.

The user is asking for a single primary editor that will eventually control the restaurant menu used by the Website and POS. Do not create a second, competing menu database.

## 2. Explicit distinction from Catalog V3 Draft

The current sidebar has a distinct **Catalog V3 draft** workspace. It is not the requested next task.

- Do not make the Catalog V3 Draft tab the user-facing menu editor.
- Do not spend the next task extending its UI, importer or V3 media workflow.
- Keep its existing code, tables, RPCs, media work and handoffs as technical reference only.
- Reuse an existing backend command or data contract only after proving that it is appropriate for the primary editor and does not force the user back into the V3 Draft workspace.
- Do not create duplicate catalog tables or duplicate menu records to avoid the V3 UI.

The new primary editor must be designed as the main Admin navigation experience (Menu & Products, Categories, Deals & Offers), not as a renamed V3 Draft panel.

## 3. Verified Admin production baseline (2026-11-29)

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`.
- Production source branch: `cloudflare/admin-production`.
- Latest Admin production source deployed: `b88b904e4475cbdaef51812dae8baae2aef14b89`.
- Admin Panel: https://flamechickadmin.pages.dev
- Cloudflare Pages project: `flamechickadmin`, root `apps/flame-chick-admin`.
- Latest verified Pages production deployment: `fcb11daa-3db1-4b2f-a531-b0ed0d37af52`, deployed from the commit above with all build/deploy stages successful.
- Supabase project: `adkrxfnawdiljhjaavnj`, Mumbai `ap-south-1`, Free plan.
- `flame-chick-staff-admin` is active at version 12 with `verify_jwt=true`.
- Production Admin access is Admin/Owner only. The Admin account is active. Staff & Riders is working; the new Rider invitation for `yourownfahad@gmail.com` was accepted and the Rider role is active for Main.
- Dashboard and Staff & Riders are enabled. Delivery Areas is a separate enabled operational settings page.
- Do not alter the Website, POS, Rider panel, delivery workflows, payments, order lifecycle or QZ printing while building the primary catalog editor.

## 4. What exists in the current Admin source

The current `apps/flame-chick-admin/index.html` already contains the main navigation/pages for:

- Menu & Products
- Categories (including Subcategories)
- Deals & Offers

The existing `app.js` also contains old editor UI/forms for those entities. The forms already show useful field requirements such as:

- Product: English/Urdu name, English description, category/subcategory, sort order, active/available/featured, single or multiple variant prices and image controls.
- Category: English/Urdu name, sort order, visibility and image controls.
- Subcategory: English/Urdu name, parent category, order and active state.
- Deal: title/type/description/price/order/availability, bundle components and image controls.

However, `bootstrap()` currently enables only `dashboard`, `staff`, `catalog-v3` and `delivery`. The main Menu & Products, Categories, and Deals & Offers pages are still disabled. The Website Images and Website Settings pages are separate disabled modules.

**Important source-level blocker:** the old editor save/delete handlers still issue direct browser PostgREST writes to tables such as `products`, `product_variants`, `categories`, `subcategories`, `deals` and `deal_components`; old media/settings handlers also write through direct table/Storage calls. Do not simply remove the disabled state or expose these old handlers. First replace/refactor them behind the secure server-side authorization and command boundary.

The current Admin dashboard browser snapshot on 2026-11-29 showed the navigation and staff workspace. It did not constitute functional acceptance of the disabled catalogue tabs.

## 5. Architecture and safety requirements for the primary editor

1. **Authorization:** every read and write must verify the signed-in user and active restaurant-wide Admin/Owner role on the trusted server/database side. Do not trust browser-supplied role, user ID, restaurant ID or branch scope.
2. **No secret keys in the browser:** only the publishable key and the signed-in user's JWT may be used by the Admin frontend. Never expose `service_role` or secret keys.
3. **Server-side writes:** use a finite, validated, authenticated server/RPC command surface. Preserve transaction boundaries, idempotency/request IDs, optimistic revision checks, audit history and bounded payloads. No generic browser table CRUD.
4. **History safety:** do not hard-delete products, variants, categories, deals or components that are referenced by previous orders or immutable snapshots. Archive/deactivate where appropriate and preserve historical names, prices and item snapshots.
5. **Pricing integrity:** prices must be resolved and validated by trusted backend logic. Distinguish NULL/unpriced draft values from an intentionally free numeric zero. Preserve product variant identity and deal component references.
6. **Images:** item/category/deal imagery is part of the catalogue editor. Keep it distinct from promotional website hero/about/slider assets in the separate Website Images module. Use the existing `flame-chick-media` security model only after reviewing it; do not invite or upload real menu images until browser-level upload, replacement, recovery, restore and safe-cleanup tests pass.
7. **Publication/live state:** saving an editor change must not silently alter the live Website/POS menu. Map the existing draft/publication flow and both Website/POS consumer contracts before designing the publish action. No publication pointer changes or live menu cutover during the initial editor implementation.
8. **Branch scope:** catalog authoring is restaurant-wide unless a specific field is intentionally branch-scoped (e.g. branch availability). Do not turn all menu prices into per-branch prices without verifying the intended model.
9. **Performance:** use bounded paginated reads and focused mutations. Do not introduce full-table scans or broad repeated polling.

## 6. Menu source of truth and fixed rules

Use `docs/handoffs/2026-11-23-newly-published-menu-catalog-spec.md` as the authoritative menu transcription/rule reference. Do not invent missing descriptions or item compositions.

Important already-confirmed rules include:

- Whole Chicken Broast has three separate products: Simple Injected (Rs. 2,499), Nashville (Rs. 2,699) and Cheetos Butter (Rs. 2,799); do not collapse these into one flavour selector.
- The Smash is one product with Single Patty (Rs. 799) and Double Patty (Rs. 999) variants.
- Deal components and displayed labels follow the fixed-composition rules in the menu spec; do not introduce substitutions or customer choice where the spec says the contents are fixed.
- Platter's description stays blank until the restaurant supplies it.
- **GST/tax implementation remains deferred.** Do not add tax fields, calculations or checkout tax logic.

## 7. First steps in the next chat

1. Read this handoff, the root `PROJECT_HANDOFF.md`, the current Admin continuation handoff dated 2026-11-28 and the newly published menu specification dated 2026-11-23.
2. Reconfirm the current production branch and inspect the exact Admin HTML/JS/CSS pages and old handlers. Map each visible editor field to the current database columns and the existing trusted RPC/Edge Function contract.
3. Inspect relevant existing catalog tables, constraints, functions, RLS/grants and media policies with narrow read-only metadata/source inspection. Do not use Supabase log systems.
4. Produce the main Catalog Editor plan and the minimal secure API/data changes needed. Reuse existing proven commands where appropriate; do not create parallel schemas.
5. Implement in a new isolated branch created from the current production Admin source (suggested: `work/admin-primary-catalog-editor`). Run static and focused automated tests plus disposable-environment integration tests where needed. Keep `cloudflare/admin-production` unchanged until a separately reviewed promotion.
6. Do not apply a Production migration, change Production data/Storage, deploy Edge Functions/Pages, publish the menu or change Website/POS consumers without explicit approval at the relevant release gate.

## 8. Out of scope for the first primary-editor task

- Catalog V3 Draft UI/importer/media workspace as the main editing experience.
- Orders management; POS remains the operational order workflow.
- Promotional Website Images (homepage hero, About imagery, menu slider) and Website Settings/contact/footer; these are separate Admin modules.
- Delivery dispatch/areas and Rider workflows.
- GST/tax implementation.
- Customer Website/POS cutover or live publication until compatibility is reviewed.

## 9. Absolute Flame Chick safety rules

- **Never use Supabase Logs Explorer, `query_logs`, log-query APIs, log ingestion, log drains, or any indirect log retrieval. Zero usage.**
- Do not touch the historical 102 GB log query or Log Ingestion.
- No paid-plan upgrade. Keep the existing Free-plan constraint unless the user explicitly approves otherwise.
- No secrets in chat or browser code.
- Preserve order/payment/audit history.
- Work only within the explicitly requested Admin catalog scope.

## 10. Ready-to-use new-chat opening

> Continue Flame Chick Admin from the repository handoffs. The next task is the **main Admin Catalog Editor tabs (Menu & Products, Categories/Subcategories, Deals & Offers)**, not the separate Catalog V3 Draft workspace. Read `PROJECT_HANDOFF.md` and `docs/handoffs/2026-11-29-admin-primary-catalog-editor-continuation.md` first. Audit the existing disabled tabs and their direct-REST handlers; do not simply enable them. Build the secure primary editor so I can manage menu item names, descriptions, photos, categories, variants/prices, deals and related settings. Keep Production unchanged until separately approved. Do not touch any Supabase logs or the 102 GB query.
