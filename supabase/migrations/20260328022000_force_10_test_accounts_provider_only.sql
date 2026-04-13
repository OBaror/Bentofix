-- Force the 10 provider test accounts to a single account type: provider only
-- This disables role switching for those test users by normalizing auth metadata + profile role fields.

do $$
declare
  has_profiles_user_id boolean;
  has_profiles_id boolean;
  has_profiles_role_text boolean;
  has_profiles_updated_at boolean;
  has_app_role_type boolean;
  role_text_udt text;
  v_email text;
  v_user_id uuid;
begin
  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'user_id'
  ) into has_profiles_user_id;

  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'id'
  ) into has_profiles_id;

  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'role_text'
  ) into has_profiles_role_text;

  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'updated_at'
  ) into has_profiles_updated_at;

  select exists (
    select 1
    from information_schema.tables t
    join information_schema.schemata s on t.table_schema = s.schema_name
    where t.table_schema = 'public'
      and t.table_type = 'BASE TABLE'
  ) and exists (
    select 1
    from pg_type
    where typname = 'app_role'
  ) into has_app_role_type;

  if has_profiles_role_text then
    select c.udt_name
    into role_text_udt
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = 'profiles'
      and c.column_name = 'role_text'
    limit 1;
  end if;

  for v_email in
    select * from (
      values
        ('test.plombier.premium@example.com'),
        ('test.plombier.eco@example.com'),
        ('test.plombier.urgence@example.com'),
        ('test.electricien.premium@example.com'),
        ('test.electricien.eco@example.com'),
        ('test.electricien.smart@example.com'),
        ('test.serrurier.rapide@example.com'),
        ('test.serrurier.premium@example.com'),
        ('test.chauffagiste.eco@example.com'),
        ('test.chauffagiste.expert@example.com')
    ) as t(email)
  loop
    select id
    into v_user_id
    from auth.users
    where lower(email) = lower(v_email)
    limit 1;

    if v_user_id is null then
      continue;
    end if;

    -- Keep a single role in auth metadata for these test users.
    update auth.users
    set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
      || jsonb_build_object(
        'role', 'provider',
        'roles', '["provider"]'::jsonb
      ),
      updated_at = now()
    where id = v_user_id;

    if has_profiles_user_id or has_profiles_id then
      if has_profiles_role_text then
        if role_text_udt = 'app_role_v2' then
          execute format(
            'update public.profiles
               set role = %s,
                   role_text = ''provider''::public.app_role_v2%s
             where %s',
            case when has_app_role_type then '''locataire''::app_role' else '''locataire''::text' end,
            case when has_profiles_updated_at then ', updated_at = now()' else '' end,
            case
              when has_profiles_user_id and has_profiles_id then '(user_id = $1 or id = $1)'
              when has_profiles_user_id then 'user_id = $1'
              else 'id = $1'
            end
          )
          using v_user_id;
        else
          execute format(
            'update public.profiles
               set role = %s,
                   role_text = ''provider''::text%s
             where %s',
            case when has_app_role_type then '''locataire''::app_role' else '''locataire''::text' end,
            case when has_profiles_updated_at then ', updated_at = now()' else '' end,
            case
              when has_profiles_user_id and has_profiles_id then '(user_id = $1 or id = $1)'
              when has_profiles_user_id then 'user_id = $1'
              else 'id = $1'
            end
          )
          using v_user_id;
        end if;
      else
        execute format(
          'update public.profiles
             set role = %s%s
           where %s',
          case when has_app_role_type then '''locataire''::app_role' else '''locataire''::text' end,
          case when has_profiles_updated_at then ', updated_at = now()' else '' end,
          case
            when has_profiles_user_id and has_profiles_id then '(user_id = $1 or id = $1)'
            when has_profiles_user_id then 'user_id = $1'
            else 'id = $1'
          end
        )
        using v_user_id;
      end if;
    end if;
  end loop;
end $$;
