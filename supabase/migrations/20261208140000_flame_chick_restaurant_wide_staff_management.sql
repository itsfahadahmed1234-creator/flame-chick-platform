-- Flame Chick restaurant-wide staff management hardening.
-- Additive only: existing staff identities, roles, invitations and app schemas are retained.
-- No Auth users, roles, invitations, emails, or production settings are changed by this migration.
BEGIN;

DO $preflight$
BEGIN
  IF current_user<>'postgres' OR session_user<>'postgres' THEN
    RAISE EXCEPTION 'FLAME_CHICK_STAFF_MANAGEMENT_REQUIRES_POSTGRES';
  END IF;
  IF to_regprocedure('app_private.flame_chick_staff_admin_command_internal(text,jsonb)') IS NULL
     OR to_regprocedure('app_private.flame_chick_ensure_rider_profile(uuid,uuid,uuid)') IS NULL
     OR to_regclass('app_private.staff_invitation_requests') IS NULL
     OR to_regclass('public.user_roles') IS NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_STAFF_MANAGEMENT_BASELINE_MISSING';
  END IF;
END
$preflight$;

ALTER TABLE app_private.staff_invitation_requests
  ADD COLUMN IF NOT EXISTS identity_attested_by uuid NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS identity_attested_at timestamptz NULL;

DO $attestation_constraint$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid='app_private.staff_invitation_requests'::regclass
      AND conname='staff_invitation_identity_attestation_pair_check'
  ) THEN
    ALTER TABLE app_private.staff_invitation_requests
      ADD CONSTRAINT staff_invitation_identity_attestation_pair_check
      CHECK ((identity_attested_by IS NULL)=(identity_attested_at IS NULL));
  END IF;
END
$attestation_constraint$;

