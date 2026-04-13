begin;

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
  v_has_document_status boolean;
  v_has_updated_at boolean;
begin
  v_tenant_id := coalesce(new.tenant_user_id, old.tenant_user_id);

  if v_tenant_id is null then
    return coalesce(new, old);
  end if;

  -- Compat lookup: support schemas where profiles.user_id does not exist.
  select p.id
  into v_profile_id
  from public.profiles p
  where p.id = v_tenant_id
     or coalesce(to_jsonb(p) ->> 'user_id', '') = v_tenant_id::text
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

  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'document_status'
  ) into v_has_document_status;

  if not v_has_document_status then
    return coalesce(new, old);
  end if;

  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'updated_at'
  ) into v_has_updated_at;

  if v_has_updated_at then
    update public.profiles
    set document_status = v_next_status,
        updated_at = now()
    where id = v_profile_id;
  else
    update public.profiles
    set document_status = v_next_status
    where id = v_profile_id;
  end if;

  return coalesce(new, old);
end;
$$;

-- Ensure the trigger is present and points to the patched function.
drop trigger if exists trg_sync_profile_document_status on public.rental_documents;
create trigger trg_sync_profile_document_status
after insert or update or delete on public.rental_documents
for each row
execute function public.sync_profile_document_status();

notify pgrst, 'reload schema';

commit;
