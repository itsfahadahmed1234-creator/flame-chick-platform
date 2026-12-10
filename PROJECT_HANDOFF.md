# CURRENT EXECUTION CHECKPOINT — 2026-12-04 — PRODUCTION WEBSITE ↔ ADMIN INTEGRATION


## LATEST ADMIN TASK — DELIVERY AREA DEACTIVATION + REVERSIBLE ARCHIVE — 2026-12-09 — PRODUCTION RELEASED

User decision: delivery areas are shown in three separate states in the existing Admin Delivery areas page: **Active**, **Deactivated**, and **Deleted / archived**. Reversible archive is distinct from temporary deactivation.

- PR #60, “Admin: separate delivery-area deactivation and reversible archive”, is **merged** into `cloudflare/admin-production`. Merge/deployment commit: `e05f2c03ec9092352c811795dfe56a911082cab9`. PR: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/60.
- **Production database migration applied:** `flame_chick_delivery_area_archive_v1`, Supabase ledger version `20261209104705`. It adds `delivery_areas.is_archived boolean NOT NULL DEFAULT false`.
- Post-migration verification: the existing area remains unarchived; RLS remains enabled; the internal delivery configuration RPC remains `SECURITY DEFINER`; only `authenticated` can execute its public wrapper (not `anon` or `service_role`); and the Orders foreign key remains `RESTRICT`. No delivery-area or order rows were modified by the migration.
- **Production Order API:** existing `flame-chick-order-api` is **version 21 ACTIVE**, `verify_jwt=false` preserved. The deployed version was built from the actual version 20 live bundle with only one functional change: the customer delivery-area query now filters `is_archived=eq.false` after `is_active=eq.true`. All five existing bundle files were retained. No real order/checkout test or database write was performed.
- Order API source drift remains a tracked caution: the deployed version 20 bundle differed from newer repository base source. The deployment intentionally excluded unrelated repository updates. Reconcile the deployed version 21 bundle against repository source before any future replacement.
- The documentation-only handoff commit `0e39c042d31b208c20079e59b8c9f35159a73451` produced a Pages deployment record, but Cloudflare marked it skipped (`is_skipped=true`, `skip_reason=path_config`) because it did not touch `apps/flame-chick-admin/*`. The canonical successful Admin release remains deployment `0962ef81-6e3a-486d-a695-420cc29e42cd`; no site rebuild or replacement occurred.
- **Admin Pages production deployment succeeded:** Cloudflare project `flamechickadmin`, deployment `0962ef81-6e3a-486d-a695-420cc29e42cd`, from merge commit `e05f2c03ec9092352c811795dfe56a911082cab9`. All five stages—queued, initialize, clone, build and deploy—succeeded. Canonical production URL: https://flamechickadmin.pages.dev/. Project root remains `apps/flame-chick-admin`, production branch `cloudflare/admin-production`, build command blank, output directory `.`, and path filter `apps/flame-chick-admin/*`; no project settings or environment variables were changed.
- CI on the merge commit: Admin Static Checks run `48308465391` passed; Edge Function type-check run `48308465361` passed. Cloudflare Pages check `148319078579` passed and reported “Deployed successfully”.
- Cloudflare Workers Build check `148319482831` failed on the separate Worker project `flame-chick-platform`, due to the previously observed unrelated Wrangler preview configuration. The Pages Admin deployment independently succeeded; no Worker configuration or deployment was changed.
- **Live Production acceptance confirmed by the user after deployment:** the user tested delivery-area deactivation, deletion/archive and restore in Admin and confirmed all three work properly. This confirms the visible flow and the reversible archive/restore behavior in the deployed Admin. No additional action is required on the existing area now.
- Deployment itself did not create an order, process payment, mutate catalog/staff data, or change secrets. The user’s later acceptance testing did exercise deactivation, archive and restore as intended.
- The detailed release record and remaining acceptance boundary are in `docs/handoffs/2026-12-09-admin-delivery-area-archive-continuation.md`.
- `main`, Website, POS and Rider source/deployments were not changed for this release. No Supabase Logs were accessed. Keep the Free plan; no staging project or paid upgrade.

