-- Notifications table for realtime header inbox
-- Keeps compatibility with potential legacy columns if table already exists.

create extension if not exists pgcrypto;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  title text not null default 'Notification',
  message text not null default '',
  type text not null default 'systeme' check (type in ('invitation', 'ticket', 'chat', 'systeme')),
  link text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.notifications
  add column if not exists user_id uuid,
  add column if not exists title text not null default 'Notification',
  add column if not exists message text not null default '',
  add column if not exists type text not null default 'systeme',
  add column if not exists link text,
  add column if not exists is_read boolean not null default false,
  add column if not exists created_at timestamptz not null default now();

-- Optional compatibility columns used by older UI paths.
alter table public.notifications
  add column if not exists recipient_email text,
  add column if not exists status text,
  add column if not exists sender_id uuid,
  add column if not exists property_id uuid;

create index if not exists notifications_user_id_created_at_idx
  on public.notifications (user_id, created_at desc);

create index if not exists notifications_unread_idx
  on public.notifications (user_id, is_read)
  where is_read = false;

alter table public.notifications enable row level security;

drop policy if exists "Users can view their notifications" on public.notifications;
create policy "Users can view their notifications"
  on public.notifications
  for select
  using (
    auth.uid() = user_id
    or lower(coalesce(recipient_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

drop policy if exists "Users can update their notifications" on public.notifications;
create policy "Users can update their notifications"
  on public.notifications
  for update
  using (
    auth.uid() = user_id
    or lower(coalesce(recipient_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
  with check (
    auth.uid() = user_id
    or lower(coalesce(recipient_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
