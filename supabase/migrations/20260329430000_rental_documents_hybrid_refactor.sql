begin;

alter table public.rental_documents
  alter column property_id drop not null;

alter table public.rental_documents
  add column if not exists document_type text;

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

do $$
begin
  if exists (
    select 1
    from pg_constraint
    where conname = 'rental_documents_document_type_check'
      and conrelid = 'public.rental_documents'::regclass
  ) then
    alter table public.rental_documents
      drop constraint rental_documents_document_type_check;
  end if;

  alter table public.rental_documents
    add constraint rental_documents_document_type_check
    check (document_type in ('identite', 'revenus', 'quittance', 'devis', 'facture', 'bail'));
end $$;

create or replace function public.sync_rental_document_type_fields()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.document_type is null then
    new.document_type := case lower(coalesce(new.doc_type, ''))
      when 'identity' then 'identite'
      when 'payslip' then 'revenus'
      when 'tax_notice' then 'quittance'
      when 'devis' then 'devis'
      when 'facture' then 'facture'
      when 'lease' then 'bail'
      else 'identite'
    end;
  end if;

  if new.doc_type is null then
    new.doc_type := case lower(coalesce(new.document_type, ''))
      when 'identite' then 'identity'
      when 'revenus' then 'payslip'
      when 'quittance' then 'tax_notice'
      when 'devis' then 'tax_notice'
      when 'facture' then 'tax_notice'
      when 'bail' then 'lease'
      else 'identity'
    end;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_rental_document_type_fields on public.rental_documents;
create trigger trg_sync_rental_document_type_fields
before insert or update on public.rental_documents
for each row
execute function public.sync_rental_document_type_fields();

create or replace function public.has_verified_rental_documents(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select count(distinct category_key) = 3
  from (
    select case
      when lower(coalesce(rd.document_type, '')) = 'identite' or lower(coalesce(rd.doc_type, '')) = 'identity' then 'identity'
      when lower(coalesce(rd.document_type, '')) = 'revenus' or lower(coalesce(rd.doc_type, '')) = 'payslip' then 'revenus'
      when lower(coalesce(rd.document_type, '')) = 'quittance' or lower(coalesce(rd.doc_type, '')) = 'tax_notice' then 'quittance'
      else null
    end as category_key
    from public.rental_documents rd
    where rd.tenant_user_id = p_uid
      and rd.status = 'verified'
  ) verified_docs
  where category_key is not null;
$$;

create or replace function public.has_verified_rental_documents_for_property(p_uid uuid, p_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select count(distinct category_key) = 3
  from (
    select case
      when lower(coalesce(rd.document_type, '')) = 'identite' or lower(coalesce(rd.doc_type, '')) = 'identity' then 'identity'
      when lower(coalesce(rd.document_type, '')) = 'revenus' or lower(coalesce(rd.doc_type, '')) = 'payslip' then 'revenus'
      when lower(coalesce(rd.document_type, '')) = 'quittance' or lower(coalesce(rd.doc_type, '')) = 'tax_notice' then 'quittance'
      else null
    end as category_key
    from public.rental_documents rd
    where rd.tenant_user_id = p_uid
      and rd.status = 'verified'
      and (rd.property_id = p_property_id or rd.property_id is null)
  ) verified_docs
  where category_key is not null;
$$;

create or replace function public.sync_profile_document_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant_id uuid;
  v_profile_id uuid;
  v_has_verified boolean;
  v_has_rejected boolean;
  v_next_status text;
begin
  v_tenant_id := coalesce(new.tenant_user_id, old.tenant_user_id);

  if v_tenant_id is null then
    return coalesce(new, old);
  end if;

  select p.id
  into v_profile_id
  from public.profiles p
  where p.user_id = v_tenant_id or p.id::text = v_tenant_id::text
  limit 1;

  if v_profile_id is null then
    return coalesce(new, old);
  end if;

  select public.has_verified_rental_documents(v_tenant_id) into v_has_verified;

  select exists (
    select 1
    from public.rental_documents rd
    where rd.tenant_user_id = v_tenant_id
      and rd.status = 'rejected'
      and (
        lower(coalesce(rd.document_type, '')) in ('identite', 'revenus', 'quittance')
        or lower(coalesce(rd.doc_type, '')) in ('identity', 'payslip', 'tax_notice')
      )
  ) into v_has_rejected;

  v_next_status := case
    when v_has_verified then 'verified'
    when v_has_rejected then 'rejected'
    else 'pending'
  end;

  update public.profiles
  set document_status = v_next_status,
      updated_at = now()
  where id = v_profile_id;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_sync_profile_document_status on public.rental_documents;
create trigger trg_sync_profile_document_status
after insert or update or delete on public.rental_documents
for each row
execute function public.sync_profile_document_status();

create or replace function public.owner_has_tenant_application(
  p_owner_id uuid,
  p_tenant_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_has_application boolean := false;
begin
  if to_regclass('public.applications') is null then
    return false;
  end if;

  execute $q$
    select exists (
      select 1
      from public.applications a
      join public.properties p on p.id = a.property_id
      where a.tenant_id = $1
        and p.owner_id = $2
    )
  $q$
  into v_has_application
  using p_tenant_id, p_owner_id;

  return coalesce(v_has_application, false);
end;
$$;

create or replace function public.is_platform_admin_compat(p_uid uuid)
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

drop policy if exists "rental_documents_select_related" on public.rental_documents;
create policy "rental_documents_select_related"
  on public.rental_documents for select to authenticated
  using (
    tenant_user_id = auth.uid()
    or exists (
      select 1
      from public.properties p
      where p.id = rental_documents.property_id
        and p.owner_id = auth.uid()
    )
    or public.owner_has_tenant_application(auth.uid(), rental_documents.tenant_user_id)
    or public.is_platform_admin_compat(auth.uid())
  );

drop policy if exists "rental_documents_insert_tenant" on public.rental_documents;
create policy "rental_documents_insert_tenant"
  on public.rental_documents for insert to authenticated
  with check (
    tenant_user_id = auth.uid()
    and (
      doc_type in ('identity', 'payslip', 'tax_notice')
      or lower(coalesce(document_type, '')) in ('identite', 'revenus', 'quittance', 'devis', 'facture')
    )
  );

drop policy if exists "rental_documents_owner_review" on public.rental_documents;
create policy "rental_documents_owner_review"
  on public.rental_documents for update to authenticated
  using (
    exists (
      select 1
      from public.properties p
      where p.id = rental_documents.property_id
        and p.owner_id = auth.uid()
    )
    or public.owner_has_tenant_application(auth.uid(), rental_documents.tenant_user_id)
    or public.is_platform_admin_compat(auth.uid())
  )
  with check (
    exists (
      select 1
      from public.properties p
      where p.id = rental_documents.property_id
        and p.owner_id = auth.uid()
    )
    or public.owner_has_tenant_application(auth.uid(), rental_documents.tenant_user_id)
    or public.is_platform_admin_compat(auth.uid())
  );

notify pgrst, 'reload schema';

commit;