-- Provider marketplace hardening
-- 1) Add provider_reviews for public profile feedback
-- 2) Fix provider_slots owner policies to support current owner role model

CREATE TABLE IF NOT EXISTS public.provider_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  ticket_id UUID REFERENCES public.tickets(id) ON DELETE SET NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_provider_reviews_provider_created
  ON public.provider_reviews(provider_id, created_at DESC);

ALTER TABLE public.provider_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "provider_reviews_read_all" ON public.provider_reviews;
CREATE POLICY "provider_reviews_read_all"
  ON public.provider_reviews
  FOR SELECT TO authenticated
  USING (true);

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
        AND coalesce(to_jsonb(t) ->> 'status', '') = 'resolu'
    )
  );

DROP POLICY IF EXISTS "provider_reviews_owner_update" ON public.provider_reviews;
CREATE POLICY "provider_reviews_owner_update"
  ON public.provider_reviews
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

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
  WITH CHECK (is_booked = true);
