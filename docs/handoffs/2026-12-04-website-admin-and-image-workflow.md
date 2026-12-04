# Production Customer Website ↔ Admin Catalog Integration and Image Workflow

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
- Production Admin alias remains `https://flamechickadmin.pages.dev/`.

### One-time initial publication bootstrap

The user approved the complete draft revision **122** as the initial customer Website baseline. The signed-in Admin/Owner Menu workspace now runs a one-time guarded bootstrap:
- Reads current publication history through the authenticated Staff Admin command API.
- Publishes only if the draft is exactly revision 122 and the current Website is exactly publication #2 / revision 92 with the verified publication UUID and snapshot hash.
- Requires no pending catalog mutation or media-recovery operation.
- Uses the same JWT-protected `catalog_publish` RPC with exact revision 122 and a fixed idempotency request ID.
- Makes no product/category/deal edit or draft-row mutation. If any state differs, it fails closed. If revision 122 is already current, it does nothing.

**Latest read-only Production state after deployment:** draft revision **122**; customer Website publication **#2 / revision 92**; validation passes with zero errors. The one-time publisher has not yet run because the new Admin page has not been refreshed and Menu opened in the signed-in Admin browser session. **Next step:** refresh `https://flamechickadmin.pages.dev/`, sign in if required, and open Menu once. That will activate the approved baseline through the authenticated session—no dummy Save or manual edit is needed. Every later successful Save publishes automatically.

No production catalog rows, publication pointer, Storage objects, orders or customer records were modified during either code release. No migration was applied.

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

## Remaining production integration / acceptance sequence

1. **Still unresolved:** user must decide whether each Admin Save should immediately publish to the customer Website, or Admin Save should retain the draft and a separate explicit `Publish to Website` action should make it live. The existing code currently works as draft-save followed by an explicit catalog publish operation. Do not silently change this behavior until the user answers.
2. Implement the selected secure Admin→published-catalog path using the existing immutable V3 snapshot, publisher validation, audit trail and rollback mechanisms. User has not yet authorized the first live catalog mutation/publication.
3. Complete real image upload/replace/restore/remove acceptance using user-approved files and explicit authorization for the first Production Storage object write. No preview page should be recreated; acceptance is against the real production workflow without exposing unpublished content to customers.
4. Continue the user's additional customer Website UI tasks against the real Website Production source and verify on `https://flamechick.pages.dev/`.
5. Only after production Website integration and image handling are accepted, start the generic deal configurator.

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
