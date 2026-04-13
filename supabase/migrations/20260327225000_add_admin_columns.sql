-- Add missing columns to profiles table for admin management
alter table public.profiles add column if not exists status text default 'active' check (status in ('active', 'suspended', 'pending_verification'));
alter table public.profiles add column if not exists last_activity timestamp with time zone default null;
alter table public.profiles add column if not exists kyc_verified boolean default false;
alter table public.profiles add column if not exists is_visible boolean default true;
alter table public.profiles add column if not exists email text default null;

-- Create bento_score_logs table
create table if not exists public.bento_score_logs (
  id uuid default gen_random_uuid() primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  admin_id uuid not null references auth.users(id) on delete cascade,
  change integer not null,
  reason text not null,
  created_at timestamp with time zone default now()
);

-- Add indexes
create index if not exists idx_bento_score_logs_user_id on public.bento_score_logs(user_id);
create index if not exists idx_bento_score_logs_created_at on public.bento_score_logs(created_at desc);
create index if not exists idx_profiles_status on public.profiles(status);
create index if not exists idx_profiles_kyc_verified on public.profiles(kyc_verified);

-- Add RLS policies for bento_score_logs
alter table public.bento_score_logs enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'bento_score_logs'
      and policyname = 'Admins can view all logs'
  ) then
    create policy "Admins can view all logs" on public.bento_score_logs for select using (
      exists (select 1 from public.profiles where public.profiles.id = auth.uid() and public.profiles.role_text = 'admin')
    );
  end if;
end
$$;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'bento_score_logs'
      and policyname = 'Admins can create logs'
  ) then
    create policy "Admins can create logs" on public.bento_score_logs for insert with check (
      exists (select 1 from public.profiles where public.profiles.id = auth.uid() and public.profiles.role_text = 'admin')
    );
  end if;
end
$$;