-- Product availability schedule assignments for the guided Admin catalog.
-- Reuses catalog_schedule_sets/windows; does not modify product prices or publish.
BEGIN;

CREATE TABLE IF NOT EXISTS public.product_schedule_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL,
  branch_id uuid NULL,
  schedule_set_id uuid NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  CONSTRAINT product_schedule_assignments_id_restaurant_key UNIQUE(id,restaurant_id),
  CONSTRAINT product_schedule_assignments_product_fkey
    FOREIGN KEY(product_id,restaurant_id) REFERENCES public.products(id,restaurant_id) ON DELETE RESTRICT,
  CONSTRAINT product_schedule_assignments_branch_fkey
    FOREIGN KEY(branch_id,restaurant_id) REFERENCES public.branches(id,restaurant_id) ON DELETE RESTRICT,
  CONSTRAINT product_schedule_assignments_schedule_fkey
    FOREIGN KEY(schedule_set_id,restaurant_id) REFERENCES public.catalog_schedule_sets(id,restaurant_id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS product_schedule_assignments_global_uidx
  ON public.product_schedule_assignments(restaurant_id,product_id)
  WHERE branch_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS product_schedule_assignments_branch_uidx
  ON public.product_schedule_assignments(restaurant_id,product_id,branch_id)
  WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS product_schedule_assignments_product_fk_idx
  ON public.product_schedule_assignments(product_id,restaurant_id);
CREATE INDEX IF NOT EXISTS product_schedule_assignments_branch_fk_idx
  ON public.product_schedule_assignments(branch_id,restaurant_id);
CREATE INDEX IF NOT EXISTS product_schedule_assignments_schedule_fk_idx
  ON public.product_schedule_assignments(schedule_set_id,restaurant_id);

ALTER TABLE public.product_schedule_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.product_schedule_assignments FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS product_schedule_assignments_touch_updated_at ON public.product_schedule_assignments;
CREATE TRIGGER product_schedule_assignments_touch_updated_at
  BEFORE UPDATE ON public.product_schedule_assignments
  FOR EACH ROW EXECUTE FUNCTION app_private.flame_chick_catalog_touch_updated_at();

CREATE OR REPLACE FUNCTION app_private.flame_chick_catalog_product_schedule_assignment_upsert_internal(
 p_payload jsonb,p_expected_revision bigint,p_request_id uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE
 v_context app_private.flame_chick_catalog_command_context;
 v_id uuid;v_product uuid;v_branch uuid;v_schedule uuid;v_active boolean;
 v_row public.product_schedule_assignments%ROWTYPE;
 v_before jsonb;v_after jsonb;
BEGIN
 IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload)<>'object'
    OR EXISTS(SELECT 1 FROM pg_catalog.jsonb_object_keys(p_payload) k(key)
      WHERE k.key<>ALL(ARRAY['id','product_id','branch_id','schedule_set_id','is_active'])) THEN
  RAISE EXCEPTION 'PRODUCT_SCHEDULE_ASSIGNMENT_FIELD_NOT_ALLOWED' USING ERRCODE='22023';
 END IF;
 IF (p_payload ? 'id' AND p_payload->'id'<>'null'::jsonb AND pg_catalog.jsonb_typeof(p_payload->'id')<>'string')
    OR NOT(p_payload ? 'product_id') OR pg_catalog.jsonb_typeof(p_payload->'product_id')<>'string'
    OR (p_payload ? 'branch_id' AND p_payload->'branch_id'<>'null'::jsonb AND pg_catalog.jsonb_typeof(p_payload->'branch_id')<>'string')
    OR NOT(p_payload ? 'schedule_set_id') OR pg_catalog.jsonb_typeof(p_payload->'schedule_set_id')<>'string'
    OR (p_payload ? 'is_active' AND pg_catalog.jsonb_typeof(p_payload->'is_active')<>'boolean') THEN
  RAISE EXCEPTION 'PRODUCT_SCHEDULE_ASSIGNMENT_FIELD_TYPE_INVALID' USING ERRCODE='22023';
 END IF;

 v_context:=app_private.flame_chick_catalog_command_context(
   'product_schedule_assignment_upsert',p_payload,p_expected_revision,p_request_id,16384
 );
 IF v_context.replay_response IS NOT NULL THEN
  RETURN pg_catalog.jsonb_set(v_context.replay_response,'{idempotent}','true'::jsonb,true);
 END IF;
 BEGIN
  v_id:=NULLIF(p_payload->>'id','')::uuid;
  v_product:=(p_payload->>'product_id')::uuid;
  v_schedule:=(p_payload->>'schedule_set_id')::uuid;
 EXCEPTION WHEN invalid_text_representation THEN
  RAISE EXCEPTION 'PRODUCT_SCHEDULE_ASSIGNMENT_ID_INVALID' USING ERRCODE='22023';
 END;
 IF p_payload->'branch_id'='null'::jsonb OR NOT(p_payload ? 'branch_id') THEN
  v_branch:=NULL;
 ELSE
  BEGIN v_branch:=(p_payload->>'branch_id')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'PRODUCT_SCHEDULE_BRANCH_ID_INVALID' USING ERRCODE='22023'; END;
 END IF;

 IF v_id IS NOT NULL THEN
  SELECT a.* INTO v_row FROM public.product_schedule_assignments a
  WHERE a.id=v_id AND a.restaurant_id=v_context.restaurant_id AND a.product_id=v_product
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PRODUCT_SCHEDULE_ASSIGNMENT_NOT_FOUND' USING ERRCODE='P0002'; END IF;
 END IF;

 IF NOT EXISTS(SELECT 1 FROM public.products p WHERE p.id=v_product AND p.restaurant_id=v_context.restaurant_id)
    OR NOT EXISTS(SELECT 1 FROM public.catalog_schedule_sets s WHERE s.id=v_schedule AND s.restaurant_id=v_context.restaurant_id) THEN
  RAISE EXCEPTION 'PRODUCT_SCHEDULE_ASSIGNMENT_TARGET_MISMATCH' USING ERRCODE='23503';
 END IF;

 IF v_branch IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM public.branches b
   WHERE b.id=v_branch AND b.restaurant_id=v_context.restaurant_id
 ) THEN
  RAISE EXCEPTION 'PRODUCT_SCHEDULE_BRANCH_MISMATCH' USING ERRCODE='23503';
 END IF;

 IF v_branch IS NULL AND NOT EXISTS(
   SELECT 1 FROM public.catalog_schedule_sets s
   JOIN public.restaurants r ON r.id=v_context.restaurant_id
   WHERE s.id=v_schedule AND s.restaurant_id=v_context.restaurant_id
     AND s.timezone=r.timezone
 ) THEN
  RAISE EXCEPTION 'PRODUCT_GLOBAL_SCHEDULE_TIMEZONE_MISMATCH' USING ERRCODE='23514';
 END IF;
 IF v_branch IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM public.branches b
   JOIN public.catalog_schedule_sets s ON s.id=v_schedule AND s.restaurant_id=v_context.restaurant_id
   JOIN public.restaurants r ON r.id=v_context.restaurant_id
   WHERE b.id=v_branch AND b.restaurant_id=v_context.restaurant_id
     AND s.timezone=COALESCE(b.timezone,r.timezone)
 ) THEN
  RAISE EXCEPTION 'PRODUCT_BRANCH_SCHEDULE_TIMEZONE_MISMATCH' USING ERRCODE='23514';
 END IF;

 IF v_id IS NOT NULL THEN
  SELECT a.* INTO v_row FROM public.product_schedule_assignments a
  WHERE a.id=v_id AND a.restaurant_id=v_context.restaurant_id AND a.product_id=v_product
  FOR UPDATE;
 ELSIF v_branch IS NULL THEN
  SELECT a.* INTO v_row FROM public.product_schedule_assignments a
  WHERE a.restaurant_id=v_context.restaurant_id AND a.product_id=v_product AND a.branch_id IS NULL
  FOR UPDATE;
 ELSE
  SELECT a.* INTO v_row FROM public.product_schedule_assignments a
  WHERE a.restaurant_id=v_context.restaurant_id AND a.product_id=v_product AND a.branch_id=v_branch
  FOR UPDATE;
 END IF;

 IF v_row.id IS NOT NULL THEN v_id:=v_row.id;v_before:=pg_catalog.to_jsonb(v_row);
 ELSE v_id:=NULL;v_before:=NULL;END IF;
 IF p_payload ? 'is_active' THEN v_active:=(p_payload->>'is_active')::boolean;
 ELSIF v_id IS NOT NULL THEN v_active:=v_row.is_active;
 ELSE v_active:=true;END IF;

 IF v_id IS NULL THEN
  INSERT INTO public.product_schedule_assignments(restaurant_id,product_id,branch_id,schedule_set_id,is_active)
  VALUES(v_context.restaurant_id,v_product,v_branch,v_schedule,v_active)
  RETURNING * INTO v_row;
 ELSE
  UPDATE public.product_schedule_assignments a
  SET branch_id=v_branch,schedule_set_id=v_schedule,is_active=v_active
  WHERE a.id=v_id AND a.restaurant_id=v_context.restaurant_id
  RETURNING a.* INTO v_row;
 END IF;
 v_id:=v_row.id;v_after:=pg_catalog.to_jsonb(v_row);
 RETURN app_private.flame_chick_catalog_command_finish(
   v_context,'product_schedule_assignment_upsert','product.schedule_assignment_upsert',
   'product_schedule_assignment',v_id,p_request_id,v_before,v_after
 );
