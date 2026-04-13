begin;

drop policy if exists "maintenance_tickets_delete_admin" on public.maintenance_tickets;
drop policy if exists "maintenance_tickets_delete_tenant_admin" on public.maintenance_tickets;

create policy "maintenance_tickets_delete_tenant_admin"
  on public.maintenance_tickets for delete to authenticated
  using (
    tenant_id = auth.uid()
    or exists (
      select 1
      from public.profiles pr
      where (
          pr.id::text = auth.uid()::text
          or coalesce(to_jsonb(pr) ->> 'user_id', '') = auth.uid()::text
        )
        and coalesce(to_jsonb(pr) ->> 'role_text', '') in ('admin', 'super_admin')
    )
  );

notify pgrst, 'reload schema';

commit;