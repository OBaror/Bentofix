CREATE OR REPLACE FUNCTION public.has_platform_role(p_uid uuid, p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH normalized_roles AS (
    SELECT ARRAY(
      SELECT lower(trim(role_name))
      FROM unnest(coalesce(p_roles, ARRAY[]::text[])) AS role_name
      WHERE trim(role_name) <> ''
    ) AS values
  ),
  profile_match AS (
    SELECT EXISTS (
      SELECT 1
      FROM public.profiles p
      CROSS JOIN normalized_roles nr
      WHERE (
          p.id::text = p_uid::text
          OR coalesce(to_jsonb(p) ->> 'user_id', '') = p_uid::text
        )
        AND (
          lower(coalesce(to_jsonb(p) ->> 'role', '')) = ANY (nr.values)
          OR lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = ANY (nr.values)
        )
    ) AS ok
  ),
  metadata_match AS (
    SELECT EXISTS (
      SELECT 1
      FROM auth.users u
      CROSS JOIN normalized_roles nr
      WHERE u.id = p_uid
        AND (
          lower(coalesce(u.raw_user_meta_data ->> 'role', '')) = ANY (nr.values)
          OR lower(coalesce(u.raw_app_meta_data ->> 'role', '')) = ANY (nr.values)
          OR EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(coalesce(u.raw_user_meta_data -> 'roles', '[]'::jsonb)) AS r(value)
            WHERE lower(r.value) = ANY (nr.values)
          )
          OR EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(coalesce(u.raw_app_meta_data -> 'roles', '[]'::jsonb)) AS r(value)
            WHERE lower(r.value) = ANY (nr.values)
          )
        )
    ) AS ok
  )
  SELECT coalesce((SELECT ok FROM profile_match), false)
      OR coalesce((SELECT ok FROM metadata_match), false);
$$;

REVOKE ALL ON FUNCTION public.has_platform_role(uuid, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_platform_role(uuid, text[]) TO authenticated;