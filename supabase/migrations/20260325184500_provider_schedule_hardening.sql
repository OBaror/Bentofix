-- Harden provider scheduling schema (idempotent)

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

create unique index if not exists uq_provider_availability_slot
  on public.provider_availability(provider_id, day_of_week, start_time, end_time, is_recurring);

create index if not exists idx_provider_availability_provider_day_start
  on public.provider_availability(provider_id, day_of_week, start_time);

create index if not exists idx_provider_exceptions_provider_date
  on public.provider_exceptions(provider_id, exception_date);
