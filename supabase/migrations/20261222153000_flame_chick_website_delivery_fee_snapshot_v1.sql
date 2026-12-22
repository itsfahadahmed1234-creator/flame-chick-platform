-- Repair Website Delivery inserts after the per-order Manual Delivery Charge
-- columns and integrity constraint were introduced for POS.
--
-- Website Delivery continues to charge only the server-verified configured fee.
-- Its configured fee snapshot must be stored separately from the actual charge.
BEGIN;

DO $patch_website_order$
DECLARE
  v_function oid := pg_catalog.to_regprocedure('public.flame_chick_create_website_order(jsonb)');
  v_definition text;
  v_old_columns text := $old_columns$
    delivery_address,delivery_area_id,delivery_area_name_snapshot,delivery_selection_type,
    delivery_other_locality_snapshot,delivery_instructions,delivery_area_fee_snapshot,
    catalog_publication_id,catalog_version,subtotal,discount_amount,delivery_fee,total,$old_columns$;
  v_new_columns text := $new_columns$
    delivery_address,delivery_area_id,delivery_area_name_snapshot,delivery_selection_type,
    delivery_other_locality_snapshot,delivery_instructions,delivery_area_fee_snapshot,
    delivery_fee_manual_override,delivery_fee_configured_area_snapshot,
    catalog_publication_id,catalog_version,subtotal,discount_amount,delivery_fee,total,$new_columns$;
  v_old_values text := $old_values$
    v_address,v_area_id,v_area_name,v_selection_type,v_other_locality,v_instructions,
    v_delivery_fee,v_publication_id,(p_payload->>'catalog_version')::bigint,$old_values$;
  v_new_values text := $new_values$
    v_address,v_area_id,v_area_name,v_selection_type,v_other_locality,v_instructions,
    v_delivery_fee,NULL,
    CASE WHEN v_fulfillment='delivery' THEN v_area_fee ELSE NULL END,
    v_publication_id,(p_payload->>'catalog_version')::bigint,$new_values$;
BEGIN
  IF current_user<>'postgres' OR session_user<>'postgres' THEN
    RAISE EXCEPTION 'FLAME_CHICK_WEBSITE_DELIVERY_SNAPSHOT_REPAIR_REQUIRES_POSTGRES';
  END IF;

  IF v_function IS NULL
     OR pg_catalog.to_regclass('public.orders') IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_attribute
       WHERE attrelid='public.orders'::regclass
         AND attname='delivery_fee_manual_override' AND NOT attisdropped
     )
     OR NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_attribute
       WHERE attrelid='public.orders'::regclass
         AND attname='delivery_fee_configured_area_snapshot' AND NOT attisdropped
     )
     OR NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_constraint
       WHERE conrelid='public.orders'::regclass
         AND conname='orders_delivery_manual_override_check'
     ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_WEBSITE_DELIVERY_SNAPSHOT_REPAIR_DEPENDENCY_MISSING';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    WHERE p.oid=v_function
      AND p.prosecdef
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_catalog.has_function_privilege('service_role',v_function,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',v_function,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('authenticated',v_function,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('public',v_function,'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_WEBSITE_DELIVERY_SNAPSHOT_REPAIR_SECURITY_UNEXPECTED';
  END IF;

  SELECT pg_catalog.pg_get_functiondef(v_function) INTO v_definition;

  IF pg_catalog.strpos(v_definition,v_old_columns)=0
     OR pg_catalog.strpos(v_definition,v_old_values)=0
     OR pg_catalog.strpos(v_definition,'delivery_fee_configured_area_snapshot')>0
     OR pg_catalog.strpos(v_definition,'delivery_fee_manual_override')>0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_WEBSITE_DELIVERY_SNAPSHOT_REPAIR_SOURCE_DRIFTED';
  END IF;

  IF (pg_catalog.length(v_definition)-
      pg_catalog.length(pg_catalog.replace(v_definition,v_old_columns,''))) /
      pg_catalog.length(v_old_columns) <> 1
     OR (pg_catalog.length(v_definition)-
      pg_catalog.length(pg_catalog.replace(v_definition,v_old_values,''))) /
      pg_catalog.length(v_old_values) <> 1 THEN
    RAISE EXCEPTION 'FLAME_CHICK_WEBSITE_DELIVERY_SNAPSHOT_REPAIR_PATCH_NOT_UNIQUE';
  END IF;

  v_definition:=pg_catalog.replace(v_definition,v_old_columns,v_new_columns);
  v_definition:=pg_catalog.replace(v_definition,v_old_values,v_new_values);
  EXECUTE v_definition;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    WHERE p.oid=pg_catalog.to_regprocedure('public.flame_chick_create_website_order(jsonb)')
      AND p.prosecdef
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('public',p.oid,'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_WEBSITE_DELIVERY_SNAPSHOT_REPAIR_POSTFLIGHT_SECURITY_FAILED';
  END IF;

  SELECT pg_catalog.pg_get_functiondef(
    'public.flame_chick_create_website_order(jsonb)'::regprocedure
  ) INTO v_definition;
  IF pg_catalog.strpos(v_definition,'delivery_fee_manual_override')=0
     OR pg_catalog.strpos(v_definition,'delivery_fee_configured_area_snapshot')=0
     OR pg_catalog.strpos(v_definition,'CASE WHEN v_fulfillment=''delivery'' THEN v_area_fee ELSE NULL END')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_WEBSITE_DELIVERY_SNAPSHOT_REPAIR_POSTFLIGHT_SOURCE_FAILED';
  END IF;
END;
$patch_website_order$;

NOTIFY pgrst, 'reload schema';
COMMIT;
