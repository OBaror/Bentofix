-- Create a backup admin account to bypass a potentially corrupted primary auth principal

DO $$
DECLARE
  v_email constant text := 'admin.backup@bentofix.com';
  v_password constant text := 'AdminBentofix1.';
  v_user_id uuid;
  profiles_has_id boolean;
  profiles_has_user_id boolean;
  profiles_has_role_text boolean;
  profiles_has_updated_at boolean;
  profiles_role_text_supports_admin boolean;
  backup_profile_role_text text;
  updated_rows integer;
BEGIN
  SELECT id INTO v_user_id
  FROM auth.users
  WHERE lower(email) = lower(v_email)
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_user_id IS NULL THEN
    v_user_id := gen_random_uuid();

    INSERT INTO auth.users (
      id,
      instance_id,
      aud,
      role,
      email,
      encrypted_password,
      email_confirmed_at,
      raw_app_meta_data,
      raw_user_meta_data,
      created_at,
      updated_at,
      is_super_admin
    ) VALUES (
      v_user_id,
      '00000000-0000-0000-0000-000000000000',
      'authenticated',
      'authenticated',
      v_email,
      crypt(v_password, gen_salt('bf')),
      now(),
      '{"provider":"email","providers":["email"],"role":"admin","roles":["admin"]}'::jsonb,
      '{"full_name":"Admin Backup BentoFix","role":"admin","roles":["admin"]}'::jsonb,
      now(),
      now(),
      false
    );
  ELSE
    UPDATE auth.users
    SET
      encrypted_password = crypt(v_password, gen_salt('bf')),
      email_confirmed_at = COALESCE(email_confirmed_at, now()),
      raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"provider":"email","providers":["email"],"role":"admin","roles":["admin"]}'::jsonb,
      raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || '{"full_name":"Admin Backup BentoFix","role":"admin","roles":["admin"]}'::jsonb,
      updated_at = now()
    WHERE id = v_user_id;
  END IF;

  DELETE FROM auth.identities
  WHERE lower(provider) = 'email'
    AND lower(provider_id) = lower(v_email)
    AND user_id::text <> v_user_id::text;

  INSERT INTO auth.identities (
    id,
    provider_id,
    user_id,
    identity_data,
    provider,
    last_sign_in_at,
    created_at,
    updated_at
  )
  SELECT
    gen_random_uuid(),
    v_email,
    v_user_id,
    jsonb_build_object('sub', v_user_id::text, 'email', v_email),
    'email',
    now(),
    now(),
    now()
  WHERE NOT EXISTS (
    SELECT 1
    FROM auth.identities i
    WHERE lower(i.provider) = 'email'
      AND lower(i.provider_id) = lower(v_email)
      AND i.user_id::text = v_user_id::text
  );

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'id'
  ) INTO profiles_has_id;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'user_id'
  ) INTO profiles_has_user_id;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'role_text'
  ) INTO profiles_has_role_text;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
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

  backup_profile_role_text := CASE
    WHEN profiles_role_text_supports_admin THEN 'admin'
    ELSE 'owner'
  END;

  IF profiles_has_id THEN
    EXECUTE
      'UPDATE public.profiles
       SET full_name = ''Admin Backup BentoFix'',
           role = ''locataire'',
           subscription_tier = ''pro''' ||
      CASE WHEN profiles_has_role_text THEN ', role_text = ''' || backup_profile_role_text || '''' ELSE '' END ||
      CASE WHEN profiles_has_updated_at THEN ', updated_at = now()' ELSE '' END ||
      ' WHERE id = $1' ||
      CASE WHEN profiles_has_user_id THEN ' OR user_id = $1' ELSE '' END
    USING v_user_id;

    GET DIAGNOSTICS updated_rows = ROW_COUNT;

    IF updated_rows = 0 THEN
      EXECUTE
        'INSERT INTO public.profiles (id' ||
        CASE WHEN profiles_has_user_id THEN ', user_id' ELSE '' END ||
        ', full_name, role, subscription_tier' ||
        CASE WHEN profiles_has_role_text THEN ', role_text' ELSE '' END ||
        ') VALUES ($1' ||
        CASE WHEN profiles_has_user_id THEN ', $1' ELSE '' END ||
        ', ''Admin Backup BentoFix'', ''locataire'', ''pro''' ||
        CASE WHEN profiles_has_role_text THEN ', ''' || backup_profile_role_text || '''' ELSE '' END ||
        ')' ||
        CASE
          WHEN profiles_has_user_id THEN
            ' ON CONFLICT (user_id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, subscription_tier = EXCLUDED.subscription_tier' ||
            CASE WHEN profiles_has_role_text THEN ', role_text = EXCLUDED.role_text' ELSE '' END
          ELSE ''
        END
      USING v_user_id;
    END IF;
  ELSIF profiles_has_user_id THEN
    EXECUTE
      'UPDATE public.profiles
       SET full_name = ''Admin Backup BentoFix'',
           role = ''locataire'',
           subscription_tier = ''pro''' ||
      CASE WHEN profiles_has_role_text THEN ', role_text = ''' || backup_profile_role_text || '''' ELSE '' END ||
      CASE WHEN profiles_has_updated_at THEN ', updated_at = now()' ELSE '' END ||
      ' WHERE user_id = $1'
    USING v_user_id;

    GET DIAGNOSTICS updated_rows = ROW_COUNT;

    IF updated_rows = 0 THEN
      EXECUTE
        'INSERT INTO public.profiles (user_id, full_name, role, subscription_tier' ||
        CASE WHEN profiles_has_role_text THEN ', role_text' ELSE '' END ||
        ') VALUES ($1, ''Admin Backup BentoFix'', ''locataire'', ''pro''' ||
        CASE WHEN profiles_has_role_text THEN ', ''' || backup_profile_role_text || '''' ELSE '' END ||
        ') ON CONFLICT (user_id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, subscription_tier = EXCLUDED.subscription_tier' ||
        CASE WHEN profiles_has_role_text THEN ', role_text = EXCLUDED.role_text' ELSE '' END
      USING v_user_id;
    END IF;
  END IF;
END $$;
