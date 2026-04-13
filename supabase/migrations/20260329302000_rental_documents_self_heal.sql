-- Self-heal patch for environments where rental_documents was not created/applied.
CREATE TABLE IF NOT EXISTS public.rental_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_user_id uuid NOT NULL,
  booking_id uuid,
  property_id uuid,
  doc_type text NOT NULL CHECK (doc_type IN ('identity', 'payslip', 'tax_notice', 'lease')),
  file_path text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  rejection_reason text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.rental_documents
  ADD COLUMN IF NOT EXISTS tenant_user_id uuid,
  ADD COLUMN IF NOT EXISTS booking_id uuid,
  ADD COLUMN IF NOT EXISTS property_id uuid,
  ADD COLUMN IF NOT EXISTS doc_type text,
  ADD COLUMN IF NOT EXISTS file_path text,
  ADD COLUMN IF NOT EXISTS status text,
  ADD COLUMN IF NOT EXISTS rejection_reason text,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS created_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz;

UPDATE public.rental_documents
SET
  status = COALESCE(status, 'pending'),
  created_at = COALESCE(created_at, now()),
  updated_at = COALESCE(updated_at, now())
WHERE status IS NULL
   OR created_at IS NULL
   OR updated_at IS NULL;

ALTER TABLE public.rental_documents
  ALTER COLUMN tenant_user_id SET NOT NULL,
  ALTER COLUMN doc_type SET NOT NULL,
  ALTER COLUMN status SET NOT NULL,
  ALTER COLUMN created_at SET NOT NULL,
  ALTER COLUMN updated_at SET NOT NULL,
  ALTER COLUMN status SET DEFAULT 'pending',
  ALTER COLUMN created_at SET DEFAULT now(),
  ALTER COLUMN updated_at SET DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'rental_documents_doc_type_check'
      AND conrelid = 'public.rental_documents'::regclass
  ) THEN
    ALTER TABLE public.rental_documents
      ADD CONSTRAINT rental_documents_doc_type_check
      CHECK (doc_type IN ('identity', 'payslip', 'tax_notice', 'lease'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'rental_documents_status_check'
      AND conrelid = 'public.rental_documents'::regclass
  ) THEN
    ALTER TABLE public.rental_documents
      ADD CONSTRAINT rental_documents_status_check
      CHECK (status IN ('pending', 'verified', 'rejected'));
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_rental_documents_tenant ON public.rental_documents(tenant_user_id);
CREATE INDEX IF NOT EXISTS idx_rental_documents_status ON public.rental_documents(status);
CREATE INDEX IF NOT EXISTS idx_rental_documents_booking ON public.rental_documents(booking_id);
CREATE INDEX IF NOT EXISTS idx_rental_documents_required_by_tenant ON public.rental_documents(tenant_user_id, doc_type, status);

CREATE OR REPLACE FUNCTION public.touch_rental_documents_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_rental_documents_updated_at ON public.rental_documents;
CREATE TRIGGER trg_touch_rental_documents_updated_at
BEFORE UPDATE ON public.rental_documents
FOR EACH ROW
EXECUTE FUNCTION public.touch_rental_documents_updated_at();

ALTER TABLE public.rental_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rental_documents_select_related" ON public.rental_documents;
CREATE POLICY "rental_documents_select_related"
  ON public.rental_documents FOR SELECT TO authenticated
  USING (
    tenant_user_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.properties p
      WHERE p.id = rental_documents.property_id
        AND p.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "rental_documents_insert_tenant" ON public.rental_documents;
CREATE POLICY "rental_documents_insert_tenant"
  ON public.rental_documents FOR INSERT TO authenticated
  WITH CHECK (
    tenant_user_id = auth.uid()
    AND doc_type IN ('identity', 'payslip', 'tax_notice')
  );

DROP POLICY IF EXISTS "rental_documents_owner_review" ON public.rental_documents;
CREATE POLICY "rental_documents_owner_review"
  ON public.rental_documents FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.properties p
      WHERE p.id = rental_documents.property_id
        AND p.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.properties p
      WHERE p.id = rental_documents.property_id
        AND p.owner_id = auth.uid()
    )
  );

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_publication
    WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'rental_documents'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.rental_documents;
  END IF;
END;
$$;
