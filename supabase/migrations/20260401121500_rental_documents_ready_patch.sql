begin;

create extension if not exists pgcrypto;

create table if not exists public.rental_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_user_id uuid not null,
  booking_id uuid,
  property_id uuid,
  doc_type text,
  document_type text,
  file_path text,
  status text not null default 'pending',
  rejection_reason text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.rental_documents
  add column if not exists tenant_user_id uuid,
  add column if not exists booking_id uuid,
  add column if not exists property_id uuid,
  add column if not exists doc_type text,
  add column if not exists document_type text,
  add column if not exists file_path text,
  add column if not exists status text,
  add column if not exists rejection_reason text,
  add column if not exists reviewed_by uuid,
  add column if not exists reviewed_at timestamptz,
  add column if not exists created_at timestamptz,
  add column if not exists updated_at timestamptz;

update public.rental_documents
set status = coalesce(status, 'pending')
where status is null;

update public.rental_documents
set created_at = coalesce(created_at, now())
where created_at is null;

update public.rental_documents
set updated_at = coalesce(updated_at, now())
where updated_at is null;

update public.rental_documents
set doc_type = case lower(coalesce(document_type, ''))
  when 'identite' then 'identity'
  when 'revenus' then 'payslip'
  when 'quittance' then 'tax_notice'
  when 'bail' then 'lease'
  else coalesce(doc_type, 'identity')
end
where doc_type is null;

update public.rental_documents
set document_type = case lower(coalesce(doc_type, ''))
  when 'identity' then 'identite'
  when 'payslip' then 'revenus'
  when 'tax_notice' then 'quittance'
  when 'devis' then 'devis'
  when 'facture' then 'facture'
  when 'lease' then 'bail'
  else coalesce(document_type, 'identite')
end
where document_type is null;

alter table public.rental_documents drop constraint if exists rental_documents_status_check;
alter table public.rental_documents add constraint rental_documents_status_check
  check (status in ('pending', 'verified', 'rejected'));

alter table public.rental_documents drop constraint if exists rental_documents_doc_type_check;
alter table public.rental_documents add constraint rental_documents_doc_type_check
  check (doc_type in ('identity', 'payslip', 'tax_notice', 'devis', 'facture', 'lease'));

alter table public.rental_documents drop constraint if exists rental_documents_document_type_check;
alter table public.rental_documents add constraint rental_documents_document_type_check
  check (document_type in ('identite', 'revenus', 'quittance', 'devis', 'facture', 'bail'));

create index if not exists idx_rental_documents_tenant_user_id on public.rental_documents(tenant_user_id);
create index if not exists idx_rental_documents_property_id on public.rental_documents(property_id);
create index if not exists idx_rental_documents_status on public.rental_documents(status);
create index if not exists idx_rental_documents_file_path on public.rental_documents(file_path);

