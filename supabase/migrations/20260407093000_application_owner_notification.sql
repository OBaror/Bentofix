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
  v_property_title text;
begin
  v_uid := auth.uid();

  if v_uid is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if to_regclass('public.applications') is null or to_regclass('public.rental_documents') is null then
    raise exception 'TABLE_NOT_READY';
  end if;

  if to_regclass('public.properties') is not null
     and not public.property_accepts_candidature(p_property_id, p_entry_date) then
    raise exception 'PROPERTY_UNAVAILABLE_FOR_REQUESTED_DATE';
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

  if to_regclass('public.notifications') is not null then
    select p.title
    into v_property_title
    from public.properties p
    where p.id = p_property_id;

    insert into public.notifications (
      user_id,
      title,
      message,
      type,
      link,
      property_id,
      is_read
    )
    values (
      p_owner_id,
      'Nouvelle candidature locataire',
      format('Un locataire a depose un dossier pour %s.', coalesce(v_property_title, 'votre bien')),
      'application',
      format('/owner/applications/%s', v_application_id),
      p_property_id,
      false
    );
  end if;

  return v_application_id;
end;
$$;

grant execute on function public.create_application_with_documents(uuid, uuid, date, integer, text) to authenticated;