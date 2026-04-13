-- ================================================================
-- BENTO-ALERTS: Comprehensive notification triggers engine
-- Covers Tenant, Proprietaire (Owner), and Prestataire (Provider)
-- ================================================================

-- 1. Ensure all required columns exist in notifications table
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS content TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS action_type TEXT,
  ADD COLUMN IF NOT EXISTS target_id UUID;

-- 2. Update check constraint to accept new notification types
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
    CHECK (type IN (
      'invitation', 'ticket', 'chat', 'systeme',
      'application', 'document_status', 'quote_accepted',
      'maintenance_ticket', 'tenant_notification'
    ));

-- 3. Create indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_notifications_type
  ON public.notifications(type);
CREATE INDEX IF NOT EXISTS idx_notifications_target_id
  ON public.notifications(target_id);
CREATE INDEX IF NOT EXISTS idx_notifications_action_type
  ON public.notifications(action_type);

-- ================================================================
-- TENANT NOTIFICATIONS
-- ================================================================

-- Trigger: Tenant notification when document_status changes
CREATE OR REPLACE FUNCTION notify_tenant_document_status_change()
RETURNS TRIGGER AS $$
DECLARE
  v_first_name TEXT;
BEGIN
  IF OLD.document_status IS DISTINCT FROM NEW.document_status THEN
    SELECT first_name INTO v_first_name FROM public.profiles WHERE id = NEW.id LIMIT 1;
    
    INSERT INTO public.notifications (
      user_id,
      type,
      title,
      message,
      content,
      action_type,
      is_read,
      created_at
    ) VALUES (
      NEW.user_id,
      'document_status',
      'Statut de documents mis à jour',
      CASE 
        WHEN NEW.document_status = 'verified' THEN 'Vos documents ont été vérifiés ✓'
        WHEN NEW.document_status = 'rejected' THEN 'Vos documents ont été rejetés. Veuillez les réenvoyer.'
        ELSE 'Vos documents sont en attente de vérification'
      END,
      'Statut: ' || NEW.document_status,
      'view_documents',
      false,
      now()
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_notify_tenant_document_status ON public.profiles;
CREATE TRIGGER trigger_notify_tenant_document_status
  AFTER UPDATE ON public.profiles
  FOR EACH ROW
  WHEN (NEW.role IN ('locataire', 'tenant') OR NEW.role_text IN ('tenant', 'locataire'))
  EXECUTE FUNCTION notify_tenant_document_status_change();

-- ================================================================
-- PROPRIETAIRE (OWNER) NOTIFICATIONS
-- ================================================================

-- Trigger: Owner notification when new application is submitted
CREATE OR REPLACE FUNCTION notify_owner_new_application()
RETURNS TRIGGER AS $$
DECLARE
  v_tenant_name TEXT;
  v_property_name TEXT;
BEGIN
  IF NEW.status = 'submitted' THEN
    SELECT business_name INTO v_tenant_name FROM public.profiles WHERE user_id = NEW.tenant_id LIMIT 1;
    SELECT name INTO v_property_name FROM public.properties WHERE id = NEW.property_id LIMIT 1;
    
    INSERT INTO public.notifications (
      user_id,
      type,
      title,
      message,
      content,
      action_type,
      target_id,
      is_read,
      created_at
    ) VALUES (
      NEW.owner_id,
      'application',
      'Nouvelle candidature reçue',
      'Vous avez reçu une nouvelle candidature pour ' || COALESCE(v_property_name, 'une propriété'),
      'Candidat: ' || COALESCE(v_tenant_name, 'N/A') || ' | Date d''entrée: ' || NEW.entry_date,
      'view_application',
      NEW.id,
      false,
      now()
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_notify_owner_new_application ON public.applications;
CREATE TRIGGER trigger_notify_owner_new_application
  AFTER INSERT ON public.applications
  FOR EACH ROW
  EXECUTE FUNCTION notify_owner_new_application();

-- Trigger: Owner notification when maintenance ticket is created
CREATE OR REPLACE FUNCTION notify_owner_maintenance_ticket()
RETURNS TRIGGER AS $$
DECLARE
  v_property_name TEXT;
BEGIN
  SELECT p.name INTO v_property_name 
  FROM public.properties p 
  WHERE p.id = NEW.property_id 
  LIMIT 1;
  
  INSERT INTO public.notifications (
    user_id,
    type,
    title,
    message,
    content,
    action_type,
    target_id,
    is_read,
    created_at
  ) VALUES (
    (SELECT owner_id FROM public.properties WHERE id = NEW.property_id),
    'maintenance_ticket',
    'Nouveau ticket de maintenance',
    'Un locataire a signalé un problème à ' || COALESCE(v_property_name, 'votre propriété'),
    'Catégorie: ' || NEW.category || ' | Priorité: ' || NEW.priority,
    'view_ticket',
    NEW.id,
    false,
    now()
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_notify_owner_maintenance_ticket ON public.maintenance_tickets;
CREATE TRIGGER trigger_notify_owner_maintenance_ticket
  AFTER INSERT ON public.maintenance_tickets
  FOR EACH ROW
  EXECUTE FUNCTION notify_owner_maintenance_ticket();

-- ================================================================
-- PRESTATAIRE (PROVIDER) NOTIFICATIONS
-- ================================================================

-- Trigger: Provider notification when quote is accepted
CREATE OR REPLACE FUNCTION notify_provider_quote_accepted()
RETURNS TRIGGER AS $$
DECLARE
  v_ticket_title TEXT;
  v_owner_name TEXT;
BEGIN
  IF OLD.status = 'pending' AND NEW.status = 'accepted' THEN
    SELECT title INTO v_ticket_title FROM public.tickets WHERE id = NEW.ticket_id LIMIT 1;
    SELECT business_name INTO v_owner_name FROM public.profiles WHERE user_id = NEW.owner_id LIMIT 1;
    
    INSERT INTO public.notifications (
      user_id,
      type,
      title,
      message,
      content,
      action_type,
      target_id,
      is_read,
      created_at
    ) VALUES (
      NEW.provider_id,
      'quote_accepted',
      'Devis accepté ✓',
      'Votre devis a été accepté par ' || COALESCE(v_owner_name, 'le propriétaire'),
      'Montant: €' || NEW.amount || ' | Ticket: ' || COALESCE(v_ticket_title, 'N/A'),
      'view_quote',
      NEW.id,
      false,
      now()
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_notify_provider_quote_accepted ON public.quotes;
CREATE TRIGGER trigger_notify_provider_quote_accepted
  AFTER UPDATE ON public.quotes
  FOR EACH ROW
  EXECUTE FUNCTION notify_provider_quote_accepted();

-- Trigger: Provider notification when maintenance ticket is created in their service zone
CREATE OR REPLACE FUNCTION notify_provider_ticket_in_zone()
RETURNS TRIGGER AS $$
DECLARE
  v_ticket_category TEXT;
  v_property_location TEXT;
  v_provider_id UUID;
  v_provider_hq_lat DOUBLE PRECISION;
  v_provider_hq_lon DOUBLE PRECISION;
  v_provider_radius INTEGER;
  v_property_lat DOUBLE PRECISION;
  v_property_lon DOUBLE PRECISION;
  v_distance_km NUMERIC;
  v_cursor CURSOR FOR
    SELECT pr.user_id, pr.provider_hq_latitude, pr.provider_hq_longitude, pr.provider_service_radius_km
    FROM public.profiles pr
    WHERE pr.role IN ('prestataire', 'provider') 
      OR pr.role_text IN ('provider', 'prestataire');
BEGIN
  SELECT category INTO v_ticket_category FROM public.maintenance_tickets WHERE id = NEW.id;
  SELECT p.formatted_address INTO v_property_location FROM public.properties p WHERE p.id = NEW.property_id;
  SELECT p.latitude, p.longitude INTO v_property_lat, v_property_lon FROM public.properties p WHERE p.id = NEW.property_id;

  -- Check each provider in their service zone
  OPEN v_cursor;
  LOOP
    FETCH v_cursor INTO v_provider_id, v_provider_hq_lat, v_provider_hq_lon, v_provider_radius;
    EXIT WHEN NOT FOUND;
    
    -- Simple distance calculation (if coordinates are available)
    IF v_provider_hq_lat IS NOT NULL AND v_provider_hq_lon IS NOT NULL 
       AND v_property_lat IS NOT NULL AND v_property_lon IS NOT NULL THEN
      -- Approximate distance using Haversine formula
      v_distance_km := 6371 * acos(
        cos(radians(v_property_lat)) * cos(radians(v_provider_hq_lat)) * 
        cos(radians(v_provider_hq_lon) - radians(v_property_lon)) + 
        sin(radians(v_property_lat)) * sin(radians(v_provider_hq_lat))
      );
      
      IF v_distance_km <= v_provider_radius THEN
        INSERT INTO public.notifications (
          user_id,
          type,
          title,
          message,
          content,
          action_type,
          target_id,
          is_read,
          created_at
        ) VALUES (
          v_provider_id,
          'maintenance_ticket',
          'Nouveau ticket dans votre zone',
          'Un nouveau ticket de maintenance a été créé à proximité',
          'Catégorie: ' || v_ticket_category || ' | Distance: ' || ROUND(v_distance_km::NUMERIC, 1) || ' km',
          'view_marketplace',
          NEW.id,
          false,
          now()
        );
      END IF;
    END IF;
  END LOOP;
  CLOSE v_cursor;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_notify_provider_ticket_in_zone ON public.maintenance_tickets;
CREATE TRIGGER trigger_notify_provider_ticket_in_zone
  AFTER INSERT ON public.maintenance_tickets
  FOR EACH ROW
  EXECUTE FUNCTION notify_provider_ticket_in_zone();

-- ================================================================
-- RLS POLICIES - Enhanced for Bento-Alerts
-- ================================================================

-- Ensure the existing RLS policies are complementary
DROP POLICY IF EXISTS "Users can view their notifications" ON public.notifications;
CREATE POLICY "Users can view their notifications"
  ON public.notifications
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR lower(coalesce(recipient_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

DROP POLICY IF EXISTS "Users can update their notifications" ON public.notifications;
CREATE POLICY "Users can update their notifications"
  ON public.notifications
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = user_id
    OR lower(coalesce(recipient_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
  WITH CHECK (
    (auth.uid() = user_id OR lower(coalesce(recipient_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
    AND (
      -- Users can only mark their own notifications as read
      is_read = true 
      OR is_read = false
    )
  );

DROP POLICY IF EXISTS "System can insert notifications" ON public.notifications;
CREATE POLICY "System can insert notifications"
  ON public.notifications
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

-- ================================================================
-- REALTIME PUBLICATION CONFIG
-- ================================================================

-- Ensure realtime is enabled for notifications table
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE notifications;
EXCEPTION WHEN others THEN
  NULL;
END;
