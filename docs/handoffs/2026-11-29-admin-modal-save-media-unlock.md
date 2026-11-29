# Flame Chick — Admin Popup, Save and Catalog Image Upload Repair

**Date:** 2026-11-29  
**PR:** [#10 — fix(admin): repair shared popup behavior and unlock catalog images](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/10)  
**Production commit:** `d766c293aeaa479614796bf23174458f863d3d9e`  
**Cloudflare Pages deployment:** `a905bbf6-d66c-4c7a-8c00-d47e3d4702db` — success  
**Production URL:** `https://flamechickadmin.pages.dev`

## User issues addressed

1. Catalog and other Admin popups had transparent/incorrect surfaces, oversized layout and poor scrolling.
2. The primary catalog popup Close action could be blocked while saving or after an error.
3. Failed saves placed errors behind the modal and redrew the form, which could discard the values the user had just entered.
4. Product/category/deal image controls were locked in the Primary Catalog Editor.

## Changes delivered

- The primary catalog root now defines the CSS theme variables used by the catalog editor. Its modal is opaque, centered, bounded to 960px, internally scrollable and layered above the workspace.
- The shared native Admin dialogs (`editorDialog` and `staffDialog`) now have opaque white surfaces, bounded height and internal scrolling, including mobile sizing.
- Modal Close is handled before save/busy guards; Escape also closes the primary catalog editor.
- Failed saves now put the error inside the active modal without replacing the form. The entered values remain present so the user can correct an error and try again. The submit button shows “Saving…” while the request is active.
- Product edit captures the current draft revision and all primary catalog form saves check the editor’s revision before sending.
- Image upload, replacement, restore and remove controls are enabled for saved products, categories and deals. New items must first be saved, then reopened before attaching an image.
- The primary catalog now receives the existing user-bound session recovery store.
- Upload recovery records now persist the validated file fingerprint required to reselect the exact same file after an interrupted upload.

## Storage permissions and limits verified

The existing `flame-chick-media` bucket was inspected read-only:
- Public image download; Storage writes remain protected by RLS.
- Existing upload/update/delete policies call the Admin/Owner-only `app_private.can_manage_flame_chick_media()` authorization function.
- Accepted MIME types: JPEG, PNG and WebP.
- Maximum file size: 5 MiB.
- Existing path scopes cover `products/`, `categories/` and `deals/`.

No Storage policy, bucket setting or schema change was made. Image writes still use the existing authenticated Storage client and revisioned catalog commands. Uploads use fresh unique paths and retain the previous image path as a backup; this repair does not delete old Storage objects during replacement or reference removal.

## Verification

- Admin Static Checks PR run [46268823582](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/actions/runs/46268823582): **success**.
- Automated suite: **182 passed, 0 failed**.
- JavaScript syntax checks passed.
- Admin asset and invitation wiring checks passed.
- POS and Rider inline browser scripts parsed successfully.
- Cloudflare Admin Pages build and deploy succeeded for the exact production commit `d766c293aeaa479614796bf23174458f863d3d9e`.
- Published bundle includes updated `/primary-catalog-admin.js`, `/catalog-v3-admin.css` and `/styles.css`.

## Release boundary / remaining manual acceptance

- Only the Admin Pages app was deployed.
- No catalog data, menu data, order data, existing Storage objects, schema, migrations, RLS policies, or Edge Functions were changed.
- No Website, POS or Rider deployment occurred.
- An actual image file was not uploaded as part of this release verification. The feature is enabled, but one authenticated Admin browser upload should still be tried to confirm the live user session and Storage path end to end.
- For a new product/category/deal, save the item first, reopen it, and then upload its image.
- GST remains deferred; the production Free plan remains unchanged.
- Do not access Supabase Logs / Logs Explorer / the prohibited log query.
