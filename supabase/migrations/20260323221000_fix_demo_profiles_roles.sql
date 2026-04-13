-- Ensure demo/test accounts have the expected roles in auth metadata and profiles.
DO $$
DECLARE
  has_profiles_user_id boolean;
  has_profiles_id boolean;
  has_profiles_role_text boolean;
  has_profiles_updated_at boolean;
  profiles_role_text_udt text;
  role_text_expr text;
  demo_user_id uuid;
  desired_role text;
  desired_role_text text;
  desired_email text;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'user_id'
  ) INTO has_profiles_user_id;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'id'
  ) INTO has_profiles_id;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'role_text'
  ) INTO has_profiles_role_text;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'updated_at'
  ) INTO has_profiles_updated_at;

  IF has_profiles_role_text THEN
    SELECT c.udt_name
    INTO profiles_role_text_udt
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'profiles'
      AND c.column_name = 'role_text'
    LIMIT 1;

    role_text_expr := CASE
      WHEN profiles_role_text_udt = 'app_role_v2' THEN '$2::public.app_role_v2'
      ELSE '$2'
    END;
  END IF;

  FOR desired_email, desired_role, desired_role_text IN
    SELECT * FROM (
      VALUES
        ('demo-proprio@bentofix.com', 'proprietaire', 'owner'),
        ('demo-locataire@bentofix.com', 'locataire', 'tenant'),
        ('demo-prestataire@bentofix.com', 'locataire', 'provider')
    ) AS t(email, role, role_text)
  LOOP
    SELECT id
    INTO demo_user_id
    FROM auth.users
    WHERE email = desired_email;

    IF demo_user_id IS NULL THEN
      CONTINUE;
    END IF;

    -- Keep auth metadata aligned with app role switching logic.
    UPDATE auth.users
    SET raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb)
      || jsonb_build_object(
        'role', CASE
          WHEN desired_role_text = 'provider' THEN 'provider'
          WHEN desired_role = 'proprietaire' THEN 'proprietaire'
          ELSE 'locataire'
        END,
        'roles', CASE
          WHEN desired_role_text = 'provider' THEN '["provider"]'::jsonb
          WHEN desired_role = 'proprietaire' THEN '["proprietaire"]'::jsonb
          ELSE '["locataire"]'::jsonb
        END
      ),
      updated_at = now()
    WHERE id = demo_user_id;

    IF has_profiles_user_id OR has_profiles_id THEN
      IF has_profiles_role_text THEN
        EXECUTE format(
          'UPDATE public.profiles
             SET role = $1::app_role,
                 role_text = %s%s
           WHERE %s',
          role_text_expr,
          CASE WHEN has_profiles_updated_at THEN ', updated_at = now()' ELSE '' END,
          CASE
            WHEN has_profiles_user_id AND has_profiles_id THEN '(user_id = $3 OR id = $3)'
            WHEN has_profiles_user_id THEN 'user_id = $3'
            ELSE 'id = $3'
          END
        )
        USING desired_role, desired_role_text, demo_user_id;
      ELSE
        EXECUTE format(
          'UPDATE public.profiles
             SET role = $1::app_role%s
           WHERE %s',
          CASE WHEN has_profiles_updated_at THEN ', updated_at = now()' ELSE '' END,
          CASE
            WHEN has_profiles_user_id AND has_profiles_id THEN '(user_id = $2 OR id = $2)'
            WHEN has_profiles_user_id THEN 'user_id = $2'
            ELSE 'id = $2'
          END
        )
        USING desired_role, demo_user_id;
      END IF;
    END IF;
  END LOOP;
END $$;
