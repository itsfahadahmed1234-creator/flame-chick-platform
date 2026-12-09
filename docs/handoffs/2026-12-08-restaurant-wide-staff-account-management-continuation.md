# Flame Chick — Restaurant-wide staff account management continuation

Updated: 2026-12-08
Repository: `itsfahadahmed1234-creator/flame-chick-platform`
Production source branch: `cloudflare/admin-production`
Production source baseline: `f96ef38df949e4d2ab7a6de866819e8ce8573b57`
Working branch: `feature/restaurant-wide-staff-account-management-2026-12-08`
Latest code/test checkpoint before this handoff refresh: `29e3a4fac0b78f9ec7380a7e8d050161a97a41de`
Supabase Production project: `adkrxfnawdiljhjaavnj` (Mumbai, Free)
Admin production URL: https://flamechickadmin.pages.dev/

## 1. Current checkpoint and scope

The user approved the staff-account architecture and instructed the work to proceed carefully without affecting the other applications. Implementation has begun only on the isolated feature branch above.

**This is source work only. It is not merged, deployed, or applied to Production.**
- No production migration has been applied.
- No Edge Function has been deployed or replaced.
- No Admin, Website, POS or Rider deployment has been triggered.
- No Auth user, invitation, profile, role, order, customer, catalog row, Storage object, secret or project setting has been modified.
- The new account-creation flow has not been used against a real staff member.
- The two preserved identities remain untouched.
- No test staff identity or test order has been created.

The feature branch was created from the exact audited `cloudflare/admin-production` source SHA above. `main` was not modified. Do not merge this branch or deploy it until the user has reviewed the changes and explicitly approves the production release.

## 2. Critical log restriction

The user explicitly prohibits Supabase log queries. **Never access Supabase Logs Explorer, log-query APIs, Log Ingestion, log drains, or any alternative Supabase log interface.** This restriction is absolute. No Supabase logs have been accessed during this work.

All Production inspection was limited to read-only database schema/function metadata, staff/Auth identity metadata and migration history. GitHub Actions checks were used for source validation; those are not Supabase logs.

## 3. Read-only Production identity check

The following state was checked before implementation, and no changes were made:

| Identity | Auth state | Staff profile | Active role |
|---|---|---|---|
| Preserved Admin `itsfahadahmed1234@gmail.com` | Confirmed, not deleted, non-anonymous | Active | Restaurant-wide Admin |
| Preserved Rider `befahad1234@gmail.com` | Confirmed, not deleted, non-anonymous | Active | Rider on Main |
| Previously invited Owner email `hanzlaawanx@gmail.com` | Existing confirmed Auth identity, not deleted, non-anonymous | No active profile | No active role |

Two prior invitations for the Owner email exist and both are `cancelled`, with no linked Auth user. The Auth identity itself still exists. Do not create a duplicate Auth user and do not assume that cancelling an invitation deletes its Auth identity. A future approved Owner creation should reuse the exact existing Auth identity through the new recovery-link path after an Admin performs the new identity attestation. No role has been granted to it.

## 4. Approved authority matrix

| Actor | Allowed staff actions |
|---|---|
| Admin | Create Owner, Manager, Cashier and Rider; change/deactivate existing Owner and operational roles |
| Owner | Create Manager, Cashier and Rider; promote/demote only among Manager, Cashier and Rider |
| Manager, Cashier, Rider | No staff account or role administration |

No new Admin can be created through this workflow. No user can change their own role. Owners cannot create, promote, demote, or deactivate an Admin or Owner. The matrix is enforced in database triggers/RPCs and also reflected in the UI; hiding controls is not the security boundary.

Manager, Cashier and Rider remain scoped to the existing Main branch. Admin and Owner remain restaurant-wide. Existing Rider profile provisioning, online/offline controls and unresolved-delivery checks are retained.

## 5. Changes currently on the feature branch

### Existing Admin application

