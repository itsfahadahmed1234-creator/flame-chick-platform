-- Dine-in full-balance settlement without resubmitting immutable order content.
-- The authenticated POS Order API supplies actor and branch context; this
-- service_role-only transaction verifies that context again under a row lock.
BEGIN;

DO $preflight$
BEGIN
  IF current_user<>'postgres' OR session_user<>'postgres' THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_PAYMENT_REQUIRES_POSTGRES';
  END IF;
  IF pg_catalog.to_regclass('public.orders') IS NULL
     OR pg_catalog.to_regclass('public.payments') IS NULL
     OR pg_catalog.to_regclass('public.order_status_history') IS NULL
     OR pg_catalog.to_regprocedure('app_private.flame_chick_delivery_staff_role(uuid,uuid,uuid)') IS NULL
     OR pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)') IS NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_PAYMENT_DEPENDENCY_MISSING';
  END IF;
  IF pg_catalog.to_regprocedure('public.flame_chick_collect_dinein_payment(jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_PAYMENT_RPC_ALREADY_EXISTS';
  END IF;
END;
$preflight$;

CREATE FUNCTION public.flame_chick_collect_dinein_payment(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $function$
DECLARE
  v_restaurant_id uuid;
  v_branch_id uuid;
  v_actor_id uuid;
  v_order_id uuid;
  v_local_order_id text;
  v_local_revision bigint;
  v_request_id uuid;
  v_amount_input numeric;
  v_amount numeric(12,2);
  v_method text;
  v_role text;
  v_order public.orders%ROWTYPE;
  v_existing_payment public.payments%ROWTYPE;
  v_payment_id uuid;
  v_now timestamptz;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload)<>'object' THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DINEIN_PAYMENT_REQUEST_INVALID','message','A Dine-in payment request is required.'));
  END IF;

  IF COALESCE(p_payload->>'restaurant_id','') !~*
       '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     OR COALESCE(p_payload->>'branch_id','') !~*
       '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     OR COALESCE(p_payload->>'actor_user_id','') !~*
       '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     OR COALESCE(p_payload->>'order_id','') !~*
       '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     OR COALESCE(p_payload->>'local_order_id','') !~*
       '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     OR COALESCE(p_payload->>'request_id','') !~*
       '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DINEIN_PAYMENT_IDENTIFIERS_INVALID','message','Restaurant, branch, order, local order, staff and payment request identifiers must be valid UUIDs.'));
  END IF;

  IF pg_catalog.jsonb_typeof(p_payload->'local_revision') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(p_payload->'amount') IS DISTINCT FROM 'number' THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DINEIN_PAYMENT_REQUEST_INVALID','message','A numeric order revision and payment amount are required.'));
  END IF;

  BEGIN
    v_restaurant_id:=(p_payload->>'restaurant_id')::uuid;
    v_branch_id:=(p_payload->>'branch_id')::uuid;
    v_actor_id:=(p_payload->>'actor_user_id')::uuid;
    v_order_id:=(p_payload->>'order_id')::uuid;
    v_local_order_id:=pg_catalog.btrim(p_payload->>'local_order_id');
    v_local_revision:=(p_payload->>'local_revision')::bigint;
    v_request_id:=(p_payload->>'request_id')::uuid;
    v_amount_input:=(p_payload->>'amount')::numeric;
    v_amount:=v_amount_input;
  EXCEPTION WHEN OTHERS THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DINEIN_PAYMENT_REQUEST_INVALID','message','The Dine-in payment request contains an invalid value.'));
  END;

  IF v_local_revision IS NULL OR v_local_revision<1 OR v_local_revision>9007199254740991
     OR v_amount IS NULL OR v_amount<=0 OR v_amount<>pg_catalog.round(v_amount,2)
     OR v_amount>9999999999.99 THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DINEIN_PAYMENT_REQUEST_INVALID','message','The Dine-in revision or payment amount is outside the supported range.'));
  END IF;

  v_method:=pg_catalog.lower(pg_catalog.btrim(COALESCE(p_payload->>'payment_method','')));
  IF v_method NOT IN ('cash','card','bank','wallet','other') THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DINEIN_PAYMENT_METHOD_INVALID','message','Choose cash, card, bank, wallet or other.'));
  END IF;

  -- Lock the exact Production order before examining its payment state. The
  -- immutable UUID, local POS UUID, branch and restaurant must all match.
  SELECT o.* INTO v_order
  FROM public.orders o
  WHERE o.id=v_order_id
    AND o.restaurant_id=v_restaurant_id
    AND o.branch_id=v_branch_id
    AND o.source='pos'
    AND o.local_order_id=v_local_order_id
    AND o.fulfillment_type='dine_in'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DINEIN_PAYMENT_ORDER_NOT_FOUND','message','The exact Production Dine-in check could not be found for this branch and local POS identity.'));
  END IF;

  v_role:=app_private.flame_chick_delivery_staff_role(
    v_actor_id,v_order.restaurant_id,v_order.branch_id
  );
  IF v_role IS NULL OR v_role NOT IN ('owner','admin','manager','cashier') THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DINEIN_PAYMENT_STAFF_REQUIRED','message','An active Cashier, Manager, Admin or Owner for this branch is required to settle a Dine-in check.'));
  END IF;

  -- Serialize reuse of a request ID across the branch, including accidental
  -- reuse against another order. The order row lock serializes competing
  -- requests for this same order; this advisory lock closes the cross-order
  -- request-ID race without adding schema or multi-device lease machinery.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_restaurant_id::text||':'||v_branch_id::text||':'||v_request_id::text,0)
  );
  SELECT p.* INTO v_existing_payment
  FROM public.payments p
  WHERE p.restaurant_id=v_restaurant_id
    AND p.branch_id=v_branch_id
    AND p.idempotency_key=v_request_id::text
  LIMIT 1;

  IF FOUND THEN
    IF v_existing_payment.order_id<>v_order.id
       OR v_existing_payment.entry_type<>'collection'
       OR v_existing_payment.status<>'succeeded'
       OR v_existing_payment.amount<>v_amount
       OR v_existing_payment.payment_method<>v_method
       OR v_order.local_revision<>v_local_revision
       OR v_order.status<>'completed'
       OR v_order.payment_status<>'paid'
       OR v_order.paid_amount<>v_order.total
       OR v_order.balance_due<>0
       OR v_order.payment_method_summary IS DISTINCT FROM v_method THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','DINEIN_PAYMENT_IDEMPOTENCY_CONFLICT','message','This payment request ID was already used with a different order, revision or payment result.'));
    END IF;

    RETURN pg_catalog.jsonb_build_object(
      'ok',true,'already_processed',true,
      'order_id',v_order.id,'order_number',v_order.order_number,
      'local_order_id',v_order.local_order_id,'local_revision',v_order.local_revision,
      'fulfillment_type',v_order.fulfillment_type,
      'status',v_order.status,'payment_status',v_order.payment_status,
      'subtotal',v_order.subtotal,'total',v_order.total,
      'paid_amount',v_order.paid_amount,'balance_due',v_order.balance_due,
      'currency_code',v_order.currency_code,
      'payment_id',v_existing_payment.id,
      'payment_request_id',v_request_id,
      'payment_amount',v_existing_payment.amount,
      'payment_method',v_existing_payment.payment_method,
      'payment_method_summary',v_order.payment_method_summary,
      'completed',true
    );
  END IF;

  IF v_order.local_revision<>v_local_revision THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DINEIN_PAYMENT_REVISION_CONFLICT','message','The Production Dine-in check has a different saved order revision. Refresh and ask a Manager to review it.'));
  END IF;

  IF v_order.status NOT IN ('new','accepted','preparing','ready','served')
     OR v_order.payment_status<>'unpaid'
     OR v_order.paid_amount<>0
     OR v_order.balance_due<=0 THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DINEIN_PAYMENT_ORDER_STATE_INVALID','message','This Dine-in check is no longer open and unpaid, so a new payment cannot be recorded.'));
  END IF;

  IF v_amount<>v_order.balance_due OR v_order.balance_due<>v_order.total THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DINEIN_PAYMENT_AMOUNT_MISMATCH','message','The payment amount must exactly equal the current full outstanding Dine-in balance.'));
  END IF;

  v_now:=pg_catalog.clock_timestamp();
  INSERT INTO public.payments(
    restaurant_id,branch_id,order_id,entry_type,payment_method,amount,
    currency_code,status,idempotency_key,received_by_user_id,reason_code,
    reason_note,occurred_at,created_at
  ) VALUES(
    v_order.restaurant_id,v_order.branch_id,v_order.id,'collection',v_method,v_amount,
    v_order.currency_code,'succeeded',v_request_id::text,v_actor_id,
    'DINEIN_PAYMENT_BALANCE_SETTLED',
    'Full Dine-in balance collected at POS',v_now,v_now
  )
  RETURNING id INTO v_payment_id;

  UPDATE public.orders
  SET paid_amount=v_order.total,
      payment_status='paid',
      payment_method_summary=v_method,
      status='completed',
      collected_at=v_now,
      completed_at=v_now,
      last_status_changed_by=v_actor_id,
      last_status_actor_type='staff',
      last_status_change_reason='Dine-in payment fully collected at POS',
      updated_at=v_now
  WHERE id=v_order.id;

  INSERT INTO public.order_status_history(
    restaurant_id,branch_id,order_id,from_status,to_status,action,
    actor_user_id,actor_type,actor_role,reason_code,reason,
    metadata,request_id,changed_at
  ) VALUES(
    v_order.restaurant_id,v_order.branch_id,v_order.id,v_order.status,'completed',
    'payment_collection_completed',v_actor_id,'staff',v_role,
    'DINEIN_PAYMENT_BALANCE_SETTLED','Dine-in payment fully collected at POS',
    pg_catalog.jsonb_build_object(
      'payment_id',v_payment_id,'payment_request_id',v_request_id,
      'amount',v_amount,'payment_method',v_method,
      'paid_amount',v_order.total,'balance_due',0,
      'local_order_id',v_order.local_order_id,'local_revision',v_order.local_revision
    ),
    v_request_id,v_now
  );

  RETURN pg_catalog.jsonb_build_object(
    'ok',true,'already_processed',false,
    'order_id',v_order.id,'order_number',v_order.order_number,
    'local_order_id',v_order.local_order_id,'local_revision',v_order.local_revision,
    'fulfillment_type',v_order.fulfillment_type,
    'status','completed','payment_status','paid',
    'subtotal',v_order.subtotal,'total',v_order.total,
    'paid_amount',v_order.total,'balance_due',0,
    'currency_code',v_order.currency_code,
    'payment_id',v_payment_id,'payment_request_id',v_request_id,
    'payment_amount',v_amount,'payment_method',v_method,
    'payment_method_summary',v_method,'completed',true,
    'collected_at',v_now
  );
