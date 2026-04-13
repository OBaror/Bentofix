begin;

alter table public.applications
  add column if not exists lease_terminated_at timestamptz,
  add column if not exists lease_termination_reason text;

create index if not exists idx_applications_lease_terminated_at
  on public.applications(lease_terminated_at);

create or replace function public.owner_terminate_application_lease(
  p_application_id uuid,
  p_exit_date date default current_date,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_application public.applications%rowtype;
  v_property_title text;
  v_exit_date date := coalesce(p_exit_date, current_date);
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

  if v_application.status <> 'lease_signed' then
    raise exception 'LEASE_NOT_ACTIVE';
  end if;

  if v_application.lease_start_date is not null and v_exit_date < v_application.lease_start_date then
    raise exception 'EXIT_DATE_BEFORE_LEASE_START';
  end if;

  update public.applications
  set status = 'rejected',
      retraction_deadline = null,
      fully_accepted_at = null,
      lease_end_date = case
        when lease_end_date is null then v_exit_date
        else least(lease_end_date, v_exit_date)
      end,
      lease_terminated_at = now(),
      lease_termination_reason = nullif(trim(coalesce(p_reason, '')), '')
  where id = v_application.id;

  perform public.sync_application_booking_state(v_application.id);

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
    v_application.tenant_id,
    'Fin de bail confirmée',
    'Le propriétaire a clôturé votre occupation pour "' || coalesce(v_property_title, 'ce bien') || '" à compter du ' || to_char(v_exit_date, 'DD/MM/YYYY') || case when nullif(trim(coalesce(p_reason, '')), '') is not null then '. Motif: ' || trim(p_reason) else '.' end,
    'application',
    '/tenant/applications/' || v_application.id::text,
    false
  );
end;
$$;

grant execute on function public.owner_terminate_application_lease(uuid, date, text) to authenticated;

notify pgrst, 'reload schema';

commit;