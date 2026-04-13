CREATE OR REPLACE FUNCTION public.bootstrap_demo_showcase()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  caller_id uuid := auth.uid();
  caller_email text;

  proprio_id uuid;
  locataire_id uuid;
  presta_id uuid;
  admin_id uuid;

  property_demo_id uuid := '11111111-1111-4111-8111-111111111111';
  t_plomberie_id uuid := '22222222-2222-4222-8222-222222222221';
  t_ascenseur_id uuid := '22222222-2222-4222-8222-222222222222';
  t_wifi_id uuid := '22222222-2222-4222-8222-222222222223';
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT email INTO caller_email FROM auth.users WHERE id = caller_id;

  IF caller_email IS NULL OR caller_email NOT ILIKE 'demo-%@bentofix.com' THEN
    RAISE EXCEPTION 'bootstrap_demo_showcase is restricted to demo accounts';
  END IF;

  SELECT id INTO proprio_id FROM auth.users WHERE email = 'demo-proprio@bentofix.com';
  SELECT id INTO locataire_id FROM auth.users WHERE email = 'demo-locataire@bentofix.com';
  SELECT id INTO presta_id FROM auth.users WHERE email = 'demo-prestataire@bentofix.com';
  SELECT id INTO admin_id FROM auth.users WHERE email = 'demo-admin@bentofix.com';

  IF proprio_id IS NULL OR locataire_id IS NULL OR presta_id IS NULL THEN
    RAISE EXCEPTION 'Required demo users are missing';
  END IF;

  INSERT INTO public.properties (id, owner_id, title, address, units, invite_code)
  VALUES (
    property_demo_id,
    proprio_id,
    'Residence Panorama',
    '28 Avenue des Cerisiers, 69000 Lyon',
    24,
    'BTX246'
  )
  ON CONFLICT (id) DO UPDATE
  SET
    owner_id = EXCLUDED.owner_id,
    title = EXCLUDED.title,
    address = EXCLUDED.address,
    units = EXCLUDED.units,
    invite_code = EXCLUDED.invite_code;

  UPDATE public.profiles pr
  SET
    full_name = 'Demo Proprietaire',
    role = 'proprietaire'::public.app_role,
    role_text = 'owner'::public.app_role_v2,
    property_id = property_demo_id,
    owner_id = proprio_id,
    subscription_tier = 'pro',
    updated_at = now()
  WHERE pr.id::text = proprio_id::text
     OR coalesce(to_jsonb(pr) ->> 'user_id', '') = proprio_id::text;

  UPDATE public.profiles pr
  SET
    full_name = 'Demo Locataire',
    role = 'locataire'::public.app_role,
    role_text = 'tenant'::public.app_role_v2,
    property_id = property_demo_id,
    owner_id = proprio_id,
    subscription_tier = 'premium',
    updated_at = now()
  WHERE pr.id::text = locataire_id::text
     OR coalesce(to_jsonb(pr) ->> 'user_id', '') = locataire_id::text;

  UPDATE public.profiles pr
  SET
    full_name = 'Demo Prestataire',
    role = 'locataire'::public.app_role,
    role_text = 'provider'::public.app_role_v2,
    owner_id = proprio_id,
    business_name = 'Panorama Services',
    company_name = 'Panorama Services',
    skills = ARRAY['Plomberie', 'Serrurerie', 'Electricite']::text[],
    updated_at = now()
  WHERE pr.id::text = presta_id::text
     OR coalesce(to_jsonb(pr) ->> 'user_id', '') = presta_id::text;

  IF admin_id IS NOT NULL THEN
    UPDATE public.profiles pr
    SET
      full_name = 'Demo Admin',
      role = 'locataire'::public.app_role,
      role_text = 'admin'::public.app_role_v2,
      updated_at = now()
    WHERE pr.id::text = admin_id::text
       OR coalesce(to_jsonb(pr) ->> 'user_id', '') = admin_id::text;
  END IF;

  INSERT INTO public.tickets (
    id, user_id, property_id, owner_id, provider_id,
    title, description, category, status, is_emergency,
    created_at, updated_at
  ) VALUES
  (
    t_plomberie_id,
    locataire_id,
    property_demo_id,
    proprio_id,
    presta_id,
    'Fuite sous evier cuisine',
    'Eau qui goutte en continu sous l''evier depuis hier soir.',
    'plomberie'::public.ticket_category,
    'en_cours'::public.ticket_status,
    true,
    now() - interval '2 days',
    now() - interval '2 hours'
  ),
  (
    t_ascenseur_id,
    locataire_id,
    property_demo_id,
    proprio_id,
    presta_id,
    'Ascenseur en panne au 3e etage',
    'Blocage intermittent entre le 2e et le 3e etage.',
    'electricite'::public.ticket_category,
    'assigne'::public.ticket_status,
    false,
    now() - interval '1 day',
    now() - interval '6 hours'
  ),
  (
    t_wifi_id,
    locataire_id,
    property_demo_id,
    proprio_id,
    NULL,
    'Wifi local technique instable',
    'Coupures reseau dans les parties communes.',
    'autre'::public.ticket_category,
    'ouvert'::public.ticket_status,
    false,
    now() - interval '8 hours',
    now() - interval '30 minutes'
  )
  ON CONFLICT (id) DO UPDATE
  SET
    user_id = EXCLUDED.user_id,
    property_id = EXCLUDED.property_id,
    owner_id = EXCLUDED.owner_id,
    provider_id = EXCLUDED.provider_id,
    title = EXCLUDED.title,
    description = EXCLUDED.description,
    category = EXCLUDED.category,
    status = EXCLUDED.status,
    is_emergency = EXCLUDED.is_emergency,
    updated_at = EXCLUDED.updated_at;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'ticket_messages'
  ) THEN
    INSERT INTO public.ticket_messages (id, ticket_id, sender_id, content, created_at)
    VALUES
      ('33333333-3333-4333-8333-333333333331', t_plomberie_id, locataire_id, 'Bonjour, la fuite empire depuis ce matin.', now() - interval '4 hours'),
      ('33333333-3333-4333-8333-333333333332', t_plomberie_id, proprio_id, 'Merci pour le signalement, un prestataire est missionne.', now() - interval '3 hours 45 minutes'),
      ('33333333-3333-4333-8333-333333333333', t_plomberie_id, presta_id, 'J''arrive sur site vers 16h30 pour intervention.', now() - interval '3 hours 20 minutes'),
      ('33333333-3333-4333-8333-333333333334', t_ascenseur_id, locataire_id, 'L''ascenseur redemarre puis se bloque encore.', now() - interval '1 hour 20 minutes'),
      ('33333333-3333-4333-8333-333333333335', t_ascenseur_id, presta_id, 'Je commande une piece, retour demain matin.', now() - interval '55 minutes')
    ON CONFLICT (id) DO UPDATE
    SET
      ticket_id = EXCLUDED.ticket_id,
      sender_id = EXCLUDED.sender_id,
      content = EXCLUDED.content,
      created_at = EXCLUDED.created_at;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'support_messages'
  ) THEN
    INSERT INTO public.support_messages (id, ticket_id, sender_user_id, message, created_at)
    VALUES
      ('44444444-4444-4444-8444-444444444441', t_plomberie_id, proprio_id, 'Suivi support: intervention prioritaire validee.', now() - interval '2 hours 40 minutes'),
      ('44444444-4444-4444-8444-444444444442', t_ascenseur_id, COALESCE(admin_id, proprio_id), 'Support: merci de partager une photo du tableau electrique.', now() - interval '45 minutes')
    ON CONFLICT (id) DO UPDATE
    SET
      ticket_id = EXCLUDED.ticket_id,
      sender_user_id = EXCLUDED.sender_user_id,
      message = EXCLUDED.message,
      created_at = EXCLUDED.created_at;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'tenant_reports'
  ) THEN
    INSERT INTO public.tenant_reports (
      id, tenant_user_id, reported_by_user_id, ticket_id,
      issue_type, severity, details, created_at
    ) VALUES (
      '55555555-5555-4555-8555-555555555551',
      locataire_id,
      proprio_id,
      t_wifi_id,
      'bruit',
      2,
      'Signalement de demonstration pour le module malus.',
      now() - interval '35 minutes'
    )
    ON CONFLICT (id) DO UPDATE
    SET
      tenant_user_id = EXCLUDED.tenant_user_id,
      reported_by_user_id = EXCLUDED.reported_by_user_id,
      ticket_id = EXCLUDED.ticket_id,
      issue_type = EXCLUDED.issue_type,
      severity = EXCLUDED.severity,
      details = EXCLUDED.details,
      created_at = EXCLUDED.created_at;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'reservations'
  ) THEN
    INSERT INTO public.reservations (
      id, tenant_user_id, service_type, reservation_date,
      time_slot, status, notes, created_at
    ) VALUES (
      '66666666-6666-4666-8666-666666666661',
      locataire_id,
      'salle_sport',
      current_date + 1,
      '18:00-19:00',
      'confirmee',
      'Reservation demo Bento Plus',
      now() - interval '25 minutes'
    )
    ON CONFLICT (tenant_user_id, service_type, reservation_date, time_slot) DO UPDATE
    SET
      status = EXCLUDED.status,
      notes = EXCLUDED.notes,
      created_at = EXCLUDED.created_at;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.bootstrap_demo_showcase() TO authenticated;

NOTIFY pgrst, 'reload schema';