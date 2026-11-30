# Flame Chick Admin — Product Options & Flexible Deal Scheduling

**Date:** 2026-11-30  
**Work branch:** `work/admin-product-variant-deal-scheduling`  
**Base branch:** `work/admin-panel-system-alignment`  
**Pull request:** [#17 — Admin catalog: simple product options and flexible deal schedules](https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/17) (draft; not merged)  
**Latest branch head:** `ede20a9a68f60e88ab4957cc0bcc971723578f7a`  
**Admin preview:** `https://55250e21.flamechickadmin.pages.dev` (alias: `https://work-admin-product-variant-d.flamechickadmin.pages.dev`)  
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
