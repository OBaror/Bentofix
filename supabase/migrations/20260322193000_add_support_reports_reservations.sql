-- Ajout des modules: Support admin, signalements locataires (malus), reservations premium

create table if not exists public.tenant_reports (
  id uuid primary key default gen_random_uuid(),
  tenant_user_id uuid not null,
  reported_by_user_id uuid not null,
  ticket_id uuid,
  issue_type text not null check (issue_type in ('degradation', 'bruit', 'impaye')),
  severity int not null check (severity between 1 and 5),
  details text,
  created_at timestamptz not null default now()
);

alter table public.tenant_reports
  add constraint tenant_reports_ticket_id_fkey
  foreign key (ticket_id) references public.tickets(id) on delete set null;

create index if not exists idx_tenant_reports_tenant_user_id on public.tenant_reports(tenant_user_id);
create index if not exists idx_tenant_reports_reported_by_user_id on public.tenant_reports(reported_by_user_id);
create index if not exists idx_tenant_reports_created_at on public.tenant_reports(created_at desc);

alter table public.tenant_reports enable row level security;

drop policy if exists "tenant_reports_select_related_users" on public.tenant_reports;
create policy "tenant_reports_select_related_users"
  on public.tenant_reports
  for select
  to authenticated
  using (
    tenant_user_id = auth.uid()
    or reported_by_user_id = auth.uid()
    or exists (
      select 1
      from public.profiles p
      where (
          p.id::text = auth.uid()::text
          or coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        and (
          lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = 'admin'
          or lower(coalesce(to_jsonb(p) ->> 'role', '')) = 'proprietaire'
          or lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = 'provider'
        )
    )
  );

drop policy if exists "tenant_reports_insert_owner_provider_admin" on public.tenant_reports;
create policy "tenant_reports_insert_owner_provider_admin"
  on public.tenant_reports
  for insert
  to authenticated
  with check (
    reported_by_user_id = auth.uid()
    and exists (
      select 1
      from public.profiles p
      where (
          p.id::text = auth.uid()::text
          or coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        and (
          lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = 'admin'
          or lower(coalesce(to_jsonb(p) ->> 'role', '')) = 'proprietaire'
          or lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = 'provider'
        )
    )
  );

create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  tenant_user_id uuid not null,
  service_type text not null check (service_type in ('salle_sport', 'parking', 'local_velo')),
  reservation_date date not null,
  time_slot text not null,
  status text not null default 'confirmee',
  notes text,
  created_at timestamptz not null default now(),
  unique (tenant_user_id, service_type, reservation_date, time_slot)
);

create index if not exists idx_reservations_tenant_user_id on public.reservations(tenant_user_id);
create index if not exists idx_reservations_date on public.reservations(reservation_date);

alter table public.reservations enable row level security;

drop policy if exists "reservations_select_own_or_admin" on public.reservations;
create policy "reservations_select_own_or_admin"
  on public.reservations
  for select
  to authenticated
  using (
    tenant_user_id = auth.uid()
    or exists (
      select 1
      from public.profiles p
      where (
          p.id::text = auth.uid()::text
          or coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        and lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = 'admin'
    )
  );

drop policy if exists "reservations_insert_own_or_admin" on public.reservations;
create policy "reservations_insert_own_or_admin"
  on public.reservations
  for insert
  to authenticated
  with check (
    tenant_user_id = auth.uid()
    or exists (
      select 1
      from public.profiles p
      where (
          p.id::text = auth.uid()::text
          or coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        and lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = 'admin'
    )
  );

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  sender_user_id uuid not null,
  message text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_support_messages_ticket_id on public.support_messages(ticket_id);
create index if not exists idx_support_messages_created_at on public.support_messages(created_at desc);

alter table public.support_messages enable row level security;

drop policy if exists "support_messages_select_related_users" on public.support_messages;
create policy "support_messages_select_related_users"
  on public.support_messages
  for select
  to authenticated
  using (
    sender_user_id = auth.uid()
    or exists (
      select 1
      from public.tickets t
      where t.id = support_messages.ticket_id
        and t.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.profiles p
      where (
          p.id::text = auth.uid()::text
          or coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        and (
          lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = 'admin'
          or lower(coalesce(to_jsonb(p) ->> 'role', '')) = 'proprietaire'
          or lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = 'provider'
        )
    )
  );

drop policy if exists "support_messages_insert_staff_or_admin" on public.support_messages;
create policy "support_messages_insert_staff_or_admin"
  on public.support_messages
  for insert
  to authenticated
  with check (
    sender_user_id = auth.uid()
    and exists (
      select 1
      from public.profiles p
      where (
          p.id::text = auth.uid()::text
          or coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        and (
          lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = 'admin'
          or lower(coalesce(to_jsonb(p) ->> 'role', '')) = 'proprietaire'
          or lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = 'provider'
        )
    )
  );
