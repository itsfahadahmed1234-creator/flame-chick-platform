# Production Customer Website ↔ Admin Catalog Integration and Image Workflow

**Date:** 2026-12-04  
**Controlling user direction:** The customer target is the actual production Website, `https://flamechick.pages.dev/`. The user does **not** want a separate website, an alternate preview deployment, or a private Admin draft-preview page as the solution. The objective is for Admin catalog changes to appear on the existing production customer Website.

## Production targets

| Role | Production target |
|---|---|
| Customer Website | https://flamechick.pages.dev/ |
| Cloudflare Pages Website project | `flamechick` |
| Website Production source branch | `work/website-reliability-phase1-review` |
| Admin Panel | https://flamechickadmin.pages.dev/ |
| Cloudflare Pages Admin project | `flamechickadmin` |
| Admin Production source branch | `cloudflare/admin-production` |
| Supabase | `adkrxfnawdiljhjaavnj`, Mumbai `ap-south-1`, Free plan |

Do not use another Website URL/project for customer acceptance. Do not change `main`.

## Correction: remove the unintended preview workflow

PR #30 added a direct Admin top-bar link to `https://flamechick.pages.dev/admin-draft-preview.html`. The user clarified that this is not the requested solution and explicitly said they do not want a preview. PR #32 on `work/admin-remove-preview-shortcut-2026-12-04` removes the Admin shortcut and its CSS/test. It must pass Admin checks and deploy before we claim the shortcut has disappeared from Production.

The private draft-preview route currently exists at these source paths on the Website Production branch:
- `apps/flame-chick-website/admin-draft-preview.html`
- `apps/flame-chick-website/css/admin-draft-preview.css`
- `apps/flame-chick-website/js/admin-draft-preview.js`
- `tests/website-admin-draft-preview.test.mjs`

Remove the private preview page/asset/test from the real Website Production branch through a separate PR, remove its references from the Website CI workflow, run full Website tests, merge and deploy to the normal `flamechick.pages.dev` alias. The user does not want a replacement route or preview environment. Do not leave the private page online after the removal release.

A narrow read-only `catalog_preview` action was added to Staff Admin v20 for that route. It may remain dormant until a reviewed Edge Function cleanup is carried out; it does not make the customer Website read unpublished drafts. Do not redeploy or change the Staff Admin Function merely to remove the UI route unless the full action call graph and permissions are reviewed. The user did not ask to change general Admin read permissions.

The category-artwork PR #31 was closed unmerged after the user corrected the intended target. None of that code was merged into the Website Production branch or deployed. Do not reuse its branch. Reimplement later only if category banners remain part of the user's Website brief.

## Current catalog data flow and the actual missing production integration

### Public customer Website — already connected to published catalog

The existing customer homepage obtains the current immutable V3 published catalog dynamically from the public read-only `flame-chick-catalog` Edge Function. It verifies publication metadata/checksum and validates the V3 snapshot. It reads the current publication pointer, not unpublished Admin draft rows. It is already the correct production website and should remain the customer target.

After a new publication is made current, the public Website fetches the latest published snapshot on page load; an ordinary catalog publication does not require a Website source-code redeploy.

### Admin — existing secure draft writes

The simplified Admin Menu workspace saves changes to the revisioned unpublished catalog draft by authenticated Staff Admin commands/RPCs. It uses server-side Admin/Owner authorization, a finite command allow-list, revision/idempotency protections, and audit context. It must keep this architecture:
- no browser direct PostgREST CRUD;
- no public write endpoint;
- no service-role key in browser;
- no unauthenticated publish action.

### The gap

Admin Save currently changes the unpublished draft but not the production publication pointer. Therefore the public Website correctly continues showing the last published catalog until a publish operation occurs.

The user wants changes made in Admin to show on the production customer Website. Before implementing the transition, ask one decision:

**Should Admin Save immediately publish each saved change to the production Website, or should Save keep the draft and a separate explicit “Publish to Website” action make it live?**

This is the only unresolved business-workflow choice. Do not ask again after answered. Implement that choice over the existing published V3 catalog infrastructure. Preserve server-side publication validation, immutable snapshot creation, audit trail, explicit rollback, and stale-revision checks. Do not create a second catalog, a draft-preview website, or a deploy-per-menu-edit mechanism.

