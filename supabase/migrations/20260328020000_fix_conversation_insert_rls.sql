-- Ensure private messaging RLS policies exist and allow authenticated users to create conversations

alter table if exists public.conversations enable row level security;
alter table if exists public.conversation_participants enable row level security;
alter table if exists public.direct_messages enable row level security;

-- conversations

drop policy if exists "Conversations are visible to participants" on public.conversations;
create policy "Conversations are visible to participants"
  on public.conversations
  for select to authenticated
  using (
    exists (
      select 1
      from public.conversation_participants cp
      where cp.conversation_id = conversations.id
        and cp.user_id = auth.uid()
    )
  );

drop policy if exists "Authenticated can create conversations" on public.conversations;
create policy "Authenticated can create conversations"
  on public.conversations
  for insert to authenticated
  with check (auth.uid() is not null);

drop policy if exists "Participants can update conversations" on public.conversations;
create policy "Participants can update conversations"
  on public.conversations
  for update to authenticated
  using (
    exists (
      select 1
      from public.conversation_participants cp
      where cp.conversation_id = conversations.id
        and cp.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from public.conversation_participants cp
      where cp.conversation_id = conversations.id
        and cp.user_id = auth.uid()
    )
  );

-- conversation_participants

drop policy if exists "Participants can view participants" on public.conversation_participants;
create policy "Participants can view participants"
  on public.conversation_participants
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Participants can add participants" on public.conversation_participants;
create policy "Participants can add participants"
  on public.conversation_participants
  for insert to authenticated
  with check (auth.uid() is not null);

-- direct_messages

drop policy if exists "Participants can view messages" on public.direct_messages;
create policy "Participants can view messages"
  on public.direct_messages
  for select to authenticated
  using (
    exists (
      select 1
      from public.conversation_participants cp
      where cp.conversation_id = direct_messages.conversation_id
        and cp.user_id = auth.uid()
    )
  );

drop policy if exists "Participants can send messages" on public.direct_messages;
create policy "Participants can send messages"
  on public.direct_messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1
      from public.conversation_participants cp
      where cp.conversation_id = direct_messages.conversation_id
        and cp.user_id = auth.uid()
    )
  );

drop policy if exists "Participants can update messages" on public.direct_messages;
create policy "Participants can update messages"
  on public.direct_messages
  for update to authenticated
  using (
    exists (
      select 1
      from public.conversation_participants cp
      where cp.conversation_id = direct_messages.conversation_id
        and cp.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from public.conversation_participants cp
      where cp.conversation_id = direct_messages.conversation_id
        and cp.user_id = auth.uid()
    )
  );
