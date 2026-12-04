# Website ↔ Admin Connection and Catalog Image Workflow Handoff

**Date:** 2026-12-04  
**Status:** Existing secure Website draft preview is deployed. The direct Admin top-bar link is merged and deployed in Admin Production by PR #30 (`ec075353c85db87b3e79cf4fd53d1caed9f7dc74`); Cloudflare Pages deployment `ec802691-8eee-4c32-91bb-04da0e0cde27` succeeded at `https://ec802691.flamechickadmin.pages.dev`, and the normal alias remains `https://flamechickadmin.pages.dev/`. The private preview and image upload flow still require user-authenticated browser/image acceptance. No production catalog or Storage objects have been changed by this task.

## User's immediate goal

Before implementing the future generic deal configurator, finish the relationship between the existing Customer Website and the simplified Admin Panel so that:
- Admin can save catalog changes in its existing draft workflow.
- Admin can open the Website's protected draft preview and see those exact saved changes.
- The ordinary customer Website continues to show only explicitly published catalog changes.
- Product, deal and category image uploads work from the existing Admin editor and their previews/display are correct.
- After this foundation is accepted, continue the user's requested Customer Website UI work in a separate grouped pass.

Do not rebuild any app, restore the retired Catalog V3 Draft editor, create a second catalog editor, or add a parallel catalog API.

## Relevant apps, branches and production URLs

| Purpose | Current known value |
|---|---|
| Customer Website production | https://flamechick.pages.dev/ |
| Private Admin/Owner draft preview | https://flamechick.pages.dev/admin-draft-preview.html |
| Admin production | https://flamechickadmin.pages.dev/ |
| Admin source release | PR #28 squash merge `80ad28c110ae780b431165fdc3e31d9cb758af86`; PR #30 preview-link/handoff merge `ec075353c85db87b3e79cf4fd53d1caed9f7dc74` |
| Current Admin Pages deployment | `ec802691-8eee-4c32-91bb-04da0e0cde27` (successful; normal alias `https://flamechickadmin.pages.dev/`) |
| Website source branch (current release line) | `work/website-reliability-phase1-review` |
| Admin source production branch | `cloudflare/admin-production` |
| Latest Admin preview-link release | PR #30 merged; source branch `work/admin-website-preview-link-and-deal-design-2026-12-04` |
| Supabase project | `adkrxfnawdiljhjaavnj`, Mumbai `ap-south-1`, Free plan |

Re-read current branch heads before every subsequent edit; the SHAs in this handoff are checkpoints, not permission to overwrite newer work. Never modify `main`.

## Catalog flow: how the two Websites/Panel surfaces connect

There are three distinct data surfaces. Keep them separate.

### 1. Admin catalog draft

The simplified Admin panel edits the existing revisioned catalog through authenticated Staff Admin commands and RPCs. Saving a product, category, deal or image reference changes the draft revision only. It does **not** publish the change and must not make it visible to ordinary customer Website visitors.

Admin app changes remain on the existing secure command path:
- Signed-in Staff Admin session.
- Server-derived user identity and Admin/Owner authorization.
- Finite action allowlist / server validation.
- Revision and idempotency protections for catalog writes.
- No browser direct table CRUD, no public write endpoints, and no service-role key in browser code.

### 2. Private Website draft preview

This functionality is already deployed to Website Production:
- URL: https://flamechick.pages.dev/admin-draft-preview.html
- It is a separate noindex/nofollow route and is not part of public customer navigation.
- Sign in with an existing Flame Chick **Admin or Owner** account. Manager, Cashier, Rider and ordinary customer sessions must not read the draft.
- The Website calls the dedicated Staff Admin `catalog_preview` action. Website CORS is narrowly allowed for `https://flamechick.pages.dev`; the origin can POST only this dedicated read-only preview action, not general Staff Admin listing, catalog writes, publication, rollback or arbitrary RPCs.
- The server still validates `auth.uid()` and Admin/Owner role; CORS alone is not authorization.
- Data is fetched at a consistent draft revision with bounded pagination and revision consistency checks. The preview displays categories, subcategories, products, product types, bilingual fields, variants/prices, product availability, image previews, deal collections, deals/components, schedules, modifier groups/options, branch availability and relevant details.
- It is read-only. No cart, quote, checkout, order creation, payment, catalog write, publish or rollback controls exist in this page.
- Staff Admin Edge Function was version 20 and active at last read-only check; `verify_jwt=true`.
- Existing private-preview release: Website PR #26, commit `11fa656973549b978e5f8bfecde9755e7caa9042`, deployment `15669382-a36e-4f07-a4a5-5dff0ea2e5ab`. The canonical URL is the normal `flamechick.pages.dev` domain.