create or replace function public.is_platform_admin_storage_compat(p_uid uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := false;
begin
  if to_regprocedure('public.has_platform_role(uuid,text[])') is not null then
    execute 'select public.has_platform_role($1, $2)'
      into v_is_admin
      using p_uid, array['admin', 'super_admin']::text[];

    return coalesce(v_is_admin, false);
  end if;

  if to_regclass('public.profiles') is null then
    return false;
  end if;

  select exists (
    select 1
    from public.profiles p
    where (
        p.id::text = p_uid::text
        or coalesce(to_jsonb(p) ->> 'user_id', '') = p_uid::text
      )
      and lower(coalesce(to_jsonb(p) ->> 'role_text', '')) in ('admin', 'super_admin')
  )
  into v_is_admin;

  return coalesce(v_is_admin, false);
end;
$$;

alter table public.rental_documents enable row level security;

drop policy if exists "rental_documents_insert_own" on public.rental_documents;
create policy "rental_documents_insert_own"
  on public.rental_documents for insert to authenticated
  with check (
    auth.uid() = tenant_user_id
    or public.is_platform_admin_storage_compat(auth.uid())
  );

drop policy if exists "rental_documents_select_own" on public.rental_documents;
create policy "rental_documents_select_own"
  on public.rental_documents for select to authenticated
  using (
    auth.uid() = tenant_user_id
    or public.is_platform_admin_storage_compat(auth.uid())
  );

drop policy if exists "rental_documents_delete_own" on public.rental_documents;
create policy "rental_documents_delete_own"
  on public.rental_documents for delete to authenticated
  using (
    auth.uid() = tenant_user_id
    or public.is_platform_admin_storage_compat(auth.uid())
  );

drop policy if exists "rental_documents_select_owner" on public.rental_documents;
create policy "rental_documents_select_owner"
  on public.rental_documents for select to authenticated
  using (
    exists (
      select 1
      from public.properties p
      where p.id = property_id
        and p.owner_id = auth.uid()
    )
    or public.is_platform_admin_storage_compat(auth.uid())
  );

create or replace function public.can_access_rental_document_file(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_tenant_id uuid;
  v_has_access boolean := false;
begin
  v_uid := auth.uid();
  if v_uid is null or p_object_name is null or length(trim(p_object_name)) = 0 then
    return false;
  end if;

  if split_part(p_object_name, '/', 1) = 'users' then
    begin
      v_tenant_id := nullif(split_part(p_object_name, '/', 2), '')::uuid;
    exception
      when others then
        v_tenant_id := null;
    end;

    if v_tenant_id = v_uid then
      return true;
    end if;
  end if;

  if to_regclass('public.rental_documents') is null then
    return false;
  end if;

  select exists (
    select 1
    from public.rental_documents rd
    where rd.file_path = p_object_name
      and rd.tenant_user_id = v_uid
  )
  into v_has_access;

  if v_has_access then
    return true;
  end if;

  if to_regclass('public.properties') is not null then
    select exists (
      select 1
      from public.rental_documents rd
      join public.properties p on p.id = rd.property_id
      where rd.file_path = p_object_name
        and p.owner_id = v_uid
    )
    into v_has_access;

    if v_has_access then
      return true;
    end if;
  end if;

  if to_regclass('public.applications') is not null and to_regclass('public.properties') is not null then
    execute $q$
      select exists (
        select 1
        from public.rental_documents rd
        join public.applications a on a.tenant_id = rd.tenant_user_id
        join public.properties p on p.id = a.property_id
        where rd.file_path = $1
          and p.owner_id = $2
      )
    $q$
    into v_has_access
    using p_object_name, v_uid;

    if v_has_access then
      return true;
    end if;
  end if;

  if public.is_platform_admin_storage_compat(v_uid) then
    return true;
  end if;

  return false;
end;
$$;

insert into storage.buckets (id, name, public)
values ('rental-documents', 'rental-documents', false)
on conflict (id) do update set
  public = false,
  updated_at = now();

alter table storage.objects enable row level security;

drop policy if exists "rental_documents_all" on storage.objects;
drop policy if exists "rental_documents_read" on storage.objects;
drop policy if exists "rental_documents_upload" on storage.objects;
drop policy if exists "rental_documents_update" on storage.objects;
drop policy if exists "rental_documents_delete" on storage.objects;

create policy "rental_documents_upload"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'rental-documents'
    and auth.role() = 'authenticated'
    and name ilike ('users/' || auth.uid()::text || '/dossier/%')
    and (name ilike '%.pdf' or name ilike '%.png' or name ilike '%.jpg' or name ilike '%.jpeg')
  );

create policy "rental_documents_read"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'rental-documents'
    and public.can_access_rental_document_file(name)
  );

create policy "rental_documents_update"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'rental-documents'
    and owner = auth.uid()
    and name ilike ('users/' || auth.uid()::text || '/dossier/%')
  )
  with check (
    bucket_id = 'rental-documents'
    and owner = auth.uid()
    and name ilike ('users/' || auth.uid()::text || '/dossier/%')
    and (name ilike '%.pdf' or name ilike '%.png' or name ilike '%.jpg' or name ilike '%.jpeg')
  );

create policy "rental_documents_delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'rental-documents'
    and owner = auth.uid()
    and name ilike ('users/' || auth.uid()::text || '/dossier/%')
  );

notify pgrst, 'reload schema';
notify pgrst, 'reload policies';

commit;
