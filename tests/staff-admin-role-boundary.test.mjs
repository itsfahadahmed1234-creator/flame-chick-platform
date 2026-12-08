import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const functionSource = readFileSync("supabase/functions/flame-chick-staff-admin/index.ts", "utf8");
const appSource = readFileSync("apps/flame-chick-admin/app.js", "utf8");
const config = readFileSync("supabase/config.toml", "utf8");
const commandMigration = readFileSync(
  "supabase/migrations/20261121053647_flame_chick_staff_admin_commands.sql",
  "utf8"
);
const isolationMigration = readFileSync(
  "supabase/migrations/20261121054852_flame_chick_staff_command_definer_isolation.sql",
  "utf8"
);

test("Staff Admin gateway requires a signed-in JWT", () => {
  assert.match(config, /\[functions\.flame-chick-staff-admin\][\s\S]*?verify_jwt\s*=\s*true/);
  assert.match(functionSource, /if\(!t\)throw new ApiError\("STAFF_AUTH_REQUIRED"/);
});

test("database derives the actor from auth.uid and ignores client-provided role assertions", () => {
  assert.match(commandMigration, /v_actor uuid:=auth\.uid\(\)/);
  assert.match(commandMigration, /ur\.role_key IN \('admin','owner'\) AND ur\.branch_id IS NULL/);
  assert.match(commandMigration, /IF v_action<>'accept_invitation' AND v_actor_role IS NULL THEN\s+RAISE EXCEPTION 'STAFF_ADMIN_FORBIDDEN'/);
  assert.match(functionSource, /Authorization:"Bearer "\+t/);
  assert.doesNotMatch(functionSource, /p_actor_user_id|role_key:\s*token/);
  assert.match(functionSource, /const context=await userRpc\(t,"list",\{\}\)/);
});

test("Admin and Owner are restaurant-wide; Manager, Cashier and Rider remain branch-scoped", () => {
  assert.match(commandMigration, /IF v_role IN \('admin','owner'\) THEN[\s\S]*?v_branch_ids:=ARRAY\[NULL::uuid\]/);
  assert.match(commandMigration, /STAFF_ADMIN_BRANCH_IDS_REQUIRED/);
  assert.match(commandMigration, /v_role NOT IN \('admin','owner'\)/);
  assert.match(functionSource, /\["admin","owner","manager","cashier","rider"\]/);
});

test("public wrapper delegates to the private command function", () => {
  assert.match(isolationMigration, /ALTER FUNCTION public\.flame_chick_staff_admin_command\(text,jsonb\) SET SCHEMA app_private/);
  assert.match(isolationMigration, /REVOKE ALL ON FUNCTION app_private\.flame_chick_staff_admin_command_internal/);
  assert.match(isolationMigration, /CREATE FUNCTION public\.flame_chick_staff_admin_command/);
  assert.match(isolationMigration, /SECURITY INVOKER SET search_path=''/);
});

test("service-only invitation finalizer uses the secret key in apikey only", () => {
  assert.match(functionSource, /headers:\{apikey:SECRET_KEY,"Content-Type":"application\/json"/);
  assert.doesNotMatch(functionSource, /Authorization:"Bearer "\+SECRET_KEY/);
});


test("existing Auth accounts are detected server-side before an invitation email is attempted", () => {
  assert.ok(functionSource.includes("async function findExistingAuthUser(email:string)"));
  assert.ok(functionSource.includes('/auth/v1/admin/users?page='));
  assert.ok(functionSource.includes('const existing=await findExistingAuthUser(email);sent=existing?{kind:"existing"}:await sendInvite'));
  assert.ok(functionSource.includes("apikey:SECRET_KEY"));
  assert.ok(!functionSource.includes('Authorization:"Bearer "+SECRET_KEY'));
});

test("existing-account email confirmation is scoped to a pending invitation and verifies Auth read-back", () => {
  assert.ok(functionSource.includes("async function confirmExistingEmail(t:string,b:Obj)"));
  assert.ok(functionSource.includes('const context=await userRpc(t,"list",{})'));
  assert.ok(functionSource.includes('invitation.status!=="pending"||invitation.auth_user_id!=null'));
  assert.ok(functionSource.includes('{email_confirm:true}'));
  assert.ok(functionSource.includes('if(a==="confirm_existing_email")'));
  assert.ok(functionSource.includes("acknowledge_email_control!==true"));
  assert.ok(functionSource.includes("const readBack=await findExistingAuthUser(email)"));
  assert.ok(!functionSource.includes("email_confirm:false"));
});

test("Admin only displays the explicit confirm-email action for pending invitations and requires confirmation", () => {
  assert.ok(appSource.includes('const confirmEmail=i.status==="pending"&&!i.auth_user_id'));
  assert.ok(appSource.includes("data-invite-confirm-email="));
  assert.ok(appSource.includes("window.confirm("));
  assert.ok(appSource.includes("acknowledge_email_control:true"));
  assert.ok(appSource.includes("Existing Auth account found. No invitation email was sent"));
});
