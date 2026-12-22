-- Disposable behavioral QA for the unified Flame Chick POS sync RPC.
-- Every synthetic restaurant, staff, catalog, order, payment and delivery row rolls back.
BEGIN;

DO $preflight$
BEGIN
  IF current_user<>'postgres' OR session_user<>'postgres' THEN
    RAISE EXCEPTION 'POS_SYNC_TEST_REQUIRES_POSTGRES';
  END IF;
  IF pg_catalog.to_regprocedure('public.flame_chick_sync_pos_order(jsonb)') IS NULL THEN
    RAISE EXCEPTION 'POS_SYNC_RPC_MISSING';
  END IF;
  IF pg_catalog.to_regprocedure('public.flame_chick_collect_order_payment(jsonb)') IS NULL THEN
    RAISE EXCEPTION 'POS_PAYMENT_RPC_MISSING';
  END IF;
  IF pg_catalog.to_regprocedure('public.flame_chick_update_order_status(jsonb)') IS NULL THEN
    RAISE EXCEPTION 'POS_ORDER_STATUS_RPC_MISSING';
  END IF;
  IF pg_catalog.to_regprocedure('public.flame_chick_pos_settle_dinein_payment(jsonb)') IS NULL THEN
    RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_RPC_MISSING';
  END IF;
  IF pg_catalog.to_regprocedure('public.flame_chick_catalog_public_read_version(text,uuid)') IS NULL THEN
    RAISE EXCEPTION 'POS_HISTORICAL_CATALOG_READ_RPC_MISSING';
  END IF;
END;
$preflight$;

DO $fixtures$
DECLARE
  r uuid:=gen_random_uuid();
  b uuid:=gen_random_uuid();
  admin uuid:='d1111111-1111-4111-8111-111111111110';
  cashier uuid:='d1111111-1111-4111-8111-111111111111';
  rider uuid:='d1111111-1111-4111-8111-111111111112';
  manager uuid:='d1111111-1111-4111-8111-111111111113';
  category uuid:=gen_random_uuid();
  product uuid:=gen_random_uuid();
  variant uuid:=gen_random_uuid();
  publication uuid:=gen_random_uuid();
  area uuid:=gen_random_uuid();
  now_at timestamptz:=clock_timestamp();