Files:
- `apps/flame-chick-admin/index.html`
- `apps/flame-chick-admin/app.js`
- `apps/flame-chick-admin/styles.css`
- `apps/flame-chick-admin/accept-invitation.html`
- `apps/flame-chick-admin/accept-invitation.js`

Changes:
- The existing Staff & Riders workspace now presents a no-email **Add staff** flow.
- Role choices are limited by the logged-in actor: Admin sees Owner and operational roles; Owner sees operational roles only.
- The operator must affirm that the intended person was identified in person, can access this exact email account, and will receive the setup link privately.
- The one-time setup link appears in a short-lived dialog and can be copied. It is cleared when the dialog closes; the Admin app does not save it in localStorage or sessionStorage.
- Active staff rows show permitted Change role controls. A reason and explicit confirmation are required before a role change.
- Legacy invitation rows are identified as legacy. The old Confirm existing email UI has been removed from the new workflow.
- The existing acceptance page now accepts both `invite` and `recovery` callbacks, strips the token fragment from the URL, allows the user to set their own password (minimum 12 characters), and then calls the existing authenticated `accept_invitation` action.
- Every staff role uses the existing Admin acceptance page. The Rider portal itself was not changed; after activation, Riders use the existing Rider portal as before.

### Existing Staff Admin Edge Function

File: `supabase/functions/flame-chick-staff-admin/index.ts`

- Reuses the existing JWT-protected Staff Admin function and its server-only Auth Admin secret.
- New `create_staff` action (and the legacy `invite` action name mapped to it) validates the authenticated actor using the existing list/context RPC.
- It exact-matches the normalized email against existing Auth users using the existing server-side lookup.
- It calls Supabase Auth `/auth/v1/admin/generate_link`, not the email-sending invite endpoint.
- A brand-new Auth identity uses an `invite` action link. An already-confirmed Auth identity uses a `recovery` action link. If the exact Auth identity already exists but is not email-confirmed, the recorded Admin/Owner attestation is checked first; only then does the function explicitly set `email_confirm: true` for that exact Auth user and verify the same user's exact email and `email_confirmed_at` by read-back before generating a recovery link. This sends no confirmation email. A phone-confirmation timestamp is not treated as email confirmation, and typing an email address alone never triggers this mutation.
- The action link is checked for the exact Supabase Auth origin, expected verify path, token, type and configured redirect.
- The authenticated actor's identity attestation is stored before link issuance, and the existing service-only invitation finalizer links the Auth identity to the pending invitation.
- A new `change_role` action calls the new public invoker RPC.
- The old standalone `confirm_existing_email` action now fails closed; the only email-confirmation operation is embedded in the new create flow after the identity attestation has been recorded and is verified against the exact Auth user ID/email. It is not available as a separate action in the new Admin UI.
- Staff Admin responses include `Cache-Control: no-store` and `Pragma: no-cache` to prevent caching a bearer setup link.

Supabase's current Auth documentation describes generated links as a custom/manual link flow rather than the email-sending invitation endpoint:
- https://supabase.com/docs/reference/javascript/auth-admin-generatelink
- https://supabase.com/docs/reference/rest/v1/generatelink

### Origin policy

File: `supabase/functions/flame-chick-staff-admin/origin-policy.mjs`

- Adds `getStaffSetupRedirect()` for the allowed staff roles.
- All new setup links route to the existing Admin acceptance page, which is the only current page that verifies the invitation and calls the activation RPC.
- Existing exact-origin CORS policy remains unchanged. No broader wildcard or new production origin was added.

### Additive database migration (not applied)

File: `supabase/migrations/20261208140000_flame_chick_restaurant_wide_staff_management.sql`

