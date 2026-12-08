# Flame Chick — Restaurant-wide staff account management continuation

Date: 2026-12-08
Repository: `itsfahadahmed1234-creator/flame-chick-platform`
Production Admin branch: `cloudflare/admin-production`
Current Admin source baseline: PR #51 merge `127edc458b60b9dce46086e6e69b7acbc94088ae`
Branch tip before this documentation checkpoint: `3c4fba46f3a156de1c09fb4f32e0b0470de13aa6`
Supabase Production project: `adkrxfnawdiljhjaavnj` (Mumbai, Free)
Admin production URL: https://flamechickadmin.pages.dev/

## 1. Exact point to resume from

The user has approved the **goal and high-level direction** for a restaurant-wide staff account-management system. They have **not** approved or requested implementation to begin blindly. The next session must resume at the **read-only source audit and implementation design step**, then implement by extending the existing Staff & Riders feature.

The user explicitly cancelled the previous Owner invitation. Treat that invitation as cancelled. Do not ask the intended Owner to accept it, recreate it, or continue the old existing-password acceptance procedure.

No new Owner account has been created through the proposed new flow. Do not assume that cancelling the invitation also deleted an Auth user or removed any historical invitation row. Before any future account creation, inspect the exact email's Auth identity and related pending/cancelled invitation state through safe, authorized server-side means. Reuse or safely resolve an existing identity; never create a duplicate or delete an account merely to clear an invitation.

**Do not rebuild any application.** Extend:
- the existing static Admin app at `apps/flame-chick-admin`;
- the existing Staff & Riders screen and its existing role/account UI;
- the existing JWT-protected Supabase Edge Function `flame-chick-staff-admin`;
- the existing private invitation, staff-role, branch-assignment and audit/RPC model, after inspecting its real current schema and contracts.

Do not create a new Admin app, authentication service, parallel staff database, or separate Edge Function unless a source-level finding demonstrates that the existing design cannot support the requirement and the user approves that change.

## 2. User's actual objective

The objective is **very easy staff administration with tight backend security**:

- The Admin (the user) must be able to create an Owner and create/manage operational roles.
- An Owner must be able to create staff and promote/demote Riders, Cashiers and Managers without a long invitation or SMTP process.
- No automatic invitation, confirmation, or password-reset email should be required.
- Staff should have a quick, understandable first-login/account-activation experience.
- Staff credentials must remain private; the Admin/Owner should not need to know or store staff passwords.
- The same restaurant staff identity/role model must serve the existing Flame Chick apps. Do not create app-specific duplicate identities.
- The experience should be a short email + role selection, with optional existing branch assignment where the current role model requires it. Technical Auth, token, and database steps remain invisible to the operator.

## 3. Agreed role authority matrix

| Actor | May create / assign / promote | Must not be allowed |
|---|---|---|
| Admin | Owner, Manager, Cashier, Rider; may manage existing staff roles and account status | Do not introduce another Admin role or elevate a second Admin unless the user explicitly approves that separate high-privilege action |
| Owner | Manager, Cashier, Rider; may promote/demote among these three operational roles | Cannot create/promote/demote Admin or Owner; cannot grant self higher authority |
| Manager | No staff account administration | Cannot manage roles or create staff accounts |
| Cashier | No staff account administration | Cannot manage roles or create staff accounts |
| Rider | No staff account administration | Cannot manage roles or create staff accounts |

Owner may promote a Rider or Cashier to Manager, promote/demote among all three operational roles, and create a new operational staff identity. The backend must enforce the same matrix even if a client crafts a request manually.

Preserve current restaurant/branch scoping. Do not silently turn branch-scoped operational roles into unrestricted restaurant-wide roles. Inspect the current branch-assignment rules and carry them through the new create/promote workflow.

## 4. Intended operator workflow

### Create staff
1. Admin or Owner opens the existing **Staff & Riders** screen.
2. Selects **Add staff**, enters the email, and chooses a role from only the roles that actor is permitted to assign.
3. Supplies only required existing fields (for example display name or branch assignment if the current schema requires them).
4. Confirms the action.
5. The existing Staff Admin Edge Function validates the actor, role boundary, email/account state, branch scope and idempotency; then creates/reuses the Auth identity and records the pending staff assignment.
6. No email is sent. The panel provides a secure, one-time account-setup handoff for the staff member through the approved out-of-band process. Staff sets their own password privately.
7. Staff completes activation; only then is the role active.

