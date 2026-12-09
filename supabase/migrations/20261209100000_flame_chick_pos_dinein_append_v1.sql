-- Append-only amendments for active unpaid Dine-in checks.
-- Existing order lines are never deleted or rewritten. Only the new lines are inserted.
-- This migration patches the existing service-role-only RPC in place.
BEGIN;

DO $preflight$
DECLARE
  v_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)');
BEGIN
  IF current_user<>'postgres' OR session_user<>'postgres' THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_REQUIRES_POSTGRES';
  END IF;
  IF v_oid IS NULL OR pg_catalog.to_regclass('public.orders') IS NULL
     OR pg_catalog.to_regclass('public.order_items') IS NULL
     OR pg_catalog.to_regclass('public.order_status_history') IS NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_DEPENDENCY_MISSING';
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
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_RPC_SECURITY_UNEXPECTED';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid='public.orders'::regclass AND attname='local_revision' AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid='public.orders'::regclass AND attname='catalog_publication_id' AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid='public.orders'::regclass AND attname='catalog_version' AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_ORDER_COLUMNS_INVALID';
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
  v_definition:=pg_catalog.pg_get_functiondef('public.flame_chick_sync_pos_order(jsonb)'::regprocedure);

  v_old:=$old$  v_fully_paid boolean:=false; v_next_status text;$old$;
  v_new:=$new$  v_fully_paid boolean:=false; v_next_status text;
  v_amendment_mode text:='replace'; v_base_server_revision bigint;
  v_full_order_subtotal numeric(12,2); v_full_order_total numeric(12,2);
  v_amendment_request_id uuid; v_appending boolean:=false;$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_DECLARATION_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$  v_items:=p_payload->'items'; v_delivery:=p_payload->'delivery';$old$;
  v_new:=$new$  v_items:=p_payload->'items'; v_delivery:=p_payload->'delivery';
  v_amendment_mode:=COALESCE(NULLIF(pg_catalog.lower(pg_catalog.btrim(p_payload->>'amendment_mode')),''),'replace');
  IF v_amendment_mode NOT IN ('replace','append') THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DINE_IN_APPEND_INVALID','message','The Dine-in amendment mode is invalid.'));
  END IF;
  IF v_amendment_mode='append' THEN
    BEGIN
      v_base_server_revision:=(p_payload->>'base_server_revision')::bigint;
      v_full_order_subtotal:=(p_payload->>'full_order_subtotal')::numeric;
      v_full_order_total:=(p_payload->>'full_order_total')::numeric;
      v_amendment_request_id:=(p_payload->>'amendment_request_id')::uuid;
    EXCEPTION WHEN OTHERS THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DINE_IN_APPEND_INVALID','message','The Dine-in amendment identity or full order total is invalid.'));
    END;
    IF v_fulfillment<>'dine_in' OR v_base_server_revision IS NULL OR v_base_server_revision<1
       OR v_revision<>v_base_server_revision+1 OR v_full_order_subtotal IS NULL OR v_full_order_total IS NULL
       OR v_full_order_subtotal<=0 OR v_full_order_total<>v_full_order_subtotal OR v_delivery_fee<>0
       OR v_amendment_request_id IS NULL OR pg_catalog.jsonb_typeof(p_payload->'full_order_subtotal') NOT IN ('number','string')
       OR pg_catalog.jsonb_typeof(p_payload->'full_order_total') NOT IN ('number','string') THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DINE_IN_APPEND_INVALID','message','Only a valid unpaid Dine-in check can receive a new item revision.'));
    END IF;
  ELSIF p_payload ?| ARRAY['base_server_revision','full_order_subtotal','full_order_total','amendment_request_id'] THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DINE_IN_APPEND_INVALID','message','Append-only fields are not valid on a normal POS order sync.'));
  END IF;$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_PARSE_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_new:=$new$    IF v_revision=v_existing.local_revision THEN
      IF v_existing.request_hash<>v_request_hash
         AND (p_payload->'payment' IS NULL OR v_amendment_mode='append') THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_ORDER_REVISION_CONFLICT','message','This revision was already used with different order details.'));
      END IF;
      -- A same-revision payment-only retry never rewrites items or order content.
      -- Its amount is checked against the locked Production balance below.
      v_order_id:=v_existing.id; v_order:=v_existing;
    ELSE
      v_order_id:=v_existing.id;
      IF v_amendment_mode='append' THEN
        IF v_existing.local_revision<>v_base_server_revision
           OR v_existing.fulfillment_type<>'dine_in'
           OR v_existing.status NOT IN ('new','accepted','preparing','ready','served')
           OR v_existing.payment_status<>'unpaid' OR v_existing.paid_amount<>0
           OR v_existing.discount_amount<>0 OR v_existing.delivery_fee<>0
           OR v_existing.table_reference IS DISTINCT FROM v_table_reference
           OR v_existing.table_label_snapshot IS DISTINCT FROM v_table_label
           OR v_existing.customer_name IS DISTINCT FROM v_customer_name
           OR v_existing.customer_phone IS DISTINCT FROM v_customer_phone
           OR v_existing.notes IS DISTINCT FROM v_notes
           OR v_existing.catalog_publication_id IS DISTINCT FROM NULLIF(p_payload->>'catalog_publication_id','')::uuid
           OR v_existing.catalog_version IS DISTINCT FROM NULLIF(p_payload->>'catalog_version','')::bigint
           OR v_full_order_subtotal IS DISTINCT FROM v_existing.subtotal+v_subtotal
           OR v_full_order_total IS DISTINCT FROM v_existing.total+v_total THEN
          RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DINE_IN_APPEND_CONFLICT','message','This table changed, moved forward, or received payment. Refresh the check before adding more items.'));
        END IF;
        v_appending:=true;
        UPDATE public.orders SET request_hash=v_request_hash,local_revision=v_revision,
          subtotal=v_full_order_subtotal,total=v_full_order_total,updated_at=v_now
        WHERE id=v_order_id;
      ELSE
        IF v_existing.status NOT IN ('new','needs_confirmation') OR v_existing.payment_status<>'unpaid' OR v_existing.paid_amount<>0 OR v_existing.fulfillment_type<>v_fulfillment THEN
          RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_ORDER_NO_LONGER_EDITABLE','message','This order has moved forward or payment was recorded; POS edits are no longer allowed.'));
        END IF;
        v_updated:=true;
        UPDATE public.orders SET request_hash=v_request_hash,local_revision=v_revision,customer_name=v_customer_name,
          customer_phone=v_customer_phone,notes=v_notes,payment_method_summary=v_payment_method,
          delivery_address=v_address,delivery_area_id=v_area_id,delivery_area_name_snapshot=v_area_name,delivery_other_locality_snapshot=v_other_locality,
          delivery_area_fee_snapshot=v_delivery_fee,delivery_selection_type=v_selection_type,delivery_instructions=v_instructions,
          subtotal=v_subtotal,discount_amount=0,delivery_fee=v_delivery_fee,total=v_total,
          catalog_publication_id=NULLIF(p_payload->>'catalog_publication_id','')::uuid,
          catalog_version=NULLIF(p_payload->>'catalog_version','')::bigint,
          table_reference=v_table_reference,table_label_snapshot=v_table_label,scheduled_for=v_scheduled_for,
          prepare_at=v_prepare_at,kitchen_timing=v_kitchen_timing,updated_at=v_now WHERE id=v_order_id;
        DELETE FROM public.order_item_modifiers WHERE order_id=v_order_id;
        DELETE FROM public.order_item_components WHERE order_id=v_order_id;
        DELETE FROM public.order_items WHERE order_id=v_order_id;
      END IF;
    END IF;
