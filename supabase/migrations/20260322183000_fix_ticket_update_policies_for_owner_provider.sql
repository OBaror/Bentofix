-- Fix RLS: allow proprietaires and assigned providers to update tickets.
-- Root cause: only "Users can update their own tickets" policy existed,
-- which blocks owner updates when ticket.user_id != owner auth.uid().

DROP POLICY IF EXISTS "Proprietaires can update all tickets" ON public.tickets;
CREATE POLICY "Proprietaires can update all tickets"
ON public.tickets
FOR UPDATE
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
)
WITH CHECK (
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

DROP POLICY IF EXISTS "Assigned providers can update their tickets" ON public.tickets;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'tickets'
      AND column_name = 'provider_id'
  ) THEN
    EXECUTE $sql$
      CREATE POLICY "Assigned providers can update their tickets"
      ON public.tickets
      FOR UPDATE
      USING (provider_id = auth.uid())
      WITH CHECK (provider_id = auth.uid())
    $sql$;
  END IF;
END
$$;
