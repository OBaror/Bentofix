-- Self-heal migration: ensure provider availability tables and policies exist.

CREATE TABLE IF NOT EXISTS public.provider_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day_of_week int NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time time NOT NULL,
  end_time time NOT NULL,
  is_recurring boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (start_time < end_time)
);

CREATE TABLE IF NOT EXISTS public.provider_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  exception_date date NOT NULL,
  start_time time,
  end_time time,
  is_unavailable boolean NOT NULL DEFAULT true,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (start_time IS NULL OR end_time IS NULL OR start_time < end_time)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_provider_availability_slot
  ON public.provider_availability(provider_id, day_of_week, start_time, end_time, is_recurring);

CREATE INDEX IF NOT EXISTS idx_provider_availability_provider_day_start
  ON public.provider_availability(provider_id, day_of_week, start_time);

CREATE INDEX IF NOT EXISTS idx_provider_exceptions_provider_date
  ON public.provider_exceptions(provider_id, exception_date);

ALTER TABLE public.provider_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_exceptions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.provider_availability
  DROP CONSTRAINT IF EXISTS provider_availability_provider_id_fkey;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'provider_availability_provider_id_fkey'
  ) THEN
    ALTER TABLE public.provider_availability
      ADD CONSTRAINT provider_availability_provider_id_fkey
      FOREIGN KEY (provider_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
END $$;

ALTER TABLE public.provider_exceptions
  DROP CONSTRAINT IF EXISTS provider_exceptions_provider_id_fkey;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'provider_exceptions_provider_id_fkey'
  ) THEN
    ALTER TABLE public.provider_exceptions
      ADD CONSTRAINT provider_exceptions_provider_id_fkey
      FOREIGN KEY (provider_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
END $$;

DROP POLICY IF EXISTS "provider_availability_select_authenticated" ON public.provider_availability;
CREATE POLICY "provider_availability_select_authenticated"
  ON public.provider_availability
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "provider_availability_insert_provider_only" ON public.provider_availability;
CREATE POLICY "provider_availability_insert_provider_only"
  ON public.provider_availability
  FOR INSERT
  TO authenticated
  WITH CHECK (provider_id = auth.uid());

DROP POLICY IF EXISTS "provider_availability_update_provider_only" ON public.provider_availability;
CREATE POLICY "provider_availability_update_provider_only"
  ON public.provider_availability
  FOR UPDATE
  TO authenticated
  USING (provider_id = auth.uid())
  WITH CHECK (provider_id = auth.uid());

DROP POLICY IF EXISTS "provider_availability_delete_provider_only" ON public.provider_availability;
CREATE POLICY "provider_availability_delete_provider_only"
  ON public.provider_availability
  FOR DELETE
  TO authenticated
  USING (provider_id = auth.uid());

DROP POLICY IF EXISTS "provider_exceptions_select_authenticated" ON public.provider_exceptions;
CREATE POLICY "provider_exceptions_select_authenticated"
  ON public.provider_exceptions
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "provider_exceptions_insert_provider_only" ON public.provider_exceptions;
CREATE POLICY "provider_exceptions_insert_provider_only"
  ON public.provider_exceptions
  FOR INSERT
  TO authenticated
  WITH CHECK (provider_id = auth.uid());

DROP POLICY IF EXISTS "provider_exceptions_update_provider_only" ON public.provider_exceptions;
CREATE POLICY "provider_exceptions_update_provider_only"
  ON public.provider_exceptions
  FOR UPDATE
  TO authenticated
  USING (provider_id = auth.uid())
  WITH CHECK (provider_id = auth.uid());

DROP POLICY IF EXISTS "provider_exceptions_delete_provider_only" ON public.provider_exceptions;
CREATE POLICY "provider_exceptions_delete_provider_only"
  ON public.provider_exceptions
  FOR DELETE
  TO authenticated
  USING (provider_id = auth.uid());