## LATEST STAFF ADMIN RELEASE — 2026-12-08 — PRODUCTION DEPLOYED

PR #59, “Admin: scoped password reset and collapsed inactive staff roles”, is merged into `cloudflare/admin-production` at merge commit `2b02ee95353c7e0d0d77cde87df4ffe07424d580`. The source branch was `work/admin-password-recovery-inactive-roles-2026-12-08`, head `f0ff089ce8279b1410f01766797e246fce200267`. Do not modify `main`.

- Admin Staff & Riders now shows active roles in the main list and inactive role rows in a separate collapsed “Inactive roles” section. Existing Staff Audit history is retained.
- Eligible Admins/Owners can generate one-time recovery links for permitted other active staff only. Server checks enforce actor identity, active target role/profile, role hierarchy, exact Auth ID/email match and confirmed email; self-reset and Admin-target resets are denied. No email is sent. The dedicated callback changes only the password and does not accept invitations or mutate roles.
- The user confirmed adding the exact Supabase Auth Redirect URL: `https://flamechickadmin.pages.dev/reset-password.html`. Do not claim a live recovery flow has been exercised: no reset link was generated, no reset was initiated, and no staff account/password was changed.
- Existing `flame-chick-staff-admin` Edge Function deployed as **v27 ACTIVE**, `verify_jwt=true`. Only this existing function was deployed; bundled files: `index.ts`, `origin-policy.mjs`, `catalog-actions.mjs`, `dashboard-actions.mjs`, `invitation-error-messages.mjs`.
- Cloudflare Pages project `flamechickadmin` deployed exact merge commit `2b02ee95353c7e0d0d77cde87df4ffe07424d580` as deployment `50d9867a-8522-4392-b10d-3e9de10599c3`; every stage (queued, initialize, clone, build, deploy) succeeded. Deployment manifest includes `/reset-password.html` and `/reset-password.js`. Canonical project domain remains `https://flamechickadmin.pages.dev/`, production branch `cloudflare/admin-production`, project root `apps/flame-chick-admin`.
- Admin Static Checks PR run #569 (`48057200500`) on the final feature-branch head passed. The prior full Node test report was 244/244 passed, 0 failed on run #568; run #569 completed all configured checks successfully.
- No database migration, Auth user mutation, invitation, staff/role mutation, order/customer/catalog/Storage mutation, or password reset was made. No Website, POS or Rider source/deployment was touched. `main` was not modified. No Supabase logs were accessed.

Read Section 14 in `docs/handoffs/2026-12-08-restaurant-wide-staff-account-management-continuation.md` for the detailed production release record and remaining live acceptance boundary. Hard-refresh the Admin site (Ctrl+F5) before using Staff & Riders. Reset action availability is deployed, but do not generate a live link without the Admin deliberately choosing a named, eligible account; hand any generated one-time link only to that person privately.
### Live acceptance update — 2026-12-09

The user confirmed that password reset succeeded for a real Rider account and that the separate “Inactive roles” expand/collapse control is visible and working in Admin. This is the first reported end-to-end production password recovery acceptance. Record only the confirmed Rider test; no other staff password resets have been reported. The user did not report any role/account changes as part of this acceptance.


## LATEST ADMIN IMAGE UPLOADER TASK — 2026-12-05 (IN REVIEW)

User-approved behavior: a failed Storage-only image upload is a disposable attempt. It must not hold the product's image slot, require reconciliation/Continue, or force the user to reselect the same original file. Admin must be able to select a fresh image for the same product at once.

