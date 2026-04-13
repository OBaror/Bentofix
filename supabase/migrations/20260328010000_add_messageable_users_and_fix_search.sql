-- Fix search_profile_by_email + add list_messageable_users for autocomplete
-- Admin/super_admin emails are hidden for security (shown as "Administrateur")

-- 1) Drop existing function before recreating with different return type
drop function if exists public.search_profile_by_email(text);

-- Recreate search_profile_by_email with admin masking
create function public.search_profile_by_email(email_query text)
returns table (
  user_id uuid,
  full_name text,
  first_name text,
  last_name text,
  avatar_url text,
  role_text text
)
language sql
security definer
set search_path = public, auth
as $$
  select
    u.id as user_id,
    case
      when p.role_text in ('admin', 'super_admin') then 'Administrateur'::text
      else p.full_name
    end as full_name,
    null::text as first_name,
    null::text as last_name,
    p.avatar_url,
    p.role_text::text
  from auth.users u
  left join public.profiles p on u.id = p.id
  where coalesce(trim(email_query), '') <> ''
    and lower(u.email) = lower(trim(email_query))
  limit 1;
$$;

revoke all on function public.search_profile_by_email(text) from public;
grant execute on function public.search_profile_by_email(text) to authenticated;

-- 2) New function: list all users for autocomplete (admin emails hidden)
create or replace function public.list_messageable_users()
returns table (
  user_id uuid,
  display_name text,
  display_email text,
  avatar_url text,
  role_text text
)
language sql
security definer
set search_path = public, auth
as $$
  select
    u.id as user_id,
    case
      when p.role_text in ('admin', 'super_admin') then 'Administrateur'::text
      else coalesce(
        nullif(trim(p.full_name), ''),
        'Utilisateur'
      )
    end as display_name,
    case
      when p.role_text in ('admin', 'super_admin') then null::text
      else u.email
    end as display_email,
    p.avatar_url,
    p.role_text::text
  from auth.users u
  left join public.profiles p on u.id = p.id
  where u.id != auth.uid()
  order by
    case when p.role_text in ('admin', 'super_admin') then 0 else 1 end,
    display_name;
$$;

revoke all on function public.list_messageable_users() from public;
grant execute on function public.list_messageable_users() to authenticated;
