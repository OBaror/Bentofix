begin;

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
      p.role_text,
      coalesce(
        nullif(trim(p.profile_json ->> 'company_name'), ''),
        nullif(trim(p.profile_json ->> 'business_name'), '')
      ) as company_name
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
    coalesce(
      nullif(trim(b.full_name), ''),
      nullif(trim(split_part(coalesce(b.email, ''), '@', 1)), ''),
      'Utilisateur'
    ) as display_name,
    b.email::text as display_email,
    b.avatar_url::text as avatar_url,
    b.role_text::text as role_text,
    b.company_name::text as company_name
  from base b;
$$;

revoke all on function public.list_message_partners(uuid[]) from public;
grant execute on function public.list_message_partners(uuid[]) to authenticated;

notify pgrst, 'reload schema';

commit;
