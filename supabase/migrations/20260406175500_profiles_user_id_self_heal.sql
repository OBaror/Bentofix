begin;

alter table public.profiles
  add column if not exists user_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_user_id_fkey'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_user_id_fkey
      foreign key (user_id) references auth.users(id) on delete cascade;
  end if;
end $$;

update public.profiles p
set user_id = p.id
where p.user_id is null
  and exists (
    select 1
    from auth.users u
    where u.id = p.id
  );

create unique index if not exists uq_profiles_user_id
  on public.profiles(user_id)
  where user_id is not null;

create or replace function public.profile_matches_auth(p public.profiles)
returns boolean
language sql
stable
as $$
  select
    coalesce(to_jsonb(p)->>'id', '') = auth.uid()::text
    or coalesce(to_jsonb(p)->>'user_id', '') = auth.uid()::text;
$$;

alter table public.profiles enable row level security;

drop policy if exists "Users can view their own profile" on public.profiles;
drop policy if exists "Users can insert their own profile" on public.profiles;
drop policy if exists "Users can update their own profile" on public.profiles;
drop policy if exists "profiles_select_authenticated" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;

create policy "profiles_select_authenticated"
  on public.profiles for select to authenticated
  using (true);

create policy "profiles_insert_own"
  on public.profiles for insert to authenticated
  with check (public.profile_matches_auth(profiles));

create policy "profiles_update_own"
  on public.profiles for update to authenticated
  using (public.profile_matches_auth(profiles))
  with check (public.profile_matches_auth(profiles));

notify pgrst, 'reload schema';

commit;