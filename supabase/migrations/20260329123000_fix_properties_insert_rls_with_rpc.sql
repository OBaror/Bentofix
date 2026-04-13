ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "properties_select_owner_or_tenant" ON public.properties;
CREATE POLICY "properties_select_owner_or_tenant"
  ON public.properties FOR SELECT TO authenticated
  USING (
    owner_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE (
          p.id::text = auth.uid()::text
          OR coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        AND p.property_id = properties.id
    )
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE (
          p.id::text = auth.uid()::text
          OR coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        AND coalesce(to_jsonb(p) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS "properties_insert_owner" ON public.properties;
CREATE POLICY "properties_insert_owner"
  ON public.properties FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE (
          p.id::text = auth.uid()::text
          OR coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        AND coalesce(to_jsonb(p) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS "properties_update_owner" ON public.properties;
CREATE POLICY "properties_update_owner"
  ON public.properties FOR UPDATE TO authenticated
  USING (
    owner_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE (
          p.id::text = auth.uid()::text
          OR coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        AND coalesce(to_jsonb(p) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  )
  WITH CHECK (
    owner_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE (
          p.id::text = auth.uid()::text
          OR coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        AND coalesce(to_jsonb(p) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS "properties_delete_owner" ON public.properties;
CREATE POLICY "properties_delete_owner"
  ON public.properties FOR DELETE TO authenticated
  USING (
    owner_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE (
          p.id::text = auth.uid()::text
          OR coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        AND coalesce(to_jsonb(p) ->> 'role_text', '') IN ('admin', 'super_admin')
    )
  );

CREATE OR REPLACE FUNCTION public.create_property(
  p_title text,
  p_address text,
  p_units integer DEFAULT 1
)
RETURNS TABLE (
  id uuid,
  owner_id uuid,
  title text,
  address text,
  units integer,
  invite_code text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_title text := nullif(trim(coalesce(p_title, '')), '');
  v_address text := nullif(trim(coalesce(p_address, '')), '');
  v_units integer := GREATEST(coalesce(p_units, 1), 1);
  v_has_units boolean;
  v_has_invite_code boolean;
  v_is_owner boolean;
  v_is_owner_profile boolean;
  v_is_owner_metadata boolean;
  v_sql text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF v_title IS NULL OR v_address IS NULL THEN
    RAISE EXCEPTION 'Title and address are required';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE (
        p.id::text = v_uid::text
        OR coalesce(to_jsonb(p) ->> 'user_id', '') = v_uid::text
      )
      AND (
        lower(coalesce(to_jsonb(p) ->> 'role', '')) IN ('proprietaire', 'owner', 'admin')
        OR lower(coalesce(to_jsonb(p) ->> 'role_text', '')) IN ('owner', 'proprietaire', 'admin', 'super_admin')
      )
  ) INTO v_is_owner_profile;

  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE u.id = v_uid
      AND (
        lower(coalesce(u.raw_user_meta_data ->> 'role', '')) IN ('owner', 'proprietaire', 'admin', 'super_admin')
        OR lower(coalesce(u.raw_app_meta_data ->> 'role', '')) IN ('owner', 'proprietaire', 'admin', 'super_admin')
        OR EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(coalesce(u.raw_user_meta_data -> 'roles', '[]'::jsonb)) AS r(role_value)
          WHERE lower(role_value) IN ('owner', 'proprietaire', 'admin', 'super_admin')
        )
        OR EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(coalesce(u.raw_app_meta_data -> 'roles', '[]'::jsonb)) AS r(role_value)
          WHERE lower(role_value) IN ('owner', 'proprietaire', 'admin', 'super_admin')
        )
      )
  ) INTO v_is_owner_metadata;

  v_is_owner := v_is_owner_profile OR v_is_owner_metadata;

  IF NOT v_is_owner THEN
    RAISE EXCEPTION 'Only owners can create properties';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'properties'
      AND column_name = 'units'
  ) INTO v_has_units;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'properties'
      AND column_name = 'invite_code'
  ) INTO v_has_invite_code;

  v_sql := 'INSERT INTO public.properties (owner_id, title, address';

  IF v_has_units THEN
    v_sql := v_sql || ', units';
  END IF;

  v_sql := v_sql || ') VALUES ($1, $2, $3';

  IF v_has_units THEN
    v_sql := v_sql || ', $4';
  END IF;

  v_sql := v_sql || ') RETURNING id, owner_id, title, address, ';
  v_sql := v_sql || CASE WHEN v_has_units THEN 'units' ELSE '1::integer AS units' END;
  v_sql := v_sql || ', ';
  v_sql := v_sql || CASE WHEN v_has_invite_code THEN 'invite_code' ELSE 'NULL::text AS invite_code' END;
  v_sql := v_sql || ', created_at';

  IF v_has_units THEN
    RETURN QUERY EXECUTE v_sql USING v_uid, v_title, v_address, v_units;
  ELSE
    RETURN QUERY EXECUTE v_sql USING v_uid, v_title, v_address;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.create_property(text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_property(text, text, integer) TO authenticated;