The migration:
- Adds the one-time identity attestation actor/timestamp columns to the existing private invitation records.
- Extends the existing staff-role trigger with the Admin/Owner role hierarchy and protects the Admin role from deactivation.
- Extends the invitation trigger with the same hierarchy and one-time, immutable attestation rules.
- Preserves invitation identity immutability, exact Auth-email matching, send/accept/failure metadata requirements, valid status transitions, expiry checks, cancellation authorization and hard-delete prevention.
- Preserves the requirement for `sent_at` before an invitation can be accepted.
- Adds a private attestation RPC and a public `SECURITY INVOKER` wrapper.
- Adds an atomic, idempotent role-change RPC and public invoker wrapper. It deactivates the prior role and creates the new role in one transaction, using existing triggers for audit.
- Resolves operational staff to Main, reuses the current Rider profile provisioning helper and prevents Rider role changes while unresolved active delivery work exists.
- Patches the existing private staff command's acceptance branch to reactivate a previously inactive profile only when the Auth identity is still live.
- Extends the existing invitation list projection with the attestation fields.
- Checks that function wrappers have the intended ownership/security/search path and that no direct table SELECT access is added for anon, authenticated or service_role.

Important implementation safeguards:
- The role change uses row locks, request IDs and reason-bound replay checks.
- A role-change transaction rolls back all changes if the new role or Rider profile cannot be safely provisioned.
- The existing append-only staff role audit remains the audit mechanism for activation/deactivation. A role change appears as the paired deactivation and activation events with the same request ID/reason.
- The new invitation attestation fields record who attested and when; they are not a password/token field.
- The migration has **not** been run against Production. Static source review is not equivalent to executing it on a disposable database. A SQL parse/behavioral validation remains a release gate.

## 6. Other application impact assessment

No source file under Website, POS or Rider was changed. The final source comparison against `cloudflare/admin-production` found 14 changed paths, limited to:
- Admin application files;
- the existing Staff Admin function and its origin-policy helper;
- one new additive staff migration;
- staff acceptance/role/origin tests;
- two CI workflow branch allowlists; and
- these handoff documents.

Read-only consumer review found:
- POS order mutations use current database staff-role authorization.
- Rider offer responses and delivery mutations check the live Rider role/profile through database functions; the Rider API's short-lived dispatch-read cache does not authorize those protected mutations.
- The new role-change transaction disables the existing Rider profile and sets its availability/offers offline when a Rider is changed to a different role, and it rejects changes that would strand unresolved active deliveries.

The Website/POS/Rider application files were not modified, and no deployment was triggered. Admin and Staff Admin are still the only application/function source components intended to change for this feature.

## 7. Test status

The following source checks were run through GitHub Actions on the feature branch:

