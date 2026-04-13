begin;

create or replace function public.tenant_has_service_access(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.bookings b
    join public.applications a
      on a.tenant_id = b.tenant_user_id
     and a.property_id = b.property_id
     and a.status = 'lease_signed'
    where b.tenant_user_id = p_tenant_id
      and b.status = 'confirmed'
      and current_date <= b.end_date
      and (
        not exists (
          select 1
          from public.transactions t_required
          where t_required.booking_id = b.id
            and t_required.type in ('acompte', 'caution')
        )
        or exists (
          select 1
          from public.transactions t_paid
          where t_paid.booking_id = b.id
            and t_paid.type in ('acompte', 'caution')
            and t_paid.status = 'paid'
        )
      )
  );
$$;

revoke all on function public.tenant_has_service_access(uuid) from public;
grant execute on function public.tenant_has_service_access(uuid) to authenticated;

create or replace function public.can_access_provider_marketplace(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.tenant_has_service_access(p_tenant_id);
$$;

revoke all on function public.can_access_provider_marketplace(uuid) from public;
grant execute on function public.can_access_provider_marketplace(uuid) to authenticated;

create or replace function public.can_search_providers(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.tenant_has_service_access(p_user_id);
$$;

revoke all on function public.can_search_providers(uuid) from public;
grant execute on function public.can_search_providers(uuid) to authenticated;

create or replace function public.enforce_tenant_active_booking_for_ticket()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_is_tenant boolean;
  v_booking record;
begin
  v_is_tenant := public.has_platform_role(new.user_id, array['locataire', 'tenant']);

  if not v_is_tenant then
    return new;
  end if;

  select b.id, b.property_id, b.owner_id
  into v_booking
  from public.bookings b
  join public.applications a
    on a.tenant_id = b.tenant_user_id
   and a.property_id = b.property_id
   and a.status = 'lease_signed'
  where b.tenant_user_id = new.user_id
    and b.status = 'confirmed'
    and current_date <= b.end_date
    and (
      not exists (
        select 1
        from public.transactions t_required
        where t_required.booking_id = b.id
          and t_required.type in ('acompte', 'caution')
      )
      or exists (
        select 1
        from public.transactions t_paid
        where t_paid.booking_id = b.id
          and t_paid.type in ('acompte', 'caution')
          and t_paid.status = 'paid'
      )
    )
  order by b.start_date desc
  limit 1;

  if v_booking.property_id is null then
    raise exception 'Maintenance disabled until lease is signed and deposit is paid';
  end if;

  if new.property_id is null then
    new.property_id := v_booking.property_id;
  elsif new.property_id <> v_booking.property_id then
    raise exception 'Ticket property does not match tenant active stay';
  end if;

  if new.owner_id is null then
    new.owner_id := v_booking.owner_id;
  end if;

  return new;
end;
$$;

create or replace function public.enforce_tenant_service_access_for_maintenance_ticket()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_booking record;
begin
  select b.id, b.property_id
  into v_booking
  from public.bookings b
  join public.applications a
    on a.tenant_id = b.tenant_user_id
   and a.property_id = b.property_id
   and a.status = 'lease_signed'
  where b.tenant_user_id = new.tenant_id
    and b.status = 'confirmed'
    and current_date <= b.end_date
    and (
      not exists (
        select 1
        from public.transactions t_required
        where t_required.booking_id = b.id
          and t_required.type in ('acompte', 'caution')
      )
      or exists (
        select 1
        from public.transactions t_paid
        where t_paid.booking_id = b.id
          and t_paid.type in ('acompte', 'caution')
          and t_paid.status = 'paid'
      )
    )
  order by b.start_date desc
  limit 1;

  if v_booking.property_id is null then
    raise exception 'Maintenance disabled until lease is signed and deposit is paid';
  end if;

  if new.property_id is null then
    new.property_id := v_booking.property_id;
  elsif new.property_id <> v_booking.property_id then
    raise exception 'Maintenance ticket property does not match tenant active stay';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_tenant_service_access_for_maintenance_ticket on public.maintenance_tickets;
create trigger trg_enforce_tenant_service_access_for_maintenance_ticket
before insert on public.maintenance_tickets
for each row
execute function public.enforce_tenant_service_access_for_maintenance_ticket();

commit;