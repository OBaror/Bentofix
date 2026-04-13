ALTER TABLE public.maintenance_tickets
  ADD COLUMN IF NOT EXISTS provider_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS provider_slot_id UUID REFERENCES public.provider_slots(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS quote_status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS presta_accepts BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS provider_assigned_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS provider_change_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS provider_fast_accept_scored_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS payer_quote_validated_scored_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS abusive_quote_refused_scored_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS provider_change_penalized_at TIMESTAMPTZ;

UPDATE public.maintenance_tickets mt
SET
  provider_id = COALESCE(mt.provider_id, ce.provider_id),
  presta_accepts = COALESCE(mt.presta_accepts, ce.provider_id IS NOT NULL, FALSE),
  provider_assigned_at = COALESCE(mt.provider_assigned_at, ce.created_at)
FROM public.calendar_events ce
WHERE ce.ticket_id = mt.id
  AND (
    mt.provider_id IS NULL
    OR mt.provider_assigned_at IS NULL
  );

UPDATE public.maintenance_tickets mt
SET
  provider_id = COALESCE(mt.provider_id, i.provider_id),
  presta_accepts = COALESCE(mt.presta_accepts, i.provider_id IS NOT NULL, FALSE),
  provider_assigned_at = COALESCE(mt.provider_assigned_at, i.created_at)
FROM public.invoices i
WHERE i.maintenance_ticket_id = mt.id
  AND (
    mt.provider_id IS NULL
    OR mt.provider_assigned_at IS NULL
  );

UPDATE public.maintenance_tickets
SET quote_status = CASE
  WHEN status IN ('RDV Fixé', 'Terminé') THEN 'accepted'
  ELSE 'pending'
END
WHERE quote_status IS NULL OR quote_status NOT IN ('pending', 'accepted', 'refused');

ALTER TABLE public.maintenance_tickets DROP CONSTRAINT IF EXISTS maintenance_tickets_status_chk;
ALTER TABLE public.maintenance_tickets
  ADD CONSTRAINT maintenance_tickets_status_chk
  CHECK (status IN ('Ouvert', 'Prestataire assigné', 'Assigné', 'Devis à Valider', 'RDV Fixé', 'Changement prestataire demandé', 'Terminé'));

ALTER TABLE public.maintenance_tickets DROP CONSTRAINT IF EXISTS maintenance_tickets_quote_status_chk;
ALTER TABLE public.maintenance_tickets
  ADD CONSTRAINT maintenance_tickets_quote_status_chk
  CHECK (quote_status IN ('pending', 'accepted', 'refused'));

CREATE INDEX IF NOT EXISTS idx_maintenance_tickets_provider_id
  ON public.maintenance_tickets(provider_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_maintenance_tickets_quote_status
  ON public.maintenance_tickets(quote_status);

CREATE OR REPLACE FUNCTION public.can_access_provider_marketplace(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.maintenance_tickets mt
    WHERE mt.tenant_id = p_tenant_id
      AND mt.status IN ('Ouvert', 'Prestataire assigné', 'Assigné', 'Devis à Valider', 'Changement prestataire demandé')
      AND mt.quote_status <> 'accepted'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_search_providers(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.can_access_provider_marketplace(p_user_id)
  OR EXISTS (
    SELECT 1
    FROM public.tickets t
    WHERE t.user_id = p_user_id
      AND t.status IN ('ouvert', 'assigne', 'pending_quote', 'validation_required', 'en_cours', 'reported')
  );
$$;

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
    provider_assigned_at = now(),
    provider_change_requested_at = NULL,
    provider_change_penalized_at = NULL,
    status = 'Assigné',
    quote_status = 'pending',
    quote_amount = NULL,
    quote_pdf_url = NULL,
    abusive_quote_refused_scored_at = NULL,
    payer_quote_validated_scored_at = NULL,
    finance_updated_at = now()
  WHERE id = p_ticket_id
  RETURNING *
  INTO v_result;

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

CREATE OR REPLACE FUNCTION public.accept_maintenance_quote(
  p_ticket_id uuid,
  p_invoice_id uuid DEFAULT NULL
)
RETURNS public.calendar_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket public.maintenance_tickets%ROWTYPE;
  v_owner_id uuid;
  v_invoice public.invoices%ROWTYPE;
  v_end_at timestamptz;
  v_event public.calendar_events%ROWTYPE;
  v_payer_id uuid;
  v_quote_reference_at timestamptz;
BEGIN
  SELECT *
  INTO v_ticket
  FROM public.maintenance_tickets
  WHERE id = p_ticket_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ticket introuvable';
  END IF;

  SELECT owner_id
  INTO v_owner_id
  FROM public.properties
  WHERE id = v_ticket.property_id;

  v_payer_id := CASE
    WHEN v_ticket.responsibility = 'tenant' THEN v_ticket.tenant_id
    ELSE v_owner_id
  END;

  IF v_payer_id IS NULL OR auth.uid() <> v_payer_id THEN
    RAISE EXCEPTION 'Seul le payeur désigné peut valider le devis';
  END IF;

  IF v_ticket.provider_id IS NULL OR v_ticket.scheduled_at IS NULL THEN
    RAISE EXCEPTION 'Le ticket n''est pas encore assigné à un prestataire';
  END IF;

  SELECT *
  INTO v_invoice
  FROM public.invoices
    WHERE (p_invoice_id IS NOT NULL AND id = p_invoice_id)
      OR maintenance_ticket_id = p_ticket_id
  ORDER BY CASE WHEN id = p_invoice_id THEN 0 ELSE 1 END, created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aucun devis maintenance associé';
  END IF;

  IF v_ticket.responsibility = 'owner' AND v_invoice.owner_approved_at IS NULL THEN
    UPDATE public.invoices
    SET owner_approved_at = now(), owner_approved_by = auth.uid()
    WHERE id = v_invoice.id
    RETURNING * INTO v_invoice;
  END IF;

  v_end_at := v_ticket.scheduled_at + make_interval(mins => v_ticket.duration_minutes);

  UPDATE public.maintenance_tickets
  SET
    status = 'RDV Fixé',
    quote_status = 'accepted',
    payer_quote_validated_scored_at = COALESCE(payer_quote_validated_scored_at, now())
  WHERE id = p_ticket_id;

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
    v_ticket.id,
    v_ticket.tenant_id,
    v_ticket.provider_id,
    v_owner_id,
    v_ticket.property_id,
    'RDV Maintenance',
    'maintenance',
    v_ticket.scheduled_at,
    v_end_at,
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
    updated_at = now()
  RETURNING *
  INTO v_event;

  UPDATE public.provider_slots
  SET is_booked = TRUE
  WHERE id = v_ticket.provider_slot_id;

  v_quote_reference_at := COALESCE(v_invoice.created_at, v_ticket.finance_updated_at, v_ticket.updated_at, v_ticket.created_at);

  IF v_ticket.payer_quote_validated_scored_at IS NULL
     AND v_quote_reference_at >= now() - interval '24 hours' THEN
    PERFORM public.update_bento_score(
      v_payer_id,
      'maintenance_quote_validated_fast',
      jsonb_build_object('ticket_id', p_ticket_id),
      10,
      'Devis maintenance validé en moins de 24h',
      'maintenance_quote_validated_fast'
    );
  END IF;

  RETURN v_event;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_maintenance_quote(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_maintenance_quote(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.request_maintenance_provider_change(
  p_ticket_id uuid,
  p_reason text DEFAULT NULL,
  p_penalty integer DEFAULT -5,
  p_penalty_reason text DEFAULT 'Changement de prestataire demandé par le locataire'
)
RETURNS public.maintenance_tickets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket public.maintenance_tickets%ROWTYPE;
  v_result public.maintenance_tickets%ROWTYPE;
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

  IF v_ticket.provider_id IS NOT NULL
     AND v_ticket.provider_change_penalized_at IS NULL THEN
    PERFORM public.update_bento_score(
      v_ticket.provider_id,
      'maintenance_provider_change_requested',
      jsonb_build_object('ticket_id', p_ticket_id, 'reason', p_reason),
      p_penalty,
      p_penalty_reason,
      'maintenance_provider_change_requested'
    );
  END IF;

  UPDATE public.provider_slots
  SET is_booked = FALSE,
      booked_ticket_id = NULL
  WHERE id = v_ticket.provider_slot_id;

  DELETE FROM public.calendar_events
  WHERE ticket_id = p_ticket_id;

  UPDATE public.invoices
  SET status = CASE WHEN status = 'paid' THEN status ELSE 'cancelled' END
  WHERE maintenance_ticket_id = p_ticket_id;

  UPDATE public.maintenance_tickets
  SET
    provider_id = NULL,
    provider_slot_id = NULL,
    presta_accepts = FALSE,
    provider_change_requested_at = now(),
    provider_change_penalized_at = COALESCE(provider_change_penalized_at, now()),
    status = 'Changement prestataire demandé',
    quote_status = CASE WHEN p_penalty = 0 THEN 'refused' ELSE 'pending' END,
    scheduled_at = NULL,
    quote_amount = NULL,
    quote_pdf_url = NULL,
    finance_updated_at = now()
  WHERE id = p_ticket_id
  RETURNING *
  INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.request_maintenance_provider_change(uuid, text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_maintenance_provider_change(uuid, text, integer, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.reject_maintenance_quote(
  p_ticket_id uuid,
  p_reason text DEFAULT 'Devis refusé pour prix abusif'
)
RETURNS public.maintenance_tickets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket public.maintenance_tickets%ROWTYPE;
  v_owner_id uuid;
  v_payer_id uuid;
BEGIN
  SELECT *
  INTO v_ticket
  FROM public.maintenance_tickets
  WHERE id = p_ticket_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ticket introuvable';
  END IF;

  SELECT owner_id
  INTO v_owner_id
  FROM public.properties
  WHERE id = v_ticket.property_id;

  v_payer_id := CASE
    WHEN v_ticket.responsibility = 'tenant' THEN v_ticket.tenant_id
    ELSE v_owner_id
  END;

  IF v_payer_id IS NULL OR auth.uid() <> v_payer_id THEN
    RAISE EXCEPTION 'Seul le payeur désigné peut refuser le devis';
  END IF;

  IF v_ticket.provider_id IS NOT NULL
     AND v_ticket.abusive_quote_refused_scored_at IS NULL THEN
    PERFORM public.update_bento_score(
      v_ticket.provider_id,
      'maintenance_quote_abusive_refusal',
      jsonb_build_object('ticket_id', p_ticket_id, 'reason', p_reason),
      -20,
      'Devis refusé pour prix abusif',
      'maintenance_quote_abusive_refusal'
    );
  END IF;

  RETURN public.request_maintenance_provider_change(
    p_ticket_id,
    p_reason,
    0,
    p_reason
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reject_maintenance_quote(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reject_maintenance_quote(uuid, text) TO authenticated;