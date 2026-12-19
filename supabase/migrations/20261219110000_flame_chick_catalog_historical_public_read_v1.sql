-- Allow authenticated POS sync to revalidate an exact previously published V3 catalog.
-- Published catalog rows are immutable history. This read never changes the current pointer
-- and is executable only by service_role through the authenticated Order API.
BEGIN;

DO $preflight$
BEGIN
  IF current_user<>'postgres' OR session_user<>'postgres' THEN
    RAISE EXCEPTION 'FLAME_CHICK_HISTORICAL_CATALOG_READ_REQUIRES_POSTGRES';
  END IF;
  IF pg_catalog.to_regclass('public.restaurants') IS NULL
     OR pg_catalog.to_regclass('public.catalog_publications') IS NULL
     OR pg_catalog.to_regprocedure('public.flame_chick_catalog_public_read(text)') IS NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_HISTORICAL_CATALOG_READ_DEPENDENCY_MISSING';
  END IF;
  IF pg_catalog.to_regprocedure('public.flame_chick_catalog_public_read_version(text,uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'FLAME_CHICK_HISTORICAL_CATALOG_READ_ALREADY_EXISTS';
  END IF;
  IF NOT EXISTS(
    SELECT 1
    FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid='public.catalog_publications'::regclass
      AND t.tgname='catalog_publications_immutable'
      AND NOT t.tgisinternal
      AND t.tgenabled<>'D'
  ) OR NOT EXISTS(
    SELECT 1
    FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid='public.catalog_publications'::regclass
      AND t.tgname='catalog_publications_no_truncate'
      AND NOT t.tgisinternal
      AND t.tgenabled<>'D'
  ) THEN
    RAISE EXCEPTION 'FLAME_CHICK_HISTORICAL_CATALOG_READ_IMMUTABILITY_GUARD_MISSING';
  END IF;
  IF NOT EXISTS(
    SELECT 1
    FROM pg_catalog.pg_class c
    WHERE c.oid='public.catalog_publications'::regclass
      AND c.relrowsecurity
  ) OR NOT pg_catalog.has_table_privilege('service_role','public.catalog_publications','SELECT')
     OR pg_catalog.has_table_privilege('anon','public.catalog_publications','SELECT')
     OR pg_catalog.has_table_privilege('authenticated','public.catalog_publications','SELECT') THEN
    RAISE EXCEPTION 'FLAME_CHICK_HISTORICAL_CATALOG_READ_STORAGE_PRIVILEGES_UNEXPECTED';
  END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION public.flame_chick_catalog_public_read_version(
  p_restaurant_slug text,
  p_publication_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $function$
DECLARE
  v_restaurant_id uuid;
  v_restaurant_active boolean;
  v_publication_id uuid;
  v_publication_number bigint;
  v_draft_revision bigint;
  v_schema_version integer;
  v_pricing_engine_version text;
  v_snapshot jsonb;
  v_snapshot_sha256 text;
  v_published_at timestamptz;
  v_superseded_at timestamptz;
  v_calculated_sha256 text;
  v_database_now text;
BEGIN
  IF p_restaurant_slug IS NULL
     OR pg_catalog.char_length(p_restaurant_slug)>80
     OR p_restaurant_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
     OR p_publication_id IS NULL THEN
    RAISE EXCEPTION 'CATALOG_VERSIONED_PUBLIC_READ_ARGUMENT_INVALID'
      USING ERRCODE='22023';
  END IF;

  -- Use a single trusted database timestamp for availability validation. The
  -- immutable publication itself is selected by its exact ID, not by the
  -- mutable current-publication pointer.
  v_database_now:=pg_catalog.to_char(
    pg_catalog.clock_timestamp() AT TIME ZONE 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
  );

  SELECT
    r.id,
    r.is_active,
    p.id,
    p.publication_number,
    p.draft_revision,
    p.schema_version,
    p.pricing_engine_version,
    p.snapshot,
    p.snapshot_sha256,
    p.published_at
  INTO
    v_restaurant_id,
    v_restaurant_active,
    v_publication_id,
    v_publication_number,
    v_draft_revision,
    v_schema_version,
    v_pricing_engine_version,
    v_snapshot,
    v_snapshot_sha256,
    v_published_at
  FROM public.restaurants AS r
  JOIN public.catalog_publications AS p
    ON p.restaurant_id=r.id
  WHERE r.slug=p_restaurant_slug
    AND p.id=p_publication_id
  LIMIT 1;

  IF NOT FOUND
     OR v_restaurant_active IS DISTINCT FROM true
     OR v_publication_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'published',false,
      'publicationId',NULL,
      'publicationNumber',NULL,
      'draftRevision',NULL,
      'schemaVersion',NULL,
      'pricingEngineVersion',NULL,
      'snapshotSha256',NULL,
      'publishedAt',NULL,
      'supersededAt',NULL,
      'databaseNow',v_database_now,
      'snapshot',NULL
    );
  END IF;

  -- Publication numbers are monotonically increasing per restaurant. The next
  -- immutable publication timestamp closes the validity window for this version.
  SELECT p_next.published_at
  INTO v_superseded_at
  FROM public.catalog_publications AS p_next
  WHERE p_next.restaurant_id=v_restaurant_id
    AND p_next.publication_number>v_publication_number
  ORDER BY p_next.publication_number
  LIMIT 1;

  IF v_snapshot IS NULL
     OR pg_catalog.jsonb_typeof(v_snapshot)<>'object'
     OR v_schema_version IS NULL
     OR v_schema_version<1
     OR v_snapshot->>'schemaVersion' IS DISTINCT FROM v_schema_version::text
     OR v_publication_number IS NULL
     OR v_publication_number<1
     OR v_draft_revision IS NULL
     OR v_draft_revision<0
     OR v_snapshot_sha256 IS NULL
     OR v_snapshot_sha256 !~ '^[0-9a-f]{64}$'
     OR v_published_at IS NULL
     OR v_pricing_engine_version IS NULL
     OR pg_catalog.btrim(v_pricing_engine_version)='' THEN
    RAISE EXCEPTION 'CATALOG_HISTORICAL_PUBLICATION_INVALID'
      USING ERRCODE='55000';
  END IF;

  v_calculated_sha256:=pg_catalog.encode(
    extensions.digest(
      pg_catalog.convert_to(v_snapshot::text,'UTF8'),
      'sha256'
    ),
    'hex'
  );

  IF v_calculated_sha256 IS DISTINCT FROM v_snapshot_sha256 THEN
    RAISE EXCEPTION 'CATALOG_HISTORICAL_PUBLICATION_CHECKSUM_MISMATCH'
      USING ERRCODE='55000';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'published',true,
    'publicationId',v_publication_id,
    'publicationNumber',v_publication_number,
    'draftRevision',v_draft_revision,
    'schemaVersion',v_schema_version,
    'pricingEngineVersion',v_pricing_engine_version,
    'snapshotSha256',v_snapshot_sha256,
    'publishedAt',v_published_at,
    'supersededAt',v_superseded_at,
    'databaseNow',v_database_now,
    'snapshot',v_snapshot
  );
