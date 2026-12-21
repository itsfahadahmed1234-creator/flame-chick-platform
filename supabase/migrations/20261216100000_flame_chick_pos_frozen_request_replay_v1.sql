-- Preserve the exact authenticated POS client request hash with each accepted revision.
-- This lets the Order API prove a retry is the same request before current catalog/area
-- configuration is re-evaluated. It never accepts a new stale request or changes totals.
BEGIN;

DO $preflight$
DECLARE
  v_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)');
BEGIN
  IF current_user<>'postgres' OR session_user<>'postgres' THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_REQUIRES_POSTGRES';
  END IF;
  IF v_oid IS NULL OR pg_catalog.to_regclass('public.orders') IS NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_DEPENDENCY_MISSING';
  END IF;
  IF EXISTS(
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid='public.orders'::regclass
      AND attname='pos_client_request_hash' AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_COLUMN_ALREADY_EXISTS';
  END IF;
  IF NOT EXISTS(
    SELECT 1 FROM pg_catalog.pg_proc p
    WHERE p.oid=v_oid AND p.prosecdef
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_catalog.has_function_privilege('service_role',v_oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',v_oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('authenticated',v_oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('public',v_oid,'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_RPC_SECURITY_UNEXPECTED';
  END IF;
END;
$preflight$;

ALTER TABLE public.orders
  ADD COLUMN pos_client_request_hash text,
  ADD CONSTRAINT orders_pos_client_request_hash_check CHECK (
    pos_client_request_hash IS NULL OR pos_client_request_hash ~ '^[0-9a-f]{64}$'
  );

COMMENT ON COLUMN public.orders.pos_client_request_hash IS
  'SHA-256 of the exact authenticated POS sync HTTP body; used only to prove an idempotent replay of the accepted local revision.';

DO $patch_pos_sync$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
  v_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)');
BEGIN
  v_definition:=pg_catalog.pg_get_functiondef(v_oid);

  v_old:=$old$  v_local_order_id text; v_idempotency_key text; v_request_hash text; v_revision bigint;
  v_catalog_lease_issuer_user_id uuid;$old$;
  v_new:=$new$  v_local_order_id text; v_idempotency_key text; v_request_hash text; v_client_request_hash text; v_revision bigint;$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_DECLARATION_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$  v_request_hash:=COALESCE(p_payload->>'request_hash',''); v_fulfillment:=COALESCE(p_payload->>'fulfillment_type','');$old$;
  v_new:=$new$  v_request_hash:=COALESCE(p_payload->>'request_hash','');
  -- The Order API supplies this only after verifying the signed catalog lease.
  -- Retain the original local-check issuer as the order creator/cashier while
  -- v_actor_id continues to identify the staff member performing the sync.
  v_catalog_lease_issuer_user_id:=COALESCE(
    NULLIF(p_payload->>'catalog_lease_issuer_user_id','')::uuid,v_actor_id
  );
  -- Older approved POS clients do not send the raw-body hash. Keep their
  -- retry path backward compatible by falling back to the canonical hash.
  v_client_request_hash:=COALESCE(p_payload->>'client_request_hash',p_payload->>'request_hash','');
  v_fulfillment:=COALESCE(p_payload->>'fulfillment_type','');$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_PARSE_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$     OR v_idempotency_key<>'flame-chick-pos-'||v_local_order_id OR v_request_hash !~ '^[0-9a-f]{64}$'$old$;
  v_new:=$new$     OR v_idempotency_key<>'flame-chick-pos-'||v_local_order_id
     OR v_request_hash !~ '^[0-9a-f]{64}$'
     OR v_client_request_hash !~ '^[0-9a-f]{64}$'$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_VALIDATION_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$      UPDATE public.orders SET request_hash=v_request_hash,local_revision=v_revision,customer_name=v_customer_name,$old$;
  v_new:=$new$      UPDATE public.orders SET request_hash=v_request_hash,pos_client_request_hash=v_client_request_hash,
        local_revision=v_revision,customer_name=v_customer_name,$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_UPDATE_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  -- The order's creator/cashier is the original signed local-check issuer;
  -- the RPC actor remains the currently authenticated staff member and is
  -- separately written to order_status_history for the sync operation.
  v_old:=$old$v_notes,v_actor_id,v_actor_id,$old$;
  v_new:=$new$v_notes,v_catalog_lease_issuer_user_id,v_catalog_lease_issuer_user_id,$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_ISSUER_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  -- Dine-in append updates only the revision totals, not the complete order
  -- projection. Its request hash still needs to advance with the append so a
  -- lost acknowledgement can be proven against the latest saved operation.
  v_old:=$old$UPDATE public.orders SET request_hash=v_request_hash,local_revision=v_revision,$old$;
  v_new:=$new$UPDATE public.orders SET request_hash=v_request_hash,pos_client_request_hash=v_client_request_hash,local_revision=v_revision,$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_APPEND_UPDATE_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  SELECT pg_catalog.count(*) INTO v_count
  FROM pg_catalog.regexp_matches(v_definition,'request_hash,[[:space:]]*local_revision,[[:space:]]*source','g');
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_INSERT_COLUMNS_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.regexp_replace(
    v_definition,'request_hash,[[:space:]]*local_revision,[[:space:]]*source',
    'request_hash,pos_client_request_hash,local_revision,source'
  );

  SELECT pg_catalog.count(*) INTO v_count
  FROM pg_catalog.regexp_matches(v_definition,'v_request_hash,[[:space:]]*v_revision,[[:space:]]*''pos''','g');
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_INSERT_VALUES_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.regexp_replace(
    v_definition,'v_request_hash,[[:space:]]*v_revision,[[:space:]]*''pos''',
    'v_request_hash,v_client_request_hash,v_revision,''pos'''
  );

  IF pg_catalog.strpos(v_definition,'v_client_request_hash text')=0
     OR pg_catalog.strpos(v_definition,'v_catalog_lease_issuer_user_id uuid')=0
     OR pg_catalog.strpos(v_definition,'v_catalog_lease_issuer_user_id:=COALESCE(')=0
     OR pg_catalog.strpos(v_definition,'v_notes,v_catalog_lease_issuer_user_id,v_catalog_lease_issuer_user_id,')=0
     OR pg_catalog.strpos(v_definition,'v_client_request_hash:=COALESCE(p_payload->>''client_request_hash'',p_payload->>''request_hash'','''')')=0
     OR pg_catalog.strpos(v_definition,'pos_client_request_hash=v_client_request_hash')=0
     OR pg_catalog.strpos(v_definition,'UPDATE public.orders SET request_hash=v_request_hash,pos_client_request_hash=v_client_request_hash,local_revision=v_revision')=0
     OR pg_catalog.strpos(v_definition,'request_hash,pos_client_request_hash,local_revision,source')=0
     OR pg_catalog.strpos(v_definition,'v_request_hash,v_client_request_hash,v_revision,''pos''')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_PATCH_INCOMPLETE';
  END IF;

  EXECUTE v_definition;
END;
$patch_pos_sync$;

NOTIFY pgrst, 'reload schema';

DO $verify$
DECLARE
  v_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)');
  v_definition text;
BEGIN
  SELECT pg_catalog.pg_get_functiondef(v_oid) INTO v_definition;
  IF v_oid IS NULL
     OR pg_catalog.to_regclass('public.orders') IS NULL
     OR pg_catalog.strpos(v_definition,'v_client_request_hash text')=0
     OR pg_catalog.strpos(v_definition,'v_catalog_lease_issuer_user_id uuid')=0
     OR pg_catalog.strpos(v_definition,'v_notes,v_catalog_lease_issuer_user_id,v_catalog_lease_issuer_user_id,')=0
     OR pg_catalog.strpos(v_definition,'pos_client_request_hash=v_client_request_hash')=0
     OR pg_catalog.strpos(v_definition,'UPDATE public.orders SET request_hash=v_request_hash,pos_client_request_hash=v_client_request_hash,local_revision=v_revision')=0
     OR pg_catalog.strpos(v_definition,'v_request_hash,v_client_request_hash,v_revision,''pos''')=0
     OR NOT EXISTS(
       SELECT 1 FROM pg_catalog.pg_attribute
       WHERE attrelid='public.orders'::regclass
         AND attname='pos_client_request_hash' AND NOT attisdropped
     )
     OR NOT EXISTS(
       SELECT 1 FROM pg_catalog.pg_proc p
       WHERE p.oid=v_oid AND p.prosecdef
         AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
         AND p.proconfig @> ARRAY['search_path=""']
     )
     OR NOT pg_catalog.has_function_privilege('service_role',v_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon',v_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated',v_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('public',v_oid,'EXECUTE') THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_VERIFICATION_FAILED';
  END IF;
END;
$verify$;

COMMIT;