- Existing Admin app work is on isolated branch `work/admin-disposable-failed-image-uploads-2026-12-05`, targeting only `cloudflare/admin-production`.
- Storage client failures now attempt to delete only the failed attempt's newly allocated UUID path; current catalog image and backup paths are never targeted.
- Admin releases failed Storage-only attempts from the visible recovery list and starts fresh uploads at new paths. Failed cleanup paths are held in a hidden user-scoped cleanup queue in localStorage when available (sessionStorage fallback), silently retried and resumed on next Menu open.
- Legacy `uploading`, `uploaded`, and `cleanup_required` recovery records are silently retired/cleaned rather than asking Admin to reconcile them.
- If the persistent cleanup queue cannot be written because browser storage is unavailable/full, a volatile in-memory retry is kept while the Admin page remains open. If the browser closes before cleanup succeeds and neither localStorage nor sessionStorage can persist, cleanup cannot be guaranteed until a later online session.
- Only `linking` / `committed_unverified` remain visible because their catalog metadata command may already have reached the server. Never delete an object while its catalog reference outcome is uncertain.
- Existing authenticated Storage requests, validation, backup/restore, revision/idempotency and Save-to-Website auto-publish behavior remain.
- Detailed handoff: `docs/handoffs/2026-12-05-admin-disposable-failed-image-uploads.md`.
- **Released:** PR #39 (https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/39) merged to `cloudflare/admin-production` at `2748a2b6530857dbfd00f29640210384c39bfe84` on 2026-12-05. Admin Static Checks run `47494986935` passed all 230 tests; post-merge run `47495031605` also passed. Cloudflare Pages deployment `0fd624c7-4c57-4f26-a33c-bb0eb0fa6b32` deployed that exact commit; queued, initialize, clone, build and deploy stages all succeeded. The standard Admin alias remains `https://flamechickadmin.pages.dev/`.
- No Production Storage object, catalog row, publication pointer, order, customer record, migration or Edge Function was changed as part of this release. No real upload/delete acceptance test has been run.
- Network/browser downtime can delay Storage deletion. The hidden cleanup queue resumes later; it never becomes a user-facing reconciliation requirement for ordinary failed uploads.

The previous instruction to retry the original image file is superseded for Storage-only failures. Hard-refresh `https://flamechickadmin.pages.dev/` (Ctrl+F5) and open Menu; legacy Storage-only pending records are retired automatically and their exact paths enter hidden cleanup. Then select a fresh image. Do not clear browser sessionStorage or manually delete Storage objects.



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
- Admin Pages successfully deployed PR #36 as production deployment `88bf86af-870b-41c8-bdf3-5b8899c08b77` from that exact commit.
- PR #37 fixed image-recovery errors locking the product editor and corrected the stale auto-publish explanation. It merged at `7fd8700a8587946697eaabb925a351ba1bf158ab`; Admin static checks passed and Cloudflare Pages production deployment `8c2f4fe0-8220-4ec5-bc89-64531937a8da` completed successfully from that exact commit. The production alias remains `https://flamechickadmin.pages.dev/`.
- PR #38 removes the global lock for Storage-only failed uploads. It merged at `28233ff182e3bc25fcc012b731a05631135037b2`; Admin static checks run `47376305680` passed all 225 tests; Cloudflare Pages production deployment `b8f68979-2410-4607-82aa-7d7efffedc6b` completed all stages successfully from that exact commit. The production alias remains `https://flamechickadmin.pages.dev/`.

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
- Image upload/replace/restore/remove-reference operations publish only after Storage verification, authenticated revisioned metadata write, exact read-back and exact-revision publication. This is the selected and released Save→auto-publish behavior; do not reintroduce a separate Publish action.
- Preserve old Storage objects and backup references; no physical object deletion or orphan cleanup until safe publication-aware reference logic is designed.

## Latest image-upload recovery incident and Admin corrections (2026-12-04)

