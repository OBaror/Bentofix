-- BentoFix test dataset for 10 providers + services
-- Prerequisite: create these auth users first with password BentoFix2026!
-- This script updates existing profile rows for matching emails and inserts provider services.

WITH provider_seed(email, first_name, last_name, job_category, base_rate, bento_score, bio, avatar_url) AS (
  VALUES
    ('test.plombier.premium@example.com',  'Nassim', 'Belaid', 'plombier',     140, 94, 'Plombier premium, finitions haut de gamme et interventions complexes.', 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=600&q=80'),
    ('test.plombier.eco@example.com',      'Yacine', 'Mekki',  'plombier',      58,  76, 'Plombier economique pour depannages courants et petits budgets.',       'https://images.unsplash.com/photo-1542206395-9feb3edaa68d?w=600&q=80'),
    ('test.plombier.urgence@example.com',  'Riad',   'Zerrouk','plombier',      95,  88, 'Specialiste des urgences 24/7: fuite, debouchage, chauffe-eau.',          'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=600&q=80'),
    ('test.electricien.premium@example.com','Sofiane','Amrani','electricien',   130, 92, 'Electricien premium, renovation complete et mise en securite.',            'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=600&q=80'),
    ('test.electricien.eco@example.com',   'Hakim',  'Touati', 'electricien',    65,  69, 'Electricien fiable pour installations simples et depannages rapides.',      'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=600&q=80'),
    ('test.electricien.smart@example.com', 'Mehdi',  'Kaci',   'electricien',    90,  83, 'Domotique, tableaux, prises techniques et optimisation energetique.',       'https://images.unsplash.com/photo-1504257432389-52343af06ae3?w=600&q=80'),
    ('test.serrurier.rapide@example.com',  'Ilyes',  'Boudiaf','serrurier',      85,  80, 'Serrurier rapide: ouverture de portes, cylindres, serrures securisees.',    'https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?w=600&q=80'),
    ('test.serrurier.premium@example.com', 'Karim',  'Bensalem','serrurier',    120, 90, 'Serrurier premium, blindage et securisation avancee.',                      'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=600&q=80'),
    ('test.chauffagiste.eco@example.com',  'Nadir',  'Mansouri','chauffagiste', 78,  74, 'Chauffagiste economique, entretien chaudiere et radiateurs.',               'https://images.unsplash.com/photo-1504593811423-6dd665756598?w=600&q=80'),
    ('test.chauffagiste.expert@example.com','Farid', 'Guerfi', 'chauffagiste',  115, 89, 'Expert chauffage: diagnostics thermiques et regulation avancee.',           'https://images.unsplash.com/photo-1506277886164-e25aa3f4ef7f?w=600&q=80')
), users_map AS (
  SELECT u.id AS user_id, lower(u.email) AS email
  FROM auth.users u
  JOIN provider_seed s ON lower(u.email) = s.email
), updated_profiles AS (
  UPDATE public.profiles p
  SET
    first_name = s.first_name,
    last_name = s.last_name,
    full_name = s.first_name || ' ' || s.last_name,
    job_category = s.job_category::public.provider_job_category,
    base_rate = s.base_rate,
    bento_score = s.bento_score,
    bio = s.bio,
    avatar_url = s.avatar_url,
    role = 'locataire',
    role_text = 'provider',
    updated_at = NOW()
  FROM users_map um
  JOIN provider_seed s ON s.email = um.email
  WHERE p.user_id = um.user_id
  RETURNING p.id, p.user_id, p.job_category
)
INSERT INTO public.provider_services (provider_id, service_label, category, price, is_standard)
SELECT up.id, x.service_label, x.category, x.price, x.is_standard
FROM updated_profiles up
CROSS JOIN LATERAL (
  SELECT *
  FROM (
    VALUES
      ('Intervention standard', initcap(up.job_category::text), up.job_category::text,
        CASE up.job_category
          WHEN 'plombier' THEN 70
          WHEN 'electricien' THEN 75
          WHEN 'serrurier' THEN 85
          WHEN 'chauffagiste' THEN 80
          ELSE 65
        END,
        TRUE
      ),
      ('Depannage express', initcap(up.job_category::text), up.job_category::text,
        CASE up.job_category
          WHEN 'plombier' THEN 95
          WHEN 'electricien' THEN 110
          WHEN 'serrurier' THEN 120
          WHEN 'chauffagiste' THEN 100
          ELSE 85
        END,
        TRUE
      ),
      ('Installation / remplacement', initcap(up.job_category::text), up.job_category::text,
        CASE up.job_category
          WHEN 'plombier' THEN 140
          WHEN 'electricien' THEN 160
          WHEN 'serrurier' THEN 180
          WHEN 'chauffagiste' THEN 170
          ELSE 120
        END,
        TRUE
      ),
      ('Projet specifique', initcap(up.job_category::text), up.job_category::text, NULL, FALSE)
  ) AS t(service_label, _label, category, price, is_standard)
) AS x
ON CONFLICT (provider_id, service_label, is_standard)
DO UPDATE SET
  category = EXCLUDED.category,
  price = EXCLUDED.price,
  updated_at = NOW();
