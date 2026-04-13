-- Bento-Stay & Pay core domain: documents gatekeeper, bookings, transactions, maintenance lock.

CREATE OR REPLACE FUNCTION public.has_platform_role(p_uid uuid, p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH profile_match AS (
    SELECT EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE (
          p.id::text = p_uid::text
          OR coalesce(to_jsonb(p) ->> 'user_id', '') = p_uid::text
        )
        AND (
          lower(coalesce(to_jsonb(p) ->> 'role', '')) = ANY (p_roles)
          OR lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = ANY (p_roles)
        )
    ) AS ok
  ),
  metadata_match AS (
    SELECT EXISTS (
      SELECT 1
      FROM auth.users u
      WHERE u.id = p_uid
        AND (
          lower(coalesce(u.raw_user_meta_data ->> 'role', '')) = ANY (p_roles)
          OR lower(coalesce(u.raw_app_meta_data ->> 'role', '')) = ANY (p_roles)
          OR EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(coalesce(u.raw_user_meta_data -> 'roles', '[]'::jsonb)) AS r(value)
            WHERE lower(r.value) = ANY (p_roles)
          )
          OR EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(coalesce(u.raw_app_meta_data -> 'roles', '[]'::jsonb)) AS r(value)
            WHERE lower(r.value) = ANY (p_roles)
          )
        )
    ) AS ok
  )
  SELECT (SELECT ok FROM profile_match) OR (SELECT ok FROM metadata_match);
$$;

REVOKE ALL ON FUNCTION public.has_platform_role(uuid, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_platform_role(uuid, text[]) TO authenticated;

CREATE TABLE IF NOT EXISTS public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  tenant_user_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'confirmed', 'rejected', 'cancelled', 'completed')),
  monthly_rent numeric(12,2),
  deposit_amount numeric(12,2) DEFAULT 0,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (start_date <= end_date)
);

