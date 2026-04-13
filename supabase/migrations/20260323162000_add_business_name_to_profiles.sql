-- Migration: add business_name for provider onboarding
-- Date: 2026-03-23

ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS business_name TEXT;
