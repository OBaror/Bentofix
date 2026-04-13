begin;

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  tenant_id uuid not null references auth.users(id) on delete cascade,
  rating integer not null,
  comment text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reviews_rating_range check (rating between 1 and 5),
  constraint reviews_unique_tenant_property unique (property_id, tenant_id)
);

create index if not exists idx_reviews_property_id on public.reviews(property_id);
create index if not exists idx_reviews_tenant_id on public.reviews(tenant_id);
create index if not exists idx_reviews_created_at on public.reviews(created_at desc);

create or replace function public.review_rating_delta(p_rating integer)
returns integer
language sql
immutable
set search_path = public
as $$
  select case p_rating
    when 5 then 10
    when 4 then 5
    when 3 then 0
    when 2 then -10
    when 1 then -20
    else 0
  end;
$$;

create or replace function public.compute_owner_bento_score(p_owner_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select least(100, greatest(0, 72 + coalesce(sum(public.review_rating_delta(r.rating)), 0)))::int
  from public.properties p
  left join public.reviews r on r.property_id = p.id
  where p.owner_id = p_owner_id;
$$;

create or replace function public.refresh_owner_bento_score(p_owner_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles pr
  set bento_score = public.compute_owner_bento_score(p_owner_id)
  where coalesce(
    nullif(to_jsonb(pr) ->> 'user_id', '')::uuid,
    nullif(to_jsonb(pr) ->> 'id', '')::uuid
  ) = p_owner_id;
end;
$$;

create or replace function public.can_review_property(
  p_property_id uuid,
  p_tenant_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.properties p
    join public.applications a on a.property_id = p.id
    where p.id = p_property_id
      and p.owner_id <> p_tenant_id
      and a.property_id = p_property_id
      and a.tenant_id = p_tenant_id
      and lower(coalesce(a.status, '')) = 'lease_signed'
  );
$$;

create or replace function public.trg_reviews_set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_reviews_set_updated_at on public.reviews;
create trigger trg_reviews_set_updated_at
before update on public.reviews
for each row
execute function public.trg_reviews_set_updated_at();

create or replace function public.trg_refresh_owner_bento_score_from_reviews()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  old_owner_id uuid;
  new_owner_id uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') and old.property_id is not null then
    select p.owner_id into old_owner_id
    from public.properties p
    where p.id = old.property_id;
  end if;

  if tg_op in ('INSERT', 'UPDATE') and new.property_id is not null then
    select p.owner_id into new_owner_id
    from public.properties p
    where p.id = new.property_id;
  end if;

  if old_owner_id is not null then
    perform public.refresh_owner_bento_score(old_owner_id);
  end if;

  if new_owner_id is not null and new_owner_id is distinct from old_owner_id then
    perform public.refresh_owner_bento_score(new_owner_id);
  end if;

  return null;
end;
$$;

drop trigger if exists trg_reviews_refresh_owner_bento_score on public.reviews;
create trigger trg_reviews_refresh_owner_bento_score
after insert or update or delete on public.reviews
for each row
execute function public.trg_refresh_owner_bento_score_from_reviews();

alter table public.reviews enable row level security;

drop policy if exists reviews_select_authenticated on public.reviews;
create policy reviews_select_authenticated
  on public.reviews for select to authenticated
  using (true);

drop policy if exists reviews_insert_eligible_tenant on public.reviews;
create policy reviews_insert_eligible_tenant
  on public.reviews for insert to authenticated
  with check (
    tenant_id = auth.uid()
    and public.can_review_property(property_id, tenant_id)
  );

drop policy if exists reviews_update_own on public.reviews;
create policy reviews_update_own
  on public.reviews for update to authenticated
  using (tenant_id = auth.uid())
  with check (
    tenant_id = auth.uid()
    and public.can_review_property(property_id, tenant_id)
  );

drop policy if exists reviews_delete_own on public.reviews;
create policy reviews_delete_own
  on public.reviews for delete to authenticated
  using (tenant_id = auth.uid());

update public.profiles pr
set bento_score = public.compute_owner_bento_score(
  coalesce(
    nullif(to_jsonb(pr) ->> 'user_id', '')::uuid,
    nullif(to_jsonb(pr) ->> 'id', '')::uuid
  )
)
where exists (
  select 1
  from public.properties p
  where p.owner_id = coalesce(
    nullif(to_jsonb(pr) ->> 'user_id', '')::uuid,
    nullif(to_jsonb(pr) ->> 'id', '')::uuid
  )
);

notify pgrst, 'reload schema';

commit;