-- Preserve the existing audited role guard and add the authority matrix at the
-- final database write boundary. Admin cannot create another Admin; Owner can
-- assign/deactivate only operational roles.
CREATE OR REPLACE FUNCTION app_private.enforce_user_role_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $function$
DECLARE
  v_profile_ok boolean;
  v_actor_role text;
  v_conflict_role text;
  v_owner_count integer;
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'STAFF_ROLE_HARD_DELETE_DENIED' USING ERRCODE='55000';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('flame-chick:role-restaurant:'||NEW.restaurant_id::text,0)
  );
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('flame-chick:role-user:'||NEW.restaurant_id::text||':'||NEW.user_id::text,0)
  );

  IF TG_OP='INSERT' THEN
    SELECT EXISTS(
      SELECT 1
      FROM public.user_profiles p
      JOIN auth.users au ON au.id=p.user_id AND au.deleted_at IS NULL
      WHERE p.user_id=NEW.user_id AND p.is_active
    ) INTO v_profile_ok;
    IF NOT v_profile_ok THEN
      RAISE EXCEPTION 'STAFF_ROLE_TARGET_PROFILE_INACTIVE' USING ERRCODE='23514';
    END IF;

    IF NEW.assignment_method='initial_bootstrap' THEN
      IF session_user<>'postgres'
         OR NEW.role_key NOT IN ('admin','owner')
         OR NEW.branch_id IS NOT NULL
         OR NEW.assigned_by<>NEW.user_id
         OR EXISTS(SELECT 1 FROM public.user_roles ur WHERE ur.restaurant_id=NEW.restaurant_id) THEN
        RAISE EXCEPTION 'INITIAL_STAFF_BOOTSTRAP_RESTRICTED' USING ERRCODE='23514';
      END IF;
      v_actor_role:=NEW.role_key;
    ELSE
      IF NEW.assigned_by=NEW.user_id THEN
        RAISE EXCEPTION 'STAFF_ROLE_SELF_ASSIGNMENT_DENIED' USING ERRCODE='42501';
      END IF;

      SELECT ar.role_key INTO v_actor_role
      FROM public.user_profiles p
      JOIN auth.users au ON au.id=p.user_id AND au.deleted_at IS NULL
      JOIN public.user_roles ar ON ar.user_id=p.user_id
      WHERE p.user_id=NEW.assigned_by
        AND p.is_active
        AND ar.restaurant_id=NEW.restaurant_id
        AND ar.is_active
        AND ar.role_key IN ('admin','owner')
        AND ar.branch_id IS NULL
      ORDER BY CASE ar.role_key WHEN 'owner' THEN 1 ELSE 2 END
      LIMIT 1;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'STAFF_ROLE_ASSIGN_FORBIDDEN' USING ERRCODE='42501';
      END IF;
      IF NEW.role_key='admin' THEN
        RAISE EXCEPTION 'STAFF_ADMIN_ROLE_CREATION_DISABLED' USING ERRCODE='42501';
      END IF;
      IF v_actor_role='owner' AND NEW.role_key NOT IN ('manager','cashier','rider') THEN
        RAISE EXCEPTION 'STAFF_OWNER_OPERATIONAL_ROLES_ONLY' USING ERRCODE='42501';
      END IF;
    END IF;

    SELECT ur.role_key INTO v_conflict_role
    FROM public.user_roles ur
    WHERE ur.restaurant_id=NEW.restaurant_id
      AND ur.user_id=NEW.user_id
      AND ur.is_active
      AND ur.role_key<>NEW.role_key
    LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'STAFF_ROLE_CONFLICT: active role % exists',v_conflict_role USING ERRCODE='23514';
    END IF;

    INSERT INTO public.staff_role_audit(
      restaurant_id,branch_id,target_user_id,old_role_key,new_role_key,action,
      actor_user_id,actor_role_key,reason,request_id
    ) VALUES (
      NEW.restaurant_id,NEW.branch_id,NEW.user_id,NULL,NEW.role_key,'activated',
      NEW.assigned_by,v_actor_role,NEW.reason,NEW.request_id
    );
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.restaurant_id IS DISTINCT FROM OLD.restaurant_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.role_key IS DISTINCT FROM OLD.role_key
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.assigned_by IS DISTINCT FROM OLD.assigned_by
     OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.request_id IS DISTINCT FROM OLD.request_id
     OR NEW.assignment_method IS DISTINCT FROM OLD.assignment_method
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'STAFF_ROLE_ASSIGNMENT_IMMUTABLE' USING ERRCODE='23514';
  END IF;

  IF NOT OLD.is_active
     OR NEW.is_active
     OR NEW.disabled_by IS NULL
     OR NEW.disabled_reason IS NULL
     OR NEW.disabled_request_id IS NULL THEN
    RAISE EXCEPTION 'STAFF_ROLE_ONLY_ONE_WAY_DEACTIVATION_ALLOWED' USING ERRCODE='23514';
  END IF;

  SELECT ar.role_key INTO v_actor_role
  FROM public.user_profiles p
  JOIN auth.users au ON au.id=p.user_id AND au.deleted_at IS NULL
  JOIN public.user_roles ar ON ar.user_id=p.user_id
  WHERE p.user_id=NEW.disabled_by
    AND p.is_active
    AND ar.restaurant_id=NEW.restaurant_id
    AND ar.is_active
    AND ar.role_key IN ('admin','owner')
    AND ar.branch_id IS NULL
  ORDER BY CASE ar.role_key WHEN 'owner' THEN 1 ELSE 2 END
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'STAFF_ROLE_DISABLE_FORBIDDEN' USING ERRCODE='42501';
  END IF;
  IF OLD.role_key='admin' THEN
    RAISE EXCEPTION 'STAFF_ADMIN_ROLE_PROTECTED' USING ERRCODE='42501';
  END IF;
  IF v_actor_role='owner' AND OLD.role_key NOT IN ('manager','cashier','rider') THEN
    RAISE EXCEPTION 'STAFF_OWNER_OPERATIONAL_ROLES_ONLY' USING ERRCODE='42501';
  END IF;

  IF OLD.role_key='owner' THEN
    SELECT count(*) INTO v_owner_count
    FROM public.user_roles ur
    WHERE ur.restaurant_id=OLD.restaurant_id
      AND ur.role_key='owner'
      AND ur.is_active
      AND ur.id<>OLD.id;
    IF v_owner_count=0 THEN
      RAISE EXCEPTION 'LAST_ACTIVE_OWNER_PROTECTED' USING ERRCODE='23514';
    END IF;
  END IF;

  NEW.disabled_at:=pg_catalog.clock_timestamp();
  NEW.disabled_reason:=pg_catalog.btrim(NEW.disabled_reason);

  INSERT INTO public.staff_role_audit(
    restaurant_id,branch_id,target_user_id,old_role_key,new_role_key,action,
    actor_user_id,actor_role_key,reason,request_id
  ) VALUES (
    OLD.restaurant_id,OLD.branch_id,OLD.user_id,OLD.role_key,NULL,'deactivated',
    NEW.disabled_by,v_actor_role,NEW.disabled_reason,NEW.disabled_request_id
  );

  RETURN NEW;
END
$function$;

ALTER FUNCTION app_private.enforce_user_role_rules() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.enforce_user_role_rules()
  FROM PUBLIC,anon,authenticated,service_role;

