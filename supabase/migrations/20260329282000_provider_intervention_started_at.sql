-- Track provider intervention start timestamps for ticket traceability.

ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS intervention_started_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_tickets_provider_started_at
  ON public.tickets(provider_id, intervention_started_at DESC)
  WHERE intervention_started_at IS NOT NULL;
