begin;

alter table public.tickets enable row level security;

drop policy if exists "Users can create tickets" on public.tickets;
drop policy if exists "tickets_insert_user_or_owner" on public.tickets;

create policy "tickets_insert_user_or_owner"
  on public.tickets
  for insert
  to authenticated
  with check (user_id = auth.uid());

commit;