### 3. Public customer Website

The customer homepage loads the current immutable V3 published catalog dynamically from the read-only `flame-chick-catalog` Edge Function:
- The client makes no-store requests to verify catalog health and publication metadata.
- The database read independently verifies the publication snapshot checksum.
- The Website validates the full V3 snapshot/contract and rejects mismatched or invalid publication metadata.
- The public reader resolves only the current published pointer. It does not fetch Admin drafts.
- The customer Website does not need a new Cloudflare deploy for every Admin catalog publication. Once an explicit catalog publication succeeds, the public Website reads the new current publication on its next load.
- A draft save or draft image upload must not change public customer content. Keep publication as a distinct explicit gate.

No Website or Admin publish/rollback action was added in this work. Do not add an automatic publish-on-save or upload shortcut.

## Admin top-bar preview link — merged and deployed

PR #30 merged the top-bar link from `work/admin-website-preview-link-and-deal-design-2026-12-04` into `cloudflare/admin-production`; the exact merge SHA is `ec075353c85db87b3e79cf4fd53d1caed9f7dc74`. Cloudflare Pages deployed it successfully as deployment `ec802691-8eee-4c32-91bb-04da0e0cde27`. It appears in `apps/flame-chick-admin/index.html`:

`Website draft preview ↗`

It opens a new tab at `https://flamechick.pages.dev/admin-draft-preview.html`, with `rel="noopener noreferrer"` and an accessible label. A source-level assertion was added to `tests/primary-catalog-admin.test.mjs`.

This is a navigation link only; it does not bypass Website authentication, pass credentials in a URL, or enable draft writes/publication from the Website.

Key commits before squash merge:
- Deal configurator design handoff: `80fd5412b2d537413fe7db5a732e86d6d701723d`
- Admin top-bar link: `20d143e488caf60f00b300acfc59e75a2bc5a1f9`
- Link regression assertion and responsive mobile treatment: `ab8477ec9a63b471725aeb11d94b9ebd9950202f` (branch head)
- PR #30 squash merge into Admin production: `ec075353c85db87b3e79cf4fd53d1caed9f7dc74`
- Admin Pages Production deployment: `ec802691-8eee-4c32-91bb-04da0e0cde27`

The branch is isolated and must be reviewed/tested before merge. Do not claim the link is already live in Admin Production, and do not merge/deploy without the required release approval.

## Live preview acceptance still required

The last preview handoff states CI and Cloudflare deployment succeeded, but live signed-in browser acceptance with the user's account was not completed. Do this using the normal browser session, not fake records:

1. Open the private preview URL or use the new Admin top-bar link after that link has been released.
2. Sign in with the existing Admin/Owner email/password.
3. Confirm Products, Categories and Deals load; confirm the displayed revision number.
4. In Admin, save a safe change to an already-existing draft field only after the user has selected the exact field/change. Do not create a new disposable product/category/deal or order.
5. Return to Website preview and press **Refresh draft**. Confirm that the changed value and new revision appear.
6. Inspect an existing product and deal detail, including their variant/component/image details.
7. Sign out; confirm the preview returns to authentication and cannot read the draft.
8. Confirm the ordinary public Website still reflects only the currently published catalog, not draft-only changes.

Do not treat opening the preview route or inspecting source as full browser acceptance.

## Catalog image upload: existing implementation

Image upload is already implemented inside the existing Admin Menu workspace and uses the existing bucket. It is not a blank implementation task.

### Storage configuration / migrations

Production read-only inspection on 2026-12-04 confirmed the Supabase migration ledger includes:
- `20261127090849_flame_chick_catalog_product_media_v1`
- `20261128092721_flame_chick_category_deal_media_v1`

