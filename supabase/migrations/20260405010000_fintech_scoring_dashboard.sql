-- Fintech dashboard foundation: flexible ledger, commission tracking, BentoScore action RPC.

ALTER TABLE public.transactions
  ALTER COLUMN booking_id DROP NOT NULL;

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS user_id uuid,
  ADD COLUMN IF NOT EXISTS owner_id uuid,
  ADD COLUMN IF NOT EXISTS provider_id uuid,
  ADD COLUMN IF NOT EXISTS property_id uuid REFERENCES public.properties(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS user_subscription_id uuid REFERENCES public.user_subscriptions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS external_reference text,
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'eur',
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS commission_amount numeric(12,2) NOT NULL DEFAULT 0;

UPDATE public.transactions t
SET
  user_id = COALESCE(t.user_id, b.tenant_user_id),
  owner_id = COALESCE(t.owner_id, b.owner_id),
  property_id = COALESCE(t.property_id, b.property_id)
FROM public.bookings b
WHERE b.id = t.booking_id;

UPDATE public.transactions t
SET
  owner_id = COALESCE(t.owner_id, i.owner_id),
  provider_id = COALESCE(t.provider_id, i.provider_id),
  property_id = COALESCE(t.property_id, i.property_id)
FROM public.invoices i
WHERE i.id = t.invoice_id;

UPDATE public.transactions
SET commission_amount = ROUND(amount * 0.03, 2)
WHERE type = 'loyer'
  AND COALESCE(commission_amount, 0) = 0;

ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS transactions_type_check;
ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS transactions_status_check;

ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_type_check
  CHECK (type IN ('loyer', 'acompte', 'caution', 'abonnement', 'maintenance', 'commission', 'remboursement'));

ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_status_check
  CHECK (status IN ('pending', 'paid', 'failed', 'cancelled', 'refunded'));

CREATE INDEX IF NOT EXISTS idx_transactions_owner_id ON public.transactions(owner_id);
CREATE INDEX IF NOT EXISTS idx_transactions_provider_id ON public.transactions(provider_id);
CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON public.transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_property_id ON public.transactions(property_id);
CREATE INDEX IF NOT EXISTS idx_transactions_invoice_id ON public.transactions(invoice_id);
CREATE INDEX IF NOT EXISTS idx_transactions_subscription_id ON public.transactions(user_subscription_id);
CREATE INDEX IF NOT EXISTS idx_transactions_type_paid_at ON public.transactions(type, paid_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_source_reference_unique
  ON public.transactions(source, external_reference)
  WHERE external_reference IS NOT NULL;

CREATE OR REPLACE FUNCTION public.resolve_bento_score_action(p_action_type text)
RETURNS TABLE(delta integer, reason text, source text)
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
BEGIN
  CASE lower(coalesce(p_action_type, ''))
    WHEN 'rent_paid_on_time' THEN
      RETURN QUERY SELECT 5, 'Paiement du loyer effectué avant échéance', 'transaction_paid';
    WHEN 'rent_paid_late' THEN
      RETURN QUERY SELECT 2, 'Paiement du loyer effectué après échéance', 'transaction_paid';
    WHEN 'rent_overdue' THEN
      RETURN QUERY SELECT -3, 'Paiement en retard — échéance dépassée', 'transaction_overdue';
    WHEN 'subscription_paid' THEN
      RETURN QUERY SELECT 1, 'Abonnement actif et paiement confirmé', 'subscription_paid';
    WHEN 'maintenance_paid' THEN
      RETURN QUERY SELECT 1, 'Intervention maintenance réglée', 'maintenance_paid';
    WHEN 'payment_refunded' THEN
      RETURN QUERY SELECT -2, 'Paiement remboursé ou annulé', 'payment_refunded';
    WHEN 'payment_failed' THEN
      RETURN QUERY SELECT -4, 'Paiement échoué', 'payment_failed';
    ELSE
      RAISE EXCEPTION 'Action BentoScore inconnue: %', p_action_type;
  END CASE;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_bento_score(
  p_user_id uuid,
  p_action_type text,
  p_metadata jsonb DEFAULT '{}'::jsonb,
  p_override_delta integer DEFAULT NULL,
  p_override_reason text DEFAULT NULL,
  p_override_source text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile_id uuid;
  v_delta integer;
  v_reason text;
  v_source text;
  v_new_score integer;
BEGIN
  SELECT p.id INTO v_profile_id
  FROM public.profiles p
  WHERE p.id = p_user_id OR coalesce(to_jsonb(p) ->> 'user_id', '') = p_user_id::text
  LIMIT 1;

  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'Profil introuvable pour %', p_user_id;
  END IF;

  IF p_override_delta IS NOT NULL OR p_override_reason IS NOT NULL OR p_override_source IS NOT NULL THEN
    v_delta := COALESCE(p_override_delta, 0);
    v_reason := COALESCE(p_override_reason, initcap(replace(p_action_type, '_', ' ')));
    v_source := COALESCE(p_override_source, p_action_type);
  ELSE
    SELECT action.delta, action.reason, action.source
    INTO v_delta, v_reason, v_source
    FROM public.resolve_bento_score_action(p_action_type) AS action;
  END IF;

  PERFORM public._adjust_bento_score(v_profile_id, v_delta, v_reason, v_source);

  SELECT bento_score INTO v_new_score
  FROM public.profiles
  WHERE id = v_profile_id;

  RETURN json_build_object(
    'profile_id', v_profile_id,
    'new_score', v_new_score,
    'delta', v_delta,
    'reason', v_reason,
    'source', v_source,
    'metadata', COALESCE(p_metadata, '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_bento_score_action(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_bento_score_action(text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_bento_score(uuid, text, jsonb, integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_bento_score(uuid, text, jsonb, integer, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_finance_transaction(
  p_external_reference text DEFAULT NULL,
  p_type text DEFAULT 'loyer',
  p_amount numeric DEFAULT 0,
  p_status text DEFAULT 'paid',
  p_due_date date DEFAULT CURRENT_DATE,
  p_paid_at timestamptz DEFAULT now(),
  p_booking_id uuid DEFAULT NULL,
  p_invoice_id uuid DEFAULT NULL,
  p_user_subscription_id uuid DEFAULT NULL,
  p_user_id uuid DEFAULT NULL,
  p_owner_id uuid DEFAULT NULL,
  p_provider_id uuid DEFAULT NULL,
  p_property_id uuid DEFAULT NULL,
  p_source text DEFAULT 'manual',
  p_description text DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS public.transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type text := lower(coalesce(p_type, 'loyer'));
  v_status text := lower(coalesce(p_status, 'paid'));
  v_transaction public.transactions%ROWTYPE;
  v_booking record;
  v_invoice record;
  v_subscription record;
  v_commission numeric(12,2);
  v_paid_at timestamptz;
BEGIN
  IF v_type NOT IN ('loyer', 'acompte', 'caution', 'abonnement', 'maintenance', 'commission', 'remboursement') THEN
    RAISE EXCEPTION 'Type de transaction invalide: %', p_type;
  END IF;

  IF v_status NOT IN ('pending', 'paid', 'failed', 'cancelled', 'refunded') THEN
    RAISE EXCEPTION 'Statut de transaction invalide: %', p_status;
  END IF;

  IF p_booking_id IS NOT NULL THEN
    SELECT b.id, b.tenant_user_id, b.owner_id, b.property_id
    INTO v_booking
    FROM public.bookings b
    WHERE b.id = p_booking_id;
  END IF;

  IF p_invoice_id IS NOT NULL THEN
    SELECT i.id, i.owner_id, i.provider_id, i.property_id, i.amount
    INTO v_invoice
    FROM public.invoices i
    WHERE i.id = p_invoice_id;
  END IF;

  IF p_user_subscription_id IS NOT NULL THEN
    SELECT s.id, s.user_id
    INTO v_subscription
    FROM public.user_subscriptions s
    WHERE s.id = p_user_subscription_id;
  END IF;

  v_commission := CASE
    WHEN v_type = 'loyer' AND v_status = 'paid' THEN ROUND(p_amount * 0.03, 2)
    ELSE 0
  END;

  v_paid_at := CASE
    WHEN v_status = 'paid' THEN COALESCE(p_paid_at, now())
    ELSE NULL
  END;

  INSERT INTO public.transactions (
    booking_id,
    invoice_id,
    user_subscription_id,
    user_id,
    owner_id,
    provider_id,
    property_id,
    external_reference,
    type,
    amount,
    commission_amount,
    status,
    due_date,
    paid_at,
    source,
    description,
    metadata,
    currency
  )
  VALUES (
    p_booking_id,
    p_invoice_id,
    p_user_subscription_id,
    COALESCE(p_user_id, v_booking.tenant_user_id, v_subscription.user_id),
    COALESCE(p_owner_id, v_booking.owner_id, v_invoice.owner_id),
    COALESCE(p_provider_id, v_invoice.provider_id),
    COALESCE(p_property_id, v_booking.property_id, v_invoice.property_id),
    p_external_reference,
    v_type,
    GREATEST(p_amount, 0),
    v_commission,
    v_status,
    COALESCE(p_due_date, CURRENT_DATE),
    v_paid_at,
    COALESCE(p_source, 'manual'),
    p_description,
    COALESCE(p_metadata, '{}'::jsonb),
    'eur'
  )
  ON CONFLICT (source, external_reference)
  WHERE external_reference IS NOT NULL
  DO UPDATE SET
    booking_id = COALESCE(EXCLUDED.booking_id, public.transactions.booking_id),
    invoice_id = COALESCE(EXCLUDED.invoice_id, public.transactions.invoice_id),
    user_subscription_id = COALESCE(EXCLUDED.user_subscription_id, public.transactions.user_subscription_id),
    user_id = COALESCE(EXCLUDED.user_id, public.transactions.user_id),
    owner_id = COALESCE(EXCLUDED.owner_id, public.transactions.owner_id),
    provider_id = COALESCE(EXCLUDED.provider_id, public.transactions.provider_id),
    property_id = COALESCE(EXCLUDED.property_id, public.transactions.property_id),
    type = EXCLUDED.type,
    amount = EXCLUDED.amount,
    commission_amount = EXCLUDED.commission_amount,
    status = EXCLUDED.status,
    due_date = EXCLUDED.due_date,
    paid_at = EXCLUDED.paid_at,
    source = EXCLUDED.source,
    description = COALESCE(EXCLUDED.description, public.transactions.description),
    metadata = public.transactions.metadata || EXCLUDED.metadata,
    updated_at = now()
  RETURNING * INTO v_transaction;

  RETURN v_transaction;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_finance_transaction(text, text, numeric, text, date, timestamptz, uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_finance_transaction(text, text, numeric, text, date, timestamptz, uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.trg_fn_transaction_bento_score()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_uid uuid;
  v_action text;
BEGIN
  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  v_tenant_uid := COALESCE(NEW.user_id, (
    SELECT b.tenant_user_id
    FROM public.bookings b
    WHERE b.id = NEW.booking_id
  ));

  IF v_tenant_uid IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'paid' AND NEW.type = 'loyer' THEN
    v_action := CASE
      WHEN NEW.paid_at IS NOT NULL AND (NEW.paid_at AT TIME ZONE 'UTC')::date <= NEW.due_date::date THEN 'rent_paid_on_time'
      ELSE 'rent_paid_late'
    END;
    PERFORM public.update_bento_score(v_tenant_uid, v_action, jsonb_build_object('transaction_id', NEW.id, 'type', NEW.type));
  ELSIF NEW.status IN ('failed', 'cancelled', 'refunded') AND NEW.type = 'loyer' THEN
    PERFORM public.update_bento_score(
      v_tenant_uid,
      'payment_failed',
      jsonb_build_object('transaction_id', NEW.id, 'type', NEW.type, 'status', NEW.status),
      -4,
      'Paiement du loyer échoué ou annulé',
      'payment_failed'
    );
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.process_overdue_bento_penalties()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer := 0;
  v_tenant_uid uuid;
  r record;
BEGIN
  FOR r IN
    SELECT t.id AS tx_id, t.booking_id, t.user_id
    FROM public.transactions t
    WHERE t.status = 'pending'
      AND t.type = 'loyer'
      AND t.due_date::date < current_date
      AND NOT EXISTS (
        SELECT 1
        FROM public.score_history sh
        JOIN public.profiles p ON p.id = sh.user_id
        WHERE (p.id::text = COALESCE(t.user_id::text, '') OR coalesce(to_jsonb(p) ->> 'user_id', '') = COALESCE(t.user_id::text, ''))
          AND sh.source = 'transaction_overdue'
          AND sh.created_at::date = current_date
      )
  LOOP
    BEGIN
      v_tenant_uid := COALESCE(r.user_id, (
        SELECT b.tenant_user_id
        FROM public.bookings b
        WHERE b.id = r.booking_id
      ));

      IF v_tenant_uid IS NULL THEN
        CONTINUE;
      END IF;

      PERFORM public.update_bento_score(
        v_tenant_uid,
        'rent_overdue',
        jsonb_build_object('transaction_id', r.tx_id)
      );

      v_count := v_count + 1;
    EXCEPTION WHEN OTHERS THEN
      CONTINUE;
    END;
  END LOOP;

  RETURN v_count;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'transactions'
      AND policyname = 'transactions_select_related'
  ) THEN
    DROP POLICY "transactions_select_related" ON public.transactions;
  END IF;

  IF to_regprocedure('public.has_platform_role(uuid,text[])') IS NOT NULL THEN
    EXECUTE $policy$
      CREATE POLICY "transactions_select_related"
      ON public.transactions FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public.bookings b
          WHERE b.id = transactions.booking_id
            AND (b.tenant_user_id = auth.uid() OR b.owner_id = auth.uid())
        )
        OR transactions.user_id = auth.uid()
        OR transactions.owner_id = auth.uid()
        OR transactions.provider_id = auth.uid()
        OR public.has_platform_role(auth.uid(), ARRAY['admin', 'super_admin'])
      )
    $policy$;
  ELSE
    CREATE POLICY "transactions_select_related"
      ON public.transactions FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public.bookings b
          WHERE b.id = transactions.booking_id
            AND (b.tenant_user_id = auth.uid() OR b.owner_id = auth.uid())
        )
        OR transactions.user_id = auth.uid()
        OR transactions.owner_id = auth.uid()
        OR transactions.provider_id = auth.uid()
      );
  END IF;
END;
$$;