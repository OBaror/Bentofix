begin;

alter table public.bookings
  add column if not exists application_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'bookings_application_id_fkey'
      and conrelid = 'public.bookings'::regclass
  ) then
    alter table public.bookings
      add constraint bookings_application_id_fkey
      foreign key (application_id) references public.applications(id) on delete cascade;
  end if;
exception when undefined_table then
  null;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'bookings_application_id_key'
      and conrelid = 'public.bookings'::regclass
  ) then
    alter table public.bookings
      add constraint bookings_application_id_key unique (application_id);
  end if;
exception when undefined_table then
  null;
end $$;

create index if not exists idx_bookings_application_id on public.bookings(application_id);

create or replace function public.compute_application_lease_end_date(
  p_start_date date,
  p_duration_months integer
)
returns date
language sql
stable
set search_path = public
as $$
  select case
    when p_start_date is null then null
    when coalesce(p_duration_months, 0) < 1 then null
    else (p_start_date + make_interval(months => p_duration_months))::date
  end;
$$;

create or replace function public.sync_tenant_profile_from_active_booking(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_property_id uuid;
  v_owner_id uuid;
begin
  if p_tenant_id is null or to_regclass('public.profiles') is null or to_regclass('public.bookings') is null then
    return;
  end if;

  select b.property_id, b.owner_id
  into v_property_id, v_owner_id
  from public.bookings b
  where b.tenant_user_id = p_tenant_id
    and b.status = 'confirmed'
    and current_date between b.start_date and b.end_date
  order by b.start_date desc, b.created_at desc
  limit 1;

  update public.profiles pr
  set property_id = v_property_id,
      owner_id = v_owner_id
  where pr.id::text = p_tenant_id::text
     or coalesce(to_jsonb(pr) ->> 'user_id', '') = p_tenant_id::text;
end;
$$;

create or replace function public.sync_application_booking_state(p_application_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_app public.applications%rowtype;
  v_booking_id uuid;
  v_start_date date;
  v_end_date date;
  v_monthly_rent numeric(12,2);
  v_deposit_amount numeric(12,2);
begin
  if p_application_id is null
     or to_regclass('public.applications') is null
     or to_regclass('public.bookings') is null
     or to_regclass('public.properties') is null then
    return;
  end if;

  select *
  into v_app
  from public.applications
  where id = p_application_id;

  if not found then
    return;
  end if;

  v_start_date := coalesce(v_app.lease_start_date, v_app.key_handover_date);
  v_end_date := coalesce(v_app.lease_end_date, public.compute_application_lease_end_date(v_start_date, v_app.duration_months));

  if v_app.status in ('fully_accepted', 'lease_signed') and v_start_date is not null and v_end_date is not null then
    select
      nullif(coalesce(to_jsonb(p) ->> 'monthly_rent', ''), '')::numeric(12,2),
      coalesce(nullif(coalesce(to_jsonb(p) ->> 'deposit_amount', ''), '')::numeric(12,2), 0)
    into v_monthly_rent, v_deposit_amount
    from public.properties p
    where p.id = v_app.property_id;

    insert into public.bookings (
      application_id,
      property_id,
      tenant_user_id,
      owner_id,
      start_date,
      end_date,
      status,
      monthly_rent,
      deposit_amount,
      notes
    )
    values (
      v_app.id,
      v_app.property_id,
      v_app.tenant_id,
      v_app.owner_id,
      v_start_date,
      v_end_date,
      'confirmed',
      v_monthly_rent,
      v_deposit_amount,
      v_app.notes
    )
    on conflict (application_id) do update
    set property_id = excluded.property_id,
        tenant_user_id = excluded.tenant_user_id,
        owner_id = excluded.owner_id,
        start_date = excluded.start_date,
        end_date = excluded.end_date,
        status = 'confirmed',
        monthly_rent = coalesce(excluded.monthly_rent, public.bookings.monthly_rent),
        deposit_amount = coalesce(excluded.deposit_amount, public.bookings.deposit_amount),
        notes = excluded.notes,
        updated_at = now()
    returning id into v_booking_id;

    if to_regclass('public.rental_documents') is not null and not exists (
      select 1
      from public.rental_documents rd
      where rd.application_id = v_app.id
        and rd.doc_type = 'lease'
    ) then
      insert into public.rental_documents (
        tenant_user_id,
        booking_id,
        property_id,
        application_id,
        doc_type,
        document_type,
        file_path,
        status,
        reviewed_by,
        reviewed_at
      )
      values (
        v_app.tenant_id,
        v_booking_id,
        v_app.property_id,
        v_app.id,
        'lease',
        'bail',
        'generated://lease/' || v_app.id::text,
        'verified',
        v_app.owner_id,
        now()
      );
    end if;

    if to_regclass('public.transactions') is not null then
      if coalesce(v_deposit_amount, 0) > 0 and not exists (
        select 1
        from public.transactions t
        where t.booking_id = v_booking_id
          and t.type = 'acompte'
      ) then
        insert into public.transactions (booking_id, type, amount, status, due_date)
        values (v_booking_id, 'acompte', v_deposit_amount, 'pending', v_start_date);
      end if;

      if coalesce(v_monthly_rent, 0) > 0 and not exists (
        select 1
        from public.transactions t
        where t.booking_id = v_booking_id
          and t.type = 'loyer'
          and t.due_date = v_start_date
      ) then
        insert into public.transactions (booking_id, type, amount, status, due_date)
        values (v_booking_id, 'loyer', v_monthly_rent, 'pending', v_start_date);
      end if;
    end if;
  else
    select b.id
    into v_booking_id
    from public.bookings b
    where b.application_id = v_app.id;

    if v_booking_id is not null then
      if to_regclass('public.transactions') is not null then
        delete from public.transactions
        where booking_id = v_booking_id
          and status = 'pending';
      end if;

      update public.bookings
      set status = 'cancelled',
          updated_at = now()
      where id = v_booking_id;
    end if;
  end if;

  perform public.sync_tenant_profile_from_active_booking(v_app.tenant_id);
end;
$$;

create or replace function public.validate_application_business_rules()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_verified_count integer;
  v_non_verified_count integer;
  v_start_date date;
  v_effective_end_date date;
begin
  if new.status in ('accepted', 'fully_accepted', 'lease_signed') then
    select
      count(*) filter (
        where rd.doc_type in ('identity', 'payslip', 'tax_notice')
          and rd.status = 'verified'
      ),
      count(*) filter (
        where rd.doc_type in ('identity', 'payslip', 'tax_notice')
          and rd.status <> 'verified'
      )
    into v_verified_count, v_non_verified_count
    from public.rental_documents rd
    where rd.application_id = new.id;

    if coalesce(v_verified_count, 0) < 3 or coalesce(v_non_verified_count, 0) > 0 then
      raise exception 'APPLICATION_DOCUMENTS_NOT_VERIFIED';
    end if;
  end if;

  if new.status in ('fully_accepted', 'lease_signed') then
    v_start_date := coalesce(new.lease_start_date, new.key_handover_date);
    v_effective_end_date := coalesce(new.lease_end_date, public.compute_application_lease_end_date(v_start_date, new.duration_months));

    if v_start_date is null then
      raise exception 'KEY_HANDOVER_DATE_REQUIRED';
    end if;

    if (tg_op = 'INSERT' or coalesce(old.status, '') not in ('fully_accepted', 'lease_signed'))
       and new.key_handover_date is not null
       and new.key_handover_date < current_date then
      raise exception 'KEY_HANDOVER_DATE_IN_PAST';
    end if;

    if v_effective_end_date is null or v_effective_end_date <= v_start_date then
      raise exception 'INVALID_LEASE_WINDOW';
    end if;

    if exists (
      select 1
      from public.applications a
      where a.property_id = new.property_id
        and a.id <> new.id
        and a.status in ('fully_accepted', 'lease_signed')
    ) then
      raise exception 'PROPERTY_ALREADY_RESERVED';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_validate_application_business_rules on public.applications;
create trigger trg_validate_application_business_rules
before insert or update of status, key_handover_date, lease_start_date, lease_end_date, duration_months
on public.applications
for each row
execute function public.validate_application_business_rules();

create or replace function public.sync_application_booking_state_trigger()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  perform public.sync_application_booking_state(new.id);
  return new;
end;
$$;

drop trigger if exists trg_sync_application_booking_state on public.applications;
create trigger trg_sync_application_booking_state
after insert or update of status, key_handover_date, lease_start_date, lease_end_date, duration_months, tenant_id, owner_id, property_id
on public.applications
for each row
execute function public.sync_application_booking_state_trigger();

create or replace function public.sync_tenant_profile_from_booking_trigger()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  perform public.sync_tenant_profile_from_active_booking(coalesce(new.tenant_user_id, old.tenant_user_id));
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_sync_tenant_profile_from_booking on public.bookings;
create trigger trg_sync_tenant_profile_from_booking
after insert or delete or update of status, start_date, end_date, property_id, owner_id
on public.bookings
for each row
execute function public.sync_tenant_profile_from_booking_trigger();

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

  return v_application_id;
end;
$$;

create or replace function public.owner_finalize_application_acceptance(
  p_application_id uuid,
  p_key_handover_date date
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_application public.applications%rowtype;
  v_lease_end_date date;
  v_property_title text;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  select *
  into v_application
  from public.applications a
  where a.id = p_application_id
  for update;

  if not found then
    raise exception 'APPLICATION_NOT_FOUND';
  end if;

  if v_application.owner_id <> v_uid then
    raise exception 'FORBIDDEN';
  end if;

  if v_application.status <> 'accepted' then
    raise exception 'APPLICATION_NOT_READY_FOR_FINAL_ACCEPTANCE';
  end if;

  if p_key_handover_date is null then
    raise exception 'KEY_HANDOVER_DATE_REQUIRED';
  end if;

  if p_key_handover_date < current_date then
    raise exception 'KEY_HANDOVER_DATE_IN_PAST';
  end if;

  v_lease_end_date := public.compute_application_lease_end_date(p_key_handover_date, v_application.duration_months);

  update public.applications
  set status = 'fully_accepted',
      key_handover_date = p_key_handover_date,
      retraction_deadline = now() + interval '7 days',
      fully_accepted_at = now(),
      lease_start_date = p_key_handover_date,
      lease_end_date = v_lease_end_date
  where id = p_application_id;

  perform public.close_rival_candidatures(v_application.id, v_application.property_id);

  select p.title
  into v_property_title
  from public.properties p
  where p.id = v_application.property_id;

  perform public.notify_tenant_accepted(
    v_application.tenant_id,
    v_property_title,
    p_key_handover_date,
    v_application.id
  );
end;
$$;

grant execute on function public.owner_finalize_application_acceptance(uuid, date) to authenticated;

do $$
declare
  v_application_id uuid;
begin
  for v_application_id in
    select a.id
    from public.applications a
    where a.status in ('fully_accepted', 'lease_signed')
  loop
    perform public.sync_application_booking_state(v_application_id);
  end loop;
end $$;

notify pgrst, 'reload schema';

commit;