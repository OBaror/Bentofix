begin;

create extension if not exists pgcrypto;

create table if not exists public.provider_financial_documents (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  owner_id uuid not null,
  provider_id uuid not null,
  kind text not null check (kind in ('devis', 'facture')),
  title text not null,
  description text,
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'eur',
  status text not null default 'envoye' check (status in ('brouillon', 'envoye', 'accepte', 'refuse', 'paye')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists provider_financial_documents_owner_idx
  on public.provider_financial_documents(owner_id, created_at desc);

create index if not exists provider_financial_documents_provider_idx
  on public.provider_financial_documents(provider_id, created_at desc);

create index if not exists provider_financial_documents_ticket_idx
  on public.provider_financial_documents(ticket_id);

create or replace function public.set_provider_financial_documents_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_provider_financial_documents_updated_at on public.provider_financial_documents;
create trigger trg_provider_financial_documents_updated_at
before update on public.provider_financial_documents
for each row
execute function public.set_provider_financial_documents_updated_at();

alter table public.provider_financial_documents enable row level security;

grant select, insert, update on public.provider_financial_documents to authenticated;

drop policy if exists "Provider can insert documents" on public.provider_financial_documents;
create policy "Provider can insert documents"
  on public.provider_financial_documents
  for insert to authenticated
  with check (auth.uid() = provider_id);

drop policy if exists "Provider can read own documents" on public.provider_financial_documents;
create policy "Provider can read own documents"
  on public.provider_financial_documents
  for select to authenticated
  using (auth.uid() = provider_id);

drop policy if exists "Owner can read incoming documents" on public.provider_financial_documents;
create policy "Owner can read incoming documents"
  on public.provider_financial_documents
  for select to authenticated
  using (auth.uid() = owner_id);

drop policy if exists "Provider can update own documents" on public.provider_financial_documents;
create policy "Provider can update own documents"
  on public.provider_financial_documents
  for update to authenticated
  using (auth.uid() = provider_id)
  with check (auth.uid() = provider_id);

drop policy if exists "Owner can update status" on public.provider_financial_documents;
create policy "Owner can update status"
  on public.provider_financial_documents
  for update to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

notify pgrst, 'reload schema';

commit;
