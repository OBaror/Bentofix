begin;

do $$
begin
  insert into storage.buckets (id, name, public)
  values ('ticket-photos', 'ticket-photos', true)
  on conflict (id) do update set
    public = true,
    updated_at = now();
exception when others then
  null;
end $$;

do $$
begin
  insert into storage.buckets (id, name, public)
  values ('ticket-attachments', 'ticket-attachments', true)
  on conflict (id) do update set
    public = true,
    updated_at = now();
exception when others then
  null;
end $$;

do $$
begin
  alter table storage.objects enable row level security;
exception when others then
  null;
end $$;

do $$
begin
  drop policy if exists "Anyone can view ticket photos" on storage.objects;
exception when others then
  null;
end $$;

do $$
begin
  drop policy if exists "Authenticated users can upload ticket photos" on storage.objects;
exception when others then
  null;
end $$;

do $$
begin
  drop policy if exists "ticket_photos_public_read" on storage.objects;
exception when others then
  null;
end $$;

do $$
begin
  drop policy if exists "ticket_photos_authenticated_insert" on storage.objects;
exception when others then
  null;
end $$;

do $$
begin
  drop policy if exists "ticket_attachments_public_read" on storage.objects;
exception when others then
  null;
end $$;

do $$
begin
  drop policy if exists "ticket_attachments_authenticated_insert" on storage.objects;
exception when others then
  null;
end $$;

create policy "ticket_photos_public_read"
on storage.objects for select
using (bucket_id = 'ticket-photos');

create policy "ticket_photos_authenticated_insert"
on storage.objects for insert to authenticated
with check (bucket_id = 'ticket-photos' and auth.role() = 'authenticated');

create policy "ticket_attachments_public_read"
on storage.objects for select
using (bucket_id = 'ticket-attachments');

create policy "ticket_attachments_authenticated_insert"
on storage.objects for insert to authenticated
with check (bucket_id = 'ticket-attachments' and auth.role() = 'authenticated');

notify pgrst, 'reload schema';

commit;