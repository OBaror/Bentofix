-- Migration: Complete Ticket Lifecycle Automation & Financial Flow Management
-- Date: Mars 28, 2026
-- Objective: Implement gatekeeper, automatic status transitions, and budget validation workflow

-- ============================================================================
-- PART 1: ADD NEW COLUMNS TO TICKETS TABLE
-- ============================================================================

-- Add billing_party column to determine who pays (locataire or proprietaire)
ALTER TABLE public.tickets
ADD COLUMN billing_party TEXT CHECK (billing_party IS NULL OR billing_party IN ('locataire', 'proprietaire')),
ADD COLUMN requires_owner_validation BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN status_changed_at TIMESTAMP WITH TIME ZONE,
ADD COLUMN quote_ready_at TIMESTAMP WITH TIME ZONE;

-- Update existing status_changed_at for existing tickets
UPDATE public.tickets 
SET status_changed_at = created_at 
WHERE status_changed_at IS NULL;

-- ============================================================================
-- PART 2: CREATE TICKET_HISTORY TABLE FOR AUDIT TRAIL
-- ============================================================================

CREATE TABLE public.ticket_history (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  changed_by TEXT NOT NULL, -- 'system' or user_id
  changed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  reason TEXT, -- Optional reason for status change
  metadata JSONB -- Additional context (e.g., who triggered it)
);

ALTER TABLE public.ticket_history ENABLE ROW LEVEL SECURITY;

-- RLS Policies for ticket_history
CREATE POLICY "Users can view ticket history for their tickets" ON public.ticket_history 
FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.tickets t 
    WHERE t.id = ticket_history.ticket_id 
    AND (t.user_id = auth.uid() OR t.owner_id = auth.uid() OR t.provider_id = auth.uid())
  )
);

CREATE POLICY "System can insert ticket history" ON public.ticket_history 
FOR INSERT WITH CHECK (true);

-- ============================================================================
-- PART 3: CREATE TRIGGER TO RECORD STATUS CHANGES
-- ============================================================================

