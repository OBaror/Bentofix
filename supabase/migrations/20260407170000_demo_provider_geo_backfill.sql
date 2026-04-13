DO $$
DECLARE
  provider_row RECORD;
BEGIN
  ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS provider_hq_address text,
    ADD COLUMN IF NOT EXISTS provider_hq_latitude double precision,
    ADD COLUMN IF NOT EXISTS provider_hq_longitude double precision,
    ADD COLUMN IF NOT EXISTS provider_service_radius_km integer;

  FOR provider_row IN
    SELECT p.id, lower(u.email) AS email
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.user_id
    WHERE p.role_text = 'provider'
      AND lower(u.email) = ANY (
        ARRAY[
          'demo-pro@bentofix.com',
          'demo-prestataire@bentofix.com',
          'test.plombier.premium@example.com',
          'test.plombier.eco@example.com',
          'test.plombier.urgence@example.com',
          'test.electricien.premium@example.com',
          'test.electricien.eco@example.com',
          'test.electricien.smart@example.com',
          'test.serrurier.rapide@example.com',
          'test.serrurier.premium@example.com',
          'test.chauffagiste.eco@example.com',
          'test.chauffagiste.expert@example.com',
          'test.peintre.precision@example.com',
          'test.autre.multi@example.com'
        ]
      )
  LOOP
    UPDATE public.profiles
    SET
      provider_hq_address = CASE provider_row.email
        WHEN 'demo-pro@bentofix.com' THEN '18 Rue Cler, 75007 Paris, France'
        WHEN 'demo-prestataire@bentofix.com' THEN '18 Rue Cler, 75007 Paris, France'
        WHEN 'test.plombier.premium@example.com' THEN '21 Rue de Miromesnil, 75008 Paris, France'
        WHEN 'test.plombier.eco@example.com' THEN '10 Rue Oberkampf, 75011 Paris, France'
        WHEN 'test.plombier.urgence@example.com' THEN '33 Avenue Daumesnil, 75012 Paris, France'
        WHEN 'test.electricien.premium@example.com' THEN '8 Rue de la Paix, 75002 Paris, France'
        WHEN 'test.electricien.eco@example.com' THEN '52 Rue des Batignolles, 75017 Paris, France'
        WHEN 'test.electricien.smart@example.com' THEN '16 Rue Montorgueil, 75001 Paris, France'
        WHEN 'test.serrurier.rapide@example.com' THEN '74 Boulevard Voltaire, 75011 Paris, France'
        WHEN 'test.serrurier.premium@example.com' THEN '5 Rue du Bac, 75007 Paris, France'
        WHEN 'test.chauffagiste.eco@example.com' THEN '41 Rue Lecourbe, 75015 Paris, France'
        WHEN 'test.chauffagiste.expert@example.com' THEN '12 Avenue de Clichy, 75018 Paris, France'
        WHEN 'test.peintre.precision@example.com' THEN '27 Rue de Charonne, 75011 Paris, France'
        WHEN 'test.autre.multi@example.com' THEN '9 Rue des Archives, 75004 Paris, France'
        ELSE provider_hq_address
      END,
      provider_hq_latitude = CASE provider_row.email
        WHEN 'demo-pro@bentofix.com' THEN 48.8559
        WHEN 'demo-prestataire@bentofix.com' THEN 48.8559
        WHEN 'test.plombier.premium@example.com' THEN 48.8732
        WHEN 'test.plombier.eco@example.com' THEN 48.8644
        WHEN 'test.plombier.urgence@example.com' THEN 48.8478
        WHEN 'test.electricien.premium@example.com' THEN 48.8686
        WHEN 'test.electricien.eco@example.com' THEN 48.8827
        WHEN 'test.electricien.smart@example.com' THEN 48.8637
        WHEN 'test.serrurier.rapide@example.com' THEN 48.8586
        WHEN 'test.serrurier.premium@example.com' THEN 48.8566
        WHEN 'test.chauffagiste.eco@example.com' THEN 48.8428
        WHEN 'test.chauffagiste.expert@example.com' THEN 48.8831
        WHEN 'test.peintre.precision@example.com' THEN 48.8534
        WHEN 'test.autre.multi@example.com' THEN 48.8592
        ELSE provider_hq_latitude
      END,
      provider_hq_longitude = CASE provider_row.email
        WHEN 'demo-pro@bentofix.com' THEN 2.3044
        WHEN 'demo-prestataire@bentofix.com' THEN 2.3044
        WHEN 'test.plombier.premium@example.com' THEN 2.3161
        WHEN 'test.plombier.eco@example.com' THEN 2.3808
        WHEN 'test.plombier.urgence@example.com' THEN 2.3811
        WHEN 'test.electricien.premium@example.com' THEN 2.3319
        WHEN 'test.electricien.eco@example.com' THEN 2.3191
        WHEN 'test.electricien.smart@example.com' THEN 2.3470
        WHEN 'test.serrurier.rapide@example.com' THEN 2.3702
        WHEN 'test.serrurier.premium@example.com' THEN 2.3242
        WHEN 'test.chauffagiste.eco@example.com' THEN 2.3030
        WHEN 'test.chauffagiste.expert@example.com' THEN 2.3284
        WHEN 'test.peintre.precision@example.com' THEN 2.3730
        WHEN 'test.autre.multi@example.com' THEN 2.3583
        ELSE provider_hq_longitude
      END,
      provider_service_radius_km = COALESCE(provider_service_radius_km, 30)
    WHERE id = provider_row.id
      AND (provider_hq_latitude IS NULL OR provider_hq_longitude IS NULL OR provider_hq_address IS NULL OR provider_hq_address = '');
  END LOOP;

  IF to_regclass('public.provider_services') IS NOT NULL THEN
    INSERT INTO public.provider_services (provider_id, service_label, category, price, is_standard)
    SELECT p.id, 'Intervention standard', 'autre', 90, TRUE
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.user_id
    WHERE p.role_text = 'provider'
      AND lower(u.email) = ANY (ARRAY['demo-pro@bentofix.com', 'demo-prestataire@bentofix.com'])
    ON CONFLICT (provider_id, service_label, is_standard)
    DO UPDATE SET
      category = EXCLUDED.category,
      price = EXCLUDED.price;
  END IF;
END $$;