CREATE INDEX IF NOT EXISTS idx_bookings_tenant_user_id ON public.bookings(tenant_user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_owner_id ON public.bookings(owner_id);
CREATE INDEX IF NOT EXISTS idx_bookings_property_id ON public.bookings(property_id);
CREATE INDEX IF NOT EXISTS idx_bookings_status_dates ON public.bookings(status, start_date, end_date);

CREATE OR REPLACE FUNCTION public.list_rental_properties()
RETURNS TABLE (
  id uuid,
  owner_id uuid,
  title text,
  address text,
  units integer,
  invite_code text,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    p.owner_id,
    p.title,
    p.address,
    coalesce((to_jsonb(p) ->> 'units')::integer, 1) AS units,
    coalesce(to_jsonb(p) ->> 'invite_code', NULL) AS invite_code,
    p.created_at
  FROM public.properties p
  ORDER BY p.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.list_rental_properties() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_rental_properties() TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_booking_owner_id()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  SELECT p.owner_id INTO NEW.owner_id
  FROM public.properties p
  WHERE p.id = NEW.property_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_booking_owner_id ON public.bookings;
CREATE TRIGGER trg_sync_booking_owner_id
BEFORE INSERT OR UPDATE OF property_id ON public.bookings
FOR EACH ROW
EXECUTE FUNCTION public.sync_booking_owner_id();

CREATE OR REPLACE FUNCTION public.touch_bookings_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_bookings_updated_at ON public.bookings;
CREATE TRIGGER trg_touch_bookings_updated_at
BEFORE UPDATE ON public.bookings
FOR EACH ROW
EXECUTE FUNCTION public.touch_bookings_updated_at();

CREATE TABLE IF NOT EXISTS public.rental_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_user_id uuid NOT NULL,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE CASCADE,
  property_id uuid REFERENCES public.properties(id) ON DELETE SET NULL,
  doc_type text NOT NULL CHECK (doc_type IN ('identity', 'payslip', 'tax_notice', 'lease')),
  file_path text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  rejection_reason text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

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

CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('loyer', 'acompte', 'caution')),
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
  due_date date NOT NULL,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transactions_booking_id ON public.transactions(booking_id);
CREATE INDEX IF NOT EXISTS idx_transactions_status_due ON public.transactions(status, due_date);

CREATE OR REPLACE FUNCTION public.touch_transactions_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_transactions_updated_at ON public.transactions;
CREATE TRIGGER trg_touch_transactions_updated_at
BEFORE UPDATE ON public.transactions
FOR EACH ROW
EXECUTE FUNCTION public.touch_transactions_updated_at();

CREATE OR REPLACE FUNCTION public.has_verified_rental_documents(p_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COUNT(DISTINCT rd.doc_type) = 3
  FROM public.rental_documents rd
  WHERE rd.tenant_user_id = p_uid
    AND rd.status = 'verified'
    AND rd.doc_type IN ('identity', 'payslip', 'tax_notice');
$$;

REVOKE ALL ON FUNCTION public.has_verified_rental_documents(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_verified_rental_documents(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.has_verified_rental_documents_for_property(p_uid uuid, p_property_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COUNT(DISTINCT rd.doc_type) = 3
  FROM public.rental_documents rd
  WHERE rd.tenant_user_id = p_uid
    AND rd.property_id = p_property_id
    AND rd.status = 'verified'
    AND rd.doc_type IN ('identity', 'payslip', 'tax_notice');
$$;

REVOKE ALL ON FUNCTION public.has_verified_rental_documents_for_property(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_verified_rental_documents_for_property(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.tenant_has_active_booking(p_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.bookings b
    WHERE b.tenant_user_id = p_uid
      AND b.status = 'confirmed'
      AND current_date BETWEEN b.start_date AND b.end_date
  );
$$;

REVOKE ALL ON FUNCTION public.tenant_has_active_booking(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tenant_has_active_booking(uuid) TO authenticated;

ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rental_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bookings_select_related" ON public.bookings;
CREATE POLICY "bookings_select_related"
  ON public.bookings FOR SELECT TO authenticated
  USING (
    tenant_user_id = auth.uid()
    OR owner_id = auth.uid()
    OR public.has_platform_role(auth.uid(), ARRAY['admin', 'super_admin'])
  );

DROP POLICY IF EXISTS "bookings_insert_tenant_verified_docs" ON public.bookings;
CREATE POLICY "bookings_insert_tenant_verified_docs"
  ON public.bookings FOR INSERT TO authenticated
  WITH CHECK (
    tenant_user_id = auth.uid()
    AND status = 'requested'
    AND public.has_verified_rental_documents_for_property(auth.uid(), property_id)
  );

DROP POLICY IF EXISTS "bookings_owner_update" ON public.bookings;
CREATE POLICY "bookings_owner_update"
  ON public.bookings FOR UPDATE TO authenticated
  USING (
    owner_id = auth.uid()
    OR public.has_platform_role(auth.uid(), ARRAY['admin', 'super_admin'])
  )
  WITH CHECK (
    owner_id = auth.uid()
    OR public.has_platform_role(auth.uid(), ARRAY['admin', 'super_admin'])
  );

DROP POLICY IF EXISTS "bookings_tenant_cancel" ON public.bookings;
CREATE POLICY "bookings_tenant_cancel"
  ON public.bookings FOR UPDATE TO authenticated
  USING (tenant_user_id = auth.uid())
  WITH CHECK (
    tenant_user_id = auth.uid()
    AND status IN ('cancelled', 'requested')
  );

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
    OR public.has_platform_role(auth.uid(), ARRAY['admin', 'super_admin'])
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
    OR public.has_platform_role(auth.uid(), ARRAY['admin', 'super_admin'])
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.properties p
      WHERE p.id = rental_documents.property_id
        AND p.owner_id = auth.uid()
    )
    OR public.has_platform_role(auth.uid(), ARRAY['admin', 'super_admin'])
  );

DROP POLICY IF EXISTS "transactions_select_related" ON public.transactions;
CREATE POLICY "transactions_select_related"
  ON public.transactions FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.bookings b
      WHERE b.id = transactions.booking_id
        AND (b.tenant_user_id = auth.uid() OR b.owner_id = auth.uid())
    )
    OR public.has_platform_role(auth.uid(), ARRAY['admin', 'super_admin'])
  );

DROP POLICY IF EXISTS "transactions_owner_insert" ON public.transactions;
CREATE POLICY "transactions_owner_insert"
  ON public.transactions FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.bookings b
      WHERE b.id = transactions.booking_id
        AND b.owner_id = auth.uid()
    )
    OR public.has_platform_role(auth.uid(), ARRAY['admin', 'super_admin'])
  );

DROP POLICY IF EXISTS "transactions_owner_update" ON public.transactions;
CREATE POLICY "transactions_owner_update"
  ON public.transactions FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.bookings b
      WHERE b.id = transactions.booking_id
        AND b.owner_id = auth.uid()
    )
    OR public.has_platform_role(auth.uid(), ARRAY['admin', 'super_admin'])
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.bookings b
      WHERE b.id = transactions.booking_id
        AND b.owner_id = auth.uid()
    )
    OR public.has_platform_role(auth.uid(), ARRAY['admin', 'super_admin'])
  );

DROP POLICY IF EXISTS "transactions_tenant_pay" ON public.transactions;
CREATE POLICY "transactions_tenant_pay"
  ON public.transactions FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.bookings b
      WHERE b.id = transactions.booking_id
        AND b.tenant_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.bookings b
      WHERE b.id = transactions.booking_id
        AND b.tenant_user_id = auth.uid()
    )
    AND status IN ('pending', 'paid')
  );

