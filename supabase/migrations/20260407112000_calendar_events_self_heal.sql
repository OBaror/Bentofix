-- Self-heal migration for live projects where migration history says planning was applied
-- but calendar_events and its RPCs are actually missing.

ALTER TABLE public.maintenance_tickets
  ADD COLUMN IF NOT EXISTS scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS duration_minutes integer NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS provider_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS provider_slot_id uuid REFERENCES public.provider_slots(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS quote_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS presta_accepts boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS provider_assigned_at timestamptz,
  ADD COLUMN IF NOT EXISTS provider_change_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS provider_fast_accept_scored_at timestamptz,
  ADD COLUMN IF NOT EXISTS payer_quote_validated_scored_at timestamptz,
  ADD COLUMN IF NOT EXISTS abusive_quote_refused_scored_at timestamptz,
  ADD COLUMN IF NOT EXISTS provider_change_penalized_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'maintenance_tickets_duration_minutes_chk'
  ) THEN
    ALTER TABLE public.maintenance_tickets
      ADD CONSTRAINT maintenance_tickets_duration_minutes_chk
      CHECK (duration_minutes > 0 AND duration_minutes <= 1440);
  END IF;
END $$;

ALTER TABLE public.maintenance_tickets DROP CONSTRAINT IF EXISTS maintenance_tickets_quote_status_chk;
ALTER TABLE public.maintenance_tickets
  ADD CONSTRAINT maintenance_tickets_quote_status_chk
  CHECK (quote_status IN ('pending', 'accepted', 'refused'));

CREATE TABLE IF NOT EXISTS public.calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.maintenance_tickets(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'RDV Maintenance',
  event_type text NOT NULL DEFAULT 'maintenance',
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT calendar_events_type_chk CHECK (event_type IN ('maintenance')),
  CONSTRAINT calendar_events_status_chk CHECK (status IN ('scheduled', 'completed', 'cancelled', 'rescheduled')),
  CONSTRAINT calendar_events_time_chk CHECK (end_at > start_at),
  CONSTRAINT calendar_events_ticket_unique UNIQUE (ticket_id)
);

CREATE INDEX IF NOT EXISTS idx_calendar_events_tenant_start ON public.calendar_events(tenant_id, start_at);
CREATE INDEX IF NOT EXISTS idx_calendar_events_provider_start ON public.calendar_events(provider_id, start_at);
CREATE INDEX IF NOT EXISTS idx_calendar_events_owner_start ON public.calendar_events(owner_id, start_at);
CREATE INDEX IF NOT EXISTS idx_calendar_events_property_start ON public.calendar_events(property_id, start_at);

ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "calendar_events_select_scoped" ON public.calendar_events;
CREATE POLICY "calendar_events_select_scoped"
  ON public.calendar_events
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = auth.uid()
    OR provider_id = auth.uid()
    OR owner_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.profiles pr
      WHERE (
          pr.id::text = auth.uid()::text
          OR coalesce(to_jsonb(pr) ->> 'user_id', '') = auth.uid()::text
        )
        AND coalesce(to_jsonb(pr) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS "calendar_events_insert_tenant" ON public.calendar_events;
CREATE POLICY "calendar_events_insert_tenant"
  ON public.calendar_events
  FOR INSERT
  TO authenticated
  WITH CHECK (
    tenant_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.maintenance_tickets mt
      WHERE mt.id = calendar_events.ticket_id
        AND mt.tenant_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "calendar_events_update_scoped" ON public.calendar_events;
CREATE POLICY "calendar_events_update_scoped"
  ON public.calendar_events
  FOR UPDATE
  TO authenticated
  USING (
    tenant_id = auth.uid()
    OR provider_id = auth.uid()
    OR owner_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.profiles pr
      WHERE (
          pr.id::text = auth.uid()::text
          OR coalesce(to_jsonb(pr) ->> 'user_id', '') = auth.uid()::text
        )
        AND coalesce(to_jsonb(pr) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  )
  WITH CHECK (
    tenant_id = auth.uid()
    OR provider_id = auth.uid()
    OR owner_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.profiles pr
      WHERE (
          pr.id::text = auth.uid()::text
          OR coalesce(to_jsonb(pr) ->> 'user_id', '') = auth.uid()::text
        )
        AND coalesce(to_jsonb(pr) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS "calendar_events_delete_admin" ON public.calendar_events;
CREATE POLICY "calendar_events_delete_admin"
  ON public.calendar_events
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles pr
      WHERE (
          pr.id::text = auth.uid()::text
          OR coalesce(to_jsonb(pr) ->> 'user_id', '') = auth.uid()::text
        )
        AND coalesce(to_jsonb(pr) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  );

CREATE OR REPLACE FUNCTION public.set_calendar_event_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_calendar_event_updated_at ON public.calendar_events;
CREATE TRIGGER trg_calendar_event_updated_at
  BEFORE UPDATE ON public.calendar_events
  FOR EACH ROW
  EXECUTE FUNCTION public.set_calendar_event_updated_at();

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
  v_end_at timestamptz;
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

  SELECT owner_id
  INTO v_owner_id
  FROM public.properties
  WHERE id = v_ticket.property_id;

  v_end_at := p_start_at + make_interval(mins => p_duration_minutes);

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
    p_provider_id,
    v_owner_id,
    v_result.property_id,
    'RDV Maintenance',
    'maintenance',
    p_start_at,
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
    status = 'rescheduled',
    updated_at = now();

  IF p_slot_id IS NOT NULL THEN
    UPDATE public.provider_slots
    SET is_booked = TRUE,
        booked_ticket_id = p_ticket_id
    WHERE id = p_slot_id;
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
  RETURNING * INTO v_event;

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

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_publication
    WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'calendar_events'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.calendar_events;
  END IF;
END $$;