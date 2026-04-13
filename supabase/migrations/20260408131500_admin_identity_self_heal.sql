do $$
declare
  profile_has_id boolean;
  profile_has_user_id boolean;
  profile_has_role_text boolean;
  profile_has_subscription_tier boolean;
  profile_has_full_name boolean;
  profile_has_updated_at boolean;
  target record;
  identity_where text;
  update_sql text;
  insert_columns text;
  insert_values text;
  privileged_roles jsonb;
  profile_exists boolean;
begin
  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'id'
  ) into profile_has_id;

  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'user_id'
  ) into profile_has_user_id;

  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'role_text'
  ) into profile_has_role_text;

  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'subscription_tier'
  ) into profile_has_subscription_tier;

  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'full_name'
  ) into profile_has_full_name;

  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'updated_at'
  ) into profile_has_updated_at;

  if not profile_has_id and not profile_has_user_id then
    raise notice 'Skipping admin identity self-heal because public.profiles has no id or user_id column.';
    return;
  end if;

  for target in
    select
      id,
      lower(email) as email,
      coalesce(raw_user_meta_data ->> 'full_name', split_part(email, '@', 1), email) as full_name,
      case
        when lower(email) = 'testbaror@gmail.com' then 'super_admin'
        else 'admin'
      end as wanted_role_text
    from auth.users
    where lower(email) in ('admin@bentofix.com', 'admin.backup@bentofix.com', 'testbaror@gmail.com')
  loop
    privileged_roles := case
      when target.wanted_role_text = 'super_admin' then jsonb_build_array('super_admin', 'admin')
      else jsonb_build_array('admin')
    end;

    update auth.users
    set
      raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
        || jsonb_build_object('role', target.wanted_role_text, 'roles', privileged_roles),
      raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
        || jsonb_build_object('role', target.wanted_role_text, 'roles', privileged_roles),
      updated_at = now()
    where id = target.id;

    identity_where := '';
    if profile_has_id then
      identity_where := format('id = %L', target.id);
    end if;
    if profile_has_user_id then
      identity_where := identity_where || case when identity_where <> '' then ' or ' else '' end || format('user_id = %L', target.id);
    end if;

    update_sql := 'update public.profiles set role = ''admin''';
    if profile_has_role_text then
      update_sql := update_sql || format(', role_text = %L', target.wanted_role_text);
    end if;
    if profile_has_subscription_tier then
      update_sql := update_sql || ', subscription_tier = ''pro''';
    end if;
    if profile_has_full_name then
      update_sql := update_sql || format(', full_name = coalesce(full_name, %L)', target.full_name);
    end if;
    if profile_has_updated_at then
      update_sql := update_sql || ', updated_at = now()';
    end if;

    execute format('%s where %s', update_sql, identity_where);

    execute format('select exists(select 1 from public.profiles where %s)', identity_where) into profile_exists;

    if not profile_exists then
      insert_columns := '';
      insert_values := '';

      if profile_has_id then
        insert_columns := insert_columns || 'id';
        insert_values := insert_values || format('%L', target.id);
      end if;

      if profile_has_user_id then
        insert_columns := insert_columns || case when insert_columns <> '' then ', ' else '' end || 'user_id';
        insert_values := insert_values || case when insert_values <> '' then ', ' else '' end || format('%L', target.id);
      end if;

      if profile_has_full_name then
        insert_columns := insert_columns || case when insert_columns <> '' then ', ' else '' end || 'full_name';
        insert_values := insert_values || case when insert_values <> '' then ', ' else '' end || format('%L', target.full_name);
      end if;

      insert_columns := insert_columns || case when insert_columns <> '' then ', ' else '' end || 'role';
      insert_values := insert_values || case when insert_values <> '' then ', ' else '' end || '''admin''';

      if profile_has_role_text then
        insert_columns := insert_columns || ', role_text';
        insert_values := insert_values || format(', %L', target.wanted_role_text);
      end if;

      if profile_has_subscription_tier then
        insert_columns := insert_columns || ', subscription_tier';
        insert_values := insert_values || ', ''pro''';
      end if;

      if profile_has_updated_at then
        insert_columns := insert_columns || ', updated_at';
        insert_values := insert_values || ', now()';
      end if;

      execute format(
        'insert into public.profiles (%s) values (%s)',
        insert_columns,
        insert_values
      );
    end if;
  end loop;
end
$$;