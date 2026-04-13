-- Demo showcase seed: Paris luxury properties + tickets + chats + rents + notifications
-- Idempotent and compatibility-oriented for mixed migration states.

DO $$
DECLARE
  v_owner_id uuid;
  v_tenant_id uuid;
  v_provider_id uuid;

  p1 uuid := '71111111-1111-4111-8111-111111111111';
  p2 uuid := '72222222-2222-4222-8222-222222222222';
  p3 uuid := '73333333-3333-4333-8333-333333333333';

  mt1 uuid := '81111111-1111-4111-8111-111111111111';
  mt2 uuid := '82222222-2222-4222-8222-222222222222';
  mt3 uuid := '83333333-3333-4333-8333-333333333333';
  mt4 uuid := '84444444-4444-4444-8444-444444444444';
  mt5 uuid := '85555555-5555-4555-8555-555555555555';

  t1 uuid := '91111111-1111-4111-8111-111111111111';
  t2 uuid := '92222222-2222-4222-8222-222222222222';
  t3 uuid := '93333333-3333-4333-8333-333333333333';
  t4 uuid := '94444444-4444-4444-8444-444444444444';
  t5 uuid := '95555555-5555-4555-8555-555555555555';

  b1 uuid := 'a1111111-1111-4111-8111-111111111111';
