-- Provider services catalog used for automatic quote preview in owner search

CREATE TABLE IF NOT EXISTS public.provider_services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  service_label TEXT NOT NULL,
  category TEXT NOT NULL,
  price DECIMAL(10,2),
  is_standard BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (length(trim(service_label)) > 0),
  CHECK (length(trim(category)) > 0),
  CHECK (price IS NULL OR price >= 0),
  CHECK ((is_standard = TRUE AND price IS NOT NULL) OR is_standard = FALSE)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_provider_services_label
  ON public.provider_services(provider_id, service_label, is_standard);

CREATE INDEX IF NOT EXISTS idx_provider_services_provider
  ON public.provider_services(provider_id);

CREATE INDEX IF NOT EXISTS idx_provider_services_category
  ON public.provider_services(category);

ALTER TABLE public.provider_services ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "provider_services_provider_all" ON public.provider_services;
CREATE POLICY "provider_services_provider_all"
  ON public.provider_services
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = provider_services.provider_id
        AND p.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = provider_services.provider_id
        AND p.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "provider_services_owner_read" ON public.provider_services;
CREATE POLICY "provider_services_owner_read"
  ON public.provider_services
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
