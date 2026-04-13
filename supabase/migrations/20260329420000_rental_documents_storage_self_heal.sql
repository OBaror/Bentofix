begin;

insert into storage.buckets (id, name, public)
values ('rental-documents', 'rental-documents', false)
on conflict (id) do nothing;

drop policy if exists "rental_documents_read" on storage.objects;
create policy "rental_documents_read"
  on storage.objects for select to authenticated
  using (bucket_id = 'rental-documents');

drop policy if exists "rental_documents_upload" on storage.objects;
create policy "rental_documents_upload"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'rental-documents'
    and auth.role() = 'authenticated'
  );

drop policy if exists "rental_documents_update" on storage.objects;
create policy "rental_documents_update"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'rental-documents'
    and owner = auth.uid()
  )
  with check (
    bucket_id = 'rental-documents'
    and owner = auth.uid()
  );

drop policy if exists "rental_documents_delete" on storage.objects;
create policy "rental_documents_delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'rental-documents'
    and owner = auth.uid()
  );

commit;