BEGIN
  SELECT id INTO v_owner_id
  FROM auth.users
  WHERE lower(email) = ANY (ARRAY['demo-owner@bentofix.com', 'demo-proprio@bentofix.com'])
  LIMIT 1;

  SELECT id INTO v_tenant_id
  FROM auth.users
  WHERE lower(email) = ANY (ARRAY['demo-tenant@bentofix.com', 'demo-locataire@bentofix.com'])
  LIMIT 1;

  SELECT id INTO v_provider_id
  FROM auth.users
  WHERE lower(email) = ANY (ARRAY['demo-pro@bentofix.com', 'demo-prestataire@bentofix.com'])
  LIMIT 1;

  IF v_owner_id IS NULL OR v_tenant_id IS NULL OR v_provider_id IS NULL THEN
    RAISE NOTICE 'Demo users missing (owner/tenant/provider). Seed skipped.';
    RETURN;
  END IF;

  -- Keep profiles coherent with requested demo roles.
  UPDATE public.profiles
  SET full_name = 'Demo Owner', role = 'proprietaire', role_text = 'owner', subscription_tier = 'pro', updated_at = now()
  WHERE user_id = v_owner_id;

  UPDATE public.profiles
  SET full_name = 'Demo Tenant', role = 'locataire', role_text = 'tenant', subscription_tier = 'pro', updated_at = now()
  WHERE user_id = v_tenant_id;

  UPDATE public.profiles
  SET full_name = 'Demo Provider', role = 'locataire', role_text = 'provider', company_name = 'Atelier Haussmann Services',
      skills = ARRAY['Plomberie', 'Electricite', 'Peinture'], subscription_tier = 'pro', updated_at = now()
  WHERE user_id = v_provider_id;

  -- 1) Properties showcase: 3 luxury apartments in Paris.
  INSERT INTO public.properties (
    id, owner_id, title, address, city, zip_code, country, street,
    formatted_address, description, surface, units, monthly_rent,
    latitude, longitude, images, equipments, occupied_units
  )
  VALUES
    (
      p1,
      v_owner_id,
      'Penthouse Lumiere - Trocadero',
      '12 Avenue Raymond Poincare, 75116 Paris',
      'Paris',
      '75116',
      'France',
      '12 Avenue Raymond Poincare',
      '12 Avenue Raymond Poincare, 75116 Paris, France',
      'Penthouse traversant avec terrasse panoramique, marbre italien, cuisine Bulthaup et vue Tour Eiffel.',
      148,
      3,
      6900,
      48.8708,
      2.2869,
      ARRAY[
        'https://images.unsplash.com/photo-1564013799919-ab600027ffc6?w=1600&q=80',
        'https://images.unsplash.com/photo-1512918728675-ed5a9ecdebfd?w=1600&q=80'
      ]::text[],
      ARRAY['Ascenseur prive', 'Climatisation gainable', 'Cave a vin', 'Conciergerie']::text[],
      2
    ),
    (
      p2,
      v_owner_id,
      'Residence Royale - Saint Germain',
      '7 Rue de Seine, 75006 Paris',
      'Paris',
      '75006',
      'France',
      '7 Rue de Seine',
      '7 Rue de Seine, 75006 Paris, France',
      'Appartement haussmannien renove avec moulures d epoque, parquet point de Hongrie et domotique complete.',
      112,
      2,
      5200,
      48.8555,
      2.3365,
      ARRAY[
        'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?w=1600&q=80',
        'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?w=1600&q=80'
      ]::text[],
      ARRAY['Cheminee decorative', 'Fibre optique', 'Dressing sur mesure', 'Cuisine equipee']::text[],
      1
    ),
    (
      p3,
      v_owner_id,
      'Loft Signature - Le Marais',
      '29 Rue Vieille du Temple, 75004 Paris',
      'Paris',
      '75004',
      'France',
      '29 Rue Vieille du Temple',
      '29 Rue Vieille du Temple, 75004 Paris, France',
      'Loft d architecte sur deux niveaux, verriere atelier, beton cire et mobilier design italien.',
      136,
      2,
      6100,
      48.8573,
      2.3607,
      ARRAY[
        'https://images.unsplash.com/photo-1600047509807-ba8f99d2cdde?w=1600&q=80',
        'https://images.unsplash.com/photo-1600566753376-12c8ab7fb75b?w=1600&q=80'
      ]::text[],
      ARRAY['Verriere', 'Alarme connectee', 'Interphone video', 'Buanderie integree']::text[],
      1
    )
  ON CONFLICT (id) DO UPDATE
  SET
    owner_id = EXCLUDED.owner_id,
    title = EXCLUDED.title,
    address = EXCLUDED.address,
    city = EXCLUDED.city,
    zip_code = EXCLUDED.zip_code,
    country = EXCLUDED.country,
    street = EXCLUDED.street,
    formatted_address = EXCLUDED.formatted_address,
    description = EXCLUDED.description,
    surface = EXCLUDED.surface,
    units = EXCLUDED.units,
    monthly_rent = EXCLUDED.monthly_rent,
    latitude = EXCLUDED.latitude,
    longitude = EXCLUDED.longitude,
    images = EXCLUDED.images,
    equipments = EXCLUDED.equipments,
    occupied_units = EXCLUDED.occupied_units;

  -- 2) Maintenance tickets showcase (5 tickets with photos).
  IF to_regclass('public.maintenance_tickets') IS NOT NULL THEN
    INSERT INTO public.maintenance_tickets (
      id, tenant_id, property_id, title, description, category, status, priority,
      image_url, quote_amount, owner_threshold, created_at, updated_at
    )
    VALUES
      (mt1, v_tenant_id, p1, 'Fuite sous lavabo suite parentale', 'Ecoulement continu depuis 24h, necessite intervention urgente.', 'Plomberie', 'Ouvert', 'Urgente', 'https://images.unsplash.com/photo-1585704032915-c3400ca199e7?w=1200&q=80', 420, 300, now() - interval '14 days', now() - interval '13 days'),
      (mt2, v_tenant_id, p1, 'Prises salon sans tension', 'Le circuit du mur nord disjoncte des qu un appareil est branche.', 'Electricite', 'RDV Fixé', 'Haute', 'https://images.unsplash.com/photo-1621905252507-b35492cc74b4?w=1200&q=80', 310, 300, now() - interval '11 days', now() - interval '10 days'),
      (mt3, v_tenant_id, p2, 'Peinture plafond apres infiltration', 'Trace d humidite visible sur 2m2, besoin reprise complete.', 'Peinture', 'Devis à Valider', 'Normale', 'https://images.unsplash.com/photo-1562259949-e8e7689d7828?w=1200&q=80', 780, 500, now() - interval '8 days', now() - interval '7 days'),
      (mt4, v_tenant_id, p3, 'VMC chambre bruyante la nuit', 'Bruit cyclique au niveau de la bouche d extraction.', 'Autre', 'Terminé', 'Basse', 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=1200&q=80', 190, 250, now() - interval '5 days', now() - interval '2 days'),
      (mt5, v_tenant_id, p2, 'Radiateur salon ne chauffe plus', 'Temperature stable a 17 degres malgre thermostat a 22.', 'Chauffage', 'Ouvert', 'Haute', 'https://images.unsplash.com/photo-1628595351029-c2bf17511435?w=1200&q=80', 260, 250, now() - interval '2 days', now() - interval '1 day')
    ON CONFLICT (id) DO UPDATE
    SET
      tenant_id = EXCLUDED.tenant_id,
      property_id = EXCLUDED.property_id,
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      category = EXCLUDED.category,
      status = EXCLUDED.status,
      priority = EXCLUDED.priority,
      image_url = EXCLUDED.image_url,
      quote_amount = EXCLUDED.quote_amount,
      owner_threshold = EXCLUDED.owner_threshold,
      updated_at = EXCLUDED.updated_at;
  END IF;

  -- 3) Legacy tickets + chat history for demo storytelling.
  IF to_regclass('public.tickets') IS NOT NULL THEN
    INSERT INTO public.tickets (
      id, user_id, owner_id, provider_id, property_id, title, description,
      category, status, is_emergency, photo_url, created_at, updated_at
    )
    VALUES
      (t1, v_tenant_id, v_owner_id, v_provider_id, p1, 'Fuite cuisine ilot central', 'Eau sous l ilot, debit augmente en soiree.', 'plomberie', 'en_cours', true, 'https://images.unsplash.com/photo-1585704032915-c3400ca199e7?w=1200&q=80', now() - interval '13 days', now() - interval '12 days'),
      (t2, v_tenant_id, v_owner_id, v_provider_id, p1, 'Tableau electrique a verifier', 'Micro-coupures sur les luminaires du salon.', 'electricite', 'assigne', false, 'https://images.unsplash.com/photo-1621905252507-b35492cc74b4?w=1200&q=80', now() - interval '10 days', now() - interval '9 days'),
      (t3, v_tenant_id, v_owner_id, v_provider_id, p2, 'Retouches peinture sejour', 'Eclats visibles apres demenagement.', 'peinture', 'validation_required', false, 'https://images.unsplash.com/photo-1562259949-e8e7689d7828?w=1200&q=80', now() - interval '7 days', now() - interval '6 days'),
      (t4, v_tenant_id, v_owner_id, v_provider_id, p3, 'Porte entree grince', 'Bruits metalliques et fermeture moins fluide.', 'serrurerie', 'resolu', false, 'https://images.unsplash.com/photo-1523413651479-597eb2da0ad6?w=1200&q=80', now() - interval '4 days', now() - interval '3 days'),
      (t5, v_tenant_id, v_owner_id, NULL, p2, 'Controle chauffage preventif', 'Verifier pression et purge avant hiver.', 'chauffage', 'ouvert', false, 'https://images.unsplash.com/photo-1628595351029-c2bf17511435?w=1200&q=80', now() - interval '2 days', now() - interval '1 day')
    ON CONFLICT (id) DO UPDATE
    SET
      user_id = EXCLUDED.user_id,
      owner_id = EXCLUDED.owner_id,
      provider_id = EXCLUDED.provider_id,
      property_id = EXCLUDED.property_id,
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      category = EXCLUDED.category,
      status = EXCLUDED.status,
      photo_url = EXCLUDED.photo_url,
      updated_at = EXCLUDED.updated_at;

    IF to_regclass('public.ticket_messages') IS NOT NULL THEN
      INSERT INTO public.ticket_messages (id, ticket_id, sender_id, content, created_at)
      VALUES
        ('b1111111-1111-4111-8111-111111111111', t1, v_tenant_id, 'Bonjour, la fuite reprend chaque soir vers 21h.', now() - interval '11 days 4 hours'),
        ('b1222222-2222-4222-8222-222222222222', t1, v_owner_id, 'Bien recu, j envoie le prestataire cet apres-midi.', now() - interval '11 days 3 hours'),
        ('b1333333-3333-4333-8333-333333333333', t1, v_provider_id, 'J arrive avec le kit de remplacement de siphon.', now() - interval '11 days 2 hours'),
        ('b1444444-4444-4444-8444-444444444444', t2, v_tenant_id, 'Les prises murales du salon sont inactives.', now() - interval '8 days 6 hours'),
        ('b1555555-5555-4555-8555-555555555555', t2, v_provider_id, 'Diagnostic fait: disjoncteur a remplacer.', now() - interval '8 days 4 hours'),
        ('b1666666-6666-4666-8666-666666666666', t3, v_owner_id, 'Merci de valider le devis avant lancement.', now() - interval '6 days 2 hours')
      ON CONFLICT (id) DO UPDATE
      SET
        ticket_id = EXCLUDED.ticket_id,
        sender_id = EXCLUDED.sender_id,
        content = EXCLUDED.content,
        created_at = EXCLUDED.created_at;
    END IF;
  END IF;

  -- 4) Booking + 6 months of rent transactions for charts.
  IF to_regclass('public.bookings') IS NOT NULL THEN
    INSERT INTO public.bookings (
      id, property_id, tenant_user_id, owner_id,
      start_date, end_date, status, monthly_rent, deposit_amount, notes
    )
    VALUES (
      b1,
      p1,
      v_tenant_id,
      v_owner_id,
      date_trunc('month', current_date - interval '6 months')::date,
      (date_trunc('month', current_date) + interval '12 months' - interval '1 day')::date,
      'confirmed',
      6900,
      6900,
      'Bail demo premium - Penthouse Lumiere'
    )
    ON CONFLICT (id) DO UPDATE
    SET
      property_id = EXCLUDED.property_id,
      tenant_user_id = EXCLUDED.tenant_user_id,
      owner_id = EXCLUDED.owner_id,
      start_date = EXCLUDED.start_date,
      end_date = EXCLUDED.end_date,
      status = EXCLUDED.status,
      monthly_rent = EXCLUDED.monthly_rent,
      deposit_amount = EXCLUDED.deposit_amount,
      notes = EXCLUDED.notes,
      updated_at = now();

    IF to_regclass('public.transactions') IS NOT NULL THEN
      DELETE FROM public.transactions tr
      WHERE tr.booking_id = b1
        AND tr.type = 'loyer'
        AND tr.due_date >= (date_trunc('month', current_date) - interval '5 months')::date
        AND tr.due_date < (date_trunc('month', current_date) + interval '1 month')::date;

      INSERT INTO public.transactions (
        booking_id, type, amount, status, due_date, paid_at, created_at, updated_at
      )
      SELECT
        b1,
        'loyer',
        6900,
        'paid',
        (date_trunc('month', current_date) - make_interval(months => m))::date,
        (date_trunc('month', current_date) - make_interval(months => m) + interval '3 days'),
        (date_trunc('month', current_date) - make_interval(months => m) + interval '1 day'),
        (date_trunc('month', current_date) - make_interval(months => m) + interval '3 days')
      FROM generate_series(0, 5) AS m;
    END IF;
  END IF;

  -- 5) Notifications pre-filled for each role.
  IF to_regclass('public.notifications') IS NOT NULL THEN
    INSERT INTO public.notifications (id, user_id, title, message, type, status, is_read, link, property_id, created_at)
    VALUES
      ('d1111111-1111-4111-8111-111111111111', v_tenant_id, 'Loyer recu', 'Votre loyer de ce mois a ete enregistre avec succes.', 'billing', 'info', false, '/tenant/dossier', p1, now() - interval '2 days'),
      ('d1222222-2222-4222-8222-222222222222', v_tenant_id, 'Intervention planifiee', 'Le prestataire passera demain entre 14h et 16h.', 'ticket', 'pending', false, '/tickets', p1, now() - interval '1 day'),
      ('d1333333-3333-4333-8333-333333333333', v_owner_id, 'Nouveau ticket urgent', 'Une fuite a ete signalee sur le Penthouse Lumiere.', 'ticket', 'alert', false, '/owner/documents', p1, now() - interval '2 days'),
      ('d1444444-4444-4444-8444-444444444444', v_owner_id, 'Paiement locataire confirme', 'Le paiement du locataire Demo Tenant est valide.', 'billing', 'success', true, '/owner/revenus', p1, now() - interval '12 hours'),
      ('d1555555-5555-4555-8555-555555555555', v_provider_id, 'Nouvelle mission', 'Ticket plomberie assigne sur Avenue Raymond Poincare.', 'mission', 'pending', false, '/provider', p1, now() - interval '18 hours'),
      ('d1666666-6666-4666-8666-666666666666', v_provider_id, 'Evaluation client 5/5', 'Excellent travail, merci pour la rapidite.', 'rating', 'success', true, '/provider/finance', p2, now() - interval '6 hours')
    ON CONFLICT (id) DO UPDATE
    SET
      user_id = EXCLUDED.user_id,
      title = EXCLUDED.title,
      message = EXCLUDED.message,
      type = EXCLUDED.type,
      status = EXCLUDED.status,
      is_read = EXCLUDED.is_read,
      link = EXCLUDED.link,
      property_id = EXCLUDED.property_id,
      created_at = EXCLUDED.created_at;
  END IF;

  RAISE NOTICE 'Paris demo showcase seeded (properties: %, %, %).', p1, p2, p3;
END $$;
