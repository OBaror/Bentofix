-- Self-heal patch for environments where bookings/transactions were not created.
CREATE TABLE IF NOT EXISTS public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL,
  tenant_user_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  status text NOT NULL DEFAULT 'requested',
  monthly_rent numeric(12,2),
  deposit_amount numeric(12,2) DEFAULT 0,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (start_date <= end_date)
);

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS property_id uuid,
  ADD COLUMN IF NOT EXISTS tenant_user_id uuid,
  ADD COLUMN IF NOT EXISTS owner_id uuid,
  ADD COLUMN IF NOT EXISTS start_date date,
  ADD COLUMN IF NOT EXISTS end_date date,
  ADD COLUMN IF NOT EXISTS status text,
  ADD COLUMN IF NOT EXISTS monthly_rent numeric(12,2),
  ADD COLUMN IF NOT EXISTS deposit_amount numeric(12,2),
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS created_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz;

UPDATE public.bookings
SET
  status = COALESCE(status, 'requested'),
  deposit_amount = COALESCE(deposit_amount, 0),
  created_at = COALESCE(created_at, now()),
  updated_at = COALESCE(updated_at, now())
WHERE status IS NULL
   OR deposit_amount IS NULL
   OR created_at IS NULL
   OR updated_at IS NULL;

ALTER TABLE public.bookings
  ALTER COLUMN status SET DEFAULT 'requested',
  ALTER COLUMN deposit_amount SET DEFAULT 0,
  ALTER COLUMN created_at SET DEFAULT now(),
  ALTER COLUMN updated_at SET DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'bookings_status_check'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_status_check
      CHECK (status IN ('requested', 'confirmed', 'rejected', 'cancelled', 'completed'));
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_bookings_tenant_user_id ON public.bookings(tenant_user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_owner_id ON public.bookings(owner_id);
CREATE INDEX IF NOT EXISTS idx_bookings_property_id ON public.bookings(property_id);
CREATE INDEX IF NOT EXISTS idx_bookings_status_dates ON public.bookings(status, start_date, end_date);

CREATE OR REPLACE FUNCTION public.touch_bookings_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_bookings_updated_at ON public.bookings;
CREATE TRIGGER trg_touch_bookings_updated_at
BEFORE UPDATE ON public.bookings
FOR EACH ROW
EXECUTE FUNCTION public.touch_bookings_updated_at();

CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL,
  type text NOT NULL,
  amount numeric(12,2) NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  due_date date NOT NULL,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS booking_id uuid,
  ADD COLUMN IF NOT EXISTS type text,
  ADD COLUMN IF NOT EXISTS amount numeric(12,2),
  ADD COLUMN IF NOT EXISTS status text,
  ADD COLUMN IF NOT EXISTS due_date date,
  ADD COLUMN IF NOT EXISTS paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS created_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz;

UPDATE public.transactions
SET
  status = COALESCE(status, 'pending'),
  created_at = COALESCE(created_at, now()),
  updated_at = COALESCE(updated_at, now())
WHERE status IS NULL
   OR created_at IS NULL
   OR updated_at IS NULL;

ALTER TABLE public.transactions
  ALTER COLUMN status SET DEFAULT 'pending',
  ALTER COLUMN created_at SET DEFAULT now(),
  ALTER COLUMN updated_at SET DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'transactions_type_check'
      AND conrelid = 'public.transactions'::regclass
  ) THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT transactions_type_check
      CHECK (type IN ('loyer', 'acompte', 'caution'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'transactions_status_check'
      AND conrelid = 'public.transactions'::regclass
  ) THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT transactions_status_check
      CHECK (status IN ('pending', 'paid'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'transactions_amount_check'
      AND conrelid = 'public.transactions'::regclass
  ) THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT transactions_amount_check
      CHECK (amount >= 0);
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_transactions_booking_id ON public.transactions(booking_id);
CREATE INDEX IF NOT EXISTS idx_transactions_status_due ON public.transactions(status, due_date);

CREATE OR REPLACE FUNCTION public.touch_transactions_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_transactions_updated_at ON public.transactions;
CREATE TRIGGER trg_touch_transactions_updated_at
BEFORE UPDATE ON public.transactions
FOR EACH ROW
EXECUTE FUNCTION public.touch_transactions_updated_at();

ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'bookings'
      AND policyname = 'bookings_select_related'
  ) THEN
    DROP POLICY "bookings_select_related" ON public.bookings;
  END IF;

  IF to_regprocedure('public.has_platform_role(uuid,text[])') IS NOT NULL THEN
    EXECUTE $policy$
      CREATE POLICY "bookings_select_related"
      ON public.bookings FOR SELECT TO authenticated
      USING (
        tenant_user_id = auth.uid()
        OR owner_id = auth.uid()
        OR public.has_platform_role(auth.uid(), ARRAY['admin', 'super_admin'])
      )
    $policy$;
  ELSE
    CREATE POLICY "bookings_select_related"
      ON public.bookings FOR SELECT TO authenticated
      USING (tenant_user_id = auth.uid() OR owner_id = auth.uid());
  END IF;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'transactions'
      AND policyname = 'transactions_select_related'
  ) THEN
    DROP POLICY "transactions_select_related" ON public.transactions;
  END IF;

  IF to_regprocedure('public.has_platform_role(uuid,text[])') IS NOT NULL THEN
    EXECUTE $policy$
      CREATE POLICY "transactions_select_related"
      ON public.transactions FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public.bookings b
          WHERE b.id = transactions.booking_id
            AND (b.tenant_user_id = auth.uid() OR b.owner_id = auth.uid())
        )
        OR public.has_platform_role(auth.uid(), ARRAY['admin', 'super_admin'])
      )
    $policy$;
  ELSE
    CREATE POLICY "transactions_select_related"
      ON public.transactions FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public.bookings b
          WHERE b.id = transactions.booking_id
            AND (b.tenant_user_id = auth.uid() OR b.owner_id = auth.uid())
        )
      );
  END IF;
END;
$$;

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
      AND tablename = 'transactions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.transactions;
  END IF;
END;
$$;
