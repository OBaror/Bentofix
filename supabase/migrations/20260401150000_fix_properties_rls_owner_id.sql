begin;

alter table if exists public.properties enable row level security;

-- Remove any stale properties policies (including old expressions using p.user_id).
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

-- Keep SELECT permissive for authenticated users to avoid regressions while owner checks apply on writes.
create policy "properties_select_authenticated"
  on public.properties for select to authenticated
  using (true);

create policy "properties_insert_owner_or_admin"
  on public.properties for insert to authenticated
  with check (
    owner_id = auth.uid()
    or exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and lower(coalesce(to_jsonb(p) ->> 'role_text', '')) in ('admin', 'super_admin')
    )
  );

create policy "properties_update_owner_or_admin"
  on public.properties for update to authenticated
  using (
    owner_id = auth.uid()
    or exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and lower(coalesce(to_jsonb(p) ->> 'role_text', '')) in ('admin', 'super_admin')
    )
  )
  with check (
    owner_id = auth.uid()
    or exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and lower(coalesce(to_jsonb(p) ->> 'role_text', '')) in ('admin', 'super_admin')
    )
  );

create policy "properties_delete_owner_or_admin"
  on public.properties for delete to authenticated
  using (
    owner_id = auth.uid()
    or exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and lower(coalesce(to_jsonb(p) ->> 'role_text', '')) in ('admin', 'super_admin')
    )
  );

notify pgrst, 'reload schema';
notify pgrst, 'reload policies';

commit;
