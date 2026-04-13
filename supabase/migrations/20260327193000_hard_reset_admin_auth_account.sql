-- Hard reset admin auth account to fix persistent 500 on /auth/v1/token

DO $$
DECLARE
  v_email constant text := 'admin@bentofix.com';
  v_password constant text := 'AdminBentofix1.';
  v_user_id uuid;
  profiles_has_id boolean;
  profiles_has_user_id boolean;
  profiles_has_role_text boolean;
  profiles_role_text_supports_admin boolean;
  admin_profile_role_text text;
BEGIN
  -- Clean auth-side related rows first to avoid stale/corrupted identity/session state.
  -- Purge by email-driven user set so we do not keep any broken leftover row.
  IF to_regclass('auth.refresh_tokens') IS NOT NULL THEN
    DELETE FROM auth.refresh_tokens
    WHERE user_id::text IN (
      SELECT id::text FROM auth.users WHERE lower(email) = lower(v_email)
    );
  END IF;

  IF to_regclass('auth.sessions') IS NOT NULL THEN
    DELETE FROM auth.sessions
    WHERE user_id::text IN (
      SELECT id::text FROM auth.users WHERE lower(email) = lower(v_email)
    );
  END IF;

  IF to_regclass('auth.mfa_challenges') IS NOT NULL
     AND to_regclass('auth.mfa_factors') IS NOT NULL THEN
    DELETE FROM auth.mfa_challenges
    WHERE factor_id IN (
      SELECT id FROM auth.mfa_factors
      WHERE user_id IN (
        SELECT id FROM auth.users WHERE lower(email) = lower(v_email)
      )
    );
  END IF;

  IF to_regclass('auth.mfa_factors') IS NOT NULL THEN
    DELETE FROM auth.mfa_factors
    WHERE user_id IN (
      SELECT id FROM auth.users WHERE lower(email) = lower(v_email)
    );
  END IF;

  IF to_regclass('auth.one_time_tokens') IS NOT NULL THEN
    DELETE FROM auth.one_time_tokens
    WHERE user_id IN (
      SELECT id FROM auth.users WHERE lower(email) = lower(v_email)
    );
  END IF;

  IF to_regclass('auth.identities') IS NOT NULL THEN
    DELETE FROM auth.identities
    WHERE user_id IN (
      SELECT id FROM auth.users WHERE lower(email) = lower(v_email)
    )
    OR lower(provider_id) = lower(v_email);
  END IF;

  IF to_regclass('public.profiles') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'id'
    ) INTO profiles_has_id;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'user_id'
    ) INTO profiles_has_user_id;

    IF profiles_has_id THEN
      EXECUTE
        'DELETE FROM public.profiles WHERE id::text IN (SELECT id::text FROM auth.users WHERE lower(email) = lower($1))'
      USING v_email;
    END IF;

    IF profiles_has_user_id THEN
      EXECUTE
        'DELETE FROM public.profiles WHERE user_id::text IN (SELECT id::text FROM auth.users WHERE lower(email) = lower($1))'
      USING v_email;
    END IF;
  END IF;

  DELETE FROM auth.users WHERE lower(email) = lower(v_email);

  -- Recreate from scratch with known-good values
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
    '{"full_name":"Admin BentoFix","role":"admin","roles":["admin"]}'::jsonb,
    now(),
    now(),
    false
  );

  INSERT INTO auth.identities (
    id,
    provider_id,
    user_id,
    identity_data,
    provider,
    last_sign_in_at,
    created_at,
    updated_at
  ) VALUES (
    gen_random_uuid(),
    v_email,
    v_user_id,
    jsonb_build_object('sub', v_user_id::text, 'email', v_email),
    'email',
    now(),
    now(),
    now()
  );

  -- Recreate profile row in whichever schema is present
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

    admin_profile_role_text := CASE
      WHEN profiles_role_text_supports_admin THEN 'admin'
      ELSE 'owner'
    END;

    IF profiles_has_id THEN
      EXECUTE
        'INSERT INTO public.profiles (id' ||
        CASE WHEN profiles_has_user_id THEN ', user_id' ELSE '' END ||
        ', full_name, role, subscription_tier' ||
        CASE WHEN profiles_has_role_text THEN ', role_text' ELSE '' END ||
        ') VALUES ($1' ||
        CASE WHEN profiles_has_user_id THEN ', $1' ELSE '' END ||
        ', ''Admin BentoFix'', ''locataire'', ''pro''' ||
        CASE WHEN profiles_has_role_text THEN ', ''' || admin_profile_role_text || '''' ELSE '' END ||
        ')' ||
        CASE
          WHEN profiles_has_user_id THEN
            ' ON CONFLICT (user_id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, subscription_tier = EXCLUDED.subscription_tier' ||
            CASE WHEN profiles_has_role_text THEN ', role_text = EXCLUDED.role_text' ELSE '' END
          ELSE ''
        END
      USING v_user_id;
    ELSIF profiles_has_user_id THEN
      EXECUTE
        'INSERT INTO public.profiles (user_id, full_name, role, subscription_tier' ||
        CASE WHEN profiles_has_role_text THEN ', role_text' ELSE '' END ||
        ') VALUES ($1, ''Admin BentoFix'', ''locataire'', ''pro''' ||
        CASE WHEN profiles_has_role_text THEN ', ''' || admin_profile_role_text || '''' ELSE '' END ||
        ') ON CONFLICT (user_id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, subscription_tier = EXCLUDED.subscription_tier' ||
        CASE WHEN profiles_has_role_text THEN ', role_text = EXCLUDED.role_text' ELSE '' END
      USING v_user_id;
    END IF;
  END IF;
END $$;