BEGIN
  IF EXISTS(SELECT 1 FROM public.restaurants WHERE slug='flame-chick')
     OR EXISTS(SELECT 1 FROM auth.users WHERE id IN(admin,cashier,rider)) THEN
    RAISE EXCEPTION 'POS_SYNC_TEST_FIXTURE_CONFLICT';
  END IF;

  INSERT INTO public.restaurants(id,name,slug,currency_code,timezone,is_active)
  VALUES(r,'QA Flame Chick POS Sync','flame-chick','PKR','Asia/Karachi',true);
  INSERT INTO public.branches(id,restaurant_id,branch_code,name,is_active,timezone)
  VALUES(b,r,'main','Main',true,'Asia/Karachi');

  INSERT INTO auth.users(
    id,aud,role,email,encrypted_password,email_confirmed_at,
    raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous
  ) VALUES
    (admin,'authenticated','authenticated','qa-pos-admin@example.invalid','',now_at,
      '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now_at,now_at,false,false),
    (cashier,'authenticated','authenticated','qa-pos-cashier@example.invalid','',now_at,
      '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now_at,now_at,false,false),
    (rider,'authenticated','authenticated','qa-pos-rider@example.invalid','',now_at,
      '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now_at,now_at,false,false),
    (manager,'authenticated','authenticated','qa-pos-manager@example.invalid','',now_at,
      '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now_at,now_at,false,false);

  INSERT INTO public.user_profiles(user_id,display_name,is_active)
  VALUES(admin,'QA POS Admin',true),(cashier,'QA POS Cashier',true),(rider,'QA POS Rider',true),(manager,'QA POS Manager',true);
  INSERT INTO public.user_roles(
    restaurant_id,user_id,role_key,branch_id,is_active,assigned_by,reason,request_id,assignment_method
  ) VALUES(r,admin,'admin',NULL,true,admin,'Disposable POS bootstrap QA',gen_random_uuid(),'initial_bootstrap');
  INSERT INTO public.user_roles(
    restaurant_id,user_id,role_key,branch_id,is_active,assigned_by,reason,request_id
  ) VALUES
    (r,cashier,'cashier',b,true,admin,'Disposable POS sync QA',gen_random_uuid()),
    (r,rider,'rider',b,true,admin,'Disposable POS sync QA',gen_random_uuid()),
    (r,manager,'manager',b,true,admin,'Disposable POS sync QA',gen_random_uuid());

  IF NOT EXISTS (
    SELECT 1 FROM public.flame_chick_get_staff_role_rows(cashier)
    WHERE restaurant_id=r AND role_key='cashier' AND branch_id=b AND is_active
  ) THEN RAISE EXCEPTION 'POS_TEST_CASHIER_ROLE_PROJECTION_MISSING'; END IF;

  INSERT INTO public.rider_profiles(
    restaurant_id,branch_id,user_id,rider_code,display_name,
    availability_status,accepting_jobs,last_seen_at,is_active
  ) VALUES(
    r,b,rider,'QA-RIDER','QA POS Rider','busy',true,now_at,true
  );

  INSERT INTO public.categories(id,restaurant_id,category_kind,name_en,is_active)
  VALUES(category,r,'menu','QA POS Menu',true);
  INSERT INTO public.products(
    id,restaurant_id,category_id,category_kind,name_en,is_active,is_available
  ) VALUES(product,r,category,'menu','QA POS Product',true,true);
  INSERT INTO public.product_variants(
    id,restaurant_id,product_id,size_key,size_label,price,is_active,is_available,is_standalone_sellable
  ) VALUES(variant,r,product,'REGULAR','Regular',100,true,true,true);

  INSERT INTO public.catalog_publications(
    id,restaurant_id,publication_number,draft_revision,schema_version,pricing_engine_version,
    snapshot,snapshot_sha256,published_by,published_at
  ) VALUES(publication,r,1,1,3,'qa-pos-sync-v1',
    jsonb_build_object('schemaVersion',3,'publicationId',publication),
    pg_catalog.encode(
      extensions.digest(
        pg_catalog.convert_to(
          pg_catalog.jsonb_build_object('schemaVersion',3,'publicationId',publication)::text,
          'UTF8'
        ),
        'sha256'
      ),
      'hex'
    ),
    cashier,now_at);
  INSERT INTO public.catalog_current_publication(restaurant_id,publication_id,updated_by)
  VALUES(r,publication,cashier);

  INSERT INTO public.delivery_areas(id,restaurant_id,branch_id,name,delivery_fee,is_active)
  VALUES(area,r,b,'QA POS Delivery Area',50,true);
  INSERT INTO public.branch_delivery_settings(branch_id,restaurant_id,not_listed_delivery_fee)
  VALUES(b,r,NULL);

  PERFORM set_config('qa.pos.restaurant_id',r::text,true);
  PERFORM set_config('qa.pos.branch_id',b::text,true);
  PERFORM set_config('qa.pos.cashier_id',cashier::text,true);
  PERFORM set_config('qa.pos.rider_id',rider::text,true);
  PERFORM set_config('qa.pos.manager_id',manager::text,true);
  PERFORM set_config('qa.pos.product_id',product::text,true);
  PERFORM set_config('qa.pos.variant_id',variant::text,true);
  PERFORM set_config('qa.pos.publication_id',publication::text,true);
  PERFORM set_config('qa.pos.delivery_area_id',area::text,true);
END;
$fixtures$;

DO $historical_catalog_read$
DECLARE
  r uuid:=current_setting('qa.pos.restaurant_id')::uuid;
  cashier uuid:=current_setting('qa.pos.cashier_id')::uuid;
  first_publication uuid:=current_setting('qa.pos.publication_id')::uuid;
  second_publication uuid:=gen_random_uuid();
  historical_snapshot jsonb;
  historical_hash text;
  result jsonb;
  pointer_before uuid;
  second_published_at timestamptz;
BEGIN
  -- Publish a second immutable row and move the disposable current pointer.
  -- The first publication remains available as an historical version.
  historical_snapshot:=pg_catalog.jsonb_build_object(
    'schemaVersion',3,
    'publicationId',second_publication
  );
  historical_hash:=pg_catalog.encode(
    extensions.digest(pg_catalog.convert_to(historical_snapshot::text,'UTF8'),'sha256'),
    'hex'
  );
  second_published_at:=clock_timestamp();
  INSERT INTO public.catalog_publications(
    id,restaurant_id,publication_number,draft_revision,schema_version,
    pricing_engine_version,snapshot,snapshot_sha256,published_by,published_at
  ) VALUES(
    second_publication,r,2,2,3,'qa-pos-sync-v1',
    historical_snapshot,historical_hash,cashier,second_published_at
  );

  UPDATE public.catalog_current_publication
  SET publication_id=second_publication,updated_by=cashier,updated_at=clock_timestamp()
  WHERE restaurant_id=r;
  SELECT publication_id INTO pointer_before
  FROM public.catalog_current_publication
  WHERE restaurant_id=r;

  -- The older publication must expose the exact upper validity boundary set
  -- by the next immutable publication, even though it is no longer current.
  result:=public.flame_chick_catalog_public_read_version('flame-chick',first_publication);
  IF result->>'published'<>'true'
     OR result->>'publicationId'<>first_publication::text
     OR result->>'supersededAt' IS NULL
     OR (result->>'supersededAt')::timestamptz IS DISTINCT FROM second_published_at THEN
    RAISE EXCEPTION 'POS_HISTORICAL_CATALOG_VALIDITY_WINDOW_FAILED: %',result;
  END IF;

  result:=public.flame_chick_catalog_public_read_version('flame-chick',second_publication);
  IF result->>'published'<>'true'
     OR result->>'publicationId'<>second_publication::text
     OR (result->>'publicationNumber')::bigint<>2
     OR result->>'schemaVersion'<>'3'
     OR result->>'snapshotSha256'<>historical_hash
     OR result->'snapshot'->>'publicationId'<>second_publication::text
     OR result->'supersededAt'<>'null'::jsonb
     OR NULLIF(result->>'databaseNow','') IS NULL THEN
    RAISE EXCEPTION 'POS_HISTORICAL_CATALOG_READ_FAILED: %',result;
  END IF;

  result:=public.flame_chick_catalog_public_read_version('flame-chick',gen_random_uuid());
  IF result->>'published'<>'false' OR result->'snapshot'<>'null'::jsonb
     OR result->'supersededAt'<>'null'::jsonb THEN
    RAISE EXCEPTION 'POS_HISTORICAL_CATALOG_UNKNOWN_ID_NOT_HIDDEN: %',result;
  END IF;

  result:=public.flame_chick_catalog_public_read_version('other-restaurant',second_publication);
  IF result->>'published'<>'false' OR result->'snapshot'<>'null'::jsonb THEN
    RAISE EXCEPTION 'POS_HISTORICAL_CATALOG_CROSS_RESTAURANT_READ: %',result;
  END IF;

  IF (SELECT publication_id FROM public.catalog_current_publication WHERE restaurant_id=r)
       IS DISTINCT FROM pointer_before
     OR pointer_before IS DISTINCT FROM second_publication THEN
    RAISE EXCEPTION 'POS_HISTORICAL_CATALOG_READ_CHANGED_CURRENT_POINTER';
  END IF;

  -- Restore the fixture's original current publication for the remaining
  -- behavioral regression cases; the outer transaction rolls everything back.
  UPDATE public.catalog_current_publication
  SET publication_id=first_publication,updated_by=cashier,updated_at=clock_timestamp()
  WHERE restaurant_id=r;

  IF (SELECT publication_id FROM public.catalog_current_publication WHERE restaurant_id=r)
       IS DISTINCT FROM first_publication THEN
    RAISE EXCEPTION 'POS_HISTORICAL_CATALOG_TEST_FIXTURE_RESTORE_FAILED';
  END IF;
END;
$historical_catalog_read$;

DO $behavior$
DECLARE
  r uuid:=current_setting('qa.pos.restaurant_id')::uuid;
  b uuid:=current_setting('qa.pos.branch_id')::uuid;
  cashier uuid:=current_setting('qa.pos.cashier_id')::uuid;
  rider uuid:=current_setting('qa.pos.rider_id')::uuid;
  manager uuid:=current_setting('qa.pos.manager_id')::uuid;
  product uuid:=current_setting('qa.pos.product_id')::uuid;
  variant uuid:=current_setting('qa.pos.variant_id')::uuid;
  publication uuid:=current_setting('qa.pos.publication_id')::uuid;
  area uuid:=current_setting('qa.pos.delivery_area_id')::uuid;
  dine_local uuid:='e1111111-1111-4111-8111-111111111111';
  pickup_local uuid:='e1111111-1111-4111-8111-111111111112';
  delivery_local uuid:='e1111111-1111-4111-8111-111111111113';
  manual_delivery_local uuid:='e1111111-1111-4111-8111-111111111119';
  takeaway_handover_local uuid:='e1111111-1111-4111-8111-111111111117';
  takeaway_partial_local uuid:='e1111111-1111-4111-8111-111111111118';
  duplicate_table_local uuid:='e1111111-1111-4111-8111-111111111114';
  atomic_local uuid:='e1111111-1111-4111-8111-111111111116';
  req uuid:='e2222222-2222-4222-8222-222222222221';
  result jsonb;
  payload jsonb;
  changed jsonb;
  v_dine_order_id uuid;
  first_dine_item_id uuid;
  append_item_count bigint;
  append_line_sum numeric;
  append_first_item_id uuid;
  append_audit_count bigint;
  pickup_order_id uuid;
  delivery_order_id uuid;
  manual_delivery_order_id uuid;
  v_delivery_task_id uuid;
  delivery_offer_id uuid;
  delivery_assignment_id uuid;
  staff_only_task_id uuid;
  staff_only_order_id uuid;
  staff_only_local uuid;
  staff_only_offer_id uuid;
  staff_offer_now timestamptz:=clock_timestamp();
  manual_start_request uuid;
  manual_done_request uuid;
  manual_offer_now timestamptz:=clock_timestamp();
  payment_request uuid:='e3333333-3333-4333-8333-333333333331';
  dine_payment_request uuid:='e3333333-3333-4333-8333-333333333332';
  duplicate_table_payment_request uuid;
  atomic_payment_request uuid:='e3333333-3333-4333-8333-333333333340';
  atomic_amendment_request uuid:='e3333333-3333-4333-8333-333333333341';
  takeaway_handover_request uuid:='e3333333-3333-4333-8333-333333333344';
  takeaway_partial_request uuid:='e3333333-3333-4333-8333-333333333345';
  takeaway_handover_order_id uuid;
  takeaway_partial_order_id uuid;
  atomic_order_id uuid;
  request_mismatch_payload jsonb;
  status_request uuid:='e4444444-4444-4444-8444-444444444441';
  atomic_status_request uuid:='e4444444-4444-4444-8444-444444444442';
  cancel_local uuid:='e1111111-1111-4111-8111-111111111115';
  cancel_order_id uuid;
  status_payload jsonb;
  pos_created_at timestamptz:=clock_timestamp()-interval '10 minutes';
BEGIN
  -- Dine-in walk-in: no phone, no payment method, table is server persisted.
  payload:=jsonb_build_object(
    'source','pos','restaurant_id',r,'branch_id',b,'actor_user_id',cashier,
    'catalog_lease_issuer_user_id',manager,
    'local_order_id',dine_local::text,'idempotency_key','flame-chick-pos-'||dine_local::text,
    'request_hash',repeat('1',64),'client_request_hash',repeat('a',64),'local_revision',2,
    'pos_created_at',pos_created_at,
    'fulfillment_type','dine_in','customer_name','Dine-in Walk-in','customer_phone',NULL,
    'table_reference','TABLE-01','table_label_snapshot','Table 1',
    'catalog_publication_id',publication,'catalog_version',1,
    'subtotal',100,'delivery_fee',0,'total',100,
    'items',jsonb_build_array(jsonb_build_object(
      'line_kind','product','product_id',product,'product_variant_id',variant,'deal_id',NULL,
      'quantity',1,'product_name_snapshot','QA POS Product','variant_label_snapshot','Regular',
      'deal_title_snapshot',NULL,'unit_price_snapshot',100,'line_total',100,'item_notes',NULL,
      'item_snapshot',jsonb_build_object('schemaVersion',3,'publicationId',publication,'source','server_v3_pricing'),
      'modifiers','[]'::jsonb,'components','[]'::jsonb
    ))
  );
  result:=public.flame_chick_sync_pos_order(payload);
  IF result->>'ok'<>'true' OR result->>'status'<>'new' OR result->>'payment_status'<>'unpaid'
     OR result->>'local_revision'<>'2'
     OR (SELECT local_revision FROM public.orders WHERE local_order_id=dine_local::text)<>2
     OR (SELECT pos_client_request_hash FROM public.orders WHERE local_order_id=dine_local::text)<>repeat('a',64)
     OR result->>'fulfillment_type'<>'dine_in' OR (result->>'balance_due')::numeric<>100
     OR (SELECT customer_phone FROM public.orders WHERE local_order_id=dine_local::text) IS NOT NULL
     OR (SELECT payment_method_summary FROM public.orders WHERE local_order_id=dine_local::text) IS NOT NULL
     OR (SELECT cashier_id FROM public.orders WHERE local_order_id=dine_local::text) IS DISTINCT FROM manager
     OR (SELECT created_by_user_id FROM public.orders WHERE local_order_id=dine_local::text) IS DISTINCT FROM manager
     OR NOT EXISTS(
       SELECT 1 FROM public.order_status_history
       WHERE order_id=(SELECT id FROM public.orders WHERE local_order_id=dine_local::text)
         AND actor_user_id=cashier
     )
     OR (SELECT placed_at FROM public.orders WHERE local_order_id=dine_local::text) IS DISTINCT FROM pos_created_at
     OR (SELECT created_at FROM public.orders WHERE local_order_id=dine_local::text)<=pos_created_at THEN
    RAISE EXCEPTION 'POS_DINE_IN_WALKIN_CREATE_FAILED: %',result;
  END IF;
  v_dine_order_id:=(result->>'order_id')::uuid;

  -- Exact retry replays the same server order; changed facts at the same
  -- revision are rejected. A later revision updates that still-new order.
  result:=public.flame_chick_sync_pos_order(payload);
  IF result->>'ok'<>'true' OR result->>'already_processed'<>'true'
     OR (result->>'order_id')::uuid<>v_dine_order_id
     OR (SELECT count(*) FROM public.orders WHERE local_order_id=dine_local::text)<>1 THEN
    RAISE EXCEPTION 'POS_DINE_IN_IDEMPOTENT_REPLAY_FAILED: %',result;
  END IF;

  changed:=jsonb_set(payload,'{notes}',to_jsonb('changed at same revision'::text),true);
  -- The trusted Order API hashes its canonical payload. A changed payload at the
  -- same revision therefore arrives with a different server-computed fingerprint.
  changed:=jsonb_set(changed,'{request_hash}',to_jsonb(repeat('6',64)),true);
  changed:=jsonb_set(changed,'{client_request_hash}',to_jsonb(repeat('b',64)),true);
  IF changed->>'request_hash'=payload->>'request_hash' THEN
    RAISE EXCEPTION 'POS_TEST_CHANGED_PAYLOAD_HASH_DID_NOT_CHANGE';
  END IF;
  result:=public.flame_chick_sync_pos_order(changed);
  IF result->>'ok'<>'false' OR result#>>'{error,code}'<>'POS_ORDER_REVISION_CONFLICT'
     OR (SELECT pos_client_request_hash FROM public.orders WHERE local_order_id=dine_local::text)<>repeat('a',64) THEN
    RAISE EXCEPTION 'POS_SAME_REVISION_CHANGED_PAYLOAD_NOT_REJECTED: %',result;
  END IF;

  changed:=jsonb_set(
    jsonb_set(payload,'{local_revision}',to_jsonb(3),true),
    '{notes}',to_jsonb('valid later revision'::text),true
  );
  changed:=jsonb_set(changed,'{request_hash}',to_jsonb(repeat('2',64)),true);
  changed:=jsonb_set(changed,'{client_request_hash}',to_jsonb(repeat('c',64)),true);
  result:=public.flame_chick_sync_pos_order(changed);
  IF result->>'ok'<>'true' OR (result->>'local_revision')::bigint<>3
     OR (SELECT local_revision FROM public.orders WHERE id=v_dine_order_id)<>3
     OR (SELECT notes FROM public.orders WHERE id=v_dine_order_id)<>'valid later revision'
     OR (SELECT pos_client_request_hash FROM public.orders WHERE id=v_dine_order_id)<>repeat('c',64)
     OR (SELECT count(*) FROM public.order_items WHERE order_id=v_dine_order_id)<>1 THEN
    RAISE EXCEPTION 'POS_DINE_IN_REVISION_UPDATE_FAILED: %',result;
  END IF;
  -- Capture the accepted line after the allowed pre-kitchen revision replacement.
  SELECT id INTO first_dine_item_id FROM public.order_items
  WHERE order_id=v_dine_order_id ORDER BY line_number LIMIT 1;
  IF first_dine_item_id IS NULL THEN RAISE EXCEPTION 'POS_DINE_IN_CURRENT_ITEM_MISSING'; END IF;

  result:=public.flame_chick_sync_pos_order(payload);
  IF result->>'ok'<>'true' OR result->>'stale_revision'<>'true'
     OR (result->>'local_revision')::bigint<>3 THEN
    RAISE EXCEPTION 'POS_STALE_OFFLINE_REVISION_NOT_IGNORED: %',result;
  END IF;

  -- Cashier advances Dine-in through kitchen and marks it Served.
  status_payload:=jsonb_build_object('order_id',v_dine_order_id,'actor_user_id',cashier,'request_id',status_request,'to_status','accepted');
  result:=public.flame_chick_update_order_status(status_payload);
  IF result->>'ok'<>'true' OR result->>'from_status'<>'new' OR result->>'status'<>'accepted' THEN
    RAISE EXCEPTION 'POS_STATUS_ACCEPT_FAILED: %',result;
  END IF;
  result:=public.flame_chick_update_order_status(status_payload);
  IF result->>'ok'<>'true' OR result->>'already_processed'<>'true' THEN
    RAISE EXCEPTION 'POS_STATUS_IDEMPOTENT_REPLAY_FAILED: %',result;
  END IF;
  changed:=jsonb_set(status_payload,'{to_status}',to_jsonb('preparing'::text),true);
  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()),true);
  result:=public.flame_chick_update_order_status(changed);
  IF result->>'ok'<>'true' OR result->>'status'<>'preparing' THEN RAISE EXCEPTION 'POS_STATUS_PREPARING_FAILED: %',result; END IF;
  changed:=jsonb_set(changed,'{to_status}',to_jsonb('ready'::text),true);
  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()),true);
  result:=public.flame_chick_update_order_status(changed);
  IF result->>'ok'<>'true' OR result->>'status'<>'ready' THEN RAISE EXCEPTION 'POS_STATUS_READY_FAILED: %',result; END IF;
  changed:=jsonb_set(changed,'{to_status}',to_jsonb('served'::text),true);
  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()),true);
  result:=public.flame_chick_update_order_status(changed);
  IF result->>'ok'<>'true' OR result->>'status'<>'served'
     OR (SELECT served_at FROM public.orders WHERE id=v_dine_order_id) IS NULL THEN
    RAISE EXCEPTION 'POS_STATUS_DINE_IN_SERVED_FAILED: %',result;
  END IF;

  -- A Served Dine-in table can receive new items without replacing or
  -- re-numbering its original kitchen lines. Retries at the same revision
  -- must not append the same item or audit event twice.
  changed:=jsonb_set(
    jsonb_set(
      jsonb_set(
        jsonb_set(
          jsonb_set(
            jsonb_set(
              jsonb_set(payload,'{local_revision}',to_jsonb(4),true),
              '{request_hash}',to_jsonb(repeat('8',64)),true
            ),
            '{notes}',to_jsonb('valid later revision'::text),true
          ),
          '{subtotal}',to_jsonb(100),true
        ),
        '{total}',to_jsonb(100),true
      ),
      '{amendment_mode}',to_jsonb('append'::text),true
    ),
    '{base_server_revision}',to_jsonb(3),true
  );
  changed:=jsonb_set(changed,'{client_request_hash}',to_jsonb(repeat('d',64)),true);
  changed:=jsonb_set(changed,'{full_order_subtotal}',to_jsonb(200),true);
  changed:=jsonb_set(changed,'{full_order_total}',to_jsonb(200),true);
  changed:=jsonb_set(changed,'{amendment_request_id}',to_jsonb('e3333333-3333-4333-8333-333333333339'::text),true);
  result:=public.flame_chick_sync_pos_order(changed);
  SELECT count(*),sum(line_total) INTO append_item_count,append_line_sum
  FROM public.order_items WHERE order_id=v_dine_order_id;
  SELECT id INTO append_first_item_id FROM public.order_items
  WHERE order_id=v_dine_order_id AND line_number=1;
  SELECT count(*) INTO append_audit_count FROM public.order_status_history
  WHERE order_id=v_dine_order_id AND action='pos_dine_in_items_added';
  IF result->>'ok'<>'true' OR result->>'already_processed'<>'false'
     OR result->>'status'<>'served' OR result->>'local_revision'<>'4'
     OR (SELECT subtotal FROM public.orders WHERE id=v_dine_order_id)<>200
     OR (SELECT total FROM public.orders WHERE id=v_dine_order_id)<>200
     OR (SELECT pos_client_request_hash FROM public.orders WHERE id=v_dine_order_id)<>repeat('d',64)
     OR append_item_count<>2 OR append_first_item_id<>first_dine_item_id
     OR append_line_sum<>200 OR append_audit_count<>1 THEN
    RAISE EXCEPTION 'POS_DINE_IN_APPEND_FAILED: result %, item_count %, line_sum %, first_item %, expected_first %, audit_count %',
      result,append_item_count,append_line_sum,append_first_item_id,first_dine_item_id,append_audit_count;
  END IF;
  result:=public.flame_chick_sync_pos_order(changed);
  IF result->>'ok'<>'true' OR result->>'already_processed'<>'true'
     OR (SELECT count(*) FROM public.order_items WHERE order_id=v_dine_order_id)<>2
     OR (SELECT count(*) FROM public.order_status_history WHERE order_id=v_dine_order_id AND action='pos_dine_in_items_added')<>1 THEN
    RAISE EXCEPTION 'POS_DINE_IN_APPEND_REPLAY_FAILED: %',result;
  END IF;

  -- An older POS revision cannot append over the current accepted revision.
  -- The RPC safely acknowledges it as stale and does not insert more lines.
  status_payload:=jsonb_set(changed,'{local_revision}',to_jsonb(3),true);
  status_payload:=jsonb_set(status_payload,'{base_server_revision}',to_jsonb(2),true);
  status_payload:=jsonb_set(status_payload,'{amendment_request_id}',to_jsonb(gen_random_uuid()::text),true);
  status_payload:=jsonb_set(status_payload,'{request_hash}',to_jsonb(repeat('9',64)),true);
  result:=public.flame_chick_sync_pos_order(status_payload);
  IF result->>'ok'<>'true' OR result->>'stale_revision'<>'true'
     OR result->>'local_revision'<>'4'
     OR (SELECT count(*) FROM public.order_items WHERE order_id=v_dine_order_id)<>2
     OR (SELECT total FROM public.orders WHERE id=v_dine_order_id)<>200 THEN
    RAISE EXCEPTION 'POS_DINE_IN_APPEND_STALE_REVISION_NOT_REJECTED: %',result;
  END IF;

  -- Cashier cannot cancel. Manager can cancel with a required audit reason.
  changed:=jsonb_set(payload,'{local_order_id}',to_jsonb(cancel_local::text),true);
  changed:=jsonb_set(changed,'{idempotency_key}',to_jsonb('flame-chick-pos-'||cancel_local::text),true);
  changed:=jsonb_set(changed,'{request_hash}',to_jsonb(repeat('7',64)),true);
  changed:=jsonb_set(changed,'{table_reference}',to_jsonb('TABLE-02'::text),true);
  changed:=jsonb_set(changed,'{table_label_snapshot}',to_jsonb('Table 2'::text),true);
  result:=public.flame_chick_sync_pos_order(changed);
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'POS_CANCEL_FIXTURE_CREATE_FAILED: %',result; END IF;
  cancel_order_id:=(result->>'order_id')::uuid;
  status_payload:=jsonb_build_object('order_id',cancel_order_id,'actor_user_id',cashier,'to_status','cancelled','reason','Customer changed mind');
  result:=public.flame_chick_update_order_status(status_payload);
  IF result->>'ok'<>'false' OR result#>>'{error,code}'<>'ORDER_STATUS_CANCEL_ROLE_REQUIRED' THEN
    RAISE EXCEPTION 'POS_CASHIER_CANCEL_NOT_DENIED: %',result;
  END IF;
  status_payload:=jsonb_set(status_payload,'{actor_user_id}',to_jsonb(manager::text),true);
  status_payload:=jsonb_set(status_payload,'{request_id}',to_jsonb(gen_random_uuid()),true);
  result:=public.flame_chick_update_order_status(status_payload);
  IF result->>'ok'<>'true' OR result->>'status'<>'cancelled'
     OR (SELECT cancelled_by_type FROM public.orders WHERE id=cancel_order_id)<>'manager'
     OR (SELECT cancellation_reason FROM public.orders WHERE id=cancel_order_id)<>'Customer changed mind'
     OR NOT EXISTS(SELECT 1 FROM public.order_status_history WHERE order_id=cancel_order_id AND to_status='cancelled') THEN
    RAISE EXCEPTION 'POS_MANAGER_CANCEL_AUDIT_FAILED: %',result;
  END IF;

  -- A legacy active Production Dine-in row must not reserve its table.
  -- The V2 terminal creates a separate identity and includes full payment in
  -- this same RPC transaction; no shared table lock may reject the insert.
  changed:=jsonb_set(payload,'{local_order_id}',to_jsonb(duplicate_table_local::text),true);
  changed:=jsonb_set(changed,'{idempotency_key}',to_jsonb('flame-chick-pos-'||duplicate_table_local::text),true);
  changed:=jsonb_set(changed,'{request_hash}',to_jsonb(repeat('3',64)),true);
  changed:=jsonb_set(changed,'{client_request_hash}',to_jsonb(repeat('e',64)),true);
  duplicate_table_payment_request:='e3333333-3333-4333-8333-333333333342';
  changed:=jsonb_set(changed,'{payment}',jsonb_build_object(
    'request_id',duplicate_table_payment_request,'amount',100,'payment_method','cash'
  ),true);
  result:=public.flame_chick_sync_pos_order(changed);
  IF result->>'ok'<>'true' OR result->>'status'<>'completed'
     OR result->>'payment_status'<>'paid'
     OR (result->>'paid_amount')::numeric<>100 OR (result->>'balance_due')::numeric<>0
     OR result->>'request_id'<>duplicate_table_payment_request::text
     OR result->>'fulfillment_type'<>'dine_in'
     OR (SELECT table_reference FROM public.orders WHERE local_order_id=duplicate_table_local::text)<>'TABLE-01'
     OR (SELECT count(*) FROM public.orders WHERE branch_id=b AND table_reference='TABLE-01')<>2
     OR (SELECT count(*) FROM public.orders WHERE branch_id=b AND table_reference='TABLE-01'
          AND status NOT IN ('completed','cancelled','rejected','returned'))<>1
     OR (SELECT count(*) FROM public.payments WHERE idempotency_key=duplicate_table_payment_request::text
          AND amount=100 AND status='succeeded')<>1 THEN
    RAISE EXCEPTION 'POS_DINE_IN_LEGACY_TABLE_RESERVATION_BLOCKED_V2_CREATE: %',result;
  END IF;
  result:=public.flame_chick_sync_pos_order(changed);
  IF result->>'ok'<>'true' OR result->>'already_processed'<>'true'
     OR result->>'status'<>'completed'
     OR (SELECT count(*) FROM public.orders WHERE branch_id=b AND table_reference='TABLE-01')<>2
     OR (SELECT count(*) FROM public.payments WHERE idempotency_key=duplicate_table_payment_request::text)<>1 THEN
    RAISE EXCEPTION 'POS_DINE_IN_SAME_TABLE_FINAL_CREATE_REPLAY_FAILED: %',result;
  END IF;

  -- A Served Dine-in payment can settle the appended full table total at
  -- the same content revision, with exact replay protection.
  changed:=jsonb_set(
    jsonb_set(
      jsonb_set(payload,'{local_revision}',to_jsonb(4),true),
      '{notes}',to_jsonb('valid later revision'::text),true
    ),
    '{request_hash}',to_jsonb(repeat('8',64)),true
  );
  changed:=jsonb_set(changed,'{subtotal}',to_jsonb(200),true);
  changed:=jsonb_set(changed,'{total}',to_jsonb(200),true);
  changed:=jsonb_set(changed,'{items}',(
    SELECT jsonb_agg(
      jsonb_build_object(
        'line_kind','product','product_id',product,'product_variant_id',variant,'deal_id',NULL,
        'quantity',1,'product_name_snapshot','QA POS Product','variant_label_snapshot','Regular',
        'deal_title_snapshot',NULL,'unit_price_snapshot',100,'line_total',100,'item_notes',NULL,
        'item_snapshot',jsonb_build_object('schemaVersion',3,'publicationId',publication,'source','server_v3_pricing'),
        'modifiers','[]'::jsonb,'components','[]'::jsonb
      ) ORDER BY line_number
    ) FROM public.order_items WHERE order_id=v_dine_order_id
  ),true);
  changed:=jsonb_set(changed,'{actor_user_id}',to_jsonb(manager::text),true);
  changed:=jsonb_set(changed,'{request_hash}',to_jsonb(repeat('8',64)),true);
  changed:=jsonb_set(changed,'{payment}',jsonb_build_object(
    'request_id',dine_payment_request,'amount',200,'payment_method','cash'
  ),true);
  result:=public.flame_chick_sync_pos_order(changed);
  IF result->>'ok'<>'true' OR result->>'local_revision'<>'4'
     OR result->>'status'<>'completed' OR result->>'payment_status'<>'paid'
     OR (result->>'paid_amount')::numeric<>200 OR (result->>'balance_due')::numeric<>0
     OR (SELECT local_revision FROM public.orders WHERE id=v_dine_order_id)<>4
     OR (SELECT count(*) FROM public.payments WHERE order_id=v_dine_order_id
          AND idempotency_key=dine_payment_request::text AND amount=200
          AND payment_method='cash' AND status='succeeded')<>1
     OR NOT EXISTS(SELECT 1 FROM public.order_status_history
          WHERE order_id=v_dine_order_id AND action='payment_collection_completed')
     OR EXISTS(SELECT 1 FROM public.orders WHERE branch_id=b AND table_reference='TABLE-01'
          AND status NOT IN ('completed','cancelled','rejected','returned')) THEN
    RAISE EXCEPTION 'POS_DINE_IN_SERVED_PAYMENT_FAILED: %',result;
  END IF;
  result:=public.flame_chick_sync_pos_order(changed);
  IF result->>'ok'<>'true' OR result->>'already_processed'<>'true'
     OR result->>'status'<>'completed' OR result->>'payment_status'<>'paid'
     OR (SELECT count(*) FROM public.payments WHERE order_id=v_dine_order_id)<>1
     OR (SELECT count(*) FROM public.order_items WHERE order_id=v_dine_order_id)<>2
     OR (SELECT count(*) FROM public.order_status_history WHERE order_id=v_dine_order_id
          AND action='payment_collection_completed')<>1 THEN
    RAISE EXCEPTION 'POS_DINE_IN_SERVED_PAYMENT_REPLAY_FAILED: %',result;
  END IF;

  -- Add items and collect the full balance in one atomic Production command.
  payload:=jsonb_set(payload,'{local_order_id}',to_jsonb(atomic_local::text),true);
  payload:=jsonb_set(payload,'{idempotency_key}',to_jsonb('flame-chick-pos-'||atomic_local::text),true);
  payload:=jsonb_set(payload,'{request_hash}',to_jsonb(repeat('b',64)),true);
  payload:=jsonb_set(payload,'{local_revision}',to_jsonb(1),true);
  payload:=jsonb_set(payload,'{table_reference}',to_jsonb('TABLE-03'::text),true);
  payload:=jsonb_set(payload,'{table_label_snapshot}',to_jsonb('Table 3'::text),true);
  result:=public.flame_chick_sync_pos_order(payload);
  IF result->>'ok'<>'true' OR result->>'status'<>'new' THEN
    RAISE EXCEPTION 'POS_DINE_IN_ATOMIC_FIXTURE_CREATE_FAILED: %',result;
  END IF;
  atomic_order_id:=(result->>'order_id')::uuid;
  status_payload:=jsonb_build_object(
    'order_id',atomic_order_id,'actor_user_id',cashier,'request_id',atomic_status_request,
    'to_status','accepted'
  );
  result:=public.flame_chick_update_order_status(status_payload);
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'POS_DINE_IN_ATOMIC_ACCEPT_FAILED: %',result; END IF;
  changed:=jsonb_set(status_payload,'{to_status}',to_jsonb('preparing'::text),true);
  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()),true);
  result:=public.flame_chick_update_order_status(changed);
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'POS_DINE_IN_ATOMIC_PREPARING_FAILED: %',result; END IF;
  changed:=jsonb_set(changed,'{to_status}',to_jsonb('ready'::text),true);
  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()),true);
  result:=public.flame_chick_update_order_status(changed);
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'POS_DINE_IN_ATOMIC_READY_FAILED: %',result; END IF;
  changed:=jsonb_set(changed,'{to_status}',to_jsonb('served'::text),true);
  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()),true);
  result:=public.flame_chick_update_order_status(changed);
  IF result->>'ok'<>'true' OR result->>'status'<>'served' THEN
    RAISE EXCEPTION 'POS_DINE_IN_ATOMIC_SERVED_FAILED: %',result;
  END IF;

  changed:=jsonb_set(payload,'{local_revision}',to_jsonb(2),true);
  changed:=jsonb_set(changed,'{request_hash}',to_jsonb(repeat('c',64)),true);
  changed:=jsonb_set(changed,'{subtotal}',to_jsonb(100),true);
  changed:=jsonb_set(changed,'{total}',to_jsonb(100),true);
  changed:=jsonb_set(changed,'{amendment_mode}',to_jsonb('append'::text),true);
  changed:=jsonb_set(changed,'{base_server_revision}',to_jsonb(1),true);
  changed:=jsonb_set(changed,'{full_order_subtotal}',to_jsonb(200),true);
  changed:=jsonb_set(changed,'{full_order_total}',to_jsonb(200),true);
  changed:=jsonb_set(changed,'{amendment_request_id}',to_jsonb(atomic_amendment_request::text),true);
  changed:=jsonb_set(changed,'{payment}',jsonb_build_object(
    'request_id',atomic_payment_request,'amount',200,'payment_method','cash'
  ),true);
  result:=public.flame_chick_sync_pos_order(changed);
  IF result->>'ok'<>'true' OR result->>'already_processed'<>'false'
     OR result->>'local_revision'<>'2' OR result->>'status'<>'completed'
     OR result->>'payment_status'<>'paid'
     OR (result->>'subtotal')::numeric<>200 OR (result->>'total')::numeric<>200
     OR (result->>'paid_amount')::numeric<>200 OR (result->>'balance_due')::numeric<>0
     OR result->>'amendment_request_id'<>atomic_amendment_request::text
     OR result->>'request_id'<>atomic_payment_request::text
     OR (result->>'amount')::numeric<>200 OR result->>'payment_method'<>'cash'
     OR COALESCE(result->>'payment_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     OR (SELECT count(*) FROM public.order_items WHERE order_id=atomic_order_id)<>2
     OR (SELECT sum(line_total) FROM public.order_items WHERE order_id=atomic_order_id)<>200
     OR (SELECT count(*) FROM public.payments WHERE order_id=atomic_order_id
          AND idempotency_key=atomic_payment_request::text AND amount=200 AND status='succeeded')<>1
     OR (SELECT count(*) FROM public.order_status_history WHERE order_id=atomic_order_id
          AND action='pos_dine_in_items_added')<>1
     OR (SELECT count(*) FROM public.order_status_history WHERE order_id=atomic_order_id
          AND action='payment_collection_completed')<>1 THEN
    RAISE EXCEPTION 'POS_DINE_IN_APPEND_AND_PAY_ATOMIC_FAILED: %',result;
  END IF;

  -- A different authorized cashier/manager can retry the exact payment request;
  -- the exact revision and payment ID acknowledge without creating duplicates.
  changed:=jsonb_set(changed,'{actor_user_id}',to_jsonb(manager::text),true);
  result:=public.flame_chick_sync_pos_order(changed);
  IF result->>'ok'<>'true' OR result->>'already_processed'<>'true'
     OR result->>'status'<>'completed' OR result->>'payment_status'<>'paid'
     OR result->>'amendment_request_id'<>atomic_amendment_request::text
     OR result->>'request_id'<>atomic_payment_request::text
     OR (result->>'amount')::numeric<>200 OR result->>'payment_method'<>'cash'
     OR COALESCE(result->>'payment_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     OR (SELECT count(*) FROM public.order_items WHERE order_id=atomic_order_id)<>2
     OR (SELECT count(*) FROM public.payments WHERE order_id=atomic_order_id)<>1
     OR (SELECT count(*) FROM public.order_status_history WHERE order_id=atomic_order_id
          AND action='pos_dine_in_items_added')<>1
     OR (SELECT count(*) FROM public.order_status_history WHERE order_id=atomic_order_id
          AND action='payment_collection_completed')<>1 THEN
    RAISE EXCEPTION 'POS_DINE_IN_APPEND_AND_PAY_CROSS_STAFF_REPLAY_FAILED: %',result;
  END IF;

  -- A different append UUID at the already-used content revision cannot be
  -- echoed as a false acknowledgement for the previously committed append.
  request_mismatch_payload:=jsonb_set(changed,'{amendment_request_id}',to_jsonb(gen_random_uuid()::text),true);
  result:=public.flame_chick_sync_pos_order(request_mismatch_payload);
  IF result->>'ok'<>'false'
     OR result#>>'{error,code}'<>'POS_DINE_IN_APPEND_REQUEST_MISMATCH'
     OR (SELECT count(*) FROM public.order_items WHERE order_id=atomic_order_id)<>2
     OR (SELECT count(*) FROM public.payments WHERE order_id=atomic_order_id)<>1 THEN
    RAISE EXCEPTION 'POS_DINE_IN_APPEND_WRONG_REQUEST_ID_NOT_REJECTED: %',result;
  END IF;

  -- Rider is not authorized to create/synchronize an order, even if the
  -- service-only database function is called directly with that actor.
  changed:=jsonb_set(payload,'{actor_user_id}',to_jsonb(rider::text),true);
  result:=public.flame_chick_sync_pos_order(changed);
  IF result->>'ok'<>'false' OR result#>>'{error,code}'<>'POS_STAFF_REQUIRED' THEN
    RAISE EXCEPTION 'POS_RIDER_SYNC_ROLE_NOT_REJECTED: %',result;
  END IF;

  -- Takeaway walk-in with no phone can be paid at POS. The payment entry is
  -- separate from initial order state and uses a stable payment request ID.
  payload:=jsonb_build_object(
    'source','pos','restaurant_id',r,'branch_id',b,'actor_user_id',cashier,
    'local_order_id',pickup_local::text,'idempotency_key','flame-chick-pos-'||pickup_local::text,
    'request_hash',repeat('4',64),'local_revision',1,
    'fulfillment_type','pickup','customer_name','Takeaway Walk-in','customer_phone',NULL,
    'catalog_publication_id',publication,'catalog_version',1,
    'subtotal',100,'delivery_fee',0,'total',100,
    'items',jsonb_build_array(jsonb_build_object(
      'line_kind','product','product_id',product,'product_variant_id',variant,'deal_id',NULL,
      'quantity',1,'product_name_snapshot','QA POS Product','variant_label_snapshot','Regular',
      'deal_title_snapshot',NULL,'unit_price_snapshot',100,'line_total',100,'item_notes',NULL,
      'item_snapshot',jsonb_build_object('schemaVersion',3,'publicationId',publication),
      'modifiers','[]'::jsonb,'components','[]'::jsonb
    )),
    'payment',jsonb_build_object('request_id',payment_request,'amount',100,'payment_method','card')
  );
  result:=public.flame_chick_sync_pos_order(payload);
  IF result->>'ok'<>'true' OR result->>'status'<>'completed' OR result->>'payment_status'<>'paid'
     OR result->>'fulfillment_type'<>'pickup'
     OR (SELECT count(*) FROM public.payments WHERE order_id=(result->>'order_id')::uuid AND payment_method='card')<>1 THEN
    RAISE EXCEPTION 'POS_TAKEAWAY_CARD_COLLECTION_FAILED: %',result;
  END IF;
  pickup_order_id:=(result->>'order_id')::uuid;
  result:=public.flame_chick_sync_pos_order(payload);
  IF result->>'ok'<>'true' OR (result->>'order_id')::uuid<>pickup_order_id
     OR (SELECT count(*) FROM public.payments WHERE order_id=pickup_order_id)<>1 THEN
    RAISE EXCEPTION 'POS_TAKEAWAY_PAYMENT_REPLAY_FAILED: %',result;
  END IF;

  -- Delivery: server-verified listed-area fee is persisted; a delivery task is
  -- created and order stays unpaid until rider delivers and cashier collects.
  payload:=jsonb_build_object(
    'source','pos','restaurant_id',r,'branch_id',b,'actor_user_id',cashier,
    'local_order_id',delivery_local::text,'idempotency_key','flame-chick-pos-'||delivery_local::text,
    'request_hash',repeat('5',64),'local_revision',1,
    'fulfillment_type','delivery','customer_name','Delivery QA Customer','customer_phone','03000000000',
    'catalog_publication_id',publication,'catalog_version',1,
    'subtotal',100,'delivery_fee',50,'total',150,
    'delivery',jsonb_build_object('selection_type','listed_area','area_id',area,
      'address','100 QA Road, Karachi','instructions','Ring the bell'),
    'items',jsonb_build_array(jsonb_build_object(
      'line_kind','product','product_id',product,'product_variant_id',variant,'deal_id',NULL,
      'quantity',1,'product_name_snapshot','QA POS Product','variant_label_snapshot','Regular',
      'deal_title_snapshot',NULL,'unit_price_snapshot',100,'line_total',100,'item_notes',NULL,
      'item_snapshot',jsonb_build_object('schemaVersion',3,'publicationId',publication),
      'modifiers','[]'::jsonb,'components','[]'::jsonb
    ))
  );
  result:=public.flame_chick_sync_pos_order(payload);
  IF result->>'ok'<>'true' OR result->>'status'<>'new' OR result->>'payment_status'<>'unpaid'
     OR result->>'fulfillment_type'<>'delivery' OR (result->>'balance_due')::numeric<>150
     OR (SELECT count(*) FROM public.delivery_tasks WHERE order_id=(result->>'order_id')::uuid AND status='dispatch_pending')<>1
     OR (result->>'delivery_fee_manual_override') IS NOT NULL
     OR (result->>'delivery_fee_configured_area_snapshot')::numeric<>50
     OR (SELECT delivery_fee_configured_area_snapshot FROM public.orders WHERE id=(result->>'order_id')::uuid)<>50 THEN
    RAISE EXCEPTION 'POS_DELIVERY_CREATE_FAILED_OR_CONFIGURED_FEE_NOT_SNAPSHOTTED: %',result;
  END IF;
  delivery_order_id:=(result->>'order_id')::uuid;

  -- An explicit manual zero is a real override, not a missing value. It
  -- replaces the configured Rs. 50 fee while retaining the Rs. 50 audit snapshot.
  changed:=jsonb_set(payload,'{local_order_id}',to_jsonb(manual_delivery_local::text),true);
  changed:=jsonb_set(changed,'{idempotency_key}',to_jsonb('flame-chick-pos-'||manual_delivery_local::text),true);
  changed:=jsonb_set(changed,'{request_hash}',to_jsonb(repeat('6',64)),true);
  changed:=jsonb_set(changed,'{delivery,manual_fee_override}',to_jsonb(0),true);
  changed:=jsonb_set(changed,'{delivery,fee_snapshot}',to_jsonb(50),true);
  changed:=jsonb_set(changed,'{delivery_fee}',to_jsonb(0),true);
  changed:=jsonb_set(changed,'{total}',to_jsonb(100),true);
  result:=public.flame_chick_sync_pos_order(changed);
  IF result->>'ok'<>'true'
     OR (result->>'delivery_fee')::numeric<>0
     OR (result->>'total')::numeric<>100
     OR (result->>'delivery_fee_manual_override')::numeric<>0
     OR (result->>'delivery_fee_configured_area_snapshot')::numeric<>50
     OR (SELECT delivery_fee FROM public.orders WHERE local_order_id=manual_delivery_local::text)<>0
     OR (SELECT delivery_area_fee_snapshot FROM public.orders WHERE local_order_id=manual_delivery_local::text)<>0
     OR (SELECT delivery_fee_manual_override FROM public.orders WHERE local_order_id=manual_delivery_local::text)<>0
     OR (SELECT delivery_fee_configured_area_snapshot FROM public.orders WHERE local_order_id=manual_delivery_local::text)<>50
     OR (SELECT total FROM public.orders WHERE local_order_id=manual_delivery_local::text)<>100 THEN
    RAISE EXCEPTION 'POS_MANUAL_DELIVERY_ZERO_OVERRIDE_FAILED: %',result;
  END IF;
  manual_delivery_order_id:=(result->>'order_id')::uuid;

  -- Manual override and Free Delivery are mutually exclusive.
  changed:=jsonb_set(changed,'{delivery,free_delivery}',to_jsonb(true),true);
  changed:=jsonb_set(changed,'{delivery_fee_waived}',to_jsonb(true),true);
  result:=public.flame_chick_sync_pos_order(changed);
  IF result->>'ok'<>'false'
     OR result#>>'{error,code}'<>'POS_DELIVERY_MANUAL_OVERRIDE_CONFLICT'
     OR (SELECT count(*) FROM public.orders WHERE local_order_id=manual_delivery_local::text)<>1 THEN
    RAISE EXCEPTION 'POS_MANUAL_DELIVERY_FREE_CONFLICT_NOT_REJECTED: %',result;
  END IF;

  -- Staff can take over an accepted Rider delivery and progress it without
  -- opening the Rider app. The same task/order row locks protect both actors.
  SELECT id INTO v_delivery_task_id FROM public.delivery_tasks WHERE order_id=delivery_order_id;
  status_payload:=jsonb_build_object(
    'order_id',delivery_order_id,'actor_user_id',cashier,'request_id',gen_random_uuid(),'to_status','accepted'
  );
  result:=public.flame_chick_update_order_status(status_payload);
  IF result->>'ok'<>'true' OR result->>'status'<>'accepted' THEN
    RAISE EXCEPTION 'POS_DELIVERY_MANUAL_ACCEPTED_FIXTURE_FAILED: %',result;
  END IF;
  changed:=jsonb_set(status_payload,'{to_status}',to_jsonb('preparing'::text),true);
  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()),true);
  result:=public.flame_chick_update_order_status(changed);
  IF result->>'ok'<>'true' OR result->>'status'<>'preparing' THEN
    RAISE EXCEPTION 'POS_DELIVERY_MANUAL_PREPARING_FIXTURE_FAILED: %',result;
  END IF;
  changed:=jsonb_set(changed,'{to_status}',to_jsonb('ready'::text),true);
  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()),true);
  result:=public.flame_chick_update_order_status(changed);
  IF result->>'ok'<>'true' OR result->>'status'<>'ready' THEN
    RAISE EXCEPTION 'POS_DELIVERY_MANUAL_READY_FIXTURE_FAILED: %',result;
  END IF;

  IF (SELECT status FROM public.orders WHERE id=delivery_order_id)<>'ready' THEN
    RAISE EXCEPTION 'POS_DELIVERY_MANUAL_ORDER_NOT_READY';
  END IF;
  result:=public.flame_chick_manage_delivery(jsonb_build_object(
    'action','manual_start','delivery_task_id',v_delivery_task_id,
    'actor_user_id',rider,'request_id',gen_random_uuid()
  ));
  IF result->>'ok'<>'false' OR result#>>'{error,code}'<>'DELIVERY_STAFF_ROLE_REQUIRED' THEN
    RAISE EXCEPTION 'POS_DELIVERY_MANUAL_RIDER_ROLE_NOT_REJECTED: %',result;
  END IF;

  -- Create an accepted Rider assignment to verify takeover closes it and frees
  -- the rider profile before staff can mark the order Delivered.
  delivery_offer_id:=gen_random_uuid();
  delivery_assignment_id:=gen_random_uuid();
  INSERT INTO public.delivery_task_offers(
    id,restaurant_id,branch_id,delivery_task_id,rider_user_id,offer_round,status,
    offered_at,expires_at,responded_at,response_reason,created_by,request_id
  ) VALUES(
    delivery_offer_id,r,b,v_delivery_task_id,rider,1,'accepted',
    manual_offer_now-interval '10 seconds',manual_offer_now+interval '50 seconds',
    manual_offer_now,'Accepted by QA Rider',cashier,gen_random_uuid()
  );
  INSERT INTO public.delivery_assignments(
    id,restaurant_id,branch_id,delivery_task_id,rider_user_id,offer_id,status,
    is_current,assigned_at,accepted_at
  ) VALUES(
    delivery_assignment_id,r,b,v_delivery_task_id,rider,delivery_offer_id,'accepted',
    true,manual_offer_now-interval '10 seconds',manual_offer_now
  );
  UPDATE public.delivery_tasks SET status='accepted',assigned_at=clock_timestamp()
  WHERE id=v_delivery_task_id;
  result:=public.flame_chick_manage_delivery(jsonb_build_object(
    'action','picked_up','delivery_task_id',v_delivery_task_id,
    'actor_user_id',rider,'request_id',gen_random_uuid()
  ));
  IF result->>'ok'<>'true' OR result->>'task_status'<>'out_for_delivery'
     OR (SELECT status FROM public.orders WHERE id=delivery_order_id)<>'out_for_delivery' THEN
    RAISE EXCEPTION 'POS_DELIVERY_MANUAL_RIDER_PICKUP_FIXTURE_FAILED: %',result;
  END IF;

  result:=public.flame_chick_manage_delivery(jsonb_build_object(
    'action','manual_delivered','delivery_task_id',v_delivery_task_id,
    'actor_user_id',cashier,'request_id',gen_random_uuid()
  ));
  IF result->>'ok'<>'false' OR result#>>'{error,code}'<>'DELIVERY_MANUAL_TAKEOVER_REQUIRED' THEN
    RAISE EXCEPTION 'POS_DELIVERY_MANUAL_RIDER_TAKEOVER_REQUIRED_NOT_ENFORCED: %',result;
  END IF;

  manual_start_request:=gen_random_uuid();
  result:=public.flame_chick_manage_delivery(jsonb_build_object(
    'action','manual_start','delivery_task_id',v_delivery_task_id,
    'actor_user_id',cashier,'request_id',manual_start_request,
    'reason','Cashier took over delivery after rider assignment.'
  ));
  IF result->>'ok'<>'true' OR result->>'task_status'<>'out_for_delivery'
     OR result->>'order_status'<>'out_for_delivery' OR result->>'delivery_mode'<>'staff_manual'
     OR result->>'assignment_ended'<>'true'
     OR (SELECT status FROM public.delivery_tasks WHERE id=v_delivery_task_id)<>'out_for_delivery'
     OR (SELECT status FROM public.orders WHERE id=delivery_order_id)<>'out_for_delivery'
     OR (SELECT status FROM public.delivery_assignments WHERE id=delivery_assignment_id)<>'reassigned'
     OR (SELECT is_current FROM public.delivery_assignments WHERE id=delivery_assignment_id)
     OR (SELECT ended_at IS NULL FROM public.delivery_assignments WHERE id=delivery_assignment_id)
     OR (SELECT availability_status FROM public.rider_profiles WHERE user_id=rider AND branch_id=b)<>'available'
     OR NOT EXISTS(SELECT 1 FROM public.order_status_history
       WHERE order_id=delivery_order_id AND action='delivery_manual_takeover'
         AND actor_user_id=cashier AND actor_type='staff')
     OR NOT EXISTS(SELECT 1 FROM public.delivery_task_events
       WHERE delivery_task_id=v_delivery_task_id AND event_type='manual_delivery_started'
         AND actor_user_id=cashier AND actor_type='staff') THEN
    RAISE EXCEPTION 'POS_DELIVERY_MANUAL_TAKEOVER_FAILED: %',result;
  END IF;

  -- A late Rider pickup is rejected after the current assignment is ended.
  result:=public.flame_chick_manage_delivery(jsonb_build_object(
    'action','picked_up','delivery_task_id',v_delivery_task_id,
    'actor_user_id',rider,'request_id',gen_random_uuid()
  ));
  IF result->>'ok'<>'false' OR result#>>'{error,code}'<>'RIDER_NOT_CURRENTLY_ASSIGNED'
     OR (SELECT status FROM public.orders WHERE id=delivery_order_id)<>'out_for_delivery' THEN
    RAISE EXCEPTION 'POS_DELIVERY_MANUAL_TAKEOVER_DID_NOT_STOP_RIDER: %',result;
  END IF;

  result:=public.flame_chick_manage_delivery(jsonb_build_object(
    'action','manual_start','delivery_task_id',v_delivery_task_id,
    'actor_user_id',cashier,'request_id',gen_random_uuid()
  ));
  IF result->>'ok'<>'true' OR result->>'already_processed'<>'true'
     OR (SELECT count(*) FROM public.delivery_task_events
       WHERE delivery_task_id=v_delivery_task_id AND event_type='manual_delivery_started')<>1 THEN
    RAISE EXCEPTION 'POS_DELIVERY_MANUAL_START_REPLAY_FAILED: %',result;
  END IF;

  manual_done_request:=gen_random_uuid();
  result:=public.flame_chick_manage_delivery(jsonb_build_object(
    'action','manual_delivered','delivery_task_id',v_delivery_task_id,
    'actor_user_id',cashier,'request_id',manual_done_request,
    'reason','Cashier verified customer handover.'
  ));
  IF result->>'ok'<>'true' OR result->>'task_status'<>'delivered'
     OR result->>'order_status'<>'delivered'
     OR (SELECT status FROM public.orders WHERE id=delivery_order_id)<>'delivered'
     OR NOT EXISTS(SELECT 1 FROM public.order_status_history
       WHERE order_id=delivery_order_id AND action='delivery_manual_delivered'
         AND actor_user_id=cashier AND actor_type='staff')
     OR NOT EXISTS(SELECT 1 FROM public.delivery_task_events
       WHERE delivery_task_id=v_delivery_task_id AND event_type='manual_delivery_delivered'
         AND actor_user_id=cashier AND actor_type='staff') THEN
    RAISE EXCEPTION 'POS_DELIVERY_MANUAL_DELIVERED_FAILED: %',result;
  END IF;
  result:=public.flame_chick_manage_delivery(jsonb_build_object(
    'action','manual_delivered','delivery_task_id',v_delivery_task_id,
    'actor_user_id',cashier,'request_id',gen_random_uuid()
  ));
  IF result->>'ok'<>'true' OR result->>'already_processed'<>'true'
     OR (SELECT count(*) FROM public.delivery_task_events
       WHERE delivery_task_id=v_delivery_task_id AND event_type='manual_delivery_delivered')<>1 THEN
    RAISE EXCEPTION 'POS_DELIVERY_MANUAL_DELIVERED_REPLAY_FAILED: %',result;
  END IF;

  -- Also cover staff-only dispatch when no Rider has ever been assigned.
  staff_only_local:='e1111111-1111-4111-8111-111111111119';
  changed:=jsonb_set(payload,'{local_order_id}',to_jsonb(staff_only_local::text),true);
  changed:=jsonb_set(changed,'{idempotency_key}',to_jsonb('flame-chick-pos-'||staff_only_local::text),true);
  changed:=jsonb_set(changed,'{request_hash}',to_jsonb(repeat('6',64)),true);
  result:=public.flame_chick_sync_pos_order(changed);
  IF result->>'ok'<>'true' OR result->>'fulfillment_type'<>'delivery' THEN
    RAISE EXCEPTION 'POS_DELIVERY_MANUAL_STAFF_ONLY_CREATE_FAILED: %',result;
  END IF;
  staff_only_order_id:=(result->>'order_id')::uuid;
  SELECT id INTO staff_only_task_id FROM public.delivery_tasks WHERE order_id=staff_only_order_id;
  status_payload:=jsonb_build_object(
    'order_id',staff_only_order_id,'actor_user_id',cashier,'request_id',gen_random_uuid(),'to_status','accepted'
  );
  result:=public.flame_chick_update_order_status(status_payload);
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'POS_DELIVERY_MANUAL_STAFF_ONLY_ACCEPT_FAILED: %',result; END IF;
  changed:=jsonb_set(status_payload,'{to_status}',to_jsonb('preparing'::text),true);
  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()),true);
  result:=public.flame_chick_update_order_status(changed);
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'POS_DELIVERY_MANUAL_STAFF_ONLY_PREPARING_FAILED: %',result; END IF;
  changed:=jsonb_set(changed,'{to_status}',to_jsonb('ready'::text),true);
  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()),true);
  result:=public.flame_chick_update_order_status(changed);
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'POS_DELIVERY_MANUAL_STAFF_ONLY_READY_FAILED: %',result; END IF;
  staff_only_offer_id:=gen_random_uuid();
  INSERT INTO public.delivery_task_offers(
    restaurant_id,branch_id,delivery_task_id,rider_user_id,offer_round,status,
    offered_at,expires_at,responded_at,response_reason,created_by,request_id
  ) VALUES(
    r,b,staff_only_task_id,rider,1,'offered',
    staff_offer_now,staff_offer_now+interval '1 minute',NULL,NULL,cashier,gen_random_uuid()
  );
  UPDATE public.delivery_tasks SET status='offering',assigned_at=NULL
  WHERE id=staff_only_task_id;

  result:=public.flame_chick_manage_delivery(jsonb_build_object(
    'action','manual_start','delivery_task_id',staff_only_task_id,
    'actor_user_id',cashier,'request_id',gen_random_uuid()
  ));
  IF result->>'ok'<>'true' OR result->>'delivery_mode'<>'staff_manual'
     OR result->>'offer_withdrawn'<>'true'
     OR (SELECT picked_up_at IS NULL FROM public.delivery_tasks WHERE id=staff_only_task_id)
     OR (SELECT status FROM public.delivery_task_offers WHERE id=staff_only_offer_id)<>'withdrawn'
     OR (SELECT responded_at IS NULL FROM public.delivery_task_offers WHERE id=staff_only_offer_id)
     OR (SELECT count(*) FROM public.delivery_task_events
       WHERE delivery_task_id=staff_only_task_id AND event_type='offer_withdrawn')<>1
     OR (SELECT count(*) FROM public.delivery_assignments
       WHERE delivery_task_id=staff_only_task_id AND is_current)<>0 THEN
    RAISE EXCEPTION 'POS_DELIVERY_MANUAL_STAFF_ONLY_START_FAILED: %',result;
  END IF;
  result:=public.flame_chick_manage_delivery(jsonb_build_object(
    'action','manual_delivered','delivery_task_id',staff_only_task_id,
    'actor_user_id',cashier,'request_id',gen_random_uuid()
  ));
  IF result->>'ok'<>'true' OR result->>'order_status'<>'delivered'
     OR (SELECT status FROM public.orders WHERE id=staff_only_order_id)<>'delivered' THEN
    RAISE EXCEPTION 'POS_DELIVERY_MANUAL_STAFF_ONLY_DELIVER_FAILED: %',result;
  END IF;

  -- Rider delivery is not payment collection. Once Delivered, Cashier collection
  -- records Bank and only then completes the order and creates its history event.
  result:=public.flame_chick_collect_order_payment(jsonb_build_object(
    'order_id',delivery_order_id,'actor_user_id',cashier,'request_id',req,
    'amount',150,'payment_method','bank'
  ));
  IF result->>'ok'<>'true' OR result->>'completed'<>'true'
     OR result->>'order_id'<>delivery_order_id::text OR result->>'request_id'<>req::text
     OR (result->>'amount')::numeric<>150 OR result->>'payment_method'<>'bank'
     OR COALESCE(result->>'payment_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     OR (result->>'paid_amount')::numeric<>150 OR (result->>'balance_due')::numeric<>0
     OR result->>'order_status'<>'completed' OR result->>'payment_status'<>'paid'
     OR (SELECT status FROM public.orders WHERE id=delivery_order_id)<>'completed'
     OR (SELECT count(*) FROM public.payments WHERE order_id=delivery_order_id AND payment_method='bank')<>1
     OR NOT EXISTS(SELECT 1 FROM public.order_status_history WHERE order_id=delivery_order_id AND action='payment_collection_completed') THEN
    RAISE EXCEPTION 'POS_DELIVERY_BANK_COLLECTION_FAILED: %',result;
  END IF;
  result:=public.flame_chick_collect_order_payment(jsonb_build_object(
    'order_id',delivery_order_id,'actor_user_id',cashier,'request_id',req,
    'amount',150,'payment_method','bank'
  ));
  IF result->>'ok'<>'true' OR result->>'already_processed'<>'true'
     OR result->>'order_id'<>delivery_order_id::text OR result->>'request_id'<>req::text
     OR (result->>'amount')::numeric<>150 OR result->>'payment_method'<>'bank'
     OR COALESCE(result->>'payment_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     OR result->>'completed'<>'true' OR result->>'order_status'<>'completed'
     OR result->>'payment_status'<>'paid'
     OR (result->>'paid_amount')::numeric<>150 OR (result->>'balance_due')::numeric<>0
     OR (SELECT count(*) FROM public.payments WHERE order_id=delivery_order_id)<>1 THEN
    RAISE EXCEPTION 'POS_DELIVERY_PAYMENT_REPLAY_FAILED: %',result;
  END IF;

  -- Website Takeaway follows the kitchen progression without a delivery task
  -- or Rider dependency. A Ready handover collects payment and completes it.
  payload:=jsonb_build_object(
    'source','pos','restaurant_id',r,'branch_id',b,'actor_user_id',cashier,
    'local_order_id',takeaway_handover_local::text,
    'idempotency_key','flame-chick-pos-'||takeaway_handover_local::text,
    'request_hash',repeat('a',64),'local_revision',1,
    'fulfillment_type','pickup','customer_name','QA Takeaway Handover','customer_phone','03000000000',
    'catalog_publication_id',publication,'catalog_version',1,
    'subtotal',100,'delivery_fee',0,'total',100,
    'items',jsonb_build_array(jsonb_build_object(
      'line_kind','product','product_id',product,'product_variant_id',variant,'deal_id',NULL,
      'quantity',1,'product_name_snapshot','QA POS Product','variant_label_snapshot','Regular',
      'deal_title_snapshot',NULL,'unit_price_snapshot',100,'line_total',100,'item_notes',NULL,
      'item_snapshot',jsonb_build_object('schemaVersion',3,'publicationId',publication),
      'modifiers','[]'::jsonb,'components','[]'::jsonb
    ))
  );
  result:=public.flame_chick_sync_pos_order(payload);
  IF result->>'ok'<>'true' OR result->>'fulfillment_type'<>'pickup'
     OR result->>'status'<>'new' OR result->>'payment_status'<>'unpaid' THEN
    RAISE EXCEPTION 'POS_TAKEAWAY_HANDOVER_CREATE_FAILED: %',result;
  END IF;
  takeaway_handover_order_id:=(result->>'order_id')::uuid;
  IF EXISTS(SELECT 1 FROM public.delivery_tasks WHERE order_id=takeaway_handover_order_id) THEN
    RAISE EXCEPTION 'POS_TAKEAWAY_HANDOVER_CREATED_DELIVERY_TASK';
  END IF;
  status_payload:=jsonb_build_object('order_id',takeaway_handover_order_id,
    'actor_user_id',cashier,'request_id',gen_random_uuid(),'to_status','accepted');
  result:=public.flame_chick_update_order_status(status_payload);
  IF result->>'ok'<>'true' OR result->>'status'<>'accepted' THEN
    RAISE EXCEPTION 'POS_TAKEAWAY_HANDOVER_ACCEPT_FAILED: %',result;
  END IF;
  changed:=jsonb_set(status_payload,'{to_status}',to_jsonb('preparing'::text),true);
  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()),true);
  result:=public.flame_chick_update_order_status(changed);
  IF result->>'ok'<>'true' OR result->>'status'<>'preparing' THEN
    RAISE EXCEPTION 'POS_TAKEAWAY_HANDOVER_PREPARING_FAILED: %',result;
  END IF;
  changed:=jsonb_set(changed,'{to_status}',to_jsonb('ready'::text),true);
  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()),true);
  result:=public.flame_chick_update_order_status(changed);
  IF result->>'ok'<>'true' OR result->>'status'<>'ready' THEN
    RAISE EXCEPTION 'POS_TAKEAWAY_HANDOVER_READY_FAILED: %',result;
  END IF;
  result:=public.flame_chick_collect_order_payment(jsonb_build_object(
    'order_id',takeaway_handover_order_id,'actor_user_id',cashier,
    'request_id',takeaway_handover_request,'amount',100,'payment_method','cash'
  ));
  IF result->>'ok'<>'true' OR result->>'completed'<>'true'
     OR result->>'fulfillment_type'<>'pickup' OR result->>'order_status'<>'completed'
     OR result->>'payment_status'<>'paid' OR (result->>'paid_amount')::numeric<>100
     OR (result->>'balance_due')::numeric<>0
     OR (SELECT status FROM public.orders WHERE id=takeaway_handover_order_id)<>'completed'
     OR (SELECT count(*) FROM public.payments WHERE order_id=takeaway_handover_order_id
          AND idempotency_key=takeaway_handover_request::text
          AND payment_method='cash' AND status='succeeded')<>1
     OR NOT EXISTS(SELECT 1 FROM public.order_status_history
          WHERE order_id=takeaway_handover_order_id AND from_status='ready'
            AND to_status='completed' AND action='payment_collection_completed') THEN
    RAISE EXCEPTION 'POS_TAKEAWAY_HANDOVER_PAYMENT_FAILED: %',result;
  END IF;
  result:=public.flame_chick_collect_order_payment(jsonb_build_object(
    'order_id',takeaway_handover_order_id,'actor_user_id',cashier,
    'request_id',takeaway_handover_request,'amount',100,'payment_method','cash'
  ));
  IF result->>'ok'<>'true' OR result->>'already_processed'<>'true'
     OR result->>'fulfillment_type'<>'pickup' OR result->>'order_status'<>'completed'
     OR (SELECT count(*) FROM public.payments WHERE order_id=takeaway_handover_order_id)<>1
     OR (SELECT count(*) FROM public.order_status_history
          WHERE order_id=takeaway_handover_order_id AND action='payment_collection_completed')<>1 THEN
    RAISE EXCEPTION 'POS_TAKEAWAY_HANDOVER_PAYMENT_REPLAY_FAILED: %',result;
  END IF;

  -- Partial payment leaves a Takeaway Ready for the remaining balance.
  payload:=jsonb_set(payload,'{local_order_id}',to_jsonb(takeaway_partial_local::text),true);
  payload:=jsonb_set(payload,'{idempotency_key}',to_jsonb('flame-chick-pos-'||takeaway_partial_local::text),true);
  payload:=jsonb_set(payload,'{request_hash}',to_jsonb(repeat('b',64)),true);
  result:=public.flame_chick_sync_pos_order(payload);
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'POS_TAKEAWAY_PARTIAL_CREATE_FAILED: %',result; END IF;
  takeaway_partial_order_id:=(result->>'order_id')::uuid;
  status_payload:=jsonb_build_object('order_id',takeaway_partial_order_id,
    'actor_user_id',cashier,'request_id',gen_random_uuid(),'to_status','accepted');
  result:=public.flame_chick_update_order_status(status_payload);
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'POS_TAKEAWAY_PARTIAL_ACCEPT_FAILED: %',result; END IF;
  changed:=jsonb_set(status_payload,'{to_status}',to_jsonb('preparing'::text),true);
  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()),true);
  result:=public.flame_chick_update_order_status(changed);
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'POS_TAKEAWAY_PARTIAL_PREPARING_FAILED: %',result; END IF;
  changed:=jsonb_set(changed,'{to_status}',to_jsonb('ready'::text),true);
  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()),true);
  result:=public.flame_chick_update_order_status(changed);
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'POS_TAKEAWAY_PARTIAL_READY_FAILED: %',result; END IF;
  result:=public.flame_chick_collect_order_payment(jsonb_build_object(
    'order_id',takeaway_partial_order_id,'actor_user_id',cashier,
    'request_id',takeaway_partial_request,'amount',40,'payment_method','card'
  ));
  IF result->>'ok'<>'true' OR result->>'completed'<>'false'
     OR result->>'fulfillment_type'<>'pickup' OR result->>'order_status'<>'ready'
     OR result->>'payment_status'<>'partially_paid'
     OR (result->>'paid_amount')::numeric<>40 OR (result->>'balance_due')::numeric<>60
     OR (SELECT status FROM public.orders WHERE id=takeaway_partial_order_id)<>'ready'
     OR (SELECT count(*) FROM public.payments WHERE order_id=takeaway_partial_order_id)<>1 THEN
    RAISE EXCEPTION 'POS_TAKEAWAY_PARTIAL_PAYMENT_FAILED: %',result;
  END IF;
