import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const functionSource = readFileSync("supabase/functions/flame-chick-staff-admin/index.ts", "utf8");
const appSource = readFileSync("apps/flame-chick-admin/app.js", "utf8");
const htmlSource = readFileSync("apps/flame-chick-admin/index.html", "utf8");
const config = readFileSync("supabase/config.toml", "utf8");
const commandMigration = readFileSync(
  "supabase/migrations/20261121053647_flame_chick_staff_admin_commands.sql",
  "utf8"
);
const isolationMigration = readFileSync(
  "supabase/migrations/20261121054852_flame_chick_staff_command_definer_isolation.sql",
  "utf8"
);
const managementMigration = readFileSync(
  "supabase/migrations/20261208140000_flame_chick_restaurant_wide_staff_management.sql",
  "utf8"
);

test("Staff Admin gateway requires a signed-in JWT and remains on its existing function", () => {
  assert.match(config, /\[functions\.flame-chick-staff-admin\][\s\S]*?verify_jwt\s*=\s*true/);
  assert.match(functionSource, /if\(!t\)throw new ApiError\("STAFF_AUTH_REQUIRED"/);
  assert.match(functionSource, /flame_chick_staff_admin_command/);
  assert.equal((functionSource.match(/Deno\.serve\s*\(/g) || []).length, 1);
});

test("database derives the privileged actor from auth.uid and checks current database roles", () => {
  assert.match(commandMigration, /v_actor uuid:=auth\.uid\(\)/);
  assert.match(commandMigration, /ur\.role_key IN \('admin','owner'\) AND ur\.branch_id IS NULL/);
  assert.match(commandMigration, /IF v_action<>'accept_invitation' AND v_actor_role IS NULL THEN\s+RAISE EXCEPTION 'STAFF_ADMIN_FORBIDDEN'/);
  assert.match(functionSource, /Authorization:"Bearer "\+t/);
  assert.doesNotMatch(functionSource, /p_actor_user_id|p_actor_role|role_key:\s*token/);
  assert.match(functionSource, /const context=await userRpc\(t,"list",\{\}\)/);
});

test("Admin can create an Owner, while Owners can create operational roles only", () => {
  assert.match(functionSource, /if\(String\(context\.actor_role\)==="owner"&&!\["manager","cashier","rider"\]\.includes\(role\)\)/);
  assert.match(functionSource, /if\(role==="owner"&&String\(context\.actor_role\)!=="admin"\)/);
  assert.match(managementMigration, /IF NEW\.role_key='admin' THEN\s+RAISE EXCEPTION 'STAFF_ADMIN_ROLE_CREATION_DISABLED'/);
  assert.match(managementMigration, /v_actor_role='owner' AND NEW\.role_key NOT IN \('manager','cashier','rider'\)/);
});

test("Owners can change operational roles but cannot create, promote or demote Admins or Owners", () => {
  assert.match(managementMigration, /v_actor uuid:=auth\.uid\(\)/);
  assert.match(managementMigration, /IF v_old\.role_key='admin' THEN\s+RAISE EXCEPTION 'STAFF_ADMIN_ROLE_PROTECTED'/);
  assert.match(managementMigration, /v_actor_role='owner'[\s\S]*?v_old\.role_key NOT IN \('manager','cashier','rider'\)[\s\S]*?v_new_role NOT IN \('manager','cashier','rider'\)/);
  assert.match(managementMigration, /IF OLD\.role_key='admin' THEN\s+RAISE EXCEPTION 'STAFF_ADMIN_ROLE_PROTECTED'/);
  assert.match(managementMigration, /IF v_actor_role='owner' AND OLD\.role_key NOT IN \('manager','cashier','rider'\)/);
  assert.match(appSource, /const roleChoices=S\.role==="admin"\?\["owner","manager","cashier","rider"\]:\["manager","cashier","rider"\]/);
});

test("role change is atomic, idempotent, audited and preserves Main/Rider lifecycle safeguards", () => {
  const start = managementMigration.indexOf("CREATE OR REPLACE FUNCTION app_private.flame_chick_staff_change_role_internal");
  const end = managementMigration.indexOf("ALTER FUNCTION app_private.flame_chick_staff_change_role_internal", start);
  const roleChange = managementMigration.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(roleChange, /p_request_id uuid/);
  assert.match(roleChange, /FOR UPDATE/);
  assert.match(roleChange, /UPDATE public\.user_roles[\s\S]*?SET is_active=false[\s\S]*?INSERT INTO public\.user_roles/);
  assert.match(roleChange, /disabled_request_id=p_request_id/);
  assert.match(roleChange, /v_old\.disabled_request_id=p_request_id/);
  assert.match(roleChange, /ur\.reason=v_reason/);
  assert.match(roleChange, /lower\(pg_catalog\.btrim\(b\.branch_code\)\)='main'/);
  assert.match(roleChange, /RIDER_HAS_ACTIVE_DELIVERY/);
  assert.match(roleChange, /SET is_active=false,[\s\S]*availability_status='offline',[\s\S]*accepting_jobs=false/);
  assert.match(roleChange, /flame_chick_ensure_rider_profile/);
  assert.match(managementMigration, /LAST_ACTIVE_OWNER_PROTECTED/);
});

test("private setup uses Auth generate_link and confirms existing email only after attestation", () => {
  assert.match(functionSource, /async function findExistingAuthUser\(email:string\)/);
  assert.match(functionSource, /\/auth\/v1\/admin\/users\?page=/);
  assert.match(functionSource, /\/auth\/v1\/admin\/generate_link/);
  assert.match(functionSource, /const linkType=existing\?"recovery":"invite"/);
  assert.match(functionSource, /identity_attested!==true/);
  assert.match(functionSource, /attestInvitation\(t,invitationId\)/);
  assert.match(functionSource, /authLinkIsSafe\(actionLink,redirect,linkType\)/);
  assert.match(functionSource, /email_confirmed_at/);
  assert.doesNotMatch(functionSource, /existing\.confirmed_at/);
  assert.match(functionSource, /async function confirmAttestedExistingEmail/);
  assert.match(functionSource, /await attestInvitation\(t,invitationId\)[\s\S]*?await confirmAttestedExistingEmail\(/);
  assert.match(functionSource, /email_confirm:true/);
  assert.match(functionSource, /STAFF_EMAIL_ATTESTATION_UNVERIFIED/);
  assert.match(functionSource, /failure_code:"AUTH_FINALIZATION_FAILED"/);
  assert.doesNotMatch(functionSource, /EMAIL_ATTESTATION_FAILED/);
  assert.match(functionSource, /h\.set\("Cache-Control","no-store"\)/);
  assert.match(functionSource, /h\.set\("Pragma","no-cache"\)/);
  assert.doesNotMatch(functionSource, /\/auth\/v1\/invite\?/);
  assert.doesNotMatch(functionSource, /async function sendInvite\s*\(/);
  assert.match(functionSource, /STAFF_LEGACY_EMAIL_CONFIRMATION_DISABLED/);
  assert.match(functionSource, /if\(a==="invite"\|\|a==="create_staff"\)return await createStaff\(t,b\)/);
});

test("one-time setup attestation is private and cannot be changed after issuance", () => {
test("password reset is limited to another active, permitted staff identity", () => {
  assert.match(functionSource, /async function generatePasswordReset\(t:string,b:Obj\)/);
  assert.match(functionSource, /member\.role_id===roleId&&member\.is_active===true/);
  assert.match(functionSource, /target\.profile_active!==true/);
  assert.match(functionSource, /String\(context\.actor_role\)==="owner"&&!operational/);
  assert.match(functionSource, /targetRole==="admin"/);
  assert.match(functionSource, /userId===actor\.id/);
  assert.match(functionSource, /existing\.id!==userId/);
  assert.match(functionSource, /existing\.email_confirmed_at/);
  assert.match(functionSource, /getStaffPasswordResetRedirect\(\)/);
  assert.match(functionSource, /type:"recovery",email,redirect_to:redirect/);
  assert.match(functionSource, /authLinkIsSafe\(actionLink,redirect,"recovery",true\)/);
  assert.match(functionSource, /if\(a==="generate_password_reset"\)return await generatePasswordReset\(t,b\)/);
  const resetFunction=functionSource.slice(functionSource.indexOf("async function generatePasswordReset"),functionSource.indexOf("async function createStaff"));
  assert.doesNotMatch(resetFunction,/accept_invitation|assign_role|deactivate_role/);
});

test("active staff and inactive role history are rendered separately", () => {
  assert.match(appSource, /activeMembers=S\.staffMembers\.filter\(m=>m\.is_active===true\)/);
  assert.match(appSource, /inactiveMembers=S\.staffMembers\.filter\(m=>m\.is_active!==true\)/);
  assert.match(htmlSource, /id="inactiveRolesPanel"/);
  assert.match(htmlSource, /id="toggleInactiveRoles"/);
  assert.match(htmlSource, /id="inactiveStaffTable"/);
});


  assert.match(managementMigration, /ADD COLUMN IF NOT EXISTS identity_attested_by uuid/);
  assert.match(managementMigration, /ADD COLUMN IF NOT EXISTS identity_attested_at timestamptz/);
  assert.match(managementMigration, /staff_invitation_identity_attestation_pair_check/);
  assert.match(managementMigration, /STAFF_INVITATION_ATTESTATION_IMMUTABLE/);
  assert.match(managementMigration, /STAFF_INVITATION_ALREADY_ATTESTED/);
  assert.match(managementMigration, /flame_chick_staff_attest_invitation_internal/);
  assert.match(managementMigration, /identity_attested_at IS DISTINCT FROM OLD\.identity_attested_at/);
  assert.match(managementMigration, /OLD\.status=NEW\.status[\s\S]*identity_attested_by IS DISTINCT FROM OLD\.identity_attested_by/);
  assert.match(managementMigration, /NEW\.status='accepted'[\s\S]*NEW\.sent_at IS NULL/);
});

test("private setup links are displayed once and never put in browser storage or staff audit", () => {
  assert.match(appSource, /action:"create_staff"/);
  assert.match(appSource, /identity_attested:true/);
  assert.match(appSource, /\$\("staffSetupLink"\)\.value=result\.setup_link/);
  assert.match(appSource, /addEventListener\("close",clearStaffSetupDialog\)/);
  assert.match(appSource, /function clearStaffSetupDialog\(\)/);
  assert.match(htmlSource, /id="staffIdentityAttestation"/);
  assert.match(htmlSource, /id="staffSetupDialog"/);
  assert.match(htmlSource, /No email is sent/);
  assert.doesNotMatch(appSource, /data-invite-confirm-email/);
  assert.doesNotMatch(htmlSource, /Confirm existing email/);
});

test("existing staff acceptance page supports invite and recovery callbacks without storing a password", () => {
  const acceptance = readFileSync("apps/flame-chick-admin/accept-invitation.js", "utf8");
  assert.match(acceptance, /\["invite","recovery"\]\.includes\(auth\.type\)/);
  assert.match(acceptance, /history\.replaceState/);
  assert.match(acceptance, /accept_invitation/);
  assert.match(acceptance, /password\.length < 12/);
  assert.doesNotMatch(acceptance, /localStorage|sessionStorage/);
});

test("public RPC wrappers remain invoker-only and staff tables do not gain direct access", () => {
  assert.match(isolationMigration, /CREATE FUNCTION public\.flame_chick_staff_admin_command/);
  assert.match(isolationMigration, /SECURITY INVOKER SET search_path=''/);
  assert.match(managementMigration, /CREATE OR REPLACE FUNCTION public\.flame_chick_staff_change_role/);
  assert.match(managementMigration, /CREATE OR REPLACE FUNCTION public\.flame_chick_staff_attest_invitation/);
  assert.match(managementMigration, /SECURITY INVOKER/);
  assert.match(managementMigration, /STAFF_PRIVATE_TABLE_ACCESS_WAS_EXPANDED/);
  assert.match(managementMigration, /REVOKE ALL ON FUNCTION app_private\.flame_chick_staff_change_role_internal/);
  assert.match(managementMigration, /REVOKE ALL ON FUNCTION app_private\.flame_chick_staff_attest_invitation_internal/);
});
