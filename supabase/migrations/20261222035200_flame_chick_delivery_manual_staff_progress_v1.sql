-- Staff-managed delivery progression. Extends the existing row-locked
-- delivery command so staff takeover closes Rider assignment state atomically.
-- Refuse to replace a missing, invoker-security, or structurally different
-- delivery RPC. This migration extends the existing audited state machine.
DO $preflight$
DECLARE
  v_function_oid oid:=pg_catalog.to_regprocedure('public.flame_chick_manage_delivery(jsonb)');
  v_definition text;
  v_security_definer boolean;
BEGIN
  IF v_function_oid IS NULL THEN
    RAISE EXCEPTION 'DELIVERY_MANUAL_PROGRESS_RPC_MISSING';
  END IF;

  SELECT p.prosecdef INTO v_security_definer
  FROM pg_catalog.pg_proc p
  WHERE p.oid=v_function_oid;
  IF v_security_definer IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'DELIVERY_MANUAL_PROGRESS_SECURITY_CONTEXT_CHANGED';
  END IF;

  v_definition:=pg_catalog.pg_get_functiondef(v_function_oid);
  IF pg_catalog.strpos(v_definition,'DELIVERY_PICKUP_STATE_INVALID')=0
     OR pg_catalog.strpos(v_definition,'DELIVERY_DELIVERED_STATE_INVALID')=0
     OR pg_catalog.strpos(v_definition,'DELIVERY_RETURN_REPORT_STATE_INVALID')=0
     OR pg_catalog.strpos(v_definition,'app_private.flame_chick_delivery_staff_role')=0
     OR pg_catalog.strpos(v_definition,'delivery_task_events')=0
     OR pg_catalog.strpos(v_definition,'FOR UPDATE')=0 THEN
    RAISE EXCEPTION 'DELIVERY_MANUAL_PROGRESS_SOURCE_DRIFTED';
  END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION public.flame_chick_manage_delivery(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_action text;
  v_task_id uuid;
  v_actor_id uuid;
  v_rider_id uuid;
  v_request_id uuid;
  v_reason text;
  v_reason_code text;
  v_actor_role text;
  v_task public.delivery_tasks%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_profile public.rider_profiles%ROWTYPE;
  v_assignment public.delivery_assignments%ROWTYPE;
  v_offer public.delivery_task_offers%ROWTYPE;
  v_now timestamptz;
  v_offer_id uuid;
  v_assignment_id uuid;
  v_offer_round integer;
  v_event_type text;
  v_from_status text;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload)<>'object' THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DELIVERY_REQUEST_INVALID','message','A delivery command object is required.'));
  END IF;

  v_action := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_payload->>'action','')));
  v_task_id := NULLIF(p_payload->>'delivery_task_id','')::uuid;
  v_actor_id := NULLIF(p_payload->>'actor_user_id','')::uuid;
  v_request_id := COALESCE(NULLIF(p_payload->>'request_id','')::uuid,pg_catalog.gen_random_uuid());
  v_reason := NULLIF(pg_catalog.btrim(COALESCE(p_payload->>'reason','')),'');
  v_reason_code := NULLIF(pg_catalog.btrim(COALESCE(p_payload->>'reason_code','')),'');

  IF v_action NOT IN ('assign','picked_up','delivered','reject','failed','return_reported','confirm_return','manual_start','manual_delivered') THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DELIVERY_ACTION_INVALID','message','The delivery action is not supported.'));
  END IF;
  IF v_actor_id IS NULL OR v_task_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DELIVERY_ARGUMENT_REQUIRED','message','A verified actor and delivery task are required.'));
  END IF;

  SELECT t.* INTO v_task
  FROM public.delivery_tasks t
  WHERE t.id=v_task_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DELIVERY_TASK_NOT_FOUND','message','The delivery task could not be found.'));
  END IF;

  SELECT o.* INTO v_order
  FROM public.orders o
  WHERE o.id=v_task.order_id
    AND o.branch_id=v_task.branch_id
    AND o.restaurant_id=v_task.restaurant_id
  FOR UPDATE;
  IF NOT FOUND OR v_order.fulfillment_type<>'delivery' THEN
    RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
      'code','DELIVERY_ORDER_NOT_FOUND','message','The delivery order could not be found.'));
  END IF;

  v_now := app_private.flame_chick_delivery_clock_now();

  -- Staff-managed delivery is an explicit alternative to the Rider workflow.
  -- Task + order rows are already locked above, so staff takeover and Rider
  -- pickup/delivery cannot both win the same transition.
  IF v_action IN ('manual_start','manual_delivered') THEN
    v_actor_role := app_private.flame_chick_delivery_staff_role(
      v_actor_id,v_task.restaurant_id,v_task.branch_id
    );
    IF v_actor_role IS NULL THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','DELIVERY_STAFF_ROLE_REQUIRED','message','An active Admin, Owner, Manager or Cashier role for this branch is required.'));
    END IF;
    IF v_reason IS NOT NULL AND pg_catalog.char_length(v_reason)>500 THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','DELIVERY_REASON_TOO_LONG','message','The reason must be 500 characters or fewer.'));
    END IF;

    IF v_action='manual_start' THEN
      -- Replays after a lost HTTP response are safe even if the browser retries
      -- with a newly generated request id.
      IF v_task.status='out_for_delivery'
         AND v_order.status='out_for_delivery'
         AND NOT EXISTS(
           SELECT 1 FROM public.delivery_assignments da
           WHERE da.delivery_task_id=v_task.id AND da.is_current
         )
         AND EXISTS(
           SELECT 1 FROM public.delivery_task_events e
           WHERE e.delivery_task_id=v_task.id
             AND e.event_type='manual_delivery_started'
         ) THEN
        RETURN pg_catalog.jsonb_build_object(
          'ok',true,'already_processed',true,'task_status','out_for_delivery',
          'order_status','out_for_delivery','delivery_mode','staff_manual'
        );
      END IF;

      IF v_task.status NOT IN ('dispatch_pending','offering','accepted','out_for_delivery')
         OR v_order.status NOT IN ('ready','out_for_delivery')
         OR (v_task.status IN ('dispatch_pending','offering','accepted') AND v_order.status<>'ready')
         OR (v_task.status='out_for_delivery' AND v_order.status<>'out_for_delivery') THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','DELIVERY_MANUAL_START_STATE_INVALID',
          'message','Manual delivery can start only from Ready, an accepted Rider handoff, or an existing Out for Delivery order.'));
      END IF;

      v_reason := COALESCE(v_reason,'Staff took responsibility for completing this delivery without the Rider app.');

      -- End a current accepted/in-transit Rider assignment atomically. The
      -- Rider's later actions then fail the existing current-assignment guard.
      SELECT da.* INTO v_assignment
      FROM public.delivery_assignments da
      WHERE da.delivery_task_id=v_task.id AND da.is_current
      ORDER BY da.assigned_at DESC
      LIMIT 1
      FOR UPDATE;
      IF FOUND THEN
        IF v_assignment.status NOT IN ('accepted','out_for_delivery') THEN
          RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
            'code','DELIVERY_MANUAL_START_STATE_INVALID',
            'message','This Rider assignment is in a delivery-issue state and must use the existing return workflow.'));
        END IF;
        v_assignment_id := v_assignment.id;
        UPDATE public.delivery_assignments
        SET status='reassigned',is_current=false,ended_at=v_now,
            end_reason='Staff took over manual delivery'
        WHERE id=v_assignment.id AND is_current;

        UPDATE public.rider_profiles
        SET availability_status=CASE WHEN accepting_jobs THEN 'available' ELSE 'offline' END,
            last_seen_at=v_now
        WHERE user_id=v_assignment.rider_user_id
          AND branch_id=v_task.branch_id
          AND restaurant_id=v_task.restaurant_id
          AND is_active;
      END IF;

      -- Withdraw a still-pending Rider offer so the Rider cannot accept it
      -- after staff have taken over.
      SELECT o.* INTO v_offer
      FROM public.delivery_task_offers o
      WHERE o.delivery_task_id=v_task.id AND o.status='offered'
      ORDER BY o.offered_at DESC
      LIMIT 1
      FOR UPDATE;
      IF FOUND THEN
        v_offer_id := v_offer.id;
        UPDATE public.delivery_task_offers
        SET status='withdrawn',responded_at=v_now,
            response_reason='Staff took over manual delivery'
        WHERE id=v_offer.id AND status='offered';

        INSERT INTO public.delivery_task_events(
          restaurant_id,branch_id,delivery_task_id,offer_id,event_type,
          from_status,to_status,actor_user_id,actor_type,actor_role,
          reason_code,reason,metadata,request_id,occurred_at
        ) VALUES(
          v_task.restaurant_id,v_task.branch_id,v_task.id,v_offer.id,'offer_withdrawn',
          v_task.status,'out_for_delivery',v_actor_id,'staff',v_actor_role,
          'STAFF_MANUAL_DELIVERY_STARTED',v_reason,
          pg_catalog.jsonb_build_object('manual_takeover',true),
          v_request_id,v_now
        );
      END IF;

      UPDATE public.delivery_tasks
      SET status='out_for_delivery',picked_up_at=COALESCE(picked_up_at,v_now),out_for_delivery_at=COALESCE(out_for_delivery_at,v_now),updated_at=v_now
      WHERE id=v_task.id;

      IF v_order.status='ready' THEN
        UPDATE public.orders
        SET status='out_for_delivery',out_for_delivery_at=COALESCE(out_for_delivery_at,v_now),
            last_status_changed_by=v_actor_id,last_status_actor_type='staff',
            last_status_change_reason=v_reason,updated_at=v_now
        WHERE id=v_order.id AND status='ready';

        INSERT INTO public.order_status_history(
          restaurant_id,branch_id,order_id,from_status,to_status,action,
          actor_user_id,actor_type,actor_role,reason_code,reason,
          metadata,request_id,changed_at
        ) VALUES(
          v_task.restaurant_id,v_task.branch_id,v_order.id,'ready','out_for_delivery','delivery_manual_started',
          v_actor_id,'staff',v_actor_role,'STAFF_MANUAL_DELIVERY_STARTED',v_reason,
          pg_catalog.jsonb_build_object(
            'delivery_task_id',v_task.id,
            'assignment_id',v_assignment_id,
            'offer_id',v_offer_id
          ),
          v_request_id,v_now
        );
      ELSE
        -- A Rider may already have moved the order to Out for Delivery. The
        -- state remains unchanged, but the staff takeover still gets a
        -- first-class order-history audit record.
        UPDATE public.orders
        SET last_status_changed_by=v_actor_id,last_status_actor_type='staff',
            last_status_change_reason=v_reason,updated_at=v_now
        WHERE id=v_order.id AND status='out_for_delivery';

        INSERT INTO public.order_status_history(
          restaurant_id,branch_id,order_id,from_status,to_status,action,
          actor_user_id,actor_type,actor_role,reason_code,reason,
          metadata,request_id,changed_at
        ) VALUES(
          v_task.restaurant_id,v_task.branch_id,v_order.id,'out_for_delivery','out_for_delivery','delivery_manual_takeover',
          v_actor_id,'staff',v_actor_role,'STAFF_MANUAL_DELIVERY_TAKEOVER',v_reason,
          pg_catalog.jsonb_build_object(
            'delivery_task_id',v_task.id,
            'assignment_id',v_assignment_id
          ),
          v_request_id,v_now
        );
      END IF;

      INSERT INTO public.delivery_task_events(
        restaurant_id,branch_id,delivery_task_id,offer_id,assignment_id,event_type,
        from_status,to_status,actor_user_id,actor_type,actor_role,
        reason_code,reason,metadata,request_id,occurred_at
      ) VALUES(
        v_task.restaurant_id,v_task.branch_id,v_task.id,v_offer_id,v_assignment_id,'manual_delivery_started',
        v_task.status,'out_for_delivery',v_actor_id,'staff',v_actor_role,
        'STAFF_MANUAL_DELIVERY_STARTED',v_reason,
        pg_catalog.jsonb_build_object('previous_task_status',v_task.status),
        v_request_id,v_now
      );

      RETURN pg_catalog.jsonb_build_object(
        'ok',true,'task_status','out_for_delivery','order_status','out_for_delivery',
        'delivery_mode','staff_manual','assignment_ended',v_assignment_id IS NOT NULL,
        'offer_withdrawn',v_offer_id IS NOT NULL
      );
    END IF;

    IF v_action='manual_delivered' THEN
      IF v_task.status='delivered' AND v_order.status='delivered'
         AND EXISTS(
           SELECT 1 FROM public.delivery_task_events e
           WHERE e.delivery_task_id=v_task.id
             AND e.event_type='manual_delivery_delivered'
         ) THEN
        RETURN pg_catalog.jsonb_build_object(
          'ok',true,'already_processed',true,'task_status','delivered',
          'order_status','delivered','delivery_mode','staff_manual'
        );
      END IF;

      IF v_task.status<>'out_for_delivery' OR v_order.status<>'out_for_delivery' THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','DELIVERY_MANUAL_DELIVERED_STATE_INVALID',
          'message','Mark Delivered only after staff have taken responsibility and the order is Out for Delivery.'));
      END IF;
      IF EXISTS(
        SELECT 1 FROM public.delivery_assignments da
        WHERE da.delivery_task_id=v_task.id AND da.is_current
      ) THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','DELIVERY_MANUAL_TAKEOVER_REQUIRED',
          'message','A Rider is still assigned. Switch to Manual Delivery before staff marks this order Delivered.'));
      END IF;
      IF NOT EXISTS(
        SELECT 1 FROM public.delivery_task_events e
        WHERE e.delivery_task_id=v_task.id AND e.event_type='manual_delivery_started'
      ) THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','DELIVERY_MANUAL_TAKEOVER_REQUIRED',
          'message','Start or switch this order to Manual Delivery before marking it Delivered.'));
      END IF;

      v_reason := COALESCE(v_reason,'Staff confirmed that the customer received the delivery.');

      UPDATE public.delivery_tasks
      SET status='delivered',delivered_at=v_now,updated_at=v_now
      WHERE id=v_task.id AND status='out_for_delivery';

      UPDATE public.orders
      SET status='delivered',delivered_at=v_now,
          last_status_changed_by=v_actor_id,last_status_actor_type='staff',
          last_status_change_reason=v_reason,updated_at=v_now
      WHERE id=v_order.id AND status='out_for_delivery';

      INSERT INTO public.order_status_history(
        restaurant_id,branch_id,order_id,from_status,to_status,action,
        actor_user_id,actor_type,actor_role,reason_code,reason,
        metadata,request_id,changed_at
      ) VALUES(
        v_task.restaurant_id,v_task.branch_id,v_order.id,'out_for_delivery','delivered','delivery_manual_delivered',
        v_actor_id,'staff',v_actor_role,'STAFF_MANUAL_DELIVERY_COMPLETED',v_reason,
        pg_catalog.jsonb_build_object('delivery_task_id',v_task.id,'delivery_mode','staff_manual'),
        v_request_id,v_now
      );

      INSERT INTO public.delivery_task_events(
        restaurant_id,branch_id,delivery_task_id,event_type,
        from_status,to_status,actor_user_id,actor_type,actor_role,
        reason_code,reason,metadata,request_id,occurred_at
      ) VALUES(
        v_task.restaurant_id,v_task.branch_id,v_task.id,'manual_delivery_delivered',
        'out_for_delivery','delivered',v_actor_id,'staff',v_actor_role,
        'STAFF_MANUAL_DELIVERY_COMPLETED',v_reason,
        pg_catalog.jsonb_build_object('delivery_mode','staff_manual'),
        v_request_id,v_now
      );

      RETURN pg_catalog.jsonb_build_object(
        'ok',true,'task_status','delivered','order_status','delivered',
        'delivery_mode','staff_manual'
      );
    END IF;
  END IF;

  -- Staff dispatch: assignment is always an explicit choice of one Rider.
  IF v_action='assign' THEN
    v_actor_role := app_private.flame_chick_delivery_staff_role(
      v_actor_id,v_task.restaurant_id,v_task.branch_id
    );
    IF v_actor_role IS NULL THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','DELIVERY_STAFF_ROLE_REQUIRED','message','An active Admin, Owner, Manager or Cashier role for this branch is required.'));
    END IF;

    v_rider_id := NULLIF(p_payload->>'rider_user_id','')::uuid;
    IF v_rider_id IS NULL THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','RIDER_ID_REQUIRED','message','Select one Rider for this delivery.'));
    END IF;

    -- A retry with the same request id returns the exact original offer.
    SELECT o.* INTO v_offer
    FROM public.delivery_task_offers o
    WHERE o.restaurant_id=v_task.restaurant_id
      AND o.branch_id=v_task.branch_id
      AND o.request_id=v_request_id;
    IF FOUND THEN
      RETURN pg_catalog.jsonb_build_object(
        'ok',true,'already_processed',true,'offer_id',v_offer.id,
        'delivery_task_id',v_offer.delivery_task_id,'offer_status',v_offer.status,
        'task_status',v_task.status
      );
    END IF;

    IF v_task.status NOT IN ('dispatch_pending','offering') OR v_order.status<>'ready' THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','DELIVERY_NOT_AWAITING_ASSIGNMENT','message','This order is no longer Ready for rider assignment.'));
    END IF;

    IF EXISTS(
      SELECT 1 FROM public.delivery_assignments da
      WHERE da.delivery_task_id=v_task.id AND da.is_current
    ) THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','DELIVERY_TASK_ALREADY_ASSIGNED','message','This delivery already has a current Rider.'));
    END IF;

    IF NOT app_private.flame_chick_delivery_rider_active(
      v_rider_id,v_task.restaurant_id,v_task.branch_id
    ) THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','RIDER_NOT_ACTIVE_FOR_BRANCH','message','The selected account is not an active Rider for this branch.'));
    END IF;

    SELECT rp.* INTO v_profile
    FROM public.rider_profiles rp
    WHERE rp.user_id=v_rider_id
      AND rp.restaurant_id=v_task.restaurant_id
      AND rp.branch_id=v_task.branch_id
      AND rp.is_active
    FOR UPDATE;
    IF NOT FOUND
       OR v_profile.availability_status<>'available'
       OR NOT v_profile.accepting_jobs
       OR v_profile.last_seen_at IS NULL
       OR v_profile.last_seen_at<v_now-interval '10 minutes'
       OR v_profile.last_seen_at>v_now+interval '15 seconds'
       OR EXISTS(
         SELECT 1 FROM public.delivery_assignments da
         WHERE da.rider_user_id=v_rider_id AND da.is_current
       ) THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','RIDER_NOT_AVAILABLE','message','The selected Rider is not online and available for a new delivery.'));
    END IF;

    -- A currently pending offer may be withdrawn only because a staff member
    -- explicitly selected a replacement. It is never auto-rotated.
    SELECT o.* INTO v_offer
    FROM public.delivery_task_offers o
    WHERE o.delivery_task_id=v_task.id AND o.status='offered'
    FOR UPDATE;
    IF FOUND THEN
      IF v_offer.expires_at<=v_now THEN
        UPDATE public.delivery_task_offers
        SET status='expired',responded_at=v_now,response_reason='No response within 3 minutes'
        WHERE id=v_offer.id AND status='offered';
        INSERT INTO public.delivery_task_events(
          restaurant_id,branch_id,delivery_task_id,offer_id,event_type,
          from_status,to_status,actor_type,reason_code,reason,metadata,request_id,occurred_at
        ) VALUES(
          v_task.restaurant_id,v_task.branch_id,v_task.id,v_offer.id,'offer_expired',
          'offering','dispatch_pending','system','OFFER_TIMEOUT',
          'No response within 3 minutes',
          pg_catalog.jsonb_build_object('offer_round',v_offer.offer_round),
          v_offer.request_id,v_now
        );
        UPDATE public.delivery_tasks SET status='dispatch_pending',assigned_at=NULL
        WHERE id=v_task.id AND status='offering';
      ELSIF v_offer.rider_user_id=v_rider_id THEN
        RETURN pg_catalog.jsonb_build_object(
          'ok',true,'already_processed',true,'offer_id',v_offer.id,
          'delivery_task_id',v_task.id,'offer_status','offered','task_status','offering'
        );
      ELSE
        UPDATE public.delivery_task_offers
        SET status='withdrawn',responded_at=v_now,response_reason='Staff manually selected a replacement Rider'
        WHERE id=v_offer.id AND status='offered';

        INSERT INTO public.delivery_task_events(
          restaurant_id,branch_id,delivery_task_id,offer_id,event_type,
          from_status,to_status,actor_user_id,actor_type,actor_role,
          reason_code,reason,metadata,request_id,occurred_at
        ) VALUES(
          v_task.restaurant_id,v_task.branch_id,v_task.id,v_offer.id,'offer_withdrawn',
          'offering','dispatch_pending',v_actor_id,'staff',v_actor_role,
          'STAFF_REASSIGNED','Staff manually selected a replacement Rider',
          pg_catalog.jsonb_build_object('replacement_rider_user_id',v_rider_id),
          v_request_id,v_now
        );
        UPDATE public.delivery_tasks SET status='dispatch_pending',assigned_at=NULL
        WHERE id=v_task.id AND status='offering';
      END IF;
    END IF;

    SELECT COALESCE(pg_catalog.max(o.offer_round),0)+1 INTO v_offer_round
    FROM public.delivery_task_offers o
    WHERE o.delivery_task_id=v_task.id;
    IF v_offer_round>1000 THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','DELIVERY_OFFER_ROUND_LIMIT','message','This delivery has reached its manual reassignment limit.'));
    END IF;

    INSERT INTO public.delivery_task_offers(
      restaurant_id,branch_id,delivery_task_id,rider_user_id,offer_round,status,
      offered_at,expires_at,created_by,request_id
    ) VALUES(
      v_task.restaurant_id,v_task.branch_id,v_task.id,v_rider_id,v_offer_round,'offered',
      v_now,v_now+interval '60 seconds',v_actor_id,v_request_id
    )
    RETURNING id INTO v_offer_id;

    UPDATE public.delivery_tasks
    SET status='offering',assigned_at=NULL
    WHERE id=v_task.id;

    INSERT INTO public.delivery_task_events(
      restaurant_id,branch_id,delivery_task_id,offer_id,event_type,
      from_status,to_status,actor_user_id,actor_type,actor_role,
      reason_code,metadata,request_id,occurred_at
    ) VALUES(
      v_task.restaurant_id,v_task.branch_id,v_task.id,v_offer_id,'offer_created',
      'dispatch_pending','offering',v_actor_id,'staff',v_actor_role,
      'RIDER_OFFER_SENT',
      pg_catalog.jsonb_build_object('offer_round',v_offer_round,'rider_user_id',v_rider_id),
      v_request_id,v_now
    );

    INSERT INTO app_private.notification_outbox(
      restaurant_id,branch_id,event_key,event_type,aggregate_type,aggregate_id,
      recipient_user_id,payload_safe,status,next_attempt_at
    ) VALUES(
      v_task.restaurant_id,v_task.branch_id,'delivery-offer:'||v_offer_id::text,
      'delivery_offer_created','delivery_task',v_task.id,v_rider_id,
      pg_catalog.jsonb_build_object('offer_id',v_offer_id,'delivery_task_id',v_task.id),
      'pending',v_now
    ) ON CONFLICT(restaurant_id,event_key) DO NOTHING;

    RETURN pg_catalog.jsonb_build_object(
      'ok',true,'offer_id',v_offer_id,'delivery_task_id',v_task.id,
      'offer_round',v_offer_round,'offer_status','offered','task_status','offering',
      'expires_at',v_now+interval '60 seconds'
    );
  END IF;

  -- Rider-only lifecycle commands.
  IF v_action IN ('picked_up','delivered','reject','failed','return_reported') THEN
    IF NOT app_private.flame_chick_delivery_rider_active(
      v_actor_id,v_task.restaurant_id,v_task.branch_id
    ) THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','RIDER_ROLE_REQUIRED','message','Only the active Rider assigned to this branch can update this delivery.'));
    END IF;

    SELECT rp.* INTO v_profile
    FROM public.rider_profiles rp
    WHERE rp.user_id=v_actor_id
      AND rp.restaurant_id=v_task.restaurant_id
      AND rp.branch_id=v_task.branch_id
      AND rp.is_active
    FOR UPDATE;
    IF NOT FOUND THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','RIDER_PROFILE_REQUIRED','message','Your active Rider profile is not available for this branch.'));
    END IF;

    SELECT da.* INTO v_assignment
    FROM public.delivery_assignments da
    WHERE da.delivery_task_id=v_task.id
      AND da.rider_user_id=v_actor_id
      AND da.is_current
    ORDER BY da.assigned_at DESC
    LIMIT 1
    FOR UPDATE;

    IF NOT FOUND THEN
      -- Safe retries after terminal actions return success only to the Rider
      -- who actually completed that exact transition.
      IF v_action='delivered' AND EXISTS(
        SELECT 1 FROM public.delivery_assignments da
        WHERE da.delivery_task_id=v_task.id AND da.rider_user_id=v_actor_id
          AND da.status='delivered' AND NOT da.is_current
      ) AND v_task.status='delivered' THEN
        RETURN pg_catalog.jsonb_build_object('ok',true,'already_processed',true,'task_status','delivered');
      END IF;
      IF v_action='reject' AND v_task.status='dispatch_pending' AND EXISTS(
        SELECT 1 FROM public.delivery_assignments da
        WHERE da.delivery_task_id=v_task.id AND da.rider_user_id=v_actor_id
          AND da.status='rejected' AND NOT da.is_current
      ) THEN
        RETURN pg_catalog.jsonb_build_object('ok',true,'already_processed',true,'task_status','dispatch_pending');
      END IF;
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','RIDER_NOT_CURRENTLY_ASSIGNED','message','This delivery is not currently assigned to your Rider account.'));
    END IF;

    IF v_action='picked_up' THEN
      IF v_task.status='out_for_delivery' AND v_assignment.status='out_for_delivery' THEN
        RETURN pg_catalog.jsonb_build_object('ok',true,'already_processed',true,'task_status','out_for_delivery');
      END IF;
      IF v_task.status<>'accepted' OR v_assignment.status<>'accepted' OR v_order.status<>'ready' THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','DELIVERY_PICKUP_STATE_INVALID','message','Pickup is available only after this Rider accepts the offer.'));
      END IF;

      UPDATE public.delivery_tasks
      SET status='out_for_delivery',picked_up_at=v_now,out_for_delivery_at=v_now
      WHERE id=v_task.id AND status='accepted';

      UPDATE public.delivery_assignments
      SET status='out_for_delivery',picked_up_at=v_now
      WHERE id=v_assignment.id AND is_current;

      UPDATE public.orders
      SET status='out_for_delivery',out_for_delivery_at=v_now,
          last_status_changed_by=v_actor_id,last_status_actor_type='rider',
          last_status_change_reason='Rider confirmed pickup',updated_at=v_now
      WHERE id=v_order.id AND status='ready';

      INSERT INTO public.order_status_history(
        restaurant_id,branch_id,order_id,from_status,to_status,action,
        actor_user_id,actor_type,actor_role,reason_code,reason,
        metadata,request_id,changed_at
      ) VALUES(
        v_task.restaurant_id,v_task.branch_id,v_order.id,'ready','out_for_delivery','delivery_picked_up',
        v_actor_id,'rider','rider','RIDER_PICKED_UP','Rider confirmed pickup',
        pg_catalog.jsonb_build_object('delivery_task_id',v_task.id,'assignment_id',v_assignment.id),
        v_request_id,v_now
      );

      INSERT INTO public.delivery_task_events(
        restaurant_id,branch_id,delivery_task_id,assignment_id,event_type,
        from_status,to_status,actor_user_id,actor_type,actor_role,
        reason_code,metadata,request_id,occurred_at
      ) VALUES(
        v_task.restaurant_id,v_task.branch_id,v_task.id,v_assignment.id,'picked_up',
        'accepted','out_for_delivery',v_actor_id,'rider','rider','RIDER_PICKED_UP',
        pg_catalog.jsonb_build_object('order_id',v_order.id),v_request_id,v_now
      );

      RETURN pg_catalog.jsonb_build_object('ok',true,'task_status','out_for_delivery','order_status','out_for_delivery');
    END IF;

    IF v_action='delivered' THEN
      IF v_task.status<>'out_for_delivery'
         OR v_assignment.status<>'out_for_delivery'
         OR v_order.status<>'out_for_delivery' THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','DELIVERY_DELIVERED_STATE_INVALID','message','Mark Delivered only after pickup and while travelling to the customer.'));
      END IF;

      UPDATE public.delivery_tasks
      SET status='delivered',delivered_at=v_now
      WHERE id=v_task.id AND status='out_for_delivery';

      UPDATE public.delivery_assignments
      SET status='delivered',delivered_at=v_now,ended_at=v_now,
          is_current=false,end_reason='Delivered to customer'
      WHERE id=v_assignment.id AND is_current;

      UPDATE public.orders
      SET status='delivered',delivered_at=v_now,
          last_status_changed_by=v_actor_id,last_status_actor_type='rider',
          last_status_change_reason='Delivered to customer',updated_at=v_now
      WHERE id=v_order.id AND status='out_for_delivery';

      UPDATE public.rider_profiles
      SET availability_status=CASE WHEN accepting_jobs THEN 'available' ELSE 'offline' END,
          last_seen_at=v_now
      WHERE user_id=v_actor_id AND branch_id=v_task.branch_id
        AND restaurant_id=v_task.restaurant_id AND is_active;

      INSERT INTO public.order_status_history(
        restaurant_id,branch_id,order_id,from_status,to_status,action,
        actor_user_id,actor_type,actor_role,reason_code,reason,
        metadata,request_id,changed_at
      ) VALUES(
        v_task.restaurant_id,v_task.branch_id,v_order.id,'out_for_delivery','delivered','delivery_delivered',
        v_actor_id,'rider','rider','DELIVERY_COMPLETED','Delivered to customer',
        pg_catalog.jsonb_build_object('delivery_task_id',v_task.id,'assignment_id',v_assignment.id),
        v_request_id,v_now
      );

      INSERT INTO public.delivery_task_events(
        restaurant_id,branch_id,delivery_task_id,assignment_id,event_type,
        from_status,to_status,actor_user_id,actor_type,actor_role,
        reason_code,metadata,request_id,occurred_at
      ) VALUES(
        v_task.restaurant_id,v_task.branch_id,v_task.id,v_assignment.id,'delivered',
        'out_for_delivery','delivered',v_actor_id,'rider','rider','DELIVERY_COMPLETED',
        pg_catalog.jsonb_build_object('order_id',v_order.id),v_request_id,v_now
      );

      RETURN pg_catalog.jsonb_build_object('ok',true,'task_status','delivered','order_status','delivered');
    END IF;

    IF v_action='reject' THEN
      IF v_task.status='dispatch_pending' AND v_assignment.status='rejected' THEN
        RETURN pg_catalog.jsonb_build_object('ok',true,'already_processed',true,'task_status','dispatch_pending');
      END IF;
      IF v_task.status<>'accepted' OR v_assignment.status<>'accepted' OR v_reason IS NULL THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','DELIVERY_REJECT_STATE_INVALID','message','A reason is required to release an accepted delivery before pickup.'));
      END IF;
      IF pg_catalog.char_length(v_reason)>500 THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','DELIVERY_REASON_TOO_LONG','message','The reason must be 500 characters or fewer.'));
      END IF;

      UPDATE public.delivery_assignments
      SET status='rejected',is_current=false,ended_at=v_now,end_reason=v_reason
      WHERE id=v_assignment.id AND is_current;

      UPDATE public.delivery_tasks
      SET status='dispatch_pending',assigned_at=NULL
      WHERE id=v_task.id AND status='accepted';

      UPDATE public.rider_profiles
      SET availability_status=CASE WHEN accepting_jobs THEN 'available' ELSE 'offline' END,
          last_seen_at=v_now
      WHERE user_id=v_actor_id AND branch_id=v_task.branch_id
        AND restaurant_id=v_task.restaurant_id AND is_active;

      INSERT INTO public.delivery_task_events(
        restaurant_id,branch_id,delivery_task_id,offer_id,assignment_id,event_type,
        from_status,to_status,actor_user_id,actor_type,actor_role,
        reason_code,reason,metadata,request_id,occurred_at
      ) VALUES(
        v_task.restaurant_id,v_task.branch_id,v_task.id,v_assignment.offer_id,v_assignment.id,'assignment_rejected',
        'accepted','dispatch_pending',v_actor_id,'rider','rider',
        COALESCE(v_reason_code,'RIDER_CANNOT_COMPLETE'),v_reason,
        pg_catalog.jsonb_build_object('order_id',v_order.id),v_request_id,v_now
      );

      RETURN pg_catalog.jsonb_build_object('ok',true,'task_status','dispatch_pending','assignment_status','rejected');
    END IF;

    IF v_action='failed' THEN
      IF v_task.status='failed' AND v_assignment.status='failed' THEN
        RETURN pg_catalog.jsonb_build_object('ok',true,'already_processed',true,'task_status','failed');
      END IF;
      IF v_task.status<>'out_for_delivery' OR v_assignment.status<>'out_for_delivery' OR v_reason IS NULL THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','DELIVERY_FAILURE_STATE_INVALID','message','A reason is required to report an issue after pickup.'));
      END IF;
      IF pg_catalog.char_length(v_reason)>500 THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','DELIVERY_REASON_TOO_LONG','message','The reason must be 500 characters or fewer.'));
      END IF;

      UPDATE public.delivery_tasks
      SET status='failed',failed_at=v_now,failure_reason=v_reason
      WHERE id=v_task.id AND status='out_for_delivery';

      UPDATE public.delivery_assignments
      SET status='failed'
      WHERE id=v_assignment.id AND is_current;

      INSERT INTO public.delivery_task_events(
        restaurant_id,branch_id,delivery_task_id,assignment_id,event_type,
        from_status,to_status,actor_user_id,actor_type,actor_role,
        reason_code,reason,metadata,request_id,occurred_at
      ) VALUES(
        v_task.restaurant_id,v_task.branch_id,v_task.id,v_assignment.id,'delivery_failed',
        'out_for_delivery','failed',v_actor_id,'rider','rider',
        COALESCE(v_reason_code,'DELIVERY_FAILED'),v_reason,
        pg_catalog.jsonb_build_object('order_id',v_order.id),v_request_id,v_now
      );

      RETURN pg_catalog.jsonb_build_object('ok',true,'task_status','failed','return_confirmation_required',true);
    END IF;

    IF v_action='return_reported' THEN
      IF v_task.status='failed' AND v_task.return_reported_at IS NOT NULL
         AND v_task.return_reported_by=v_actor_id THEN
        RETURN pg_catalog.jsonb_build_object('ok',true,'already_processed',true,'task_status','failed','return_reported_at',v_task.return_reported_at);
      END IF;
      IF v_task.status<>'failed' OR v_assignment.status<>'failed' OR v_task.return_reported_at IS NOT NULL THEN
        RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
          'code','DELIVERY_RETURN_REPORT_STATE_INVALID','message','Report the physical return only after a failed delivery and handover to restaurant staff.'));
      END IF;

      UPDATE public.delivery_tasks
      SET return_reported_at=v_now,return_reported_by=v_actor_id
      WHERE id=v_task.id AND status='failed' AND return_reported_at IS NULL;

      INSERT INTO public.delivery_task_events(
        restaurant_id,branch_id,delivery_task_id,assignment_id,event_type,
        from_status,to_status,actor_user_id,actor_type,actor_role,
        reason_code,reason,metadata,request_id,occurred_at
      ) VALUES(
        v_task.restaurant_id,v_task.branch_id,v_task.id,v_assignment.id,'return_reported',
        'failed','failed',v_actor_id,'rider','rider','RETURN_HANDED_TO_RESTAURANT',
        'Rider reports physically handing the returned food to restaurant staff',
        pg_catalog.jsonb_build_object('order_id',v_order.id),v_request_id,v_now
      );

      RETURN pg_catalog.jsonb_build_object('ok',true,'task_status','failed','return_reported_at',v_now,'awaiting_staff_confirmation',true);
    END IF;
  END IF;

  -- Physical return is confirmed only by authorized staff, never by the Rider.
  IF v_action='confirm_return' THEN
    v_actor_role := app_private.flame_chick_delivery_staff_role(
      v_actor_id,v_task.restaurant_id,v_task.branch_id
    );
    IF v_actor_role IS NULL THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','RETURN_CONFIRMATION_STAFF_REQUIRED','message','Only an Admin, Owner, Manager or Cashier for this branch can confirm physical receipt.'));
    END IF;

    IF v_task.status='returned' AND v_task.return_confirmed_at IS NOT NULL THEN
      RETURN pg_catalog.jsonb_build_object('ok',true,'already_processed',true,'task_status','returned','order_status','returned');
    END IF;

    IF v_task.status<>'failed' OR v_task.return_reported_at IS NULL
       OR v_task.return_confirmed_at IS NOT NULL
       OR v_order.status<>'out_for_delivery' THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','RETURN_CONFIRMATION_STATE_INVALID','message','The Rider must report the physical return before staff can confirm it.'));
    END IF;

    SELECT da.* INTO v_assignment
    FROM public.delivery_assignments da
    WHERE da.delivery_task_id=v_task.id
      AND da.is_current
      AND da.status='failed'
    ORDER BY da.assigned_at DESC
    LIMIT 1
    FOR UPDATE;
    IF NOT FOUND THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','RETURN_ASSIGNMENT_NOT_FOUND','message','The active failed-delivery Rider assignment could not be found.'));
    END IF;

    v_reason := COALESCE(v_reason,'Physical return verified by authorized staff');
    IF pg_catalog.char_length(v_reason)>500 THEN
      RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
        'code','DELIVERY_REASON_TOO_LONG','message','The reason must be 500 characters or fewer.'));
    END IF;

    UPDATE public.delivery_tasks
    SET status='returned',return_confirmed_at=v_now,
        return_confirmed_by=v_actor_id,return_confirm_reason=v_reason
    WHERE id=v_task.id AND status='failed';

    UPDATE public.delivery_assignments
    SET status='returned',is_current=false,ended_at=v_now,end_reason=v_reason
    WHERE id=v_assignment.id AND is_current;

    UPDATE public.orders
    SET status='returned',returned_at=v_now,
        last_status_changed_by=v_actor_id,last_status_actor_type='staff',
        last_status_change_reason=v_reason,updated_at=v_now
    WHERE id=v_order.id AND status='out_for_delivery';

    UPDATE public.rider_profiles
    SET availability_status=CASE WHEN accepting_jobs THEN 'available' ELSE 'offline' END,
        last_seen_at=v_now
    WHERE user_id=v_assignment.rider_user_id
      AND branch_id=v_task.branch_id
      AND restaurant_id=v_task.restaurant_id
      AND is_active;

    INSERT INTO public.order_status_history(
      restaurant_id,branch_id,order_id,from_status,to_status,action,
      actor_user_id,actor_type,actor_role,reason_code,reason,
      metadata,request_id,changed_at
    ) VALUES(
      v_task.restaurant_id,v_task.branch_id,v_order.id,'out_for_delivery','returned','delivery_return_confirmed',
      v_actor_id,'staff',v_actor_role,'PHYSICAL_RETURN_CONFIRMED',v_reason,
      pg_catalog.jsonb_build_object('delivery_task_id',v_task.id,'assignment_id',v_assignment.id),
      v_request_id,v_now
    );

    INSERT INTO public.delivery_task_events(
      restaurant_id,branch_id,delivery_task_id,assignment_id,event_type,
      from_status,to_status,actor_user_id,actor_type,actor_role,
      reason_code,reason,metadata,request_id,occurred_at
    ) VALUES(
      v_task.restaurant_id,v_task.branch_id,v_task.id,v_assignment.id,'return_confirmed',
      'failed','returned',v_actor_id,'staff',v_actor_role,'PHYSICAL_RETURN_CONFIRMED',v_reason,
      pg_catalog.jsonb_build_object('order_id',v_order.id),v_request_id,v_now
    );

    RETURN pg_catalog.jsonb_build_object(
      'ok',true,'task_status','returned','order_status','returned',
      'return_confirmed_at',v_now,'return_confirmed_by',v_actor_id
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object('ok',false,'error',pg_catalog.jsonb_build_object(
    'code','DELIVERY_ACTION_INVALID','message','The delivery action is not supported.'));
END;
$function$

