-- Search any user profile by auth email for direct messaging

create or replace function public.search_profile_by_email(email_query text)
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
    p.user_id,
    p.full_name,
    p.first_name,
    p.last_name,
    p.avatar_url,
    p.role_text
  from public.profiles p
  inner join auth.users u on u.id = p.user_id
  where coalesce(trim(email_query), '') <> ''
    and lower(u.email) = lower(trim(email_query))
  limit 1;
$$;

revoke all on function public.search_profile_by_email(text) from public;
grant execute on function public.search_profile_by_email(text) to authenticated;
