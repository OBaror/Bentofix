-- ================================================================
-- Residential Lease Applications: full workflow
-- - document_status on profiles (document lock gating)
-- - occupied_units on properties  
-- - applications table: submitted -> under_review -> lease_signed
-- - Trigger: lease_signed -> occupied_units increment on properties
-- - Trigger: entry_date >= CURRENT_DATE + 30 days
-- ================================================================

-- 1. Add document_status to profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS document_status TEXT NOT NULL DEFAULT 'pending';

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_document_status_chk;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_document_status_chk
    CHECK (document_status IN ('pending', 'verified', 'rejected'));

-- 2. Add occupied_units counter to properties
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS occupied_units INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.properties
  DROP CONSTRAINT IF EXISTS properties_occupied_units_chk;
ALTER TABLE public.properties
  ADD CONSTRAINT properties_occupied_units_chk
    CHECK (occupied_units >= 0);

-- 3. applications table
CREATE TABLE IF NOT EXISTS public.applications (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID        NOT NULL REFERENCES auth.users(id)       ON DELETE CASCADE,
  property_id     UUID        NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  owner_id        UUID        NOT NULL REFERENCES auth.users(id)        ON DELETE CASCADE,
  status          TEXT        NOT NULL DEFAULT 'submitted',
  entry_date      DATE        NOT NULL,
  duration_months INTEGER     NOT NULL DEFAULT 12,
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT applications_status_chk
    CHECK (status IN ('submitted', 'under_review', 'lease_signed', 'rejected')),
  CONSTRAINT applications_duration_months_chk
    CHECK (duration_months >= 1 AND duration_months <= 240)
);

-- One active application per (tenant, property) — only blocked when not rejected
CREATE UNIQUE INDEX IF NOT EXISTS uidx_applications_active_tenant_property
  ON public.applications(tenant_id, property_id)
  WHERE status NOT IN ('rejected');

CREATE INDEX IF NOT EXISTS idx_applications_property_status
  ON public.applications(property_id, status);

CREATE INDEX IF NOT EXISTS idx_applications_tenant_status
  ON public.applications(tenant_id, status);

ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;

-- RLS: tenant sees own; owner sees on their property; admin sees all
DROP POLICY IF EXISTS "applications_select" ON public.applications;
CREATE POLICY "applications_select"
  ON public.applications FOR SELECT TO authenticated
  USING (
    tenant_id = auth.uid()
    OR owner_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.profiles pr
      WHERE pr.id::text = auth.uid()::text
        AND coalesce(to_jsonb(pr) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS "applications_insert_tenant" ON public.applications;
CREATE POLICY "applications_insert_tenant"
  ON public.applications FOR INSERT TO authenticated
  WITH CHECK (tenant_id = auth.uid());

DROP POLICY IF EXISTS "applications_update_owner_admin" ON public.applications;
CREATE POLICY "applications_update_owner_admin"
  ON public.applications FOR UPDATE TO authenticated
  USING (
    owner_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.profiles pr
      WHERE pr.id::text = auth.uid()::text
        AND coalesce(to_jsonb(pr) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  )
  WITH CHECK (
    owner_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.profiles pr
      WHERE pr.id::text = auth.uid()::text
        AND coalesce(to_jsonb(pr) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  );

-- updated_at trigger
CREATE OR REPLACE FUNCTION public.set_application_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_application_updated_at ON public.applications;
CREATE TRIGGER trg_application_updated_at
  BEFORE UPDATE ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.set_application_updated_at();

-- 4. Trigger: sync properties.occupied_units when lease is signed / un-signed
CREATE OR REPLACE FUNCTION public.sync_property_occupied_units()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  -- Becoming lease_signed → increment
  IF TG_OP = 'UPDATE'
     AND NEW.status = 'lease_signed'
     AND OLD.status <> 'lease_signed' THEN
    UPDATE public.properties
    SET occupied_units = GREATEST(0, occupied_units + 1)
    WHERE id = NEW.property_id;
  END IF;

  -- Leaving lease_signed → decrement
  IF TG_OP = 'UPDATE'
     AND OLD.status = 'lease_signed'
     AND NEW.status <> 'lease_signed' THEN
    UPDATE public.properties
    SET occupied_units = GREATEST(0, occupied_units - 1)
    WHERE id = NEW.property_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_property_occupied ON public.applications;
CREATE TRIGGER trg_sync_property_occupied
  AFTER UPDATE ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.sync_property_occupied_units();

-- 5. Trigger: enforce entry_date >= CURRENT_DATE + 30 days at insert/update
CREATE OR REPLACE FUNCTION public.validate_application_entry_date()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.entry_date < CURRENT_DATE + INTERVAL '30 days' THEN
    RAISE EXCEPTION
      'entry_date must be at least 30 days from today (given: %)', NEW.entry_date
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_entry_date ON public.applications;
CREATE TRIGGER trg_validate_entry_date
  BEFORE INSERT OR UPDATE OF entry_date ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.validate_application_entry_date();
