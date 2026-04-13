begin;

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

commit;