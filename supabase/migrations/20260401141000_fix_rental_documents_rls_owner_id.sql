begin;

alter table public.rental_documents enable row level security;

-- Drop every existing policy to remove stale definitions (including ones using p.user_id).
do $$
declare
  p record;
begin
  for p in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'rental_documents'
  loop
    execute format('drop policy if exists %I on public.rental_documents', p.policyname);
  end loop;
end $$;

-- Tenant insert own documents.
create policy "rental_documents_insert_own"
  on public.rental_documents for insert to authenticated
  with check (
    auth.uid() = tenant_user_id
  );

-- Tenant can read own docs; owner can read docs linked to their property.
create policy "rental_documents_select_related"
  on public.rental_documents for select to authenticated
  using (
    auth.uid() = tenant_user_id
    or exists (
      select 1
      from public.properties p
      where p.id = rental_documents.property_id
        and p.owner_id = auth.uid()
    )
  );

-- Tenant can delete own docs.
create policy "rental_documents_delete_own"
  on public.rental_documents for delete to authenticated
  using (
    auth.uid() = tenant_user_id
  );

-- Owner can update docs tied to their properties.
create policy "rental_documents_owner_update"
  on public.rental_documents for update to authenticated
  using (
    exists (
      select 1
      from public.properties p
      where p.id = rental_documents.property_id
        and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from public.properties p
      where p.id = rental_documents.property_id
        and p.owner_id = auth.uid()
    )
  );

notify pgrst, 'reload policies';

commit;
