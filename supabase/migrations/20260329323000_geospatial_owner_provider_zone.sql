-- Geospatial extension: owner property country + provider intervention zone settings.
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS country text;

CREATE INDEX IF NOT EXISTS idx_properties_country ON public.properties(country);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS provider_hq_address text,
  ADD COLUMN IF NOT EXISTS provider_hq_latitude double precision,
  ADD COLUMN IF NOT EXISTS provider_hq_longitude double precision,
  ADD COLUMN IF NOT EXISTS provider_service_radius_km integer DEFAULT 30;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_provider_service_radius_km_chk;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_provider_service_radius_km_chk
  CHECK (provider_service_radius_km IS NULL OR provider_service_radius_km BETWEEN 1 AND 200);

CREATE INDEX IF NOT EXISTS idx_profiles_provider_hq_coordinates
  ON public.profiles(provider_hq_latitude, provider_hq_longitude);
