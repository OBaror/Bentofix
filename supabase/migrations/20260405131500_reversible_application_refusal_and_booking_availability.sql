begin;

create or replace function public.property_accepts_candidature(
  p_property_id uuid,
  p_desired_date date default current_date
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_latest_end_date date;
begin
  if p_property_id is null then
    return false;
  end if;

  select max(blocked_until)
  into v_latest_end_date
  from (
    select a.lease_end_date as blocked_until
    from public.applications a
    where a.property_id = p_property_id
      and a.status in ('fully_accepted', 'lease_signed')

    union all

    select b.end_date as blocked_until
    from public.bookings b
    where b.property_id = p_property_id
      and b.status = 'confirmed'
  ) blocked_periods;

  if v_latest_end_date is null then
    return true;
  end if;

  return p_desired_date > v_latest_end_date;
end;
$$;

create or replace function public.close_rival_candidatures(
  p_application_id uuid,
  p_property_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_property_title text;
begin
  select p.title
  into v_property_title
  from public.properties p
  where p.id = p_property_id;

  update public.applications
  set status = 'under_review'
  where property_id = p_property_id
    and id <> p_application_id
    and status in ('submitted', 'under_review', 'accepted');

  insert into public.notifications (
    user_id,
    title,
    message,
    type,
    link,
    is_read
  )
  select
    a.tenant_id,
    'Candidature toujours en attente',
    'Un autre dossier a ete retenu provisoirement pour "' || coalesce(v_property_title, 'ce bien') || '". '
      || 'Votre candidature reste en etude tant que la periode de retractation n''est pas terminee.',
    'application',
    '/tenant/applications/' || a.id::text,
    false
  from public.applications a
  where a.property_id = p_property_id
    and a.id <> p_application_id
    and a.status in ('submitted', 'under_review', 'accepted');
end;
$$;

create or replace function public.finalize_rival_candidatures_after_lease_signed(
  p_application_id uuid,
  p_property_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_property_title text;
begin
  select p.title
  into v_property_title
  from public.properties p
  where p.id = p_property_id;

  insert into public.notifications (
    user_id,
    title,
    message,
    type,
    link,
    is_read
  )
  with rejected_rows as (
    update public.applications
    set status = 'rejected'
    where property_id = p_property_id
      and id <> p_application_id
      and status in ('submitted', 'under_review', 'accepted')
    returning id, tenant_id
  )
  select
    r.tenant_id,
    'Candidature non retenue',
    'La reservation pour "' || coalesce(v_property_title, 'ce bien') || '" a ete confirmee pour un autre locataire. '
      || 'Votre candidature n''a finalement pas ete retenue.',
    'application',
    '/tenant/applications/' || r.id::text,
    false
  from rejected_rows r;
end;
$$;

create or replace function public.resolve_expired_retractions()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_application record;
  updated_count integer := 0;
begin
  for v_application in
    update public.applications
    set status = 'lease_signed'
    where status = 'fully_accepted'
      and retraction_deadline is not null
      and retraction_deadline < now()
    returning id, property_id
  loop
    updated_count := updated_count + 1;
    perform public.finalize_rival_candidatures_after_lease_signed(v_application.id, v_application.property_id);
  end loop;

  return updated_count;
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

  if exists (
    select 1
    from public.applications a
    where a.property_id = v_application.property_id
      and a.id <> v_application.id
      and a.status in ('fully_accepted', 'lease_signed')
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