- User's failed upload left an operation for Product `d3322835-545a-4c8e-9d99-3c22ca3b6553`, stage `uploading`, reserved path `products/d3322835-545a-4c8e-9d99-3c22ca3b6553/1b70ab2d-b53c-4c82-9687-629be2626b97.jpg`.
- PR #37 separated media errors from catalog integrity errors so a failed upload no longer prevents opening another Product editor. It merged/deployed successfully as noted above.
- The user then clarified that a single failed image upload must not block other product edits, saves, or uploads, and that the same image must be retryable. PR #38 implements independent user-bound recovery records (up to 10) while transparently reading the previous single-record sessionStorage format.
- Storage-only stages (`uploading`, `uploaded`, `cleanup_required`, and already `published`) are isolated per item. Other products/categories/deals can be edited and saved, and other items can be uploaded. Only one unresolved image operation per exact catalog entity is allowed, to avoid competing replacements for the same item.
- Each pending item has its own retry control tied to its exact reserved Storage path. Retry requires the original file to match SHA-256, extension, MIME and size. If a previous attempt already reached Storage despite a lost/failed response, the code checks that exact object and verifies size/MIME before continuing rather than making a new upload.
- Before first catalog metadata linkage, the image payload is rebuilt from the latest current catalog record so a delayed retry does not replace unrelated edits made while the Storage upload was pending.
- The global fail-closed guard remains only for `linking` and `committed_unverified`, when a catalog metadata command may already have been accepted and duplicate writes must be avoided. It is not triggered by a Storage-only failed upload. This is an intentional narrow safety boundary, not a global image lock.
- PR #38 merged to `cloudflare/admin-production` at `28233ff182e3bc25fcc012b731a05631135037b2`; static-check workflow run `47376305680` passed (225 tests, 0 failures); Cloudflare deployment `b8f68979-2410-4607-82aa-7d7efffedc6b` deployed that exact commit successfully.
- No catalog rows, publication pointer, Storage objects, orders, customer records, migrations, or Edge Functions were modified by PR #37 or PR #38. The original failed upload's Storage state remains unverified; do not report that image as uploaded or published until the user retries it and Admin confirms the exact Storage metadata, catalog read-back, and publication receipt.
- Next user action: hard-refresh `https://flamechickadmin.pages.dev/` (Ctrl+F5), open Menu, then retry the existing pending item using the exact original image file. Other items should remain editable/uploadable while this Storage-only retry is pending. Do not clear sessionStorage or delete Storage objects manually.

## Ordered next work

1. User hard-refreshes `https://flamechickadmin.pages.dev/`, verifies another Product can be edited while the previous image retry is pending, and retries the exact original file for the retained Product upload.
2. Verify that retry reaches Storage at the same reserved path, passes exact size/MIME verification, links to the intended catalog item through the authenticated revisioned command, reads back the exact metadata, and publishes the exact revision. If it fails, keep its recovery record and investigate the displayed failure without Logs Explorer or manual object deletion.
3. Complete real Product image replace/restore/remove acceptance using user-approved assets; preserve backup objects. Confirm customer Website rendering from the actual published product paths.
4. Repeat image acceptance for Deals and Categories after the Product path is proven.
5. Continue the user's customer Website UI tasks only on `work/website-reliability-phase1-review`, verifying against `https://flamechick.pages.dev/`.
6. After Website and image workflow acceptance, begin the reusable deal configurator in [the generic category-based deal design handoff](docs/handoffs/2026-12-04-admin-generic-category-deal-choice-configurator-design.md).

## Existing agreed future deal configurator

See `docs/handoffs/2026-12-04-admin-generic-category-deal-choice-configurator-design.md` for all approved decisions: category source → product once → expanded variants; per-variant deal surcharge; empty surcharge means Rs0; customer may mix and repeat selections; surcharge applies per selected unit; category-move warning retains the configured choice; new products/variants do not auto-join; inactive items become unavailable; and all pricing must be recomputed by the Order API and preserved through POS/history/receipt. Do not start implementation before production Website and image workflows are settled.

## 2026-12-08 — Existing Auth account invitations without SMTP