END;
$function$;

ALTER FUNCTION public.flame_chick_collect_dinein_payment(jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.flame_chick_collect_dinein_payment(jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.flame_chick_collect_dinein_payment(jsonb) TO service_role;

DO $verify$
DECLARE
  v_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_collect_dinein_payment(jsonb)');
BEGIN
  IF v_oid IS NULL
     OR NOT EXISTS(
       SELECT 1 FROM pg_catalog.pg_proc p
       WHERE p.oid=v_oid
         AND p.prosecdef
         AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
         AND p.proconfig @> ARRAY['search_path=""']
     )
     OR NOT pg_catalog.has_function_privilege('service_role',v_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon',v_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated',v_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('public',v_oid,'EXECUTE') THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_PAYMENT_RPC_SECURITY_INVALID';
  END IF;

  IF pg_catalog.has_table_privilege('service_role','public.orders','INSERT')
     OR pg_catalog.has_table_privilege('service_role','public.orders','UPDATE')
     OR pg_catalog.has_table_privilege('service_role','public.payments','INSERT')
     OR pg_catalog.has_table_privilege('service_role','public.payments','UPDATE')
     OR pg_catalog.has_table_privilege('service_role','public.payments','DELETE') THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_PAYMENT_DIRECT_DML_PRESENT';
  END IF;
END;
$verify$;

COMMIT;
