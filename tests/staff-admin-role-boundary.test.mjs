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
  assert.doesNotMatch(functionSource, /p_actor_user_id|actor_role|role_key:\s*token/);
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
  assert.match(functionSource, /async function findExistingAuthUser\\(email:string\\)/);
  assert.match(functionSource, /authAdminRequest\\("\\/auth\\/v1\\/admin\\/users\\?page=/);
  assert.match(functionSource, /const existing=await findExistingAuthUser\\(email\\);sent=existing\\?\\{kind:"existing"\\}:await sendInvite/);
  assert.match(functionSource, /headers:\\{apikey:SECRET_KEY,Accept:"application\\/json"/);
  assert.doesNotMatch(functionSource, /Authorization:"Bearer "\\+SECRET_KEY/);
});

test("existing-account email confirmation is scoped to a pending invitation and verifies Auth read-back", () => {
  assert.match(functionSource, /async function confirmExistingEmail\\(t:string,b:Obj\\)/);
  assert.match(functionSource, /const context=await userRpc\\(t,"list",\\{\\}\\)/);
  assert.match(functionSource, /invitation\\.status!=="pending"\\|\\|invitation\\.auth_user_id!=null/);
  assert.match(functionSource, /authAdminRequest\\([^\\n]+,"PUT",\\{email_confirm:true\\}\\)/);
  assert.match(functionSource, /if\\(a==="confirm_existing_email"\\)/);
  assert.match(functionSource, /acknowledge_email_control!==true/);
  assert.match(functionSource, /const readBack=await findExistingAuthUser\\(email\\)/);
  assert.doesNotMatch(functionSource, /email_confirm:\\s*false/);
});

test("Admin only displays the explicit confirm-email action for pending invitations and requires confirmation", () => {
  assert.match(appSource, /const confirmEmail=i\\.status==="pending"&&!i\\.auth_user_id/);
  assert.match(appSource, /data-invite-confirm-email=/);
  assert.match(appSource, /window\\.confirm\\("This marks the existing Auth account/);
  assert.match(appSource, /acknowledge_email_control:true/);
  assert.match(appSource, /Existing Auth account found\\. No invitation email was sent/);
});
