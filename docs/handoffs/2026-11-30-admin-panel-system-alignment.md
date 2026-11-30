# Flame Chick Admin — System Alignment & Bug-Fix Checkpoint

**Date:** 2026-11-30  
**Work branch:** `work/admin-panel-system-alignment`  
**Source commit used for the latest UI preview:** `bc2f681c5ebef0dddd4ba12056d579514c83137c`  
**Latest branch head after pinning preview CORS:** `1ad5b5f7fe486b3022663583eebe607905c1293c`  
**Preview:** `https://00c5728b.flamechickadmin.pages.dev`  
**Preview deployment:** `00c5728b-65bb-42fe-ba71-a4027e9936fd`

## 1. Scope and production boundary

This checkpoint addresses the Primary Admin Catalog Editor and the navigation that surrounds it. It remains a source-only repair on an isolated branch plus a Cloudflare Pages preview.

- No merge to `cloudflare/admin-production`; no change to `main`.
- Production Admin URL `https://flamechickadmin.pages.dev` remains on its current deployment.
- Pages project `flamechickadmin` still has production branch `cloudflare/admin-production`.
- No Website, POS or Rider source/deployment changes.
- No catalog writes, test products, menu imports, image uploads/deletions, or publications were made.
- No database migration was applied in this stage. The existing migration `20261130032937_flame_chick_admin_drink_branch_commands_v1` was applied in the preceding stage and remains recorded in Production.
- Supabase remains on Free plan; GST remains deferred.
- Supabase Logs Explorer, query_logs, log-query APIs, Log Ingestion, drains and telemetry were not accessed.

## 2. Admin organization

The sidebar is grouped into:
- Overview — Dashboard
- Menu Management — Menu & products, Categories, Extras/toppings/sauces, Deals & offers
- Operations — Delivery areas
- Team — Staff & riders
- Advanced — Catalog V3 draft

Unsupported/disabled placeholders for Orders, Website images and Website settings were removed from the visible sidebar rather than presented as working modules. Catalog V3 remains a separate advanced workspace.

A separate Drinks & Volumes tab was removed. Drink sizes are product variants in the existing catalog model. Each size has its own label, variant kind and sale price on the product variant. The variant kind UI now labels `volume` as “Volume / drink size” and explains that the Website and POS use the variant price. The unused `drink_options` metadata API is no longer surfaced as an editor.

## 3. Reported editor failures

### Branches modal and stuck button
- Removed the undefined `included` reference that could throw while rendering the Branches modal.
- The loading flag is now reset in a `finally` path, with render recovery on failure.
- Branch product/variant controls remain disabled until the branch is explicitly selected.
- Inactive branch overrides require explicit selection to reset; unselected branches are excluded from the save.
- The modal explains the inclusion and reset behavior.

### Editor navigation trap
- The primary catalog workspace exposes `canSwitch(page)`.
- The Admin `nav(p)` handler checks the editor state before changing the selected sidebar item or visible page.
- If an editor is open, navigation is refused in place and a message explains that the unsaved editor remains open. This avoids switching pages and then trapping the user in a hidden editor state.

### Product Edit popup
- The Branches modal render crash and navigation trap shared the same primary editor state and made other editors appear broken. These paths are corrected in source.
- Popup save/close behavior from the prior Admin fixes remains unchanged.

### Flame Hour / Injector validation
- Variant linkage checks that the selected variant is a member of the selected product's own `variants` array; it no longer depends on a redundant nested `variant.product_id` field.
- Existing deals do not run new-component validation just because their metadata form was submitted.
- If the component list and Flame Hour schedule are unchanged, the title/description/price/order/active fields are updated using the existing deal and its exact existing variant. The code reads the deal back and verifies it without rewriting components, mappings or schedules and without temporarily deactivating the bundle.
- If the component structure actually changes, it still validates the selected active product and active linked variant, then uses the existing protected deactivate/component/mapping/schedule/restore/read-back sequence.

## 4. Draft vs customer Website behavior

The primary catalog editor saves to the unpublished catalog draft. The live Customer Website and POS continue using the current publication until a separate publish/cutover action occurs. Production was previously inspected read-only: current draft revision was 115 while the current publication was publication 2 at draft revision 92 (published 2026-11-23). This accounts for draft image changes not appearing on the Customer Website.

A clear warning was added to the main catalog editor: product edits and image changes are not automatically live. No publish button or automatic publication was added, and no draft content was published. Storefront publication and media cutover remain separate work requiring a review of the full published catalog and explicit approval.

## 5. Staff Admin and preview access

- Staff Admin Edge Function is active at version **16** with `verify_jwt=true`.
- Its CORS allowlist contains the exact preview origin `https://00c5728b.flamechickadmin.pages.dev` plus existing exact origins. No wildcard was added.
- The new origin policy file was matched byte-for-byte against the reviewed GitHub branch blob before the Edge Function deployment.
- Existing secured catalog action allow-list remains present.
- No service-role key was exposed to the browser.

## 6. Focused verification

A local in-tool JavaScript test harness executed the current Admin source and these test files:
- `tests/primary-catalog-admin.test.mjs`
- `tests/admin-navigation-access.test.mjs`
- `tests/catalog-admin-api.test.mjs`

Result: **55 tests passed, 0 failed.** Primary Admin, app shell and Staff Admin action-map JavaScript parsed. Specific integrity checks confirmed:
- no separate Drinks UI or navigation route
- navigation guard runs before the active page changes
- undefined Branches modal variable is absent
- title-only deal fast path is present
- structural deal changes still invoke active product/variant validation
- unchanged deals do not invoke new-item component validation
- draft publication warning is present
- no direct table CRUD was introduced in the primary editor

This was not a standard Node CI or GitHub Actions run. The Cloudflare Pages preview deployment did complete all five stages successfully (queued, initialize, clone, build, deploy).

## 7. Remaining acceptance boundary

The preview uses the **Production Supabase database**. The UI has been built and backend CORS is configured, but a signed-in manual browser session and all interactive behaviors have not yet been independently verified after this deployment.

Safe first tests are read-only:
1. Sign in with the existing Admin account.
2. Open Menu & products and inspect a product, its Edit popup and Branches modal.
3. Open Deals & offers, inspect Flame Hour, and confirm editing its title alone leaves components and active schedule unchanged before any save is attempted.
4. Inspect beverage variants under the actual beverage product; sizes and prices should be product variants, not a second Drinks screen.
5. Inspect the draft/live warning and confirm no menu is automatically published.

Do not create dummy catalog items, change real branch availability for experimentation, or save test values to Production. Any deliberate save will affect live draft catalog state and may become customer-facing if later published. Write-path testing should use an isolated DB or be separately authorized with actual intended values.

## 8. Next gate

Collect the user's signed-in browser feedback on the preview. Fix any remaining UI/runtime issues on this branch and rerun tests. Do not merge, deploy to the production Admin URL, or publish the catalog until separately approved.