END
$function$;

ALTER FUNCTION app_private.flame_chick_catalog_product_schedule_assignment_upsert_internal(jsonb,bigint,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.flame_chick_catalog_product_schedule_assignment_upsert_internal(jsonb,bigint,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION app_private.flame_chick_catalog_product_schedule_assignment_upsert_internal(jsonb,bigint,uuid)
 TO authenticated;

CREATE OR REPLACE FUNCTION public.flame_chick_catalog_product_schedule_assignment_upsert(
 p_payload jsonb,p_expected_revision bigint,p_request_id uuid
)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=''
AS $function$
 SELECT app_private.flame_chick_catalog_product_schedule_assignment_upsert_internal(p_payload,p_expected_revision,p_request_id)
$function$;
ALTER FUNCTION public.flame_chick_catalog_product_schedule_assignment_upsert(jsonb,bigint,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.flame_chick_catalog_product_schedule_assignment_upsert(jsonb,bigint,uuid)
 FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.flame_chick_catalog_product_schedule_assignment_upsert(jsonb,bigint,uuid)
 TO authenticated;

CREATE OR REPLACE FUNCTION app_private.flame_chick_catalog_product_schedule_assignment_read_internal(p_product_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE
 v_actor uuid;v_restaurant uuid;v_revision bigint:=0;v_product jsonb;v_items jsonb;
BEGIN
 SELECT a.actor_user_id,a.restaurant_id INTO v_actor,v_restaurant
 FROM app_private.flame_chick_catalog_actor() a;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'CATALOG_ADMIN_FORBIDDEN' USING ERRCODE='42501';END IF;
 IF p_product_id IS NULL THEN RAISE EXCEPTION 'PRODUCT_SCHEDULE_PRODUCT_REQUIRED' USING ERRCODE='22023';END IF;
 SELECT pg_catalog.jsonb_build_object('id',p.id,'name_en',p.name_en,'product_kind',p.product_kind,
   'is_active',p.is_active,'is_available',p.is_available)
 INTO v_product
 FROM public.products p WHERE p.id=p_product_id AND p.restaurant_id=v_restaurant;
 IF NOT FOUND THEN RAISE EXCEPTION 'PRODUCT_SCHEDULE_PRODUCT_NOT_FOUND' USING ERRCODE='P0002';END IF;
 SELECT s.revision INTO v_revision FROM public.catalog_draft_state s WHERE s.restaurant_id=v_restaurant;
 SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
   'id',a.id,'product_id',a.product_id,'branch_id',a.branch_id,'schedule_set_id',a.schedule_set_id,
   'is_active',a.is_active,'schedule_name',ss.name,'timezone',ss.timezone,
   'branch_code',b.branch_code,'branch_name',b.name
 ) ORDER BY a.branch_id NULLS FIRST,a.id),'[]'::jsonb)
 INTO v_items
 FROM public.product_schedule_assignments a
 JOIN public.catalog_schedule_sets ss ON ss.id=a.schedule_set_id AND ss.restaurant_id=a.restaurant_id
 LEFT JOIN public.branches b ON b.id=a.branch_id AND b.restaurant_id=a.restaurant_id
 WHERE a.restaurant_id=v_restaurant AND a.product_id=p_product_id;
 RETURN pg_catalog.jsonb_build_object('ok',true,'draft_revision',COALESCE(v_revision,0),
   'product',v_product,'assignments',COALESCE(v_items,'[]'::jsonb));
END
$function$;
ALTER FUNCTION app_private.flame_chick_catalog_product_schedule_assignment_read_internal(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.flame_chick_catalog_product_schedule_assignment_read_internal(uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION app_private.flame_chick_catalog_product_schedule_assignment_read_internal(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.flame_chick_catalog_product_schedule_assignment_read(p_product_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=''
AS $function$
 SELECT app_private.flame_chick_catalog_product_schedule_assignment_read_internal(p_product_id)
$function$;
ALTER FUNCTION public.flame_chick_catalog_product_schedule_assignment_read(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.flame_chick_catalog_product_schedule_assignment_read(uuid)
 FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.flame_chick_catalog_product_schedule_assignment_read(uuid) TO authenticated;

DO $verify$
BEGIN
 IF NOT (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='public.product_schedule_assignments'::regclass) THEN
  RAISE EXCEPTION 'PRODUCT_SCHEDULE_RLS_NOT_ENABLED';
 END IF;
 IF pg_catalog.has_table_privilege('authenticated','public.product_schedule_assignments','SELECT')
    OR pg_catalog.has_table_privilege('authenticated','public.product_schedule_assignments','INSERT')
    OR pg_catalog.has_table_privilege('authenticated','public.product_schedule_assignments','UPDATE')
    OR pg_catalog.has_table_privilege('authenticated','public.product_schedule_assignments','DELETE') THEN
  RAISE EXCEPTION 'PRODUCT_SCHEDULE_DIRECT_TABLE_ACCESS_FORBIDDEN';
 END IF;
END
$verify$;

COMMIT;
