-- Quotes (Devis) table
-- provider_id and owner_id reference auth.users.id (= profiles.user_id in this project)

CREATE TABLE IF NOT EXISTS public.quotes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id   UUID REFERENCES public.tickets(id) ON DELETE CASCADE NOT NULL,
  provider_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  owner_id    UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  amount      DECIMAL(10,2) NOT NULL CHECK (amount >= 0),
  description TEXT,
  status      TEXT NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at  TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_quotes_provider ON public.quotes(provider_id);
CREATE INDEX IF NOT EXISTS idx_quotes_owner    ON public.quotes(owner_id);
CREATE INDEX IF NOT EXISTS idx_quotes_ticket   ON public.quotes(ticket_id);

ALTER TABLE public.quotes ENABLE ROW LEVEL SECURITY;

-- Provider can read/insert their own quotes; owners can read quotes sent to them
DROP POLICY IF EXISTS "quotes_provider_all"  ON public.quotes;
CREATE POLICY "quotes_provider_all"
  ON public.quotes FOR ALL TO authenticated
  USING  (provider_id = auth.uid())
  WITH CHECK (provider_id = auth.uid());

DROP POLICY IF EXISTS "quotes_owner_read"  ON public.quotes;
CREATE POLICY "quotes_owner_read"
  ON public.quotes FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "quotes_owner_update" ON public.quotes;
CREATE POLICY "quotes_owner_update"
  ON public.quotes FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

-- ─────────────────────────────────────────────────────────────
-- Invoices (Factures) table — auto-created when a quote is accepted
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.invoices (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id  UUID REFERENCES public.quotes(id) ON DELETE CASCADE NOT NULL,
  owner_id  UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  provider_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  amount    DECIMAL(10,2) NOT NULL CHECK (amount >= 0),
  status    TEXT NOT NULL DEFAULT 'unpaid'
            CHECK (status IN ('unpaid', 'paid')),
  due_date  TIMESTAMP WITH TIME ZONE,
  paid_at   TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoices_owner    ON public.invoices(owner_id);
CREATE INDEX IF NOT EXISTS idx_invoices_provider ON public.invoices(provider_id);

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "invoices_owner_all"  ON public.invoices;
CREATE POLICY "invoices_owner_all"
  ON public.invoices FOR ALL TO authenticated
  USING  (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "invoices_provider_read"  ON public.invoices;
CREATE POLICY "invoices_provider_read"
  ON public.invoices FOR SELECT TO authenticated
  USING (provider_id = auth.uid());
