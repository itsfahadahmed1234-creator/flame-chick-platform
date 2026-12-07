-- Correct the strict UUID validator in Rider push outbox candidate selection.
-- The initial Web Push migration is already applied as version 20261207093110.
-- This correction is recorded as migration version 20261207093144.
-- This follow-up replaces the claim function only; it does not touch outbox rows.

CREATE OR REPLACE FUNCTION public.flame_chick_claim_rider_push_outbox(
  p_limit integer DEFAULT 8
)
RETURNS TABLE(
  id uuid,
  restaurant_id uuid,
  branch_id uuid,
  recipient_user_id uuid,
  payload_safe jsonb,
  attempts integer,
  offer_expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $function$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
BEGIN
  UPDATE app_private.notification_outbox AS queued
  SET status='dead_letter',
      locked_at=NULL,
      last_error_code='OFFER_NOT_ACTIVE'
  WHERE queued.event_type='delivery_offer_created'
    AND (
      queued.status IN ('pending','retry')
      OR (queued.status='processing' AND queued.locked_at < v_now-interval '2 minutes')
    )
    AND queued.next_attempt_at<=v_now
    AND NOT EXISTS(
      SELECT 1
      FROM public.delivery_task_offers AS offer
      JOIN public.delivery_tasks AS task
        ON task.id=offer.delivery_task_id
       AND task.branch_id=offer.branch_id
       AND task.restaurant_id=offer.restaurant_id
      JOIN public.orders AS customer_order
        ON customer_order.id=task.order_id
       AND customer_order.branch_id=task.branch_id
       AND customer_order.restaurant_id=task.restaurant_id
      JOIN public.rider_profiles AS rider
        ON rider.user_id=offer.rider_user_id
       AND rider.branch_id=offer.branch_id
       AND rider.restaurant_id=offer.restaurant_id
      WHERE offer.id=CASE
          WHEN COALESCE(queued.payload_safe->>'offer_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          THEN (queued.payload_safe->>'offer_id')::uuid
          ELSE NULL
        END
        AND offer.delivery_task_id=queued.aggregate_id
        AND offer.rider_user_id=queued.recipient_user_id
        AND offer.branch_id=queued.branch_id
        AND offer.restaurant_id=queued.restaurant_id
        AND offer.status='offered'
        AND offer.expires_at>v_now
        AND task.status='offering'
        AND customer_order.status='ready'
        AND rider.is_active
    );

  RETURN QUERY
  WITH candidates AS (
    SELECT
      queued.id AS queue_id,
      offer.expires_at AS expires_at
    FROM app_private.notification_outbox AS queued
    JOIN public.delivery_task_offers AS offer
      ON offer.id=CASE
        WHEN COALESCE(queued.payload_safe->>'offer_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        THEN (queued.payload_safe->>'offer_id')::uuid
        ELSE NULL
      END
     AND offer.delivery_task_id=queued.aggregate_id
     AND offer.rider_user_id=queued.recipient_user_id
     AND offer.branch_id=queued.branch_id
     AND offer.restaurant_id=queued.restaurant_id
    JOIN public.delivery_tasks AS task
      ON task.id=offer.delivery_task_id
     AND task.branch_id=offer.branch_id
     AND task.restaurant_id=offer.restaurant_id
    JOIN public.orders AS customer_order
      ON customer_order.id=task.order_id
     AND customer_order.branch_id=task.branch_id
     AND customer_order.restaurant_id=task.restaurant_id
    JOIN public.rider_profiles AS rider
      ON rider.user_id=offer.rider_user_id
     AND rider.branch_id=offer.branch_id
     AND rider.restaurant_id=offer.restaurant_id
    WHERE queued.event_type='delivery_offer_created'
      AND queued.recipient_user_id IS NOT NULL
      AND queued.attempts<5
      AND queued.next_attempt_at<=v_now
      AND (
        queued.status IN ('pending','retry')
        OR (queued.status='processing' AND queued.locked_at < v_now-interval '2 minutes')
      )
      AND offer.status='offered'
      AND offer.expires_at>v_now
      AND task.status='offering'
      AND customer_order.status='ready'
      AND rider.is_active
    ORDER BY queued.next_attempt_at,queued.created_at,queued.id
    LIMIT GREATEST(1,LEAST(COALESCE(p_limit,8),20))
    FOR UPDATE OF queued SKIP LOCKED
  ),
  claimed AS (
    UPDATE app_private.notification_outbox AS queued
    SET status='processing',
        locked_at=v_now,
        attempts=queued.attempts+1,
        last_error_code=NULL
    FROM candidates
    WHERE queued.id=candidates.queue_id
    RETURNING
      queued.id,
      queued.restaurant_id,
      queued.branch_id,
      queued.recipient_user_id,
      queued.payload_safe,
      queued.attempts
  )
  SELECT
    claimed.id,
    claimed.restaurant_id,
    claimed.branch_id,
    claimed.recipient_user_id,
    claimed.payload_safe,
    claimed.attempts,
    candidates.expires_at
  FROM claimed
  JOIN candidates ON candidates.queue_id=claimed.id;
END;
$function$;
