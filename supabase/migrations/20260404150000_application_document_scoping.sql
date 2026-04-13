begin;

alter table public.rental_documents
  add column if not exists application_id uuid,
  add column if not exists source_document_id uuid;

do $$
begin
  if to_regclass('public.applications') is not null and not exists (
    select 1
    from pg_constraint
    where conname = 'rental_documents_application_id_fkey'
      and conrelid = 'public.rental_documents'::regclass
  ) then
    alter table public.rental_documents
      add constraint rental_documents_application_id_fkey
      foreign key (application_id) references public.applications(id) on delete cascade;
  end if;
exception when others then
  null;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'rental_documents_source_document_id_fkey'
      and conrelid = 'public.rental_documents'::regclass
  ) then
    alter table public.rental_documents
      add constraint rental_documents_source_document_id_fkey
      foreign key (source_document_id) references public.rental_documents(id) on delete set null;
  end if;
exception when others then
  null;
end $$;

create index if not exists idx_rental_documents_application_id on public.rental_documents(application_id);
create index if not exists idx_rental_documents_source_document_id on public.rental_documents(source_document_id);

do $$
begin
  if to_regclass('public.applications') is null then
    return;
  end if;

  with matches as (
    select rd.id as document_id,
           (
             select a.id
             from public.applications a
             where a.tenant_id = rd.tenant_user_id
               and a.property_id = rd.property_id
             order by abs(extract(epoch from (coalesce(rd.created_at, now()) - coalesce(a.created_at, now())))) asc,
                      a.created_at desc
             limit 1
           ) as application_id
    from public.rental_documents rd
    where rd.property_id is not null
      and rd.application_id is null
  )
  update public.rental_documents rd
  set application_id = matches.application_id
  from matches
  where rd.id = matches.document_id
    and matches.application_id is not null;
end $$;

