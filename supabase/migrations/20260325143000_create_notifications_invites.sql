create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_email text not null,
  sender_id uuid not null,
  property_id uuid not null references public.properties(id) on delete cascade,
  type text not null default 'invitation' check (type in ('invitation')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_recipient_email
  on public.notifications (lower(recipient_email));

create index if not exists idx_notifications_sender_id
  on public.notifications (sender_id, created_at desc);

create index if not exists idx_notifications_status
  on public.notifications (status);

alter table public.notifications enable row level security;

drop policy if exists "notifications_select_recipient_or_sender" on public.notifications;
create policy "notifications_select_recipient_or_sender"
  on public.notifications
  for select
  to authenticated
  using (
    lower(recipient_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    or sender_id = auth.uid()
  );

drop policy if exists "notifications_insert_owner_only" on public.notifications;
create policy "notifications_insert_owner_only"
  on public.notifications
  for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and type = 'invitation'
    and exists (
      select 1
      from public.profiles p
      where p.user_id = auth.uid()
        and p.role = 'proprietaire'
    )
    and exists (
      select 1
      from public.properties pr
      where pr.id = property_id
        and pr.owner_id = auth.uid()
    )
  );

drop policy if exists "notifications_update_recipient_status" on public.notifications;
create policy "notifications_update_recipient_status"
  on public.notifications
  for update
  to authenticated
  using (
    lower(recipient_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
  with check (
    lower(recipient_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    and type = 'invitation'
  );
