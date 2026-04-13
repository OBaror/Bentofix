begin;

alter table public.notifications
  add column if not exists status text;

update public.notifications
set status = 'pending'
where status is null or btrim(status) = '';

alter table public.notifications
  alter column status set default 'pending';

alter table public.maintenance_tickets
  add column if not exists quote_status text;

update public.maintenance_tickets
set quote_status = case
  when status in ('RDV Fixé', 'Terminé') then 'accepted'
  else 'pending'
end
where quote_status is null
   or btrim(quote_status) = ''
   or quote_status not in ('pending', 'accepted', 'refused');

alter table public.maintenance_tickets
  alter column quote_status set default 'pending';

update public.transactions
set status = 'pending'
where status is null or btrim(status) = '';

update public.invoices
set issuer_id = coalesce(issuer_id, provider_id),
    recipient_id = coalesce(recipient_id, owner_id),
    amount_ht = coalesce(amount_ht, amount),
    total_ttc = coalesce(total_ttc, amount)
where issuer_id is null
   or recipient_id is null
   or amount_ht is null
   or total_ttc is null;

update public.applications
set key_handover_date = coalesce(key_handover_date, lease_start_date, entry_date),
    lease_start_date = coalesce(lease_start_date, key_handover_date, entry_date),
    lease_end_date = coalesce(
      lease_end_date,
      public.compute_application_lease_end_date(
        coalesce(lease_start_date, key_handover_date, entry_date),
        duration_months
      )
    )
where status in ('fully_accepted', 'lease_signed')
  and 3 = (
    select count(*)
    from public.rental_documents rd
    where rd.application_id = public.applications.id
      and rd.doc_type in ('identity', 'payslip', 'tax_notice')
      and rd.status = 'verified'
  )
  and 0 = (
    select count(*)
    from public.rental_documents rd
    where rd.application_id = public.applications.id
      and rd.doc_type in ('identity', 'payslip', 'tax_notice')
      and rd.status <> 'verified'
  )
  and (
    key_handover_date is null
    or lease_start_date is null
    or lease_end_date is null
  );

do $$
declare
  v_application_id uuid;
begin
  if to_regclass('public.applications') is null then
    return;
  end if;

  if to_regprocedure('public.sync_application_booking_state(uuid)') is not null then
    for v_application_id in
      select id
      from public.applications
      where status in ('fully_accepted', 'lease_signed', 'rejected')
    loop
      perform public.sync_application_booking_state(v_application_id);
    end loop;
  end if;
end $$;

update public.rental_documents rd
set application_id = coalesce(rd.application_id, b.application_id),
    booking_id = coalesce(rd.booking_id, b.id),
    property_id = coalesce(rd.property_id, b.property_id),
    tenant_user_id = coalesce(rd.tenant_user_id, b.tenant_user_id)
from public.bookings b
where rd.doc_type = 'lease'
  and rd.booking_id = b.id
  and (
    rd.application_id is null
    or rd.property_id is null
    or rd.tenant_user_id is null
  );

do $$
begin
  if to_regclass('public.rental_documents') is not null
     and to_regclass('public.applications') is not null
     and not exists (
       select 1
       from pg_constraint
       where conname = 'rental_documents_application_id_fkey'
         and conrelid = 'public.rental_documents'::regclass
     ) then
    alter table public.rental_documents
      add constraint rental_documents_application_id_fkey
      foreign key (application_id) references public.applications(id) on delete cascade;
  end if;
exception when undefined_table then
  null;
end $$;

create index if not exists idx_rental_documents_application_id
  on public.rental_documents(application_id);

notify pgrst, 'reload schema';

commit;