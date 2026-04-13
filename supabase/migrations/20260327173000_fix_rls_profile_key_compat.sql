-- Fix RLS policies that hard-code profiles.user_id on deployments using profiles.id

CREATE OR REPLACE FUNCTION public.profile_matches_auth(p public.profiles)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT
    COALESCE(to_jsonb(p)->>'id', '') = auth.uid()::text
    OR COALESCE(to_jsonb(p)->>'user_id', '') = auth.uid()::text;
$$;

CREATE OR REPLACE FUNCTION public.profile_is_admin(p public.profiles)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT
    COALESCE(to_jsonb(p)->>'role_text', '') = 'admin'
    OR COALESCE(to_jsonb(p)->>'role', '') = 'admin';
$$;

CREATE OR REPLACE FUNCTION public.profile_is_owner_or_provider(p public.profiles)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT
    COALESCE(to_jsonb(p)->>'role', '') = 'proprietaire'
    OR COALESCE(to_jsonb(p)->>'role_text', '') IN ('owner', 'proprietaire', 'provider');
$$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE TO authenticated
  USING (public.profile_matches_auth(profiles))
  WITH CHECK (public.profile_matches_auth(profiles));

ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "properties_select_owner_or_tenant" ON public.properties;
CREATE POLICY "properties_select_owner_or_tenant"
  ON public.properties FOR SELECT TO authenticated
  USING (
    owner_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE public.profile_matches_auth(p)
        AND p.property_id = properties.id
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE public.profile_matches_auth(p)
        AND public.profile_is_admin(p)
    )
  );

ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tickets_select_scoped" ON public.tickets;
CREATE POLICY "tickets_select_scoped"
  ON public.tickets FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR owner_id = auth.uid()
    OR provider_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE public.profile_matches_auth(p)
        AND public.profile_is_admin(p)
    )
  );

DO $$
BEGIN
  IF to_regclass('public.tenant_reports') IS NOT NULL THEN
    ALTER TABLE public.tenant_reports ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "tenant_reports_select_related_users" ON public.tenant_reports;
    CREATE POLICY "tenant_reports_select_related_users"
      ON public.tenant_reports
      FOR SELECT TO authenticated
      USING (
        tenant_user_id = auth.uid()
        OR reported_by_user_id = auth.uid()
        OR EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE public.profile_matches_auth(p)
            AND (
              public.profile_is_admin(p)
              OR public.profile_is_owner_or_provider(p)
            )
        )
      );

    DROP POLICY IF EXISTS "tenant_reports_insert_owner_provider_admin" ON public.tenant_reports;
    CREATE POLICY "tenant_reports_insert_owner_provider_admin"
      ON public.tenant_reports
      FOR INSERT TO authenticated
      WITH CHECK (
        reported_by_user_id = auth.uid()
        AND EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE public.profile_matches_auth(p)
            AND (
              public.profile_is_admin(p)
              OR public.profile_is_owner_or_provider(p)
            )
        )
      );
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.reservations') IS NOT NULL THEN
    ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "reservations_select_own_or_admin" ON public.reservations;
    CREATE POLICY "reservations_select_own_or_admin"
      ON public.reservations
      FOR SELECT TO authenticated
      USING (
        tenant_user_id = auth.uid()
        OR EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE public.profile_matches_auth(p)
            AND public.profile_is_admin(p)
        )
      );

    DROP POLICY IF EXISTS "reservations_insert_own_or_admin" ON public.reservations;
    CREATE POLICY "reservations_insert_own_or_admin"
      ON public.reservations
      FOR INSERT TO authenticated
      WITH CHECK (
        tenant_user_id = auth.uid()
        OR EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE public.profile_matches_auth(p)
            AND public.profile_is_admin(p)
        )
      );
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.support_messages') IS NOT NULL THEN
    ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "support_messages_select_related_users" ON public.support_messages;
    CREATE POLICY "support_messages_select_related_users"
      ON public.support_messages
      FOR SELECT TO authenticated
      USING (
        sender_user_id = auth.uid()
        OR EXISTS (
          SELECT 1
          FROM public.tickets t
          WHERE t.id = support_messages.ticket_id
            AND t.user_id = auth.uid()
        )
        OR EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE public.profile_matches_auth(p)
            AND (
              public.profile_is_admin(p)
              OR public.profile_is_owner_or_provider(p)
            )
        )
      );

    DROP POLICY IF EXISTS "support_messages_insert_staff_or_admin" ON public.support_messages;
    CREATE POLICY "support_messages_insert_staff_or_admin"
      ON public.support_messages
      FOR INSERT TO authenticated
      WITH CHECK (
        sender_user_id = auth.uid()
        AND EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE public.profile_matches_auth(p)
            AND (
              public.profile_is_admin(p)
              OR public.profile_is_owner_or_provider(p)
            )
        )
      );
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.ticket_messages') IS NOT NULL THEN
    ALTER TABLE public.ticket_messages ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "ticket_messages_select_related" ON public.ticket_messages;
    CREATE POLICY "ticket_messages_select_related"
      ON public.ticket_messages
      FOR SELECT TO authenticated
      USING (
        sender_id = auth.uid()
        OR EXISTS (
          SELECT 1 FROM public.tickets t
          WHERE t.id = ticket_messages.ticket_id
            AND (
              t.user_id = auth.uid()
              OR t.owner_id = auth.uid()
              OR t.provider_id = auth.uid()
            )
        )
        OR EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE public.profile_matches_auth(p)
            AND public.profile_is_admin(p)
        )
      );

    DROP POLICY IF EXISTS "ticket_messages_insert_related" ON public.ticket_messages;
    CREATE POLICY "ticket_messages_insert_related"
      ON public.ticket_messages
      FOR INSERT TO authenticated
      WITH CHECK (
        sender_id = auth.uid()
        AND (
          EXISTS (
            SELECT 1 FROM public.tickets t
            WHERE t.id = ticket_messages.ticket_id
              AND (
                t.user_id = auth.uid()
                OR t.owner_id = auth.uid()
                OR t.provider_id = auth.uid()
              )
          )
          OR EXISTS (
            SELECT 1
            FROM public.profiles p
            WHERE public.profile_matches_auth(p)
              AND public.profile_is_admin(p)
          )
        )
      );
  END IF;
END $$;
