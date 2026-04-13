-- Provider Console Expert: reschedule workflow + intervention reports.

ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS proposed_scheduled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.intervention_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  before_photos TEXT[] NOT NULL DEFAULT '{}',
  after_photos TEXT[] NOT NULL DEFAULT '{}',
  observations TEXT NOT NULL,
  parts_used JSONB NOT NULL DEFAULT '[]'::jsonb,
  report_status TEXT NOT NULL DEFAULT 'submitted',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT intervention_reports_status_chk CHECK (report_status IN ('draft', 'submitted', 'validated'))
);

CREATE INDEX IF NOT EXISTS idx_intervention_reports_provider_created
  ON public.intervention_reports(provider_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_intervention_reports_ticket
  ON public.intervention_reports(ticket_id);

ALTER TABLE public.intervention_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "intervention_reports_select_participants" ON public.intervention_reports;
CREATE POLICY "intervention_reports_select_participants"
  ON public.intervention_reports
  FOR SELECT
  TO authenticated
  USING (
    provider_id = auth.uid()
    OR owner_id = auth.uid()
    OR tenant_id = auth.uid()
  );

DROP POLICY IF EXISTS "intervention_reports_insert_provider" ON public.intervention_reports;
CREATE POLICY "intervention_reports_insert_provider"
  ON public.intervention_reports
  FOR INSERT
  TO authenticated
  WITH CHECK (provider_id = auth.uid());

DROP POLICY IF EXISTS "intervention_reports_update_provider" ON public.intervention_reports;
CREATE POLICY "intervention_reports_update_provider"
  ON public.intervention_reports
  FOR UPDATE
  TO authenticated
  USING (provider_id = auth.uid())
  WITH CHECK (provider_id = auth.uid());

CREATE OR REPLACE FUNCTION public.set_intervention_report_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_intervention_report_updated_at ON public.intervention_reports;
CREATE TRIGGER trg_intervention_report_updated_at
  BEFORE UPDATE ON public.intervention_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.set_intervention_report_updated_at();