- PR #51 was reviewed and merged by squash into `cloudflare/admin-production`. PR: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/51.
- Merge commit: `127edc458b60b9dce46086e6e69b7acbc94088ae`. The PR static-check workflow passed on the final reviewed head before merge (run #546; all steps successful).
- Cloudflare Pages Admin project `flamechickadmin` automatically deployed that exact merge commit to production. Deployment ID: `dca53ec7-4432-40b0-96cf-fe6b1b126290`; production deploy stage: success. Canonical URL: https://flamechickadmin.pages.dev. Project root remains `apps/flame-chick-admin`; production branch remains `cloudflare/admin-production`; no Pages project settings were changed.
- Supabase Edge Function `flame-chick-staff-admin` deployed from the same merged commit as version 25, status ACTIVE, `verify_jwt=true`. Bundle: `index.ts`, `origin-policy.mjs`, `catalog-actions.mjs`, `dashboard-actions.mjs`, `invitation-error-messages.mjs`. Post-deploy source verification found the `confirm_existing_email` action and server-side existing-user lookup in the live bundle.
- Behavior: invitations first look up the exact email in Supabase Auth server-side. An existing Auth account is recorded as a pending invitation without calling the email sender. Staff & Riders displays **Confirm existing email** only for a pending invitation without a linked Auth user. That action requires an active Admin/Owner JWT, the exact invitation ID, explicit acknowledgement that the intended person controls the email, and Auth read-back verification after `email_confirm: true`.
- The action does not grant the role by itself. The intended invitee must still sign in with the existing password at https://flamechickadmin.pages.dev/accept-invitation.html and accept the invitation. Only then should the role become active.
- No Auth user was changed, no staff invitation was created or confirmed by this release, no SMTP/global Auth setting was changed, no migration or database row mutation was run, and no Website/Rider/POS deployment was triggered by this release.
- **User update (2026-12-08): the attempted Owner invitation has been cancelled by the user.** Do not ask the intended Owner to accept it, recreate it, or continue the old-password acceptance procedure. Cancellation of an invitation does not prove that any matching Supabase Auth identity was deleted. The next account attempt must use the new staff-account architecture described below. Preserve existing Auth identities until inspected; do not delete/recreate to clear invitation state.

## 2026-12-08 — Restaurant-wide staff account management (CURRENT CONTINUATION)

The user clarified the main goal: **Admin (user) must be able to create Owner and other roles; Owner must be able to create and promote/demote Managers, Cashiers and Riders easily; the security must remain tight.** Staff account operations should be short and understandable, with no SMTP/email delivery dependency.

### Agreed role authority
- Admin may create Owner, Manager, Cashier and Rider accounts and manage Owner/operational staff. This workflow does not create or promote another Admin; the existing Admin role is protected.
- Owner may create Managers, Cashiers and Riders and promote/demote only among those three operational roles.
- Owner cannot create/promote another Owner or Admin, cannot elevate their own role, and cannot alter the Admin account.
- Manager, Cashier and Rider have no staff-account or role-management authority.
- Preserve existing branch scoping and operational role assignment rules.

### Intended user experience
Use the existing Admin → Staff & Riders workspace. Add a simple Add Staff action (email + allowed role + only required existing details), and simple role-change/promote controls on existing staff rows. Backend work, Auth identity handling, invitation state, and token generation remain behind the existing Staff Admin Edge Function. Staff sets their own password; Admin/Owner must not need to know or store staff passwords. No invitation, confirmation or password-reset email is to be sent.

### Security and design constraints
- Extend the existing Admin app, `flame-chick-staff-admin` Edge Function, private staff/invitation schema and trusted RPCs. No rebuild, parallel auth service, duplicate app, or extra Edge Function by default.
- Every privileged action must derive the actor from the verified JWT and trusted backend role lookup; enforce the matrix server-side, use finite allow-listed actions, preserve RLS/private-schema boundaries and audit role changes.
- Reuse existing Auth users safely; normalize/exact-match email, prevent duplicate identities and fail closed on ambiguous existing or cancelled invitations.
- A text-field email entry alone is not proof of mailbox ownership. Do not silently auto-confirm email or disable global confirmation controls. The implemented procedure requires an Admin/Owner to attest in person that the intended staff member can access the exact email account; this attestation is stored with actor/time before any Auth confirmation mutation. Existing unconfirmed identities are confirmed only after that attestation and an exact Auth user ID/email read-back. No confirmation email is sent.
- Supabase server-side `createUser()` and `generateLink()` are documented building blocks; raw tokens/links/passwords must never be exposed in browser storage, logs or audit payloads.
- Deactivation and role changes must prevent further privileged actions from stale sessions; test fresh server-side authorization and explicit session revocation as applicable.

### Current state and next step
- PR #51 remains the released Admin source baseline; merge commit `127edc458b60b9dce46086e6e69b7acbc94088ae`; production Staff Admin Edge Function v25 ACTIVE, `verify_jwt=true`.
- PR #51's no-SMTP existing-Auth pending invitation and `confirm_existing_email` support remain deployed. They are not yet the desired streamlined final staff-account workflow.
- User confirms the specific Owner invitation was cancelled. No new Owner has been created using the new flow. Do not assume cancellation removed an Auth identity.
- **Next session must start with a read-only source audit and action/state mapping, then propose the smallest additive implementation. Do not start coding or rebuild before that audit and user approval.**
- The detailed step-by-step continuation, security test matrix, baseline references and release guardrails are in [`docs/handoffs/2026-12-08-restaurant-wide-staff-account-management-continuation.md`](docs/handoffs/2026-12-08-restaurant-wide-staff-account-management-continuation.md).

## Project guardrails

- Extend the existing apps; do not rebuild.
- Do not touch `main`; use isolated branches and reviewed PRs.
- Keep Supabase Free; no staging project or paid upgrade.
- Never use Supabase Logs Explorer, log-query APIs, Log Ingestion or log drains. Absolute restriction.
- No test orders, disposable catalog rows, or real customer data mutations.
- No production catalog write/publication/rollback, image Storage write/delete, migration or Edge Function deployment without explicit authorization and review.
- No service-role key in browser; preserve Staff Admin authenticated command/RPC allow-list.
- GST remains deferred.


## 2026-12-08 — Restaurant-wide staff account management (latest controlling source-only checkpoint)

The user approved the architecture and instructed that implementation proceed carefully without affecting Website, POS or Rider. Work is isolated on branch `feature/restaurant-wide-staff-account-management-2026-12-08`, created from the audited `cloudflare/admin-production` source baseline `f96ef38df949e4d2ab7a6de866819e8ce8573b57`. Do not modify `main`.

**Source-only status:** no PR merge, production deploy, Edge Function update, database migration, Auth identity mutation, invitation creation, role change, secret/settings change, catalog/order/customer write or Storage mutation has occurred. Website, POS and Rider app source files were not changed. The existing Admin app and existing `flame-chick-staff-admin` Edge Function are the only application components changed in this feature.

### Read-only account findings

- Preserved Admin `itsfahadahmed1234@gmail.com`: confirmed Auth identity, active profile, active restaurant-wide Admin role.
- Preserved Rider `befahad1234@gmail.com`: confirmed Auth identity, active profile, active Rider role on Main.
- Previously cancelled Owner email `hanzlaawanx@gmail.com`: two invitation rows are cancelled with no linked Auth ID, but a confirmed, undeleted Auth identity already exists with no active staff profile or role. Never create a duplicate Auth user or auto-grant Owner. A new Admin-created Owner request should use the existing identity through the reviewed recovery-link flow after the Admin performs the identity attestation.

### Implemented on feature branch

- Existing Admin Staff & Riders UI now has actor-limited create-role choices, explicit in-person identity/email attestation, one-time private setup link display/copy/clear, and Change role controls with a reason and confirmation.
- Existing staff acceptance page now accepts both invite and recovery callbacks, strips Auth fragments from the URL, lets the staff member set a password (minimum 12 characters), and calls the existing acceptance action. All roles use this existing Admin acceptance page; Rider app source remains unchanged.
- Existing Staff Admin Edge Function uses server-side exact Auth email lookup and `/auth/v1/admin/generate_link` (not the email-sending invite endpoint). Brand-new Auth identities use generated invite links; already-confirmed identities use recovery links. If the exact Auth identity already exists but is unconfirmed, the function first stores the Admin/Owner's in-person identity and email-access attestation, explicitly confirms that exact Auth user, and reads back the same user ID/email plus `email_confirmed_at` before generating a recovery link. This sends no confirmation email; typing an address alone does not trigger confirmation. A phone-confirmation timestamp is not accepted as email confirmation. The function validates the action link and exact redirect, returns it once, and adds no-store response headers.
- Adds a private identity attestation and atomic role-change RPC through an additive migration. The database authority matrix is Admin → Owner/Manager/Cashier/Rider, Owner → Manager/Cashier/Rider only. No Admin creation, self-change, or Owner-to-Owner/Admin privilege is allowed.
- Role-change logic retains Main scoping, current append-only activation/deactivation audit, Rider profile provisioning, Rider offline transition and unresolved-delivery guard. Existing invitation state, exact Auth-email match, expiry, hard-delete, and accepted-state `sent_at` invariants are retained.
- The additive migration remains un-applied and must receive disposable-database syntax/behavior review before any Production approval.

### Verified source checks

- Admin Static Checks GitHub Actions run `48018379645` (#555), source/test checkpoint `29e3a4fac0b78f9ec7380a7e8d050161a97a41de`: passed; **237/237 Node tests** passed, static Admin invitation wiring passed, and POS/Rider inline scripts parsed.
- Edge Function Static Checks run `48018379570` (#155), same source checkpoint: passed; Deno type-check of configured functions plus existing synthetic Website Order API quote/checkout and RPC/catalog contract checks passed.
- Static CI does not prove SQL runtime behavior or live Auth link activation. No production staff creation, role promotion/demotion, stale-session or live setup-link test has been run.

### Exact continuation and guardrails

The detailed file list, source architecture, live-state findings, CI status and remaining test gates are in `docs/handoffs/2026-12-08-restaurant-wide-staff-account-management-continuation.md`. Read that handoff first when resuming.

- Working branch: `feature/restaurant-wide-staff-account-management-2026-12-08`.
- Production source branch: `cloudflare/admin-production`.
- Preserve Admin and Rider identities. Do not use the cancelled Owner invite; reuse its existing confirmed Auth identity only through the approved new flow.
- Do not merge, apply the migration, deploy the Edge Function, or deploy Admin Pages without explicit user authorization.
- Do not alter Website, POS or Rider source for this feature unless a concrete dependency is proven and separately approved.
- **Never use Supabase Logs Explorer, log-query APIs, Log Ingestion, log drains or any alternate Supabase log interface.** No Supabase logs were accessed in this work.


## 2026-12-08 — Restaurant-wide Staff Management — PRODUCTION RELEASED

The user explicitly authorized applying the migration and deploying the staff-management feature in the current Production database. This release is complete.

- PR #54 merged to `cloudflare/admin-production` at `043b4f71215c36f8202976825524461fa64fec0d`.
- Production migration `flame_chick_restaurant_wide_staff_management` applied successfully; Supabase migration ledger version `20261208083716`.
- Existing Edge Function `flame-chick-staff-admin` deployed as **v26 ACTIVE**, `verify_jwt=true`; all five deployed function source files were read back and matched the merged source.
- Existing Cloudflare Pages project `flamechickadmin` deployed the exact merge commit as deployment `b55288e0-32fb-45d8-b026-43f0f61cd6ce`; every deployment stage succeeded. Production alias remains https://flamechickadmin.pages.dev. Project root and production branch settings were unchanged.
- Post-merge Admin Static Checks run `48021421212` (#561) passed; Edge Function Static Checks run `48021422025` (#157) passed.
- Database post-migration checks confirmed new RPCs exist, only authenticated callers can execute the public wrappers, anon/service_role cannot, and no direct SELECT access was added to private invitation or role tables.
- Counts after migration: 10 historical invitation rows, 0 open invitations, 4 staff profiles and 4 role rows. No user, invitation, profile, role, order, customer, catalog item, Storage object or secret was created or changed by this release.
- Website, POS and Rider source and deployments were not touched.

### Next operator step
The Admin browser tab that was already open still showed the pre-release loaded page and old **Invite team member** dialog. The deployment is current; the tab is simply stale. Hard-refresh https://flamechickadmin.pages.dev/ with **Ctrl+F5**, then reopen Staff & Riders. Do not submit an old/stale invitation dialog.

The new staff-management UI/API is deployed, but no real staff account has been created and no role change has been exercised against a production identity. For the intended Owner, the previously cancelled email already has a confirmed Auth identity but no active profile/role. Do not create a duplicate or automatically grant Owner. An Admin must verify the intended person can access the exact email account in person, attest this in the new UI, and give the private one-time recovery link directly to them. Do not test by creating a disposable production staff identity or order.

Post-migration Supabase security checks still show one Auth warning for leaked-password protection being disabled and 52 informational RLS-enabled/no-policy lint findings; the informational count was the same before and after the migration. No unrelated Auth or RLS settings were changed.

The detailed deployment and migration record is in `docs/handoffs/2026-12-08-restaurant-wide-staff-account-management-continuation.md`.

**Absolute logs restriction remains:** never use Supabase Logs Explorer, log-query APIs, Log Ingestion, log drains or any alternative Supabase log interface. Do not modify `main`, rebuild, or deploy Website/POS/Rider for this feature.


## 2026-12-09 — Admin delivery-area reversible archive — Production schema applied

The user approved the additive delivery-area archive migration. It was applied successfully to the Production Supabase project `adkrxfnawdiljhjaavnj` on 2026-12-09.

- Supabase migration history records `flame_chick_delivery_area_archive_v1` as ledger version `20261209104705`.
- The source migration filename is aligned to that exact ledger version: `supabase/migrations/20261209104705_flame_chick_delivery_area_archive_v1.sql`. The test reference and detailed handoff are aligned too.
- Post-apply verification: `delivery_areas.is_archived` exists as `boolean NOT NULL DEFAULT false`; one existing area remains unarchived; RLS remains enabled; the internal RPC remains `SECURITY DEFINER`; only authenticated callers can execute the public wrapper; and the Orders-to-delivery-area FK remains `RESTRICT`.
- No delivery-area, order, customer, staff, catalog or other business row was changed by the migration. No archive/deactivation test was run against the existing area.
- The existing Order API remains deployed at version 20 and does not yet filter `is_archived`. The PR source includes the filter but has not been deployed.
- PR #60 remains a draft and unmerged on `work/admin-delivery-area-delete-2026-12-09`, targeting `cloudflare/admin-production`. Admin Pages and Order API deployments have not been performed.
- Next release steps require separate approval: deploy the existing Order API with the archive filter, then approve merging/releasing PR #60 and deploying Admin Pages. Only after both are live should archive/restore acceptance be performed using an explicitly approved test plan.
- Supabase project health after DDL still reports the existing leaked-password-protection warning and informational RLS/no-policy and unindexed-FK findings. Do not change unrelated Auth/RLS/index configuration as part of this feature.
- Never access Supabase Logs or log query interfaces. Do not modify `main`, POS or Rider.


---

## December 10, 2026 — authoritative current handoff pointer and delivered archive correction

Read `docs/handoffs/2026-12-10-new-chat-master-continuation.md` first when a new chat needs the cross-branch current state (POS Dine-in PR #61, Website V2/V3 source divergence, Staff Management and Admin release).

**Correction to the older delivery-area archive checkpoint below:** the lines saying PR #60 remains Draft/unmerged, Order API v20, Admin Pages not deployed and acceptance pending were a pre-release snapshot. They are superseded and must not be followed.

- PR #60 is merged into `cloudflare/admin-production` at `e05f2c03ec9092352c811795dfe56a911082cab9`.
- Production schema migration `flame_chick_delivery_area_archive_v1` is applied, ledger version `20261209104705`.
- Existing `flame-chick-order-api` is ACTIVE at version 21 with the archived-area filter.
- Existing Cloudflare Pages project `flamechickadmin` deployed production commit `e05f2c03...` as deployment `0962ef81-6e3a-486d-a695-420cc29e42cd`, canonical site https://flamechickadmin.pages.dev.
- The user explicitly tested the live deactivation, deletion/archive and restore controls and confirmed all three work properly. Do not repeat these actions just for verification.
- Preserve archived delivery-area rows and historical order links. Archive/restore is reversible; restore does not silently reactivate.
- Full release/acceptance evidence remains in `docs/handoffs/2026-12-09-admin-delivery-area-archive-continuation.md`.

No Admin app or Production change was performed as part of this documentation correction.
