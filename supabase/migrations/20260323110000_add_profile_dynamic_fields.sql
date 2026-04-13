-- Add dynamic profile fields for ProfilePage
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS bio text,
  ADD COLUMN IF NOT EXISTS avatar_url text,
  ADD COLUMN IF NOT EXISTS company_name text,
  ADD COLUMN IF NOT EXISTS skills text[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS bento_score integer DEFAULT 72;

-- Keep score in [0, 100]
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_bento_score_range'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_bento_score_range
      CHECK (bento_score >= 0 AND bento_score <= 100);
  END IF;
END $$;

-- Normalize existing rows
UPDATE public.profiles
SET
  skills = COALESCE(skills, '{}'),
  bento_score = COALESCE(bento_score, 72);
