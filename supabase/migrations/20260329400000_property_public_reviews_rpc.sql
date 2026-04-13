begin;

create or replace function public.get_property_public_reviews(p_property_id uuid)
returns table (
  id uuid,
  rating integer,
  comment text,
  created_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select
    pr.id,
    pr.rating,
    pr.comment,
    pr.created_at
  from public.provider_reviews pr
  join public.tickets t
    on t.id = pr.ticket_id
  where coalesce(to_jsonb(t) ->> 'property_id', '') = p_property_id::text
  order by pr.created_at desc
  limit 12;
$$;

grant execute on function public.get_property_public_reviews(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;