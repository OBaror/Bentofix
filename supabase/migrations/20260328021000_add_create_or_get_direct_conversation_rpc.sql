-- Robust RPC for direct messaging creation that is resilient to RLS policy drift

create or replace function public.create_or_get_direct_conversation(target_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_current_user_id uuid;
  v_conversation_id uuid;
begin
  v_current_user_id := auth.uid();

  if v_current_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if target_user_id is null then
    raise exception 'Target user is required';
  end if;

  if target_user_id = v_current_user_id then
    raise exception 'Conversation with self is not allowed';
  end if;

  -- Reuse an existing direct conversation that contains exactly these two users.
  select c.id
    into v_conversation_id
  from public.conversations c
  join public.conversation_participants cp_current
    on cp_current.conversation_id = c.id
   and cp_current.user_id = v_current_user_id
  join public.conversation_participants cp_target
    on cp_target.conversation_id = c.id
   and cp_target.user_id = target_user_id
  where not exists (
    select 1
    from public.conversation_participants cp_other
    where cp_other.conversation_id = c.id
      and cp_other.user_id not in (v_current_user_id, target_user_id)
  )
  order by c.last_message_at desc
  limit 1;

  if v_conversation_id is not null then
    return v_conversation_id;
  end if;

  insert into public.conversations (last_message_at)
  values (now())
  returning id into v_conversation_id;

  insert into public.conversation_participants (conversation_id, user_id)
  values
    (v_conversation_id, v_current_user_id),
    (v_conversation_id, target_user_id)
  on conflict (conversation_id, user_id) do nothing;

  return v_conversation_id;
end;
$$;

revoke all on function public.create_or_get_direct_conversation(uuid) from public;
grant execute on function public.create_or_get_direct_conversation(uuid) to authenticated;
