-- Flame Chick Admin drink metadata and branch product/variant availability commands.
-- Draft-only, Admin/Owner-only and audited. No catalog records are seeded.
-- This migration is source-only until an isolated disposable database is available
-- and the complete acceptance suite has passed.

BEGIN;

DO $preflight$
BEGIN
  IF current_user <> 'postgres' OR session_user <> 'postgres' THEN
    RAISE EXCEPTION 'ADMIN_DRINK_BRANCH_COMMANDS_REQUIRE_POSTGRES';
  END IF;
  IF pg_catalog.to_regclass('public.drink_options') IS NULL
     OR pg_catalog.to_regclass('public.products') IS NULL
     OR pg_catalog.to_regclass('public.product_variants') IS NULL
     OR pg_catalog.to_regclass('public.branches') IS NULL
     OR pg_catalog.to_regclass('public.branch_product_availability') IS NULL
     OR pg_catalog.to_regclass('public.branch_variant_availability') IS NULL
     OR pg_catalog.to_regclass('public.catalog_draft_state') IS NULL
     OR pg_catalog.to_regclass('public.catalog_audit_log') IS NULL
     OR pg_catalog.to_regclass('app_private.catalog_command_idempotency') IS NULL
     OR pg_catalog.to_regtype('app_private.flame_chick_catalog_command_context') IS NULL
     OR pg_catalog.to_regprocedure(
       'app_private.flame_chick_catalog_command_finish(app_private.flame_chick_catalog_command_context,text,text,text,uuid,uuid,jsonb,jsonb)'
     ) IS NULL
     OR pg_catalog.to_regprocedure('app_private.flame_chick_catalog_actor()') IS NULL THEN
    RAISE EXCEPTION 'ADMIN_DRINK_BRANCH_COMMANDS_PREREQUISITE_MISSING';
  END IF;
END;
$preflight$;

CREATE INDEX IF NOT EXISTS drink_options_restaurant_id_id_idx
  ON public.drink_options (restaurant_id, id);

-- This context helper is deliberately limited to the two commands in this
-- migration. It reuses the catalog's existing revision and idempotency ledger.
CREATE OR REPLACE FUNCTION app_private.flame_chick_catalog_admin_aux_command_context(
  p_command_key text,
  p_payload jsonb,
  p_expected_revision bigint,
  p_request_id uuid,
  p_max_bytes integer DEFAULT 65536
)
RETURNS app_private.flame_chick_catalog_command_context
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_context app_private.flame_chick_catalog_command_context;
  v_existing app_private.catalog_command_idempotency%ROWTYPE;
BEGIN
  IF p_command_key IS NULL
     OR p_command_key NOT IN ('drink_option_upsert','product_branch_availability_upsert') THEN
    RAISE EXCEPTION 'ADMIN_AUX_COMMAND_KEY_INVALID' USING ERRCODE='22023';
  END IF;
  IF p_request_id IS NULL OR p_expected_revision IS NULL OR p_expected_revision < 0 THEN
    RAISE EXCEPTION 'ADMIN_AUX_COMMAND_REQUEST_AND_REVISION_REQUIRED' USING ERRCODE='22023';
  END IF;
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload)<>'object' THEN
    RAISE EXCEPTION 'ADMIN_AUX_COMMAND_PAYLOAD_INVALID' USING ERRCODE='22023';
  END IF;
  IF p_max_bytes IS NULL OR p_max_bytes<1024 OR p_max_bytes>262144
     OR pg_catalog.octet_length(pg_catalog.convert_to(p_payload::text,'UTF8'))>p_max_bytes THEN
    RAISE EXCEPTION 'ADMIN_AUX_COMMAND_PAYLOAD_TOO_LARGE' USING ERRCODE='22023';
  END IF;

  SELECT a.actor_user_id,a.restaurant_id,a.role_key
    INTO v_context.actor_user_id,v_context.restaurant_id,v_context.role_key
  FROM app_private.flame_chick_catalog_actor() AS a;
  IF v_context.actor_user_id IS NULL THEN
    RAISE EXCEPTION 'CATALOG_ADMIN_FORBIDDEN' USING ERRCODE='42501';
  END IF;

  INSERT INTO public.catalog_draft_state(restaurant_id)
  VALUES(v_context.restaurant_id)
  ON CONFLICT(restaurant_id) DO NOTHING;

  SELECT s.revision INTO v_context.draft_revision
  FROM public.catalog_draft_state AS s
  WHERE s.restaurant_id=v_context.restaurant_id
  FOR UPDATE;

  v_context.payload_hash:=pg_catalog.sha256(
    pg_catalog.convert_to(
      pg_catalog.jsonb_build_object(
        'action',p_command_key,
        'expected_revision',p_expected_revision,
        'payload',p_payload
      )::text,'UTF8'
    )
  );

  SELECT i.* INTO v_existing
  FROM app_private.catalog_command_idempotency AS i
  WHERE i.restaurant_id=v_context.restaurant_id
    AND i.request_id=p_request_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.command_key<>p_command_key
       OR v_existing.payload_hash<>v_context.payload_hash THEN
      RAISE EXCEPTION 'CATALOG_IDEMPOTENCY_KEY_REUSED' USING ERRCODE='22023';
    END IF;
    v_context.replay_response:=v_existing.response_json;
    RETURN v_context;
  END IF;

  IF v_context.draft_revision<>p_expected_revision THEN
    RAISE EXCEPTION 'CATALOG_REVISION_CONFLICT'
      USING ERRCODE='40001',
      DETAIL=pg_catalog.format('current_revision=%s',v_context.draft_revision);
  END IF;
  RETURN v_context;
