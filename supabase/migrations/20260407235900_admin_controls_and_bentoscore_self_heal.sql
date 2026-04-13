alter table public.profiles
  add column if not exists status text default 'active' check (status in ('active', 'suspended', 'pending_verification'));

alter table public.profiles
  add column if not exists kyc_verified boolean default false;

alter table public.profiles
  add column if not exists suspended_until timestamp with time zone null;

alter table public.profiles
  add column if not exists suspension_message text null;

alter table public.profiles
  add column if not exists bento_score integer;

alter table public.profiles
  alter column bento_score set default 60;

update public.profiles
set bento_score = 60
where bento_score is null;

create index if not exists idx_profiles_status on public.profiles(status);
create index if not exists idx_profiles_kyc_verified on public.profiles(kyc_verified);
create index if not exists idx_profiles_suspended_until on public.profiles(suspended_until);

create or replace function public._adjust_bento_score(
  p_profile_id uuid,
  p_delta      integer,
  p_reason     text,
  p_source     text,
  p_admin_id   uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
  set bento_score = greatest(0, least(100, coalesce(bento_score, 60) + p_delta))
  where id = p_profile_id;

  insert into public.score_history(user_id, change_amount, reason, source, admin_id)
  values (p_profile_id, p_delta, p_reason, p_source, p_admin_id);
end;
$$;

create or replace function public.admin_override_bento_score(
  p_profile_id uuid,
  p_change     integer,
  p_reason     text
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller_uid       uuid := auth.uid();
  v_is_admin         boolean;
  v_admin_profile_id uuid;
  v_new_score        integer;
begin
  select exists(
    select 1 from public.profiles p
    where (p.user_id = v_caller_uid or p.id::text = v_caller_uid::text)
      and p.role_text in ('admin', 'super_admin')
  ) into v_is_admin;

  if not v_is_admin then
    raise exception 'Accès réservé aux administrateurs';
  end if;

  select id into v_admin_profile_id
  from public.profiles
  where user_id = v_caller_uid or id::text = v_caller_uid::text
  limit 1;

  update public.profiles
  set bento_score = greatest(0, least(100, coalesce(bento_score, 60) + p_change))
  where id = p_profile_id
  returning bento_score into v_new_score;

  if not found then
    raise exception 'Profil introuvable : %', p_profile_id;
  end if;

  insert into public.score_history(user_id, change_amount, reason, source, admin_id)
  values (p_profile_id, p_change, p_reason, 'admin_override', v_admin_profile_id);

  return json_build_object(
    'new_score', v_new_score,
    'change', p_change,
    'reason', p_reason
  );
end;
$$;

create or replace function public.admin_update_user_controls(
  p_target_user_id uuid,
  p_status text default null,
  p_kyc_verified boolean default null,
  p_suspended_until timestamptz default null,
  p_suspension_message text default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller_uid uuid := auth.uid();
  v_is_admin boolean;
  v_profile_id uuid;
  v_row public.profiles%rowtype;
begin
  select exists(
    select 1
    from public.profiles p
    where (p.user_id = v_caller_uid or p.id::text = v_caller_uid::text)
      and p.role_text in ('admin', 'super_admin')
  ) into v_is_admin;

  if not v_is_admin then
    raise exception 'Accès réservé aux administrateurs';
  end if;

  select p.id into v_profile_id
  from public.profiles p
  where p.id = p_target_user_id or coalesce(to_jsonb(p) ->> 'user_id', '') = p_target_user_id::text
  limit 1;

  if v_profile_id is null then
    raise exception 'Profil introuvable pour %', p_target_user_id;
  end if;

  update public.profiles
  set
    status = coalesce(p_status, status),
    kyc_verified = coalesce(p_kyc_verified, kyc_verified),
    suspended_until = case
      when coalesce(p_status, status) = 'active' then null
      when p_suspended_until is not null then p_suspended_until
      else suspended_until
    end,
    suspension_message = case
      when coalesce(p_status, status) = 'active' then null
      when p_suspension_message is not null then p_suspension_message
      else suspension_message
    end
  where id = v_profile_id
  returning * into v_row;

  return json_build_object(
    'id', v_row.id,
    'user_id', coalesce(v_row.user_id, v_row.id),
    'status', v_row.status,
    'kyc_verified', coalesce(v_row.kyc_verified, false),
    'suspended_until', v_row.suspended_until,
    'suspension_message', v_row.suspension_message
  );
end;
$$;

revoke all on function public.admin_update_user_controls(uuid, text, boolean, timestamptz, text) from public;
grant execute on function public.admin_update_user_controls(uuid, text, boolean, timestamptz, text) to authenticated;