-- Flame Chick POS per-order Manual Delivery Charge.
-- The configured branch/area fee is always re-verified and snapshotted separately.
-- delivery_area_fee_snapshot remains the actual charged fee for legacy integrity.
BEGIN;

DO $preflight$
DECLARE
  v_function oid:=pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)');
  v_definition text;
BEGIN
  IF current_user<>'postgres' OR session_user<>'postgres' THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_REQUIRES_POSTGRES';
  END IF;
  IF pg_catalog.to_regclass('public.orders') IS NULL OR v_function IS NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_DEPENDENCY_MISSING';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid='public.orders'::regclass
      AND attname IN ('delivery_fee_manual_override','delivery_fee_configured_area_snapshot')
      AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_COLUMNS_ALREADY_EXIST';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid='public.orders'::regclass AND conname='orders_amounts_check'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid='public.orders'::regclass AND conname='orders_delivery_fee_waiver_check'
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_CONSTRAINTS_UNEXPECTED';
  END IF;
  SELECT pg_catalog.pg_get_functiondef(v_function) INTO v_definition;
  IF pg_catalog.strpos(v_definition,'POS_DELIVERY_FEE_CHANGED')=0
     OR pg_catalog.strpos(v_definition,'delivery_fee_waived')=0
     OR pg_catalog.strpos(v_definition,'delivery_area_fee_snapshot=v_delivery_fee')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_RPC_SOURCE_DRIFTED';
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
    RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_RPC_SECURITY_UNEXPECTED';
  END IF;
END;
$preflight$;

ALTER TABLE public.orders
  ADD COLUMN delivery_fee_manual_override numeric(12,2),
  ADD COLUMN delivery_fee_configured_area_snapshot numeric(12,2);

-- Backfill the exact configured fee from the historical immutable fee snapshot.
-- Free Delivery orders kept the configured fee in delivery_fee_before_waiver;
-- ordinary orders kept it in delivery_area_fee_snapshot.
UPDATE public.orders
SET delivery_fee_configured_area_snapshot=
  CASE WHEN delivery_fee_waived THEN delivery_fee_before_waiver
       ELSE delivery_area_fee_snapshot
  END
WHERE fulfillment_type='delivery';

ALTER TABLE public.orders
  ADD CONSTRAINT orders_delivery_manual_override_check CHECK (
    (
      fulfillment_type='delivery'
      AND delivery_fee_configured_area_snapshot IS NOT NULL
      AND delivery_fee_configured_area_snapshot>=0
      AND delivery_fee_configured_area_snapshot=pg_catalog.round(delivery_fee_configured_area_snapshot,2)
      AND (
        delivery_fee_manual_override IS NULL
        OR (
          delivery_fee_manual_override>=0
          AND delivery_fee_manual_override=pg_catalog.round(delivery_fee_manual_override,2)
          AND delivery_fee=delivery_fee_manual_override
          AND delivery_fee_waived=false
          AND delivery_fee_before_waiver IS NULL
        )
      )
    )
    OR
    (
      fulfillment_type<>'delivery'
      AND delivery_fee_manual_override IS NULL
      AND delivery_fee_configured_area_snapshot IS NULL
    )
  );

COMMENT ON COLUMN public.orders.delivery_fee_manual_override IS
  'Optional cashier-entered final Delivery charge for this POS order; NULL means use the configured branch area fee.';
COMMENT ON COLUMN public.orders.delivery_fee_configured_area_snapshot IS
  'Server-verified configured delivery-area fee when this order was synchronized, retained independently from any manual override or Free Delivery waiver.';

