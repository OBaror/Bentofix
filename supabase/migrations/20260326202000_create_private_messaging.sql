-- Private realtime messaging

create extension if not exists pgcrypto;

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);

create table if not exists public.conversation_participants (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  unique (conversation_id, user_id)
);

create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null,
  content text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists conversation_participants_user_idx
  on public.conversation_participants(user_id, conversation_id);

create index if not exists direct_messages_conversation_idx
  on public.direct_messages(conversation_id, created_at);

create index if not exists direct_messages_unread_idx
  on public.direct_messages(conversation_id, is_read)
  where is_read = false;

alter table public.conversations enable row level security;
alter table public.conversation_participants enable row level security;
alter table public.direct_messages enable row level security;

drop policy if exists "Conversations are visible to participants" on public.conversations;
create policy "Conversations are visible to participants"
  on public.conversations
  for select
  using (
    exists (
      select 1 from public.conversation_participants cp
      where cp.conversation_id = conversations.id and cp.user_id = auth.uid()
    )
  );

drop policy if exists "Authenticated can create conversations" on public.conversations;
create policy "Authenticated can create conversations"
  on public.conversations
  for insert
  with check (auth.uid() is not null);

drop policy if exists "Participants can update conversations" on public.conversations;
create policy "Participants can update conversations"
  on public.conversations
  for update
  using (
    exists (
      select 1 from public.conversation_participants cp
      where cp.conversation_id = conversations.id and cp.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.conversation_participants cp
      where cp.conversation_id = conversations.id and cp.user_id = auth.uid()
    )
  );

drop policy if exists "Participants can view participants" on public.conversation_participants;
create policy "Participants can view participants"
  on public.conversation_participants
  for select
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.conversation_participants cp
      where cp.conversation_id = conversation_participants.conversation_id
        and cp.user_id = auth.uid()
    )
  );

drop policy if exists "Participants can add participants" on public.conversation_participants;
create policy "Participants can add participants"
  on public.conversation_participants
  for insert
  with check (
    auth.uid() = user_id
    or exists (
      select 1 from public.conversation_participants cp
      where cp.conversation_id = conversation_participants.conversation_id
        and cp.user_id = auth.uid()
    )
  );

drop policy if exists "Participants can view messages" on public.direct_messages;
create policy "Participants can view messages"
  on public.direct_messages
  for select
  using (
    exists (
      select 1 from public.conversation_participants cp
      where cp.conversation_id = direct_messages.conversation_id
        and cp.user_id = auth.uid()
    )
  );

drop policy if exists "Participants can send messages" on public.direct_messages;
create policy "Participants can send messages"
  on public.direct_messages
  for insert
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.conversation_participants cp
      where cp.conversation_id = direct_messages.conversation_id
        and cp.user_id = auth.uid()
    )
  );

drop policy if exists "Participants can update messages" on public.direct_messages;
create policy "Participants can update messages"
  on public.direct_messages
  for update
  using (
    exists (
      select 1 from public.conversation_participants cp
      where cp.conversation_id = direct_messages.conversation_id
        and cp.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.conversation_participants cp
      where cp.conversation_id = direct_messages.conversation_id
        and cp.user_id = auth.uid()
    )
  );
