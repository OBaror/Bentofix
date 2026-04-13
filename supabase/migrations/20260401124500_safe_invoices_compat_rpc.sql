begin;

create or replace function public.safe_list_invoices_compat()
returns table (
  id uuid,
  amount numeric,
  status text,
  due_date date,
  property_id uuid,
  pdf_url text,
  final_pdf_url text,
  quote_pdf_url text,
  created_at timestamptz
)
language plpgsql
set search_path = public
as $$
begin
  if to_regclass('public.invoices') is null then
    return;
  end if;

  begin
    return query execute $q$
      select
        i.id,
        i.amount,
        i.status::text,
        i.due_date,
        i.property_id,
        i.pdf_url,
        i.final_pdf_url,
        i.quote_pdf_url,
        i.created_at
      from public.invoices i
      order by i.created_at desc
    $q$;
  exception
    when undefined_column then
      return query execute $q$
        select
          i.id,
          i.amount,
          i.status::text,
          i.due_date,
          i.property_id,
          null::text as pdf_url,
          null::text as final_pdf_url,
          null::text as quote_pdf_url,
          i.created_at
        from public.invoices i
        order by i.created_at desc
      $q$;
    when insufficient_privilege or undefined_table then
      return;
    when others then
      return;
  end;
end;
$$;

grant execute on function public.safe_list_invoices_compat() to authenticated;

notify pgrst, 'reload schema';

commit;
