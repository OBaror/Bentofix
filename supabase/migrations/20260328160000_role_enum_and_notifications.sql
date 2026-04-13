-- Migration: Add Provider Role & Standardize Role Enums
-- Date: Mars 28, 2026

-- ============================================================================
-- PART 1: EXTEND APP_ROLE ENUM TO INCLUDE PROVIDER
-- ============================================================================

DO $$
BEGIN
  -- Check if provider is not already in enum before adding
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum 
    WHERE enumtypid = 'public.app_role'::regtype 
    AND enumlabel = 'provider'
  ) THEN
    ALTER TYPE public.app_role ADD VALUE 'provider';
  END IF;
EXCEPTION WHEN others THEN
  NULL;
END $$;

-- ============================================================================
-- PART 2: UPDATE PROFILE AND ROLE_TEXT COLUMNS
-- ============================================================================

-- Ensure profiles has role_text column for extended roles
DO $$
BEGIN
  -- Add role_text if it doesn't exist (stores 'locataire', 'proprietaire', 'provider', 'admin', 'super_admin')
  ALTER TABLE public.profiles ADD COLUMN role_text TEXT;
EXCEPTION WHEN duplicate_column THEN
  NULL;
END $$;

-- Create admin role type if needed
DO $$
BEGIN
  CREATE TYPE public.role_text_enum AS ENUM ('locataire', 'proprietaire', 'provider', 'admin', 'super_admin');
  -- Attempt to update the column type
  ALTER TABLE public.profiles ALTER COLUMN role_text TYPE public.role_text_enum USING role_text::public.role_text_enum;
EXCEPTION WHEN duplicate_object THEN
  -- role_text_enum might already exist, that's ok
  NULL;
EXCEPTION WHEN invalid_text_representation THEN
  -- Keep as text if conversion fails (null values or other data)
  NULL;
END $$;

-- ============================================================================
-- PART 3: MIGRATION HELPERS FOR PROVIDER ROLE SYNC
-- ============================================================================

-- Function to sync provider to correct role
CREATE OR REPLACE FUNCTION public.set_provider_role(p_user_id UUID)
RETURNS void AS $$
BEGIN
  UPDATE public.profiles
  SET role = 'provider'::public.app_role,
      role_text = 'provider'
  WHERE user_id = p_user_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Function to ensure provider metadata sync at login
CREATE OR REPLACE FUNCTION public.sync_provider_metadata_on_auth()
RETURNS TRIGGER AS $$
BEGIN
  -- If user has provider role in metadata, ensure profile is synced
  IF (NEW.raw_user_meta_data->>'role' = 'provider' OR NEW.raw_user_meta_data->>'roles' LIKE '%provider%') THEN
    UPDATE public.profiles
    SET role = 'provider'::public.app_role,
        role_text = 'provider'
    WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Attach trigger to auth.users for metadata sync
DROP TRIGGER IF EXISTS sync_provider_role_on_auth_update ON auth.users;
CREATE TRIGGER sync_provider_role_on_auth_update 
AFTER UPDATE ON auth.users 
FOR EACH ROW 
EXECUTE FUNCTION public.sync_provider_metadata_on_auth();

-- ============================================================================
-- PART 4: ADD BUDGET LIMITS & APPROVAL WORKFLOW FOR OWNER
-- ============================================================================

-- Create budget_approvals table for tracking owner decisions
CREATE TABLE IF NOT EXISTS public.budget_approvals (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  quote_id UUID NOT NULL,
  requested_amount NUMERIC NOT NULL,
  approved_amount NUMERIC,
  approval_status TEXT CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  approval_reason TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  approved_at TIMESTAMP WITH TIME ZONE,
  expires_at TIMESTAMP WITH TIME ZONE
);

ALTER TABLE public.budget_approvals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners can view their budget approvals" ON public.budget_approvals 
FOR SELECT USING (owner_id = auth.uid());

CREATE POLICY "Owners can update their budget approvals" ON public.budget_approvals 
FOR UPDATE USING (owner_id = auth.uid())
WITH CHECK (owner_id = auth.uid());