The existing public-read Storage bucket is `flame-chick-media`; the bucket policies enforce authorized catalog media writes for approved Admin/Owner roles through `app_private.can_manage_flame_chick_media()`. The bucket supports JPG, PNG and WebP with a 5 MiB maximum. No migration, bucket, policy or Edge Function change was made in this task.

### Existing Admin source

Relevant files:
- `apps/flame-chick-admin/catalog-media.js`
- `apps/flame-chick-admin/primary-catalog-admin.js`
- `apps/flame-chick-admin/app.js`
- `apps/flame-chick-admin/index.html`
- `apps/flame-chick-admin/primary-catalog-admin.css`
- `tests/catalog-v3-media.test.mjs`

The image editor is integrated in Product, Category and Deal editing. It displays Current and Backup previews and offers Upload/Replace, Restore backup and Remove image reference.

### Security and reliability already implemented in source

- Accepts JPG, PNG, WebP only. Checks file MIME and binary signature; rejects empty/unsupported/mismatched files and files above 5 MiB.
- SHA-256 fingerprint ensures the file selected again during recovery is exactly the reserved file, not merely another file with the same MIME/size.
- Uses a unique UUID per object under `products/<entity UUID>/`, `categories/<entity UUID>/`, or `deals/<entity UUID>/`; no overwrite-in-place.
- Uses the publishable/anon-safe API key plus currently signed-in session access token for Storage API requests. No service-role key is placed in the browser.
- Uses Storage object info endpoint to verify exact object existence, size and MIME after upload.
- A user-bound and entity-bound recovery record captures path, file fingerprint, target metadata, action and recovery stage. Recovery state is validated; a different user or mismatching payload/path cannot reuse or clear it.
- Links the image to the **draft** through the existing revisioned Staff Admin catalog command, then reads back exact current/previous metadata before clearing the recovery record.
- A definite rejected upload can be cleaned up only if the exact new object is reconciled. Ambiguous upload/database outcomes remain preserved for reconciliation; no speculative deletion.
- Replace rotates the previous current path into the backup field; old objects are not deleted.
- Restore swaps the current/backup reference through the authenticated command; neither object is deleted.
- Remove clears the current image reference and retains the former current/backup objects. The action is a metadata/reference removal, not physical Storage deletion.
- Old/orphan image cleanup is not yet publication-aware and is deliberately not implemented. Preserve all prior Storage objects until a safe reference-audit and publication-retention cleanup strategy is designed.

### Existing tests

`tests/catalog-v3-media.test.mjs` covers:
- managed paths and allowed entity folders;
- MIME, binary signature, SHA-256 and maximum size;
- unique upload paths and Storage metadata verification;
- no service-role use; session JWT authorization;
- file fingerprint during retry/recovery;
- ambiguous upload outcomes and object metadata mismatch;
- definite upload rejection without unsafe delete;
- expired-session refresh;
- recovery record validation, account/path/action binding;
- Primary Menu editor integration and source script order.

This is source/unit-test coverage, not proof of a successful real Production upload from an actual browser. The test suite does not replace acceptance of real upload, replace, restore, removal, browser restart/recovery, rejection cleanup or role denial.

## Image paths through Website

The latest Website source branch was checked and the findings are:

### Product images
- The published Website product view model exposes the path only when `imagePublished` is true.
- The actual customer homepage/order renderer uses `appendPublishedArtwork` / `appendProductArtwork` and resolves it against `FLAME_CHICK_CONFIG.imagesBaseUrl`.
- It lazy-loads image assets and has an image-error fallback.
- Do not rewrite the working product-image renderer as part of this task. Previous blank product cards were consistent with missing published image paths in the catalog, not proof that the current renderer was absent.

### Deal images
- The published deal view model carries `imageCurrentPath` as `imagePath`.
- The customer homepage uses `appendDealArtwork` to display the published deal image with an appropriate deal-specific fallback.
- Earlier hard-coded reuse of one generic burger deal image is not present in the currently audited Homepage renderer.

### Category images — known public Website gap
- Admin Category image upload and the private draft preview already support category artwork.
- The public menu view model currently groups categories by id/name/sort order but does not pass `category.imageCurrentPath` into its category model.
- The current public menu category section renderer also displays a title and product grid but no category artwork.
- Thus a category image attached to a draft can appear in the private preview, but it will not be displayed by the public customer Website after publication until this view model and UI are deliberately extended.
- Add category artwork as a separate Website implementation step, matching the current Flame Chick visual design and responsive breakpoints. Do not add a brand-new category landing page or redesign navigation without the user's separate Website UI brief.

