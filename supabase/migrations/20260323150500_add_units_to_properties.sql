-- Migration: Ajouter colonne units à properties
-- Date: 20260323

ALTER TABLE public.properties
ADD COLUMN IF NOT EXISTS units INTEGER DEFAULT 1;
