-- Admin bootstrap + self-action safety guards

DO $$
DECLARE
  admin_user_id uuid;
  profiles_has_id boolean;
  profiles_has_user_id boolean;
  profiles_has_role_text boolean;
  profiles_has_updated_at boolean;
  profiles_role_supports_admin boolean;
  profiles_role_text_supports_admin boolean;
  admin_profile_role text;
  admin_profile_role_text text;
  updated_rows integer;
BEGIN
  SELECT id INTO admin_user_id
  FROM auth.users
  WHERE email = 'admin@bentofix.com'
  LIMIT 1;

  IF admin_user_id IS NULL THEN
    admin_user_id := gen_random_uuid();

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
      admin_user_id,
      '00000000-0000-0000-0000-000000000000',
      'authenticated',
      'authenticated',
      'admin@bentofix.com',
      crypt('AdminBentofix1.', gen_salt('bf')),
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
      'admin@bentofix.com',
      admin_user_id,
      jsonb_build_object('sub', admin_user_id::text, 'email', 'admin@bentofix.com'),
      'email',
      now(),
      now(),
      now()
    );
  ELSE
    UPDATE auth.users
    SET
      encrypted_password = crypt('AdminBentofix1.', gen_salt('bf')),
      email_confirmed_at = COALESCE(email_confirmed_at, now()),
      raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin","roles":["admin"]}'::jsonb,
      raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || '{"full_name":"Admin BentoFix","role":"admin"}'::jsonb,
      updated_at = now()
    WHERE id = admin_user_id;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'id'
  ) INTO profiles_has_id;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'user_id'
  ) INTO profiles_has_user_id;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'role_text'
  ) INTO profiles_has_role_text;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'updated_at'
  ) INTO profiles_has_updated_at;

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
      AND c.column_name = 'role'
      AND (
        c.data_type IN ('text', 'character varying', 'character')
        OR EXISTS (
          SELECT 1
          FROM pg_catalog.pg_enum e
          WHERE e.enumtypid = t.oid
            AND e.enumlabel = 'admin'
        )
      )
  ) INTO profiles_role_supports_admin;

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

  admin_profile_role := CASE
    WHEN profiles_role_supports_admin THEN 'admin'
    ELSE 'locataire'
  END;

  admin_profile_role_text := CASE
    WHEN profiles_role_text_supports_admin THEN 'admin'
    ELSE 'owner'
  END;

  IF profiles_has_id THEN
    EXECUTE
      'UPDATE public.profiles
       SET full_name = ''Admin BentoFix'',
           role = ''' || admin_profile_role || ''',
           subscription_tier = ''pro''' ||
      CASE WHEN profiles_has_role_text THEN ', role_text = ''' || admin_profile_role_text || '''' ELSE '' END ||
      CASE WHEN profiles_has_updated_at THEN ', updated_at = now()' ELSE '' END ||
      ' WHERE id = $1' ||
      CASE WHEN profiles_has_user_id THEN ' OR user_id = $1' ELSE '' END
    USING admin_user_id;

    GET DIAGNOSTICS updated_rows = ROW_COUNT;

    IF updated_rows = 0 THEN
      EXECUTE
        'INSERT INTO public.profiles (' ||
        'id' ||
        CASE WHEN profiles_has_user_id THEN ', user_id' ELSE '' END ||
        ', full_name, role, subscription_tier' ||
        CASE WHEN profiles_has_role_text THEN ', role_text' ELSE '' END ||
        ')
        VALUES ($1' ||
        CASE WHEN profiles_has_user_id THEN ', $1' ELSE '' END ||
        ', ''Admin BentoFix'', ''' || admin_profile_role || ''', ''pro''' ||
        CASE WHEN profiles_has_role_text THEN ', ''' || admin_profile_role_text || '''' ELSE '' END ||
        ')'
      USING admin_user_id;
    END IF;
  ELSIF profiles_has_user_id THEN
    EXECUTE
      'UPDATE public.profiles
       SET full_name = ''Admin BentoFix'',
           role = ''' || admin_profile_role || ''',
           subscription_tier = ''pro''' ||
      CASE WHEN profiles_has_role_text THEN ', role_text = ''' || admin_profile_role_text || '''' ELSE '' END ||
      CASE WHEN profiles_has_updated_at THEN ', updated_at = now()' ELSE '' END ||
      ' WHERE user_id = $1'
    USING admin_user_id;

    GET DIAGNOSTICS updated_rows = ROW_COUNT;

    IF updated_rows = 0 THEN
      EXECUTE
        'INSERT INTO public.profiles (' ||
        'user_id, full_name, role, subscription_tier' ||
        CASE WHEN profiles_has_role_text THEN ', role_text' ELSE '' END ||
        ')
        VALUES ($1, ''Admin BentoFix'', ''' || admin_profile_role || ''', ''pro''' ||
        CASE WHEN profiles_has_role_text THEN ', ''' || admin_profile_role_text || '''' ELSE '' END ||
        ')'
      USING admin_user_id;
    END IF;
  ELSE
    RAISE EXCEPTION 'Neither profiles.id nor profiles.user_id exists';
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.provider_reviews') IS NOT NULL THEN
    ALTER TABLE public.provider_reviews
      DROP CONSTRAINT IF EXISTS provider_reviews_no_self_review_check;

    ALTER TABLE public.provider_reviews
      ADD CONSTRAINT provider_reviews_no_self_review_check
      CHECK (owner_id <> provider_id) NOT VALID;
  END IF;
END $$;

ALTER TABLE public.quotes
  DROP CONSTRAINT IF EXISTS quotes_no_self_contract_check;

ALTER TABLE public.quotes
  ADD CONSTRAINT quotes_no_self_contract_check
  CHECK (owner_id <> provider_id) NOT VALID;

ALTER TABLE public.invoices
  DROP CONSTRAINT IF EXISTS invoices_no_self_contract_check;

ALTER TABLE public.invoices
  ADD CONSTRAINT invoices_no_self_contract_check
  CHECK (owner_id <> provider_id) NOT VALID;

ALTER TABLE public.tickets
  DROP CONSTRAINT IF EXISTS tickets_no_self_provider_check;

ALTER TABLE public.tickets
  ADD CONSTRAINT tickets_no_self_provider_check
  CHECK (
    provider_id IS NULL
    OR (
      provider_id <> owner_id
      AND provider_id <> user_id
    )
  ) NOT VALID;

DO $$
BEGIN
  IF to_regclass('public.provider_slots') IS NOT NULL THEN
    DROP POLICY IF EXISTS "provider_slots_owner_update_book" ON public.provider_slots;
    CREATE POLICY "provider_slots_owner_update_book"
      ON public.provider_slots
      FOR UPDATE TO authenticated
      USING (
        NOT is_booked
        AND provider_id <> auth.uid()
        AND EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE (
            p.id = auth.uid()
            OR COALESCE(to_jsonb(p)->>'user_id', '') = auth.uid()::text
          )
            AND (
              lower(coalesce(to_jsonb(p) ->> 'role', '')) = 'proprietaire'
              OR lower(coalesce(to_jsonb(p) ->> 'role_text', '')) IN ('owner', 'proprietaire')
            )
        )
      )
      WITH CHECK (
        is_booked = TRUE
        AND provider_id <> auth.uid()
      );
  END IF;
END $$;
