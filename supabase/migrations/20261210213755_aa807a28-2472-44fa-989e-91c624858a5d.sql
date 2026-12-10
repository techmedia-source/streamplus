-- 1. Agents: a token can be revoked at once.
alter table public.agents add column revoked_at timestamptz;
create index agents_token_hash_idx on public.agents (token_hash);

-- 2. Alerts: who closed by hand, and the outcome of the notifications.
alter table public.alerts
  add column resolved_by uuid,
  add column resolved_by_name text,
  add column push_retries integer not null default 0,
  add column push_recipient_count integer,
  add column push_notified_count integer,
  add column push_sent_at timestamptz;
create index alerts_push_pending_idx on public.alerts (opened_at)
  where resolved_at is null and push_retries < 3;

-- 3. Events written by the Agent with its own token.
create table public.agent_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  streamhub_id uuid not null references public.streamhubs(id) on delete cascade,
  agent_id uuid references public.agents(id) on delete set null,
  input_id uuid references public.inputs(id) on delete set null,
  event text not null,
  payload jsonb not null default '{}'::jsonb,
  alert_id uuid references public.alerts(id) on delete set null,
  resolved_count integer not null default 0,
  created_at timestamptz not null default now()
);
grant select, insert on public.agent_events to service_role;
alter table public.agent_events enable row level security;
create index agent_events_agent_created_idx on public.agent_events (agent_id, created_at);
create index agent_events_org_idx on public.agent_events (org_id);
create index agent_events_streamhub_idx on public.agent_events (streamhub_id);
create index agent_events_input_idx on public.agent_events (input_id);
create index agent_events_alert_idx on public.agent_events (alert_id);
create index agent_events_created_idx on public.agent_events (created_at);

-- Wrong tokens, counted per address for the frequency limit.
create table public.agent_auth_failures (
  id bigint generated always as identity primary key,
  ip text not null,
  created_at timestamptz not null default now()
);
grant select on public.agent_auth_failures to service_role;
alter table public.agent_auth_failures enable row level security;
create index agent_auth_failures_ip_idx on public.agent_auth_failures (ip, created_at);

-- 4. The rule engine runs when the event is stored.
create or replace function public.agent_events_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := nullif(btrim(coalesce(new.payload ->> 'key', '')), '');
begin
  if jsonb_typeof(new.payload) <> 'object' then
    new.payload := '{}'::jsonb;
  end if;
  new.payload := new.payload || jsonb_build_object('streamhub_id', new.streamhub_id);
  if (new.payload -> 'resolved') = 'true'::jsonb then
    new.resolved_count := public.resolve_alert(new.org_id, new.event, new.input_id, v_key);
  else
    new.alert_id := public.raise_alert(new.org_id, new.event, new.input_id, new.payload, v_key);
  end if;
  return new;
end $$;
revoke all on function public.agent_events_before_insert() from public, anon, authenticated;

create trigger agent_events_before_insert
  before insert on public.agent_events
  for each row execute function public.agent_events_before_insert();