CREATE OR REPLACE FUNCTION public.owner_accept_booking(
  p_booking_id uuid,
  p_monthly_rent numeric DEFAULT NULL,
  p_deposit numeric DEFAULT NULL
)
RETURNS TABLE (
  booking_id uuid,
  booking_status text,
  lease_document_id uuid,
  deposit_transaction_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_booking public.bookings%ROWTYPE;
  v_lease_doc_id uuid;
  v_tx_id uuid;
  v_monthly numeric(12,2);
  v_deposit numeric(12,2);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings b
  WHERE b.id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found';
  END IF;

  IF v_booking.owner_id <> v_uid
     AND NOT public.has_platform_role(v_uid, ARRAY['admin', 'super_admin']) THEN
    RAISE EXCEPTION 'Only owner can accept booking';
  END IF;

  v_monthly := coalesce(p_monthly_rent, v_booking.monthly_rent, 0);
  v_deposit := coalesce(p_deposit, v_booking.deposit_amount, 0);

  UPDATE public.bookings
  SET status = 'confirmed',
      monthly_rent = v_monthly,
      deposit_amount = v_deposit,
      updated_at = now()
  WHERE id = p_booking_id;

  INSERT INTO public.rental_documents (
    tenant_user_id,
    booking_id,
    property_id,
    doc_type,
    file_path,
    status,
    reviewed_by,
    reviewed_at
  )
  VALUES (
    v_booking.tenant_user_id,
    v_booking.id,
    v_booking.property_id,
    'lease',
    'generated://lease/' || v_booking.id::text,
    'verified',
    v_uid,
    now()
  )
  RETURNING id INTO v_lease_doc_id;

  IF v_deposit > 0 THEN
    INSERT INTO public.transactions (booking_id, type, amount, status, due_date)
    VALUES (v_booking.id, 'acompte', v_deposit, 'pending', current_date + 2)
    RETURNING id INTO v_tx_id;
  END IF;

  IF v_monthly > 0 THEN
    INSERT INTO public.transactions (booking_id, type, amount, status, due_date)
    VALUES (v_booking.id, 'loyer', v_monthly, 'pending', v_booking.start_date);
  END IF;

  RETURN QUERY
  SELECT v_booking.id, 'confirmed'::text, v_lease_doc_id, v_tx_id;
END;
$$;

REVOKE ALL ON FUNCTION public.owner_accept_booking(uuid, numeric, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.owner_accept_booking(uuid, numeric, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.pay_transaction(p_transaction_id uuid)
RETURNS TABLE (
  transaction_id uuid,
  status text,
  paid_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_booking_tenant uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT b.tenant_user_id INTO v_booking_tenant
  FROM public.transactions t
  JOIN public.bookings b ON b.id = t.booking_id
  WHERE t.id = p_transaction_id;

  IF v_booking_tenant IS NULL THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;

  IF v_booking_tenant <> v_uid
     AND NOT public.has_platform_role(v_uid, ARRAY['admin', 'super_admin']) THEN
    RAISE EXCEPTION 'Only tenant can pay this transaction';
  END IF;

  UPDATE public.transactions
  SET status = 'paid',
      paid_at = now(),
      updated_at = now()
  WHERE id = p_transaction_id
  RETURNING id, status, paid_at
  INTO transaction_id, status, paid_at;

  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.pay_transaction(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pay_transaction(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.enforce_tenant_active_booking_for_ticket()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_is_tenant boolean;
  v_booking record;
BEGIN
  v_is_tenant := public.has_platform_role(NEW.user_id, ARRAY['locataire', 'tenant']);

  IF NOT v_is_tenant THEN
    RETURN NEW;
  END IF;

  SELECT b.property_id, b.owner_id
  INTO v_booking
  FROM public.bookings b
  WHERE b.tenant_user_id = NEW.user_id
    AND b.status = 'confirmed'
    AND current_date BETWEEN b.start_date AND b.end_date
  ORDER BY b.start_date DESC
  LIMIT 1;

  IF v_booking.property_id IS NULL THEN
    RAISE EXCEPTION 'Maintenance disabled until tenant has an active booking';
  END IF;

  IF NEW.property_id IS NULL THEN
    NEW.property_id := v_booking.property_id;
  END IF;

  IF NEW.owner_id IS NULL THEN
    NEW.owner_id := v_booking.owner_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_tenant_active_booking_for_ticket ON public.tickets;
CREATE TRIGGER trg_enforce_tenant_active_booking_for_ticket
BEFORE INSERT ON public.tickets
FOR EACH ROW
EXECUTE FUNCTION public.enforce_tenant_active_booking_for_ticket();

INSERT INTO storage.buckets (id, name, public)
VALUES ('rental-documents', 'rental-documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "rental_documents_read" ON storage.objects;
CREATE POLICY "rental_documents_read"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'rental-documents'
  );

DROP POLICY IF EXISTS "rental_documents_upload" ON storage.objects;
CREATE POLICY "rental_documents_upload"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'rental-documents'
    AND auth.role() = 'authenticated'
  );
