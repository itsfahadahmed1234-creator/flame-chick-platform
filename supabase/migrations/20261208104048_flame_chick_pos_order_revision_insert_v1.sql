-- Persist the exact POS order revision on initial creation.
-- Without this, orders created from a locally edited cart default to revision 1
-- even though the creation audit event and client request carry a later revision.
BEGIN;

DO $preflight$
DECLARE
  v_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)');
BEGIN
  IF current_user<>'postgres' OR session_user<>'postgres' THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ORDER_REVISION_REQUIRES_POSTGRES';
  END IF;
  IF pg_catalog.to_regclass('public.orders') IS NULL
     OR pg_catalog.to_regclass('public.order_status_history') IS NULL
     OR v_oid IS NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ORDER_REVISION_DEPENDENCY_MISSING';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid='public.orders'::regclass
      AND attname='local_revision' AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid='public.orders'::regclass
      AND conname='orders_local_revision_check'
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ORDER_REVISION_COLUMN_INVALID';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    WHERE p.oid=v_oid AND p.prosecdef
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_catalog.has_function_privilege('service_role',v_oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',v_oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('authenticated',v_oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('public',v_oid,'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ORDER_REVISION_RPC_SECURITY_UNEXPECTED';
  END IF;
END;
$preflight$;

DO $patch_rpc$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
BEGIN
  v_definition:=pg_catalog.pg_get_functiondef(
    'public.flame_chick_sync_pos_order(jsonb)'::regprocedure
  );

  v_old:=$old$INSERT INTO public.orders(restaurant_id,branch_id,order_number,local_order_id,idempotency_key,request_hash,source,fulfillment_type,status,$old$;
  v_new:=$new$INSERT INTO public.orders(restaurant_id,branch_id,order_number,local_order_id,idempotency_key,request_hash,local_revision,source,fulfillment_type,status,$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ORDER_REVISION_INSERT_COLUMNS_MISMATCH';
  END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$VALUES(v_restaurant_id,v_branch_id,v_order_number,v_local_order_id,v_idempotency_key,v_request_hash,'pos',v_fulfillment,'new',$old$;
  v_new:=$new$VALUES(v_restaurant_id,v_branch_id,v_order_number,v_local_order_id,v_idempotency_key,v_request_hash,v_revision,'pos',v_fulfillment,'new',$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ORDER_REVISION_INSERT_VALUES_MISMATCH';
  END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  EXECUTE v_definition;
END;
$patch_rpc$;

NOTIFY pgrst, 'reload schema';

DO $verify$
DECLARE
  v_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)');
  v_definition text;
BEGIN
  SELECT pg_catalog.pg_get_functiondef(v_oid) INTO v_definition;
  IF pg_catalog.position('request_hash,local_revision,source,fulfillment_type,status' IN v_definition)=0
     OR pg_catalog.position('v_request_hash,v_revision,''pos'',v_fulfillment,''new''' IN v_definition)=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ORDER_REVISION_INSERT_PATCH_NOT_PRESENT';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    WHERE p.oid=v_oid AND p.prosecdef
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_catalog.has_function_privilege('service_role',v_oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',v_oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('authenticated',v_oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('public',v_oid,'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ORDER_REVISION_RPC_SECURITY_INVALID';
  END IF;
END;
$verify$;

COMMIT;
