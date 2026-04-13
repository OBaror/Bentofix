begin;

create extension if not exists pgcrypto;

create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references auth.users(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'submitted',
  entry_date date not null,
  duration_months integer not null default 12,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint applications_status_chk
    check (status in ('submitted', 'under_review', 'lease_signed', 'rejected')),
  constraint applications_duration_months_chk
    check (duration_months >= 1 and duration_months <= 240)
);

create unique index if not exists uidx_applications_active_tenant_property
  on public.applications (tenant_id, property_id)
  where status not in ('rejected');

create index if not exists idx_applications_property_status
  on public.applications(property_id, status);

create index if not exists idx_applications_tenant_status
  on public.applications(tenant_id, status);

create index if not exists idx_applications_owner_status
  on public.applications(owner_id, status);

alter table public.applications enable row level security;

drop policy if exists applications_select on public.applications;
create policy applications_select
  on public.applications for select to authenticated
  using (
    tenant_id = auth.uid()
    or owner_id = auth.uid()
    or exists (
      select 1
      from public.profiles pr
      where pr.id::text = auth.uid()::text
        and coalesce(to_jsonb(pr) ->> 'role_text', '') in ('admin', 'super_admin')
    )
  );

drop policy if exists applications_insert_tenant on public.applications;
create policy applications_insert_tenant
  on public.applications for insert to authenticated
  with check (tenant_id = auth.uid());

drop policy if exists applications_update_owner_admin on public.applications;
create policy applications_update_owner_admin
  on public.applications for update to authenticated
  using (
    owner_id = auth.uid()
    or exists (
      select 1
      from public.profiles pr
      where pr.id::text = auth.uid()::text
        and coalesce(to_jsonb(pr) ->> 'role_text', '') in ('admin', 'super_admin')
    )
  )
  with check (
    owner_id = auth.uid()
    or exists (
      select 1
      from public.profiles pr
      where pr.id::text = auth.uid()::text
        and coalesce(to_jsonb(pr) ->> 'role_text', '') in ('admin', 'super_admin')
    )
  );

create or replace function public.set_application_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_application_updated_at on public.applications;
create trigger trg_application_updated_at
  before update on public.applications
  for each row execute function public.set_application_updated_at();

notify pgrst, 'reload schema';

commit;