$new$;
  v_new:=$new$    IF v_revision=v_existing.local_revision THEN
      IF v_existing.request_hash<>v_request_hash THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_ORDER_REVISION_CONFLICT','message','This revision was already used with different order details.'));
      END IF;
      v_order_id:=v_existing.id; v_order:=v_existing;
    ELSE
      v_order_id:=v_existing.id;
      IF v_amendment_mode='append' THEN
        IF v_existing.local_revision<>v_base_server_revision
           OR v_existing.fulfillment_type<>'dine_in'
           OR v_existing.status NOT IN ('new','accepted','preparing','ready','served')
           OR v_existing.payment_status<>'unpaid' OR v_existing.paid_amount<>0
           OR v_existing.discount_amount<>0 OR v_existing.delivery_fee<>0
           OR v_existing.table_reference IS DISTINCT FROM v_table_reference
           OR v_existing.table_label_snapshot IS DISTINCT FROM v_table_label
           OR v_existing.customer_name IS DISTINCT FROM v_customer_name
           OR v_existing.customer_phone IS DISTINCT FROM v_customer_phone
           OR v_existing.notes IS DISTINCT FROM v_notes
           OR v_existing.catalog_publication_id IS DISTINCT FROM NULLIF(p_payload->>'catalog_publication_id','')::uuid
           OR v_existing.catalog_version IS DISTINCT FROM NULLIF(p_payload->>'catalog_version','')::bigint
           OR v_full_order_subtotal IS DISTINCT FROM v_existing.subtotal+v_subtotal
           OR v_full_order_total IS DISTINCT FROM v_existing.total+v_total THEN
          RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_DINE_IN_APPEND_CONFLICT','message','This table changed, moved forward, or received payment. Refresh the check before adding more items.'));
        END IF;
        v_appending:=true;
        UPDATE public.orders SET request_hash=v_request_hash,local_revision=v_revision,
          subtotal=v_full_order_subtotal,total=v_full_order_total,updated_at=v_now
        WHERE id=v_order_id;
      ELSE
        IF v_existing.status NOT IN ('new','needs_confirmation') OR v_existing.payment_status<>'unpaid' OR v_existing.paid_amount<>0 OR v_existing.fulfillment_type<>v_fulfillment THEN
          RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_ORDER_NO_LONGER_EDITABLE','message','This order has moved forward or payment was recorded; POS edits are no longer allowed.'));
        END IF;
        v_updated:=true;
        UPDATE public.orders SET request_hash=v_request_hash,local_revision=v_revision,customer_name=v_customer_name,
          customer_phone=v_customer_phone,notes=v_notes,payment_method_summary=v_payment_method,
          delivery_address=v_address,delivery_area_id=v_area_id,delivery_area_name_snapshot=v_area_name,delivery_other_locality_snapshot=v_other_locality,
          delivery_area_fee_snapshot=v_delivery_fee,delivery_selection_type=v_selection_type,delivery_instructions=v_instructions,
          subtotal=v_subtotal,discount_amount=0,delivery_fee=v_delivery_fee,total=v_total,
          catalog_publication_id=NULLIF(p_payload->>'catalog_publication_id','')::uuid,
          catalog_version=NULLIF(p_payload->>'catalog_version','')::bigint,
          table_reference=v_table_reference,table_label_snapshot=v_table_label,scheduled_for=v_scheduled_for,
          prepare_at=v_prepare_at,kitchen_timing=v_kitchen_timing,updated_at=v_now WHERE id=v_order_id;
        DELETE FROM public.order_item_modifiers WHERE order_id=v_order_id;
        DELETE FROM public.order_item_components WHERE order_id=v_order_id;
        DELETE FROM public.order_items WHERE order_id=v_order_id;
      END IF;
    END IF;
