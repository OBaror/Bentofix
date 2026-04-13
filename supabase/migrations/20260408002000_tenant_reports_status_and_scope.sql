alter table public.tenant_reports
  add column if not exists report_status text,
  add column if not exists acknowledged_at timestamptz,
  add column if not exists acknowledged_by_user_id uuid,
  add column if not exists resolved_at timestamptz,
  add column if not exists resolved_by_user_id uuid;

update public.tenant_reports
set report_status = case
  when coalesce(resolved_at, acknowledged_at) is not null and resolved_at is not null then 'resolved'
  when acknowledged_at is not null then 'acknowledged'
  else 'submitted'
end
where report_status is null;

alter table public.tenant_reports
  alter column report_status set default 'submitted';

alter table public.tenant_reports
  alter column report_status set not null;

alter table public.tenant_reports
  drop constraint if exists tenant_reports_report_status_check;

alter table public.tenant_reports
  add constraint tenant_reports_report_status_check
  check (report_status in ('submitted', 'acknowledged', 'resolved'));

create index if not exists idx_tenant_reports_report_status
  on public.tenant_reports(report_status);

drop policy if exists "tenant_reports_select_by_bentoscore_visibility" on public.tenant_reports;
create policy "tenant_reports_select_by_bentoscore_visibility"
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
          lower(coalesce(to_jsonb(p) ->> 'role_text', '')) in ('admin', 'super_admin')
          or lower(coalesce(to_jsonb(p) ->> 'role', '')) = 'admin'
        )
    )
    or exists (
      select 1
      from public.tickets t
      where t.id = tenant_reports.ticket_id
        and (
          coalesce(to_jsonb(t) ->> 'user_id', '') = auth.uid()::text
          or coalesce(to_jsonb(t) ->> 'owner_id', '') = auth.uid()::text
          or coalesce(to_jsonb(t) ->> 'provider_id', '') = auth.uid()::text
        )
    )
  );

drop policy if exists "tenant_reports_insert_owner_provider_only" on public.tenant_reports;
create policy "tenant_reports_insert_related_users_only"
  on public.tenant_reports
  for insert
  to authenticated
  with check (
    reported_by_user_id = auth.uid()
    and tenant_user_id <> auth.uid()
    and ticket_id is not null
    and exists (
      select 1
      from public.tickets t
      where t.id = tenant_reports.ticket_id
        and (
          coalesce(to_jsonb(t) ->> 'user_id', '') = tenant_reports.tenant_user_id::text
          or coalesce(to_jsonb(t) ->> 'owner_id', '') = tenant_reports.tenant_user_id::text
          or coalesce(to_jsonb(t) ->> 'provider_id', '') = tenant_reports.tenant_user_id::text
        )
        and (
          coalesce(to_jsonb(t) ->> 'user_id', '') = auth.uid()::text
          or coalesce(to_jsonb(t) ->> 'owner_id', '') = auth.uid()::text
          or coalesce(to_jsonb(t) ->> 'provider_id', '') = auth.uid()::text
        )
    )
  );

drop policy if exists "tenant_reports_update_admin_only" on public.tenant_reports;
create policy "tenant_reports_update_admin_only"
  on public.tenant_reports
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.profiles p
      where (
          p.id::text = auth.uid()::text
          or coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        and (
          lower(coalesce(to_jsonb(p) ->> 'role_text', '')) in ('admin', 'super_admin')
          or lower(coalesce(to_jsonb(p) ->> 'role', '')) = 'admin'
        )
    )
  )
  with check (
    exists (
      select 1
      from public.profiles p
      where (
          p.id::text = auth.uid()::text
          or coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        and (
          lower(coalesce(to_jsonb(p) ->> 'role_text', '')) in ('admin', 'super_admin')
          or lower(coalesce(to_jsonb(p) ->> 'role', '')) = 'admin'
        )
    )
  );

notify pgrst, 'reload schema';