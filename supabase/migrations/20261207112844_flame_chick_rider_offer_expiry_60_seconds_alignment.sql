-- Keep the manual Rider offer TTL aligned with the existing database deadline check.
-- The authoritative V1 rule is exactly 60 seconds. Preserve other live corrections
-- (including the ten-minute Rider heartbeat eligibility window) by changing only
-- the two offer-expiry expressions in the existing command function.
DO $migration$
DECLARE
  function_definition text;
  old_offer_ttl constant text := $old$v_now+interval '3 minutes'$old$;
  new_offer_ttl constant text := $new$v_now+interval '60 seconds'$new$;
  old_occurrences integer;
  new_occurrences integer;
BEGIN
  function_definition := pg_catalog.pg_get_functiondef(
    'public.flame_chick_manage_delivery(jsonb)'::pg_catalog.regprocedure
  );

  old_occurrences := (
    pg_catalog.length(function_definition) -
    pg_catalog.length(pg_catalog.replace(function_definition, old_offer_ttl, ''))
  ) / pg_catalog.length(old_offer_ttl);

  new_occurrences := (
    pg_catalog.length(function_definition) -
    pg_catalog.length(pg_catalog.replace(function_definition, new_offer_ttl, ''))
  ) / pg_catalog.length(new_offer_ttl);

  IF old_occurrences = 2 AND new_occurrences = 0 THEN
    function_definition := pg_catalog.replace(
      function_definition,
      old_offer_ttl,
      new_offer_ttl
    );
    EXECUTE function_definition;
  ELSIF old_occurrences = 0 AND new_occurrences = 2 THEN
    -- Fresh databases already use the original 60-second rule.
    NULL;
  ELSE
    RAISE EXCEPTION
      'Unexpected Rider offer TTL definition: found % three-minute and % one-minute expressions; expected exactly two of one form',
      old_occurrences,
      new_occurrences;
  END IF;
END;
$migration$;
