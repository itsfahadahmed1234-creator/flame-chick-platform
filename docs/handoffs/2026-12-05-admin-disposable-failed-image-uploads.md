# Admin Disposable Failed Image Uploads — 2026-12-05

## User-approved behavior

A failed Storage upload is a disposable attempt, not a permanent reservation for the product's image slot. Admin must be able to choose a new image for that same product/category/deal without pressing Continue, reconciling a missing object, or retrying the exact original file.

The existing Admin app, authenticated Storage client, catalog command API, backup/restore behavior and Save-to-customer-Website publication flow must be extended, not rebuilt.

## Implementation branch

- Repository: `itsfahadahmed1234-creator/flame-chick-platform`
- Base / target production branch: `cloudflare/admin-production`
- Isolated implementation branch: `work/admin-disposable-failed-image-uploads-2026-12-05`
- Do not modify `main`.
- Production Admin alias remains `https://flamechickadmin.pages.dev/`.
- Production customer Website remains `https://flamechick.pages.dev/`.

## Intended behavior implemented for review

1. Each upload attempt continues to use a newly generated UUID Storage path with `x-upsert=false`.
2. The Storage client verifies the exact object metadata. If the upload request is rejected, times out, returns an unverifiable object, or the uploaded object fails size/MIME verification, the client attempts to delete only that attempt's new path. It never deletes the current catalog image or backup.
3. The failed attempt is removed from the active image-operation queue. The same catalog entity can immediately start a new upload with a fresh path; the old exact-file retry UI is removed.
4. If immediate deletion cannot be confirmed, the exact path is written to a hidden user-scoped cleanup queue (localStorage when available, sessionStorage fallback). The Admin silently checks whether the object exists, removes it if present, and retries cleanup failures on a delayed schedule and after the next Menu open. This cleanup queue does not occupy an active image slot and is not shown as a user-facing reconciliation card.
5. Old pre-release Storage-only records (`uploading`, `uploaded`, `cleanup_required`) are silently retired and scheduled for cleanup when the Menu is opened or a new image is selected.
6. Only the `linking` / `committed_unverified` states remain in the user-facing verification panel. These indicate that the authenticated catalog metadata command may already have reached the database. The exact reference must be read back/reconciled before replacing or deleting that image.
7. A local recovery-record persistence failure before catalog command dispatch is treated as a disposable Storage-only failure. The code marks the in-memory dispatch boundary immediately before sending the catalog command; an uncertain request after that boundary remains protected.
8. A successful upload still follows the unchanged secure sequence: Storage metadata verification → authenticated revisioned catalog write → exact catalog read-back → exact-revision automatic Website publication. Existing image backup rotation, restore, remove-reference, Admin/Owner authorization and no-service-role-in-browser rules remain.

## Resource and cleanup guarantees / limitations

- The client only attempts cleanup on the unique path reserved for the failed attempt; it does not delete existing current/backup objects.
- The hidden cleanup queue persists exact validated paths in localStorage when available (sessionStorage fallback) and retries without requiring Admin action. If browser storage cannot persist a cleanup task, the page keeps an in-memory retry while open; if the browser is closed or offline, no browser-only design can guarantee cleanup until a later online session.
- A browser/network outage or Supabase rejection can temporarily prevent deletion. A browser cannot guarantee deletion while it is offline or closed; the background queue resumes on the next Menu open. Therefore do not claim that every object is removed instantaneously when a network request itself is failing.
- A metadata write whose result is uncertain is not an ordinary upload failure. Its object must not be deleted until the catalog reference outcome is verified.
- No server-side janitor, new Edge Function, Supabase migration, bucket policy change or paid infrastructure was introduced.

## Files changed on the feature branch

- `apps/flame-chick-admin/catalog-media.js`
- `apps/flame-chick-admin/primary-catalog-admin.js`
- `apps/flame-chick-admin/app.js`
- `tests/catalog-v3-media.test.mjs`
- `tests/primary-catalog-admin.test.mjs`

## Verification and rollout state

**Implementation is in review; not merged or deployed.** The next release gate is the Admin Static Checks workflow on the pull request, including the new tests for rejected uploads, cleanup attempts, hidden retry-queue storage, and repeated fresh uploads. Review the generated PR diff and workflow outcome before merging.

No Production Storage object, catalog row, customer record, order, publication pointer, Edge Function, migration, or Cloudflare production deployment was changed by this implementation. Do not use Supabase Logs Explorer or any log-query/Log Ingestion path.

After CI passes and the PR is reviewed, merge only into `cloudflare/admin-production` and verify the exact successful Cloudflare Pages production deployment SHA. Then hard-refresh the existing Admin alias and perform user-authorized browser acceptance with an approved image. A real Storage upload/delete must not be performed as synthetic QA.
