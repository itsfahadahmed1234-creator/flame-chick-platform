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

## Essential technical truth: existing catalog publication behavior

The current public Website already loads the current immutable published V3 catalog dynamically through the read-only `flame-chick-catalog` Edge Function. It validates publication metadata, checksum and V3 schema. It does not read the unpublished Admin draft.

The current Admin primary Menu editor saves revisions to the unpublished draft using authenticated, revisioned, audited Staff Admin commands. Saving alone does not update the production Website. A distinct catalog publication operation currently switches the immutable current publication pointer, after which `flamechick.pages.dev` fetches the new publication on its next load without needing a Website code redeploy.

**This is the production integration gap to resolve:** make the intended Admin workflow update the production catalog safely, using the existing published-catalog path—not a preview page or a replacement Website. Before implementing, the user must decide whether:
1. every Admin Save should immediately publish to the production customer Website; or
2. Admin Save keeps a draft, and a separate explicit **Publish to Website** action makes the approved changes live.

Do not assume one of these behaviors. Ask the user once and implement exactly the selected workflow. Do not perform an actual production catalog publication or modify live menu data until the user explicitly authorizes the first production write/publication. Preserve publication validation, rollback and audit protection.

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