$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_REVISION_BRANCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$  IF v_updated OR v_existing.id IS NULL THEN
    FOR v_item IN SELECT value FROM pg_catalog.jsonb_array_elements(v_items) WITH ORDINALITY AS e(value,ordinality) ORDER BY ordinality LOOP$old$;
  v_new:=$new$  IF v_appending THEN
    SELECT COALESCE(pg_catalog.max(line_number),0) INTO v_ordinal
    FROM public.order_items WHERE order_id=v_order_id;
  END IF;

  IF v_updated OR v_existing.id IS NULL OR v_appending THEN
    FOR v_item IN SELECT value FROM pg_catalog.jsonb_array_elements(v_items) WITH ORDINALITY AS e(value,ordinality) ORDER BY ordinality LOOP$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_INSERT_LOOP_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$  IF v_updated OR v_existing.id IS NULL THEN
    IF v_fulfillment='delivery' THEN$old$;
  v_new:=$new$  IF (v_updated AND NOT v_appending) OR v_existing.id IS NULL THEN
    IF v_fulfillment='delivery' THEN$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_HISTORY_CONDITION_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$  END IF;

  v_payment:=p_payload->'payment';$old$;
  v_new:=$new$  END IF;

  IF v_appending THEN
    INSERT INTO public.order_status_history(restaurant_id,branch_id,order_id,from_status,to_status,action,actor_user_id,actor_type,actor_role,
      reason_code,reason,metadata,request_id,changed_at)
    VALUES(v_restaurant_id,v_branch_id,v_order_id,v_existing.status,v_existing.status,'pos_dine_in_items_added',
      v_actor_id,'staff',v_role,'POS_DINE_IN_ITEMS_ADDED','Additional items added to an open Dine-in check',
      pg_catalog.jsonb_build_object('local_order_id',v_local_order_id,'base_server_revision',v_base_server_revision,
        'local_revision',v_revision,'added_item_lines',pg_catalog.jsonb_array_length(v_items),
        'added_subtotal',v_subtotal,'new_subtotal',v_full_order_subtotal,'new_total',v_full_order_total),
      v_amendment_request_id,v_now);
  END IF;

  v_payment:=p_payload->'payment';$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_AUDIT_INSERTION_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$      IF v_order.status NOT IN ('new','needs_confirmation','served','delivered') OR v_order.payment_status NOT IN ('unpaid','partially_paid')
         OR (v_order.fulfillment_type='delivery' AND v_order.status<>'delivered') THEN$old$;
  v_new:=$new$      IF NOT (
           (v_order.fulfillment_type='dine_in' AND v_order.status IN ('new','accepted','preparing','ready','served'))
           OR (v_order.fulfillment_type='pickup' AND v_order.status IN ('new','needs_confirmation'))
           OR (v_order.fulfillment_type='delivery' AND v_order.status='delivered')
         ) OR v_order.payment_status NOT IN ('unpaid','partially_paid') THEN$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_PAYMENT_GUARD_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$OR v_existing_payment.received_by_user_id<>v_actor_id $old$;
  v_new:=$new$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_PAYMENT_ACTOR_GUARD_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old
  v_new:=$new$'ok',true,'already_processed',NOT v_updated AND NOT v_appending AND v_existing.id IS NOT NULL,$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_ACK_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  IF pg_catalog.strpos(v_definition,'v_appending boolean:=false')=0
     OR pg_catalog.strpos(v_definition,'pos_dine_in_items_added')=0
     OR pg_catalog.strpos(v_definition,'POS_DINE_IN_APPEND_CONFLICT')=0
     OR pg_catalog.strpos(v_definition,'full_order_subtotal')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_PATCH_NOT_COMPLETE';
  END IF;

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
  IF pg_catalog.strpos(v_definition,'v_appending boolean:=false')=0
     OR pg_catalog.strpos(v_definition,'pos_dine_in_items_added')=0
     OR pg_catalog.strpos(v_definition,'POS_DINE_IN_APPEND_CONFLICT')=0
     OR pg_catalog.strpos(v_definition,'full_order_subtotal')=0
     OR pg_catalog.strpos(v_definition,'v_full_order_subtotal=v_existing.subtotal+v_subtotal')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_VERIFICATION_FAILED';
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
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_RPC_SECURITY_INVALID';
  END IF;