-- Invitation writes get the same Admin/Owner boundary; cancelled/legacy records
-- remain readable and recoverable, but new Admin invitations are never created.
CREATE OR REPLACE FUNCTION app_private.enforce_staff_invitation_request_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $function$
DECLARE
  v_actor_role text;
  v_auth_email text;
  v_auth_confirmed timestamptz;
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'STAFF_INVITATION_HARD_DELETE_DENIED' USING ERRCODE='55000';
  END IF;

  IF TG_OP='INSERT' THEN
    IF NEW.status<>'pending'
       OR NEW.auth_user_id IS NOT NULL
       OR NEW.sent_at IS NOT NULL
       OR NEW.accepted_at IS NOT NULL
       OR NEW.failed_at IS NOT NULL
       OR NEW.expired_at IS NOT NULL
       OR NEW.cancelled_at IS NOT NULL
       OR NEW.cancelled_by IS NOT NULL
       OR NEW.failure_code IS NOT NULL THEN
      RAISE EXCEPTION 'STAFF_INVITATION_MUST_START_PENDING' USING ERRCODE='23514';
    END IF;

    SELECT ar.role_key INTO v_actor_role
    FROM public.user_profiles p
    JOIN auth.users au ON au.id=p.user_id AND au.deleted_at IS NULL
    JOIN public.user_roles ar ON ar.user_id=p.user_id
    WHERE p.user_id=NEW.requested_by
      AND p.is_active
      AND ar.restaurant_id=NEW.restaurant_id
      AND ar.is_active
      AND ar.role_key IN ('admin','owner')
      AND ar.branch_id IS NULL
    ORDER BY CASE ar.role_key WHEN 'owner' THEN 1 ELSE 2 END
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'STAFF_INVITATION_CREATE_FORBIDDEN' USING ERRCODE='42501';
    END IF;
    IF NEW.role_key='admin' THEN
      RAISE EXCEPTION 'STAFF_ADMIN_ROLE_CREATION_DISABLED' USING ERRCODE='42501';
    END IF;
    IF v_actor_role='owner' AND NEW.role_key NOT IN ('manager','cashier','rider') THEN
      RAISE EXCEPTION 'STAFF_OWNER_OPERATIONAL_ROLES_ONLY' USING ERRCODE='42501';
    END IF;
    IF NEW.identity_attested_by IS NOT NULL OR NEW.identity_attested_at IS NOT NULL THEN
      RAISE EXCEPTION 'STAFF_INVITATION_ATTESTATION_MUST_BE_SEPARATE' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.restaurant_id IS DISTINCT FROM OLD.restaurant_id
     OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
     OR NEW.normalized_email IS DISTINCT FROM OLD.normalized_email
     OR NEW.role_key IS DISTINCT FROM OLD.role_key
     OR NEW.request_id IS DISTINCT FROM OLD.request_id
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
     OR NEW.display_name IS DISTINCT FROM OLD.display_name
     OR NEW.phone IS DISTINCT FROM OLD.phone
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'STAFF_INVITATION_IDENTITY_IMMUTABLE' USING ERRCODE='23514';
  END IF;

  IF NEW.identity_attested_by IS DISTINCT FROM OLD.identity_attested_by
     OR NEW.identity_attested_at IS DISTINCT FROM OLD.identity_attested_at THEN
    IF OLD.identity_attested_by IS NOT NULL
       OR OLD.identity_attested_at IS NOT NULL
       OR NEW.identity_attested_by IS DISTINCT FROM NEW.requested_by
       OR NEW.identity_attested_at IS NULL
       OR NEW.identity_attested_at>pg_catalog.clock_timestamp()+interval '1 minute'
       OR NEW.status NOT IN ('pending','sent','failed') THEN
      RAISE EXCEPTION 'STAFF_INVITATION_ATTESTATION_IMMUTABLE' USING ERRCODE='23514';
    END IF;

    SELECT ar.role_key INTO v_actor_role
    FROM public.user_profiles p
    JOIN auth.users au ON au.id=p.user_id AND au.deleted_at IS NULL
    JOIN public.user_roles ar ON ar.user_id=p.user_id
    WHERE p.user_id=auth.uid()
      AND p.user_id=NEW.requested_by
      AND p.is_active
      AND ar.restaurant_id=NEW.restaurant_id
      AND ar.is_active
      AND ar.role_key IN ('admin','owner')
      AND ar.branch_id IS NULL
    ORDER BY CASE ar.role_key WHEN 'owner' THEN 1 ELSE 2 END
    LIMIT 1;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'STAFF_INVITATION_ATTESTATION_FORBIDDEN' USING ERRCODE='42501';
    END IF;
    IF v_actor_role='owner' AND NEW.role_key NOT IN ('manager','cashier','rider') THEN
      RAISE EXCEPTION 'STAFF_OWNER_OPERATIONAL_ROLES_ONLY' USING ERRCODE='42501';
    END IF;
  END IF;

  IF NEW.send_attempts<OLD.send_attempts THEN
    RAISE EXCEPTION 'STAFF_INVITATION_ATTEMPTS_CANNOT_DECREASE' USING ERRCODE='23514';
  END IF;

  IF NOT (
       (OLD.status='pending' AND NEW.status IN ('sent','failed','cancelled','expired','accepted'))
    OR (OLD.status='sent' AND NEW.status IN ('accepted','failed','cancelled','expired'))
    OR (OLD.status='failed' AND NEW.status IN ('sent','cancelled','expired','accepted'))
    OR (OLD.status=NEW.status AND NEW.status IN ('pending','sent','failed')
        AND NEW.identity_attested_by IS DISTINCT FROM OLD.identity_attested_by
        AND NEW.identity_attested_at IS DISTINCT FROM OLD.identity_attested_at)
  ) THEN
    RAISE EXCEPTION 'STAFF_INVITATION_INVALID_TRANSITION' USING ERRCODE='23514';
  END IF;

  IF OLD.auth_user_id IS NOT NULL AND NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
    RAISE EXCEPTION 'STAFF_INVITATION_AUTH_ID_IMMUTABLE' USING ERRCODE='23514';
  END IF;

  IF NEW.auth_user_id IS NOT NULL THEN
    SELECT pg_catalog.lower(au.email),au.email_confirmed_at
      INTO v_auth_email,v_auth_confirmed
    FROM auth.users au
    WHERE au.id=NEW.auth_user_id AND au.deleted_at IS NULL;
    IF NOT FOUND OR v_auth_email IS DISTINCT FROM NEW.normalized_email THEN
      RAISE EXCEPTION 'STAFF_INVITATION_AUTH_EMAIL_MISMATCH' USING ERRCODE='23514';
    END IF;
  END IF;

  IF NEW.status='sent' AND (
       NEW.auth_user_id IS NULL OR NEW.sent_at IS NULL OR NEW.send_attempts<=OLD.send_attempts
  ) THEN
    RAISE EXCEPTION 'STAFF_INVITATION_SENT_METADATA_REQUIRED' USING ERRCODE='23514';
  END IF;

  IF NEW.status='accepted' AND (
       NEW.auth_user_id IS NULL OR NEW.accepted_at IS NULL OR v_auth_confirmed IS NULL
       OR OLD.expires_at<=pg_catalog.transaction_timestamp()
  ) THEN
    RAISE EXCEPTION 'STAFF_INVITATION_ACCEPTANCE_NOT_VERIFIED' USING ERRCODE='23514';
  END IF;

  IF NEW.status='failed' AND (
       NEW.failed_at IS NULL OR NEW.failure_code IS NULL
       OR NEW.failure_code<>pg_catalog.btrim(NEW.failure_code)
       OR pg_catalog.char_length(NEW.failure_code) NOT BETWEEN 1 AND 100
  ) THEN
    RAISE EXCEPTION 'STAFF_INVITATION_FAILURE_METADATA_REQUIRED' USING ERRCODE='23514';
  END IF;

  IF NEW.status<>'failed' AND (NEW.failed_at IS NOT NULL OR NEW.failure_code IS NOT NULL) THEN
    RAISE EXCEPTION 'STAFF_INVITATION_FAILURE_METADATA_MUST_CLEAR' USING ERRCODE='23514';
  END IF;

  IF NEW.status='cancelled' THEN
    SELECT ar.role_key INTO v_actor_role
    FROM public.user_profiles p
    JOIN auth.users au ON au.id=p.user_id AND au.deleted_at IS NULL
    JOIN public.user_roles ar ON ar.user_id=p.user_id
    WHERE p.user_id=NEW.cancelled_by
      AND p.is_active
      AND ar.restaurant_id=NEW.restaurant_id
      AND ar.is_active
      AND ar.role_key IN ('admin','owner')
      AND ar.branch_id IS NULL
    ORDER BY CASE ar.role_key WHEN 'owner' THEN 1 ELSE 2 END
    LIMIT 1;
    IF NOT FOUND OR NEW.cancelled_at IS NULL THEN
      RAISE EXCEPTION 'STAFF_INVITATION_CANCEL_FORBIDDEN' USING ERRCODE='42501';
    END IF;
    IF v_actor_role='owner' AND OLD.role_key NOT IN ('manager','cashier','rider') THEN
      RAISE EXCEPTION 'STAFF_OWNER_OPERATIONAL_ROLES_ONLY' USING ERRCODE='42501';
    END IF;
  END IF;

  IF NEW.status='expired' AND (
       OLD.expires_at>pg_catalog.transaction_timestamp() OR NEW.expired_at IS NULL
  ) THEN
    RAISE EXCEPTION 'STAFF_INVITATION_NOT_EXPIRED' USING ERRCODE='23514';
  END IF;

  NEW.updated_at:=pg_catalog.clock_timestamp();
  RETURN NEW;
