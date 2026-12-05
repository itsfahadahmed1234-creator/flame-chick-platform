# Production Customer Website ↔ Admin Catalog Integration and Image Workflow

## Latest image uploader decision — 2026-12-05

The user explicitly approved a simpler failure policy: failed Storage-only uploads are disposable attempts. They must not permanently reserve a product/category/deal image slot, require Continue/reconciliation, or require the same original file. Admin should be able to pick a different image immediately and start a fresh upload at a new unique Storage path.

Implementation is being prepared on `work/admin-disposable-failed-image-uploads-2026-12-05`, based on `cloudflare/admin-production`. See `docs/handoffs/2026-12-05-admin-disposable-failed-image-uploads.md`.

The proposed implementation:
- Automatically attempts deletion of the failed attempt's exact unique Storage path after rejection, timeout, failed verification or size/MIME mismatch. Existing catalog current/backup objects are never targeted.
- Releases the active image attempt and removes it from the visible recovery queue. Fresh upload creates a new UUID path; the old exact-file retry control is retired.
- If deletion cannot be confirmed, records the exact path in a hidden per-user cleanup queue, preferably in localStorage with sessionStorage fallback. The Admin silently retries deletion without occupying an image slot and resumes cleanup when Menu is opened again.
- Silently retires legacy Storage-only recovery records from the earlier uploader version.
- Retains visible verification only for `linking` and `committed_unverified`, where a catalog metadata command may already have succeeded. That image must not be deleted/replaced until its exact catalog reference is checked.
- Keeps the existing secure Storage JWT, image fingerprint/MIME/signature/size validation, revisioned Admin commands, backup/restore behavior and automatic publication flow.

**Status: implementation in review, not merged or deployed.** Run the Admin Static Checks workflow and review the PR before merging. No Production Storage object, catalog row, customer record, order, publication pointer, Supabase migration/Edge Function or Cloudflare production deployment has been changed by this implementation.

A browser cannot guarantee object deletion while it is offline, closed or rejected by Storage. In that case the hidden cleanup task persists and resumes later; it must not become a user-facing reconciliation requirement for ordinary failed uploads. Never delete an image whose catalog metadata write outcome is uncertain.


**Date:** 2026-12-04  
**Controlling user direction:** The customer target is the actual production Website, `https://flamechick.pages.dev/`. The user does **not** want any separate Website, preview deployment, catalog-preview page or Admin draft-preview page. Both catalog preview pages, the remaining mock visual-review storefront, and the Admin top-bar shortcut have been removed from the respective Production source branches and successfully deployed. The objective is for Admin catalog changes to appear on this existing production customer Website.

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

## Completed correction: all separate Website preview pages removed from Production

PR #30 briefly added a direct Admin top-bar link to the private preview. The user clarified that this was not wanted. PR #32 removed the shortcut, CSS and old expectation from tests; it is merged and deployed to Admin Production at commit `923565780d1bc75949d4e75cc69f40bb58d36d85`, successful Cloudflare deployment `374f7740-07bd-41d8-a6a5-a469517d890e`.

PR #33 removed both production-facing preview pages and their page-only assets/tests from the real Website Production branch:
- `admin-draft-preview.html`, its CSS/JS and `website-admin-draft-preview.test.mjs`.
- `catalog-preview.html`, its CSS/JS/orchestrator and the matching preview-page tests.
- It also removed the local synthetic preview Website harness and its tests, plus corresponding CI commands; the live production homepage and V3 customer order/checkout modules were retained.

PR #33 merged to `work/website-reliability-phase1-review` at `afaf675f84181db7db701fc63e616fae9dcb4435`; full Website checks passed and Cloudflare Production deployment `2486fdc5-16f4-4a06-a3df-29a0005f3f9a` succeeded. PR #34 then removed the remaining `/visual-review/index.html` mock storefront, merged at `98b37f20ba1839a46c855ea19e8d014baf6a3793`; its source hygiene check passed and Cloudflare Production deployment `b1b49495-adfa-461e-8d8e-0ed837ed02cd` succeeded. Its final file manifest excludes `/admin-draft-preview.html`, `/catalog-preview.html` and `/visual-review/index.html`. The ordinary customer alias is still `https://flamechick.pages.dev/`. Do not add a replacement preview route or preview project.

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

