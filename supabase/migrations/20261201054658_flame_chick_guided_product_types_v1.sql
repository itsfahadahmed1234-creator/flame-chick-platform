-- Restaurant-wide guided catalog item types.
-- This is a draft catalog classification only; it does not publish or alter customer pricing.
BEGIN;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS product_kind text NOT NULL DEFAULT 'STANDARD';

DO $constraint$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid='public.products'::regclass
      AND conname='products_product_kind_check'
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_product_kind_check
      CHECK (product_kind = ANY (ARRAY[
        'STANDARD','PIZZA','BURGER','SANDWICH','DRINK','SHAKE',
        'SIDE','PLATTER','DESSERT','CUSTOM'
      ]));
  END IF;
END
$constraint$;

-- Extend the existing Admin/Owner-only product command without changing its
-- revision, idempotency, audit, image, or variant behavior.
DO $product_upsert$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
BEGIN
  SELECT pg_catalog.pg_get_functiondef(
    'app_private.flame_chick_catalog_product_upsert_internal(jsonb,bigint,uuid)'::regprocedure
  ) INTO v_definition;

  IF pg_catalog.strpos(v_definition, 'v_product_kind text;') = 0 THEN
    v_old := $old$  v_is_available boolean;
  v_image_current_path text;$old$;
    v_new := $new$  v_is_available boolean;
  v_product_kind text;
  v_image_current_path text;$new$;
    IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
      RAISE EXCEPTION 'PRODUCT_KIND_UPSERT_VARIABLE_PATCH_FAILED';
    END IF;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  END IF;

  IF pg_catalog.strpos(v_definition, '''product_kind''') = 0 THEN
    v_old := $old$      'is_available','variants','image_current_path','image_previous_path',$old$;
    v_new := $new$      'is_available','product_kind','variants','image_current_path','image_previous_path',$new$;
    IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
      RAISE EXCEPTION 'PRODUCT_KIND_UPSERT_ALLOWLIST_PATCH_FAILED';
    END IF;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  END IF;

  IF pg_catalog.strpos(v_definition, 'v_product_kind :=') = 0 THEN
    v_old := $old$  -- Snapshot before state includes its existing variants for meaningful audit.$old$;
    v_new := $new$  IF p_payload ? 'product_kind' THEN
    IF pg_catalog.jsonb_typeof(p_payload->'product_kind') <> 'string' THEN
      RAISE EXCEPTION 'CATALOG_PRODUCT_KIND_INVALID' USING ERRCODE = '22023';
    END IF;
    v_product_kind := pg_catalog.upper(pg_catalog.btrim(p_payload->>'product_kind'));
  ELSIF v_id IS NOT NULL THEN
    v_product_kind := v_product.product_kind;
  ELSE
    v_product_kind := 'STANDARD';
  END IF;
  IF v_product_kind <> ALL (ARRAY[
    'STANDARD','PIZZA','BURGER','SANDWICH','DRINK','SHAKE',
    'SIDE','PLATTER','DESSERT','CUSTOM'
  ]) THEN
    RAISE EXCEPTION 'CATALOG_PRODUCT_KIND_INVALID' USING ERRCODE = '22023';
  END IF;

  -- Snapshot before state includes its existing variants for meaningful audit.$new$;
    IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
      RAISE EXCEPTION 'PRODUCT_KIND_UPSERT_VALIDATION_PATCH_FAILED';
    END IF;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  END IF;

  IF pg_catalog.strpos(v_definition, 'product_kind = v_product_kind') = 0 THEN
    v_old := $old$        is_available = v_is_available,
        image_current_path = v_image_current_path,$old$;
    v_new := $new$        is_available = v_is_available,
        product_kind = v_product_kind,
        image_current_path = v_image_current_path,$new$;
    IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
      RAISE EXCEPTION 'PRODUCT_KIND_UPSERT_UPDATE_PATCH_FAILED';
    END IF;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  END IF;

  -- New products must receive the selected kind too; relying on the
  -- STANDARD column default would silently lose Pizza/Drink/Shake selection.
  IF pg_catalog.strpos(v_definition, 'v_is_available, v_product_kind') = 0 THEN
    v_old := $old$    INSERT INTO public.products (
      restaurant_id, category_id, subcategory_id, category_kind, legacy_id,
      name_en, name_ur, description_en, description_ur, featured,
      sort_order, is_active, is_available
    )
    VALUES (
      v_restaurant, v_category_id, v_subcategory_id, 'menu', v_legacy_id,
      v_name_en, v_name_ur, v_description_en, v_description_ur, v_featured,
      v_sort_order, v_is_active, v_is_available
    )$old$;
    v_new := $new$    INSERT INTO public.products (
      restaurant_id, category_id, subcategory_id, category_kind, legacy_id,
      name_en, name_ur, description_en, description_ur, featured,
      sort_order, is_active, is_available, product_kind
    )
    VALUES (
      v_restaurant, v_category_id, v_subcategory_id, 'menu', v_legacy_id,
      v_name_en, v_name_ur, v_description_en, v_description_ur, v_featured,
      v_sort_order, v_is_active, v_is_available, v_product_kind
    )$new$;
    IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
      RAISE EXCEPTION 'PRODUCT_KIND_UPSERT_INSERT_PATCH_FAILED';
    END IF;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  END IF;

  IF pg_catalog.strpos(v_definition, 'v_product_kind') = 0
     OR pg_catalog.strpos(v_definition, 'product_kind = v_product_kind') = 0
     OR pg_catalog.strpos(v_definition, 'v_is_available, v_product_kind') = 0 THEN
    RAISE EXCEPTION 'PRODUCT_KIND_UPSERT_PATCH_INCOMPLETE';
  END IF;

  EXECUTE v_definition;
END
$product_upsert$;

-- Product draft reads now return the selected item type to the guided editor.
DO $product_read$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
BEGIN
  SELECT pg_catalog.pg_get_functiondef(
    'app_private.flame_chick_catalog_product_draft_read_internal(uuid,integer)'::regprocedure
  ) INTO v_definition;

  IF pg_catalog.strpos(v_definition, '''product_kind'', p.product_kind') = 0 THEN
    v_old := $old$        'category_kind', p.category_kind,
        'legacy_id', p.legacy_id,$old$;
    v_new := $new$        'category_kind', p.category_kind,
        'product_kind', p.product_kind,
        'legacy_id', p.legacy_id,$new$;
    IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
      RAISE EXCEPTION 'PRODUCT_KIND_READ_PATCH_FAILED';
    END IF;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  END IF;

  IF pg_catalog.strpos(v_definition, '''product_kind'', p.product_kind') = 0 THEN
    RAISE EXCEPTION 'PRODUCT_KIND_READ_PATCH_INCOMPLETE';
  END IF;
  EXECUTE v_definition;
END
$product_read$;

DO $verify$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='products'
      AND column_name='product_kind' AND is_nullable='NO'
  ) THEN
    RAISE EXCEPTION 'PRODUCT_KIND_COLUMN_VERIFICATION_FAILED';
  END IF;
  IF pg_catalog.has_table_privilege('authenticated','public.products','UPDATE')
     OR pg_catalog.has_table_privilege('authenticated','public.products','INSERT') THEN
    RAISE EXCEPTION 'PRODUCT_KIND_DIRECT_TABLE_GRANT_FORBIDDEN';
  END IF;
END
$verify$;

COMMIT;
