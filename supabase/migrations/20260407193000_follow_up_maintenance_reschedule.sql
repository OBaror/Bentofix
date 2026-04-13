CREATE OR REPLACE FUNCTION public.schedule_maintenance_ticket(
  p_ticket_id uuid,
  p_provider_id uuid,
  p_start_at timestamptz,
  p_duration_minutes integer DEFAULT 60,
  p_slot_id uuid DEFAULT NULL
)
RETURNS public.maintenance_tickets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket public.maintenance_tickets%ROWTYPE;
  v_slot public.provider_slots%ROWTYPE;
  v_result public.maintenance_tickets%ROWTYPE;
  v_owner_id uuid;
BEGIN
  SELECT *
  INTO v_ticket
  FROM public.maintenance_tickets
  WHERE id = p_ticket_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ticket introuvable';
  END IF;

  IF v_ticket.tenant_id <> auth.uid() THEN
    RAISE EXCEPTION 'Acces refuse';
  END IF;

  IF p_duration_minutes IS NULL OR p_duration_minutes <= 0 OR p_duration_minutes > 1440 THEN
    RAISE EXCEPTION 'Duree invalide';
  END IF;

  IF p_slot_id IS NOT NULL THEN
    SELECT *
    INTO v_slot
    FROM public.provider_slots
    WHERE id = p_slot_id
      AND provider_id = p_provider_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Créneau prestataire introuvable';
    END IF;

    IF v_slot.is_booked THEN
      RAISE EXCEPTION 'Ce créneau est déjà réservé';
    END IF;

    IF v_slot.start_at <> p_start_at THEN
      RAISE EXCEPTION 'Le créneau ne correspond pas à l''horaire choisi';
    END IF;
  END IF;

  UPDATE public.maintenance_tickets
  SET
    provider_id = p_provider_id,
    provider_slot_id = COALESCE(p_slot_id, provider_slot_id),
    scheduled_at = p_start_at,
    duration_minutes = p_duration_minutes,
    presta_accepts = TRUE,
    provider_assigned_at = COALESCE(provider_assigned_at, now()),
    provider_change_requested_at = NULL,
    provider_change_penalized_at = NULL,
    status = CASE WHEN v_ticket.quote_status = 'accepted' THEN 'RDV Fixé' ELSE 'Assigné' END,
    quote_status = CASE WHEN v_ticket.quote_status = 'accepted' THEN 'accepted' ELSE 'pending' END,
    quote_amount = CASE WHEN v_ticket.quote_status = 'accepted' THEN v_ticket.quote_amount ELSE NULL END,
    quote_pdf_url = CASE WHEN v_ticket.quote_status = 'accepted' THEN v_ticket.quote_pdf_url ELSE NULL END,
    abusive_quote_refused_scored_at = CASE WHEN v_ticket.quote_status = 'accepted' THEN v_ticket.abusive_quote_refused_scored_at ELSE NULL END,
    payer_quote_validated_scored_at = CASE WHEN v_ticket.quote_status = 'accepted' THEN v_ticket.payer_quote_validated_scored_at ELSE NULL END,
    finance_updated_at = now()
  WHERE id = p_ticket_id
  RETURNING *
  INTO v_result;

  IF p_slot_id IS NOT NULL THEN
    UPDATE public.provider_slots
    SET is_booked = TRUE
    WHERE id = p_slot_id;
  END IF;

  IF v_result.quote_status = 'accepted' THEN
    SELECT owner_id
    INTO v_owner_id
    FROM public.properties
    WHERE id = v_result.property_id;

    INSERT INTO public.calendar_events (
      ticket_id,
      tenant_id,
      provider_id,
      owner_id,
      property_id,
      title,
      event_type,
      start_at,
      end_at,
      status
    )
    VALUES (
      v_result.id,
      v_result.tenant_id,
      v_result.provider_id,
      v_owner_id,
      v_result.property_id,
      'RDV Maintenance',
      'maintenance',
      v_result.scheduled_at,
      v_result.scheduled_at + make_interval(mins => v_result.duration_minutes),
      'scheduled'
    )
    ON CONFLICT (ticket_id)
    DO UPDATE SET
      provider_id = EXCLUDED.provider_id,
      owner_id = EXCLUDED.owner_id,
      property_id = EXCLUDED.property_id,
      start_at = EXCLUDED.start_at,
      end_at = EXCLUDED.end_at,
      title = EXCLUDED.title,
      status = 'scheduled',
      updated_at = now();
  END IF;

  IF v_result.provider_fast_accept_scored_at IS NULL
     AND v_result.created_at >= now() - interval '2 hours' THEN
    PERFORM public.update_bento_score(
      p_provider_id,
      'maintenance_provider_fast_accept',
      jsonb_build_object('ticket_id', p_ticket_id),
      10,
      'Mission maintenance acceptée en moins de 2h',
      'maintenance_provider_fast_accept'
    );

    UPDATE public.maintenance_tickets
    SET provider_fast_accept_scored_at = now()
    WHERE id = p_ticket_id;

    SELECT *
    INTO v_result
    FROM public.maintenance_tickets
    WHERE id = p_ticket_id;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.schedule_maintenance_ticket(uuid, uuid, timestamptz, integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.schedule_maintenance_ticket(uuid, uuid, timestamptz, integer, uuid) TO authenticated;