-- Upgrade du module de reputation locataire (BentoScore)
-- Logique: Score = max(0, 100 - sum(severity * 5))

alter table public.tenant_reports
  add column if not exists tenant_id uuid,
  add column if not exists reported_by_id uuid,
  add column if not exists category text,
  add column if not exists description text;

update public.tenant_reports
set
  tenant_id = coalesce(tenant_id, tenant_user_id),
  reported_by_id = coalesce(reported_by_id, reported_by_user_id),
  category = coalesce(
    category,
    case issue_type
      when 'bruit' then 'bruit'
      when 'degradation' then 'degradation'
      when 'impaye' then 'retard'
      else 'autre'
    end
  ),
  description = coalesce(description, details);

alter table public.tenant_reports
  alter column tenant_id set not null,
  alter column reported_by_id set not null,
  alter column category set not null;

alter table public.tenant_reports
  drop constraint if exists tenant_reports_category_check;

alter table public.tenant_reports
  add constraint tenant_reports_category_check
  check (category in ('bruit', 'degradation', 'retard', 'autre'));

create or replace function public.sync_tenant_reports_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.tenant_user_id := coalesce(new.tenant_user_id, new.tenant_id);
  new.tenant_id := coalesce(new.tenant_id, new.tenant_user_id);

  new.reported_by_user_id := coalesce(new.reported_by_user_id, new.reported_by_id);
  new.reported_by_id := coalesce(new.reported_by_id, new.reported_by_user_id);

  new.details := coalesce(new.details, new.description);
  new.description := coalesce(new.description, new.details);

  if new.category is null then
    new.category := case new.issue_type
      when 'bruit' then 'bruit'
      when 'degradation' then 'degradation'
      when 'impaye' then 'retard'
      else 'autre'
    end;
  end if;

  if new.issue_type is null then
    new.issue_type := case
      when new.category in ('retard', 'autre') then 'impaye'
      else new.category
    end;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_tenant_reports_columns on public.tenant_reports;
create trigger trg_sync_tenant_reports_columns
before insert or update on public.tenant_reports
for each row
execute function public.sync_tenant_reports_columns();

create or replace function public.compute_bento_score(p_tenant_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select greatest(0, 100 - coalesce(sum(severity * 5), 0))::int
  from public.tenant_reports
  where tenant_user_id = p_tenant_id;
$$;

create or replace function public.refresh_tenant_bento_score(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
  set bento_score = public.compute_bento_score(p_tenant_id)
  where user_id = p_tenant_id;
end;
$$;

create or replace function public.trg_refresh_tenant_bento_score()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_tenant_bento_score(old.tenant_user_id);
  else
    perform public.refresh_tenant_bento_score(new.tenant_user_id);
    if tg_op = 'UPDATE' and old.tenant_user_id is distinct from new.tenant_user_id then
      perform public.refresh_tenant_bento_score(old.tenant_user_id);
    end if;
  end if;

  return null;
end;
$$;

drop trigger if exists trg_tenant_reports_refresh_bento_score on public.tenant_reports;
create trigger trg_tenant_reports_refresh_bento_score
after insert or update or delete on public.tenant_reports
for each row
execute function public.trg_refresh_tenant_bento_score();

-- Backfill scores existants
update public.profiles p
set bento_score = public.compute_bento_score(p.user_id)
where p.role = 'locataire';

-- Confidentialite et visibilite
alter table public.tenant_reports enable row level security;

drop policy if exists "tenant_reports_select_related_users" on public.tenant_reports;
drop policy if exists "tenant_reports_insert_owner_provider_admin" on public.tenant_reports;

drop policy if exists "tenant_reports_select_by_bentoscore_visibility" on public.tenant_reports;
create policy "tenant_reports_select_by_bentoscore_visibility"
  on public.tenant_reports
  for select
  to authenticated
  using (
    tenant_user_id = auth.uid()
    or exists (
      select 1
      from public.tickets t
      where coalesce(to_jsonb(t) ->> 'user_id', '') = tenant_reports.tenant_user_id::text
        and coalesce(to_jsonb(t) ->> 'owner_id', '') = auth.uid()::text
    )
    or exists (
      select 1
      from public.tickets t
      where coalesce(to_jsonb(t) ->> 'user_id', '') = tenant_reports.tenant_user_id::text
        and coalesce(to_jsonb(t) ->> 'provider_id', '') = auth.uid()::text
    )
  );

drop policy if exists "tenant_reports_insert_owner_provider_only" on public.tenant_reports;
create policy "tenant_reports_insert_owner_provider_only"
  on public.tenant_reports
  for insert
  to authenticated
  with check (
    reported_by_user_id = auth.uid()
    and ticket_id is not null
    and (
      exists (
        select 1
        from public.profiles p
        where (
            p.id::text = auth.uid()::text
            or coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
          )
          and lower(coalesce(to_jsonb(p) ->> 'role', '')) = 'proprietaire'
      )
      or exists (
        select 1
        from public.profiles p
        where (
            p.id::text = auth.uid()::text
            or coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
          )
          and lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = 'provider'
      )
    )
    and exists (
      select 1
      from public.tickets t
      where t.id = tenant_reports.ticket_id
        and coalesce(to_jsonb(t) ->> 'user_id', '') = tenant_reports.tenant_user_id::text
        and (
          coalesce(to_jsonb(t) ->> 'owner_id', '') = auth.uid()::text
          or coalesce(to_jsonb(t) ->> 'provider_id', '') = auth.uid()::text
        )
    )
  );
