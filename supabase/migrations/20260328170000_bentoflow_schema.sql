-- Migration: Bento-Flow Intelligent Automation Schema
-- Date: Mars 28, 2026
-- Objective: Canonical status names, responsibility engine, ticket history trigger

-- ============================================================================
-- PART 1: EXTEND ticket_status ENUM (Bento-Flow canonical names)
-- ============================================================================

DO $$ BEGIN
  ALTER TYPE public.ticket_status ADD VALUE 'reported';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TYPE public.ticket_status ADD VALUE 'rdv_proposed';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TYPE public.ticket_status ADD VALUE 'validation_required';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TYPE public.ticket_status ADD VALUE 'in_progress';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ============================================================================
-- PART 2: EXTEND ticket_category ENUM (required for assignResponsibility logic)
-- ============================================================================

DO $$ BEGIN
  ALTER TYPE public.ticket_category ADD VALUE 'entretien_courant';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TYPE public.ticket_category ADD VALUE 'ampoules';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TYPE public.ticket_category ADD VALUE 'joints';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TYPE public.ticket_category ADD VALUE 'nettoyage';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TYPE public.ticket_category ADD VALUE 'gros_oeuvre';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TYPE public.ticket_category ADD VALUE 'chauffe_eau';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TYPE public.ticket_category ADD VALUE 'toiture';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TYPE public.ticket_category ADD VALUE 'vetuste';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ============================================================================
-- PART 3: ADD responsibility COLUMN TO tickets
-- ============================================================================

ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS responsibility TEXT
    CHECK (responsibility IS NULL OR responsibility IN ('Owner', 'Tenant'));

-- ============================================================================
-- PART 4: assign_responsibility() — Decision Engine (pure function, IMMUTABLE)
-- Locataire charges:  entretien_courant, ampoules, joints, nettoyage
-- Propriétaire charges: everything else (gros_oeuvre, chauffe_eau, toiture,
--   vetuste, plomberie, electricite, serrurerie, peinture, chauffage, autre)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.assign_responsibility(p_category TEXT)
RETURNS TEXT AS $$
BEGIN
  IF p_category IN ('entretien_courant', 'ampoules', 'joints', 'nettoyage') THEN
    RETURN 'Tenant';
  ELSE
    RETURN 'Owner';
  END IF;
END;
$$ LANGUAGE plpgsql IMMUTABLE SET search_path = public;

-- ============================================================================
-- PART 5: BEFORE INSERT trigger — auto-assign responsibility + default status
-- ============================================================================

CREATE OR REPLACE FUNCTION public.auto_set_responsibility()
RETURNS TRIGGER AS $$
BEGIN
  -- Auto-compute responsibility if not explicitly provided
  IF NEW.responsibility IS NULL AND NEW.category IS NOT NULL THEN
    NEW.responsibility := public.assign_responsibility(NEW.category::TEXT);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS set_responsibility_on_insert ON public.tickets;
CREATE TRIGGER set_responsibility_on_insert
  BEFORE INSERT ON public.tickets
  FOR EACH ROW
  EXECUTE FUNCTION public.auto_set_responsibility();

-- ============================================================================
-- PART 6: UPDATE record_ticket_status_change() — always uses 'System' as actor
-- Overrides the trigger function created in migration 20260328150000
-- ============================================================================

CREATE OR REPLACE FUNCTION public.record_ticket_status_change()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.ticket_history (
      ticket_id,
      previous_status,
      new_status,
      changed_by,
      changed_at
    ) VALUES (
      NEW.id,
      OLD.status::text,
      NEW.status::text,
      'System',
      now()
    );
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- ============================================================================
-- PART 7: AFTER INSERT — notify owner when responsibility = 'Owner'
-- ============================================================================

CREATE OR REPLACE FUNCTION public.notify_owner_on_owner_ticket()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.responsibility = 'Owner' AND NEW.owner_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      user_id,
      title,
      message,
      type,
      property_id,
      link
    ) VALUES (
      NEW.owner_id,
      'Incident à votre charge',
      'Votre locataire a signalé un incident relevant de votre responsabilité : ' || NEW.title,
      'ticket_owner_responsibility',
      NEW.property_id,
      '/dashboard'
    );
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS notify_owner_on_ticket_insert ON public.tickets;
CREATE TRIGGER notify_owner_on_ticket_insert
  AFTER INSERT ON public.tickets
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_owner_on_owner_ticket();

-- ============================================================================
-- PART 8: RPC — owner_accept_quote (validation_required → in_progress)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.owner_accept_quote(p_ticket_id UUID)
RETURNS JSON AS $$
DECLARE
  v_ticket RECORD;
BEGIN
  SELECT * INTO v_ticket FROM public.tickets WHERE id = p_ticket_id;

  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'error', 'Ticket non trouvé');
  END IF;

  IF v_ticket.status::text != 'validation_required' THEN
    RETURN json_build_object('ok', false, 'error', 'Le ticket n''est pas en attente de validation');
  END IF;

  IF v_ticket.owner_id != auth.uid() THEN
    RETURN json_build_object('ok', false, 'error', 'Accès non autorisé');
  END IF;

  UPDATE public.tickets
  SET status = 'in_progress'::public.ticket_status,
      updated_at = now()
  WHERE id = p_ticket_id;

  RETURN json_build_object('ok', true);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ============================================================================
-- PART 9: RPC — owner_reject_quote (validation_required → rdv_proposed)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.owner_reject_quote(
  p_ticket_id UUID,
  p_reason    TEXT DEFAULT NULL
)
RETURNS JSON AS $$
DECLARE
  v_ticket RECORD;
BEGIN
  SELECT * INTO v_ticket FROM public.tickets WHERE id = p_ticket_id;

  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'error', 'Ticket non trouvé');
  END IF;

  IF v_ticket.status::text != 'validation_required' THEN
    RETURN json_build_object('ok', false, 'error', 'Le ticket n''est pas en attente de validation');
  END IF;

  IF v_ticket.owner_id != auth.uid() THEN
    RETURN json_build_object('ok', false, 'error', 'Accès non autorisé');
  END IF;

  UPDATE public.tickets
  SET status = 'rdv_proposed'::public.ticket_status,
      updated_at = now()
  WHERE id = p_ticket_id;

  -- Log rejection reason in history (with owner_id as actor, overriding 'System')
  IF p_reason IS NOT NULL THEN
    INSERT INTO public.ticket_history (ticket_id, previous_status, new_status, changed_by, reason)
    VALUES (p_ticket_id, 'validation_required', 'rdv_proposed', auth.uid()::text, p_reason);
  END IF;

  RETURN json_build_object('ok', true);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ============================================================================
-- PART 10: Backfill responsibility for existing tickets
-- ============================================================================

UPDATE public.tickets
SET responsibility = public.assign_responsibility(category::TEXT)
WHERE responsibility IS NULL
  AND category IS NOT NULL;