### Promote or change role
1. Admin or Owner opens the existing staff row and chooses **Change role**.
2. The UI shows only roles that actor may grant.
3. Backend verifies the actor's current trusted role and the target's current status/role, applies the permitted change, and writes an audit record.
4. The change takes effect through server-side role checks, not stale client metadata or a user-editable JWT claim.

### Disable or restore access
Prefer the existing audited deactivation/reactivation model if source review confirms it. Do not delete Auth users or historical staff/order/audit references as a shortcut. A role removal or deactivation must prevent further privileged actions even when the person still has a previously issued browser session. Verify session/token handling before deciding whether explicit session revocation is also required.

## 5. No-email account setup — design requirements, not yet implemented

Supabase Admin APIs provide server-side account creation and link generation without requiring the browser to possess a service-role key. Supabase documents:
- `auth.admin.createUser()`: https://supabase.com/docs/reference/javascript/auth-admin-createuser
- `auth.admin.generateLink()`: https://supabase.com/docs/reference/javascript/auth-admin-generatelink

Use the existing server-only Supabase Auth Admin client inside `flame-chick-staff-admin`. Never expose the service-role/secret key in the Admin browser, local storage, client bundle, or responses.

A generated setup/recovery link may be the basis for the no-email bootstrap, but the exact supported sequence must be verified against the current Supabase Auth version and current app acceptance code before implementation. Specifically establish:
- how a brand-new Auth identity is created without sending an email;
- how a one-time, expiring setup link is generated for that identity without dispatching email;
- how the existing `accept-invitation.html` or a carefully extended activation page safely consumes the link, removes token material from the URL, lets the staff member set their own password, and activates the correct pending staff assignment;
- how an existing Auth identity is handled without duplicate creation or account takeover;
- what happens when a setup link expires, is replayed, is used for a different email, or is issued by an actor who is later deactivated.

**Email ownership is a separate security decision.** Typing an email into Admin does not prove that the staff member controls that mailbox. Do not silently set `email_confirm: true` merely because an Admin/Owner entered an address. Do not disable global Supabase email-confirmation protections as a shortcut. Before implementation, define and document the approved restaurant identity-verification procedure for this no-email environment (for example a supervised in-person mailbox/control check), how it is attested by the authorized actor, and how that attestation is audited. The UI must state what is being attested. A setup link is a bearer secret and must be delivered only through a trusted private channel.

Do not expose passwords, raw Auth tokens, or full setup/recovery links in logs, database audit payloads, analytics, or persistent browser storage. If the approved design requires displaying a generated link, show/copy it only through the intended short-lived operator flow and do not persist the raw token.

## 6. Tight security requirements

- Every account/role action goes through the existing `verify_jwt=true` Staff Admin Edge Function.
- Derive the actor from the validated bearer JWT and trusted server/database state. Never trust a client-supplied actor ID, actor role, target Auth ID, or permission flag.
- Enforce the Admin/Owner authority matrix server-side on every request, not only by hiding UI controls.
- Use a finite action allow-list and strict input validation. Reject unknown fields and roles.
- Normalize and exact-match emails consistently; handle duplicate/case-variant requests idempotently.
- Check the existing Auth identity and all relevant invitation/staff states before create/reuse. Fail closed on ambiguity.
- Preserve private-schema access boundaries and existing RPC authorization. Do not add direct browser CRUD to staff/role tables.
- Preserve branch restrictions and prevent self-promotion, Owner-to-Admin elevation, or Owner-to-Owner creation.
- Record who created a staff record, who changed a role, previous/new role, target identity, reason where required, and timestamps. Do not record passwords or secrets.
- Ensure deactivation/role changes are enforced by fresh trusted server-side checks for sensitive operations; investigate and test session revocation where applicable.
- Use idempotency to protect against double-clicks, browser retries and network timeouts.
- Apply sensible per-actor limits and safe error messages that do not disclose whether arbitrary email addresses have Auth accounts to unauthorized callers.
- Keep origin/CORS allow-lists exact and keep `verify_jwt=true`.
- Preserve the existing Admin and Rider accounts. Do not delete, recreate, or alter their credentials.
- Do not create test staff identities or production test orders without explicit authorization.

## 7. Existing released baseline — reuse, do not rebuild

PR #51: https://github.com/itsfahadahmed1234-creator/flame-chick-platform/pull/51

