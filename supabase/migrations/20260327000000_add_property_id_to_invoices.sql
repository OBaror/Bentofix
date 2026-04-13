-- Add property_id to invoices so we can filter invoices per property
-- without having to join through quotes → tickets

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_property ON public.invoices(property_id);