-- 5. The Agent's only door: its token, compared through its hash.
create or replace function public.agent_report_event(
  _token text, _event text, _input uuid default null, _payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_headers jsonb;
  v_ip text;
  v_agent public.agents%rowtype;
  v_payload jsonb := case when jsonb_typeof(_payload) = 'object' then _payload else '{}'::jsonb end;
  v_key text;
  v_event public.agent_events%rowtype;
begin
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    v_headers := null;
  end;
  v_ip := coalesce(nullif(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)), ''), 'unknown');

  -- Too many wrong tokens from this address in the last minute: nothing is even compared.
  if (select count(*) from public.agent_auth_failures f
      where f.ip = v_ip and f.created_at > now() - interval '1 minute') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  if _token is not null and length(_token) >= 32 then
    select a.* into v_agent
    from public.agents a
    where a.token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex')
      and a.revoked_at is null
    limit 1;
  end if;
  if v_agent.id is null then
    insert into public.agent_auth_failures (ip) values (v_ip);
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;

  if (select count(*) from public.agent_events e
      where e.agent_id = v_agent.id and e.created_at > now() - interval '1 minute') >= 120 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  if _event is null or _event not in ('live.dropped', 'unit.disconnected', 'loss.high', 'output.error') then
    return jsonb_build_object('ok', false, 'error', 'invalid_event');
  end if;
  if pg_column_size(v_payload) > 8000 then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  -- Only the inputs and outputs of the Agent's own StreamHub.
  if _input is not null and not exists (
    select 1 from public.inputs i where i.id = _input and i.streamhub_id = v_agent.streamhub_id
  ) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  v_key := nullif(btrim(coalesce(v_payload ->> 'key', '')), '');
  if v_key is not null and v_key <> v_agent.streamhub_id::text and not exists (
    select 1 from public.outputs o where o.id::text = v_key and o.streamhub_id = v_agent.streamhub_id
  ) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  insert into public.agent_events (org_id, streamhub_id, agent_id, input_id, event, payload)
  values (v_agent.org_id, v_agent.streamhub_id, v_agent.id, _input, _event, v_payload)
  returning * into v_event;
  return jsonb_build_object(
    'ok', true, 'event_id', v_event.id, 'alert_id', v_event.alert_id, 'resolved', v_event.resolved_count
  );
end $$;
revoke all on function public.agent_report_event(text, text, uuid, jsonb) from public;
grant execute on function public.agent_report_event(text, text, uuid, jsonb) to anon, authenticated, service_role;