### Approved rule and released implementation

The user decided on 2026-12-04: **pressing Save in Admin must make the saved change live on the real customer Website immediately.** No separate Publish button, alternate site or preview page is wanted.

**PR #35 is merged and released.** The Admin save path:
- Completes all related catalog writes and exact read-backs before publishing.
- Calls the authenticated `catalog_publish` action once, pinned to the exact resulting draft revision and a unique request ID.
- Uses the existing full-catalog validator, immutable V3 snapshot compiler and atomic publication pointer update.
- Reports validation/concurrent-revision failures clearly; the previous customer publication remains live when publishing is rejected.
- Publishes image upload/replace/restore/remove-reference operations only after Storage and exact metadata read-back have succeeded.
- Persists idempotency identity and exact revision for interrupted media operations.
- Does not expose rollback, browser direct PostgREST CRUD or service-role credentials.

**Release state (2026-12-04):**
- PR #35 merged to Admin Production at `af483a9a691358fdae2b7b64d04552e0a33e04f6`; Cloudflare Pages deployment `55fe6778-f0e2-4a6b-89cf-b9ab6f9faece` succeeded.
- Staff Admin Edge Function v21 is ACTIVE with JWT verification enabled and supports the finite authenticated publisher command.
- PR #36 merged at `168d670883a5ec6cd3be89b0cd7bb27c59d0171d`; Admin static checks passed and Cloudflare Pages production deployment `88bf86af-870b-41c8-bdf3-5b8899c08b77` succeeded from that exact commit.
- PR #37 fixed image-recovery errors blocking Product Edit, separated `mediaError` from catalog integrity errors, retained the pending upload's fail-closed Save guard, and corrected the stale auto-publish header copy. It merged at `7fd8700a8587946697eaabb925a351ba1bf158ab`; Admin static checks workflow run `47371271593` succeeded; Cloudflare Pages production deployment `8c2f4fe0-8220-4ec5-bc89-64531937a8da` completed successfully from that exact commit.
- PR #38 allows independent image recovery and unrelated catalog editing. It merged at `28233ff182e3bc25fcc012b731a05631135037b2`; Admin static-check workflow run `47376305680` succeeded with 225 tests passing and zero failures; Cloudflare Pages production deployment `b8f68979-2410-4607-82aa-7d7efffedc6b` completed all stages successfully from that exact commit.
- Production Admin alias remains `https://flamechickadmin.pages.dev/`.

### One-time initial publication bootstrap

The user approved the complete draft revision **122** as the initial customer Website baseline. The signed-in Admin/Owner Menu workspace now runs a one-time guarded bootstrap:
- Reads current publication history through the authenticated Staff Admin command API.
- Publishes only if the draft is exactly revision 122 and the current Website is exactly publication #2 / revision 92 with the verified publication UUID and snapshot hash.
- Requires no pending catalog mutation or uncertain image-metadata operation (`linking` / `committed_unverified`). Storage-only interrupted uploads do not block the baseline publication.
- Uses the same JWT-protected `catalog_publish` RPC with exact revision 122 and a fixed idempotency request ID.
- Makes no product/category/deal edit or draft-row mutation. If any state differs, it fails closed. If revision 122 is already current, it does nothing.

**Latest read-only Production state after deployment:** draft revision **122**; customer Website publication **#2 / revision 92**; validation passes with zero errors. The one-time publisher has not yet run because the new Admin page has not been refreshed and Menu opened in the signed-in Admin browser session. **Next step:** refresh `https://flamechickadmin.pages.dev/`, sign in if required, and open Menu once. That will activate the approved baseline through the authenticated session—no dummy Save or manual edit is needed. Every later successful Save publishes automatically.

No production catalog rows, publication pointer, Storage objects, orders or customer records were modified during these Admin code releases. No migration was applied.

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

### User-reported failed upload and Admin recovery corrections (2026-12-04)

