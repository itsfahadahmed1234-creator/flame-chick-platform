-- Dine-in V2: table references are historical order metadata, not cross-terminal reservations.
-- Each POS terminal owns its own local active checks. Multiple independent POS order
-- identities may reference the same table, including while a legacy Production check
-- remains open. Keep branch authorization and order/payment idempotency unchanged.
BEGIN;

DROP INDEX IF EXISTS public.orders_one_active_dine_in_check_per_table_idx;

COMMENT ON COLUMN public.orders.table_reference IS
  'POS-local table identity retained as historical Dine-in order metadata; no shared table reservation or terminal occupancy is enforced.';

COMMIT;
