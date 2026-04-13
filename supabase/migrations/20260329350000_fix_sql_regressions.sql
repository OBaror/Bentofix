-- Corrective migration for confirmed SQL regressions.

-- Restore a stable invite_code contract on properties for legacy SQL compatibility.
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS invite_code text;

CREATE OR REPLACE FUNCTION public.generate_property_invite_code()
RETURNS text
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_code text;
BEGIN
  LOOP
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

    EXIT WHEN NOT EXISTS (
      SELECT 1
      FROM public.properties p
      WHERE upper(coalesce(p.invite_code, '')) = v_code
    );
  END LOOP;

  RETURN v_code;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_property_invite_code()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF nullif(btrim(coalesce(NEW.invite_code, '')), '') IS NULL THEN
    NEW.invite_code := public.generate_property_invite_code();
  ELSE
    NEW.invite_code := upper(btrim(NEW.invite_code));
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_property_invite_code ON public.properties;
CREATE TRIGGER trg_assign_property_invite_code
  BEFORE INSERT OR UPDATE OF invite_code ON public.properties
  FOR EACH ROW
  EXECUTE FUNCTION public.assign_property_invite_code();

UPDATE public.properties
SET invite_code = upper(btrim(invite_code))
WHERE invite_code IS NOT NULL
  AND invite_code <> upper(btrim(invite_code));

DO $$
DECLARE
  duplicate_row record;
BEGIN
  FOR duplicate_row IN
    SELECT duplicated.id
    FROM (
      SELECT
        p.id,
        row_number() OVER (
          PARTITION BY upper(p.invite_code)
          ORDER BY p.created_at NULLS LAST, p.id
        ) AS row_num
      FROM public.properties p
      WHERE nullif(btrim(coalesce(p.invite_code, '')), '') IS NOT NULL
    ) AS duplicated
    WHERE duplicated.row_num > 1
  LOOP
    UPDATE public.properties
    SET invite_code = public.generate_property_invite_code()
    WHERE id = duplicate_row.id;
  END LOOP;
END;
$$;

UPDATE public.properties
SET invite_code = public.generate_property_invite_code()
WHERE nullif(btrim(coalesce(invite_code, '')), '') IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_properties_invite_code
  ON public.properties (upper(invite_code))
  WHERE invite_code IS NOT NULL;

-- Allow users to delete their own notifications, matching frontend behavior.
DROP POLICY IF EXISTS "Users can delete their notifications" ON public.notifications;
CREATE POLICY "Users can delete their notifications"
  ON public.notifications
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() = user_id
    OR lower(coalesce(recipient_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

-- Repair Bento-Alerts owner notification trigger functions.
CREATE OR REPLACE FUNCTION public.notify_owner_new_application()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_tenant_name text;
  v_property_name text;
BEGIN
  IF NEW.status = 'submitted' THEN
    SELECT business_name
    INTO v_tenant_name
    FROM public.profiles
    WHERE user_id = NEW.tenant_id
    LIMIT 1;

    SELECT title
    INTO v_property_name
    FROM public.properties
    WHERE id = NEW.property_id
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
      NEW.owner_id,
      'application',
      'Nouvelle candidature recue',
      'Vous avez recu une nouvelle candidature pour ' || COALESCE(v_property_name, 'une propriete'),
      'Candidat: ' || COALESCE(v_tenant_name, 'N/A') || ' | Date d''entree: ' || NEW.entry_date,
      'view_application',
      NEW.id,
      false,
      now()
    );
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_owner_maintenance_ticket()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_property_name text;
  v_owner_id uuid;
BEGIN
  SELECT p.title, p.owner_id
  INTO v_property_name, v_owner_id
  FROM public.properties p
  WHERE p.id = NEW.property_id
  LIMIT 1;

  IF v_owner_id IS NOT NULL THEN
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
      v_owner_id,
      'maintenance_ticket',
      'Nouveau ticket de maintenance',
      'Un locataire a signale un probleme a ' || COALESCE(v_property_name, 'votre propriete'),
      'Categorie: ' || NEW.category || ' | Priorite: ' || NEW.priority,
      'view_ticket',
      NEW.id,
      false,
      now()
    );
  END IF;

  RETURN NEW;
END;
$$;

-- Clamp the spherical distance calculation to avoid ACOS domain errors.
CREATE OR REPLACE FUNCTION public.notify_provider_ticket_in_zone()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_ticket_category text;
  v_provider_id uuid;
  v_provider_hq_lat double precision;
  v_provider_hq_lon double precision;
  v_provider_radius integer;
  v_property_lat double precision;
  v_property_lon double precision;
  v_distance_km numeric;
  v_distance_cosine double precision;
  v_cursor CURSOR FOR
    SELECT
      pr.user_id,
      pr.provider_hq_latitude,
      pr.provider_hq_longitude,
      pr.provider_service_radius_km
    FROM public.profiles pr
    WHERE (
      pr.role IN ('prestataire', 'provider')
      OR pr.role_text IN ('provider', 'prestataire')
    );
BEGIN
  v_ticket_category := NEW.category;

  SELECT p.latitude, p.longitude
  INTO v_property_lat, v_property_lon
  FROM public.properties p
  WHERE p.id = NEW.property_id;

  OPEN v_cursor;
  LOOP
    FETCH v_cursor INTO v_provider_id, v_provider_hq_lat, v_provider_hq_lon, v_provider_radius;
    EXIT WHEN NOT FOUND;

    IF coalesce(v_provider_radius, 0) <= 0 THEN
      CONTINUE;
    END IF;

    IF v_provider_hq_lat IS NOT NULL
       AND v_provider_hq_lon IS NOT NULL
       AND v_property_lat IS NOT NULL
       AND v_property_lon IS NOT NULL THEN
      v_distance_cosine :=
        cos(radians(v_property_lat)) * cos(radians(v_provider_hq_lat)) *
        cos(radians(v_provider_hq_lon) - radians(v_property_lon)) +
        sin(radians(v_property_lat)) * sin(radians(v_provider_hq_lat));

      v_distance_km := 6371 * acos(least(1.0, greatest(-1.0, v_distance_cosine)));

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
          'Un nouveau ticket de maintenance a ete cree a proximite',
          'Categorie: ' || v_ticket_category || ' | Distance: ' || round(v_distance_km, 1) || ' km',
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
$$;