END
$function$;

ALTER FUNCTION app_private.flame_chick_catalog_admin_aux_command_context(text,jsonb,bigint,uuid,integer)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.flame_chick_catalog_admin_aux_command_context(text,jsonb,bigint,uuid,integer)
  FROM PUBLIC,anon,authenticated,service_role;

-- Private before/after image for a product's sparse availability overlays.
CREATE OR REPLACE FUNCTION app_private.flame_chick_catalog_product_branch_availability_state(
  p_restaurant_id uuid,
  p_product_id uuid
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT pg_catalog.jsonb_build_object(
    'product_id',p_product_id,
    'product_overrides',COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(a) ORDER BY a.branch_id)
      FROM public.branch_product_availability AS a
      WHERE a.restaurant_id=p_restaurant_id AND a.product_id=p_product_id
    ),'[]'::jsonb),
    'variant_overrides',COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id',a.id,'branch_id',a.branch_id,'product_variant_id',a.product_variant_id,
          'is_available',a.is_available,'created_at',a.created_at,'updated_at',a.updated_at
        ) ORDER BY a.branch_id,a.product_variant_id
      )
      FROM public.branch_variant_availability AS a
      WHERE a.restaurant_id=p_restaurant_id AND a.product_id=p_product_id
    ),'[]'::jsonb)
  )
$function$;

ALTER FUNCTION app_private.flame_chick_catalog_product_branch_availability_state(uuid,uuid)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.flame_chick_catalog_product_branch_availability_state(uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role;

-- Bounded drink option read. Price is returned only as linked variant context;
-- the drink_options row itself never stores or overrides a sale price.
CREATE OR REPLACE FUNCTION app_private.flame_chick_catalog_drink_option_draft_read_internal(
  p_after_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 50
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid;
  v_restaurant uuid;
  v_revision bigint := 0;
  v_items jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_last_id uuid;
BEGIN
  IF p_limit IS NULL OR p_limit<1 OR p_limit>50 THEN
    RAISE EXCEPTION 'DRINK_OPTION_READ_LIMIT_INVALID' USING ERRCODE='22023';
  END IF;
  SELECT a.actor_user_id,a.restaurant_id INTO v_actor,v_restaurant
  FROM app_private.flame_chick_catalog_actor() AS a;
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'CATALOG_ADMIN_FORBIDDEN' USING ERRCODE='42501';
  END IF;
  SELECT s.revision INTO v_revision
  FROM public.catalog_draft_state AS s
  WHERE s.restaurant_id=v_restaurant;

  WITH page AS MATERIALIZED (
    SELECT d.id,d.restaurant_id,d.product_variant_id,d.legacy_id,d.display_name,
           d.display_name_ur,d.volume_key,d.volume_ml,d.is_active,d.sort_order,
           d.created_at,d.updated_at,
           pv.product_id,pv.size_key,pv.size_label,pv.price AS variant_price,
           p.name_en AS product_name_en,p.name_ur AS product_name_ur,
           pv.is_active AS variant_is_active,pv.is_available AS variant_is_available
    FROM public.drink_options AS d
    LEFT JOIN public.product_variants AS pv
      ON pv.id=d.product_variant_id AND pv.restaurant_id=d.restaurant_id
    LEFT JOIN public.products AS p
      ON p.id=pv.product_id AND p.restaurant_id=pv.restaurant_id
    WHERE d.restaurant_id=v_restaurant
      AND (p_after_id IS NULL OR d.id>p_after_id)
    ORDER BY d.id
    LIMIT p_limit+1
  ),
  picked AS MATERIALIZED (
    SELECT * FROM page ORDER BY id LIMIT p_limit
  )
  SELECT
    COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id',x.id,'product_variant_id',x.product_variant_id,'product_id',x.product_id,
        'legacy_id',x.legacy_id,'display_name',x.display_name,
        'display_name_ur',x.display_name_ur,'volume_key',x.volume_key,
        'volume_ml',x.volume_ml,'is_active',x.is_active,'sort_order',x.sort_order,
        'product_name_en',x.product_name_en,'product_name_ur',x.product_name_ur,
        'variant_size_key',x.size_key,'variant_size_label',x.size_label,
        'variant_price',x.variant_price,'variant_is_active',x.variant_is_active,
        'variant_is_available',x.variant_is_available,
        'created_at',x.created_at,'updated_at',x.updated_at
      ) ORDER BY x.id)
      FROM picked AS x
    ),'[]'::jsonb),
    (SELECT pg_catalog.count(*)>p_limit FROM page),
    (SELECT x.id FROM picked AS x ORDER BY x.id DESC LIMIT 1)
  INTO v_items,v_has_more,v_last_id;

  RETURN pg_catalog.jsonb_build_object(
    'ok',true,'entity_type','drink_options','draft_revision',COALESCE(v_revision,0),
    'items',v_items,'has_more',COALESCE(v_has_more,false),
    'next_cursor',CASE WHEN v_has_more THEN pg_catalog.to_jsonb(v_last_id) ELSE 'null'::jsonb END
  );
