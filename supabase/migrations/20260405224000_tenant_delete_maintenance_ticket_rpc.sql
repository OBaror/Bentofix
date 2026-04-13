begin;

create or replace function public.tenant_delete_maintenance_ticket(p_ticket_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_ticket public.maintenance_tickets%rowtype;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  select *
  into v_ticket
  from public.maintenance_tickets mt
  where mt.id = p_ticket_id
  for update;

  if not found then
    raise exception 'MAINTENANCE_TICKET_NOT_FOUND';
  end if;

  if v_ticket.tenant_id <> v_uid and not exists (
    select 1
    from public.profiles pr
    where (
        pr.id::text = v_uid::text
        or coalesce(to_jsonb(pr) ->> 'user_id', '') = v_uid::text
      )
      and coalesce(to_jsonb(pr) ->> 'role_text', '') in ('admin', 'super_admin')
  ) then
    raise exception 'FORBIDDEN';
  end if;

  delete from public.maintenance_tickets
  where id = v_ticket.id;
end;
$$;

grant execute on function public.tenant_delete_maintenance_ticket(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;