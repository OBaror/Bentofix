-- Self-heal: ensure properties.country exists for marketplace/property studio queries.

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS country text;

CREATE INDEX IF NOT EXISTS idx_properties_country
  ON public.properties(country);

NOTIFY pgrst, 'reload schema';