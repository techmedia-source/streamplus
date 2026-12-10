create or replace function public.command_read_scope(_org uuid)
returns text
language sql
stable security invoker
set search_path = ''
as $$
  select case
    when not public.has_org_access(_org) then 'none'
    when public.my_org_role(_org) in ('owner', 'admin', 'regia') then 'all'
    when public.my_org_role(_org) = 'operatore' then 'own'
    else 'none'
  end
$$;
revoke execute on function public.command_read_scope(uuid) from public, anon;
grant execute on function public.command_read_scope(uuid) to authenticated, service_role;