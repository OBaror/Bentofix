-- Migration: Ajouter colonne invite_code à properties
-- Date: 20260323

ALTER TABLE public.properties
ADD COLUMN IF NOT EXISTS invite_code VARCHAR(6) UNIQUE;