The user attempted to upload an image and the recovery retry failed. The Menu had a pending `uploading` record:
- Entity: Product `d3322835-545a-4c8e-9d99-3c22ca3b6553`.
- Reserved path: `products/d3322835-545a-4c8e-9d99-3c22ca3b6553/1b70ab2d-b53c-4c82-9687-629be2626b97.jpg`.

PR #37 separated image-operation errors (`mediaError`) from catalog integrity errors so a failed image recovery no longer blocked opening another Product editor. Its production deployment is recorded above.

The user then clarified that a single failed image must not prevent other images or catalog changes, and that the same image must be retryable. **PR #38 is merged and deployed.** Its behavior:
- Recovery state now supports up to 10 independent, user-bound image operations. It transparently reads the legacy single-record sessionStorage format from the earlier release and upgrades it when another pending operation is recorded.
- A pending Storage upload for one item does not block editing, saving, or uploading images for other products/categories/deals. Only one pending image operation per exact catalog entity is allowed to prevent competing replacements for the same item.
- The Menu shows a separate recovery row for each pending image. Each retry control is bound to that operation's exact reserved Storage path.
- Retrying an `uploading` operation requires the exact original image (SHA-256 fingerprint, extension, MIME type and size). If the earlier upload reached Storage but its response was lost, the Admin checks that exact path and verifies size/MIME before continuing; it does not reserve a new path or duplicate-upload the file.
- When a delayed Storage upload is finally linked, the image metadata payload is rebuilt from the latest catalog item record before the authenticated revisioned command is sent. This prevents unrelated edits made while an upload was waiting from being overwritten by stale data.
- Storage-only pending states (`uploading`, `uploaded`, `cleanup_required`, and already `published`) do not globally lock other catalog work. The strict global Save guard is retained only for `linking` or `committed_unverified`, where a metadata command may already have reached the database and must be reconciled without duplicate requests.
- The original upload's Storage state is still unknown. No successful Storage metadata check, catalog image read-back, or publication receipt has been established for this image. Do not mark image acceptance complete until the user retries and the Admin verifies each step.
- The earlier retry-with-original-file instruction is superseded by the 2026-12-05 disposable-failure policy above. Once that implementation is released, opening Menu will silently retire legacy Storage-only pending records and schedule cleanup; the user can then choose any fresh image normally. Do not clear browser sessionStorage or delete Storage objects manually.

PR #38 merged at `28233ff182e3bc25fcc012b731a05631135037b2`; static-check run `47376305680` passed 225/225 tests; Cloudflare Pages deployment `b8f68979-2410-4607-82aa-7d7efffedc6b` completed successfully from that exact merge commit. The change did not modify Supabase schema, catalog rows, publication pointers, Storage objects, orders, customers or Edge Functions.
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
- The category-artwork change was proposed in closed PR #31 and was not merged/deployed. Reconsider only after the user provides the Website UI brief. If included, implement only in the actual Website Production branch and test using production read-only data/current published assets; do not add a private preview page.

## Remaining production integration / acceptance sequence

1. Release the 2026-12-05 disposable-failure uploader correction after CI and PR review. Then the user hard-refreshes `https://flamechickadmin.pages.dev/` (Ctrl+F5), opens Menu, and selects a fresh image; the old Storage-only pending operation should be retired automatically without manual reconciliation.
2. Verify the new image at its newly reserved Storage path (existence, exact size and MIME), then verify authenticated catalog metadata read-back and the exact auto-publication receipt. If a fresh upload fails, Admin should automatically clean its exact path and immediately accept another image; only uncertain catalog metadata writes remain visible for verification.
3. Complete actual Product image upload/replace/restore/remove acceptance and confirm the production Website `https://flamechick.pages.dev/` renders the current published path while retaining backup objects.
4. Repeat image acceptance for Deals and Categories as appropriate.
5. Continue the user's customer Website UI tasks against `work/website-reliability-phase1-review` and validate on the single real production customer Website.
6. Only after Website and image workflow acceptance, start the generic deal configurator.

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