END;
$behavior$;


-- Dedicated payment-only settlement: an existing server-linked Dine-in order
-- is settled without re-submitting order content or incrementing its revision.
DO $dinein_payment_only$
DECLARE
  r uuid:=current_setting('qa.pos.restaurant_id')::uuid;
  b uuid:=current_setting('qa.pos.branch_id')::uuid;
  cashier uuid:=current_setting('qa.pos.cashier_id')::uuid;
  manager uuid:=current_setting('qa.pos.manager_id')::uuid;
  rider uuid:=current_setting('qa.pos.rider_id')::uuid;
  product uuid:=current_setting('qa.pos.product_id')::uuid;
  variant uuid:=current_setting('qa.pos.variant_id')::uuid;
  publication uuid:=current_setting('qa.pos.publication_id')::uuid;
  local_id uuid:='e1111111-1111-4111-8111-111111111117';
  second_local_id uuid:='e1111111-1111-4111-8111-111111111118';
  payment_request uuid:='f1111111-1111-4111-8111-111111111111';
  status_request uuid:='f2222222-2222-4222-8222-222222222221';
  v_order_id uuid;
  v_second_order_id uuid;
  v_local_revision bigint;
  v_second_revision bigint;
  item_count bigint;
  result jsonb;
  pay_payload jsonb;
  order_payload jsonb;
  changed jsonb;
  expected_total numeric:=100;
