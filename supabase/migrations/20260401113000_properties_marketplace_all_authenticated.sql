begin;

alter table public.properties enable row level security;

drop policy if exists "properties_select_owner_or_tenant" on public.properties;
create policy "properties_select_owner_or_tenant"
  on public.properties for select to authenticated
  using (true);

notify pgrst, 'reload schema';
notify pgrst, 'reload policies';

commit;
