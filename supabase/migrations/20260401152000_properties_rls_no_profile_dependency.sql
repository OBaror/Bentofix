begin;

alter table if exists public.properties enable row level security;

-- Hard reset policies on properties to remove any legacy references (e.g. p.user_id)
-- and avoid dependency on profiles schema variants.
do $$
declare
  p record;
begin
  for p in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'properties'
  loop
    execute format('drop policy if exists %I on public.properties', p.policyname);
  end loop;
end $$;

-- Keep reads open for authenticated users to avoid blocking dependent flows.
create policy "properties_select_authenticated"
  on public.properties for select to authenticated
  using (true);

-- Owner-only write policies without profiles joins.
create policy "properties_insert_owner"
  on public.properties for insert to authenticated
  with check (owner_id = auth.uid());

create policy "properties_update_owner"
  on public.properties for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

create policy "properties_delete_owner"
  on public.properties for delete to authenticated
  using (owner_id = auth.uid());

notify pgrst, 'reload schema';
notify pgrst, 'reload policies';

commit;
