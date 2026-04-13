-- Ensure notifications policies do not depend on profiles.user_id existing

CREATE OR REPLACE FUNCTION public.profile_matches_auth(p public.profiles)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT
    COALESCE(to_jsonb(p)->>'id', '') = auth.uid()::text
    OR COALESCE(to_jsonb(p)->>'user_id', '') = auth.uid()::text;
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

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_insert_owner_only" ON public.notifications;
CREATE POLICY "notifications_insert_owner_only"
  ON public.notifications
  FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND type = 'invitation'
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE public.profile_matches_auth(p)
        AND public.profile_is_owner_or_provider(p)
    )
    AND EXISTS (
      SELECT 1
      FROM public.properties pr
      WHERE pr.id = property_id
        AND pr.owner_id = auth.uid()
    )
  );
