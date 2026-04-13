-- Bento-Billing for maintenance tickets
-- Extends the existing invoices table to support maintenance_tickets and PDF artifacts.

CREATE OR REPLACE FUNCTION public.assign_maintenance_ticket_responsibility(p_category TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
BEGIN
  IF p_category IN ('Peinture', 'Autre') THEN
    RETURN 'tenant';
  END IF;

  RETURN 'owner';
END;
$$;

ALTER TABLE public.maintenance_tickets
  ADD COLUMN IF NOT EXISTS responsibility TEXT,
  ADD COLUMN IF NOT EXISTS quote_pdf_url TEXT,
  ADD COLUMN IF NOT EXISTS finance_updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'maintenance_tickets_responsibility_chk'
  ) THEN
    ALTER TABLE public.maintenance_tickets
      ADD CONSTRAINT maintenance_tickets_responsibility_chk
      CHECK (responsibility IS NULL OR responsibility IN ('owner', 'tenant'));
  END IF;
END $$;

UPDATE public.maintenance_tickets
SET responsibility = public.assign_maintenance_ticket_responsibility(category)
WHERE responsibility IS NULL;

CREATE OR REPLACE FUNCTION public.set_maintenance_ticket_finance_defaults()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.responsibility IS NULL THEN
    NEW.responsibility := public.assign_maintenance_ticket_responsibility(NEW.category);
  END IF;

  NEW.finance_updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_maintenance_ticket_finance_defaults ON public.maintenance_tickets;
CREATE TRIGGER trg_maintenance_ticket_finance_defaults
  BEFORE INSERT OR UPDATE OF category, responsibility, quote_amount, quote_pdf_url ON public.maintenance_tickets
  FOR EACH ROW
  EXECUTE FUNCTION public.set_maintenance_ticket_finance_defaults();

ALTER TABLE public.invoices
  ALTER COLUMN quote_id DROP NOT NULL;

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS maintenance_ticket_id UUID REFERENCES public.maintenance_tickets(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS issuer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS recipient_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS amount_ht NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS tva NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_ttc NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS pdf_url TEXT,
  ADD COLUMN IF NOT EXISTS quote_pdf_url TEXT,
  ADD COLUMN IF NOT EXISTS final_pdf_url TEXT,
  ADD COLUMN IF NOT EXISTS stripe_receipt_url TEXT,
  ADD COLUMN IF NOT EXISTS owner_approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS owner_approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

UPDATE public.invoices
SET
  issuer_id = COALESCE(issuer_id, provider_id),
  recipient_id = COALESCE(recipient_id, owner_id),
  amount_ht = COALESCE(amount_ht, amount),
  total_ttc = COALESCE(total_ttc, amount)
WHERE issuer_id IS NULL
   OR recipient_id IS NULL
   OR amount_ht IS NULL
   OR total_ttc IS NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_maintenance_ticket
  ON public.invoices(maintenance_ticket_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_maintenance_ticket_unique
  ON public.invoices(maintenance_ticket_id)
  WHERE maintenance_ticket_id IS NOT NULL;

DROP POLICY IF EXISTS "invoices_recipient_read" ON public.invoices;
CREATE POLICY "invoices_recipient_read"
  ON public.invoices FOR SELECT TO authenticated
  USING (recipient_id = auth.uid());

DROP POLICY IF EXISTS "invoices_recipient_update" ON public.invoices;
CREATE POLICY "invoices_recipient_update"
  ON public.invoices FOR UPDATE TO authenticated
  USING (recipient_id = auth.uid())
  WITH CHECK (recipient_id = auth.uid());

INSERT INTO storage.buckets (id, name, public)
VALUES ('billing-documents', 'billing-documents', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "billing_documents_read" ON storage.objects;
CREATE POLICY "billing_documents_read"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'billing-documents');

DROP POLICY IF EXISTS "billing_documents_insert" ON storage.objects;
CREATE POLICY "billing_documents_insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'billing-documents'
    AND auth.role() = 'authenticated'
  );

DROP POLICY IF EXISTS "billing_documents_update" ON storage.objects;
CREATE POLICY "billing_documents_update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'billing-documents'
    AND auth.role() = 'authenticated'
  )
  WITH CHECK (
    bucket_id = 'billing-documents'
    AND auth.role() = 'authenticated'
  );