No first live publication or production catalog mutation has been authorized in this task. Do not perform one until the user reviews and explicitly authorizes the initial production write/publication.

## Image upload: current implementation vs acceptance still outstanding

The existing Admin uploader already supports Product, Category and Deal image fields inside the simplified Menu workspace. Relevant source:
- `apps/flame-chick-admin/catalog-media.js`
- `apps/flame-chick-admin/primary-catalog-admin.js`
- `tests/catalog-v3-media.test.mjs`

Its existing safeguards include:
- JPG/PNG/WebP allow-list, binary signature verification and <=5 MiB limit.
- SHA-256 fingerprint for upload recovery.
- UUID-based entity-specific Storage paths under `products/`, `categories/`, and `deals/`.
- Session-JWT Storage requests; no service-role key in client.
- Storage object metadata verification (existence, exact size and MIME).
- User/entity/action-bound recovery metadata, safe retry and reconciliation.
- Revisioned Staff Admin command to link image path to current draft metadata, then read-back verification.
- Replace rotates the previous path to the backup reference; restore switches references; remove clears the current reference but retains old objects.
- Old objects are retained. No speculative delete or unreviewed orphan cleanup.

Production read-only inspection on 2026-12-04 confirmed the existing migrations `20261127090849_flame_chick_catalog_product_media_v1` and `20261128092721_flame_chick_category_deal_media_v1` were applied and the `flame-chick-media` bucket/policies existed. No Storage object was uploaded/deleted in this task.

### What is not yet verified

Do not call image upload complete merely because source code and unit tests exist. Real browser Production acceptance remains pending:
1. The user supplies or approves an actual image and explicitly authorizes the first Production Storage object write.
2. Upload to one already-existing Product; verify the Storage object, size/MIME, draft reference and server read-back.
3. Verify the Admin's current/backup UI and public customer Website behavior according to the selected publish rule.
4. Test replace, restore and remove-reference safely; verify old objects remain available.
5. Test retry/reload recovery and definite/ambiguous error paths.
6. Test that only Admin/Owner can upload and modify media references.
7. Repeat for Deal and Category after the first flow is stable.

Do not invent or upload placeholders, change production menu records, publish image references, or delete Storage assets without explicit authorization.

## Current public image rendering

- Product artwork is already rendered by the active customer Homepage from the published product image path with a category-appropriate fallback.
- Deal artwork is already rendered from the published deal image path; the previously hard-coded generic deal image reuse is absent in current source.
- Category images are supported in Admin draft metadata and the dormant preview UI, but the public V3 menu view-model and category renderer do not currently display category artwork.
- The category-artwork change was proposed in closed PR #31 and was not merged/deployed. Reconsider only after the user provides the Website UI brief and production-publishing decision. If included, implement only in the actual Website Production branch and test using production read-only data/current published assets; do not add a private preview page.

## Deployment / acceptance workflow

1. Complete Admin PR #32: remove the preview link; pass checks; confirm Admin Production deployment on `flamechickadmin.pages.dev`.
2. Remove the private Admin draft-preview route from the Website source; pass full Website tests; deploy to `flamechick.pages.dev`; verify the old route is gone.
3. Ask the single outstanding Save-vs-Publish workflow decision and implement the chosen secure production publication path.
4. Complete image upload acceptance using user-approved image files and explicit first Storage-write permission; keep catalog publication separate until approved.
5. Continue the user's additional customer Website UI tasks against the real Production Website source and verify on `https://flamechick.pages.dev/`.

## Future work dependency

The generic category-based deal configurator is fully specified in `docs/handoffs/2026-12-04-admin-generic-category-deal-choice-configurator-design.md`. Do not start that implementation until the production Website↔Admin catalog workflow and image handling are accepted.

## Restrictions

- Modify existing apps, never rebuild.
- Never modify `main`; use reviewed branches/PRs.
- Keep Supabase Free; do not create a staging project or upgrade.
- Never access Supabase Logs Explorer, log-query APIs, Log Ingestion or log drains.
- No test orders or disposable catalog rows.
- Do not change published catalog records, publication pointers, apply migrations, deploy Edge Functions, write/delete Storage objects or rollback without explicit authorization.
- Preserve historical orders and images.
- GST remains deferred.
