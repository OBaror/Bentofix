begin;

-- Partner lookup for messaging that does not depend on profiles schema variants.
create or replace function public.list_message_partners(p_user_ids uuid[])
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
    coalesce(
      nullif(trim(split_part(coalesce(u.email, ''), '@', 1)), ''),
      'Utilisateur'
    ) as display_name,
    u.email::text as display_email,
    null::text as avatar_url,
    null::text as role_text
  from auth.users u
  where u.id = any(coalesce(p_user_ids, array[]::uuid[]))
    and u.id <> auth.uid();
$$;

revoke all on function public.list_message_partners(uuid[]) from public;
grant execute on function public.list_message_partners(uuid[]) to authenticated;

notify pgrst, 'reload schema';

commit;
