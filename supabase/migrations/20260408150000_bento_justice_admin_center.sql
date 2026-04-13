begin;

do $$
begin
  if exists (
    select 1
    from pg_type t
    where t.typnamespace = 'public'::regnamespace
      and t.typname = 'ticket_status'
  ) and not exists (
    select 1
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    where t.typnamespace = 'public'::regnamespace
      and t.typname = 'ticket_status'
      and e.enumlabel = 'dispute'
  ) then
    alter type public.ticket_status add value 'dispute';
  end if;
end;
$$;

create table if not exists public.admin_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null references auth.users(id) on delete cascade,
  actor_profile_id uuid null references public.profiles(id) on delete set null,
  target_user_id uuid null references auth.users(id) on delete set null,
  target_profile_id uuid null references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint admin_logs_action_chk check (char_length(trim(action)) > 0),
  constraint admin_logs_entity_type_chk check (char_length(trim(entity_type)) > 0)
);

create index if not exists idx_admin_logs_created_at
  on public.admin_logs(created_at desc);

create index if not exists idx_admin_logs_action_created_at
  on public.admin_logs(action, created_at desc);

create index if not exists idx_admin_logs_actor_user_id
  on public.admin_logs(actor_user_id, created_at desc);

create index if not exists idx_admin_logs_target_user_id
  on public.admin_logs(target_user_id, created_at desc);

alter table public.admin_logs enable row level security;

drop policy if exists admin_logs_select_admin on public.admin_logs;
create policy admin_logs_select_admin
  on public.admin_logs for select to authenticated
  using (
    public.has_platform_role(auth.uid(), array['admin', 'super_admin'])
    or exists (
      select 1
      from public.profiles p
      where (
          p.id::text = auth.uid()::text
          or coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        and lower(coalesce(to_jsonb(p) ->> 'role_text', '')) in ('admin', 'super_admin')
    )
  );

revoke all on public.admin_logs from public;
grant select on public.admin_logs to authenticated;

notify pgrst, 'reload schema';

commit;