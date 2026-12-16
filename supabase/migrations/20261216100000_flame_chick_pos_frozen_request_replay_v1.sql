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

  v_old:=$old$  v_local_order_id text; v_idempotency_key text; v_request_hash text; v_revision bigint;$old$;
  v_new:=$new$  v_local_order_id text; v_idempotency_key text; v_request_hash text; v_client_request_hash text; v_revision bigint;$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_DECLARATION_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$  v_request_hash:=COALESCE(p_payload->>'request_hash',''); v_fulfillment:=COALESCE(p_payload->>'fulfillment_type','');$old$;
  v_new:=$new$  v_request_hash:=COALESCE(p_payload->>'request_hash','');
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

  v_old:=$old$    INSERT INTO public.orders(restaurant_id,branch_id,order_number,local_order_id,idempotency_key,request_hash,source,fulfillment_type,status,$old$;
  v_new:=$new$    INSERT INTO public.orders(restaurant_id,branch_id,order_number,local_order_id,idempotency_key,request_hash,pos_client_request_hash,source,fulfillment_type,status,$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_INSERT_COLUMNS_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$    VALUES(v_restaurant_id,v_branch_id,v_order_number,v_local_order_id,v_idempotency_key,v_request_hash,'pos',v_fulfillment,'new',$old$;
  v_new:=$new$    VALUES(v_restaurant_id,v_branch_id,v_order_number,v_local_order_id,v_idempotency_key,v_request_hash,v_client_request_hash,'pos',v_fulfillment,'new',$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FROZEN_REPLAY_INSERT_VALUES_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  IF pg_catalog.strpos(v_definition,'v_client_request_hash text')=0
     OR pg_catalog.strpos(v_definition,'v_client_request_hash:=COALESCE(p_payload->>''client_request_hash'','''')')=0
     OR pg_catalog.strpos(v_definition,'pos_client_request_hash=v_client_request_hash')=0
     OR pg_catalog.strpos(v_definition,'v_request_hash,v_client_request_hash,''pos''')=0 THEN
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
     OR pg_catalog.strpos(v_definition,'pos_client_request_hash=v_client_request_hash')=0
     OR pg_catalog.strpos(v_definition,'v_request_hash,v_client_request_hash,''pos''')=0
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
