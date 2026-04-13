-- Property module refresh: schema + media bucket for marketplace experience.
ALTER TABLE public.properties
  DROP COLUMN IF EXISTS invite_code,
  DROP COLUMN IF EXISTS invitation_code,
  ADD COLUMN IF NOT EXISTS formatted_address text,
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision,
  ADD COLUMN IF NOT EXISTS images text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS surface integer,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS zip_code text,
  ADD COLUMN IF NOT EXISTS street text,
  ADD COLUMN IF NOT EXISTS monthly_rent numeric(12,2),
  ADD COLUMN IF NOT EXISTS equipments text[] NOT NULL DEFAULT '{}'::text[];

ALTER TABLE public.properties
  DROP CONSTRAINT IF EXISTS properties_surface_chk;
ALTER TABLE public.properties
  ADD CONSTRAINT properties_surface_chk CHECK (surface IS NULL OR surface > 0);

ALTER TABLE public.properties
  DROP CONSTRAINT IF EXISTS properties_monthly_rent_chk;
ALTER TABLE public.properties
  ADD CONSTRAINT properties_monthly_rent_chk CHECK (monthly_rent IS NULL OR monthly_rent >= 0);

CREATE INDEX IF NOT EXISTS idx_properties_city ON public.properties(city);
CREATE INDEX IF NOT EXISTS idx_properties_coordinates ON public.properties(latitude, longitude);

INSERT INTO storage.buckets (id, name, public)
VALUES ('property-images', 'property-images', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "property_images_read" ON storage.objects;
CREATE POLICY "property_images_read"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'property-images');

DROP POLICY IF EXISTS "property_images_upload" ON storage.objects;
CREATE POLICY "property_images_upload"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'property-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "property_images_update" ON storage.objects;
CREATE POLICY "property_images_update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'property-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'property-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "property_images_delete" ON storage.objects;
CREATE POLICY "property_images_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'property-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
