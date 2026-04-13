alter table public.profiles
  add column if not exists suspended_until timestamp with time zone null;

alter table public.profiles
  add column if not exists suspension_message text null;

create index if not exists idx_profiles_suspended_until on public.profiles(suspended_until);