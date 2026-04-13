-- Add statuses required for provider completion + owner payment flow

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'ticket_status'
      AND n.nspname = 'public'
  ) THEN
    ALTER TYPE public.ticket_status ADD VALUE IF NOT EXISTS 'completed';
  END IF;
END $$;

-- invoices.status is text + CHECK constraint; extend allowed values.
ALTER TABLE public.invoices
  DROP CONSTRAINT IF EXISTS invoices_status_check;

ALTER TABLE public.invoices
  ADD CONSTRAINT invoices_status_check
  CHECK (status IN ('awaiting_payment', 'unpaid', 'paid'));

-- Keep backward compatibility: existing rows stay valid and new rows can use awaiting_payment.

-- Reviews should be allowed for both legacy resolved tickets and new completed tickets.
DROP POLICY IF EXISTS "provider_reviews_owner_insert" ON public.provider_reviews;
CREATE POLICY "provider_reviews_owner_insert"
  ON public.provider_reviews
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.tickets t
      WHERE t.id = provider_reviews.ticket_id
        AND coalesce(to_jsonb(t) ->> 'owner_id', '') = auth.uid()::text
        AND coalesce(to_jsonb(t) ->> 'provider_id', '') = provider_reviews.provider_id::text
        AND coalesce(to_jsonb(t) ->> 'status', '') IN ('resolu', 'completed')
    )
  );
