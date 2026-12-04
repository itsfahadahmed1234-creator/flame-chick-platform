# CURRENT EXECUTION CHECKPOINT — 2026-12-04 — PRODUCTION WEBSITE ↔ ADMIN INTEGRATION

**Latest controlling user direction (supersedes older preview-related handoffs):** The only customer Website target is the real production site **https://flamechick.pages.dev/**. The user does not want a separate Website, preview deployment, or private draft-preview page used as the intended Admin↔Website workflow. They want catalog changes made in the existing Admin Panel to become visible on that production customer Website.

## Current production status (verified 2026-12-04)

- The user explicitly requires **one real customer Website only**: `https://flamechick.pages.dev/`. No separate Website, preview deployment, published-catalog preview page, or private Admin draft-preview page is wanted.
- PR #33 removed both preview pages and their page-only assets/tests, and removed the local preview-site harness from the Website release workflow. It merged into the actual Website Production branch `work/website-reliability-phase1-review` at `afaf675f84181db7db701fc63e616fae9dcb4435`. Cloudflare Pages Production deployment `2486fdc5-16f4-4a06-a3df-29a0005f3f9a` completed queued, initialize, clone, build and deploy successfully. Normal customer alias remains `https://flamechick.pages.dev/`.
- PR #32 removed the unwanted Admin top-bar preview shortcut and its CSS/test. It merged into `cloudflare/admin-production` at `923565780d1bc75949d4e75cc69f40bb58d36d85`. Admin static checks passed. First Cloudflare initialization timed out; retry of the same commit completed initialization, clone, build and deploy successfully as deployment `374f7740-07bd-41d8-a6a5-a469517d890e`. The Admin top bar no longer links to any Website preview. Normal Admin alias remains `https://flamechickadmin.pages.dev/`.
- PR #30's preview shortcut release has been superseded and undone by PR #32. Do not reintroduce it. PR #31's category-artwork experiment was closed unmerged and never reached production.
- Correct production targets: Website Pages project `flamechick`, production branch `work/website-reliability-phase1-review`; Admin Pages project `flamechickadmin`, production branch `cloudflare/admin-production`.
- These cleanup changes did not alter production catalog rows, publication pointer, product/deal/category values, orders, customers, Storage objects, migrations or Edge Functions. No image has been uploaded and no draft has been published.
- Do not modify `main`.

## Production catalog behavior and approved Save rule

The production customer Website dynamically loads only the current immutable V3 publication through the read-only `flame-chick-catalog` Edge Function. It validates publication metadata, checksum and the V3 schema; it never reads draft rows.

**User decision (2026-12-04): every successful Save in Admin must immediately publish its completed catalog change to the real customer Website.** There is no separate Publish button and no preview route. Admin completes all related writes and exact read-backs first, then calls the existing `flame_chick_catalog_publish` publisher once against the exact final draft revision. The publisher validates the full catalog, creates an immutable V3 snapshot and atomically updates the current publication pointer. The Website receives it on its next catalog load; no Website code redeploy is needed for an ordinary menu change.

A multi-step product/deal Save must never publish midway through the sequence. A failed related write/read-back stops before publication. A publication validation error or concurrent revision conflict leaves the previous customer publication current and clearly reports that the draft save completed but the Website was not updated. Retry/reconciliation must preserve the same publisher request ID and exact revision. No rollback action is exposed in the Menu editor.

### Released implementation (2026-12-04)

- PR #35 merged to `cloudflare/admin-production` at `af483a9a691358fdae2b7b64d04552e0a33e04f6`. It contains the one-publication-after-complete-Save behavior, exact revision receipt validation, safe image-operation publication/recovery, and removal of the obsolete Staff Admin draft-preview endpoint/CORS exception.
- Production `flame-chick-staff-admin` Edge Function is **v21 ACTIVE**, `verify_jwt=true`. It accepts the finite authenticated `catalog_publish` action; no browser direct PostgREST CRUD or service-role secret was added.
- Admin Pages project `flamechickadmin` successfully deployed PR #35 as deployment `55fe6778-f0e2-4a6b-89cf-b9ab6f9faece`.
- PR #36 merged at `168d670883a5ec6cd3be89b0cd7bb27c59d0171d`. It adds a one-time baseline bootstrap in the existing Menu workspace; Admin static checks passed.
- Admin Pages successfully deployed PR #36 as production deployment `88bf86af-870b-41c8-bdf3-5b8899c08b77` from that exact commit. Production alias remains `https://flamechickadmin.pages.dev/`.

### First publication: exact approved baseline