END;
$verify$;

COMMIT;
ok',true,'already_processed',NOT v_updated AND v_existing.id IS NOT NULL,$old$;
  v_new:=$new$'ok',true,'already_processed',NOT v_updated AND NOT v_appending AND v_existing.id IS NOT NULL,$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_ACK_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  IF pg_catalog.strpos(v_definition,'v_appending boolean:=false')=0
     OR pg_catalog.strpos(v_definition,'pos_dine_in_items_added')=0
     OR pg_catalog.strpos(v_definition,'POS_DINE_IN_APPEND_CONFLICT')=0
     OR pg_catalog.strpos(v_definition,'full_order_subtotal')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_PATCH_NOT_COMPLETE';
  END IF;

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
  IF pg_catalog.strpos(v_definition,'v_appending boolean:=false')=0
     OR pg_catalog.strpos(v_definition,'pos_dine_in_items_added')=0
     OR pg_catalog.strpos(v_definition,'POS_DINE_IN_APPEND_CONFLICT')=0
     OR pg_catalog.strpos(v_definition,'full_order_subtotal')=0
     OR pg_catalog.strpos(v_definition,'v_full_order_subtotal=v_existing.subtotal+v_subtotal')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_VERIFICATION_FAILED';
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
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_APPEND_RPC_SECURITY_INVALID';
  END IF;
END;
$verify$;

COMMIT;
