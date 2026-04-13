-- Migration: Normalize ticket_status enum from (urgent, en_cours, resolu) to (ouvert, assigne, en_cours, resolu)
-- Date: Mars 22, 2026

-- Step 1: Create new enum type with 4 values
DO $$
BEGIN
  -- Create the new enum type
  CREATE TYPE public.ticket_status_v2 AS ENUM ('ouvert', 'assigne', 'en_cours', 'resolu');
EXCEPTION WHEN duplicate_object THEN
  NULL;
END
$$;

-- Step 2: Migrate data from old enum to new enum
DO $$
BEGIN
  -- Keep legacy enum values unchanged here. The mapping to the new enum is
  -- handled safely in the ALTER TABLE ... USING clause below.
  NULL;
END
$$;

-- Step 3: Alter column type to use new enum
ALTER TABLE public.tickets
  ALTER COLUMN status DROP DEFAULT;

ALTER TABLE public.tickets
  ALTER COLUMN status TYPE public.ticket_status_v2
  USING CASE
    WHEN status::text = 'urgent' THEN 'ouvert'::public.ticket_status_v2
    WHEN status::text = 'assigne' THEN 'assigne'::public.ticket_status_v2
    WHEN status::text = 'en_cours' THEN 'en_cours'::public.ticket_status_v2
    WHEN status::text = 'resolu' THEN 'resolu'::public.ticket_status_v2
    ELSE 'ouvert'::public.ticket_status_v2
  END;

-- Step 4: Update default value
ALTER TABLE public.tickets
  ALTER COLUMN status SET DEFAULT 'ouvert'::public.ticket_status_v2;

-- Step 5: Drop old enum (after migrating data)
DO $$
BEGIN
  DROP TYPE IF EXISTS public.ticket_status CASCADE;
EXCEPTION WHEN others THEN
  NULL;
END
$$;

-- Step 6: Rename new enum to original name
ALTER TYPE public.ticket_status_v2 RENAME TO ticket_status;

-- Verify migration
-- SELECT DISTINCT status FROM public.tickets;
-- SELECT enum_range(NULL::public.ticket_status);
