-- Bento-Tickets: dedicated maintenance ticketing workflow
-- Creates maintenance_tickets, policies, and marketplace access helper.

CREATE TABLE IF NOT EXISTS public.maintenance_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Ouvert',
  priority TEXT NOT NULL DEFAULT 'Basse',
  image_url TEXT,
  quote_amount NUMERIC,
  owner_threshold NUMERIC NOT NULL DEFAULT 250,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT maintenance_tickets_category_chk
    CHECK (category IN ('Plomberie', 'Electricite', 'Serrurerie', 'Chauffage', 'Peinture', 'Autre')),
  CONSTRAINT maintenance_tickets_status_chk
    CHECK (status IN ('Ouvert', 'RDV Fixé', 'Devis à Valider', 'Terminé')),
  CONSTRAINT maintenance_tickets_priority_chk
    CHECK (priority IN ('Basse', 'Normale', 'Haute', 'Urgente')),
  CONSTRAINT maintenance_tickets_quote_chk
    CHECK (quote_amount IS NULL OR quote_amount >= 0),
  CONSTRAINT maintenance_tickets_threshold_chk
    CHECK (owner_threshold >= 0)
);

CREATE INDEX IF NOT EXISTS idx_maintenance_tickets_tenant
  ON public.maintenance_tickets(tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_maintenance_tickets_property
  ON public.maintenance_tickets(property_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_maintenance_tickets_status
  ON public.maintenance_tickets(status);

ALTER TABLE public.maintenance_tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "maintenance_tickets_select_scoped" ON public.maintenance_tickets;
CREATE POLICY "maintenance_tickets_select_scoped"
  ON public.maintenance_tickets FOR SELECT TO authenticated
  USING (
    tenant_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.properties p
      WHERE p.id = maintenance_tickets.property_id
        AND p.owner_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM public.profiles pr
      WHERE (
          pr.id::text = auth.uid()::text
          OR coalesce(to_jsonb(pr) ->> 'user_id', '') = auth.uid()::text
        )
        AND coalesce(to_jsonb(pr) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS "maintenance_tickets_insert_tenant" ON public.maintenance_tickets;
CREATE POLICY "maintenance_tickets_insert_tenant"
  ON public.maintenance_tickets FOR INSERT TO authenticated
  WITH CHECK (
    tenant_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.properties p
      WHERE p.id = maintenance_tickets.property_id
    )
  );

DROP POLICY IF EXISTS "maintenance_tickets_update_owner_tenant" ON public.maintenance_tickets;
CREATE POLICY "maintenance_tickets_update_owner_tenant"
  ON public.maintenance_tickets FOR UPDATE TO authenticated
  USING (
    tenant_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.properties p
      WHERE p.id = maintenance_tickets.property_id
        AND p.owner_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM public.profiles pr
      WHERE (
          pr.id::text = auth.uid()::text
          OR coalesce(to_jsonb(pr) ->> 'user_id', '') = auth.uid()::text
        )
        AND coalesce(to_jsonb(pr) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  )
  WITH CHECK (
    tenant_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.properties p
      WHERE p.id = maintenance_tickets.property_id
        AND p.owner_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM public.profiles pr
      WHERE (
          pr.id::text = auth.uid()::text
          OR coalesce(to_jsonb(pr) ->> 'user_id', '') = auth.uid()::text
        )
        AND coalesce(to_jsonb(pr) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS "maintenance_tickets_delete_admin" ON public.maintenance_tickets;
CREATE POLICY "maintenance_tickets_delete_admin"
  ON public.maintenance_tickets FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles pr
      WHERE (
          pr.id::text = auth.uid()::text
          OR coalesce(to_jsonb(pr) ->> 'user_id', '') = auth.uid()::text
        )
        AND coalesce(to_jsonb(pr) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  );

CREATE OR REPLACE FUNCTION public.set_maintenance_ticket_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_maintenance_ticket_updated_at ON public.maintenance_tickets;
CREATE TRIGGER trg_maintenance_ticket_updated_at
  BEFORE UPDATE ON public.maintenance_tickets
  FOR EACH ROW
  EXECUTE FUNCTION public.set_maintenance_ticket_updated_at();

CREATE OR REPLACE FUNCTION public.can_access_provider_marketplace(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.maintenance_tickets mt
    WHERE mt.tenant_id = p_tenant_id
      AND mt.status IN ('Ouvert', 'RDV Fixé', 'Devis à Valider')
  );
$$;

REVOKE ALL ON FUNCTION public.can_access_provider_marketplace(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_access_provider_marketplace(UUID) TO authenticated;

-- Keep legacy RPC name used by frontend components.
CREATE OR REPLACE FUNCTION public.can_search_providers(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.can_access_provider_marketplace(p_user_id)
  OR EXISTS (
    SELECT 1
    FROM public.tickets t
    WHERE t.user_id = p_user_id
      AND t.status IN ('ouvert', 'assigne', 'pending_quote', 'validation_required', 'en_cours', 'reported')
  );
$$;

REVOKE ALL ON FUNCTION public.can_search_providers(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_search_providers(UUID) TO authenticated;
