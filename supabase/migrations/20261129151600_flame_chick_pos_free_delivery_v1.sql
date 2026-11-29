-- Flame Chick POS per-order Free Delivery waiver.
-- Records the server-verified configured fee separately from the actual fee charged.
-- The patch is applied transactionally and fails closed if the live RPC differs.
BEGIN;

DO $preflight$
DECLARE
  v_function oid:=pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)');
BEGIN
  IF current_user<>'postgres' OR session_user<>'postgres' THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_REQUIRES_POSTGRES';
  END IF;
  IF pg_catalog.to_regclass('public.orders') IS NULL
     OR pg_catalog.to_regclass('public.order_status_history') IS NULL
     OR pg_catalog.to_regclass('public.delivery_tasks') IS NULL
     OR v_function IS NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_DEPENDENCY_MISSING';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid='public.orders'::regclass
      AND attname IN ('delivery_fee_waived','delivery_fee_before_waiver')
      AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_COLUMNS_ALREADY_EXIST';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid='public.orders'::regclass AND conname='orders_amounts_check'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid='public.orders'::regclass AND conname='orders_delivery_snapshot_check'
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_ORDER_CONSTRAINTS_UNEXPECTED';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    WHERE p.oid=v_function AND p.prosecdef
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_catalog.has_function_privilege('service_role',v_function,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',v_function,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('authenticated',v_function,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('public',v_function,'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_RPC_SECURITY_UNEXPECTED';
  END IF;
END;
$preflight$;

ALTER TABLE public.orders
  ADD COLUMN delivery_fee_waived boolean NOT NULL DEFAULT false,
  ADD COLUMN delivery_fee_before_waiver numeric(12,2);

ALTER TABLE public.orders
  ADD CONSTRAINT orders_delivery_fee_waiver_check CHECK (
    (delivery_fee_waived=false AND delivery_fee_before_waiver IS NULL)
    OR
    (delivery_fee_waived=true
      AND fulfillment_type='delivery'
      AND delivery_fee=0
      AND delivery_area_fee_snapshot=0
      AND delivery_fee_before_waiver IS NOT NULL
      AND delivery_fee_before_waiver>=0)
  );

COMMENT ON COLUMN public.orders.delivery_fee_waived IS
  'True only when authenticated POS staff explicitly waived the configured delivery fee for this order.';
COMMENT ON COLUMN public.orders.delivery_fee_before_waiver IS
  'Server-verified branch delivery fee before a per-order POS waiver; NULL unless delivery_fee_waived is true.';

DO $patch_rpc$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
BEGIN
  v_definition:=pg_catalog.pg_get_functiondef('public.flame_chick_sync_pos_order(jsonb)'::regprocedure);

  v_old:=$old$  v_subtotal numeric(12,2); v_delivery_fee numeric(12,2); v_total numeric(12,2); v_calculated_subtotal numeric(12,2):=0;$old$;
  v_new:=$new$  v_subtotal numeric(12,2); v_delivery_fee numeric(12,2); v_total numeric(12,2); v_calculated_subtotal numeric(12,2):=0;
  v_delivery_fee_waived boolean:=false; v_delivery_fee_before_waiver numeric(12,2);$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_PATCH_DECLARATION_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$  v_items:=p_payload->'items'; v_delivery:=p_payload->'delivery';$old$;
  v_new:=$new$  v_items:=p_payload->'items'; v_delivery:=p_payload->'delivery';
  IF p_payload ? 'delivery_fee_waived'
     AND pg_catalog.jsonb_typeof(p_payload->'delivery_fee_waived') IS DISTINCT FROM 'boolean' THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DELIVERY_FREE_FLAG_INVALID','message','Free Delivery must be a true or false setting.'));
  END IF;
  v_delivery_fee_waived:=COALESCE((p_payload->>'delivery_fee_waived')::boolean,false);$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_PATCH_PAYLOAD_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$    v_selection_type:=COALESCE(v_delivery->>'selection_type',v_delivery->>'selectionType');$old$;
  v_new:=$new$    IF v_delivery ? 'free_delivery'
       AND pg_catalog.jsonb_typeof(v_delivery->'free_delivery') IS DISTINCT FROM 'boolean' THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DELIVERY_FREE_FLAG_INVALID','message','Free Delivery must be a true or false setting.'));
    END IF;
    IF COALESCE((v_delivery->>'free_delivery')::boolean,false) IS DISTINCT FROM v_delivery_fee_waived THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DELIVERY_FREE_FLAG_MISMATCH','message','The Free Delivery selection is inconsistent.'));
    END IF;
    v_selection_type:=COALESCE(v_delivery->>'selection_type',v_delivery->>'selectionType');$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_PATCH_SELECTION_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$    IF v_area_fee IS DISTINCT FROM v_delivery_fee THEN RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DELIVERY_FEE_CHANGED','message','The delivery fee changed. Refresh the order before syncing.')); END IF;$old$;
  v_new:=$new$    IF v_delivery_fee_waived THEN
      IF v_delivery_fee<>0 THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DELIVERY_FEE_WAIVER_INVALID','message','A waived delivery order must have a zero delivery charge.'));
      END IF;
      v_delivery_fee_before_waiver:=v_area_fee;
    ELSE
      IF v_area_fee IS DISTINCT FROM v_delivery_fee THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DELIVERY_FEE_CHANGED','message','The delivery fee changed. Refresh the order before syncing.'));
      END IF;
      v_delivery_fee_before_waiver:=NULL;
    END IF;$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_PATCH_FEE_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$    IF (v_delivery IS NOT NULL AND v_delivery<>'null'::jsonb) OR v_delivery_fee<>0 THEN$old$;
  v_new:=$new$    IF (v_delivery IS NOT NULL AND v_delivery<>'null'::jsonb) OR v_delivery_fee<>0 OR v_delivery_fee_waived THEN$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_PATCH_NON_DELIVERY_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$    v_area_id:=NULL;v_area_name:=NULL;v_selection_type:=NULL;v_address:=NULL;v_instructions:=NULL;v_other_locality:=NULL;v_area_fee:=0;$old$;
  v_new:=$new$    v_area_id:=NULL;v_area_name:=NULL;v_selection_type:=NULL;v_address:=NULL;v_instructions:=NULL;v_other_locality:=NULL;v_area_fee:=0;
    v_delivery_fee_before_waiver:=NULL;$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_PATCH_CLEAR_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$        subtotal=v_subtotal,discount_amount=0,delivery_fee=v_delivery_fee,total=v_total,$old$;
  v_new:=$new$        subtotal=v_subtotal,discount_amount=0,delivery_fee=v_delivery_fee,
        delivery_fee_waived=v_delivery_fee_waived,delivery_fee_before_waiver=v_delivery_fee_before_waiver,total=v_total,$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_PATCH_UPDATE_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$      delivery_selection_type,delivery_instructions,catalog_publication_id,catalog_version,subtotal,discount_amount,delivery_fee,total,$old$;
  v_new:=$new$      delivery_selection_type,delivery_instructions,catalog_publication_id,catalog_version,subtotal,discount_amount,delivery_fee,delivery_fee_waived,delivery_fee_before_waiver,total,$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_PATCH_INSERT_COLUMNS_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$      v_subtotal,0,v_delivery_fee,v_total,0,v_currency,'unpaid',v_payment_method,v_proposed_payment_method,v_notes,v_actor_id,v_actor_id,$old$;
  v_new:=$new$      v_subtotal,0,v_delivery_fee,v_delivery_fee_waived,v_delivery_fee_before_waiver,v_total,0,v_currency,'unpaid',v_payment_method,v_proposed_payment_method,v_notes,v_actor_id,v_actor_id,$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_PATCH_INSERT_VALUES_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$      pg_catalog.jsonb_build_object('local_order_id',v_local_order_id,'local_revision',v_revision,'fulfillment_type',v_fulfillment,'table_reference',v_table_reference),$old$;
  v_new:=$new$      pg_catalog.jsonb_build_object('local_order_id',v_local_order_id,'local_revision',v_revision,'fulfillment_type',v_fulfillment,'table_reference',v_table_reference,
        'delivery_fee_waived',v_delivery_fee_waived,'delivery_fee_before_waiver',v_delivery_fee_before_waiver,'delivery_fee',v_delivery_fee),$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_PATCH_AUDIT_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$'proposed_payment_method',v_existing.proposed_payment_method,'total',v_existing.total);$old$;
  v_new:=$new$'proposed_payment_method',v_existing.proposed_payment_method,'total',v_existing.total,
        'delivery_fee',v_existing.delivery_fee,'delivery_fee_waived',v_existing.delivery_fee_waived,
        'delivery_fee_before_waiver',v_existing.delivery_fee_before_waiver);$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_PATCH_STALE_RESPONSE_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$    'fulfillment_type',v_order.fulfillment_type,'subtotal',v_order.subtotal,'delivery_fee',v_order.delivery_fee,
    'total',v_order.total,$old$;
  v_new:=$new$    'fulfillment_type',v_order.fulfillment_type,'subtotal',v_order.subtotal,'delivery_fee',v_order.delivery_fee,
    'delivery_fee_waived',v_order.delivery_fee_waived,'delivery_fee_before_waiver',v_order.delivery_fee_before_waiver,
    'total',v_order.total,$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_PATCH_RETURN_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  EXECUTE v_definition;
END;
$patch_rpc$;

NOTIFY pgrst, 'reload schema';

DO $verify$
DECLARE
  v_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)');
BEGIN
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
    RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_RPC_SECURITY_INVALID';
  END IF;
  IF pg_catalog.has_table_privilege('service_role','public.orders','INSERT')
     OR pg_catalog.has_table_privilege('service_role','public.orders','UPDATE') THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_DIRECT_DML_PRESENT';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid='public.orders'::regclass AND conname='orders_delivery_fee_waiver_check'
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_FREE_DELIVERY_CONSTRAINT_MISSING';
  END IF;
END;
$verify$;

COMMIT;
