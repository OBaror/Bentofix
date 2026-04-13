-- Dynamic Planning module for Bento-Tickets
-- Adds scheduling fields on maintenance_tickets and shared calendar_events source of truth.

ALTER TABLE public.maintenance_tickets
  ADD COLUMN IF NOT EXISTS scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS duration_minutes integer NOT NULL DEFAULT 60;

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

CREATE INDEX IF NOT EXISTS idx_calendar_events_tenant_start
  ON public.calendar_events(tenant_id, start_at);

CREATE INDEX IF NOT EXISTS idx_calendar_events_provider_start
  ON public.calendar_events(provider_id, start_at);

CREATE INDEX IF NOT EXISTS idx_calendar_events_owner_start
  ON public.calendar_events(owner_id, start_at);

CREATE INDEX IF NOT EXISTS idx_calendar_events_property_start
  ON public.calendar_events(property_id, start_at);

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
  p_duration_minutes integer DEFAULT 60
)
RETURNS public.calendar_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket public.maintenance_tickets%ROWTYPE;
  v_owner_id uuid;
  v_end_at timestamptz;
  v_event public.calendar_events;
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

  SELECT owner_id
  INTO v_owner_id
  FROM public.properties
  WHERE id = v_ticket.property_id;

  v_end_at := p_start_at + make_interval(mins => p_duration_minutes);

  UPDATE public.maintenance_tickets
  SET
    scheduled_at = p_start_at,
    duration_minutes = p_duration_minutes,
    status = 'RDV Fixé'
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
    p_provider_id,
    v_owner_id,
    v_ticket.property_id,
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
    updated_at = now()
  RETURNING *
  INTO v_event;

  RETURN v_event;
END;
$$;

REVOKE ALL ON FUNCTION public.schedule_maintenance_ticket(uuid, uuid, timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.schedule_maintenance_ticket(uuid, uuid, timestamptz, integer) TO authenticated;
