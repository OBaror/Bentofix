begin;

do $$
begin
	if to_regtype('public.subscription_tier') is null then
		create type public.subscription_tier as enum ('free', 'pro', 'premium');
	elsif not exists (
		select 1
		from pg_type t
		join pg_namespace n on n.oid = t.typnamespace
		join pg_enum e on e.enumtypid = t.oid
		where n.nspname = 'public'
			and t.typname = 'subscription_tier'
			and e.enumlabel = 'premium'
	) then
		alter type public.subscription_tier add value 'premium' after 'pro';
	end if;
end
$$;

notify pgrst, 'reload schema';

commit;