-- Add assignment_status column to tickets for the accept/decline lifecycle
-- Values: none (not assigned), pending (waiting provider response), accepted, declined

ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS assignment_status TEXT NOT NULL DEFAULT 'none'
  CHECK (assignment_status IN ('none', 'pending', 'accepted', 'declined'));

COMMENT ON COLUMN public.tickets.assignment_status IS
  'Lifecycle state of provider assignment: none → pending → accepted | declined';

-- Index for provider to quickly find their pending missions
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'tickets'
      AND column_name = 'provider_id'
  ) THEN
    EXECUTE '
      CREATE INDEX IF NOT EXISTS idx_tickets_assignment_pending
        ON public.tickets(provider_id, assignment_status)
        WHERE assignment_status = ''pending''
    ';
  END IF;
END
$$;

-- Backfill: tickets already assigned (status='assigne' or 'en_cours') that have a provider_id
-- should be considered as accepted
UPDATE public.tickets
SET assignment_status = 'accepted'
WHERE assignment_status = 'none'
  AND status::text IN ('assigne', 'en_cours', 'resolu')
  AND coalesce(to_jsonb(tickets) ->> 'provider_id', '') <> '';