-- ============================================================================
-- PART 5: NOTIFICATION TRIGGERS FOR LIFECYCLE EVENTS
-- ============================================================================

-- Trigger: Notify tenant when ticket status changes to "validation_requise"
CREATE OR REPLACE FUNCTION public.notify_tenant_on_validation_required()
RETURNS TRIGGER AS $$
DECLARE
  v_tenant_id UUID;
  v_property_title TEXT;
BEGIN
  -- Only on status change to validation_requise
  IF NEW.status::text = 'validation_requise' AND OLD.status IS DISTINCT FROM NEW.status THEN
    v_tenant_id := NEW.user_id;
    SELECT title INTO v_property_title FROM public.properties WHERE id = NEW.property_id LIMIT 1;

    INSERT INTO public.notifications (
      user_id,
      title,
      message,
      type,
      link,
      created_at
    ) VALUES (
      v_tenant_id,
      'Demande de Réparation en Attente',
      'Votre demande de réparation pour ' || COALESCE(v_property_title, 'votre bien') || 
      ' a été transmise au propriétaire pour validation du budget. Vous serez prévenu dès qu''il aura accepté.',
      'repair_request',
      '/tickets/' || NEW.id,
      now()
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS notify_tenant_validation_required ON public.tickets;
CREATE TRIGGER notify_tenant_validation_required 
AFTER UPDATE ON public.tickets 
FOR EACH ROW 
EXECUTE FUNCTION public.notify_tenant_on_validation_required();

-- Trigger: Notify owner when they need to validate budget
CREATE OR REPLACE FUNCTION public.notify_owner_on_validation_required()
RETURNS TRIGGER AS $$
DECLARE
  v_owner_id UUID;
  v_tenant_name TEXT;
  v_property_title TEXT;
BEGIN
  -- Only on status change to validation_requise
  IF NEW.status::text = 'validation_requise' AND OLD.status IS DISTINCT FROM NEW.status THEN
    -- Find property owner
    SELECT p.owner_id INTO v_owner_id FROM public.properties p WHERE p.id = NEW.property_id LIMIT 1;
    
    IF v_owner_id IS NOT NULL THEN
      SELECT full_name INTO v_tenant_name FROM public.profiles WHERE user_id = NEW.user_id LIMIT 1;
      SELECT title INTO v_property_title FROM public.properties WHERE id = NEW.property_id LIMIT 1;

      INSERT INTO public.notifications (
        user_id,
        title,
        message,
        type,
        link,
        created_at
      ) VALUES (
        v_owner_id,
        'Validation de Budget Requise',
        COALESCE(v_tenant_name, 'Un locataire') || ' a signalé un problème sur ' || 
        COALESCE(v_property_title, 'votre bien') || '. Le propriétaire doit valider le budget avant de procéder.',
        'budget_validation',
        '/owner/tickets/' || NEW.id,
        now()
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS notify_owner_validation_required ON public.tickets;
CREATE TRIGGER notify_owner_validation_required 
AFTER UPDATE ON public.tickets 
FOR EACH ROW 
EXECUTE FUNCTION public.notify_owner_on_validation_required();

-- Trigger: Notify provider when assigned to ticket
CREATE OR REPLACE FUNCTION public.notify_provider_on_assignment()
RETURNS TRIGGER AS $$
DECLARE
  v_provider_id UUID;
  v_provider_email TEXT;
  v_ticket_title TEXT;
BEGIN
  -- Only when provider_id is newly assigned
  IF NEW.provider_id IS NOT NULL AND OLD.provider_id IS DISTINCT FROM NEW.provider_id THEN
    v_provider_id := NEW.provider_id;
    v_ticket_title := NEW.title;

    INSERT INTO public.notifications (
      user_id,
      title,
      message,
      type,
      link,
      created_at,
      status
    ) VALUES (
      v_provider_id,
      'Nouveau Ticket Assigné',
      'Vous avez été assigné au ticket: ' || v_ticket_title,
      'ticket_assignment',
      '/provider/tickets/' || NEW.id,
      now(),
      'unread'
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS notify_provider_on_assignment ON public.tickets;
CREATE TRIGGER notify_provider_on_assignment 
AFTER UPDATE ON public.tickets 
FOR EACH ROW 
EXECUTE FUNCTION public.notify_provider_on_assignment();

-- ============================================================================
-- PART 6: FINANCIAL TRACKING - LINK QUOTES TO BILLING PARTY
-- ============================================================================

-- Ensure quotes table tracks billing_party for clear financial trail
DO $$
BEGIN
  ALTER TABLE public.quotes ADD COLUMN billing_party TEXT;
EXCEPTION WHEN duplicate_column THEN
  NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.quotes ADD COLUMN requires_owner_approval BOOLEAN DEFAULT false;
EXCEPTION WHEN duplicate_column THEN
  NULL;
END $$;

-- ============================================================================
-- PART 7: CREATE CONVENIENCE RPC FOR TENANT & OWNER WORKFLOWS
-- ============================================================================

-- RPC: Tenant opens ticket (simplified entry point)
CREATE OR REPLACE FUNCTION public.tenant_create_and_open_ticket(
  p_title TEXT,
  p_description TEXT,
  p_category TEXT,
  p_property_id UUID,
  p_is_emergency BOOLEAN DEFAULT false,
  p_photo_url TEXT DEFAULT NULL
)
RETURNS JSON AS $$
DECLARE
  v_tenant_id UUID;
  v_ticket_id UUID;
  v_owner_id UUID;
BEGIN
  v_tenant_id := auth.uid();

  -- Get property owner
  SELECT owner_id INTO v_owner_id FROM public.properties 
  WHERE id = p_property_id LIMIT 1;

  -- Create ticket with 'ouvert' status
  INSERT INTO public.tickets (
    user_id, owner_id, title, description, category, 
    status, is_emergency, property_id, photo_url
  ) VALUES (
    v_tenant_id,
    v_owner_id,
    p_title,
    p_description,
    p_category::public.ticket_category,
    'ouvert'::public.ticket_status,
    p_is_emergency,
    p_property_id,
    p_photo_url
  )
  RETURNING id INTO v_ticket_id;

  -- Record in history
  INSERT INTO public.ticket_history (
    ticket_id, previous_status, new_status, changed_by, reason
  ) VALUES (
    v_ticket_id, NULL, 'ouvert', v_tenant_id::text, 'Ticket créé par locataire'
  );

  -- Notify owner
  INSERT INTO public.notifications (
    user_id, title, message, type, link, created_at
  ) VALUES (
    v_owner_id,
    'Nouveau Ticket Signalé',
    'Un locataire a signalé un problème: ' || p_title,
    'new_ticket',
    '/owner/tickets/' || v_ticket_id,
    now()
  );

  RETURN json_build_object(
    'success', true,
    'ticket_id', v_ticket_id,
    'status', 'ouvert',
    'can_search_providers', true
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- RPC: Owner approves payment/budget
CREATE OR REPLACE FUNCTION public.owner_approve_budget(
  p_ticket_id UUID,
  p_approved BOOLEAN,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSON AS $$
DECLARE
  v_owner_id UUID;
  v_billing_party TEXT;
BEGIN
  v_owner_id := auth.uid();

  -- Verify user is owner of this ticket
  IF NOT EXISTS (
    SELECT 1 FROM public.tickets t
    LEFT JOIN public.properties p ON t.property_id = p.id
    WHERE t.id = p_ticket_id AND (t.owner_id = v_owner_id OR p.owner_id = v_owner_id)
  ) THEN
    RETURN json_build_object('success', false, 'error', 'Unauthorized');
  END IF;

  -- Transition ticket
  RETURN public.auto_transition_on_owner_validation(
    p_ticket_id,
    v_owner_id,
    p_approved
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ============================================================================
-- VERIFICATION
-- ============================================================================

-- SELECT COUNT(*) FROM public.ticket_history LIMIT 1;
-- SELECT COUNT(*) FROM public.budget_approvals LIMIT 1;
-- SELECT proname FROM pg_proc WHERE proname LIKE '%tenant_create%' OR proname LIKE '%owner_approve%';
