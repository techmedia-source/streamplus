create or replace function public.agents_close_hub_alert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_label text;
begin
  if tg_op = 'DELETE' then
    -- An Agent replaced by a new installation leaves the alert to the new Agent.
    if exists (select 1 from public.streamhubs s where s.id = old.streamhub_id) then
      return null;
    end if;
    v_reason := 'streamhub_removed';
  elsif old.revoked_at is null and new.revoked_at is not null then
    v_reason := 'agent_revoked';
  else
    return null;
  end if;

  for v_label in
    update public.alerts a set resolved_at = now(), close_note = v_reason
    where a.org_id = old.org_id and a.event = 'hub.unreachable' and a.resolved_at is null
      and a.subject_key = old.streamhub_id::text
    returning a.streamhub_label
  loop
    perform public.log_admin_event(old.org_id, 'alert.closed', v_label, null,
      jsonb_build_object('alert', 'hub.unreachable', 'reason', v_reason));
  end loop;
  return null;
end $$;
revoke all on function public.agents_close_hub_alert() from public, anon, authenticated, service_role;

create trigger agents_close_hub_alert after delete or update of revoked_at on public.agents
  for each row execute function public.agents_close_hub_alert();