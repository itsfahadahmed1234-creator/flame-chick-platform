# Flame Chick Admin — Product Options & Flexible Deal Scheduling

**Date:** 2026-11-30  
**Work branch:** `work/admin-product-variant-deal-scheduling`  
**Base branch:** `work/admin-panel-system-alignment`  
**Pull request:** [#17 — Admin catalog: simple product options and flexible deal schedules](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/17) (draft; not merged)  
**Latest branch head (2026-12-01):** `12ae2e78540d495bce56c654c977369750717ff7`  
**Previously deployed Admin preview:** `https://55250e21.flamechickadmin.pages.dev` (alias: `https://work-admin-product-variant-d.flamechickadmin.pages.dev`; predates the guided type-first editor commits below and is not acceptance evidence for the current head)  
**Preview deployment:** `55250e21-9345-4fb1-9af8-9d782f5418c7` (all five stages succeeded)  
**Staff Admin Edge Function:** version 17, `verify_jwt=true`; exact preview origin added, no wildcard.

## Scope implemented

### Product and variant authoring
- A product with exactly one standalone-sellable variant now shows one simple product price field in the Admin editor. Its underlying variant record, UUID, price, availability and advanced metadata remain intact.
- The default variant label/key are tucked into advanced/internal fields; the customer-facing label "Regular" is not presented as a required user decision for a single-option product.
- The Admin can add a second customer choice. The editor then shows individually named option rows with separate price, type, availability and active status.
- Internal option keys are hidden in the multi-option editor; the existing stable keys/IDs are preserved.
- A product always retains at least one default sale option; the UI blocks removing the last remaining option.
- Product list price summaries show only a simple price for one option, and named price summaries for multiple options.

### Deal schedule authoring
- Removed the fixed Flame Hour 3–5 PM preset.
- Added repeating weekly periods with Admin-selected weekdays, custom start/end times, optional effective start/end dates, and all-day periods.
- Added one-time date/time periods.
- Times are authored and displayed in `Asia/Karachi`; one-time timestamps carry an explicit `+05:00` offset.
- Read-only restaurant configuration confirmed Flame Chick's timezone is `Asia/Karachi` and currency is `PKR`; the staged schedule command checks timezone consistency.
- Multiple non-overlapping periods per day are supported. Overlapping windows, invalid calendar dates, invalid time ranges and empty enabled schedules are rejected with plain-language validation.
- The form explains whether scheduling is off (all-day eligibility) or active and how weekly/one-time periods work.
- When a deal schedule changes, a new schedule set is created and only the edited deal's assignment is moved to it. This is important because the existing Flame Hour schedule is shared by two deals. The old shared schedule is not edited, so the other deal keeps its prior hours.
- A title-only edit with unchanged contents and schedule still uses the metadata-only path; no component group/mapping rewrite is performed.

### Layout
- Added responsive schedule cards, seven-day selector, time/date grids, all-day controls and wrapped actions.
- Desktop uses compact multi-column layouts; narrow screens collapse to readable one-column controls and a four-column weekday grid.
- Product and deal forms use explanatory copy rather than exposing internal IDs or raw implementation names.

## Files changed
- `apps/flame-chick-admin/primary-catalog-admin.js`
- `apps/flame-chick-admin/catalog-v3-admin.css`
- `tests/primary-catalog-admin.test.mjs`

## Verification
- JavaScript source compiled in a V8 runtime without syntax errors.
- Direct runtime checks passed for:
  - weekly windows across selected weekdays;
  - multiple distinct periods in the same day;
  - all-day weekly periods and date limits;
  - one-time windows using Pakistan local time and explicit `+05:00`;
  - invalid calendar date rejection;
  - overlapping weekly and one-time period rejection;
  - equivalent one-time instants represented with UTC vs `+05:00`;
  - schedule read-back identity, timezone and window comparison.
- Source/layout assertions passed for single-option presentation, named choices, schedule controls, responsive breakpoints and removal of the hard-coded Flame Hour preset.
- Regression tests were added to `tests/primary-catalog-admin.test.mjs`, but a full `node --test`/GitHub Actions run and authenticated browser acceptance have **not** been completed. Do not describe these additions as a CI test pass.
- Cloudflare Pages preview deployment completed all five stages. The preview JS/CSS were compared against the deployed source commit and match the latest branch UI files. Signed-in manual browser acceptance has not been independently completed.

## Runtime checks completed
- 17 direct runtime/source assertions passed in a V8 harness: weekly recurrence, multiple daily windows, all-day periods, date bounds, one-off PKT timestamps, invalid/overlap rejection, UTC/PKT equivalence, exact schedule read-back, product option presentation, shared schedule isolation intent, removal of fixed Flame Hour preset, and responsive CSS/source anchors.
- The repository test file now contains 50 test cases (the prior baseline plus the new tests), but the full Node test runner / GitHub Actions did not run in this environment. Report the 17 direct checks separately; do not claim all 50 passed.

## Production and data boundary
- No database migration was added or applied for this stage; the existing schedule schema already supports `WEEKLY` and `ONE_OFF` windows and date-bounded weekly periods.
- No schedule assignments, deals, variants, prices, products, orders or Storage objects were written or changed in Production.
- No menu publication, Production Admin release, Website/POS/Rider edit or deployment occurred.
- No merge occurred. PR #17 is a draft for review only.
- Flame Chick remains on the Free plan; GST remains deferred.
- Absolute restriction respected: no Supabase Logs Explorer, log queries, Log Ingestion, log drains or telemetry access.

## Remaining acceptance
1. Run the repository's full Node test suite and any Admin static checks on this exact head.
2. Sign in to the deployed Admin-only Pages preview and verify the mobile and desktop forms.
3. In an isolated database (or with deliberate approval for actual intended draft values), verify schedule create/change/disable and schedule reassignment for a deal sharing a schedule with another deal. Do not use Production dummy records.
4. Confirm Customer Website and POS rendering separately before any customer-facing release. This branch changes Admin authoring only; storefront/POS single-vs-multi option rendering has not yet been modified.
5. Keep the branch and PR unmerged until the user reviews the preview and separately approves release.


---

## Continuation — Restaurant-wide guided catalog setup (2026-12-01)

### Product setup wizard added
- Product creation and editing now starts with a persistent product type choice: Standard item, Pizza, Burger, Sandwich / Wrap, Drink, Shake / Smoothie, Side / Extra, Platter / Meal, Dessert, or Other / Custom.
- The selected type is saved on `public.products.product_kind` using the existing Admin/Owner product upsert command. Allowed values are constrained in SQL; browser code cannot write the column directly.
- The staged migration patches both the update and insert paths, so a new Pizza/Drink/Shake does not silently inherit the `STANDARD` database default. All dynamic SQL patch anchors were checked against the current Production function definition without changing it.
- The wizard is divided into type, basic details, variants/prices, modifiers, time availability, and branch-availability steps.
- Drink and Shake options show customer-facing size name, Urdu name, internal volume key, millilitres and active status. The selling price remains on the exact linked `product_variants` row; drink metadata never sets or overrides prices.
- Existing reusable modifier groups are shown in the product wizard. The product save pipeline writes exact product assignments with the current modifier command, reads them back, and verifies the final state.
- Product-specific schedule assignment is now connected to the existing schedule-set/window model. The UI edits restaurant-wide schedules; existing branch-specific schedule assignments are kept intact and are not rewritten by this editor.
- Product save uses the existing audited product upsert first, adopts the returned product and variant UUIDs into the form, then saves drink metadata, modifier assignments and time schedule in sequence. Revision context is refreshed after each mutation.
- If existing product modifier state cannot be verified, saving that product is blocked rather than risking accidental detachment of existing add-ons. If schedule state cannot be verified, that section is read-only while unrelated verified setup may still be edited.
- Saved variants use archive/restore semantics. The UI no longer drops a saved variant from the patch, because the database command intentionally treats omitted variants as retained; archiving updates `is_active=false` instead of deleting history.

### Deal setup wizard added
- Deal creation now asks for the deal format before included items:
  - **Fixed bundle:** exact products/variants/quantities for a fixed price.
  - **Time-limited bundle:** the same fixed bundle, available only during selected weekly or one-time schedule windows.
- The time-limited choice directly enables the existing schedule builder. Manual schedule-toggle changes update the selected format.
- Customer-choice deals and discount/promotional deals are visibly present but disabled with an explanation. The present fixed-composition Admin editor and verified Website/POS order pricing path do not justify exposing those formats as working choices yet. Do not enable them until pricing, customer selection and order validation have been verified end to end.
- No discount, substitution or customer-choice behavior has been invented.

### Database and API additions staged on this branch
1. `supabase/migrations/20261201090000_flame_chick_guided_product_types_v1.sql`
   - Adds `products.product_kind` with a constrained set of allowed kinds.
   - Patches the existing product upsert/read internal functions so type is validated, saved and returned.
   - Preserves existing product revision, idempotency, audit and media command paths; direct browser table write remains denied.
2. `supabase/migrations/20261201093000_flame_chick_product_schedule_assignments_v1.sql`
   - Adds RLS-enabled `product_schedule_assignments` with global and branch-scoped unique indexes and restrictive foreign keys.
   - Adds Admin/Owner-only internal schedule assignment read/upsert functions.
   - Reuses the catalog revision/idempotency/audit command context and completion helper.
   - Enforces restaurant/branch schedule timezone matching and denies authenticated direct table privileges.
3. `supabase/functions/flame-chick-staff-admin/catalog-actions.mjs`
   - Adds the finite read and write action mappings for product schedule assignments. The Edge Function continues to require the signed-in Admin/Owner session; it does not trust browser role claims or add a new generic CRUD surface.

### Current test and source verification
- Updated `tests/primary-catalog-admin.test.mjs` to cover product kind validation, drink metadata vs variant price ownership, sequential product save pipeline, safe variant archive/restore, explicit deal format choices, secure product schedule RPC action mapping and SQL migration security invariants.
- Executed all 57 test callbacks in an in-memory harness using the current branch source and test fixtures: **57 passed, 0 failed**. This harness checks the test assertions but is not a full Node `node --test` runner or a GitHub Actions run.
- Additional direct source/runtime checks passed for product kind normalization, variant price retention, weekly schedule normalization, product schedule RPC mapping, rejection of unknown RPC envelope keys, variant archive handler, and responsive wizard CSS.
- GitHub combined commit status returned no CI statuses and there are no workflow runs for the current head. Do not report a GitHub Actions/Node CI pass.

### Production and deployment status — explicit
- Supabase project: `adkrxfnawdiljhjaavnj`, Production, Mumbai, Free plan. Read-only migration history currently ends at `20261130032937 flame_chick_admin_drink_branch_commands_v1`.
- The two migrations listed above are **not applied** to Production. Confirmed by read-only `list_migrations` on 2026-12-01.
- No SQL migration was executed, no catalog data was written, no schedules or products were created, no Storage object was uploaded, and no menu was published.
- No new Cloudflare Pages preview build or Staff Admin Edge Function deployment was made for this guided-wizard head. The older preview URL above contains the earlier product-options/schedule build and must not be treated as a current preview.
- No merge, main-branch change, production deployment, Website/POS/Rider modification or release approval occurred.
- No Supabase Logs Explorer, log queries, Log Ingestion, drains, or telemetry were accessed.

### Remaining acceptance before review/release
1. Review the staged SQL migrations in a disposable/non-production database and run the SQL security and functional tests there. The user has no disposable database confirmed, so do not use Production for dummy records.
2. Run the full Node test runner in a supported repository environment; the 57-callback in-memory harness is useful but is not a substitute.
3. Build a fresh Admin-only preview from this exact branch head. Any preview connected to Production must remain read-only; never click Save, create dummy catalog rows, attach media or modify schedules there.
4. Perform signed-in desktop/mobile browser review of type changes, product persistence, drink sizes, modifier assignments, schedule edit/disable, archived variants, deal type selection and modal close/retry behavior.
5. Verify Website/POS order parsing and pricing before enabling customer-choice or discount deals; those formats remain disabled.
6. Keep PR #17 draft and unmerged until the user has reviewed the current branch preview and separately approved a release. Do not deploy production or apply either migration without explicit approval.