BEGIN
  order_payload:=jsonb_build_object(
    'source','pos','restaurant_id',r,'branch_id',b,'actor_user_id',cashier,
    'local_order_id',local_id::text,
    'idempotency_key','flame-chick-pos-'||local_id::text,
    'request_hash',repeat('a',64),'local_revision',5,
    'pos_created_at',clock_timestamp()-interval '5 minutes',
    'fulfillment_type','dine_in','customer_name','Dine-in Payment-only QA','customer_phone',NULL,
    'table_reference','TABLE-04','table_label_snapshot','Table 4',
    'catalog_publication_id',publication,'catalog_version',1,
    'subtotal',expected_total,'delivery_fee',0,'total',expected_total,
    'items',jsonb_build_array(jsonb_build_object(
      'line_kind','product','product_id',product,'product_variant_id',variant,'deal_id',NULL,
      'quantity',1,'product_name_snapshot','QA POS Product','variant_label_snapshot','Regular',
      'deal_title_snapshot',NULL,'unit_price_snapshot',expected_total,'line_total',expected_total,
      'item_notes',NULL,
      'item_snapshot',jsonb_build_object('schemaVersion',3,'publicationId',publication,'source','server_v3_pricing'),
      'modifiers','[]'::jsonb,'components','[]'::jsonb
    ))
  );
  result:=public.flame_chick_sync_pos_order(order_payload);
  IF result->>'ok'<>'true' OR result->>'status'<>'new' THEN
    RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_FIXTURE_CREATE_FAILED: %',result;
  END IF;
  v_order_id:=(result->>'order_id')::uuid;
  v_local_revision:=(result->>'local_revision')::bigint;
  SELECT count(*) INTO item_count FROM public.order_items WHERE order_id=v_order_id;

  -- Complete the normal kitchen lifecycle. The settlement RPC must allow a
  -- Served but unpaid Dine-in check and must not change its accepted revision.
  result:=public.flame_chick_update_order_status(jsonb_build_object(
    'order_id',v_order_id,'actor_user_id',cashier,'request_id',status_request,'to_status','accepted'
  ));
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_ACCEPT_FAILED: %',result; END IF;
  result:=public.flame_chick_update_order_status(jsonb_build_object(
    'order_id',v_order_id,'actor_user_id',cashier,'request_id',gen_random_uuid(),'to_status','preparing'
  ));
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_PREPARING_FAILED: %',result; END IF;
  result:=public.flame_chick_update_order_status(jsonb_build_object(
    'order_id',v_order_id,'actor_user_id',cashier,'request_id',gen_random_uuid(),'to_status','ready'
  ));
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_READY_FAILED: %',result; END IF;
  result:=public.flame_chick_update_order_status(jsonb_build_object(
    'order_id',v_order_id,'actor_user_id',cashier,'request_id',gen_random_uuid(),'to_status','served'
  ));
  IF result->>'ok'<>'true' OR result->>'status'<>'served' THEN
    RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_SERVED_FAILED: %',result;
  END IF;

  pay_payload:=jsonb_build_object(
    'restaurant_id',r,'branch_id',b,'actor_user_id',cashier,
    'order_id',v_order_id,'local_order_id',local_id::text,
    'local_revision',v_local_revision,'request_id',payment_request,
    'amount',expected_total,'payment_method','cash'
  );
  result:=public.flame_chick_pos_settle_dinein_payment(pay_payload);
  IF result->>'ok'<>'true' OR result->>'already_processed'<>'false'
     OR result->>'order_id'<>v_order_id::text
     OR result->>'local_order_id'<>local_id::text
     OR (result->>'local_revision')::bigint<>v_local_revision
     OR result->>'fulfillment_type'<>'dine_in'
     OR result->>'status'<>'completed' OR result->>'payment_status'<>'paid'
     OR (result->>'total')::numeric<>expected_total
     OR (result->>'paid_amount')::numeric<>expected_total
     OR (result->>'balance_due')::numeric<>0
     OR result->>'request_id'<>payment_request::text
     OR result->>'payment_method'<>'cash'
     OR NOT EXISTS(SELECT 1 FROM public.payments WHERE order_id=v_order_id
          AND idempotency_key=payment_request::text AND amount=expected_total
          AND payment_method='cash' AND status='succeeded')
     OR (SELECT local_revision FROM public.orders WHERE id=v_order_id)<>v_local_revision
     OR (SELECT count(*) FROM public.order_items WHERE order_id=v_order_id)<>item_count
     OR (SELECT count(*) FROM public.payments WHERE order_id=v_order_id)<>1
     OR (SELECT count(*) FROM public.order_status_history WHERE order_id=v_order_id
          AND action='payment_collection_completed' AND request_id=payment_request)<>1 THEN
    RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_SETTLEMENT_FAILED: %',result;
  END IF;

  -- Exact replay (e.g. response was lost) returns the same payment, without
  -- inserting another ledger row or completion event.
  result:=public.flame_chick_pos_settle_dinein_payment(pay_payload);
  IF result->>'ok'<>'true' OR result->>'already_processed'<>'true'
     OR result->>'payment_id' IS NULL OR result->>'request_id'<>payment_request::text
     OR (SELECT count(*) FROM public.payments WHERE order_id=v_order_id)<>1
     OR (SELECT count(*) FROM public.order_status_history WHERE order_id=v_order_id
          AND action='payment_collection_completed' AND request_id=payment_request)<>1 THEN
    RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_EXACT_REPLAY_FAILED: %',result;
  END IF;

  -- Same key with changed method or amount is rejected, not treated as a replay.
  changed:=jsonb_set(pay_payload,'{payment_method}',to_jsonb('card'::text),true);
  result:=public.flame_chick_pos_settle_dinein_payment(changed);
  IF result->>'ok'<>'false' OR result#>>'{error,code}'<>'POS_DINE_IN_PAYMENT_IDEMPOTENCY_CONFLICT'
     OR (SELECT count(*) FROM public.payments WHERE order_id=v_order_id)<>1 THEN
    RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_CHANGED_REPLAY_NOT_REJECTED: %',result;
  END IF;

  changed:=jsonb_set(pay_payload,'{amount}',to_jsonb(99),true);
  result:=public.flame_chick_pos_settle_dinein_payment(changed);
  IF result->>'ok'<>'false' OR result#>>'{error,code}'<>'POS_DINE_IN_PAYMENT_IDEMPOTENCY_CONFLICT' THEN
    RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_CHANGED_AMOUNT_NOT_REJECTED: %',result;
  END IF;

  -- Wrong revision and wrong full balance fail before any new collection.
  changed:=jsonb_set(pay_payload,'{request_id}',to_jsonb(gen_random_uuid()::text),true);
  changed:=jsonb_set(changed,'{local_revision}',to_jsonb(v_local_revision+1),true);
  result:=public.flame_chick_pos_settle_dinein_payment(changed);
  IF result->>'ok'<>'false' OR result#>>'{error,code}'<>'POS_DINE_IN_PAYMENT_REVISION_CONFLICT' THEN
    RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_STALE_REVISION_NOT_REJECTED: %',result;
  END IF;
  changed:=jsonb_set(pay_payload,'{request_id}',to_jsonb(gen_random_uuid()::text),true);
  changed:=jsonb_set(changed,'{amount}',to_jsonb(99),true);
  result:=public.flame_chick_pos_settle_dinein_payment(changed);
  IF result->>'ok'<>'false' OR result#>>'{error,code}'<>'POS_DINE_IN_PAYMENT_ORDER_STATE_INVALID' THEN
    -- Once paid, a new request is not allowed. The full-balance guard is
    -- separately covered by a second still-unpaid check below.
    RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_ALREADY_PAID_REQUEST_NOT_REJECTED: %',result;
  END IF;

  -- A request UUID cannot be reused against another order in this branch.
  changed:=jsonb_set(order_payload,'{local_order_id}',to_jsonb(second_local_id::text),true);
  changed:=jsonb_set(changed,'{idempotency_key}',to_jsonb('flame-chick-pos-'||second_local_id::text),true);
  changed:=jsonb_set(changed,'{table_reference}',to_jsonb('TABLE-05'::text),true);
  changed:=jsonb_set(changed,'{table_label_snapshot}',to_jsonb('Table 5'::text),true);
  changed:=jsonb_set(changed,'{request_hash}',to_jsonb(repeat('b',64)),true);
  result:=public.flame_chick_sync_pos_order(changed);
  IF result->>'ok'<>'true' THEN RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_SECOND_ORDER_CREATE_FAILED: %',result; END IF;
  v_second_order_id:=(result->>'order_id')::uuid;
  v_second_revision:=(result->>'local_revision')::bigint;
  changed:=jsonb_build_object(
    'restaurant_id',r,'branch_id',b,'actor_user_id',cashier,
    'order_id',v_second_order_id,'local_order_id',second_local_id::text,
    'local_revision',v_second_revision,'request_id',payment_request,
    'amount',expected_total,'payment_method','cash'
  );
  result:=public.flame_chick_pos_settle_dinein_payment(changed);
  IF result->>'ok'<>'false' OR result#>>'{error,code}'<>'POS_DINE_IN_PAYMENT_IDEMPOTENCY_CONFLICT'
     OR (SELECT payment_status FROM public.orders WHERE id=v_second_order_id)<>'unpaid'
     OR (SELECT status FROM public.orders WHERE id=v_second_order_id)<>'new' THEN
    RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_CROSS_ORDER_REQUEST_REUSE_NOT_REJECTED: %',result;
  END IF;


  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()::text),true);
  changed:=jsonb_set(changed,'{amount}',to_jsonb(99),true);
  result:=public.flame_chick_pos_settle_dinein_payment(changed);
  IF result->>'ok'<>'false' OR result#>>'{error,code}'<>'POS_DINE_IN_PAYMENT_BALANCE_CONFLICT' THEN
    RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_WRONG_FULL_BALANCE_NOT_REJECTED: %',result;
  END IF;

  changed:=jsonb_set(changed,'{request_id}',to_jsonb(gen_random_uuid()::text),true);
  changed:=jsonb_set(changed,'{actor_user_id}',to_jsonb(rider::text),true);
  result:=public.flame_chick_pos_settle_dinein_payment(changed);
  IF result->>'ok'<>'false' OR result#>>'{error,code}'<>'POS_DINE_IN_PAYMENT_STAFF_REQUIRED' THEN
    RAISE EXCEPTION 'POS_DINE_IN_PAYMENT_ONLY_RIDER_NOT_REJECTED: %',result;
  END IF;
END;
$dinein_payment_only$;

ROLLBACK;

DO $cleanup$
BEGIN
  IF EXISTS(SELECT 1 FROM public.restaurants WHERE slug='flame-chick')
     OR EXISTS(SELECT 1 FROM auth.users WHERE email IN('qa-pos-admin@example.invalid','qa-pos-cashier@example.invalid','qa-pos-rider@example.invalid','qa-pos-manager@example.invalid')) THEN
    RAISE EXCEPTION 'POS_SYNC_TEST_FIXTURES_NOT_ROLLED_BACK';
  END IF;
END;
$cleanup$;
