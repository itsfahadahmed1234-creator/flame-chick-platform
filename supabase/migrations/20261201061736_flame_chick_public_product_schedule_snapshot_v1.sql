BEGIN;

DO $patch$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
  v_pos_branch integer;
  v_insert text;
BEGIN
  SELECT pg_catalog.pg_get_functiondef(
    'app_private.flame_chick_catalog_compile_snapshot(uuid,timestamp with time zone)'::regprocedure
  ) INTO v_definition;

  v_old := $old$        'sortOrder',p.sort_order,'available',p.is_available$old$;
  v_new := $new$        'sortOrder',p.sort_order,'available',p.is_available,
        'productKind',p.product_kind$new$;
  IF pg_catalog.strpos(v_definition, '''productKind'',p.product_kind') = 0 THEN
    IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
      RAISE EXCEPTION 'PRODUCT_KIND_SNAPSHOT_PATCH_ANCHOR_MISSING';
    END IF;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  END IF;

  v_old := $old$          OR EXISTS (
            SELECT 1
            FROM public.deal_schedule_assignments a
            JOIN public.deals d ON d.id=a.deal_id AND d.restaurant_id=a.restaurant_id AND d.is_active
            WHERE a.restaurant_id=s.restaurant_id
              AND a.schedule_set_id=s.id
              AND a.is_active
              AND (a.branch_id IS NULL OR EXISTS (
                SELECT 1 FROM public.branches b
                WHERE b.id=a.branch_id AND b.restaurant_id=a.restaurant_id AND b.is_active
              ))
          )$old$;
  v_new := $new$          OR EXISTS (
            SELECT 1
            FROM public.deal_schedule_assignments a
            JOIN public.deals d ON d.id=a.deal_id AND d.restaurant_id=a.restaurant_id AND d.is_active
            WHERE a.restaurant_id=s.restaurant_id
              AND a.schedule_set_id=s.id
              AND a.is_active
              AND (a.branch_id IS NULL OR EXISTS (
                SELECT 1 FROM public.branches b
                WHERE b.id=a.branch_id AND b.restaurant_id=a.restaurant_id AND b.is_active
              ))
          )
          OR EXISTS (
            SELECT 1
            FROM public.product_schedule_assignments a
            JOIN public.products p ON p.id=a.product_id AND p.restaurant_id=a.restaurant_id AND p.is_active
            WHERE a.restaurant_id=s.restaurant_id
              AND a.schedule_set_id=s.id
              AND a.is_active
              AND (a.branch_id IS NULL OR EXISTS (
                SELECT 1 FROM public.branches b
                WHERE b.id=a.branch_id AND b.restaurant_id=a.restaurant_id AND b.is_active
              ))
          )$new$;
  IF pg_catalog.strpos(v_definition, 'public.product_schedule_assignments a') = 0 THEN
    IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
      RAISE EXCEPTION 'PRODUCT_SCHEDULE_SET_FILTER_PATCH_ANCHOR_MISSING';
    END IF;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  END IF;

  v_pos_branch := pg_catalog.strpos(v_definition, '''branchProductAvailability'',COALESCE((');
  IF v_pos_branch = 0 THEN
    RAISE EXCEPTION 'PRODUCT_SCHEDULE_ASSIGNMENT_OUTPUT_ANCHOR_MISSING';
  END IF;

  v_insert := $insert$    'productScheduleAssignments',COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'assignmentId',a.id,'productId',a.product_id,'branchId',a.branch_id,'scheduleSetId',a.schedule_set_id
      ) ORDER BY a.product_id,a.branch_id NULLS FIRST,a.id)
      FROM public.product_schedule_assignments a
      JOIN public.products p ON p.id=a.product_id AND p.restaurant_id=a.restaurant_id AND p.is_active
      JOIN public.catalog_schedule_sets s ON s.id=a.schedule_set_id AND s.restaurant_id=a.restaurant_id AND s.is_active
      WHERE a.restaurant_id=p_restaurant_id AND a.is_active
        AND (a.branch_id IS NULL OR EXISTS (
          SELECT 1 FROM public.branches b
          WHERE b.id=a.branch_id AND b.restaurant_id=a.restaurant_id AND b.is_active
        ))
    ),'[]'::jsonb),
    $insert$;

  IF pg_catalog.strpos(v_definition, '''productScheduleAssignments'',COALESCE((') = 0 THEN
    v_pos_branch := pg_catalog.strpos(v_definition, '''branchProductAvailability'',COALESCE((');
    v_definition := pg_catalog.substr(v_definition, 1, v_pos_branch - 1)
      || v_insert
      || pg_catalog.substr(v_definition, v_pos_branch);
  END IF;

  IF pg_catalog.strpos(v_definition, '''productKind'',p.product_kind') = 0
     OR pg_catalog.strpos(v_definition, 'public.product_schedule_assignments a') = 0
     OR pg_catalog.strpos(v_definition, '''productScheduleAssignments'',COALESCE((') = 0 THEN
    RAISE EXCEPTION 'PRODUCT_SCHEDULE_SNAPSHOT_PATCH_INCOMPLETE';
  END IF;

  EXECUTE v_definition;
END
$patch$;

ALTER FUNCTION app_private.flame_chick_catalog_compile_snapshot(uuid,timestamp with time zone) OWNER TO postgres;

DO $verify$
DECLARE
  v_definition text;
BEGIN
  SELECT pg_catalog.pg_get_functiondef(
    'app_private.flame_chick_catalog_compile_snapshot(uuid,timestamp with time zone)'::regprocedure
  ) INTO v_definition;

  IF pg_catalog.strpos(v_definition, '''productKind'',p.product_kind') = 0
     OR pg_catalog.strpos(v_definition, '''productScheduleAssignments'',COALESCE((') = 0
     OR pg_catalog.strpos(v_definition, 'FROM public.product_schedule_assignments a') = 0 THEN
    RAISE EXCEPTION 'PRODUCT_SCHEDULE_SNAPSHOT_VERIFICATION_FAILED';
  END IF;
END
$verify$;

COMMIT;