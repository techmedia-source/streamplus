drop policy "Users see their own devices" on public.push_subscriptions;
drop policy "Users remove their own devices" on public.push_subscriptions;
create policy "Users see their own devices" on public.push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Users remove their own devices" on public.push_subscriptions
  for delete to authenticated using (user_id = (select auth.uid()));