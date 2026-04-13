-- Owner compatibility patch
-- Fixes runtime issues seen in owner/admin UI:
-- - 404 on provider_services
-- - 400 on profiles filters/order and tickets.scheduled_at
-- - 500 on conversation_participants (policy recursion)

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- profiles compatibility
-- ---------------------------------------------------------------------------
alter table if exists public.profiles
  add column if not exists role_text text,
  add column if not exists bento_score integer;

update public.profiles
set bento_score = coalesce(bento_score, 72)
where bento_score is null;

-- Keep score in a valid range if not already constrained.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_bento_score_range'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_bento_score_range
      check (bento_score >= 0 and bento_score <= 100);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- tickets compatibility
-- ---------------------------------------------------------------------------
alter table if exists public.tickets
  add column if not exists scheduled_at timestamptz;

create index if not exists idx_tickets_owner_scheduled
  on public.tickets(owner_id, scheduled_at);

-- ---------------------------------------------------------------------------
-- provider services/reviews compatibility
-- ---------------------------------------------------------------------------
create table if not exists public.provider_services (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.profiles(id) on delete cascade,
  service_label text not null,
  category text not null,
  price decimal(10,2),
  is_standard boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (length(trim(service_label)) > 0),
  check (length(trim(category)) > 0),
  check (price is null or price >= 0),
  check ((is_standard = true and price is not null) or is_standard = false)
);

create unique index if not exists uq_provider_services_label
  on public.provider_services(provider_id, service_label, is_standard);

create index if not exists idx_provider_services_provider
  on public.provider_services(provider_id);

create index if not exists idx_provider_services_category
  on public.provider_services(category);

alter table public.provider_services enable row level security;

drop policy if exists "provider_services_provider_all" on public.provider_services;
create policy "provider_services_provider_all"
  on public.provider_services
  for all to authenticated
  using (
    exists (
      select 1
      from public.profiles p
      where p.id = provider_services.provider_id
        and (
          p.id = auth.uid()
          or coalesce(to_jsonb(p)->>'user_id', '') = auth.uid()::text
        )
    )
  )
  with check (
    exists (
      select 1
      from public.profiles p
      where p.id = provider_services.provider_id
        and (
          p.id = auth.uid()
          or coalesce(to_jsonb(p)->>'user_id', '') = auth.uid()::text
        )
    )
  );

drop policy if exists "provider_services_owner_read" on public.provider_services;
create policy "provider_services_owner_read"
  on public.provider_services
  for select to authenticated
  using (
    exists (
      select 1
      from public.profiles p
      where (
        p.id = auth.uid()
        or coalesce(to_jsonb(p)->>'user_id', '') = auth.uid()::text
      )
        and (
          p.role = 'proprietaire'
          or coalesce(to_jsonb(p)->>'role_text', '') in ('owner', 'proprietaire', 'admin')
        )
    )
  );

create table if not exists public.provider_reviews (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid references auth.users(id) on delete cascade not null,
  owner_id uuid references auth.users(id) on delete cascade not null,
  ticket_id uuid references public.tickets(id) on delete set null,
  rating integer not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);

create index if not exists idx_provider_reviews_provider_created
  on public.provider_reviews(provider_id, created_at desc);

alter table public.provider_reviews enable row level security;

drop policy if exists "provider_reviews_read_all" on public.provider_reviews;
create policy "provider_reviews_read_all"
  on public.provider_reviews
  for select to authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- messaging policy hardening: avoid recursive SELECT policy on same table
-- ---------------------------------------------------------------------------
alter table if exists public.conversation_participants enable row level security;

drop policy if exists "Participants can view participants" on public.conversation_participants;
create policy "Participants can view participants"
  on public.conversation_participants
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Participants can add participants" on public.conversation_participants;
create policy "Participants can add participants"
  on public.conversation_participants
  for insert to authenticated
  with check (
    auth.uid() is not null
  );

-- ---------------------------------------------------------------------------
-- seed minimal provider services when missing (safe/no-op if already seeded)
-- ---------------------------------------------------------------------------
insert into public.provider_services (provider_id, service_label, category, price, is_standard)
select p.id, 'Diagnostic', 'autre', 49, true
from public.profiles p
where coalesce(to_jsonb(p)->>'role_text', '') = 'provider'
  and not exists (
    select 1 from public.provider_services s where s.provider_id = p.id
  );
