-- Self-heal for environments where the finance dashboard columns were not applied on transactions.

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
WHERE b.id = t.booking_id
  AND (
    t.user_id IS NULL
    OR t.owner_id IS NULL
    OR t.property_id IS NULL
  );

DO $$
DECLARE
  has_invoice_owner_id boolean;
  has_invoice_provider_id boolean;
  has_invoice_property_id boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'invoices'
      AND column_name = 'owner_id'
  ) INTO has_invoice_owner_id;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'invoices'
      AND column_name = 'provider_id'
  ) INTO has_invoice_provider_id;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'invoices'
      AND column_name = 'property_id'
  ) INTO has_invoice_property_id;

  IF has_invoice_owner_id OR has_invoice_provider_id OR has_invoice_property_id THEN
    EXECUTE format(
      'UPDATE public.transactions t
       SET owner_id = COALESCE(t.owner_id, %s),
           provider_id = COALESCE(t.provider_id, %s),
           property_id = COALESCE(t.property_id, %s)
       FROM public.invoices i
       WHERE i.id = t.invoice_id
         AND (t.owner_id IS NULL OR t.provider_id IS NULL OR t.property_id IS NULL)',
      CASE WHEN has_invoice_owner_id THEN 'i.owner_id' ELSE 't.owner_id' END,
      CASE WHEN has_invoice_provider_id THEN 'i.provider_id' ELSE 't.provider_id' END,
      CASE WHEN has_invoice_property_id THEN 'i.property_id' ELSE 't.property_id' END
    );
  END IF;
END;
$$;

UPDATE public.transactions
SET commission_amount = ROUND(amount * 0.03, 2)
WHERE type = 'loyer'
  AND COALESCE(commission_amount, 0) = 0;

CREATE INDEX IF NOT EXISTS idx_transactions_owner_id ON public.transactions(owner_id);
CREATE INDEX IF NOT EXISTS idx_transactions_provider_id ON public.transactions(provider_id);
CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON public.transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_property_id ON public.transactions(property_id);
CREATE INDEX IF NOT EXISTS idx_transactions_invoice_id ON public.transactions(invoice_id);
CREATE INDEX IF NOT EXISTS idx_transactions_user_subscription_id ON public.transactions(user_subscription_id);

NOTIFY pgrst, 'reload schema';