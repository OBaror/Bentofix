begin;

alter table public.rental_documents
  add column if not exists owner_signed_at timestamptz,
  add column if not exists owner_signed_by uuid references auth.users(id) on delete set null,
  add column if not exists tenant_signed_at timestamptz,
  add column if not exists tenant_signed_by uuid references auth.users(id) on delete set null;

update public.rental_documents rd
set owner_signed_at = coalesce(rd.owner_signed_at, a.fully_accepted_at, now()),
    owner_signed_by = coalesce(rd.owner_signed_by, a.owner_id)
from public.applications a
where rd.application_id = a.id
  and rd.doc_type = 'lease'
  and a.status in ('fully_accepted', 'lease_signed')
  and (rd.owner_signed_at is null or rd.owner_signed_by is null);

update public.rental_documents rd
set tenant_signed_at = coalesce(rd.tenant_signed_at, now()),
    tenant_signed_by = coalesce(rd.tenant_signed_by, a.tenant_id)
from public.applications a
where rd.application_id = a.id
  and rd.doc_type = 'lease'
  and a.status = 'lease_signed'
  and (rd.tenant_signed_at is null or rd.tenant_signed_by is null);

create or replace function public.notify_tenant_accepted(
  p_tenant_id uuid,
  p_property_title text,
  p_key_handover_date date,
  p_application_id uuid
)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (
    user_id, title, message, type, link, is_read
  ) values (
    p_tenant_id,
    'Bail pret a signer',
    'Votre candidature pour "' ||
      coalesce(p_property_title, 'le bien') ||
      '" a ete acceptee. Le bail est disponible dans votre espace et deja signe par le proprietaire. Remise des cles prevue le ' ||
      to_char(p_key_handover_date, 'DD/MM/YYYY') || '.',
    'application',
    '/tenant/applications/' || p_application_id::text,
    false
  );
end;
$$;

create or replace function public.owner_finalize_application_acceptance(
  p_application_id uuid,
  p_key_handover_date date
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_application public.applications%rowtype;
  v_lease_end_date date;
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

  if v_application.status <> 'accepted' then
    raise exception 'APPLICATION_NOT_READY_FOR_FINAL_ACCEPTANCE';
  end if;

  if p_key_handover_date is null then
    raise exception 'KEY_HANDOVER_DATE_REQUIRED';
  end if;

  if p_key_handover_date < current_date then
    raise exception 'KEY_HANDOVER_DATE_IN_PAST';
  end if;

  v_lease_end_date := public.compute_application_lease_end_date(p_key_handover_date, v_application.duration_months);

  update public.applications
  set status = 'fully_accepted',
      key_handover_date = p_key_handover_date,
      retraction_deadline = now() + interval '7 days',
      fully_accepted_at = now(),
      lease_start_date = p_key_handover_date,
      lease_end_date = v_lease_end_date
  where id = p_application_id;

  perform public.sync_application_booking_state(v_application.id);

  update public.rental_documents
  set owner_signed_at = coalesce(owner_signed_at, now()),
      owner_signed_by = coalesce(owner_signed_by, v_uid),
      status = 'verified',
      reviewed_by = coalesce(reviewed_by, v_uid),
      reviewed_at = coalesce(reviewed_at, now())
  where application_id = v_application.id
    and doc_type = 'lease';

  perform public.close_rival_candidatures(v_application.id, v_application.property_id);

  select p.title
  into v_property_title
  from public.properties p
  where p.id = v_application.property_id;

  perform public.notify_tenant_accepted(
    v_application.tenant_id,
    v_property_title,
    p_key_handover_date,
    v_application.id
  );
end;
$$;

grant execute on function public.owner_finalize_application_acceptance(uuid, date) to authenticated;

create or replace function public.tenant_sign_application_lease(p_application_id uuid)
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
  from public.applications
  where id = p_application_id
  for update;

  if not found then
    raise exception 'APPLICATION_NOT_FOUND';
  end if;

  if v_application.tenant_id <> v_uid then
    raise exception 'NOT_AUTHORIZED';
  end if;

  if v_application.status = 'lease_signed' then
    return;
  end if;

  if v_application.status <> 'fully_accepted' then
    raise exception 'LEASE_NOT_READY';
  end if;

  update public.applications
  set status = 'lease_signed'
  where id = v_application.id;

  perform public.sync_application_booking_state(v_application.id);

  update public.rental_documents
  set tenant_signed_at = coalesce(tenant_signed_at, now()),
      tenant_signed_by = coalesce(tenant_signed_by, v_uid),
      status = 'verified'
  where application_id = v_application.id
    and doc_type = 'lease';

  select coalesce(title, formatted_address, address, 'ce bien')
  into v_property_title
  from public.properties
  where id = v_application.property_id;

  insert into public.notifications (
    user_id,
    title,
    message,
    type,
    link,
    is_read
  ) values (
    v_application.owner_id,
    'Bail signe par le locataire',
    'Le bail a ete signe pour "' || coalesce(v_property_title, 'ce bien') || '".',
    'application',
    '/owner/applications/' || v_application.id::text,
    false
  );
end;
$$;

grant execute on function public.tenant_sign_application_lease(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;