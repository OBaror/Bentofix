DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE t.typname = 'ticket_status' AND n.nspname = 'public') THEN
    ALTER TYPE public.ticket_status ADD VALUE IF NOT EXISTS 'waiting_validation';
    ALTER TYPE public.ticket_status ADD VALUE IF NOT EXISTS 'pending_quote';
    ALTER TYPE public.ticket_status ADD VALUE IF NOT EXISTS 'cancelled';
    ALTER TYPE public.ticket_status ADD VALUE IF NOT EXISTS 'reschedule_requested';
  END IF;
END $$;
