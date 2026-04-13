begin;

alter table public.properties
  add column if not exists deposit_amount numeric(12,2);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'properties_deposit_amount_nonnegative'
      and conrelid = 'public.properties'::regclass
  ) then
    alter table public.properties
      add constraint properties_deposit_amount_nonnegative
      check (deposit_amount is null or deposit_amount >= 0);
  end if;
end $$;

notify pgrst, 'reload schema';

commit;