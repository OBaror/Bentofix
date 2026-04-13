begin;

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id text not null,
  sender_user_id uuid not null,
  message text not null,
  created_at timestamptz not null default now()
);

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'support_messages'
      and column_name = 'ticket_id'
      and data_type <> 'text'
  ) then
    alter table public.support_messages
      alter column ticket_id type text using ticket_id::text;
  end if;
exception when others then
  null;
end $$;

do $$
declare
  fk_name text;
begin
  select tc.constraint_name
  into fk_name
  from information_schema.table_constraints tc
  join information_schema.constraint_column_usage ccu
    on ccu.constraint_name = tc.constraint_name
   and ccu.table_schema = tc.table_schema
  where tc.table_schema = 'public'
    and tc.table_name = 'support_messages'
    and tc.constraint_type = 'FOREIGN KEY'
    and ccu.table_name = 'tickets'
  limit 1;

  if fk_name is not null then
    execute format('alter table public.support_messages drop constraint %I', fk_name);
  end if;
exception when others then
  null;
end $$;

create index if not exists idx_support_messages_ticket_id on public.support_messages(ticket_id);
create index if not exists idx_support_messages_created_at on public.support_messages(created_at desc);

alter table public.support_messages enable row level security;

drop policy if exists "support_messages_select_related_users" on public.support_messages;
drop policy if exists "support_messages_insert_staff_or_admin" on public.support_messages;
drop policy if exists "support_messages_insert_authenticated" on public.support_messages;

create policy "support_messages_select_related_users"
  on public.support_messages
  for select
  to authenticated
  using (
    sender_user_id = auth.uid()
    or exists (
      select 1
      from public.profiles p
      where (
          p.id::text = auth.uid()::text
          or coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        and (
          lower(coalesce(to_jsonb(p) ->> 'role_text', '')) in ('admin', 'provider')
          or lower(coalesce(to_jsonb(p) ->> 'role', '')) = 'proprietaire'
        )
    )
  );

create policy "support_messages_insert_authenticated"
  on public.support_messages
  for insert
  to authenticated
  with check (sender_user_id = auth.uid());

notify pgrst, 'reload schema';

commit;