END
$function$;

ALTER FUNCTION public.flame_chick_catalog_public_read_version(text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.flame_chick_catalog_public_read_version(text,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.flame_chick_catalog_public_read_version(text,uuid)
  TO service_role;

COMMENT ON FUNCTION public.flame_chick_catalog_public_read_version(text,uuid) IS
  'Returns one exact immutable, previously published V3 catalog snapshot for authenticated POS request revalidation. Does not read or modify the current-publication pointer.';

NOTIFY pgrst,'reload schema';

DO $verify$
DECLARE
  v_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_catalog_public_read_version(text,uuid)');
BEGIN
  IF v_oid IS NULL
     OR NOT EXISTS(
       SELECT 1
       FROM pg_catalog.pg_proc p
       WHERE p.oid=v_oid
         AND p.prosecdef
         AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
         AND p.proconfig @> ARRAY['search_path=""']
     )
     OR NOT pg_catalog.has_function_privilege('service_role',v_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('anon',v_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated',v_oid,'EXECUTE')
     OR pg_catalog.has_function_privilege('public',v_oid,'EXECUTE') THEN
    RAISE EXCEPTION 'FLAME_CHICK_HISTORICAL_CATALOG_READ_SECURITY_INVALID';
  END IF;
END;
$verify$;

COMMIT;
