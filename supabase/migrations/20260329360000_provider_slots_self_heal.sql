-- Self-heal for Agenda runtime error: missing public.provider_slots in schema cache.

CREATE TABLE IF NOT EXISTS public.provider_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  is_booked boolean NOT NULL DEFAULT false,
  booked_ticket_id uuid REFERENCES public.tickets(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_at > start_at)
);

CREATE INDEX IF NOT EXISTS idx_provider_slots_provider_start
  ON public.provider_slots(provider_id, start_at);

CREATE INDEX IF NOT EXISTS idx_provider_slots_booked
  ON public.provider_slots(is_booked);

ALTER TABLE public.provider_slots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "provider_slots_provider_all" ON public.provider_slots;
CREATE POLICY "provider_slots_provider_all"
  ON public.provider_slots
  FOR ALL
  TO authenticated
  USING (provider_id = auth.uid())
  WITH CHECK (provider_id = auth.uid());

DROP POLICY IF EXISTS "provider_slots_owner_read" ON public.provider_slots;
CREATE POLICY "provider_slots_owner_read"
  ON public.provider_slots
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE (
          p.id::text = auth.uid()::text
          OR coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        AND (
          lower(coalesce(to_jsonb(p) ->> 'role', '')) = 'proprietaire'
          OR lower(coalesce(to_jsonb(p) ->> 'role_text', '')) IN ('owner', 'proprietaire')
        )
    )
  );

DROP POLICY IF EXISTS "provider_slots_owner_update_book" ON public.provider_slots;
CREATE POLICY "provider_slots_owner_update_book"
  ON public.provider_slots
  FOR UPDATE
  TO authenticated
  USING (
    NOT is_booked
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE (
          p.id::text = auth.uid()::text
          OR coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        AND (
          lower(coalesce(to_jsonb(p) ->> 'role', '')) = 'proprietaire'
          OR lower(coalesce(to_jsonb(p) ->> 'role_text', '')) IN ('owner', 'proprietaire')
        )
    )
  )
  WITH CHECK (is_booked = true);

-- Refresh PostgREST schema cache so the table is discoverable immediately.
NOTIFY pgrst, 'reload schema';