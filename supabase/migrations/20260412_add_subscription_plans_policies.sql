drop policy if exists "Admins can insert plans" on public.subscription_plans;
create policy "Admins can insert plans"
  on public.subscription_plans
  for insert
  with check (
    (
      auth.role() = 'service_role'
      or exists (
        select 1 from public.profiles p
        where (p.user_id = auth.uid() or p.id = auth.uid())
          and (p.role = 'admin' or p.role_text in ('admin', 'super_admin'))
      )
    )
  );

-- Policy: Allow admins and super_admins to update subscription_plans
drop policy if exists "Admins can update plans" on public.subscription_plans;
create policy "Admins can update plans"
  on public.subscription_plans
  for update
  using (
    (
      auth.role() = 'service_role'
      or exists (
        select 1 from public.profiles p
        where (p.user_id = auth.uid() or p.id = auth.uid())
          and (p.role = 'admin' or p.role_text in ('admin', 'super_admin'))
      )
    )
  );

-- Policy: Allow admins and super_admins to delete subscription_plans
drop policy if exists "Admins can delete plans" on public.subscription_plans;
create policy "Admins can delete plans"
  on public.subscription_plans
  for delete
  using (
    (
      auth.role() = 'service_role'
      or exists (
        select 1 from public.profiles p
        where (p.user_id = auth.uid() or p.id = auth.uid())
          and (p.role = 'admin' or p.role_text in ('admin', 'super_admin'))
      )
    )
  );

-- Policy: Allow all users to select plans (optional, adjust as needed)
drop policy if exists "All users can view plans" on public.subscription_plans;
create policy "All users can view plans"
  on public.subscription_plans
  for select
  using (true);
