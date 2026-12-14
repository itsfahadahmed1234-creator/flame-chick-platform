-- POS operation acknowledgement correlation V1.
-- Forward-only patch: bind Dine-in append retry acknowledgements to the
-- append UUID recorded in order_status_history, and return request identity
-- for append/payment and Delivery collection responses.
-- This changes no table schema, direct DML grants, order lifecycle or role policy.
BEGIN;

DO $preflight$
DECLARE
  v_sync_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)');
  v_delivery_payment_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_collect_order_payment(jsonb)');
  v_sync_definition text;
  v_delivery_definition text;
BEGIN
  IF current_user<>'postgres' OR session_user<>'postgres' THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ACK_CORRELATION_REQUIRES_POSTGRES';
  END IF;
  IF v_sync_oid IS NULL OR v_delivery_payment_oid IS NULL
     OR pg_catalog.to_regclass('public.order_status_history') IS NULL
     OR pg_catalog.to_regclass('public.payments') IS NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ACK_CORRELATION_DEPENDENCY_MISSING';
  END IF;

  SELECT pg_catalog.pg_get_functiondef(v_sync_oid) INTO v_sync_definition;
  SELECT pg_catalog.pg_get_functiondef(v_delivery_payment_oid) INTO v_delivery_definition;

  IF pg_catalog.strpos(v_sync_definition,'v_amendment_mode text')=0
     OR pg_catalog.strpos(v_sync_definition,'v_amendment_request_id uuid')=0
     OR pg_catalog.strpos(v_sync_definition,'pos_dine_in_items_added')=0
     OR pg_catalog.strpos(v_sync_definition,'NOT v_appending AND v_existing.id IS NOT NULL')=0
     OR pg_catalog.strpos(v_delivery_definition,'v_existing public.payments%ROWTYPE')=0
     OR pg_catalog.strpos(v_delivery_definition,'v_request_id')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ACK_CORRELATION_SOURCE_VERSION_UNEXPECTED';
  END IF;

  IF pg_catalog.strpos(v_sync_definition,'POS_DINE_IN_APPEND_REQUEST_MISMATCH')>0
     OR pg_catalog.strpos(v_sync_definition,'''amendment_request_id'',CASE WHEN v_amendment_mode=''append'' THEN v_amendment_request_id ELSE NULL END')>0
     OR pg_catalog.strpos(v_delivery_definition,'''request_id'',v_request_id')>0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ACK_CORRELATION_ALREADY_APPLIED';
  END IF;
END;
$preflight$;

DO $patch_pos_sync$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
  v_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)');
