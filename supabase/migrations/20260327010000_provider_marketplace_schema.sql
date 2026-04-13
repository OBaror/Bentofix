-- Provider marketplace schema: richer provider profile + reservable slots

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'provider_job_category' AND n.nspname = 'public'
  ) THEN
    CREATE TYPE public.provider_job_category AS ENUM (
      'electricien',
      'plombier',
      'serrurier',
      'chauffagiste',
      'peintre',
      'autre'
    );
  END IF;
END $$;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS first_name TEXT,
  ADD COLUMN IF NOT EXISTS last_name TEXT,
  ADD COLUMN IF NOT EXISTS job_category public.provider_job_category,
  ADD COLUMN IF NOT EXISTS base_rate DECIMAL(10,2);

ALTER TABLE public.profiles
  ALTER COLUMN bio TYPE TEXT;

CREATE TABLE IF NOT EXISTS public.provider_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  is_booked BOOLEAN NOT NULL DEFAULT FALSE,
  booked_ticket_id UUID REFERENCES public.tickets(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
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
  FOR ALL TO authenticated
  USING (provider_id = auth.uid())
  WITH CHECK (provider_id = auth.uid());

DROP POLICY IF EXISTS "provider_slots_owner_read" ON public.provider_slots;
CREATE POLICY "provider_slots_owner_read"
  ON public.provider_slots
  FOR SELECT TO authenticated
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
  FOR UPDATE TO authenticated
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
  WITH CHECK (is_booked = TRUE);