## Required real-world image acceptance

Before calling image uploads complete, carry out the following with the user's approved image files and explicit permission for the first Production Storage object write. Until that approval exists, remain at source/unit-test/preview stage.

1. **First upload (controlled existing entity):** User supplies or approves one real image. Admin selects an already-existing saved Product, uploads JPG/PNG/WebP <=5 MiB; verify preview, exact Storage object size/MIME, draft reference and server read-back.
2. **Private preview:** Refresh Website draft preview; confirm correct entity, image and draft revision show.
3. **Published boundary:** Confirm public Website does not reveal the new draft image until the user explicitly approves a catalog publication. No automatic publish.
4. **Replace:** Upload a second approved image to the same entity; confirm the new current image displays and old image is retained as backup.
5. **Restore:** Restore backup; verify exact current/previous paths and private preview. No object deletion.
6. **Remove reference:** Remove current image; verify fallback in preview and reference cleared/backup retained; confirm Storage object remains.
7. **Recovery/error cases:** Exercise definite validation/rejection, network timeout/ambiguous upload and reload/recovery using a safe controlled entity. Verify no duplicate mutation, no unverified reference, no unrelated deletion.
8. **Permissions:** Verify a non-Admin/Owner cannot upload, attach, restore or remove image metadata. Do not use another user's credentials without permission.
9. **Entity coverage:** After one complete product workflow is accepted, separately verify deal and category uploads; do not upload a large image set until the first path is stable.
10. Keep a rollback/restore path and object references; do not purge Storage objects.

If no image asset is available, prepare the end-to-end test instructions and wait for a user-provided file and explicit first-write approval. Do not upload a stock/placeholder or invent a restaurant image.

## Publication and website UI sequence

1. Review and test the Admin preview-link PR on an isolated branch.
2. Complete user-authenticated acceptance of the existing Website draft preview.
3. Complete controlled real image upload, replace, restore, removal and recovery acceptance.
4. Implement public category-artwork rendering (and only the required image display changes) on the Website production source branch, test it privately with draft preview and existing assets.
5. Once assets and output are accepted, separately request/receive explicit approval to publish the catalog. Verify public Website images after publication.
6. Then implement the user's other Customer Website UI improvements as a separate grouped pass. Keep this work scoped to the specific visual/interaction requests, and preserve working V3 catalog validation, product/deal rendering, checkout, idempotency, server pricing and order submission.
7. Only then begin the generic category-based deal configurator from `docs/handoffs/2026-12-04-admin-generic-category-deal-choice-configurator-design.md`.

## Restrictions and safety

- Modify existing apps; no rebuild, second catalog editor, or parallel API.
- Do not modify `main`; use isolated branches and reviewed PRs.
- No direct browser PostgREST CRUD and no service-role in client code.
- Keep Supabase Free; no staging Supabase project or paid upgrade.
- No production catalog or Storage writes/deletes, migrations, Edge Function deploys, publication or rollback without explicit approval.
- No test customer orders; preserve all real/history data.
- Do not delete old Storage assets until publication-safe reference cleanup exists.
- GST remains deferred.
- **Absolute user restriction:** never use Supabase Logs Explorer, log-query APIs, Log Ingestion or log drains.

## Reading order for future chats

1. `PROJECT_HANDOFF.md` current checkpoint.
2. This file for Website–Admin connection and image workflow.
3. `docs/handoffs/2026-12-04-admin-generic-category-deal-choice-configurator-design.md` for the fully agreed future deal configurator.
4. `docs/handoffs/2026-12-01-website-admin-draft-preview-production-release.md` for original private preview release details.
5. `docs/handoffs/2026-12-03-admin-menu-simplification-ci-fix.md` and `docs/handoffs/2026-11-29-admin-primary-catalog-editor-continuation.md` for Admin architecture and release state.
6. `docs/handoffs/2026-11-28-admin-catalog-and-media-continuation.md` and `docs/handoffs/2026-11-23-newly-published-menu-catalog-spec.md` for catalog/media and published snapshot context.
