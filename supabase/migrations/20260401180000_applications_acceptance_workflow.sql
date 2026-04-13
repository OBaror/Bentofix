begin;

-- ============================================================
-- 1. Extend applications status constraint with new workflow steps
-- ============================================================
alter table public.applications
  drop constraint if exists applications_status_chk;

alter table public.applications
  add constraint applications_status_chk
    check (status in (
      'submitted',
      'under_review',
      'accepted',
      'fully_accepted',
      'lease_signed',
      'rejected'
    ));

-- ============================================================
-- 2. Add acceptance workflow columns
-- ============================================================
alter table public.applications
  add column if not exists key_handover_date     date,
  add column if not exists retraction_deadline   timestamptz,
  add column if not exists fully_accepted_at     timestamptz,
  add column if not exists lease_start_date      date,
  add column if not exists lease_end_date        date;

-- ============================================================
-- 3. Allow authenticated users to insert notifications
--    (owners need to push notifications to tenants)
-- ============================================================
drop policy if exists "Authenticated can insert notifications" on public.notifications;
create policy "Authenticated can insert notifications"
  on public.notifications
  for insert to authenticated
  with check (true);

-- ============================================================
-- 4. Function: auto-resolve fully_accepted past retraction
--    deadline → lease_signed (called client-side on page load)
-- ============================================================
create or replace function public.resolve_expired_retractions()
returns integer language plpgsql security definer set search_path = public as $$
declare
  updated_count integer;
begin
  update public.applications
  set status = 'lease_signed'
  where status = 'fully_accepted'
    and retraction_deadline is not null
    and retraction_deadline < now();
  get diagnostics updated_count = row_count;
  return updated_count;
end;
$$;

-- ============================================================
-- 5. Function: close rival candidatures when property is
--    fully accepted (called client-side after step 2)
-- ============================================================
create or replace function public.close_rival_candidatures(
  p_application_id uuid,
  p_property_id    uuid
)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.applications
  set status = 'rejected'
  where property_id = p_property_id
    and id          <> p_application_id
    and status      not in ('rejected', 'lease_signed', 'fully_accepted');
end;
$$;

-- ============================================================
-- 6. Function: send congratulations notification to tenant
--    when owner completes full acceptance
-- ============================================================
create or replace function public.notify_tenant_accepted(
  p_tenant_id        uuid,
  p_property_title   text,
  p_key_handover_date date,
  p_application_id   uuid
)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (
    user_id, title, message, type, link, is_read
  ) values (
    p_tenant_id,
    'Félicitations ! Vous avez obtenu l''appartement',
    'Votre candidature pour "' ||
      coalesce(p_property_title, 'le bien') ||
      '" a été retenue. Remise des clés prévue le ' ||
      to_char(p_key_handover_date, 'DD/MM/YYYY') || '.',
    'systeme',
    '/tenant/applications',
    false
  );
end;
$$;

-- ============================================================
-- 7. Function: check if a property accepts new candidatures.
--    Returns true  → candidatures open
--    Returns false → blocked (active lease, no end date or
--                    requested date is before lease_end_date)
-- ============================================================
create or replace function public.property_accepts_candidature(
  p_property_id  uuid,
  p_desired_date date default current_date
)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_end_date date;
  v_active   boolean;
begin
  -- Check for any active (fully_accepted / lease_signed) application
  select lease_end_date
  into   v_end_date
  from   public.applications
  where  property_id = p_property_id
    and  status      in ('fully_accepted', 'lease_signed')
  order  by created_at desc
  limit  1;

  if not found then
    return true;  -- no active lease → open
  end if;

  if v_end_date is null then
    return false; -- active lease without end date → closed
  end if;

  return p_desired_date > v_end_date; -- open only if after lease end
end;
$$;

notify pgrst, 'reload schema';

commit;
