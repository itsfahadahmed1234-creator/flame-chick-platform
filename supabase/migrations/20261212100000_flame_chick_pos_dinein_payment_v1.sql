-- Dedicated payment-only settlement for an already-synchronized POS Dine-in check.
-- This deliberately bypasses the order-content revision fingerprint path:
-- payment settlement is a separate immutable financial operation, not an edit
-- or replacement of the saved order snapshot.
BEGIN;

DO $preflight$
BEGIN
  IF current_user<>'postgres' OR session_user<>'postgres' THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_PAYMENT_REQUIRES_POSTGRES';
  END IF;
  IF pg_catalog.to_regclass('public.orders') IS NULL
     OR pg_catalog.to_regclass('public.payments') IS NULL
     OR pg_catalog.to_regclass('public.order_status_history') IS NULL
     OR pg_catalog.to_regprocedure('app_private.flame_chick_delivery_staff_role(uuid,uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_PAYMENT_DEPENDENCY_MISSING';
  END IF;
  IF pg_catalog.to_regprocedure('public.flame_chick_pos_settle_dinein_payment(jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_PAYMENT_RPC_ALREADY_EXISTS';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_indexes
    WHERE schemaname='public' AND tablename='payments'
      AND indexname='payments_order_idempotency_key'
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_PAYMENT_IDEMPOTENCY_INDEX_MISSING';
  END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION public.flame_chick_pos_settle_dinein_payment(p_payload jsonb)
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
  v_amount numeric(12,2);
  v_method text;
  v_role text;
  v_order public.orders%ROWTYPE;
  v_existing public.payments%ROWTYPE;
  v_payment_id uuid;
  v_now timestamptz:=pg_catalog.clock_timestamp();
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload)<>'object' THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','POS_DINE_IN_PAYMENT_REQUEST_INVALID','message','A Dine-in payment settlement request is required.'));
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
      'code','POS_DINE_IN_PAYMENT_IDENTIFIERS_INVALID','message','The restaurant, branch, staff, order and payment request identities must be valid UUIDs.'));
  END IF;

  IF pg_catalog.jsonb_typeof(p_payload->'local_revision') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(p_payload->'amount') IS DISTINCT FROM 'number' THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','POS_DINE_IN_PAYMENT_AMOUNT_INVALID','message','A positive revision and numeric payment amount are required.'));
  END IF;

  BEGIN
    v_restaurant_id:=(p_payload->>'restaurant_id')::uuid;
    v_branch_id:=(p_payload->>'branch_id')::uuid;
    v_actor_id:=(p_payload->>'actor_user_id')::uuid;
    v_order_id:=(p_payload->>'order_id')::uuid;
    v_local_order_id:=pg_catalog.btrim(p_payload->>'local_order_id');
    v_local_revision:=(p_payload->>'local_revision')::bigint;
    v_request_id:=(p_payload->>'request_id')::uuid;
    v_amount:=(p_payload->>'amount')::numeric;
  EXCEPTION WHEN OTHERS THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','POS_DINE_IN_PAYMENT_REQUEST_INVALID','message','The Dine-in payment request contains an invalid value.'));
  END;

  IF v_local_revision IS NULL OR v_local_revision<1
     OR v_amount IS NULL OR v_amount<=0
     OR v_amount<>pg_catalog.round(v_amount,2)
     OR v_amount>9999999999.99 THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','POS_DINE_IN_PAYMENT_AMOUNT_INVALID','message','The Dine-in payment must be positive, use at most two decimal places, and identify a valid revision.'));
  END IF;

  v_method:=pg_catalog.lower(pg_catalog.btrim(COALESCE(p_payload->>'payment_method','')));
  IF v_method NOT IN ('cash','card','bank','wallet','other') THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','POS_DINE_IN_PAYMENT_METHOD_INVALID','message','Choose a supported payment method.'));
  END IF;

  -- Serialize settlement attempts for the canonical order. The order identity
  -- and revision are fixed; this transaction changes financial/status fields only.
  SELECT o.* INTO v_order
  FROM public.orders o
  WHERE o.id=v_order_id
    AND o.restaurant_id=v_restaurant_id
    AND o.branch_id=v_branch_id
    AND o.source='pos'
    AND o.local_order_id=v_local_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','POS_DINE_IN_PAYMENT_ORDER_NOT_FOUND','message','The exact Production Dine-in order could not be found.'));
  END IF;

  v_role:=app_private.flame_chick_delivery_staff_role(v_actor_id,v_restaurant_id,v_branch_id);
  IF v_role IS NULL OR v_role NOT IN ('owner','admin','manager','cashier') THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','POS_DINE_IN_PAYMENT_STAFF_REQUIRED','message','An active Cashier, Manager, Admin or Owner for this branch is required to settle the Dine-in check.'));
  END IF;

  IF v_order.fulfillment_type<>'dine_in' THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','POS_DINE_IN_PAYMENT_FULFILLMENT_INVALID','message','This payment-only operation is reserved for Dine-in checks.'));
  END IF;

  IF v_order.local_revision<>v_local_revision THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','POS_DINE_IN_PAYMENT_REVISION_CONFLICT','message','The saved Production check is on a different revision. Refresh and ask a Manager to review it.'));
  END IF;

  -- Serialize use of a request ID across this branch. The payment table's
  -- unique index is order-scoped, so this transaction lock also protects the
  -- branch-wide reuse check from two simultaneous requests targeting different
  -- orders with the same UUID.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_restaurant_id::text||':'||v_branch_id::text||':'||v_request_id::text,0)
  );

  -- Reject any pre-existing reuse of this branch-scoped request key on
  -- another order or with changed payment details. Check all matching rows,
  -- not only an arbitrary first row, before considering an exact replay.
  IF EXISTS(
    SELECT 1
    FROM public.payments p
    WHERE p.restaurant_id=v_restaurant_id
      AND p.branch_id=v_branch_id
      AND p.idempotency_key=v_request_id::text
      AND (
        p.order_id<>v_order.id
        OR p.entry_type<>'collection'
        OR p.status<>'succeeded'
        OR p.amount<>v_amount
        OR p.payment_method<>v_method
      )
  ) THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','POS_DINE_IN_PAYMENT_IDEMPOTENCY_CONFLICT','message','This payment request ID was already used with different order or payment details.'));
  END IF;

  -- Lock and replay the one canonical payment row for this exact order/key.
  SELECT p.* INTO v_existing
  FROM public.payments p
  WHERE p.restaurant_id=v_restaurant_id
    AND p.branch_id=v_branch_id
    AND p.order_id=v_order.id
    AND p.idempotency_key=v_request_id::text
  FOR UPDATE;

  IF FOUND THEN

    -- Exact replay is allowed for any currently-authorized cashier/manager in
    -- the same branch. This covers a lost acknowledgement and staff handover.
    RETURN pg_catalog.jsonb_build_object(
      'ok',true,'already_processed',true,
      'order_id',v_order.id,'local_order_id',v_order.local_order_id,
      'local_revision',v_order.local_revision,
      'status',v_order.status,'payment_status',v_order.payment_status,
      'fulfillment_type',v_order.fulfillment_type,
      'subtotal',v_order.subtotal,'delivery_fee',v_order.delivery_fee,
      'total',v_order.total,'paid_amount',v_order.paid_amount,
      'balance_due',v_order.balance_due,'currency_code',v_order.currency_code,
      'payment_method_summary',v_order.payment_method_summary,
      'payment_id',v_existing.id,'request_id',v_request_id,
      'amount',v_existing.amount,'payment_method',v_existing.payment_method
    );
  END IF;

  IF v_order.status NOT IN ('new','accepted','preparing','ready','served')
     OR v_order.payment_status<>'unpaid'
     OR v_order.paid_amount<>0
     OR v_order.balance_due<=0 THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','POS_DINE_IN_PAYMENT_ORDER_STATE_INVALID','message','This Dine-in check is no longer open and unpaid.'));
  END IF;

  -- POS Dine-in Take Payment & Close is a full-balance action. Partial
  -- collection is not allowed through this endpoint.
  IF v_amount<>v_order.balance_due OR v_amount<>v_order.total THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','POS_DINE_IN_PAYMENT_BALANCE_CONFLICT','message','The payment amount must exactly equal the current unpaid Dine-in balance.'));
  END IF;

  INSERT INTO public.payments(
    restaurant_id,branch_id,order_id,entry_type,payment_method,amount,
    currency_code,status,idempotency_key,received_by_user_id,reason_code,
    reason_note,occurred_at,created_at
  ) VALUES(
    v_restaurant_id,v_branch_id,v_order.id,'collection',v_method,v_amount,
    v_order.currency_code,'succeeded',v_request_id::text,v_actor_id,
    'DINE_IN_BALANCE_SETTLED','POS Dine-in balance fully collected',
    v_now,v_now
  )
  RETURNING id INTO v_payment_id;

  UPDATE public.orders
  SET paid_amount=v_amount,
      payment_status='paid',
      payment_method_summary=v_method,
      status='completed',
      collected_at=v_now,
      completed_at=v_now,
      last_status_changed_by=v_actor_id,
      last_status_actor_type='staff',
      last_status_change_reason='POS Dine-in payment fully collected',
      updated_at=v_now
  WHERE id=v_order.id
    AND restaurant_id=v_restaurant_id
    AND branch_id=v_branch_id
    AND local_order_id=v_local_order_id
    AND local_revision=v_local_revision;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'FLAME_CHICK_DINEIN_PAYMENT_ORDER_UPDATE_RACE';
  END IF;

  INSERT INTO public.order_status_history(
    restaurant_id,branch_id,order_id,from_status,to_status,action,
    actor_user_id,actor_type,actor_role,reason_code,reason,
    metadata,request_id,changed_at
  ) VALUES(
    v_restaurant_id,v_branch_id,v_order.id,v_order.status,'completed',
    'payment_collection_completed',v_actor_id,'staff',v_role,
    'DINE_IN_PAYMENT_BALANCE_SETTLED','POS Dine-in payment fully collected',
    pg_catalog.jsonb_build_object(
      'payment_id',v_payment_id,'amount',v_amount,'payment_method',v_method,
      'paid_amount',v_amount,'balance_due',0,'local_order_id',v_local_order_id,
      'local_revision',v_local_revision
    ),
    v_request_id,v_now
  );

  SELECT o.* INTO v_order FROM public.orders o WHERE o.id=v_order_id;
  RETURN pg_catalog.jsonb_build_object(
    'ok',true,'already_processed',false,
    'order_id',v_order.id,'local_order_id',v_order.local_order_id,
    'local_revision',v_order.local_revision,
    'status',v_order.status,'payment_status',v_order.payment_status,
    'fulfillment_type',v_order.fulfillment_type,
    'subtotal',v_order.subtotal,'delivery_fee',v_order.delivery_fee,
    'total',v_order.total,'paid_amount',v_order.paid_amount,
    'balance_due',v_order.balance_due,'currency_code',v_order.currency_code,
    'payment_method_summary',v_order.payment_method_summary,
    'payment_id',v_payment_id,'request_id',v_request_id,
    'amount',v_amount,'payment_method',v_method
  );
END;
$function$;

ALTER FUNCTION public.flame_chick_pos_settle_dinein_payment(jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.flame_chick_pos_settle_dinein_payment(jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.flame_chick_pos_settle_dinein_payment(jsonb) TO service_role;

DO $verify$
DECLARE
  v_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_pos_settle_dinein_payment(jsonb)');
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