-- The fake Agent of the simulator takes the same path, only on a simulated StreamHub.
create or replace function public.sim_report_event(_hub uuid, _event text, _input uuid, _payload jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_org uuid := public.sim_assert_hub(_hub);
  v_agent uuid;
  v_event public.agent_events%rowtype;
begin
  if _input is not null and not exists (
    select 1 from public.inputs i where i.id = _input and i.streamhub_id = _hub
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select a.id into v_agent from public.agents a where a.streamhub_id = _hub limit 1;
  insert into public.agent_events (org_id, streamhub_id, agent_id, input_id, event, payload)
  values (v_org, _hub, v_agent, _input, _event,
    case when jsonb_typeof(_payload) = 'object' then _payload else '{}'::jsonb end)
  returning * into v_event;
  return jsonb_build_object('alert_id', v_event.alert_id, 'resolved', v_event.resolved_count);
end $$;
revoke all on function public.sim_report_event(uuid, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.sim_report_event(uuid, text, uuid, jsonb) to service_role;

-- 6. "Ci penso io" keeps the alert open; closing by hand is for owner, admin and regia.
create or replace function public.acknowledge_alert(_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_alert public.alerts%rowtype;
  v_name text;
begin
  select * into v_alert from public.alerts a where a.id = _id for update;
  if not found or v_uid is null
     or not public.can_see_alert(v_alert.org_id, v_alert.notify_roles, v_alert.input_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_alert.resolved_at is not null then
    raise exception 'alert_already_closed' using errcode = 'P0001';
  end if;
  if v_alert.acknowledged_at is not null then
    raise exception 'alert_already_taken' using errcode = 'P0001';
  end if;
  select nullif(btrim(p.display_name), '') into v_name from public.profiles p where p.id = v_uid;
  update public.alerts a set
    acknowledged_by = v_uid, acknowledged_by_name = v_name, acknowledged_at = now()
  where a.id = _id;
end $$;

create or replace function public.close_alert(_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_alert public.alerts%rowtype;
  v_name text;
begin
  select * into v_alert from public.alerts a where a.id = _id for update;
  if not found or v_uid is null or not public.can_direct_org(v_alert.org_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_alert.resolved_at is not null then
    raise exception 'alert_already_closed' using errcode = 'P0001';
  end if;
  select nullif(btrim(p.display_name), '') into v_name from public.profiles p where p.id = v_uid;
  update public.alerts a set resolved_at = now(), resolved_by = v_uid, resolved_by_name = v_name
  where a.id = _id;
end $$;
revoke all on function public.close_alert(uuid) from public, anon;
grant execute on function public.close_alert(uuid) to authenticated;

-- 7. Recipients of an alert, handed out once per attempt.
create or replace function public.claim_alert_push(_alert uuid)
returns table(subscription_id uuid, endpoint text, p256dh text, auth text, locale text, event text,
  org_name text, input_label text, streamhub_label text, payload jsonb)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alert public.alerts%rowtype;
begin
  update public.alerts a set notified_at = now(), push_sent_at = null
  where a.id = _alert and a.notified_at is null and a.resolved_at is null
  returning * into v_alert;
  if not found or public.org_suspended(v_alert.org_id) then
    return;
  end if;
  -- A rule switched off after the alert opened sends nothing more.
  if v_alert.rule_id is not null and not exists (
    select 1 from public.alert_rules r where r.id = v_alert.rule_id and r.enabled
  ) then
    return;
  end if;
  return query
    select ps.id, ps.endpoint, ps.p256dh, ps.auth, p.locale,
      v_alert.event, o.name, v_alert.input_label, v_alert.streamhub_label, v_alert.payload
    from public.memberships m
    join public.organizations o on o.id = m.org_id
    join public.profiles p on p.id = m.user_id
    join public.push_subscriptions ps on ps.user_id = m.user_id
    where m.org_id = v_alert.org_id
      and m.role = any(v_alert.notify_roles)
      and (
        m.role <> 'operatore'
        or (v_alert.input_id is not null and exists (
          select 1 from public.input_assignments ia
          where ia.input_id = v_alert.input_id and ia.user_id = m.user_id
        ))
      );
end $$;

create or replace function public.report_alert_push(_alert uuid, _recipients integer, _notified integer)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.alerts a set
    push_recipient_count = greatest(coalesce(_recipients, 0), 0),
    push_notified_count = greatest(coalesce(_notified, 0), 0),
    push_sent_at = now()
  where a.id = _alert
$$;
revoke all on function public.report_alert_push(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.report_alert_push(uuid, integer, integer) to service_role;

-- 8. Every minute: stuck commands, silent Agents, notifications to send again, old rows.
create or replace function public.run_watchdog()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
begin
  for r in
    update public.commands c set status = 'failed', error = 'agent_no_result', finished_at = now()
    where c.status = 'running' and coalesce(c.started_at, c.created_at) < now() - interval '60 seconds'
    returning c.id, c.org_id, c.input_id, c.streamhub_id, c.type
  loop
    v_count := v_count + 1;
    perform public.raise_alert(
      r.org_id, 'command.no_response', r.input_id,
      jsonb_build_object('command_id', r.id, 'command_type', r.type, 'streamhub_id', r.streamhub_id),
      r.id::text
    );
  end loop;

  for r in
    select a.id, a.org_id, a.streamhub_id, a.last_seen_at
    from public.agents a
    join public.streamhubs s on s.id = a.streamhub_id
    where not s.is_simulated and a.last_seen_at is not null
  loop
    if r.last_seen_at < now() - interval '15 seconds' then
      perform public.raise_alert(
        r.org_id, 'agent.offline', null,
        jsonb_build_object(
          'streamhub_id', r.streamhub_id,
          'duration_s', floor(extract(epoch from (now() - r.last_seen_at)))
        ),
        r.streamhub_id::text
      );
    else
      perform public.resolve_alert(r.org_id, 'agent.offline', null, r.streamhub_id::text);
    end if;
  end loop;

  -- Open alerts whose notifications reached nobody: the change of push_retries is what the
  -- database webhook forwards to the sender. Three more attempts at most.
  update public.alerts a set notified_at = null, push_sent_at = null, push_retries = a.push_retries + 1
  where a.resolved_at is null and a.push_retries < 3
    and a.opened_at < now() - interval '30 seconds'
    and not public.org_suspended(a.org_id)
    and (
      a.notified_at is null
      or (a.notified_at < now() - interval '30 seconds'
          and (a.push_sent_at is null
               or (a.push_notified_count = 0 and a.push_recipient_count > 0)))
    );

  delete from public.agent_auth_failures f where f.created_at < now() - interval '1 hour';
  delete from public.agent_events e where e.created_at < now() - interval '30 days';
  return v_count;
end $$;