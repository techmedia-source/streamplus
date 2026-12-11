-- ============ 1. agents: dry_run, started_at ============
alter table public.agents add column if not exists dry_run boolean;
alter table public.agents add column if not exists started_at timestamptz;
grant select (dry_run, started_at) on public.agents to authenticated;

-- ============ 2. private.hub_dry_run ============
create or replace function private.hub_dry_run(_hub uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.agents a
    where a.streamhub_id = _hub and a.revoked_at is null and a.dry_run is true
  )
$$;
revoke all on function private.hub_dry_run(uuid) from public, anon, authenticated;

-- ============ 3. commands: refuse while the Agent is in dry run ============
create or replace function public.commands_block_dry_run()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.streamhub_id is not null and not starts_with(coalesce(new.type, ''), 'org.')
     and private.hub_dry_run(new.streamhub_id) then
    raise exception 'agent_dry_run' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.commands_block_dry_run() from public, anon, authenticated;

drop trigger if exists commands_block_dry_run on public.commands;
create trigger commands_block_dry_run before insert on public.commands
for each row execute function public.commands_block_dry_run();

-- ============ 4. agent_heartbeat: dry_run, started_at ============
create or replace function public.agent_heartbeat(jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_body jsonb := $1;
  v_agent uuid; v_org uuid; v_hub uuid; v_err text;
  v_info jsonb;
  v_status text;
  v_topic text;
  v_quality jsonb;
  v_watched jsonb;
  v_started timestamptz;
begin
  select f.o_agent, f.o_org, f.o_hub, f.o_error into v_agent, v_org, v_hub, v_err
  from private.agent_from_token('agent_heartbeat', 30) f;
  if v_err is not null then
    return jsonb_build_object('ok', false, 'error', v_err);
  end if;
  begin
    if v_body is null or jsonb_typeof(v_body) <> 'object' or octet_length(v_body::text) > 16384 then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    end if;
    v_status := v_body ->> 'hub_status';
    v_info := v_body -> 'hub_info';
    if jsonb_typeof(v_body -> 'hub_status') is distinct from 'string'
       or v_status not in ('ok', 'unreachable', 'auth_error')
       or not private.json_opt(v_body, 'agent_version', 'string')
       or not private.json_opt(v_body, 'hub_last_error', 'string')
       or not private.json_opt(v_body, 'hub_info', 'object')
       or not private.json_opt(v_body, 'dry_run', 'boolean')
       or not private.json_opt(v_body, 'started_at', 'string') then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    end if;
    if jsonb_typeof(v_info) = 'object' and (
         not private.json_opt(v_info, 'version', 'string')
         or not private.json_opt(v_info, 'isoVersion', 'string')
         or not private.json_opt(v_info, 'abusAPIVersion', 'string')
         or not private.json_opt(v_info, 'capabilities', 'object')) then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    end if;
    if jsonb_typeof(v_body -> 'started_at') = 'string' then
      if length(v_body ->> 'started_at') > 40 then
        return jsonb_build_object('ok', false, 'error', 'invalid_payload');
      end if;
      -- Not a timestamp: data_exception, answered below as invalid_payload.
      v_started := (v_body ->> 'started_at')::timestamptz;
    end if;

    update public.agents a set
      last_seen_at = now(),
      version = coalesce(left(nullif(btrim(v_body ->> 'agent_version'), ''), 40), a.version),
      hub_status = v_status::public.hub_status,
      hub_last_error = case when v_status = 'ok' then null else left(v_body ->> 'hub_last_error', 500) end,
      status = 'online',
      dry_run = case when jsonb_typeof(v_body -> 'dry_run') = 'boolean'
        then (v_body ->> 'dry_run')::boolean else a.dry_run end,
      started_at = coalesce(v_started, a.started_at)
    where a.id = v_agent
    returning a.wake_topic into v_topic;

    if jsonb_typeof(v_info) = 'object' then
      update public.streamhubs s set
        firmware_version = coalesce(left(nullif(btrim(v_info ->> 'version'), ''), 80), s.firmware_version),
        api_version = coalesce(left(nullif(btrim(v_info ->> 'abusAPIVersion'), ''), 40), s.api_version),
        capabilities = case
          when jsonb_typeof(v_info -> 'capabilities') = 'object' then
            (v_info -> 'capabilities')
            || case when jsonb_typeof(v_info -> 'isoVersion') = 'string'
                 then jsonb_build_object('isoVersion', v_info -> 'isoVersion') else '{}'::jsonb end
          else s.capabilities end,
        status = 'online'
      where s.id = v_hub;
      -- A certified firmware needs no approval.
      update public.streamhubs s set firmware_approved = s.firmware_version
      where s.id = v_hub and s.firmware_approved is distinct from s.firmware_version
        and exists (select 1 from private.certified_firmwares c where c.version = s.firmware_version);
    else
      update public.streamhubs s set status = 'online' where s.id = v_hub and s.status is distinct from 'online';
    end if;

    select to_jsonb(q) - 'org_id' - 'updated_at' into v_quality
    from public.org_quality_settings q where q.org_id = v_org;
    select coalesce(jsonb_agg(distinct w.input_id), '[]'::jsonb) into v_watched
    from public.watch_sessions w
    join public.inputs i on i.id = w.input_id
    where i.streamhub_id = v_hub and w.expires_at > now();

    return jsonb_build_object(
      'ok', true,
      'server_time', now(),
      'watched_inputs', v_watched,
      'config', jsonb_build_object(
        'poll_ms', 1000,
        'command_poll_ms', 5000,
        'wake_topic', v_topic,
        'quality', coalesce(v_quality, '{}'::jsonb),
        'read_only', private.hub_read_only(v_hub)
      )
    );
  exception
    when data_exception then return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    when others then return jsonb_build_object('ok', false, 'error', 'internal_error');
  end;
end $$;

-- ============ 5. agent_report_event: two diagnostic events ============
create or replace function public.agent_report_event(
  _token text default null, _event text default null, _input uuid default null, _payload jsonb default '{}'::jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_agent uuid; v_org uuid; v_hub uuid; v_err text;
  v_payload jsonb := case when jsonb_typeof(_payload) = 'object' then _payload else '{}'::jsonb end;
  v_key text;
  v_text text;
  v_event public.agent_events%rowtype;
begin
  select f.o_agent, f.o_org, f.o_hub, f.o_error into v_agent, v_org, v_hub, v_err
  from private.agent_from_token('agent_report_event', 120, _token) f;
  if v_err is not null then
    return jsonb_build_object('ok', false, 'error', v_err);
  end if;
  begin
    if _event is null or _event not in (
      'live.dropped', 'unit.disconnected', 'loss.high', 'output.error',
      'hub.unexpected_response', 'agent.events_dropped'
    ) then
      return jsonb_build_object('ok', false, 'error', 'invalid_event');
    end if;
    if octet_length(v_payload::text) > 8192 then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    end if;

    if _event = 'hub.unexpected_response' then
      -- Only the generic path and the name of the field: never a URL, a query or a key.
      if _input is not null
         or jsonb_typeof(v_payload -> 'endpoint') is distinct from 'string'
         or jsonb_typeof(v_payload -> 'field') is distinct from 'string'
         or jsonb_typeof(v_payload -> 'expected') is distinct from 'string'
         or jsonb_typeof(v_payload -> 'got') is distinct from 'string'
         or length(v_payload ->> 'endpoint') > 80
         or length(v_payload ->> 'field') > 80
         or length(v_payload ->> 'expected') > 20
         or length(v_payload ->> 'got') > 20 then
        return jsonb_build_object('ok', false, 'error', 'invalid_payload');
      end if;
      v_text := lower(concat_ws(' ', v_payload ->> 'endpoint', v_payload ->> 'field',
                                v_payload ->> 'expected', v_payload ->> 'got'));
      if position('?' in v_text) > 0 or position('://' in v_text) > 0
         or position('api_key' in v_text) > 0 or position('apikey' in v_text) > 0 then
        return jsonb_build_object('ok', false, 'error', 'invalid_payload');
      end if;
      v_payload := jsonb_build_object(
        'endpoint', v_payload -> 'endpoint', 'field', v_payload -> 'field',
        'expected', v_payload -> 'expected', 'got', v_payload -> 'got');
    elsif _event = 'agent.events_dropped' then
      if _input is not null
         or jsonb_typeof(v_payload -> 'count') is distinct from 'number'
         or (v_payload ->> 'count')::numeric < 1
         or (v_payload ->> 'count')::numeric > 1000000
         or (v_payload ->> 'count')::numeric <> trunc((v_payload ->> 'count')::numeric) then
        return jsonb_build_object('ok', false, 'error', 'invalid_payload');
      end if;
      v_payload := jsonb_build_object('count', v_payload -> 'count');
    end if;

    if _input is not null and not exists (
      select 1 from public.inputs i where i.id = _input and i.streamhub_id = v_hub
    ) then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
    v_key := nullif(btrim(coalesce(v_payload ->> 'key', '')), '');
    if v_key is not null and v_key <> v_hub::text and not exists (
      select 1 from public.outputs o where o.id::text = v_key and o.streamhub_id = v_hub
    ) then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;

    insert into public.agent_events (org_id, streamhub_id, agent_id, input_id, event, payload)
    values (v_org, v_hub, v_agent, _input, _event, v_payload)
    returning * into v_event;
    return jsonb_build_object(
      'ok', true, 'event_id', v_event.id, 'alert_id', v_event.alert_id, 'resolved', v_event.resolved_count
    );
  exception
    when data_exception then return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    when others then return jsonb_build_object('ok', false, 'error', 'internal_error');
  end;
end $$;