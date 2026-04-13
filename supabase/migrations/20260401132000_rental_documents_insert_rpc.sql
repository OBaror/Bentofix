begin;

create or replace function public.create_rental_document_entry(
  p_doc_type text,
  p_document_type text,
  p_file_path text,
  p_property_id uuid default null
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
      p_doc_type,
      p_document_type,
      p_file_path,
      'pending',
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
        'pending',
        null,
        null
      )
      returning id into v_id;
  end;

  return v_id;
end;
$$;

grant execute on function public.create_rental_document_entry(text, text, text, uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
