-- Self-heal: ensure properties.units and properties.occupied_units exist.

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS units integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS occupied_units integer NOT NULL DEFAULT 0;

ALTER TABLE public.properties
  DROP CONSTRAINT IF EXISTS properties_units_chk;
ALTER TABLE public.properties
  ADD CONSTRAINT properties_units_chk
  CHECK (units >= 1);

ALTER TABLE public.properties
  DROP CONSTRAINT IF EXISTS properties_occupied_units_chk;
ALTER TABLE public.properties
  ADD CONSTRAINT properties_occupied_units_chk
  CHECK (occupied_units >= 0);

UPDATE public.properties
SET units = 1
WHERE units IS NULL OR units < 1;

UPDATE public.properties
SET occupied_units = 0
WHERE occupied_units IS NULL OR occupied_units < 0;

CREATE INDEX IF NOT EXISTS idx_properties_units
  ON public.properties(units);

CREATE INDEX IF NOT EXISTS idx_properties_occupied_units
  ON public.properties(occupied_units);

NOTIFY pgrst, 'reload schema';