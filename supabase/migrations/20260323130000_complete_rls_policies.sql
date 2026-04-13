-- ============================================================
-- Migration: Complete RLS policies (Prompt 9 — Security)
-- Scoped access: tenant sees own, owner sees their properties,
-- provider sees assigned, admin sees all.
-- ============================================================

-- ─────────────────────────────────────────────
-- PROFILES
-- ─────────────────────────────────────────────
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Allow all authenticated users to read profiles (needed for name lookups,
-- owner ↔ tenant lookups, provider lists, etc.)
DROP POLICY IF EXISTS "profiles_select_authenticated" ON public.profiles;
CREATE POLICY "profiles_select_authenticated"
  ON public.profiles FOR SELECT TO authenticated
  USING (true);

-- Users can only update their own profile
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    OR id::text = auth.uid()::text
    OR coalesce(to_jsonb(profiles) ->> 'user_id', '') = auth.uid()::text
  )
  WITH CHECK (
    user_id = auth.uid()
    OR id::text = auth.uid()::text
    OR coalesce(to_jsonb(profiles) ->> 'user_id', '') = auth.uid()::text
  );

-- ─────────────────────────────────────────────
-- PROPERTIES
-- ─────────────────────────────────────────────
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;

-- Owner sees their own properties; tenant sees their linked property
DROP POLICY IF EXISTS "properties_select_owner_or_tenant" ON public.properties;
CREATE POLICY "properties_select_owner_or_tenant"
  ON public.properties FOR SELECT TO authenticated
  USING (
    owner_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE (
          p.id::text = auth.uid()::text
          OR coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        AND p.property_id = properties.id
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE (
          p.id::text = auth.uid()::text
          OR coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        AND lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = 'admin'
    )
  );

-- Only owners can create/update their own properties
DROP POLICY IF EXISTS "properties_insert_owner" ON public.properties;
CREATE POLICY "properties_insert_owner"
  ON public.properties FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "properties_update_owner" ON public.properties;
CREATE POLICY "properties_update_owner"
  ON public.properties FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "properties_delete_owner" ON public.properties;
CREATE POLICY "properties_delete_owner"
  ON public.properties FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- ─────────────────────────────────────────────
-- TICKETS
-- ─────────────────────────────────────────────
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;

-- SELECT: tenant sees own, owner sees their property tickets,
--         provider sees assigned tickets, admin sees all
DROP POLICY IF EXISTS "tickets_select_scoped" ON public.tickets;
CREATE POLICY "tickets_select_scoped"
  ON public.tickets FOR SELECT TO authenticated
  USING (
    coalesce(to_jsonb(tickets) ->> 'user_id', '') = auth.uid()::text
    OR coalesce(to_jsonb(tickets) ->> 'owner_id', '') = auth.uid()::text
    OR coalesce(to_jsonb(tickets) ->> 'provider_id', '') = auth.uid()::text
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE (
          p.id::text = auth.uid()::text
          OR coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        AND lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = 'admin'
    )
  );

-- INSERT: tenants and owners can create tickets
DROP POLICY IF EXISTS "tickets_insert_user_or_owner" ON public.tickets;
CREATE POLICY "tickets_insert_user_or_owner"
  ON public.tickets FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

-- ─────────────────────────────────────────────
-- Error display helper for the frontend
-- ─────────────────────────────────────────────
-- Note: UPDATE policies for tickets already exist in migration
-- 20260322183000_fix_ticket_update_policies_for_owner_provider.sql
-- which allows proprietaires and assigned providers to update.
