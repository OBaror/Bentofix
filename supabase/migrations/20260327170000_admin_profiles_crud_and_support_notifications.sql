-- Admin policies for profile CRUD + platform support notification insertion

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_admin_manage" ON public.profiles;
CREATE POLICY "profiles_admin_manage"
  ON public.profiles
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE (
        COALESCE(to_jsonb(p)->>'id', '') = auth.uid()::text
        OR COALESCE(to_jsonb(p)->>'user_id', '') = auth.uid()::text
      )
      AND COALESCE(to_jsonb(p)->>'role_text', '') = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE (
        COALESCE(to_jsonb(p)->>'id', '') = auth.uid()::text
        OR COALESCE(to_jsonb(p)->>'user_id', '') = auth.uid()::text
      )
      AND COALESCE(to_jsonb(p)->>'role_text', '') = 'admin'
    )
  );

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_insert_authenticated" ON public.notifications;
CREATE POLICY "notifications_insert_authenticated"
  ON public.notifications
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
  );