END
$function$;

ALTER FUNCTION app_private.enforce_staff_invitation_request_rules() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.enforce_staff_invitation_request_rules()
  FROM PUBLIC,anon,authenticated,service_role;

-- A separate private command persists the explicit, human attestation that the
-- named staff member was identified and that the exact address was authorized.
CREATE OR REPLACE FUNCTION app_private.flame_chick_staff_attest_invitation_internal(
  p_invitation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_restaurant_id uuid;
  v_actor_role text;
  v_invite app_private.staff_invitation_requests%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR p_invitation_id IS NULL THEN
    RAISE EXCEPTION 'STAFF_INVITATION_ATTESTATION_REQUIRED' USING ERRCODE='42501';
  END IF;

  SELECT id INTO v_restaurant_id
  FROM public.restaurants
  WHERE slug='flame-chick' AND is_active
  LIMIT 1;
  IF v_restaurant_id IS NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_TENANT_NOT_ACTIVE' USING ERRCODE='P0001';
  END IF;

  SELECT ar.role_key INTO v_actor_role
  FROM public.user_profiles p
  JOIN auth.users au ON au.id=p.user_id AND au.deleted_at IS NULL
  JOIN public.user_roles ar ON ar.user_id=p.user_id
  WHERE p.user_id=v_actor
    AND p.is_active
    AND ar.restaurant_id=v_restaurant_id
    AND ar.is_active
    AND ar.role_key IN ('admin','owner')
    AND ar.branch_id IS NULL
  ORDER BY CASE ar.role_key WHEN 'owner' THEN 1 ELSE 2 END
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'STAFF_ADMIN_FORBIDDEN' USING ERRCODE='42501';
  END IF;

  SELECT * INTO v_invite
  FROM app_private.staff_invitation_requests i
  WHERE i.id=p_invitation_id
    AND i.restaurant_id=v_restaurant_id
    AND i.requested_by=v_actor
  FOR UPDATE;
  IF NOT FOUND OR v_invite.expires_at<=pg_catalog.transaction_timestamp()
     OR v_invite.status NOT IN ('pending','sent','failed') THEN
    RAISE EXCEPTION 'STAFF_INVITATION_NOT_ATTESTABLE' USING ERRCODE='23514';
  END IF;
  IF v_actor_role='owner' AND v_invite.role_key NOT IN ('manager','cashier','rider') THEN
    RAISE EXCEPTION 'STAFF_OWNER_OPERATIONAL_ROLES_ONLY' USING ERRCODE='42501';
  END IF;

  IF v_invite.identity_attested_by=v_actor AND v_invite.identity_attested_at IS NOT NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'ok',true,'idempotent',true,'invitation_id',v_invite.id,
      'attested_by',v_actor,'attested_at',v_invite.identity_attested_at
    );
  END IF;
  IF v_invite.identity_attested_by IS NOT NULL OR v_invite.identity_attested_at IS NOT NULL THEN
    RAISE EXCEPTION 'STAFF_INVITATION_ALREADY_ATTESTED' USING ERRCODE='23514';
  END IF;

  UPDATE app_private.staff_invitation_requests
  SET identity_attested_by=v_actor,identity_attested_at=pg_catalog.clock_timestamp()
  WHERE id=v_invite.id;

  RETURN pg_catalog.jsonb_build_object(
    'ok',true,'idempotent',false,'invitation_id',v_invite.id,
    'attested_by',v_actor,'attested_at',pg_catalog.clock_timestamp()
  );