- Squash merge to `cloudflare/admin-production`: `127edc458b60b9dce46086e6e69b7acbc94088ae`.
- Admin static checks and Edge Function static checks passed after merge (workflow runs #547 and #152 respectively).
- Production Supabase Edge Function `flame-chick-staff-admin`: version 25, ACTIVE, `verify_jwt=true`.
- Existing PR #51 implementation performs exact-email Auth lookup server-side, has a pending-invitation flow for an existing Auth identity, and includes the narrowly scoped `confirm_existing_email` action with explicit acknowledgement and Auth read-back.
- Production Admin Pages deployed the PR #51 merge commit successfully. Deployment ID: `dca53ec7-4432-40b0-96cf-fe6b1b126290`; production deploy stage: success. Canonical URL: https://flamechickadmin.pages.dev.
- Production Admin origin remains https://flamechickadmin.pages.dev/.
- No SMTP settings were changed by PR #51. No new Owner was provisioned by that deployment.

The PR #51 flow is the current released source baseline, not the desired end-state account UX. Reuse its secure server-side Auth Admin access, actor validation, exact-match checks, finite action allow-list, invitation acceptance contract, CORS and UI structure. Determine what can be extended and what legacy invite actions should be retired only after source review. Do not remove the existing path until replacement tests prove the new flow works.

## 8. Exact next work — start here in the next session

**Do not start with implementation or a rebuild. Start with a read-only source audit.**

1. Confirm `cloudflare/admin-production` current head and inspect the files at that exact commit. Do not use `main`.
2. Read the existing Staff & Riders UI, role selection/promotion/deactivation handlers, `accept-invitation.html` and its JavaScript, and all relevant static tests.
3. Read the complete `flame-chick-staff-admin` source bundle and identify the current actions for list, invite/create, cancel, retry/finalize, `confirm_existing_email`, accept, role changes and audit. Inspect exact server/client payload contracts.
4. Inspect the current private schema, migrations and RPC implementations that govern staff invitations, role rows, restaurant and branch assignments, role lookup and audit. Use read-only schema/source inspection; do not modify production data or migrations.
5. Map the existing account lifecycle and write a compact old-flow → proposed-flow diagram. Identify the smallest additive change to the existing function/UI. Resolve the email ownership attestation and no-email setup-link mechanics against current Supabase Auth behavior.
6. Propose the exact action contract, permission matrix, state transitions, failure recovery, UI text and test plan before changing code.
7. Only after the user approves that plan, create a fresh isolated implementation branch from the current `cloudflare/admin-production` head. Keep all edits limited to the existing Admin app, existing Staff Admin function and strictly necessary tests/migrations. Do not rebuild.
8. Run static and mocked security tests first. Do not create Auth users, send email, alter a real staff role, apply production migrations, deploy the Edge Function, or deploy Admin Pages until explicitly authorized and reviewed.

### Minimum test matrix before release

- Admin creates Owner and each operational role.
- Owner creates Manager, Cashier and Rider.
- Owner promotes Rider/Cashier to Manager and changes roles among the three operational roles.
- Owner cannot create/promote Admin or Owner; Owner cannot self-promote.
- Manager/Cashier/Rider cannot call any staff-management action.
- Client-supplied actor role, actor ID and forged target IDs are ignored/rejected.
- Duplicate email, case normalization, repeated request/idempotency and existing Auth identity.
- Cancelled invitation and existing pending invitation recovery do not produce duplicate users/invitations.
- Correct setup link, wrong identity, expiry, replay, revoked/deactivated inviter, and activation retry.
- Email confirmation state follows the explicit approved verification procedure and is never silently inferred from a text field.
- Role change/deactivation blocks subsequent privileged actions from an already-open/stale session.
- No email dispatch, no service-role key exposure, no token/password persistence, exact CORS/origin behavior.
- Existing Admin login, Rider login, POS and Rider app behavior remain unchanged.

## 9. Non-negotiable project guardrails

- Modify existing apps; do not rebuild them.
- Do not modify `main`. Use isolated branches and reviewed changes.
- No staging Supabase project, paid upgrade, new email provider or unnecessary Edge Function.
- Never use Supabase Logs Explorer, log-query APIs, Log Ingestion, log drains or any alternative log-query interface.
- No production Auth user creation/deletion, invitation creation, role changes, migrations, secrets changes, catalog/order changes or deployment until explicitly approved.
- No service-role/secret key in browser code.
- Keep the production Admin site and the current Admin/Rider identities intact.

## 10. Completion definition

This task is complete only when Admin/Owner can manage permitted staff roles quickly through the existing Staff & Riders experience, accounts are correctly represented in Supabase Auth and the existing private staff model, staff can securely establish/reset their own credentials without email delivery, server-side permission and activation tests pass, audit records are complete, and the user explicitly approves production release. No feature should be described as deployed until its exact production state is verified.