END
$function$;

ALTER FUNCTION app_private.flame_chick_catalog_drink_option_draft_read_internal(uuid,integer)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.flame_chick_catalog_drink_option_draft_read_internal(uuid,integer)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION app_private.flame_chick_catalog_drink_option_draft_read_internal(uuid,integer)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.flame_chick_catalog_drink_option_draft_read(
  p_after_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 50
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT app_private.flame_chick_catalog_drink_option_draft_read_internal(p_after_id,p_limit)
$function$;

ALTER FUNCTION public.flame_chick_catalog_drink_option_draft_read(uuid,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.flame_chick_catalog_drink_option_draft_read(uuid,integer)
  FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.flame_chick_catalog_drink_option_draft_read(uuid,integer)
  TO authenticated;

-- One drink size metadata record is always linked to a real product variant.
-- No user-supplied price is accepted; order pricing remains product_variants.price.
CREATE OR REPLACE FUNCTION app_private.flame_chick_catalog_drink_option_upsert_internal(
  p_payload jsonb,p_expected_revision bigint,p_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_context app_private.flame_chick_catalog_command_context;
  v_id uuid;
  v_variant_id uuid;
  v_variant public.product_variants%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_row public.drink_options%ROWTYPE;
  v_before jsonb;
  v_after jsonb;
  v_display_name text;
  v_display_name_ur text;
  v_volume_key text;
  v_volume_ml integer;
  v_sort_order integer;
  v_is_active boolean;
  v_number numeric;
BEGIN
  IF EXISTS(
    SELECT 1 FROM pg_catalog.jsonb_object_keys(p_payload) AS k(key)
    WHERE k.key<>ALL(ARRAY[
      'id','product_variant_id','display_name','display_name_ur',
      'volume_key','volume_ml','is_active','sort_order'
    ])
  ) THEN
    RAISE EXCEPTION 'DRINK_OPTION_FIELD_NOT_ALLOWED' USING ERRCODE='22023';
  END IF;
  IF (p_payload ? 'id' AND p_payload->'id'<>'null'::jsonb AND pg_catalog.jsonb_typeof(p_payload->'id')<>'string')
     OR NOT (p_payload ? 'product_variant_id')
     OR (p_payload->'product_variant_id'<>'null'::jsonb AND pg_catalog.jsonb_typeof(p_payload->'product_variant_id')<>'string')
     OR NOT (p_payload ? 'display_name') OR pg_catalog.jsonb_typeof(p_payload->'display_name')<>'string'
     OR NOT (p_payload ? 'volume_key') OR pg_catalog.jsonb_typeof(p_payload->'volume_key')<>'string'
     OR NOT (p_payload ? 'is_active') OR pg_catalog.jsonb_typeof(p_payload->'is_active')<>'boolean'
     OR NOT (p_payload ? 'sort_order') OR pg_catalog.jsonb_typeof(p_payload->'sort_order')<>'number'
     OR (p_payload ? 'display_name_ur' AND p_payload->'display_name_ur'<>'null'::jsonb
         AND pg_catalog.jsonb_typeof(p_payload->'display_name_ur')<>'string')
     OR (p_payload ? 'volume_ml' AND p_payload->'volume_ml'<>'null'::jsonb
         AND pg_catalog.jsonb_typeof(p_payload->'volume_ml')<>'number') THEN
    RAISE EXCEPTION 'DRINK_OPTION_FIELD_TYPE_INVALID' USING ERRCODE='22023';
  END IF;

  v_context:=app_private.flame_chick_catalog_admin_aux_command_context(
    'drink_option_upsert',p_payload,p_expected_revision,p_request_id,8192
  );
  IF v_context.replay_response IS NOT NULL THEN
    RETURN pg_catalog.jsonb_set(v_context.replay_response,'{idempotent}','true'::jsonb,true);
  END IF;

  BEGIN
    v_id:=NULLIF(p_payload->>'id','')::uuid;
    v_variant_id:=NULLIF(p_payload->>'product_variant_id','')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'DRINK_OPTION_ID_INVALID' USING ERRCODE='22023';
  END;
  IF v_variant_id IS NULL THEN
    RAISE EXCEPTION 'DRINK_OPTION_PRODUCT_VARIANT_REQUIRED' USING ERRCODE='22023';
  END IF;

  v_display_name:=pg_catalog.btrim(p_payload->>'display_name');
  IF pg_catalog.char_length(v_display_name)<1 OR pg_catalog.char_length(v_display_name)>80 THEN
    RAISE EXCEPTION 'DRINK_OPTION_DISPLAY_NAME_INVALID' USING ERRCODE='22023';
  END IF;
  IF p_payload ? 'display_name_ur' THEN
    v_display_name_ur:=NULLIF(pg_catalog.btrim(p_payload->>'display_name_ur'),'');
  ELSE
    v_display_name_ur:=NULL;
  END IF;
  IF v_display_name_ur IS NOT NULL AND pg_catalog.char_length(v_display_name_ur)>80 THEN
    RAISE EXCEPTION 'DRINK_OPTION_URDU_NAME_INVALID' USING ERRCODE='22023';
  END IF;
  v_volume_key:=pg_catalog.upper(pg_catalog.btrim(p_payload->>'volume_key'));
  IF v_volume_key !~ '^[A-Z0-9][A-Z0-9_-]{0,31}$' THEN
    RAISE EXCEPTION 'DRINK_OPTION_VOLUME_KEY_INVALID' USING ERRCODE='22023';
  END IF;
  IF p_payload->'volume_ml' IS NULL OR p_payload->'volume_ml'='null'::jsonb THEN
    v_volume_ml:=NULL;
  ELSE
    v_number:=(p_payload->>'volume_ml')::numeric;
    IF v_number<1 OR v_number>2147483647 OR v_number<>pg_catalog.trunc(v_number) THEN
      RAISE EXCEPTION 'DRINK_OPTION_VOLUME_ML_INVALID' USING ERRCODE='22023';
    END IF;
    v_volume_ml:=v_number::integer;
  END IF;
  v_number:=(p_payload->>'sort_order')::numeric;
  IF v_number<0 OR v_number>2147483647 OR v_number<>pg_catalog.trunc(v_number) THEN
    RAISE EXCEPTION 'DRINK_OPTION_SORT_ORDER_INVALID' USING ERRCODE='22023';
  END IF;
  v_sort_order:=v_number::integer;
  v_is_active:=(p_payload->>'is_active')::boolean;

  SELECT pv.* INTO v_variant
  FROM public.product_variants AS pv
  WHERE pv.id=v_variant_id AND pv.restaurant_id=v_context.restaurant_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'DRINK_OPTION_VARIANT_NOT_FOUND' USING ERRCODE='P0002';
  END IF;
  SELECT p.* INTO v_product
  FROM public.products AS p
  WHERE p.id=v_variant.product_id AND p.restaurant_id=v_context.restaurant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'DRINK_OPTION_PRODUCT_NOT_FOUND' USING ERRCODE='P0002';
  END IF;

  IF v_id IS NOT NULL THEN
    SELECT d.* INTO v_row
    FROM public.drink_options AS d
    WHERE d.id=v_id AND d.restaurant_id=v_context.restaurant_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'DRINK_OPTION_NOT_FOUND' USING ERRCODE='P0002';
    END IF;
    v_before:=pg_catalog.to_jsonb(v_row);
    UPDATE public.drink_options AS d
    SET product_variant_id=v_variant_id,
        display_name=v_display_name,
        display_name_ur=v_display_name_ur,
        volume_key=v_volume_key,
        volume_ml=v_volume_ml,
        is_active=v_is_active,
        sort_order=v_sort_order
    WHERE d.id=v_id AND d.restaurant_id=v_context.restaurant_id
    RETURNING d.* INTO v_row;
  ELSE
    INSERT INTO public.drink_options(
      restaurant_id,product_variant_id,display_name,display_name_ur,
      volume_key,volume_ml,is_active,sort_order
    ) VALUES(
      v_context.restaurant_id,v_variant_id,v_display_name,v_display_name_ur,
      v_volume_key,v_volume_ml,v_is_active,v_sort_order
    ) RETURNING * INTO v_row;
    v_id:=v_row.id;
    v_before:=NULL;
  END IF;

  v_after:=pg_catalog.jsonb_build_object(
    'id',v_row.id,'product_variant_id',v_row.product_variant_id,
    'product_id',v_product.id,'product_name_en',v_product.name_en,
    'display_name',v_row.display_name,'display_name_ur',v_row.display_name_ur,
    'volume_key',v_row.volume_key,'volume_ml',v_row.volume_ml,
    'is_active',v_row.is_active,'sort_order',v_row.sort_order,
    'variant_size_key',v_variant.size_key,'variant_size_label',v_variant.size_label,
    'variant_price',v_variant.price
  );

  RETURN app_private.flame_chick_catalog_command_finish(
    v_context,'drink_option_upsert','catalog.drink_option_upsert',
    'drink_option',v_id,p_request_id,v_before,v_after
  );
END
$function$;

ALTER FUNCTION app_private.flame_chick_catalog_drink_option_upsert_internal(jsonb,bigint,uuid)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.flame_chick_catalog_drink_option_upsert_internal(jsonb,bigint,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION app_private.flame_chick_catalog_drink_option_upsert_internal(jsonb,bigint,uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.flame_chick_catalog_drink_option_upsert(
  p_payload jsonb,p_expected_revision bigint,p_request_id uuid
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT app_private.flame_chick_catalog_drink_option_upsert_internal(
    p_payload,p_expected_revision,p_request_id
  )
$function$;

ALTER FUNCTION public.flame_chick_catalog_drink_option_upsert(jsonb,bigint,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.flame_chick_catalog_drink_option_upsert(jsonb,bigint,uuid)
  FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.flame_chick_catalog_drink_option_upsert(jsonb,bigint,uuid)
  TO authenticated;

-- Branch read exposes only operational IDs, branch code/name and effective
-- availability. Private branch addresses and phone numbers are never returned.
CREATE OR REPLACE FUNCTION app_private.flame_chick_catalog_product_branch_availability_read_internal(
  p_product_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid;
  v_restaurant uuid;
  v_revision bigint := 0;
  v_product jsonb;
  v_branches jsonb;
  v_branch_count integer;
BEGIN
  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'BRANCH_AVAILABILITY_PRODUCT_REQUIRED' USING ERRCODE='22023';
  END IF;
  SELECT a.actor_user_id,a.restaurant_id INTO v_actor,v_restaurant
  FROM app_private.flame_chick_catalog_actor() AS a;
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'CATALOG_ADMIN_FORBIDDEN' USING ERRCODE='42501';
  END IF;
  SELECT pg_catalog.jsonb_build_object(
    'id',p.id,'name_en',p.name_en,'is_active',p.is_active,'is_available',p.is_available
  ) INTO v_product
  FROM public.products AS p
  WHERE p.id=p_product_id AND p.restaurant_id=v_restaurant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BRANCH_AVAILABILITY_PRODUCT_NOT_FOUND' USING ERRCODE='P0002';
  END IF;
  SELECT s.revision INTO v_revision
  FROM public.catalog_draft_state AS s
  WHERE s.restaurant_id=v_restaurant;

  SELECT pg_catalog.count(*)::integer INTO v_branch_count
  FROM public.branches AS b WHERE b.restaurant_id=v_restaurant;
  IF v_branch_count>100 THEN
    RAISE EXCEPTION 'BRANCH_AVAILABILITY_BRANCH_LIMIT_EXCEEDED' USING ERRCODE='22023';
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id',b.id,'branch_code',b.branch_code,'name',b.name,'is_active',b.is_active,
      'product_override',(
        SELECT a.is_available FROM public.branch_product_availability AS a
        WHERE a.restaurant_id=b.restaurant_id AND a.branch_id=b.id AND a.product_id=p_product_id
      ),
      'effective_available',(
        b.is_active AND (v_product->>'is_active')::boolean
        AND (v_product->>'is_available')::boolean
        AND COALESCE((
          SELECT a.is_available FROM public.branch_product_availability AS a
          WHERE a.restaurant_id=b.restaurant_id AND a.branch_id=b.id AND a.product_id=p_product_id
        ),true)
      ),
      'variants',COALESCE((
        SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'id',pv.id,'size_key',pv.size_key,'size_label',pv.size_label,
          'price',pv.price,'is_active',pv.is_active,'is_available',pv.is_available,
          'override',(
            SELECT av.is_available FROM public.branch_variant_availability AS av
            WHERE av.restaurant_id=pv.restaurant_id AND av.branch_id=b.id
              AND av.product_id=p_product_id AND av.product_variant_id=pv.id
          ),
          'effective_available',(
            b.is_active AND (v_product->>'is_active')::boolean
            AND (v_product->>'is_available')::boolean
            AND COALESCE((
              SELECT pa.is_available FROM public.branch_product_availability AS pa
              WHERE pa.restaurant_id=b.restaurant_id AND pa.branch_id=b.id AND pa.product_id=p_product_id
            ),true)
            AND pv.is_active AND pv.is_available
            AND COALESCE((
              SELECT av.is_available FROM public.branch_variant_availability AS av
              WHERE av.restaurant_id=pv.restaurant_id AND av.branch_id=b.id
                AND av.product_id=p_product_id AND av.product_variant_id=pv.id
            ),true)
          )
        ) ORDER BY pv.sort_order,pv.size_key,pv.id)
        FROM public.product_variants AS pv
        WHERE pv.restaurant_id=v_restaurant AND pv.product_id=p_product_id
      ),'[]'::jsonb)
    ) ORDER BY b.branch_code,b.id
  ),'[]'::jsonb) INTO v_branches
  FROM public.branches AS b
  WHERE b.restaurant_id=v_restaurant;

  RETURN pg_catalog.jsonb_build_object(
    'ok',true,'draft_revision',COALESCE(v_revision,0),
    'product',v_product,'branches',v_branches
  );
END
$function$;

ALTER FUNCTION app_private.flame_chick_catalog_product_branch_availability_read_internal(uuid)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.flame_chick_catalog_product_branch_availability_read_internal(uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION app_private.flame_chick_catalog_product_branch_availability_read_internal(uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.flame_chick_catalog_product_branch_availability_read(
  p_product_id uuid
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT app_private.flame_chick_catalog_product_branch_availability_read_internal(p_product_id)
$function$;

ALTER FUNCTION public.flame_chick_catalog_product_branch_availability_read(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.flame_chick_catalog_product_branch_availability_read(uuid)
  FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.flame_chick_catalog_product_branch_availability_read(uuid)
  TO authenticated;

-- Atomic aggregate update for sparse branch overrides. NULL resets a branch
-- to the global setting; no browser role receives direct table access.
CREATE OR REPLACE FUNCTION app_private.flame_chick_catalog_product_branch_availability_upsert_internal(
  p_payload jsonb,p_expected_revision bigint,p_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_context app_private.flame_chick_catalog_command_context;
  v_product_id uuid;
  v_product public.products%ROWTYPE;
  v_branch_item jsonb;
  v_variant_item jsonb;
  v_branch_id uuid;
  v_variant_id uuid;
  v_branch_active boolean;
  v_product_override boolean;
  v_variant_override boolean;
  v_raw jsonb;
  v_seen_branches text[]:=ARRAY[]::text[];
  v_seen_variants text[];
  v_variant public.product_variants%ROWTYPE;
  v_variant_count integer;
  v_branch_count integer;
  v_before jsonb;
  v_after jsonb;
BEGIN
  IF EXISTS(
    SELECT 1 FROM pg_catalog.jsonb_object_keys(p_payload) AS k(key)
    WHERE k.key<>ALL(ARRAY['product_id','branches'])
  ) THEN
    RAISE EXCEPTION 'BRANCH_AVAILABILITY_FIELD_NOT_ALLOWED' USING ERRCODE='22023';
  END IF;
  IF NOT (p_payload ? 'product_id')
     OR pg_catalog.jsonb_typeof(p_payload->'product_id')<>'string'
     OR NOT (p_payload ? 'branches')
     OR pg_catalog.jsonb_typeof(p_payload->'branches')<>'array' THEN
    RAISE EXCEPTION 'BRANCH_AVAILABILITY_FIELD_TYPE_INVALID' USING ERRCODE='22023';
  END IF;
  v_branch_count:=pg_catalog.jsonb_array_length(p_payload->'branches');
  IF v_branch_count<1 OR v_branch_count>100 THEN
    RAISE EXCEPTION 'BRANCH_AVAILABILITY_BRANCH_COUNT_INVALID' USING ERRCODE='22023';
  END IF;

  v_context:=app_private.flame_chick_catalog_admin_aux_command_context(
    'product_branch_availability_upsert',p_payload,p_expected_revision,p_request_id,65536
  );
  IF v_context.replay_response IS NOT NULL THEN
    RETURN pg_catalog.jsonb_set(v_context.replay_response,'{idempotent}','true'::jsonb,true);
  END IF;

  BEGIN
    v_product_id:=(p_payload->>'product_id')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'BRANCH_AVAILABILITY_PRODUCT_ID_INVALID' USING ERRCODE='22023';
  END;
  SELECT p.* INTO v_product
  FROM public.products AS p
  WHERE p.id=v_product_id AND p.restaurant_id=v_context.restaurant_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BRANCH_AVAILABILITY_PRODUCT_NOT_FOUND' USING ERRCODE='P0002';
  END IF;

  v_before:=app_private.flame_chick_catalog_product_branch_availability_state(
    v_context.restaurant_id,v_product_id
  );

  FOR v_branch_item IN
    SELECT value FROM pg_catalog.jsonb_array_elements(p_payload->'branches')
  LOOP
    IF pg_catalog.jsonb_typeof(v_branch_item)<>'object'
       OR EXISTS(
         SELECT 1 FROM pg_catalog.jsonb_object_keys(v_branch_item) AS k(key)
         WHERE k.key<>ALL(ARRAY['branch_id','product_available','variants'])
       )
       OR NOT (v_branch_item ? 'branch_id')
       OR pg_catalog.jsonb_typeof(v_branch_item->'branch_id')<>'string'
       OR NOT (v_branch_item ? 'product_available')
       OR NOT (v_branch_item ? 'variants')
       OR pg_catalog.jsonb_typeof(v_branch_item->'variants')<>'array' THEN
      RAISE EXCEPTION 'BRANCH_AVAILABILITY_BRANCH_PAYLOAD_INVALID' USING ERRCODE='22023';
    END IF;

    BEGIN
      v_branch_id:=(v_branch_item->>'branch_id')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'BRANCH_AVAILABILITY_BRANCH_ID_INVALID' USING ERRCODE='22023';
    END;
    IF v_branch_id::text=ANY(v_seen_branches) THEN
      RAISE EXCEPTION 'BRANCH_AVAILABILITY_DUPLICATE_BRANCH' USING ERRCODE='22023';
    END IF;
    v_seen_branches:=pg_catalog.array_append(v_seen_branches,v_branch_id::text);

    SELECT b.is_active INTO v_branch_active
    FROM public.branches AS b
    WHERE b.id=v_branch_id AND b.restaurant_id=v_context.restaurant_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'BRANCH_AVAILABILITY_BRANCH_NOT_FOUND' USING ERRCODE='23503';
    END IF;

    v_raw:=v_branch_item->'product_available';
    IF v_raw='null'::jsonb THEN
      v_product_override:=NULL;
    ELSIF pg_catalog.jsonb_typeof(v_raw)='boolean' THEN
      v_product_override:=(v_raw#>>'{}')::boolean;
    ELSE
      RAISE EXCEPTION 'BRANCH_AVAILABILITY_PRODUCT_VALUE_INVALID' USING ERRCODE='22023';
    END IF;

    v_variant_count:=pg_catalog.jsonb_array_length(v_branch_item->'variants');
    IF v_variant_count>50 OR v_variant_count<>(
      SELECT pg_catalog.count(*)::integer
      FROM public.product_variants AS pv
      WHERE pv.restaurant_id=v_context.restaurant_id AND pv.product_id=v_product_id
    ) THEN
      RAISE EXCEPTION 'BRANCH_AVAILABILITY_VARIANT_COUNT_INVALID' USING ERRCODE='22023';
    END IF;
    IF NOT v_branch_active AND (
      v_product_override IS NOT NULL OR EXISTS(
        SELECT 1 FROM pg_catalog.jsonb_array_elements(v_branch_item->'variants') AS item(value)
        WHERE NOT (item.value ? 'is_available') OR item.value->'is_available'<>'null'::jsonb
      )
    ) THEN
      RAISE EXCEPTION 'BRANCH_AVAILABILITY_INACTIVE_BRANCH_MUST_RESET' USING ERRCODE='23514';
    END IF;
    IF v_product_override IS TRUE AND (NOT v_product.is_active OR NOT v_product.is_available) THEN
      RAISE EXCEPTION 'BRANCH_PRODUCT_OVERRIDE_CANNOT_REACTIVATE_GLOBAL' USING ERRCODE='23514';
    END IF;

    IF v_product_override IS NULL THEN
      DELETE FROM public.branch_product_availability AS a
      WHERE a.restaurant_id=v_context.restaurant_id
        AND a.branch_id=v_branch_id AND a.product_id=v_product_id;
    ELSE
      INSERT INTO public.branch_product_availability(
        restaurant_id,branch_id,product_id,is_available
      ) VALUES(
        v_context.restaurant_id,v_branch_id,v_product_id,v_product_override
      )
      ON CONFLICT(branch_id,product_id) DO UPDATE
      SET is_available=EXCLUDED.is_available;
    END IF;

    v_seen_variants:=ARRAY[]::text[];
    FOR v_variant_item IN
      SELECT value FROM pg_catalog.jsonb_array_elements(v_branch_item->'variants')
    LOOP
      IF pg_catalog.jsonb_typeof(v_variant_item)<>'object'
         OR EXISTS(
           SELECT 1 FROM pg_catalog.jsonb_object_keys(v_variant_item) AS k(key)
           WHERE k.key<>ALL(ARRAY['product_variant_id','is_available'])
         )
         OR NOT (v_variant_item ? 'product_variant_id')
         OR pg_catalog.jsonb_typeof(v_variant_item->'product_variant_id')<>'string'
         OR NOT (v_variant_item ? 'is_available') THEN
        RAISE EXCEPTION 'BRANCH_AVAILABILITY_VARIANT_PAYLOAD_INVALID' USING ERRCODE='22023';
      END IF;
      BEGIN
        v_variant_id:=(v_variant_item->>'product_variant_id')::uuid;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'BRANCH_AVAILABILITY_VARIANT_ID_INVALID' USING ERRCODE='22023';
      END;
      IF v_variant_id::text=ANY(v_seen_variants) THEN
        RAISE EXCEPTION 'BRANCH_AVAILABILITY_DUPLICATE_VARIANT' USING ERRCODE='22023';
      END IF;
      v_seen_variants:=pg_catalog.array_append(v_seen_variants,v_variant_id::text);

      SELECT pv.* INTO v_variant
      FROM public.product_variants AS pv
      WHERE pv.id=v_variant_id AND pv.product_id=v_product_id
        AND pv.restaurant_id=v_context.restaurant_id
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'BRANCH_AVAILABILITY_VARIANT_NOT_FOUND' USING ERRCODE='23503';
      END IF;

      v_raw:=v_variant_item->'is_available';
      IF v_raw='null'::jsonb THEN
        v_variant_override:=NULL;
      ELSIF pg_catalog.jsonb_typeof(v_raw)='boolean' THEN
        v_variant_override:=(v_raw#>>'{}')::boolean;
      ELSE
        RAISE EXCEPTION 'BRANCH_AVAILABILITY_VARIANT_VALUE_INVALID' USING ERRCODE='22023';
      END IF;

      IF NOT v_branch_active AND v_variant_override IS NOT NULL THEN
        RAISE EXCEPTION 'BRANCH_AVAILABILITY_INACTIVE_BRANCH_MUST_RESET' USING ERRCODE='23514';
      END IF;
      IF v_variant_override IS TRUE AND (
        NOT v_product.is_active OR NOT v_product.is_available
        OR NOT v_variant.is_active OR NOT v_variant.is_available
        OR v_product_override IS FALSE
      ) THEN
        RAISE EXCEPTION 'BRANCH_VARIANT_OVERRIDE_CANNOT_REACTIVATE_GLOBAL' USING ERRCODE='23514';
      END IF;

      IF v_variant_override IS NULL THEN
        DELETE FROM public.branch_variant_availability AS a
        WHERE a.restaurant_id=v_context.restaurant_id
          AND a.branch_id=v_branch_id AND a.product_id=v_product_id
          AND a.product_variant_id=v_variant_id;
      ELSE
        INSERT INTO public.branch_variant_availability(
          restaurant_id,branch_id,product_id,product_variant_id,is_available
        ) VALUES(
          v_context.restaurant_id,v_branch_id,v_product_id,v_variant_id,v_variant_override
        )
        ON CONFLICT(branch_id,product_variant_id) DO UPDATE
        SET product_id=EXCLUDED.product_id,is_available=EXCLUDED.is_available;
      END IF;
    END LOOP;
  END LOOP;

  v_after:=app_private.flame_chick_catalog_product_branch_availability_state(
    v_context.restaurant_id,v_product_id
  );
  RETURN app_private.flame_chick_catalog_command_finish(
    v_context,'product_branch_availability_upsert',
    'catalog.product_branch_availability.upsert','product_branch_availability',
    v_product_id,p_request_id,v_before,v_after
  );
END
$function$;

ALTER FUNCTION app_private.flame_chick_catalog_product_branch_availability_upsert_internal(jsonb,bigint,uuid)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.flame_chick_catalog_product_branch_availability_upsert_internal(jsonb,bigint,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION app_private.flame_chick_catalog_product_branch_availability_upsert_internal(jsonb,bigint,uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.flame_chick_catalog_product_branch_availability_upsert(
  p_payload jsonb,p_expected_revision bigint,p_request_id uuid
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT app_private.flame_chick_catalog_product_branch_availability_upsert_internal(
    p_payload,p_expected_revision,p_request_id
  )
$function$;

ALTER FUNCTION public.flame_chick_catalog_product_branch_availability_upsert(jsonb,bigint,uuid)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.flame_chick_catalog_product_branch_availability_upsert(jsonb,bigint,uuid)
  FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.flame_chick_catalog_product_branch_availability_upsert(jsonb,bigint,uuid)
  TO authenticated;

DO $verify$
DECLARE
  v_internal text;
  v_public text;
BEGIN
  FOREACH v_internal IN ARRAY ARRAY[
    'app_private.flame_chick_catalog_drink_option_draft_read_internal(uuid,integer)',
    'app_private.flame_chick_catalog_drink_option_upsert_internal(jsonb,bigint,uuid)',
    'app_private.flame_chick_catalog_product_branch_availability_read_internal(uuid)',
    'app_private.flame_chick_catalog_product_branch_availability_upsert_internal(jsonb,bigint,uuid)'
  ] LOOP
    IF NOT EXISTS(
      SELECT 1 FROM pg_catalog.pg_proc AS p
      WHERE p.oid=v_internal::regprocedure
        AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
        AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""']
    ) THEN
      RAISE EXCEPTION 'ADMIN_AUX_INTERNAL_SECURITY_INVALID';
    END IF;
    IF NOT pg_catalog.has_function_privilege('authenticated',v_internal::regprocedure,'EXECUTE')
       OR pg_catalog.has_function_privilege('anon',v_internal::regprocedure,'EXECUTE')
       OR pg_catalog.has_function_privilege('service_role',v_internal::regprocedure,'EXECUTE') THEN
      RAISE EXCEPTION 'ADMIN_AUX_INTERNAL_GRANTS_INVALID';
    END IF;
  END LOOP;

  FOREACH v_public IN ARRAY ARRAY[
    'public.flame_chick_catalog_drink_option_draft_read(uuid,integer)',
    'public.flame_chick_catalog_drink_option_upsert(jsonb,bigint,uuid)',
    'public.flame_chick_catalog_product_branch_availability_read(uuid)',
    'public.flame_chick_catalog_product_branch_availability_upsert(jsonb,bigint,uuid)'
  ] LOOP
    IF (SELECT p.prosecdef FROM pg_catalog.pg_proc AS p WHERE p.oid=v_public::regprocedure) THEN
      RAISE EXCEPTION 'ADMIN_AUX_PUBLIC_WRAPPER_MUST_BE_INVOKER';
    END IF;
    IF NOT pg_catalog.has_function_privilege('authenticated',v_public::regprocedure,'EXECUTE')
       OR pg_catalog.has_function_privilege('anon',v_public::regprocedure,'EXECUTE')
       OR pg_catalog.has_function_privilege('service_role',v_public::regprocedure,'EXECUTE') THEN
      RAISE EXCEPTION 'ADMIN_AUX_PUBLIC_GRANTS_INVALID';
    END IF;
  END LOOP;

  IF pg_catalog.has_table_privilege('anon','public.drink_options','SELECT')
     OR pg_catalog.has_table_privilege('authenticated','public.drink_options','SELECT')
     OR pg_catalog.has_table_privilege('service_role','public.drink_options','SELECT')
     OR pg_catalog.has_table_privilege('anon','public.branch_product_availability','SELECT')
     OR pg_catalog.has_table_privilege('authenticated','public.branch_product_availability','SELECT')
     OR pg_catalog.has_table_privilege('service_role','public.branch_product_availability','SELECT')
     OR pg_catalog.has_table_privilege('anon','public.branch_variant_availability','SELECT')
     OR pg_catalog.has_table_privilege('authenticated','public.branch_variant_availability','SELECT')
     OR pg_catalog.has_table_privilege('service_role','public.branch_variant_availability','SELECT') THEN
    RAISE EXCEPTION 'ADMIN_AUX_DIRECT_TABLE_PRIVILEGE_LEAK';
  END IF;
END;
$verify$;

COMMIT;
