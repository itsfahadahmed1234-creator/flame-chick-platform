-- Allow Website Takeaway orders to be handed over and paid from the
-- existing staff payment collection flow once the order is Ready.
--
-- Delivery remains payable only after Delivered. Pickup remains payable only
-- while Ready. A full payment completes either order; a partial pickup payment
-- leaves the order Ready for the remaining balance.
BEGIN;

DO $patch_payment$
DECLARE
  v_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_collect_order_payment(jsonb)');
  v_definition text;
  v_old_state text := $old_state$
  IF v_order.fulfillment_type<>'delivery' OR v_order.status<>'delivered' THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','PAYMENT_ORDER_STATE_INVALID','message','Payment collection is available only after a delivery is marked Delivered.'));
  END IF;
$old_state$;
  v_new_state text := $new_state$
  IF NOT (
    (v_order.fulfillment_type='delivery' AND v_order.status='delivered')
    OR (v_order.fulfillment_type='pickup' AND v_order.status='ready')
  ) THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','PAYMENT_ORDER_STATE_INVALID','message','Delivery payment is available after Delivered; Takeaway payment is available after Ready.'));
  END IF;
$new_state$;
  v_old_status text := $old_status$status=CASE WHEN v_complete THEN 'completed' ELSE 'delivered' END,$old_status$;
  v_new_status text := $new_status$status=CASE WHEN v_complete THEN 'completed' WHEN v_order.fulfillment_type='pickup' THEN 'ready' ELSE 'delivered' END,$new_status$;
  v_old_where text := $old_where$WHERE id=v_order.id AND status='delivered';$old_where$;
  v_new_where text := $new_where$WHERE id=v_order.id AND status=v_order.status;$new_where$;
  v_old_history text := $old_history$
    v_order.restaurant_id,v_order.branch_id,v_order.id,'delivered',
    CASE WHEN v_complete THEN 'completed' ELSE 'delivered' END,
$old_history$;
  v_new_history text := $new_history$
    v_order.restaurant_id,v_order.branch_id,v_order.id,v_order.status,
    CASE WHEN v_complete THEN 'completed' ELSE v_order.status END,
$new_history$;
  v_old_replay text := $old_replay$
      'payment_method_summary',v_order.payment_method_summary,
      'completed',v_order.status='completed'
$old_replay$;
  v_new_replay text := $new_replay$
      'payment_method_summary',v_order.payment_method_summary,
      'fulfillment_type',v_order.fulfillment_type,
      'completed',v_order.status='completed'
$new_replay$;
  v_old_result text := $old_result$
    'amount',v_amount,'payment_method',v_method,
    'order_status',CASE WHEN v_complete THEN 'completed' ELSE 'delivered' END,
$old_result$;
  v_new_result text := $new_result$
    'amount',v_amount,'payment_method',v_method,
    'fulfillment_type',v_order.fulfillment_type,
    'order_status',CASE WHEN v_complete THEN 'completed' WHEN v_order.fulfillment_type='pickup' THEN 'ready' ELSE 'delivered' END,
$new_result$;
BEGIN
  IF current_user<>'postgres' OR session_user<>'postgres' THEN
    RAISE EXCEPTION 'FLAME_CHICK_TAKEAWAY_PAYMENT_REQUIRES_POSTGRES';
  END IF;
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_PAYMENT_COLLECTION_RPC_MISSING';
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
    RAISE EXCEPTION 'FLAME_CHICK_PAYMENT_COLLECTION_SECURITY_UNEXPECTED';
  END IF;

  SELECT pg_catalog.pg_get_functiondef(v_oid) INTO v_definition;
  IF pg_catalog.strpos(v_definition,v_old_state)=0
     OR pg_catalog.strpos(v_definition,v_old_status)=0
     OR pg_catalog.strpos(v_definition,v_old_where)=0
     OR pg_catalog.strpos(v_definition,v_old_history)=0
     OR pg_catalog.strpos(v_definition,v_old_replay)=0
     OR pg_catalog.strpos(v_definition,v_old_result)=0
     OR pg_catalog.strpos(v_definition,'fulfillment_type',pg_catalog.strpos(v_definition,'RETURN pg_catalog.jsonb_build_object('))>0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_TAKEAWAY_PAYMENT_SOURCE_DRIFTED';
  END IF;

  IF (pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old_state,'')))/pg_catalog.length(v_old_state)<>1
     OR (pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old_status,'')))/pg_catalog.length(v_old_status)<>1
     OR (pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old_where,'')))/pg_catalog.length(v_old_where)<>1
     OR (pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old_history,'')))/pg_catalog.length(v_old_history)<>1
     OR (pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old_replay,'')))/pg_catalog.length(v_old_replay)<>1
     OR (pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old_result,'')))/pg_catalog.length(v_old_result)<>1 THEN
    RAISE EXCEPTION 'FLAME_CHICK_TAKEAWAY_PAYMENT_PATCH_NOT_UNIQUE';
  END IF;

  v_definition:=pg_catalog.replace(v_definition,v_old_state,v_new_state);
  v_definition:=pg_catalog.replace(v_definition,v_old_status,v_new_status);
  v_definition:=pg_catalog.replace(v_definition,v_old_where,v_new_where);
  v_definition:=pg_catalog.replace(v_definition,v_old_history,v_new_history);
  v_definition:=pg_catalog.replace(v_definition,v_old_replay,v_new_replay);
  v_definition:=pg_catalog.replace(v_definition,v_old_result,v_new_result);
  EXECUTE v_definition;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    WHERE p.oid=pg_catalog.to_regprocedure('public.flame_chick_collect_order_payment(jsonb)')
      AND p.prosecdef
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND p.proconfig @> ARRAY['search_path=""']
      AND pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('public',p.oid,'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_TAKEAWAY_PAYMENT_POSTFLIGHT_SECURITY_FAILED';
  END IF;

  SELECT pg_catalog.pg_get_functiondef(
    'public.flame_chick_collect_order_payment(jsonb)'::regprocedure
  ) INTO v_definition;
  IF pg_catalog.strpos(v_definition,'v_order.fulfillment_type=''pickup'' AND v_order.status=''ready''')=0
     OR pg_catalog.strpos(v_definition,'WHEN v_order.fulfillment_type=''pickup'' THEN ''ready''')=0
     OR pg_catalog.strpos(v_definition,'''fulfillment_type'',v_order.fulfillment_type')=0
     OR pg_catalog.strpos(v_definition,'WHERE id=v_order.id AND status=v_order.status')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_TAKEAWAY_PAYMENT_POSTFLIGHT_SOURCE_FAILED';
  END IF;
END;
$patch_payment$;

COMMENT ON FUNCTION public.flame_chick_collect_order_payment(jsonb) IS
  'Service-only idempotent payment collection: Delivery orders after Delivered and Pickup/Takeaway orders after Ready. Full payment completes the order; partial collection preserves its eligible fulfillment status.';

NOTIFY pgrst, 'reload schema';
COMMIT;
