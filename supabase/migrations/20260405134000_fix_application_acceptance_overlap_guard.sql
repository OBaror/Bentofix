begin;

create or replace function public.application_reservation_conflicts(
  p_property_id uuid,
  p_start_date date,
  p_end_date date default null,
  p_excluded_application_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_effective_end_date date := coalesce(p_end_date, 'infinity'::date);
begin
  if p_property_id is null or p_start_date is null then
    return false;
  end if;

  if exists (
    select 1
    from public.applications a
    where a.property_id = p_property_id
      and a.status in ('fully_accepted', 'lease_signed')
      and (p_excluded_application_id is null or a.id <> p_excluded_application_id)
      and coalesce(a.lease_start_date, a.key_handover_date) is not null
      and daterange(
        coalesce(a.lease_start_date, a.key_handover_date),
        coalesce(a.lease_end_date, 'infinity'::date),
        '[]'
      ) && daterange(p_start_date, v_effective_end_date, '[]')
  ) then
    return true;
  end if;

  if exists (
    select 1
    from public.bookings b
    where b.property_id = p_property_id
      and b.status = 'confirmed'
      and (p_excluded_application_id is null or b.application_id is distinct from p_excluded_application_id)
      and b.start_date is not null
      and daterange(
        b.start_date,
        coalesce(b.end_date, 'infinity'::date),
        '[]'
      ) && daterange(p_start_date, v_effective_end_date, '[]')
  ) then
    return true;
  end if;

  return false;
end;
$$;

grant execute on function public.application_reservation_conflicts(uuid, date, date, uuid) to authenticated;

create or replace function public.validate_application_business_rules()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_verified_count integer;
  v_non_verified_count integer;
  v_start_date date;
  v_effective_end_date date;
begin
  if new.status in ('accepted', 'fully_accepted', 'lease_signed') then
    select
      count(*) filter (
        where rd.doc_type in ('identity', 'payslip', 'tax_notice')
          and rd.status = 'verified'
      ),
      count(*) filter (
        where rd.doc_type in ('identity', 'payslip', 'tax_notice')
          and rd.status <> 'verified'
      )
    into v_verified_count, v_non_verified_count
    from public.rental_documents rd
    where rd.application_id = new.id;

    if coalesce(v_verified_count, 0) < 3 or coalesce(v_non_verified_count, 0) > 0 then
      raise exception 'APPLICATION_DOCUMENTS_NOT_VERIFIED';
    end if;
  end if;

  if new.status in ('fully_accepted', 'lease_signed') then
    v_start_date := coalesce(new.lease_start_date, new.key_handover_date);
    v_effective_end_date := coalesce(new.lease_end_date, public.compute_application_lease_end_date(v_start_date, new.duration_months));

    if v_start_date is null then
      raise exception 'KEY_HANDOVER_DATE_REQUIRED';
    end if;

    if (tg_op = 'INSERT' or coalesce(old.status, '') not in ('fully_accepted', 'lease_signed'))
       and new.key_handover_date is not null
       and new.key_handover_date < current_date then
      raise exception 'KEY_HANDOVER_DATE_IN_PAST';
    end if;

    if v_effective_end_date is null or v_effective_end_date <= v_start_date then
      raise exception 'INVALID_LEASE_WINDOW';
    end if;

    if public.application_reservation_conflicts(new.property_id, v_start_date, v_effective_end_date, new.id) then
      raise exception 'PROPERTY_ALREADY_RESERVED';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.owner_reopen_application(p_application_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_application public.applications%rowtype;
  v_property_title text;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  select *
  into v_application
  from public.applications a
  where a.id = p_application_id
  for update;

  if not found then
    raise exception 'APPLICATION_NOT_FOUND';
  end if;

  if v_application.owner_id <> v_uid then
    raise exception 'FORBIDDEN';
  end if;

  if v_application.status <> 'rejected' then
    raise exception 'APPLICATION_NOT_REJECTED';
  end if;

  if not public.property_accepts_candidature(
    v_application.property_id,
    coalesce(v_application.entry_date, current_date)
  ) then
    raise exception 'PROPERTY_ALREADY_RESERVED';
  end if;

  update public.applications
  set status = 'under_review'
  where id = v_application.id;

  select p.title
  into v_property_title
  from public.properties p
  where p.id = v_application.property_id;

  insert into public.notifications (
    user_id,
    title,
    message,
    type,
    link,
    is_read
  )
  values (
    v_application.tenant_id,
    'Votre candidature est relancee',
    'Bonne nouvelle: votre candidature pour "' || coalesce(v_property_title, 'ce bien') || '" est de nouveau en etude.',
    'application',
    '/tenant/applications/' || v_application.id::text,
    false
  );
end;
$$;

grant execute on function public.owner_reopen_application(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;