- **Admin Static Checks:** passed on code/test checkpoint `29e3a4fac0b78f9ec7380a7e8d050161a97a41de`, GitHub Actions run `48018379645` (run #555). Node 22 syntax checks passed; **237/237 tests passed**; Admin static asset/invitation wiring passed; POS and Rider inline browser scripts parsed successfully.
- **Edge Function Static Checks:** passed on the same checkpoint, GitHub Actions run `48018379570` (run #155). Deno checked all configured Edge Functions; the existing synthetic Website Order API quote/checkout tests and RPC/catalog contract tests also passed.
- Earlier CI attempts caught and corrected a malformed test-file newline, a stale static assertion, and a TypeScript const reassignment. The latest two workflows above are green after those corrections.
- The SQL migration itself has not been applied or executed. Do not claim its runtime/transaction behavior has been proven by the static checks.
- No live account-creation, setup-link consumption, password update, role promotion/demotion or stale-session acceptance test has been performed.

The CI workflows run static tests/type checks only. They do not deploy applications, deploy Edge Functions, or apply database migrations. The handoff documents are being refreshed after this tested source checkpoint; application/function/SQL source is unchanged after the green runs.

## 8. Current file-change boundary

Current intended changed paths:
- `.github/workflows/ci-admin-static.yml`
- `.github/workflows/ci-edge-functions.yml`
- `apps/flame-chick-admin/accept-invitation.html`
- `apps/flame-chick-admin/accept-invitation.js`
- `apps/flame-chick-admin/app.js`
- `apps/flame-chick-admin/index.html`
- `apps/flame-chick-admin/styles.css`
- `supabase/functions/flame-chick-staff-admin/index.ts`
- `supabase/functions/flame-chick-staff-admin/origin-policy.mjs`
- `supabase/migrations/20261208140000_flame_chick_restaurant_wide_staff_management.sql`
- `tests/admin-invitation-acceptance.test.mjs`
- `tests/staff-admin-origin-policy.test.mjs`
- `tests/staff-admin-role-boundary.test.mjs`
- `tests/staff-main-branch-rider-provisioning.test.mjs`
- `PROJECT_HANDOFF.md`
- `docs/handoffs/2026-12-08-restaurant-wide-staff-account-management-continuation.md`

Do not add Website/POS/Rider application source or unrelated production changes to this feature branch.

## 9. Remaining work before any release

1. Confirm the Admin Static Checks rerun after the last migration/test parity update.
2. Run a full final source diff review and verify only the paths in the boundary list changed.
3. Review the generated-link API request/response shape against the exact current Supabase Auth JS/REST contract; test through mocked/safe non-production Auth fixtures before any live use.
4. Validate the new migration syntax and transactional behavior in a disposable local Postgres/Supabase-compatible environment. Do not use Production as a migration test target.
5. Add/verify a test for link expiration/replay, wrong-email acceptance, cancelled invitation, inactive inviter and actor role revoked before acceptance.
6. Confirm exact expiry behavior of Supabase-generated Auth action links separately from the existing invitation row's `expires_at`; do not present the invitation expiration as the actual token expiration unless verified.
7. Run a complete behavioral test of new staff activation and role-change logic without creating any test production account.
8. Update both handoff documents with the final test/run IDs and exact final feature branch SHA.
9. Only after review, ask the user for explicit permission for any Production migration, function deploy or Admin deployment. Do not merge or deploy by inference.

## 10. Guardrails to carry forward

- Do not modify `main`.
- Do not rebuild any application.
- Do not change the preserved Admin or Rider credentials/accounts.
- Do not send invitation, confirmation or password-reset emails.
- Do not disable global Auth email-confirmation settings.
- Do not expose service-role secrets, raw tokens or passwords in the browser or persistent browser storage.
- Do not create production staff/test identities or test orders without explicit authorization.
- Do not apply the migration, deploy the Edge Function, merge the branch or deploy Admin Pages without explicit authorization.
- Never use Supabase log queries, Logs Explorer, Log Ingestion, log drains or any alternate Supabase log interface.


## 11. Production migration and deployment — completed 2026-12-08

The user explicitly authorized applying the migration and deploying through the existing Production database and applications. The release was completed in this order: apply database migration → deploy existing Staff Admin function → merge PR → allow the existing Admin Pages GitHub integration to deploy.

### Production database
- Supabase Production project: `adkrxfnawdiljhjaavnj`, region `ap-south-1`, PostgreSQL 17.12, status `ACTIVE_HEALTHY`.
- Applied migration name: `flame_chick_restaurant_wide_staff_management`.
- Production migration ledger version: `20261208083716`; migration applied successfully.
- Verified after application: public invoker RPCs `flame_chick_staff_change_role(uuid,text,text,uuid)` and `flame_chick_staff_attest_invitation(uuid)` exist; internal functions are owned by postgres.
- Verified function grants: `authenticated` can execute both public RPCs; `anon` and `service_role` cannot. Direct SELECT of private invitation rows and public user role rows remains unavailable to `authenticated` and `service_role`.
- Verified the existing private Staff Admin command was patched with the invitation attestation fields and the inactive-profile acceptance upsert.
- Post-migration counts remain 10 invitation records (0 open), 4 profiles and 4 role rows. No staff identity, invitation, profile, role, order, customer, catalog, Storage object or secret was created/modified by the migration.

### Existing Staff Admin Edge Function
- Deployed `flame-chick-staff-admin` as **version 26**, status `ACTIVE`, `verify_jwt=true`.
- Deployed files: `index.ts`, `origin-policy.mjs`, `catalog-actions.mjs`, `dashboard-actions.mjs`, `invitation-error-messages.mjs`.
- Retrieved the live function after deployment and compared all five files with the merged feature-branch source; every file matched exactly.
- No additional Edge Function was created and no secret/environment setting was changed.

### Admin Pages
- PR #54: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/54
- Squash merge commit: `043b4f71215c36f8202976825524461fa64fec0d` on `cloudflare/admin-production`.
- Cloudflare Pages project: `flamechickadmin`; root remains `apps/flame-chick-admin`; production branch remains `cloudflare/admin-production`.
- Production deployment: `b55288e0-32fb-45d8-b026-43f0f61cd6ce`; URL: https://b55288e0.flamechickadmin.pages.dev.
- All deployment stages (queued, initialize, clone, build, deploy) succeeded. Cloudflare marks this deployment canonical for the project; project domain remains https://flamechickadmin.pages.dev/.
- The production Admin update was the only application deployment. Website, POS and Rider were not changed or deployed.

### Post-merge CI
- Admin Static Checks: workflow run `48021421212` (#561), completed successfully.
- Edge Function Static Checks: workflow run `48021422025` (#157), completed successfully.

### Post-migration security review
- The new RPC privilege checks passed as listed above.
- Supabase security issue checks report one existing Auth warning: leaked-password protection is disabled. They also report 52 informational `RLS enabled, no policy` lint findings; this count was the same before and after the migration. The migration did not add direct table access or RLS policies and did not change this finding count. Do not silently change Auth password policy or unrelated RLS configuration as part of this feature.
- No Supabase logs were accessed.

## 12. Immediate Admin browser instruction and remaining functional acceptance

The Admin browser tab that was already open still showed the pre-release DOM and the old **Invite team member** dialog after the Cloudflare deployment. This is an old loaded page, not evidence that the deployment rolled back. Before using Staff & Riders, hard-refresh the Admin site with **Ctrl+F5** and reopen the Staff & Riders screen. Do not submit any old/stale invitation dialog.

Production source, database migration and deployment are now in place, but the following were **not** tested by creating a real user or changing a production role:
- Creating the intended Owner with the previously confirmed Auth identity (the new flow should use recovery; no Owner role has been granted yet).
- Consuming a setup link, setting a password, and accepting the pending role.
- A real role promotion/demotion and verification in POS/Rider permissions.

Do not create the Owner automatically. The Admin must verify in person that the intended person can access the exact email account and then personally attest this in the new UI. The setup link should be handed directly and privately to that person. No test staff identity or test order has been created.

**All standing restrictions remain:** do not modify `main`; do not rebuild; do not deploy Website/POS/Rider for this feature; do not change Admin/Rider credentials; never use Supabase Logs Explorer, log-query APIs, Log Ingestion, log drains or any alternate Supabase log interface.


## 13. 2026-12-08 — Admin password recovery and inactive-role disclosure — IN REVIEW

The user approved implementation on an isolated source branch. This work is **not merged and not deployed**.

- Production source baseline: `cloudflare/admin-production` at `dcd9cf0cd66df8c67aee4317364f1beec6ee329a`.
- Working branch: `work/admin-password-recovery-inactive-roles-2026-12-08`.
- Latest code/test checkpoint: `9077c471e64298cbd05033b12906f9f879290788`; latest PR head after handoff refresh: `45f7b8229ec1c69deb29b56d0b98543a0e07be0e`.
- Draft PR #59: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/59.
- Scope is limited to Admin UI, existing Staff Admin Edge Function, callback-page source, tests, CI workflow and this handoff. No SQL migration is included.

### Implementation on the working branch

1. **Admin-assisted password recovery:** active staff rows eligible under current permissions have a Reset password action. Admin may generate a reset for an Owner or operational staff; Owner may generate one for Manager, Cashier or Rider. The caller cannot reset their own password, Admin targets are excluded, and inactive/unconfirmed accounts are excluded. The server resolves the caller from its bearer JWT, validates the selected active role and profile, verifies the exact Auth user ID/email and confirmed email, then requests a Supabase Auth recovery link using the existing server-side Auth Admin key. No email is sent. The one-time bearer link appears in a dialog and is cleared on close; Admin must hand it privately to the named person.
2. **Dedicated reset callback:** `apps/flame-chick-admin/reset-password.html` and `.js` accept only a Supabase `type=recovery` session. They remove token fragments from the address bar, validate the authenticated user, let that user choose a 12–128 character password, and update only that user's password. This page never calls `accept_invitation` or the Staff Admin function; the staff role is unchanged.
3. **Inactive roles:** the main Staff list now renders active roles only. A separate collapsed “Inactive roles” list shows inactive role rows, deactivation dates and reasons. Existing Staff Audit history remains intact. Inactive entries are read-only in this list.
4. **Email reuse:** the existing Create Staff flow already supports reusing the same confirmed Auth identity after its previous Flame Chick role is inactive, provided no open/pending/failed invitation remains. It generates a recovery-type setup link for the existing Auth account and activates the newly invited role on acceptance. The old role and its audit history stay preserved. This feature did not change that existing invitation behavior.

### Verification

- Admin Static Checks push run #566, ID `48056798490`, on checkpoint `9077c471e64298cbd05033b12906f9f879290788`: **passed**. JavaScript syntax, the full configured Admin Node test command (including the dedicated password-reset test and role-boundary tests), static Admin asset/reset callback checks, and POS/Rider browser-script parsing passed.
- Admin Static Checks PR run #567, ID `48056805213`, on code checkpoint `9077c471`: **passed**.
- After the handoff refresh, Admin Static Checks PR run #568, ID `48057069682`, on latest PR head `45f7b8229ec1c69deb29b56d0b98543a0e07be0e`: **passed**; Node test report was **244/244 passed, 0 failed**, with syntax, asset and POS/Rider script checks also passing.
- Edge Function Static Checks run #158, ID `48051810408`, on Edge source commit `33d7892db78e43b5ebeb1dff50bf1092ecd68a85`: **passed**, including Deno type-check. No Edge source changed after that run; the later correction was test-file structure only.
- A prior Admin check failed because new tests were accidentally nested inside an existing test. This was corrected in commit `9077c471`; the two latest Admin runs above passed.
- The Cloudflare Workers Builds preview check for the working-branch push stopped with `build_outcome=fail`; its trigger was the exact feature-branch name and its deploy command was `npx wrangler preview`. It did **not** deploy a production Worker. This is separate from the passing GitHub checks.

### Release gate — do not use Reset password until this is completed

Supabase Auth's redirect allowlist has not been changed. Before any deployment or live reset, add and verify this exact Redirect URL in Supabase Authentication → URL Configuration:

`https://flamechickadmin.pages.dev/reset-password.html`

The Edge Function's exact-origin/path allowlist is already in the branch, but it cannot override Supabase Auth's own redirect allowlist. Do not generate or share live reset links until the Auth URL is allowlisted and tested with a safe eligible staff account. No Supabase Auth settings were modified in this work.

### Not done

- No merge of PR #59, no production Admin Pages deployment, no Edge Function deployment, no Supabase migration or project setting update.
- No staff account, Auth identity, invitation, role, order, catalogue item, customer record, Storage object or secret was changed.
- No Website/POS/Rider source or deployments were changed.
- No Supabase logs were accessed.

### Next step

Review PR #59 and the Auth redirect allowlist gate. Obtain the user's explicit approval before adding the Auth Redirect URL, deploying the existing Staff Admin Edge Function, merging PR #59 or deploying Admin Pages. Keep the PR draft until the redirect gate and any requested review are resolved.


## 14. 2026-12-08 — Password recovery and inactive-role disclosure — PRODUCTION RELEASED

The user confirmed the exact Supabase Auth Redirect URL was added before release:

`https://flamechickadmin.pages.dev/reset-password.html`

No Supabase Auth configuration was edited by the assistant. The redirect allowlist was not independently re-read through the available project tools; the above gate is recorded as completed based on the user's confirmation.

### Merge and source
- PR #59: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/59 — merged.
- Feature branch: `work/admin-password-recovery-inactive-roles-2026-12-08`.
- Feature head: `f0ff089ce8279b1410f01766797e246fce200267`.
- Target/release branch: `cloudflare/admin-production`.
- Merge commit: `2b02ee95353c7e0d0d77cde87df4ffe07424d580`.
- `main` was not modified.

### Existing Staff Admin Edge Function
- Deployed only `flame-chick-staff-admin` as **version 27**, status `ACTIVE`, `verify_jwt=true`.
- Bundled source files from the merged feature head: `index.ts`, `origin-policy.mjs`, `catalog-actions.mjs`, `dashboard-actions.mjs`, and `invitation-error-messages.mjs`.
- Supabase returned function source checksum `fb22b5c154ce5f18489e3f668789738edfbde21a79e3795dfa32e601139e9e8f`.
- No other Edge Function was deployed. No secrets or function environment variables were changed.

### Cloudflare Pages Admin release
- Project: `flamechickadmin`; project root `apps/flame-chick-admin`; production branch `cloudflare/admin-production`.
- Deployment: `50d9867a-8522-4392-b10d-3e9de10599c3`, created 2026-12-08 12:48:07 UTC.
- Exact deployed commit: `2b02ee95353c7e0d0d77cde87df4ffe07424d580`.
- Final stage: `deploy / success`; queued, initialize, clone_repo, build and deploy all report success.
- Deployment file manifest includes `/reset-password.html` and `/reset-password.js`.
- Project domain remains `https://flamechickadmin.pages.dev/`. The project source connection, production branch and build root were not changed.

### Checks
- Admin Static Checks PR run #569, ID `48057200500`, for final feature head `f0ff089`: completed successfully.
- The earlier full Node test report in Admin Static Checks run #568 was **244 passed, 0 failed**; final run #569 passed its configured steps.
- Earlier Edge Function Static Checks run #158 passed Deno type-check on the unchanged Edge implementation before the final handoff-only commits. The deployed source was from the final feature head.

### Operator boundary and not done
- The source feature is deployed; no password reset has been exercised end-to-end. No recovery link was generated or copied, and no staff password was changed.
- The Admin UI must be hard-refreshed with Ctrl+F5 before inspection. The main Staff list should contain active roles only; inactive roles are in the collapsed “Inactive roles” disclosure.
- When Admin deliberately invokes Reset password for an eligible, named person, the one-time bearer link must be handed privately to that exact person. It must not be posted in chat, logs, tickets, or shared channels. The staff member must complete the dedicated recovery page themselves.
- No database migration, Auth user/profile/role/invitation mutation, staff account creation/deletion, order/customer/catalog write, Storage write/delete, or secret/config mutation was made by this release.
- Website, POS and Rider source/deployments remain untouched. No Supabase logs were accessed.
- Keep the existing rules: no `main` changes, no rebuilds, no unapproved production writes, and never inspect/query/ingest/export Supabase logs.


## 15. 2026-12-09 — First live acceptance reported successful

The user confirmed:
- The Admin-assisted **Reset password** flow successfully reset a real Rider account.
- The separate **Inactive roles** expand/collapse button is visible and expands the inactive staff section as intended.

This is user-reported production acceptance, not a separately instrumented or independently reproduced test by the assistant. No bearer recovery link or password was provided in chat. Record no staff identity or password. Do not infer that the reset flow has been exercised for other roles (Manager, Cashier or Owner); only the Rider case was reported successful.

The user also confirmed the inactive-role UI is visible and works. The design remains: active roles in the main staff list; inactive role records under the separate expandable section; immutable Staff Audit history remains preserved.

No further production changes were made in response to this acceptance report. Existing release details remain in Section 14. Continue the standing restrictions: no `main` changes, no Website/POS/Rider changes, no unapproved staff/account/data mutations, and never access Supabase logs.