create or replace function public.create_rental_document_entry(
  p_doc_type text,
  p_document_type text,
  p_file_path text,
  p_property_id uuid default null,
  p_application_id uuid default null,
  p_status text default null,
  p_source_document_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_id uuid;
begin
  v_uid := auth.uid();

  if v_uid is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if to_regclass('public.rental_documents') is null then
    raise exception 'TABLE_NOT_READY';
  end if;

  begin
    insert into public.rental_documents (
      tenant_user_id,
      property_id,
      application_id,
      source_document_id,
      doc_type,
      document_type,
      file_path,
      status,
      rejection_reason,
      reviewed_at
    )
    values (
      v_uid,
      p_property_id,
      p_application_id,
      p_source_document_id,
      p_doc_type,
      p_document_type,
      p_file_path,
      coalesce(p_status, 'pending'),
      null,
      null
    )
    returning id into v_id;
  exception
    when undefined_column then
      insert into public.rental_documents (
        tenant_user_id,
        property_id,
        doc_type,
        file_path,
        status,
        rejection_reason,
        reviewed_at
      )
      values (
        v_uid,
        p_property_id,
        p_doc_type,
        p_file_path,
        coalesce(p_status, 'pending'),
        null,
        null
      )
      returning id into v_id;
  end;

  return v_id;
end;
$$;

create or replace function public.create_application_with_documents(
  p_property_id uuid,
  p_owner_id uuid,
  p_entry_date date,
  p_duration_months integer default 12,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_application_id uuid;
  v_doc_count integer;
begin
  v_uid := auth.uid();

  if v_uid is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if to_regclass('public.applications') is null or to_regclass('public.rental_documents') is null then
    raise exception 'TABLE_NOT_READY';
  end if;

  with latest_docs as (
    select distinct on (
      case
        when lower(coalesce(rd.document_type, '')) = 'identite' or lower(coalesce(rd.doc_type, '')) = 'identity' then 'identite'
        when lower(coalesce(rd.document_type, '')) = 'revenus' or lower(coalesce(rd.doc_type, '')) = 'payslip' then 'revenus'
        when lower(coalesce(rd.document_type, '')) = 'quittance' or lower(coalesce(rd.doc_type, '')) = 'tax_notice' then 'quittance'
        else null
      end
    )
      rd.id,
      rd.doc_type,
      rd.document_type,
      rd.file_path
    from public.rental_documents rd
    where rd.tenant_user_id = v_uid
      and rd.property_id is null
      and rd.application_id is null
      and rd.file_path is not null
      and (
        lower(coalesce(rd.document_type, '')) in ('identite', 'revenus', 'quittance')
        or lower(coalesce(rd.doc_type, '')) in ('identity', 'payslip', 'tax_notice')
      )
    order by
      case
        when lower(coalesce(rd.document_type, '')) = 'identite' or lower(coalesce(rd.doc_type, '')) = 'identity' then 'identite'
        when lower(coalesce(rd.document_type, '')) = 'revenus' or lower(coalesce(rd.doc_type, '')) = 'payslip' then 'revenus'
        when lower(coalesce(rd.document_type, '')) = 'quittance' or lower(coalesce(rd.doc_type, '')) = 'tax_notice' then 'quittance'
        else null
      end,
      rd.created_at desc
  )
  select count(*) into v_doc_count
  from latest_docs
  where file_path is not null;

  if coalesce(v_doc_count, 0) < 3 then
    raise exception 'MISSING_VAULT_DOCUMENTS';
  end if;

  insert into public.applications (
    tenant_id,
    property_id,
    owner_id,
    status,
    entry_date,
    duration_months,
    notes
  )
  values (
    v_uid,
    p_property_id,
    p_owner_id,
    'submitted',
    p_entry_date,
    coalesce(p_duration_months, 12),
    nullif(trim(coalesce(p_notes, '')), '')
  )
  returning id into v_application_id;

  insert into public.rental_documents (
    tenant_user_id,
    property_id,
    application_id,
    source_document_id,
    doc_type,
    document_type,
    file_path,
    status,
    rejection_reason,
    reviewed_by,
    reviewed_at
  )
  with latest_docs as (
    select distinct on (
      case
        when lower(coalesce(rd.document_type, '')) = 'identite' or lower(coalesce(rd.doc_type, '')) = 'identity' then 'identite'
        when lower(coalesce(rd.document_type, '')) = 'revenus' or lower(coalesce(rd.doc_type, '')) = 'payslip' then 'revenus'
        when lower(coalesce(rd.document_type, '')) = 'quittance' or lower(coalesce(rd.doc_type, '')) = 'tax_notice' then 'quittance'
        else null
      end
    )
      rd.id,
      rd.doc_type,
      rd.document_type,
      rd.file_path
    from public.rental_documents rd
    where rd.tenant_user_id = v_uid
      and rd.property_id is null
      and rd.application_id is null
      and rd.file_path is not null
      and (
        lower(coalesce(rd.document_type, '')) in ('identite', 'revenus', 'quittance')
        or lower(coalesce(rd.doc_type, '')) in ('identity', 'payslip', 'tax_notice')
      )
    order by
      case
        when lower(coalesce(rd.document_type, '')) = 'identite' or lower(coalesce(rd.doc_type, '')) = 'identity' then 'identite'
        when lower(coalesce(rd.document_type, '')) = 'revenus' or lower(coalesce(rd.doc_type, '')) = 'payslip' then 'revenus'
        when lower(coalesce(rd.document_type, '')) = 'quittance' or lower(coalesce(rd.doc_type, '')) = 'tax_notice' then 'quittance'
        else null
      end,
      rd.created_at desc
  )
  select
    v_uid,
    p_property_id,
    v_application_id,
    latest_docs.id,
    latest_docs.doc_type,
    latest_docs.document_type,
    latest_docs.file_path,
    'pending',
    null,
    null,
    null
  from latest_docs;

  return v_application_id;
end;
$$;

create or replace function public.replace_application_rental_document(
  p_document_id uuid,
  p_file_path text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_application_id uuid;
begin
  v_uid := auth.uid();

  if v_uid is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  update public.rental_documents
  set file_path = p_file_path,
      status = 'pending',
      rejection_reason = null,
      reviewed_by = null,
      reviewed_at = null,
      created_at = now(),
      updated_at = now()
  where id = p_document_id
    and tenant_user_id = v_uid
    and application_id is not null
  returning application_id into v_application_id;

  if v_application_id is null then
    raise exception 'DOCUMENT_NOT_FOUND';
  end if;

  return v_application_id;
end;
$$;

grant execute on function public.create_rental_document_entry(text, text, text, uuid, uuid, text, uuid) to authenticated;
grant execute on function public.create_application_with_documents(uuid, uuid, date, integer, text) to authenticated;
grant execute on function public.replace_application_rental_document(uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;