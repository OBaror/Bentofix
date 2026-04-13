-- Planning prestataires: disponibilites et exceptions

create table if not exists public.provider_availability (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.profiles(user_id) on delete cascade,
  day_of_week int not null check (day_of_week between 0 and 6),
  start_time time not null,
  end_time time not null,
  is_recurring boolean not null default true,
  created_at timestamptz not null default now(),
  check (start_time < end_time)
);

create table if not exists public.provider_exceptions (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.profiles(user_id) on delete cascade,
  exception_date date not null,
  start_time time,
  end_time time,
  is_unavailable boolean not null default true,
  reason text,
  created_at timestamptz not null default now(),
  check (start_time is null or end_time is null or start_time < end_time)
);

alter table public.tickets
  add column if not exists scheduled_at timestamptz;

create index if not exists idx_provider_availability_provider_day
  on public.provider_availability(provider_id, day_of_week, start_time);

create index if not exists idx_provider_exceptions_provider_date
  on public.provider_exceptions(provider_id, exception_date);

alter table public.provider_availability enable row level security;
alter table public.provider_exceptions enable row level security;

drop policy if exists "provider_availability_select_authenticated" on public.provider_availability;
create policy "provider_availability_select_authenticated"
  on public.provider_availability
  for select
  to authenticated
  using (true);

drop policy if exists "provider_availability_insert_provider_only" on public.provider_availability;
create policy "provider_availability_insert_provider_only"
  on public.provider_availability
  for insert
  to authenticated
  with check (
    provider_id = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.user_id = auth.uid()
        and p.role_text = 'provider'
    )
  );

drop policy if exists "provider_availability_update_provider_only" on public.provider_availability;
create policy "provider_availability_update_provider_only"
  on public.provider_availability
  for update
  to authenticated
  using (provider_id = auth.uid())
  with check (provider_id = auth.uid());

drop policy if exists "provider_availability_delete_provider_only" on public.provider_availability;
create policy "provider_availability_delete_provider_only"
  on public.provider_availability
  for delete
  to authenticated
  using (provider_id = auth.uid());

drop policy if exists "provider_exceptions_select_authenticated" on public.provider_exceptions;
create policy "provider_exceptions_select_authenticated"
  on public.provider_exceptions
  for select
  to authenticated
  using (true);

drop policy if exists "provider_exceptions_insert_provider_only" on public.provider_exceptions;
create policy "provider_exceptions_insert_provider_only"
  on public.provider_exceptions
  for insert
  to authenticated
  with check (provider_id = auth.uid());

drop policy if exists "provider_exceptions_update_provider_only" on public.provider_exceptions;
create policy "provider_exceptions_update_provider_only"
  on public.provider_exceptions
  for update
  to authenticated
  using (provider_id = auth.uid())
  with check (provider_id = auth.uid());

drop policy if exists "provider_exceptions_delete_provider_only" on public.provider_exceptions;
create policy "provider_exceptions_delete_provider_only"
  on public.provider_exceptions
  for delete
  to authenticated
  using (provider_id = auth.uid());