END
$function$;

ALTER FUNCTION app_private.flame_chick_staff_attest_invitation_internal(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.flame_chick_staff_attest_invitation_internal(uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION app_private.flame_chick_staff_attest_invitation_internal(uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.flame_chick_staff_attest_invitation(p_invitation_id uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path=''
AS $wrapper$
  SELECT app_private.flame_chick_staff_attest_invitation_internal(p_invitation_id)
$wrapper$;
ALTER FUNCTION public.flame_chick_staff_attest_invitation(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.flame_chick_staff_attest_invitation(uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.flame_chick_staff_attest_invitation(uuid) TO authenticated;

-- Role changes are atomic: retire the old role (audited by the existing trigger),
-- then assign the new role (also audited by that trigger). Rider workflow guards
-- and profile provisioning are reused from the existing Main-branch migration.
CREATE OR REPLACE FUNCTION app_private.flame_chick_staff_change_role_internal(
  p_role_id uuid,
  p_new_role_key text,
  p_reason text,
  p_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_actor_role text;
  v_restaurant_id uuid;
  v_old public.user_roles%ROWTYPE;
  v_prior public.user_roles%ROWTYPE;
  v_new_role text:=pg_catalog.lower(pg_catalog.btrim(coalesce(p_new_role_key,'')));
  v_reason text:=pg_catalog.btrim(coalesce(p_reason,''));
  v_main_branch_id uuid;
  v_main_count integer;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'STAFF_AUTH_REQUIRED' USING ERRCODE='42501';
  END IF;
  IF p_role_id IS NULL OR p_request_id IS NULL
     OR pg_catalog.char_length(v_reason) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'STAFF_ROLE_CHANGE_ARGUMENTS_REQUIRED' USING ERRCODE='22023';
  END IF;
  IF v_new_role NOT IN ('owner','manager','cashier','rider') THEN
    RAISE EXCEPTION 'STAFF_ROLE_CHANGE_TARGET_INVALID' USING ERRCODE='22023';
  END IF;

  SELECT id INTO v_restaurant_id
  FROM public.restaurants
  WHERE slug='flame-chick' AND is_active
  LIMIT 1;
  IF v_restaurant_id IS NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_TENANT_NOT_ACTIVE' USING ERRCODE='P0001';
  END IF;

  SELECT ur.role_key INTO v_actor_role
  FROM public.user_profiles up
  JOIN auth.users au ON au.id=up.user_id AND au.deleted_at IS NULL
  JOIN public.user_roles ur ON ur.user_id=up.user_id
  WHERE up.user_id=v_actor
    AND up.is_active
    AND ur.restaurant_id=v_restaurant_id
    AND ur.is_active
    AND ur.role_key IN ('admin','owner')
    AND ur.branch_id IS NULL
  ORDER BY CASE ur.role_key WHEN 'owner' THEN 1 ELSE 2 END
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'STAFF_ADMIN_FORBIDDEN' USING ERRCODE='42501';
  END IF;

  SELECT * INTO v_old
  FROM public.user_roles ur
  WHERE ur.id=p_role_id
    AND ur.restaurant_id=v_restaurant_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'STAFF_ROLE_NOT_FOUND' USING ERRCODE='P0001';
  END IF;
  IF v_old.user_id=v_actor THEN
    RAISE EXCEPTION 'STAFF_ROLE_SELF_CHANGE_DENIED' USING ERRCODE='42501';
  END IF;
  IF v_old.role_key='admin' THEN
    RAISE EXCEPTION 'STAFF_ADMIN_ROLE_PROTECTED' USING ERRCODE='42501';
  END IF;
  IF v_old.role_key NOT IN ('owner','manager','cashier','rider') THEN
    RAISE EXCEPTION 'STAFF_ROLE_CHANGE_SOURCE_INVALID' USING ERRCODE='22023';
  END IF;
  IF v_actor_role='owner'
     AND (v_old.role_key NOT IN ('manager','cashier','rider')
       OR v_new_role NOT IN ('manager','cashier','rider')) THEN
    RAISE EXCEPTION 'STAFF_OWNER_OPERATIONAL_ROLES_ONLY' USING ERRCODE='42501';
  END IF;

  SELECT * INTO v_prior
  FROM public.user_roles ur
  WHERE ur.restaurant_id=v_restaurant_id
    AND ur.user_id=v_old.user_id
    AND ur.request_id=p_request_id
    AND ur.role_key=v_new_role
    AND ur.assigned_by=v_actor
  LIMIT 1;
  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'ok',true,'idempotent',true,'request_id',p_request_id,
      'role_id',v_prior.id,'role_key',v_prior.role_key
    );
  END IF;

  IF NOT v_old.is_active THEN
    RAISE EXCEPTION 'STAFF_ROLE_NOT_ACTIVE' USING ERRCODE='23514';
  END IF;
  IF v_old.role_key=v_new_role THEN
    RETURN pg_catalog.jsonb_build_object(
      'ok',true,'idempotent',true,'unchanged',true,
      'request_id',p_request_id,'role_id',v_old.id,'role_key',v_old.role_key
    );
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.user_profiles up
    JOIN auth.users au ON au.id=up.user_id AND au.deleted_at IS NULL
    WHERE up.user_id=v_old.user_id AND up.is_active
  ) THEN
    RAISE EXCEPTION 'STAFF_ROLE_TARGET_INACTIVE' USING ERRCODE='23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.restaurant_id=v_restaurant_id
      AND ur.user_id=v_old.user_id
      AND ur.is_active
      AND ur.id<>v_old.id
  ) THEN
    RAISE EXCEPTION 'STAFF_ROLE_CONFLICT' USING ERRCODE='23514';
  END IF;

  IF v_new_role IN ('manager','cashier','rider') THEN
    SELECT count(*),(pg_catalog.array_agg(b.id ORDER BY b.id))[1]
      INTO v_main_count,v_main_branch_id
    FROM public.branches b
    WHERE b.restaurant_id=v_restaurant_id
      AND b.is_active
      AND pg_catalog.lower(pg_catalog.btrim(b.branch_code))='main';
    IF v_main_count<>1 OR v_main_branch_id IS NULL THEN
      RAISE EXCEPTION 'STAFF_MAIN_BRANCH_UNAVAILABLE' USING ERRCODE='23514';
    END IF;
  END IF;

  IF v_old.role_key='rider' THEN
    IF EXISTS (
      SELECT 1
      FROM public.delivery_assignments da
      JOIN public.delivery_tasks dt
        ON dt.id=da.delivery_task_id
       AND dt.restaurant_id=da.restaurant_id
       AND dt.branch_id=da.branch_id
      WHERE da.restaurant_id=v_old.restaurant_id
        AND da.branch_id=v_old.branch_id
        AND da.rider_user_id=v_old.user_id
        AND da.is_current
        AND da.status IN ('accepted','out_for_delivery','failed')
        AND dt.status IN ('accepted','out_for_delivery','failed')
        AND dt.return_confirmed_at IS NULL
    ) THEN
      RAISE EXCEPTION 'RIDER_HAS_ACTIVE_DELIVERY' USING ERRCODE='23514';
    END IF;
  END IF;

  UPDATE public.user_roles
  SET is_active=false,
      disabled_by=v_actor,
      disabled_reason=v_reason,
      disabled_request_id=p_request_id
  WHERE id=v_old.id;

  IF v_old.role_key='rider' THEN
    UPDATE public.rider_profiles
    SET is_active=false,
        availability_status='offline',
        accepting_jobs=false,
        updated_at=pg_catalog.clock_timestamp()
    WHERE restaurant_id=v_old.restaurant_id
      AND branch_id=v_old.branch_id
      AND user_id=v_old.user_id;
  END IF;

  INSERT INTO public.user_roles(
    restaurant_id,user_id,role_key,branch_id,is_active,assigned_by,
    reason,request_id,assignment_method
  ) VALUES (
    v_restaurant_id,v_old.user_id,v_new_role,
    CASE WHEN v_new_role='owner' THEN NULL ELSE v_main_branch_id END,
    true,v_actor,v_reason,p_request_id,'staff_command'
  )
  RETURNING * INTO v_prior;

  IF v_new_role='rider' THEN
    PERFORM app_private.flame_chick_ensure_rider_profile(
      v_restaurant_id,v_main_branch_id,v_old.user_id
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'ok',true,'idempotent',false,'request_id',p_request_id,
    'role_id',v_prior.id,'role_key',v_prior.role_key,
    'branch_id',v_prior.branch_id
  );
END
$function$;

ALTER FUNCTION app_private.flame_chick_staff_change_role_internal(uuid,text,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.flame_chick_staff_change_role_internal(uuid,text,text,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION app_private.flame_chick_staff_change_role_internal(uuid,text,text,uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.flame_chick_staff_change_role(
  p_role_id uuid,
  p_new_role_key text,
  p_reason text,
  p_request_id uuid
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path=''
AS $wrapper$
  SELECT app_private.flame_chick_staff_change_role_internal(
    p_role_id,p_new_role_key,p_reason,p_request_id
  )
$wrapper$;
ALTER FUNCTION public.flame_chick_staff_change_role(uuid,text,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.flame_chick_staff_change_role(uuid,text,text,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.flame_chick_staff_change_role(uuid,text,text,uuid)
  TO authenticated;

-- Existing Auth accounts can have an inactive profile after prior deactivation.
-- Reactivate that profile only when its exact pending invite is accepted.
DO $accept_profile$
DECLARE
  v_def text;
  v_old text:=E'INSERT INTO public.user_profiles(user_id,display_name,phone,is_active)\n    VALUES(v_actor,v_invite.display_name,v_invite.phone,true)\n    ON CONFLICT(user_id) DO NOTHING;';
  v_new text:=E'INSERT INTO public.user_profiles(user_id,display_name,phone,is_active)\n    VALUES(v_actor,v_invite.display_name,v_invite.phone,true)\n    ON CONFLICT(user_id) DO UPDATE SET\n      display_name=EXCLUDED.display_name,\n      phone=EXCLUDED.phone,\n      is_active=true,\n      updated_at=pg_catalog.clock_timestamp();';
BEGIN
  v_def:=pg_catalog.pg_get_functiondef(
    'app_private.flame_chick_staff_admin_command_internal(text,jsonb)'::regprocedure
  );
  IF pg_catalog.strpos(v_def,v_old)=0 THEN
    RAISE EXCEPTION 'STAFF_ACCEPT_PROFILE_PATCH_POINT_NOT_FOUND';
  END IF;
  v_def:=pg_catalog.replace(v_def,v_old,v_new);
  IF pg_catalog.strpos(v_def,v_old)>0 THEN
    RAISE EXCEPTION 'STAFF_ACCEPT_PROFILE_PATCH_VERIFY_FAILED';
  END IF;
  EXECUTE v_def;
END
$accept_profile$;

DO $staff_list_projection$
DECLARE
  v_def text;
  v_old text:=$old (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public'
      AND p.proname='flame_chick_staff_change_role'
      AND p.prosecdef=false
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('public',p.oid,'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'STAFF_CHANGE_ROLE_WRAPPER_SECURITY_INVALID';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='app_private'
      AND p.proname='flame_chick_staff_change_role_internal'
      AND p.prosecdef
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'STAFF_CHANGE_ROLE_INTERNAL_SECURITY_INVALID';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='flame_chick_staff_attest_invitation'
      AND p.prosecdef=false AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('public',p.oid,'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'STAFF_INVITATION_ATTEST_WRAPPER_SECURITY_INVALID';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='flame_chick_staff_change_role'
      AND p.prosecdef=false AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('public',p.oid,'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'STAFF_CHANGE_ROLE_WRAPPER_SECURITY_INVALID';
  END IF;
  IF pg_catalog.strpos(
       pg_catalog.pg_get_functiondef('app_private.flame_chick_staff_admin_command_internal(text,jsonb)'::regprocedure),
       'identity_attested_at'
     )=0 THEN
    RAISE EXCEPTION 'STAFF_LIST_PROJECTION_ATTESTATION_MISSING';
  END IF;
  IF pg_catalog.has_table_privilege('authenticated','app_private.staff_invitation_requests','SELECT')
     OR pg_catalog.has_table_privilege('authenticated','public.user_roles','SELECT')
     OR pg_catalog.has_table_privilege('authenticated','public.user_profiles','SELECT') THEN
    RAISE EXCEPTION 'STAFF_PRIVATE_TABLE_ACCESS_WAS_EXPANDED';
  END IF;
END
$verify$;

COMMIT;
auth_user_id',i.auth_user_id,'requested_by',i.requested_by,$old$;
  v_new text:=$new (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public'
      AND p.proname='flame_chick_staff_change_role'
      AND p.prosecdef=false
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('public',p.oid,'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'STAFF_CHANGE_ROLE_WRAPPER_SECURITY_INVALID';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='app_private'
      AND p.proname='flame_chick_staff_change_role_internal'
      AND p.prosecdef
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'STAFF_CHANGE_ROLE_INTERNAL_SECURITY_INVALID';
  END IF;
  IF pg_catalog.has_table_privilege('authenticated','app_private.staff_invitation_requests','SELECT')
     OR pg_catalog.has_table_privilege('authenticated','public.user_roles','SELECT')
     OR pg_catalog.has_table_privilege('authenticated','public.user_profiles','SELECT') THEN
    RAISE EXCEPTION 'STAFF_PRIVATE_TABLE_ACCESS_WAS_EXPANDED';
  END IF;
END
$verify$;

COMMIT;
auth_user_id',i.auth_user_id,'requested_by',i.requested_by,
          'identity_attested_by',i.identity_attested_by,
          'identity_attested_at',i.identity_attested_at,$new$;
BEGIN
  v_def:=pg_catalog.pg_get_functiondef(
    'app_private.flame_chick_staff_admin_command_internal(text,jsonb)'::regprocedure
  );
  IF pg_catalog.strpos(v_def,v_old)=0 THEN
    RAISE EXCEPTION 'STAFF_LIST_PROJECTION_PATCH_POINT_NOT_FOUND';
  END IF;
  IF pg_catalog.strpos(pg_catalog.replace(v_def,v_old,''),v_old)>0 THEN
    RAISE EXCEPTION 'STAFF_LIST_PROJECTION_PATCH_POINT_AMBIGUOUS';
  END IF;
  IF pg_catalog.strpos(v_def,v_new)>0 THEN
    RAISE EXCEPTION 'STAFF_LIST_PROJECTION_ALREADY_PATCHED';
  END IF;
  v_def:=pg_catalog.replace(v_def,v_old,v_new);
  EXECUTE v_def;
END
$staff_list_projection$;

DO $verify$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public'
      AND p.proname='flame_chick_staff_change_role'
      AND p.prosecdef=false
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('public',p.oid,'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'STAFF_CHANGE_ROLE_WRAPPER_SECURITY_INVALID';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='app_private'
      AND p.proname='flame_chick_staff_change_role_internal'
      AND p.prosecdef
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'STAFF_CHANGE_ROLE_INTERNAL_SECURITY_INVALID';
  END IF;
  IF pg_catalog.has_table_privilege('authenticated','app_private.staff_invitation_requests','SELECT')
     OR pg_catalog.has_table_privilege('authenticated','public.user_roles','SELECT')
     OR pg_catalog.has_table_privilege('authenticated','public.user_profiles','SELECT') THEN
    RAISE EXCEPTION 'STAFF_PRIVATE_TABLE_ACCESS_WAS_EXPANDED';
  END IF;
END
$verify$;

COMMIT;