BEGIN
  v_definition:=pg_catalog.pg_get_functiondef(v_oid);

  -- A retry at the already-used revision is only an exact append replay when
  -- the same append UUID is present in the audit row for that exact revision.
  v_old:=$old$    IF v_revision=v_existing.local_revision THEN
      IF v_existing.request_hash<>v_request_hash THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_ORDER_REVISION_CONFLICT','message','This revision was already used with different order details.'));
      END IF;
      v_order_id:=v_existing.id; v_order:=v_existing;$old$;
  v_new:=$new$    IF v_revision=v_existing.local_revision THEN
      IF v_existing.request_hash<>v_request_hash THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object('code','POS_ORDER_REVISION_CONFLICT','message','This revision was already used with different order details.'));
      END IF;
      IF v_amendment_mode='append' AND NOT EXISTS (
        SELECT 1
        FROM public.order_status_history h
        WHERE h.restaurant_id=v_restaurant_id
          AND h.branch_id=v_branch_id
          AND h.order_id=v_existing.id
          AND h.action='pos_dine_in_items_added'
          AND h.request_id=v_amendment_request_id
          AND h.metadata->>'local_revision'=v_revision::text
          AND h.metadata->>'base_server_revision'=v_base_server_revision::text
      ) THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','POS_DINE_IN_APPEND_REQUEST_MISMATCH',
          'message','This Dine-in revision was already used by a different append request. Keep the saved request ID and ask a Manager to review it.'
        ));
      END IF;
      v_order_id:=v_existing.id; v_order:=v_existing;$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_APPEND_REPLAY_GUARD_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  -- Return the immutable append identity and, when included, all payment
  -- acknowledgement fields from the RPC's verified payment ledger result.
  v_old:=$ack_old$'currency_code',v_order.currency_code$ack_old$;
  v_new:=$ack_new$'currency_code',v_order.currency_code,
    'amendment_request_id',CASE WHEN v_amendment_mode='append' THEN v_amendment_request_id ELSE NULL END,
    'request_id',v_payment_request,'amount',v_payment_amount,'payment_method',v_queued_payment_method$ack_new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_SYNC_ACK_RESPONSE_PATCH_MISMATCH count=% nearby=%',
      v_count,
      pg_catalog.substr(v_definition,GREATEST(pg_catalog.strpos(v_definition,'currency_code')-80,1),360);
  END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  IF pg_catalog.strpos(v_definition,'POS_DINE_IN_APPEND_REQUEST_MISMATCH')=0
     OR pg_catalog.strpos(v_definition,'''amendment_request_id'',CASE WHEN v_amendment_mode=''append'' THEN v_amendment_request_id ELSE NULL END')=0
     OR pg_catalog.strpos(v_definition,'''request_id'',v_payment_request')=0
     OR pg_catalog.strpos(v_definition,'''amount'',v_payment_amount')=0
     OR pg_catalog.strpos(v_definition,'''payment_method'',v_queued_payment_method')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_SYNC_ACK_PATCH_NOT_COMPLETE';
  END IF;

  EXECUTE v_definition;
END;
$patch_pos_sync$;

DO $patch_delivery_collection$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
  v_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_collect_order_payment(jsonb)');
BEGIN
  v_definition:=pg_catalog.pg_get_functiondef(v_oid);

  -- Include the canonical order and request UUIDs both on first success and on
  -- the idempotent replay path. The payment row remains the source of proof.
  v_old:=$old$    RETURN pg_catalog.jsonb_build_object(
      'ok',true,'already_processed',true,'payment_id',v_existing.id,
      'amount',v_existing.amount,'payment_method',v_existing.payment_method,
      'order_status',v_order.status,'payment_status',v_order.payment_status,
      'paid_amount',v_order.paid_amount,'balance_due',v_order.balance_due,
      'payment_method_summary',v_order.payment_method_summary,
      'completed',v_order.status='completed'
    );$old$;
  v_new:=$new$    RETURN pg_catalog.jsonb_build_object(
      'ok',true,'already_processed',true,'order_id',v_order.id,'request_id',v_request_id,
      'payment_id',v_existing.id,
      'amount',v_existing.amount,'payment_method',v_existing.payment_method,
      'order_status',v_order.status,'payment_status',v_order.payment_status,
      'paid_amount',v_order.paid_amount,'balance_due',v_order.balance_due,
      'payment_method_summary',v_order.payment_method_summary,
      'completed',v_order.status='completed'
    );$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DELIVERY_PAYMENT_REPLAY_ACK_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$  RETURN pg_catalog.jsonb_build_object(
    'ok',true,'already_processed',false,'payment_id',v_payment_id,
    'amount',v_amount,'payment_method',v_method,
    'order_status',CASE WHEN v_complete THEN 'completed' ELSE 'delivered' END,
    'payment_status',CASE WHEN v_complete THEN 'paid' ELSE 'partially_paid' END,
    'paid_amount',v_next_paid,'balance_due',v_next_balance,
    'payment_method_summary',v_method_summary,'completed',v_complete,
    'collected_at',v_now
  );$old$;
  v_new:=$new$  RETURN pg_catalog.jsonb_build_object(
    'ok',true,'already_processed',false,'order_id',v_order.id,'request_id',v_request_id,
    'payment_id',v_payment_id,
    'amount',v_amount,'payment_method',v_method,
    'order_status',CASE WHEN v_complete THEN 'completed' ELSE 'delivered' END,
    'payment_status',CASE WHEN v_complete THEN 'paid' ELSE 'partially_paid' END,
    'paid_amount',v_next_paid,'balance_due',v_next_balance,
    'payment_method_summary',v_method_summary,'completed',v_complete,
    'collected_at',v_now
  );$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DELIVERY_PAYMENT_SUCCESS_ACK_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  IF pg_catalog.strpos(v_definition,'''order_id'',v_order.id')=0
     OR pg_catalog.strpos(v_definition,'''request_id'',v_request_id')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_DELIVERY_PAYMENT_ACK_PATCH_NOT_COMPLETE';
  END IF;

  EXECUTE v_definition;
END;
$patch_delivery_collection$;

NOTIFY pgrst, 'reload schema';

DO $verify$
DECLARE
  v_sync_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)');
  v_delivery_payment_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_collect_order_payment(jsonb)');
  v_sync_definition text;
  v_delivery_definition text;
BEGIN
  SELECT pg_catalog.pg_get_functiondef(v_sync_oid) INTO v_sync_definition;
  SELECT pg_catalog.pg_get_functiondef(v_delivery_payment_oid) INTO v_delivery_definition;

  IF pg_catalog.strpos(v_sync_definition,'POS_DINE_IN_APPEND_REQUEST_MISMATCH')=0
     OR pg_catalog.strpos(v_sync_definition,'''amendment_request_id'',CASE WHEN v_amendment_mode=''append'' THEN v_amendment_request_id ELSE NULL END')=0
     OR pg_catalog.strpos(v_sync_definition,'''request_id'',v_payment_request')=0
     OR pg_catalog.strpos(v_sync_definition,'''amount'',v_payment_amount')=0
     OR pg_catalog.strpos(v_sync_definition,'''payment_method'',v_queued_payment_method')=0
     OR pg_catalog.strpos(v_delivery_definition,'''order_id'',v_order.id')=0
     OR pg_catalog.strpos(v_delivery_definition,'''request_id'',v_request_id')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ACK_CORRELATION_VERIFICATION_FAILED';
  END IF;

  IF NOT EXISTS(
       SELECT 1 FROM pg_catalog.pg_proc p
       WHERE p.oid=v_sync_oid AND p.prosecdef
         AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
         AND p.proconfig @> ARRAY['search_path=""']
     )
     OR NOT pg_catalog.has_function_privilege('service_role',v_sync_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon',v_sync_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated',v_sync_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('public',v_sync_oid,'EXECUTE')
     OR NOT EXISTS(
       SELECT 1 FROM pg_catalog.pg_proc p
       WHERE p.oid=v_delivery_payment_oid AND p.prosecdef
         AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
         AND p.proconfig @> ARRAY['search_path=""']
     )
     OR NOT pg_catalog.has_function_privilege('service_role',v_delivery_payment_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon',v_delivery_payment_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated',v_delivery_payment_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('public',v_delivery_payment_oid,'EXECUTE') THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ACK_CORRELATION_SECURITY_INVALID';
  END IF;
END;
$verify$;

COMMIT;
currency_code',v_order.currency_code,'created_at',v_order.created_at,'payment_id',v_payment_id);$old$;
  v_new:=$new
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_SYNC_ACK_RESPONSE_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  IF pg_catalog.strpos(v_definition,'POS_DINE_IN_APPEND_REQUEST_MISMATCH')=0
     OR pg_catalog.strpos(v_definition,'''amendment_request_id'',CASE WHEN v_amendment_mode=''append'' THEN v_amendment_request_id ELSE NULL END')=0
     OR pg_catalog.strpos(v_definition,'''request_id'',v_payment_request')=0
     OR pg_catalog.strpos(v_definition,'''amount'',v_payment_amount')=0
     OR pg_catalog.strpos(v_definition,'''payment_method'',v_queued_payment_method')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_SYNC_ACK_PATCH_NOT_COMPLETE';
  END IF;

  EXECUTE v_definition;
END;
$patch_pos_sync$;

DO $patch_delivery_collection$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
  v_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_collect_order_payment(jsonb)');
BEGIN
  v_definition:=pg_catalog.pg_get_functiondef(v_oid);

  -- Include the canonical order and request UUIDs both on first success and on
  -- the idempotent replay path. The payment row remains the source of proof.
  v_old:=$old$    RETURN pg_catalog.jsonb_build_object(
      'ok',true,'already_processed',true,'payment_id',v_existing.id,
      'amount',v_existing.amount,'payment_method',v_existing.payment_method,
      'order_status',v_order.status,'payment_status',v_order.payment_status,
      'paid_amount',v_order.paid_amount,'balance_due',v_order.balance_due,
      'payment_method_summary',v_order.payment_method_summary,
      'completed',v_order.status='completed'
    );$old$;
  v_new:=$new$    RETURN pg_catalog.jsonb_build_object(
      'ok',true,'already_processed',true,'order_id',v_order.id,'request_id',v_request_id,
      'payment_id',v_existing.id,
      'amount',v_existing.amount,'payment_method',v_existing.payment_method,
      'order_status',v_order.status,'payment_status',v_order.payment_status,
      'paid_amount',v_order.paid_amount,'balance_due',v_order.balance_due,
      'payment_method_summary',v_order.payment_method_summary,
      'completed',v_order.status='completed'
    );$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DELIVERY_PAYMENT_REPLAY_ACK_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$  RETURN pg_catalog.jsonb_build_object(
    'ok',true,'already_processed',false,'payment_id',v_payment_id,
    'amount',v_amount,'payment_method',v_method,
    'order_status',CASE WHEN v_complete THEN 'completed' ELSE 'delivered' END,
    'payment_status',CASE WHEN v_complete THEN 'paid' ELSE 'partially_paid' END,
    'paid_amount',v_next_paid,'balance_due',v_next_balance,
    'payment_method_summary',v_method_summary,'completed',v_complete,
    'collected_at',v_now
  );$old$;
  v_new:=$new$  RETURN pg_catalog.jsonb_build_object(
    'ok',true,'already_processed',false,'order_id',v_order.id,'request_id',v_request_id,
    'payment_id',v_payment_id,
    'amount',v_amount,'payment_method',v_method,
    'order_status',CASE WHEN v_complete THEN 'completed' ELSE 'delivered' END,
    'payment_status',CASE WHEN v_complete THEN 'paid' ELSE 'partially_paid' END,
    'paid_amount',v_next_paid,'balance_due',v_next_balance,
    'payment_method_summary',v_method_summary,'completed',v_complete,
    'collected_at',v_now
  );$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DELIVERY_PAYMENT_SUCCESS_ACK_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  IF pg_catalog.strpos(v_definition,'''order_id'',v_order.id')=0
     OR pg_catalog.strpos(v_definition,'''request_id'',v_request_id')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_DELIVERY_PAYMENT_ACK_PATCH_NOT_COMPLETE';
  END IF;

  EXECUTE v_definition;
END;
$patch_delivery_collection$;

NOTIFY pgrst, 'reload schema';

DO $verify$
DECLARE
  v_sync_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)');
  v_delivery_payment_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_collect_order_payment(jsonb)');
  v_sync_definition text;
  v_delivery_definition text;
BEGIN
  SELECT pg_catalog.pg_get_functiondef(v_sync_oid) INTO v_sync_definition;
  SELECT pg_catalog.pg_get_functiondef(v_delivery_payment_oid) INTO v_delivery_definition;

  IF pg_catalog.strpos(v_sync_definition,'POS_DINE_IN_APPEND_REQUEST_MISMATCH')=0
     OR pg_catalog.strpos(v_sync_definition,'''amendment_request_id'',CASE WHEN v_amendment_mode=''append'' THEN v_amendment_request_id ELSE NULL END')=0
     OR pg_catalog.strpos(v_sync_definition,'''request_id'',v_payment_request')=0
     OR pg_catalog.strpos(v_sync_definition,'''amount'',v_payment_amount')=0
     OR pg_catalog.strpos(v_sync_definition,'''payment_method'',v_queued_payment_method')=0
     OR pg_catalog.strpos(v_delivery_definition,'''order_id'',v_order.id')=0
     OR pg_catalog.strpos(v_delivery_definition,'''request_id'',v_request_id')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ACK_CORRELATION_VERIFICATION_FAILED';
  END IF;

  IF NOT EXISTS(
       SELECT 1 FROM pg_catalog.pg_proc p
       WHERE p.oid=v_sync_oid AND p.prosecdef
         AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
         AND p.proconfig @> ARRAY['search_path=""']
     )
     OR NOT pg_catalog.has_function_privilege('service_role',v_sync_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon',v_sync_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated',v_sync_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('public',v_sync_oid,'EXECUTE')
     OR NOT EXISTS(
       SELECT 1 FROM pg_catalog.pg_proc p
       WHERE p.oid=v_delivery_payment_oid AND p.prosecdef
         AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
         AND p.proconfig @> ARRAY['search_path=""']
     )
     OR NOT pg_catalog.has_function_privilege('service_role',v_delivery_payment_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon',v_delivery_payment_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated',v_delivery_payment_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('public',v_delivery_payment_oid,'EXECUTE') THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ACK_CORRELATION_SECURITY_INVALID';
  END IF;
END;
$verify$;

COMMIT;
currency_code',v_order.currency_code,'created_at',v_order.created_at,'payment_id',v_payment_id,
    'amendment_request_id',CASE WHEN v_amendment_mode='append' THEN v_amendment_request_id ELSE NULL END,
    'request_id',v_payment_request,'amount',v_payment_amount,'payment_method',v_queued_payment_method);$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_POS_SYNC_ACK_RESPONSE_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  IF pg_catalog.strpos(v_definition,'POS_DINE_IN_APPEND_REQUEST_MISMATCH')=0
     OR pg_catalog.strpos(v_definition,'''amendment_request_id'',CASE WHEN v_amendment_mode=''append'' THEN v_amendment_request_id ELSE NULL END')=0
     OR pg_catalog.strpos(v_definition,'''request_id'',v_payment_request')=0
     OR pg_catalog.strpos(v_definition,'''amount'',v_payment_amount')=0
     OR pg_catalog.strpos(v_definition,'''payment_method'',v_queued_payment_method')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_SYNC_ACK_PATCH_NOT_COMPLETE';
  END IF;

  EXECUTE v_definition;
END;
$patch_pos_sync$;

DO $patch_delivery_collection$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
  v_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_collect_order_payment(jsonb)');
BEGIN
  v_definition:=pg_catalog.pg_get_functiondef(v_oid);

  -- Include the canonical order and request UUIDs both on first success and on
  -- the idempotent replay path. The payment row remains the source of proof.
  v_old:=$old$    RETURN pg_catalog.jsonb_build_object(
      'ok',true,'already_processed',true,'payment_id',v_existing.id,
      'amount',v_existing.amount,'payment_method',v_existing.payment_method,
      'order_status',v_order.status,'payment_status',v_order.payment_status,
      'paid_amount',v_order.paid_amount,'balance_due',v_order.balance_due,
      'payment_method_summary',v_order.payment_method_summary,
      'completed',v_order.status='completed'
    );$old$;
  v_new:=$new$    RETURN pg_catalog.jsonb_build_object(
      'ok',true,'already_processed',true,'order_id',v_order.id,'request_id',v_request_id,
      'payment_id',v_existing.id,
      'amount',v_existing.amount,'payment_method',v_existing.payment_method,
      'order_status',v_order.status,'payment_status',v_order.payment_status,
      'paid_amount',v_order.paid_amount,'balance_due',v_order.balance_due,
      'payment_method_summary',v_order.payment_method_summary,
      'completed',v_order.status='completed'
    );$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DELIVERY_PAYMENT_REPLAY_ACK_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  v_old:=$old$  RETURN pg_catalog.jsonb_build_object(
    'ok',true,'already_processed',false,'payment_id',v_payment_id,
    'amount',v_amount,'payment_method',v_method,
    'order_status',CASE WHEN v_complete THEN 'completed' ELSE 'delivered' END,
    'payment_status',CASE WHEN v_complete THEN 'paid' ELSE 'partially_paid' END,
    'paid_amount',v_next_paid,'balance_due',v_next_balance,
    'payment_method_summary',v_method_summary,'completed',v_complete,
    'collected_at',v_now
  );$old$;
  v_new:=$new$  RETURN pg_catalog.jsonb_build_object(
    'ok',true,'already_processed',false,'order_id',v_order.id,'request_id',v_request_id,
    'payment_id',v_payment_id,
    'amount',v_amount,'payment_method',v_method,
    'order_status',CASE WHEN v_complete THEN 'completed' ELSE 'delivered' END,
    'payment_status',CASE WHEN v_complete THEN 'paid' ELSE 'partially_paid' END,
    'paid_amount',v_next_paid,'balance_due',v_next_balance,
    'payment_method_summary',v_method_summary,'completed',v_complete,
    'collected_at',v_now
  );$new$;
  v_count:=(pg_catalog.length(v_definition)-pg_catalog.length(pg_catalog.replace(v_definition,v_old,''))) / pg_catalog.length(v_old);
  IF v_count<>1 THEN RAISE EXCEPTION 'FLAME_CHICK_DELIVERY_PAYMENT_SUCCESS_ACK_PATCH_MISMATCH'; END IF;
  v_definition:=pg_catalog.replace(v_definition,v_old,v_new);

  IF pg_catalog.strpos(v_definition,'''order_id'',v_order.id')=0
     OR pg_catalog.strpos(v_definition,'''request_id'',v_request_id')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_DELIVERY_PAYMENT_ACK_PATCH_NOT_COMPLETE';
  END IF;

  EXECUTE v_definition;
END;
$patch_delivery_collection$;

NOTIFY pgrst, 'reload schema';

DO $verify$
DECLARE
  v_sync_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)');
  v_delivery_payment_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_collect_order_payment(jsonb)');
  v_sync_definition text;
  v_delivery_definition text;
BEGIN
  SELECT pg_catalog.pg_get_functiondef(v_sync_oid) INTO v_sync_definition;
  SELECT pg_catalog.pg_get_functiondef(v_delivery_payment_oid) INTO v_delivery_definition;

  IF pg_catalog.strpos(v_sync_definition,'POS_DINE_IN_APPEND_REQUEST_MISMATCH')=0
     OR pg_catalog.strpos(v_sync_definition,'''amendment_request_id'',CASE WHEN v_amendment_mode=''append'' THEN v_amendment_request_id ELSE NULL END')=0
     OR pg_catalog.strpos(v_sync_definition,'''request_id'',v_payment_request')=0
     OR pg_catalog.strpos(v_sync_definition,'''amount'',v_payment_amount')=0
     OR pg_catalog.strpos(v_sync_definition,'''payment_method'',v_queued_payment_method')=0
     OR pg_catalog.strpos(v_delivery_definition,'''order_id'',v_order.id')=0
     OR pg_catalog.strpos(v_delivery_definition,'''request_id'',v_request_id')=0 THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ACK_CORRELATION_VERIFICATION_FAILED';
  END IF;

  IF NOT EXISTS(
       SELECT 1 FROM pg_catalog.pg_proc p
       WHERE p.oid=v_sync_oid AND p.prosecdef
         AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
         AND p.proconfig @> ARRAY['search_path=""']
     )
     OR NOT pg_catalog.has_function_privilege('service_role',v_sync_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon',v_sync_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated',v_sync_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('public',v_sync_oid,'EXECUTE')
     OR NOT EXISTS(
       SELECT 1 FROM pg_catalog.pg_proc p
       WHERE p.oid=v_delivery_payment_oid AND p.prosecdef
         AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
         AND p.proconfig @> ARRAY['search_path=""']
     )
     OR NOT pg_catalog.has_function_privilege('service_role',v_delivery_payment_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon',v_delivery_payment_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated',v_delivery_payment_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('public',v_delivery_payment_oid,'EXECUTE') THEN
    RAISE EXCEPTION 'FLAME_CHICK_POS_ACK_CORRELATION_SECURITY_INVALID';
  END IF;
END;
$verify$;

COMMIT;
