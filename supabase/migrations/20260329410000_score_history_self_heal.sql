begin;

create table if not exists public.score_history (
  id uuid default gen_random_uuid() primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  change_amount integer not null,
  reason text not null,
  source text not null default 'manual',
  admin_id uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists idx_score_history_user_id
  on public.score_history(user_id);

create index if not exists idx_score_history_created_at
  on public.score_history(created_at desc);

alter table public.score_history enable row level security;

drop policy if exists "score_history_select_own_or_admin" on public.score_history;
create policy "score_history_select_own_or_admin"
  on public.score_history for select to authenticated
  using (
    user_id in (
      select p.id
      from public.profiles p
      where p.id::text = auth.uid()::text
         or coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
    )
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

drop policy if exists "score_history_insert_admin" on public.score_history;
create policy "score_history_insert_admin"
  on public.score_history for insert to authenticated
  with check (
    exists (
      select 1
      from public.profiles p
      where (
          p.id::text = auth.uid()::text
          or coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        and lower(coalesce(to_jsonb(p) ->> 'role_text', '')) in ('admin', 'super_admin')
    )
  );

grant select on public.score_history to authenticated;

notify pgrst, 'reload schema';

commit;