CREATE OR REPLACE FUNCTION public.record_ticket_status_change()
RETURNS TRIGGER AS $$
BEGIN
  -- Only record if status or billing_party actually changed
  IF (OLD.status IS DISTINCT FROM NEW.status OR OLD.billing_party IS DISTINCT FROM NEW.billing_party) THEN
    INSERT INTO public.ticket_history (
      ticket_id,
      previous_status,
      new_status,
      changed_by,
      changed_at,
      reason,
      metadata
    ) VALUES (
      NEW.id,
      OLD.status::text,
      NEW.status::text,
      COALESCE(current_setting('app.request_user_id'), 'system'),
      now(),
      COALESCE(current_setting('app.change_reason'), NULL),
      COALESCE(current_setting('app.change_metadata')::jsonb, '{}'::jsonb)
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS track_ticket_status_change ON public.tickets;
CREATE TRIGGER track_ticket_status_change 
AFTER UPDATE ON public.tickets 
FOR EACH ROW 
EXECUTE FUNCTION public.record_ticket_status_change();

-- ============================================================================
-- PART 4: RPC FUNCTIONS FOR AUTOMATIC STATUS TRANSITIONS
-- ============================================================================

-- RPC: Transition ticket status with automatic logic
CREATE OR REPLACE FUNCTION public.transition_ticket_status(
  p_ticket_id UUID,
  p_new_status TEXT,
  p_triggered_by UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSON AS $$
DECLARE
  v_ticket RECORD;
  v_old_status TEXT;
  v_result JSON;
  v_tenant_id UUID;
  v_owner_id UUID;
  v_provider_id UUID;
BEGIN
  -- Fetch current ticket state
  SELECT 
    t.id, t.user_id, t.owner_id, t.provider_id, t.status::text,
    t.is_emergency, t.category::text, t.billing_party,
    p.owner_id as property_owner_id
  INTO v_ticket
  FROM public.tickets t
  LEFT JOIN public.properties p ON t.property_id = p.id
  WHERE t.id = p_ticket_id
  LIMIT 1;

  IF v_ticket.id IS NULL THEN
    RETURN json_build_object('success', false, 'error', 'Ticket not found');
  END IF;

  v_old_status := v_ticket.status::text;
  v_tenant_id := v_ticket.user_id;
  v_owner_id := COALESCE(v_ticket.property_owner_id, v_ticket.owner_id);

  -- Validate status transition
  IF NOT (p_new_status IN ('ouvert', 'assigne', 'en_attente_devis', 'validation_requise', 'en_cours', 'resolu', 'annule')) THEN
    RETURN json_build_object('success', false, 'error', 'Invalid status: ' || p_new_status);
  END IF;

  -- Prevent invalid state transitions
  IF v_old_status = 'resolu' OR v_old_status = 'annule' THEN
    RETURN json_build_object('success', false, 'error', 'Cannot change status of closed/cancelled ticket');
  END IF;

  -- Set app context for trigger
  PERFORM set_config('app.request_user_id', p_triggered_by::text, false);
  PERFORM set_config('app.change_reason', COALESCE(p_reason, 'Manual transition'), false);
  PERFORM set_config('app.change_metadata', 
    json_build_object('old_status', v_old_status, 'triggered_by', p_triggered_by)::text, 
    false);

  -- Update ticket status and timestamp
  UPDATE public.tickets
  SET 
    status = p_new_status::public.ticket_status,
    status_changed_at = now()
  WHERE id = p_ticket_id;

  v_result := json_build_object(
    'success', true,
    'ticket_id', p_ticket_id,
    'previous_status', v_old_status,
    'new_status', p_new_status,
    'timestamp', now()
  );

  RETURN v_result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- RPC: Auto-transition when provider slot is booked
CREATE OR REPLACE FUNCTION public.auto_transition_on_slot_booked(
  p_ticket_id UUID,
  p_provider_id UUID
)
RETURNS JSON AS $$
BEGIN
  -- Transition: ouvert -> en_attente_devis (waiting for quote)
  RETURN public.transition_ticket_status(
    p_ticket_id,
    'en_attente_devis',
    p_provider_id,
    'Prestataire a réservé un créneau'
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- RPC: Auto-transition when quote is ready
CREATE OR REPLACE FUNCTION public.auto_transition_on_quote_ready(
  p_ticket_id UUID,
  p_quote_id UUID,
  p_quote_amount NUMERIC,
  p_determine_billing BOOLEAN DEFAULT true
)
RETURNS JSON AS $$
DECLARE
  v_ticket RECORD;
  v_category TEXT;
  v_billing_party TEXT;
  v_owner_id UUID;
BEGIN
  -- Fetch ticket details
  SELECT t.user_id, t.category::text, t.owner_id, p.owner_id as property_owner_id
  INTO v_ticket
  FROM public.tickets t
  LEFT JOIN public.properties p ON t.property_id = p.id
  WHERE t.id = p_ticket_id
  LIMIT 1;

  IF v_ticket IS NULL THEN
    RETURN json_build_object('success', false, 'error', 'Ticket not found');
  END IF;

  v_owner_id := COALESCE(v_ticket.property_owner_id, v_ticket.owner_id);

  -- Auto-determine billing party based on category
  IF p_determine_billing THEN
    IF v_ticket.category IN ('plomberie', 'electricite', 'chauffage') THEN
      -- Major repairs: owner pays
      v_billing_party := 'proprietaire';
    ELSE
      -- Minor fixes: tenant pays
      v_billing_party := 'locataire';
    END IF;
  ELSE
    -- Use existing billing_party
    SELECT billing_party INTO v_billing_party FROM public.tickets WHERE id = p_ticket_id;
  END IF;

  -- Update ticket with quote info and billing decision
  UPDATE public.tickets
  SET 
    quote_ready_at = now(),
    billing_party = v_billing_party,
    requires_owner_validation = (v_billing_party = 'proprietaire'),
    status = CASE 
      WHEN v_billing_party = 'proprietaire' THEN 'validation_requise'::public.ticket_status
      ELSE 'en_attente_devis'::public.ticket_status
    END,
    status_changed_at = now()
  WHERE id = p_ticket_id;

  RETURN json_build_object(
    'success', true,
    'ticket_id', p_ticket_id,
    'new_status', CASE WHEN v_billing_party = 'proprietaire' THEN 'validation_requise' ELSE 'en_attente_devis' END,
    'billing_party', v_billing_party,
    'requires_validation', (v_billing_party = 'proprietaire'),
    'quote_id', p_quote_id,
    'quote_amount', p_quote_amount
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- RPC: Auto-transition when owner validates budget
CREATE OR REPLACE FUNCTION public.auto_transition_on_owner_validation(
  p_ticket_id UUID,
  p_owner_id UUID,
  p_approved BOOLEAN
)
RETURNS JSON AS $$
DECLARE
  v_new_status TEXT;
BEGIN
  v_new_status := CASE WHEN p_approved THEN 'en_cours' ELSE 'annule' END;

  RETURN public.transition_ticket_status(
    p_ticket_id,
    v_new_status,
    p_owner_id,
    CASE WHEN p_approved THEN 'Budget approuvé par le propriétaire' ELSE 'Budget rejeté par le propriétaire' END
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- RPC: Get ticket with full context
CREATE OR REPLACE FUNCTION public.get_ticket_full_context(p_ticket_id UUID)
RETURNS JSON AS $$
DECLARE
  v_result JSON;
BEGIN
  SELECT json_build_object(
    'id', t.id,
    'title', t.title,
    'description', t.description,
    'status', t.status::text,
    'category', t.category::text,
    'user_id', t.user_id,
    'owner_id', t.owner_id,
    'provider_id', t.provider_id,
    'property_id', t.property_id,
    'is_emergency', t.is_emergency,
    'billing_party', t.billing_party,
    'requires_owner_validation', t.requires_owner_validation,
    'created_at', t.created_at,
    'status_changed_at', t.status_changed_at,
    'quote_ready_at', t.quote_ready_at,
    'tenant_profile', (
      SELECT json_build_object('id', id, 'full_name', full_name, 'phone', phone)
      FROM public.profiles WHERE user_id = t.user_id LIMIT 1
    ),
    'owner_profile', (
      SELECT json_build_object('id', id, 'full_name', full_name, 'phone', phone)
      FROM public.profiles WHERE user_id = t.owner_id LIMIT 1
    ),
    'provider_profile', (
      SELECT json_build_object('id', id, 'full_name', full_name, 'business_name', business_name, 'phone', phone)
      FROM public.profiles WHERE user_id = t.provider_id LIMIT 1
    ),
    'property', (
      SELECT json_build_object('id', id, 'title', title, 'address', address)
      FROM public.properties WHERE id = t.property_id LIMIT 1
    ),
    'history', (
      SELECT json_agg(
        json_build_object(
          'timestamp', changed_at,
          'from', previous_status,
          'to', new_status,
          'reason', reason,
          'changed_by', changed_by
        ) ORDER BY changed_at DESC
      )
      FROM public.ticket_history WHERE ticket_id = p_ticket_id
    )
  )
  INTO v_result
  FROM public.tickets t
  WHERE t.id = p_ticket_id
  LIMIT 1;

  RETURN v_result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ============================================================================
-- PART 5: UPDATE TICKET_STATUS ENUM IF NEEDED
-- ============================================================================

DO $$
BEGIN
  -- Check if new statuses exist, add them if not
  BEGIN
    -- Try to add new enum values (this will fail silently if they already exist)
    ALTER TYPE public.ticket_status ADD VALUE 'en_attente_devis';
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  
  BEGIN
    ALTER TYPE public.ticket_status ADD VALUE 'validation_requise';
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  
  BEGIN
    ALTER TYPE public.ticket_status ADD VALUE 'annule';
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

-- ============================================================================
-- PART 6: UPDATE RLS POLICIES
-- ============================================================================

-- Enhance ticket policies to include owner_id visibility
DROP POLICY IF EXISTS "Proprietaires can view all tickets" ON public.tickets;
CREATE POLICY "Owners can view their property tickets" ON public.tickets 
FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.properties p 
    WHERE p.id = property_id AND p.owner_id = auth.uid()
  )
);

-- Providers can view assigned tickets
CREATE POLICY "Providers can view assigned tickets" ON public.tickets 
FOR SELECT USING (provider_id = auth.uid());

-- Tenants can update their own tickets' status
CREATE POLICY "Tenants can update their ticket status" ON public.tickets 
FOR UPDATE USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

-- Owners can update booking/assignment status
CREATE POLICY "Owners can update ticket assignment status" ON public.tickets 
FOR UPDATE USING (
  EXISTS (
    SELECT 1 FROM public.properties p 
    WHERE p.id = property_id AND p.owner_id = auth.uid()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.properties p 
    WHERE p.id = property_id AND p.owner_id = auth.uid()
  )
);

-- ============================================================================
-- PART 7: CREATE VIEW FOR OWNER DASHBOARD (LIVE TICKETS)
-- ============================================================================

CREATE OR REPLACE VIEW public.owner_dashboard_tickets AS
SELECT 
  t.id,
  t.title,
  t.description,
  t.status::text as status,
  t.category::text as category,
  t.is_emergency,
  t.billing_party,
  t.requires_owner_validation,
  t.created_at,
  t.status_changed_at,
  p.title as property_title,
  p.address as property_address,
  pr_tenant.full_name as tenant_name,
  pr_tenant.phone as tenant_phone,
  pr_provider.full_name as provider_name,
  pr_provider.business_name as provider_business,
  pr_provider.phone as provider_phone,
  p.owner_id,
  t.provider_id,
  t.user_id as tenant_id,
  t.property_id
FROM public.tickets t
LEFT JOIN public.properties p ON t.property_id = p.id
LEFT JOIN public.profiles pr_tenant ON t.user_id = pr_tenant.user_id
LEFT JOIN public.profiles pr_provider ON t.provider_id = pr_provider.user_id
WHERE t.status::text NOT IN ('resolu', 'annule');

-- RLS for view
CREATE POLICY "Owners can view their dashboard tickets" ON public.owner_dashboard_tickets
FOR SELECT USING (owner_id = auth.uid());

-- ============================================================================
-- PART 8: CREATE FUNCTION TO CHECK TICKET REQUIREMENTS (GATEKEEPER)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.can_search_providers(p_user_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
  -- User can search providers if they have at least one open ticket
  RETURN EXISTS (
    SELECT 1 FROM public.tickets 
    WHERE user_id = p_user_id 
    AND status::text NOT IN ('resolu', 'annule')
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ============================================================================
-- VERIFICATION AND DOCUMENTATION
-- ============================================================================

-- Verify ticket_history table was created
-- SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'ticket_history';

-- Verify new columns exist
-- SELECT column_name FROM information_schema.columns WHERE table_name = 'tickets' AND column_name IN ('billing_party', 'requires_owner_validation', 'status_changed_at');

-- Verify RPC functions were created
-- SELECT proname FROM pg_proc WHERE proname IN ('transition_ticket_status', 'auto_transition_on_quote_ready', 'can_search_providers');