DO $patch_rpc$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
BEGIN
  v_definition:=pg_catalog.pg_get_functiondef('public.flame_chick_sync_pos_order(jsonb)'::regprocedure);

  v_old:=$old$  v_delivery_fee_waived boolean:=false; v_delivery_fee_before_waiver numeric(12,2);$old$;
  v_new:=$new$  v_delivery_fee_waived boolean:=false; v_delivery_fee_before_waiver numeric(12,2);
  v_delivery_fee_manual_override numeric(12,2);
  v_manual_delivery_fee_input numeric;
  v_delivery_fee_configured_area_snapshot numeric(12,2);$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_PATCH_DECLARATION_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$    v_selection_type:=COALESCE(v_delivery->>'selection_type',v_delivery->>'selectionType');$old$;
  v_new:=$new$    IF v_delivery ? 'manual_fee_override' THEN
      IF pg_catalog.jsonb_typeof(v_delivery->'manual_fee_override') IS DISTINCT FROM 'number' THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','POS_DELIVERY_MANUAL_OVERRIDE_INVALID',
          'message','Manual delivery charge must be a non-negative amount with no more than two decimal places.'));
      END IF;
      BEGIN
        v_manual_delivery_fee_input:=(v_delivery->>'manual_fee_override')::numeric;
      EXCEPTION WHEN OTHERS THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','POS_DELIVERY_MANUAL_OVERRIDE_INVALID',
          'message','Manual delivery charge is invalid.'));
      END;
      IF v_manual_delivery_fee_input<0
         OR v_manual_delivery_fee_input>9999999999.99
         OR v_manual_delivery_fee_input<>pg_catalog.round(v_manual_delivery_fee_input,2) THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','POS_DELIVERY_MANUAL_OVERRIDE_INVALID',
          'message','Manual delivery charge must be a non-negative amount with no more than two decimal places.'));
      END IF;
      v_delivery_fee_manual_override:=v_manual_delivery_fee_input::numeric(12,2);
      IF v_delivery_fee_waived THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','POS_DELIVERY_MANUAL_OVERRIDE_CONFLICT',
          'message','Choose either a manual delivery charge or Free Delivery, not both.'));
      END IF;
    END IF;
    v_selection_type:=COALESCE(v_delivery->>'selection_type',v_delivery->>'selectionType');$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_PATCH_SELECTION_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$    IF v_delivery_fee_waived THEN
      IF v_delivery_fee<>0 THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DELIVERY_FEE_WAIVER_INVALID','message','A waived delivery order must have a zero delivery charge.'));
      END IF;
      v_delivery_fee_before_waiver:=v_area_fee;
    ELSE
      IF v_area_fee IS DISTINCT FROM v_delivery_fee THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DELIVERY_FEE_CHANGED','message','The delivery fee changed. Refresh the order before syncing.'));
      END IF;
      v_delivery_fee_before_waiver:=NULL;
    END IF;$old$;
  v_new:=$new$    v_delivery_fee_configured_area_snapshot:=v_area_fee;
    IF v_delivery ? 'fee_snapshot' THEN
      IF pg_catalog.jsonb_typeof(v_delivery->'fee_snapshot') IS DISTINCT FROM 'number' THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','POS_DELIVERY_FEE_CHANGED',
          'message','The configured Delivery fee changed. Refresh the saved order before syncing.'));
      END IF;
      BEGIN
        v_manual_delivery_fee_input:=(v_delivery->>'fee_snapshot')::numeric;
      EXCEPTION WHEN OTHERS THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','POS_DELIVERY_FEE_CHANGED',
          'message','The configured Delivery fee changed. Refresh the saved order before syncing.'));
      END;
      IF v_manual_delivery_fee_input IS DISTINCT FROM v_area_fee THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','POS_DELIVERY_FEE_CHANGED',
          'message','The configured Delivery fee changed. Refresh the saved order before syncing.'));
      END IF;
    END IF;
    IF v_delivery_fee_waived THEN
      IF v_delivery_fee<>0 THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DELIVERY_FEE_WAIVER_INVALID','message','A waived delivery order must have a zero delivery charge.'));
      END IF;
      v_delivery_fee_before_waiver:=v_area_fee;
    ELSIF v_delivery_fee_manual_override IS NOT NULL THEN
      IF v_delivery_fee IS DISTINCT FROM v_delivery_fee_manual_override THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','POS_DELIVERY_MANUAL_OVERRIDE_MISMATCH',
          'message','The final Delivery charge does not match the saved manual amount.'));
      END IF;
      v_delivery_fee_before_waiver:=NULL;
    ELSE
      IF v_area_fee IS DISTINCT FROM v_delivery_fee THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DELIVERY_FEE_CHANGED','message','The delivery fee changed. Refresh the order before syncing.'));
      END IF;
      v_delivery_fee_before_waiver:=NULL;
    END IF;$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_PATCH_FEE_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$    IF (v_delivery IS NOT NULL AND v_delivery<>'null'::jsonb) OR v_delivery_fee<>0 OR v_delivery_fee_waived THEN$old$;
  v_new:=$new$    IF (v_delivery IS NOT NULL AND v_delivery<>'null'::jsonb) OR v_delivery_fee<>0
       OR v_delivery_fee_waived OR v_delivery_fee_manual_override IS NOT NULL THEN$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_PATCH_NON_DELIVERY_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$    v_delivery_fee_before_waiver:=NULL;
  END IF;$old$;
  v_new:=$new$    v_delivery_fee_before_waiver:=NULL;
    v_delivery_fee_configured_area_snapshot:=NULL;
  END IF;$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_PATCH_CLEAR_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$          delivery_area_fee_snapshot=v_delivery_fee,delivery_selection_type=v_selection_type,delivery_instructions=v_instructions,
          subtotal=v_subtotal,discount_amount=0,delivery_fee=v_delivery_fee,
          delivery_fee_waived=v_delivery_fee_waived,delivery_fee_before_waiver=v_delivery_fee_before_waiver,total=v_total,$old$;
  v_new:=$new$          delivery_area_fee_snapshot=v_delivery_fee,
          delivery_fee_manual_override=v_delivery_fee_manual_override,
          delivery_fee_configured_area_snapshot=v_delivery_fee_configured_area_snapshot,
          delivery_selection_type=v_selection_type,delivery_instructions=v_instructions,
          subtotal=v_subtotal,discount_amount=0,delivery_fee=v_delivery_fee,
          delivery_fee_waived=v_delivery_fee_waived,delivery_fee_before_waiver=v_delivery_fee_before_waiver,total=v_total,$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_PATCH_UPDATE_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$      customer_name,customer_phone,delivery_address,delivery_area_id,delivery_area_name_snapshot,delivery_other_locality_snapshot,delivery_area_fee_snapshot,
      delivery_selection_type,delivery_instructions,catalog_publication_id,catalog_version,subtotal,discount_amount,delivery_fee,delivery_fee_waived,delivery_fee_before_waiver,total,$old$;
  v_new:=$new$      customer_name,customer_phone,delivery_address,delivery_area_id,delivery_area_name_snapshot,delivery_other_locality_snapshot,delivery_area_fee_snapshot,
      delivery_fee_manual_override,delivery_fee_configured_area_snapshot,
      delivery_selection_type,delivery_instructions,catalog_publication_id,catalog_version,subtotal,discount_amount,delivery_fee,delivery_fee_waived,delivery_fee_before_waiver,total,$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_PATCH_INSERT_COLUMNS_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$      v_customer_name,v_customer_phone,v_address,v_area_id,v_area_name,v_other_locality,v_delivery_fee,v_selection_type,v_instructions,
      NULLIF(p_payload->>'catalog_publication_id','')::uuid,NULLIF(p_payload->>'catalog_version','')::bigint,
      v_subtotal,0,v_delivery_fee,v_delivery_fee_waived,v_delivery_fee_before_waiver,v_total,$old$;
  v_new:=$new$      v_customer_name,v_customer_phone,v_address,v_area_id,v_area_name,v_other_locality,v_delivery_fee,
      v_delivery_fee_manual_override,v_delivery_fee_configured_area_snapshot,
      v_selection_type,v_instructions,
      NULLIF(p_payload->>'catalog_publication_id','')::uuid,NULLIF(p_payload->>'catalog_version','')::bigint,
      v_subtotal,0,v_delivery_fee,v_delivery_fee_waived,v_delivery_fee_before_waiver,v_total,$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_PATCH_INSERT_VALUES_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$        'delivery_fee_waived',v_delivery_fee_waived,'delivery_fee_before_waiver',v_delivery_fee_before_waiver,'delivery_fee',v_delivery_fee),$old$;
  v_new:=$new$        'delivery_fee_waived',v_delivery_fee_waived,'delivery_fee_before_waiver',v_delivery_fee_before_waiver,
        'delivery_fee_manual_override',v_delivery_fee_manual_override,
        'delivery_fee_configured_area_snapshot',v_delivery_fee_configured_area_snapshot,'delivery_fee',v_delivery_fee),$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_PATCH_AUDIT_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$        'delivery_fee',v_existing.delivery_fee,'delivery_fee_waived',v_existing.delivery_fee_waived,
        'delivery_fee_before_waiver',v_existing.delivery_fee_before_waiver);$old$;
  v_new:=$new$        'delivery_fee',v_existing.delivery_fee,'delivery_fee_waived',v_existing.delivery_fee_waived,
        'delivery_fee_before_waiver',v_existing.delivery_fee_before_waiver,
        'delivery_fee_manual_override',v_existing.delivery_fee_manual_override,
        'delivery_fee_configured_area_snapshot',v_existing.delivery_fee_configured_area_snapshot);$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_PATCH_STALE_ACK_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$    'delivery_fee_waived',v_order.delivery_fee_waived,'delivery_fee_before_waiver',v_order.delivery_fee_before_waiver,
    'total',v_order.total,$old$;
  v_new:=$new$    'delivery_fee_waived',v_order.delivery_fee_waived,'delivery_fee_before_waiver',v_order.delivery_fee_before_waiver,
    'delivery_fee_manual_override',v_order.delivery_fee_manual_override,
    'delivery_fee_configured_area_snapshot',v_order.delivery_fee_configured_area_snapshot,
    'total',v_order.total,$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_MANUAL_DELIVERY_PATCH_RESULT_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  EXECUTE v_definition;
END;
$patch_rpc$;

NOTIFY pgrst, 'reload schema';
COMMIT;