The user approved making the complete existing draft revision **122** the first customer Website baseline. The one-time bootstrap runs only after a signed-in Admin/Owner opens the Menu workspace. It reads publication history via the authenticated finite Staff Admin API and publishes only when all of these match exactly:
- The draft revision is 122.
- The current publication is publication #2 / revision 92.
- Its publication ID is `2e3d2cd4-40ba-4a97-b683-a09e3d5aea86`.
- Its snapshot SHA-256 is `8062b1961ee2c9e7668ed4039c9d2396c0fe66a7571a2591b1146eea113913c5`.
- No catalog mutation or image recovery is pending.

It uses the existing JWT-protected Staff Admin publisher, pins `expected_revision=122`, and reuses a fixed idempotency request ID. It does not alter a catalog row. If any revision, current publication, checksum or recovery state differs, it fails closed and leaves the public Website unchanged. If revision 122 is already published, it does not create another publication.

**Current read-only Production state after both code deployments (2026-12-04):** draft revision **122**; current customer Website publication **#2 / revision 92**; validation `ok=true`, zero errors. No publication call has run yet because the new Admin page has not been refreshed and its Menu workspace has not been opened in the signed-in Admin browser session. **Next activation step:** refresh `https://flamechickadmin.pages.dev/` (hard refresh if necessary), sign in if asked, and open **Menu** once. The one-time guarded bootstrap will then publish revision 122 using the signed-in Admin/Owner session. There is no need to edit a product or make a dummy Save. After this one-time publication, every successful Admin Save publishes its exact final revision automatically.

No product/category/deal fields, orders, customers or Storage objects were changed during these releases. No database migration was applied. GST remains deferred.

## Website/Admin and image workflow

- The existing Admin image uploader is already integrated for Products, Categories and Deals in the current Admin source. Source-level safeguards include JPG/PNG/WebP signature checks, <=5 MiB size, entity-specific unique Storage paths, session-JWT Storage calls, object metadata verification, user-bound recovery, revisioned Staff Admin metadata commands, backup reference rotation, restore and remove-reference behavior.
- The existing `flame-chick-media` bucket and related migrations were present in Production at the 2026-12-04 read-only check. No real upload/replace/restore/remove acceptance is complete. It needs user-supplied/approved image assets and explicit authorization for the first Production Storage object write.
- Product and deal artwork is already rendered by the current customer Website source from **published** image paths. Do not redo these renderers without a concrete failing browser case.
- The public customer Website menu category view does not yet pass category image paths through or display category banners. The attempted category-artwork PR #31 was closed and not merged. Reassess this after the user clarifies Website UI and publishing behavior, then implement on the true Website Production branch if wanted.
- Image writes should link to the Admin catalog draft using the existing secure uploader; they should not silently publish or modify the customer Website until the selected production publishing workflow authorizes it.
- Preserve old Storage objects and backup references; no physical object deletion or orphan cleanup until safe publication-aware reference logic is designed.

## Ordered next work

1. Finish PR #32 removing the unwanted Admin preview shortcut, pass Admin CI and its Cloudflare Pages deployment, and update handoffs.
2. Remove the separate private Admin draft-preview webpage and related presentation/test assets from the Website production source; run the normal Website checks and deploy the removal to `https://flamechick.pages.dev/`. Do not create a new preview branch or preview site.
3. Confirm the user's chosen production publishing behavior (Save auto-publishes vs separate Publish to Website). Then design and implement the secure Admin→published-catalog transition using existing server commands, snapshot validation, publish/rollback and audit controls.
4. Complete real image upload/replace/restore/remove acceptance using the user's approved assets. Then confirm the public production Website shows those images only under the chosen publication behavior.
5. Continue the user's additional customer Website UI changes in grouped, coherent work on `work/website-reliability-phase1-review`, with visual checks against the real production target. No alternate app/URL or private preview surface.
6. Only after the Website production and image work is accepted, begin the future reusable deal configurator in [the generic category-based deal design handoff](docs/handoffs/2026-12-04-admin-generic-category-deal-choice-configurator-design.md).

## Existing agreed future deal configurator

See `docs/handoffs/2026-12-04-admin-generic-category-deal-choice-configurator-design.md` for all approved decisions: category source → product once → expanded variants; per-variant deal surcharge; empty surcharge means Rs0; customer may mix and repeat selections; surcharge applies per selected unit; category-move warning retains the configured choice; new products/variants do not auto-join; inactive items become unavailable; and all pricing must be recomputed by the Order API and preserved through POS/history/receipt. Do not start implementation before production Website and image workflows are settled.

## Project guardrails

- Extend the existing apps; do not rebuild.
- Do not touch `main`; use isolated branches and reviewed PRs.
- Keep Supabase Free; no staging project or paid upgrade.
- Never use Supabase Logs Explorer, log-query APIs, Log Ingestion or log drains. Absolute restriction.
- No test orders, disposable catalog rows, or real customer data mutations.
- No production catalog write/publication/rollback, image Storage write/delete, migration or Edge Function deployment without explicit authorization and review.
- No service-role key in browser; preserve Staff Admin authenticated command/RPC allow-list.
- GST remains deferred.
