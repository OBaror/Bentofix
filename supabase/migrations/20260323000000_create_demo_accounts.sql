-- ============================================================
-- Migration: Create Demo Accounts for BentoFix
-- Run this in Supabase SQL Editor
-- ============================================================

DO $$
DECLARE
  proprio_id   uuid;
  locataire_id uuid;
  presta_id    uuid;
  demo_emails  text[] := ARRAY[
    'demo-proprio@bentofix.com',
    'demo-locataire@bentofix.com',
    'demo-prestataire@bentofix.com'
  ];
BEGIN

  -- --------------------------------------------------------
  -- STEP 0: Clean up any broken previous attempts
  -- --------------------------------------------------------
  DELETE FROM auth.identities
  WHERE user_id IN (
    SELECT id FROM auth.users WHERE email = ANY(demo_emails)
  );

  DELETE FROM public.profiles
  WHERE user_id IN (
    SELECT id FROM auth.users WHERE email = ANY(demo_emails)
  );

  DELETE FROM auth.users WHERE email = ANY(demo_emails);

  -- --------------------------------------------------------
  -- STEP 1: Create auth.users
  -- --------------------------------------------------------
  proprio_id   := gen_random_uuid();
  locataire_id := gen_random_uuid();
  presta_id    := gen_random_uuid();

  INSERT INTO auth.users (
    id, instance_id, aud, role, email,
    encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, is_super_admin
  ) VALUES
    (
      proprio_id,
      '00000000-0000-0000-0000-000000000000',
      'authenticated', 'authenticated',
      'demo-proprio@bentofix.com',
      crypt('BentoDemo2026!', gen_salt('bf')),
      NOW(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Demo Propriétaire","role":"proprietaire","roles":["proprietaire"]}'::jsonb,
      NOW(), NOW(), false
    ),
    (
      locataire_id,
      '00000000-0000-0000-0000-000000000000',
      'authenticated', 'authenticated',
      'demo-locataire@bentofix.com',
      crypt('BentoDemo2026!', gen_salt('bf')),
      NOW(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Demo Locataire","role":"locataire","roles":["locataire"]}'::jsonb,
      NOW(), NOW(), false
    ),
    (
      presta_id,
      '00000000-0000-0000-0000-000000000000',
      'authenticated', 'authenticated',
      'demo-prestataire@bentofix.com',
      crypt('BentoDemo2026!', gen_salt('bf')),
      NOW(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Demo Prestataire","role":"provider","roles":["provider"]}'::jsonb,
      NOW(), NOW(), false
    );

  -- --------------------------------------------------------
  -- STEP 2: Create auth.identities (required for login)
  --         provider_id = email (required in Supabase ≥ 2.x)
  -- --------------------------------------------------------
  INSERT INTO auth.identities (
    id, provider_id, user_id, identity_data,
    provider, last_sign_in_at, created_at, updated_at
  ) VALUES
    (
      gen_random_uuid(),
      'demo-proprio@bentofix.com',
      proprio_id,
      jsonb_build_object('sub', proprio_id::text, 'email', 'demo-proprio@bentofix.com'),
      'email', NOW(), NOW(), NOW()
    ),
    (
      gen_random_uuid(),
      'demo-locataire@bentofix.com',
      locataire_id,
      jsonb_build_object('sub', locataire_id::text, 'email', 'demo-locataire@bentofix.com'),
      'email', NOW(), NOW(), NOW()
    ),
    (
      gen_random_uuid(),
      'demo-prestataire@bentofix.com',
      presta_id,
      jsonb_build_object('sub', presta_id::text, 'email', 'demo-prestataire@bentofix.com'),
      'email', NOW(), NOW(), NOW()
    );

  -- --------------------------------------------------------
  -- STEP 3: Create profiles
  -- --------------------------------------------------------
  INSERT INTO public.profiles (user_id, full_name, role, role_text, subscription_tier)
  VALUES
    (proprio_id,   'Demo Propriétaire', 'proprietaire', 'owner',    'free'),
    (locataire_id, 'Demo Locataire',    'locataire',    'tenant',   'free'),
    (presta_id,    'Demo Prestataire',  'locataire',    'provider', 'free')
  ON CONFLICT (user_id)
  DO UPDATE SET
    full_name = EXCLUDED.full_name,
    role = EXCLUDED.role,
    role_text = EXCLUDED.role_text,
    subscription_tier = EXCLUDED.subscription_tier,
    updated_at = now();

  RAISE NOTICE 'Demo accounts created — proprio: %, locataire: %, presta: %',
    proprio_id, locataire_id, presta_id;
END $$;
