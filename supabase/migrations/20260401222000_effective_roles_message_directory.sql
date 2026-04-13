begin;

create or replace function public.user_active_roles(p_user_id uuid)
returns text[]
language sql
stable
security definer
set search_path = public, auth
as $$
  with profile_data as (
    select coalesce(
      (
        select lower(
          coalesce(
            nullif(trim(to_jsonb(pr) ->> 'role_text'), ''),
            nullif(trim(to_jsonb(pr) ->> 'role'), '')
          )
        )
        from public.profiles pr
        where coalesce(
          nullif(to_jsonb(pr) ->> 'user_id', '')::uuid,
          nullif(to_jsonb(pr) ->> 'id', '')::uuid
        ) = p_user_id
        order by case when nullif(to_jsonb(pr) ->> 'user_id', '')::uuid = p_user_id then 0 else 1 end
        limit 1
      ),
      ''
    ) as base_role
  ),
  role_flags as (
    select
      exists(select 1 from public.provider_slots ps where ps.provider_id = p_user_id)
        or exists(select 1 from public.provider_services psv where psv.provider_id = p_user_id)
        or exists(select 1 from public.provider_reviews prv where prv.provider_id = p_user_id)
        or exists(select 1 from public.tickets t where t.provider_id = p_user_id)
        or exists(select 1 from public.provider_financial_documents pfd where pfd.provider_id = p_user_id)
        as is_provider,
      exists(select 1 from public.properties p where p.owner_id = p_user_id)
        or exists(select 1 from public.tickets t where t.owner_id = p_user_id)
        or exists(select 1 from public.invoices i where i.owner_id = p_user_id)
        as is_owner,
      exists(select 1 from public.tickets t where t.user_id = p_user_id)
        or exists(select 1 from public.maintenance_tickets mt where mt.tenant_id = p_user_id)
        as is_tenant
  ),
  inferred as (
    select array_remove(
      array[
        case when rf.is_provider then 'provider' end,
        case when rf.is_owner then 'proprietaire' end,
        case when rf.is_tenant then 'locataire' end,
        case when pd.base_role in ('admin', 'super_admin') then pd.base_role end
      ],
      null
    ) as roles,
    pd.base_role
    from role_flags rf
    cross join profile_data pd
  )
  select case
    when coalesce(array_length(i.roles, 1), 0) > 0 then i.roles
    when i.base_role = 'provider' then array['provider']
    when i.base_role in ('proprietaire', 'owner') then array['proprietaire']
    when i.base_role in ('locataire', 'tenant') then array['locataire']
    when i.base_role in ('admin', 'super_admin') then array[i.base_role]
    else array['locataire']
  end
  from inferred i;
$$;

revoke all on function public.user_active_roles(uuid) from public;
grant execute on function public.user_active_roles(uuid) to authenticated;

drop function if exists public.list_message_partners(uuid[]);

create function public.list_message_partners(p_user_ids uuid[])
returns table (
  user_id uuid,
  display_name text,
  display_email text,
  avatar_url text,
  role_text text,
  company_name text
)
language sql
security definer
set search_path = public, auth
as $$
  with base as (
    select
      u.id as user_id,
      u.email,
      p.full_name,
      p.avatar_url,
      p.role_text as profile_role_text,
      coalesce(
        nullif(trim(p.profile_json ->> 'company_name'), ''),
        nullif(trim(p.profile_json ->> 'business_name'), '')
      ) as company_name,
      public.user_active_roles(u.id) as active_roles
    from auth.users u
    left join lateral (
      select
        pr.full_name,
        pr.avatar_url,
        pr.role_text,
        to_jsonb(pr) as profile_json
      from public.profiles pr
      where coalesce(
        nullif(to_jsonb(pr) ->> 'user_id', '')::uuid,
        nullif(to_jsonb(pr) ->> 'id', '')::uuid
      ) = u.id
      order by case when nullif(to_jsonb(pr) ->> 'user_id', '')::uuid = u.id then 0 else 1 end
      limit 1
    ) p on true
    where u.id = any(coalesce(p_user_ids, array[]::uuid[]))
      and u.id <> auth.uid()
  )
  select
    b.user_id,
    case
      when b.active_roles && array['admin', 'super_admin']::text[] then 'Administrateur'
      else coalesce(
        nullif(trim(b.full_name), ''),
        nullif(trim(split_part(coalesce(b.email, ''), '@', 1)), ''),
        'Utilisateur'
      )
    end as display_name,
    case
      when b.active_roles && array['admin', 'super_admin']::text[] then null::text
      else b.email::text
    end as display_email,
    b.avatar_url::text as avatar_url,
    case
      when coalesce(array_length(b.active_roles, 1), 0) > 1 then array_to_string(b.active_roles, ',')
      when coalesce(array_length(b.active_roles, 1), 0) = 1 then b.active_roles[1]
      else b.profile_role_text::text
    end as role_text,
    case
      when b.active_roles @> array['provider']::text[] then b.company_name::text
      else null::text
    end as company_name
  from base b;
$$;

revoke all on function public.list_message_partners(uuid[]) from public;
grant execute on function public.list_message_partners(uuid[]) to authenticated;

drop function if exists public.list_messageable_users();

create function public.list_messageable_users()
returns table (
  user_id uuid,
  display_name text,
  display_email text,
  avatar_url text,
  role_text text,
  company_name text
)
language sql
security definer
set search_path = public, auth
as $$
  with base as (
    select
      u.id as user_id,
      u.email,
      p.full_name,
      p.avatar_url,
      p.role_text as profile_role_text,
      coalesce(
        nullif(trim(to_jsonb(p) ->> 'company_name'), ''),
        nullif(trim(to_jsonb(p) ->> 'business_name'), '')
      ) as company_name,
      public.user_active_roles(u.id) as active_roles
    from auth.users u
    left join public.profiles p
      on coalesce(
        nullif(to_jsonb(p) ->> 'user_id', '')::uuid,
        nullif(to_jsonb(p) ->> 'id', '')::uuid
      ) = u.id
    where u.id <> auth.uid()
  )
  select
    b.user_id,
    coalesce(
      nullif(trim(b.full_name), ''),
      nullif(trim(split_part(coalesce(b.email, ''), '@', 1)), ''),
      'Utilisateur'
    ) as display_name,
    b.email::text as display_email,
    b.avatar_url::text as avatar_url,
    case
      when coalesce(array_length(b.active_roles, 1), 0) > 1 then array_to_string(b.active_roles, ',')
      when coalesce(array_length(b.active_roles, 1), 0) = 1 then b.active_roles[1]
      else b.profile_role_text::text
    end as role_text,
    case
      when b.active_roles @> array['provider']::text[] then b.company_name::text
      else null::text
    end as company_name
  from base b
  order by
    case
      when b.active_roles @> array['provider']::text[] then 0
      when b.active_roles @> array['proprietaire']::text[] then 1
      when b.active_roles @> array['locataire']::text[] then 2
      else 3
    end,
    display_name;
$$;

revoke all on function public.list_messageable_users() from public;
grant execute on function public.list_messageable_users() to authenticated;

notify pgrst, 'reload schema';

commit;
