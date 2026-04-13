-- Emergency fallback: promote demo-proprio account to admin
-- This bypasses corrupted admin principals that fail on password grant.

DO $$
DECLARE
  v_email constant text := 'demo-proprio@bentofix.com';
  v_user_id uuid;
  profiles_has_id boolean;
  profiles_has_user_id boolean;
  profiles_has_role_text boolean;
  profiles_has_updated_at boolean;
  profiles_role_text_supports_admin boolean;
  fallback_role_text text;
BEGIN
  SELECT id INTO v_user_id
  FROM auth.users
  WHERE lower(email) = lower(v_email)
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Fallback admin user % not found in auth.users', v_email;
  END IF;

  UPDATE auth.users
  SET
    email_confirmed_at = COALESCE(email_confirmed_at, now()),
    raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin","roles":["admin"]}'::jsonb,
    raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || '{"role":"admin","roles":["admin"]}'::jsonb,
    updated_at = now()
  WHERE id = v_user_id;

  IF to_regclass('public.profiles') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'id'
    ) INTO profiles_has_id;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'user_id'
    ) INTO profiles_has_user_id;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'role_text'
    ) INTO profiles_has_role_text;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'updated_at'
    ) INTO profiles_has_updated_at;

    IF profiles_has_role_text THEN
      SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns c
        LEFT JOIN pg_catalog.pg_namespace n
          ON n.nspname = c.udt_schema
        LEFT JOIN pg_catalog.pg_type t
          ON t.typnamespace = n.oid
          AND t.typname = c.udt_name
        WHERE c.table_schema = 'public'
          AND c.table_name = 'profiles'
          AND c.column_name = 'role_text'
          AND (
            c.data_type IN ('text', 'character varying', 'character')
            OR EXISTS (
              SELECT 1
              FROM pg_catalog.pg_enum e
              WHERE e.enumtypid = t.oid
                AND e.enumlabel = 'admin'
            )
          )
      ) INTO profiles_role_text_supports_admin;
    END IF;

    fallback_role_text := CASE
      WHEN profiles_role_text_supports_admin THEN 'admin'
      ELSE 'owner'
    END;

    IF profiles_has_id THEN
      EXECUTE
        'UPDATE public.profiles
         SET role = ''locataire'',
             subscription_tier = ''pro''' ||
        CASE WHEN profiles_has_role_text THEN ', role_text = ''' || fallback_role_text || '''' ELSE '' END ||
        CASE WHEN profiles_has_updated_at THEN ', updated_at = now()' ELSE '' END ||
        ' WHERE id = $1'
      USING v_user_id;
    ELSIF profiles_has_user_id THEN
      EXECUTE
        'UPDATE public.profiles
         SET role = ''locataire'',
             subscription_tier = ''pro''' ||
        CASE WHEN profiles_has_role_text THEN ', role_text = ''' || fallback_role_text || '''' ELSE '' END ||
        CASE WHEN profiles_has_updated_at THEN ', updated_at = now()' ELSE '' END ||
        ' WHERE user_id = $1'
      USING v_user_id;
    END IF;
  END IF;
END $$;
