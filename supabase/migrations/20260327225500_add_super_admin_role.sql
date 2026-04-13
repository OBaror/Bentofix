-- Add super_admin role to role_text and create role hierarchy

create or replace function public.promote_to_admin(target_user_id uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_profile record;
begin
  select id, role_text
  into caller_profile
  from public.profiles
  where user_id = auth.uid()
  limit 1;

  if caller_profile.role_text != 'super_admin' then
    return json_build_object(
      'success', false,
      'error', 'Only super_admin can promote users to admin'
    );
  end if;

  update public.profiles
  set role_text = 'admin'
  where user_id = target_user_id;

  return json_build_object(
    'success', true,
    'message', 'User promoted to admin'
  );
end;
$$;

comment on function public.promote_to_admin(uuid) is
'Promote a user to admin role. Only callable by super_admin. This function uses SECURITY DEFINER to check role_text securely.';

update public.profiles
set role_text = 'super_admin'
where user_id in (
  select id from auth.users where email = 'testbaror@gmail.com'
)
and role_text is not null;

insert into public.profiles (user_id, full_name, role, role_text, created_at, updated_at)
select
  id,
  coalesce(raw_user_meta_data->>'full_name', email),
  'locataire',
  'super_admin',
  now(),
  now()
from auth.users
where email = 'testbaror@gmail.com'
  and id not in (select user_id from public.profiles where user_id is not null)
on conflict (id) do nothing;

grant execute on function public.promote_to_admin(uuid) to authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'profiles'
      and policyname = 'super_admin_can_promote_to_admin'
  ) then
    create policy "super_admin_can_promote_to_admin" on public.profiles
    for update
    using (
      auth.uid() = user_id
      or auth.uid() in (
        select user_id from public.profiles where role_text = 'super_admin'
      )
    )
    with check (
      (auth.uid() = user_id and role_text <> 'super_admin')
      or (
        auth.uid() in (
          select user_id from public.profiles where role_text = 'super_admin'
        )
        and role_text in ('admin', 'provider', 'owner', 'tenant')
      )
    );
  end if;
end
$$;