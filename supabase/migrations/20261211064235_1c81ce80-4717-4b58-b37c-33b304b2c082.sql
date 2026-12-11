-- ============ Inputs: identity is uid, hub_index is only data ============
alter table public.inputs alter column uid set not null;
alter table public.inputs drop constraint inputs_streamhub_id_hub_index_key;
create index inputs_streamhub_hub_index_idx on public.inputs (streamhub_id, hub_index);
alter table public.inputs add constraint inputs_streamhub_id_uid_key unique (streamhub_id, uid);

-- ============ Agents: wake channel; StreamHubs: approved firmware ============
alter table public.agents
  add column wake_topic text not null default ('agent-wake:' || replace(gen_random_uuid()::text, '-', ''));
create unique index agents_wake_topic_key on public.agents (wake_topic);

alter table public.streamhubs add column firmware_approved text;

-- ============ Private bookkeeping ============
create table private.agent_calls (
  agent_id uuid not null references public.agents(id) on delete cascade,
  fn text not null,
  minute timestamptz not null,
  n integer not null default 1,
  primary key (agent_id, fn, minute)
);
create index agent_calls_minute_idx on private.agent_calls (minute);
alter table private.agent_calls enable row level security;

create table private.agent_preview_marks (
  input_id uuid not null references public.inputs(id) on delete cascade,
  mode text not null,
  at timestamptz not null,
  primary key (input_id, mode)
);
alter table private.agent_preview_marks enable row level security;

create table private.certified_firmwares (
  version text primary key,
  added_at timestamptz not null default now()
);
alter table private.certified_firmwares enable row level security;

-- ============ Common gate of every Agent call ============
create or replace function private.agent_from_token(
  _fn text, _per_minute integer, _token text default null,
  out o_agent uuid, out o_org uuid, out o_hub uuid, out o_error text
)
language plpgsql security definer set search_path = '' as $$
declare
  v_headers jsonb;
  v_ip text;
  v_token text;
  v_n integer;
begin
  -- 1. The token comes from the x-agent-token header.
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    v_headers := null;
  end;
  v_token := coalesce(nullif(v_headers ->> 'x-agent-token', ''), nullif(_token, ''));
  v_ip := coalesce(
    nullif(btrim(substring(coalesce(v_headers ->> 'x-forwarded-for', '') from '[^,]*$')), ''),
    'unknown'
  );

  -- 2. Too many wrong tokens from this address in the last minute: nothing is compared.
  if (select count(*) from public.agent_auth_failures f
      where f.ip = v_ip and f.created_at > now() - interval '1 minute') >= 10 then
    o_error := 'rate_limited';
    return;
  end if;

  -- 3. Hash of the token, Agent not revoked.
  if v_token is not null and length(v_token) >= 32 then
    select a.id, a.org_id, a.streamhub_id into o_agent, o_org, o_hub
    from public.agents a
    where a.token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex')
      and a.revoked_at is null
    limit 1;
  end if;
  if o_agent is null then
    insert into public.agent_auth_failures (ip) values (v_ip);
    o_error := 'unauthorized';
    return;
  end if;

  -- 4. Suspended organization.
  if public.org_suspended(o_org) then
    o_error := 'org_suspended';
    return;
  end if;

  -- 5. Frequency limit per Agent and per function.
  insert into private.agent_calls as c (agent_id, fn, minute, n)
  values (o_agent, _fn, date_trunc('minute', now()), 1)
  on conflict (agent_id, fn, minute) do update set n = c.n + 1
  returning c.n into v_n;
  if v_n > _per_minute then
    o_error := 'rate_limited';
    return;
  end if;
end $$;
revoke all on function private.agent_from_token(text, integer, text) from public, anon, authenticated;

-- A real StreamHub takes no command until the firmware it reports has been approved.
create or replace function private.hub_read_only(_hub uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select not s.is_simulated
      and (s.firmware_version is null or s.firmware_approved is distinct from s.firmware_version)
    from public.streamhubs s where s.id = _hub
  ), true)
$$;
revoke all on function private.hub_read_only(uuid) from public, anon, authenticated;

-- Optional field of a payload: absent, null, or of the expected JSON type.
create or replace function private.json_opt(_obj jsonb, _key text, _type text)
returns boolean language sql immutable set search_path = '' as $$
  select not (_obj ? _key) or jsonb_typeof(_obj -> _key) in ('null', _type)
$$;
revoke all on function private.json_opt(jsonb, text, text) from public, anon, authenticated;

-- ============ 2. agent_heartbeat ============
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
       or not private.json_opt(v_body, 'hub_info', 'object') then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    end if;
    if jsonb_typeof(v_info) = 'object' and (
         not private.json_opt(v_info, 'version', 'string')
         or not private.json_opt(v_info, 'isoVersion', 'string')
         or not private.json_opt(v_info, 'abusAPIVersion', 'string')
         or not private.json_opt(v_info, 'capabilities', 'object')) then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    end if;

    update public.agents a set
      last_seen_at = now(),
      version = coalesce(left(nullif(btrim(v_body ->> 'agent_version'), ''), 40), a.version),
      hub_status = v_status::public.hub_status,
      hub_last_error = case when v_status = 'ok' then null else left(v_body ->> 'hub_last_error', 500) end,
      status = 'online'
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

-- ============ 3. agent_sync_state ============
create or replace function public.agent_sync_state(jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_body jsonb := $1;
  v_agent uuid; v_org uuid; v_hub uuid; v_err text;
  v_inputs jsonb; v_outputs jsonb;
  v_in_map jsonb; v_out_map jsonb;
begin
  select f.o_agent, f.o_org, f.o_hub, f.o_error into v_agent, v_org, v_hub, v_err
  from private.agent_from_token('agent_sync_state', 120) f;
  if v_err is not null then
    return jsonb_build_object('ok', false, 'error', v_err);
  end if;
  begin
    if v_body is null or jsonb_typeof(v_body) <> 'object' or octet_length(v_body::text) > 262144
       or jsonb_typeof(v_body -> 'poll_ok') is distinct from 'boolean'
       or jsonb_typeof(v_body -> 'full') is distinct from 'boolean'
       or jsonb_typeof(v_body -> 'inputs') is distinct from 'array'
       or jsonb_typeof(v_body -> 'outputs') is distinct from 'array' then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    end if;
    v_inputs := v_body -> 'inputs';
    v_outputs := v_body -> 'outputs';
    if jsonb_array_length(v_inputs) > 64 or jsonb_array_length(v_outputs) > 64 then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    end if;

    if exists (
      select 1 from jsonb_array_elements(v_inputs) e
      where jsonb_typeof(e) <> 'object'
        or jsonb_typeof(e -> 'uid') is distinct from 'string' or btrim(e ->> 'uid') = '' or length(e ->> 'uid') > 200
        or jsonb_typeof(e -> 'hub_index') is distinct from 'number'
        or (e ->> 'hub_index')::numeric <> trunc((e ->> 'hub_index')::numeric)
        or (e ->> 'hub_index')::numeric not between 0 and 100000
        or not private.json_opt(e, 'hardware_id', 'string')
        or not private.json_opt(e, 'display_name', 'string')
        or not private.json_opt(e, 'product', 'string')
        or not private.json_opt(e, 'firmware', 'string')
        or not private.json_opt(e, 'message', 'string')
        or not private.json_opt(e, 'mission_id', 'string')
        or not private.json_opt(e, 'channel_status', 'number')
        or not private.json_opt(e, 'connection_status', 'number')
        or not private.json_opt(e, 'recorder_status', 'number')
        or not private.json_opt(e, 'lat', 'number')
        or not private.json_opt(e, 'lon', 'number')
        or not private.json_opt(e, 'quality', 'string')
        or not private.json_opt(e, 'state', 'object')
        or (jsonb_typeof(e -> 'channel_status') = 'number' and (e ->> 'channel_status') not in ('0', '1', '2', '3'))
        or (jsonb_typeof(e -> 'connection_status') = 'number' and (e ->> 'connection_status') not in ('0', '1', '2', '3'))
        or (jsonb_typeof(e -> 'recorder_status') = 'number' and (e ->> 'recorder_status') not in ('0', '1', '2', '3', '4'))
        or (jsonb_typeof(e -> 'quality') = 'string' and (e ->> 'quality') not in ('good', 'warn', 'bad'))
        or (jsonb_typeof(e -> 'lat') = 'number' and (e ->> 'lat')::numeric not between -90 and 90)
        or (jsonb_typeof(e -> 'lon') = 'number' and (e ->> 'lon')::numeric not between -180 and 180)
    ) or (select count(distinct e ->> 'uid') from jsonb_array_elements(v_inputs) e) <> jsonb_array_length(v_inputs) then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    end if;

    if exists (
      select 1 from jsonb_array_elements(v_outputs) e
      where jsonb_typeof(e) <> 'object'
        or jsonb_typeof(e -> 'kind') is distinct from 'string' or (e ->> 'kind') not in ('sdi', 'ndi', 'ip')
        or jsonb_typeof(e -> 'hub_key') is distinct from 'string' or btrim(e ->> 'hub_key') = '' or length(e ->> 'hub_key') > 200
        or not private.json_opt(e, 'name', 'string')
        or not private.json_opt(e, 'status', 'number')
        or (jsonb_typeof(e -> 'status') = 'number' and (e ->> 'status')::numeric <> trunc((e ->> 'status')::numeric))
        or not private.json_opt(e, 'input_uid', 'string')
        or not private.json_opt(e, 'lockstate', 'boolean')
        or not private.json_opt(e, 'mode', 'string')
        or not private.json_opt(e, 'message', 'string')
    ) or (select count(distinct (e ->> 'kind') || '/' || (e ->> 'hub_key')) from jsonb_array_elements(v_outputs) e)
         <> jsonb_array_length(v_outputs) then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    end if;

    if (v_body ->> 'poll_ok')::boolean then
      update public.agents a set last_poll_at = now() where a.id = v_agent;
    end if;

    -- Inputs: one row per (streamhub, uid). A field left out keeps its value; custom_name is never touched.
    insert into public.inputs as i (
      org_id, streamhub_id, uid, hub_index, hardware_id, display_name, channel_status, connection_status,
      recorder_status, product, firmware, lat, lon, message, mission_id, quality, state, updated_at
    )
    select v_org, v_hub, e ->> 'uid', (e ->> 'hub_index')::integer,
      case when e ? 'hardware_id' then left(e ->> 'hardware_id', 200) else cur.hardware_id end,
      case when e ? 'display_name' then left(e ->> 'display_name', 200) else cur.display_name end,
      case when e ? 'channel_status' then coalesce((e ->> 'channel_status')::integer, 0) else coalesce(cur.channel_status, 0) end,
      case when e ? 'connection_status' then coalesce((e ->> 'connection_status')::integer, 0) else coalesce(cur.connection_status, 0) end,
      case when e ? 'recorder_status' then coalesce((e ->> 'recorder_status')::integer, 0) else coalesce(cur.recorder_status, 0) end,
      case when e ? 'product' then left(e ->> 'product', 200) else cur.product end,
      case when e ? 'firmware' then left(e ->> 'firmware', 200) else cur.firmware end,
      case when e ? 'lat' then (e ->> 'lat')::double precision else cur.lat end,
      case when e ? 'lon' then (e ->> 'lon')::double precision else cur.lon end,
      case when e ? 'message' then left(e ->> 'message', 500) else cur.message end,
      case when e ? 'mission_id' then left(e ->> 'mission_id', 200) else cur.mission_id end,
      case when e ? 'quality' then (e ->> 'quality')::public.input_quality else cur.quality end,
      case when e ? 'state' and jsonb_typeof(e -> 'state') = 'object' then e -> 'state'
           when e ? 'state' then '{}'::jsonb
           else coalesce(cur.state, '{}'::jsonb) end,
      now()
    from jsonb_array_elements(v_inputs) e
    left join public.inputs cur on cur.streamhub_id = v_hub and cur.uid = e ->> 'uid'
    on conflict (streamhub_id, uid) do update set
      hub_index = excluded.hub_index, hardware_id = excluded.hardware_id, display_name = excluded.display_name,
      channel_status = excluded.channel_status, connection_status = excluded.connection_status,
      recorder_status = excluded.recorder_status, product = excluded.product, firmware = excluded.firmware,
      lat = excluded.lat, lon = excluded.lon, message = excluded.message, mission_id = excluded.mission_id,
      quality = excluded.quality, state = excluded.state, updated_at = now()
    where (i.hub_index, i.hardware_id, i.display_name, i.channel_status, i.connection_status, i.recorder_status,
           i.product, i.firmware, i.lat, i.lon, i.message, i.mission_id, i.quality, i.state)
          is distinct from
          (excluded.hub_index, excluded.hardware_id, excluded.display_name, excluded.channel_status,
           excluded.connection_status, excluded.recorder_status, excluded.product, excluded.firmware,
           excluded.lat, excluded.lon, excluded.message, excluded.mission_id, excluded.quality, excluded.state);

    -- Full snapshot: an input that is no longer there becomes free. It is never deleted.
    if (v_body ->> 'full')::boolean then
      update public.inputs i set
        channel_status = 0, connection_status = 0, recorder_status = 0, quality = null, updated_at = now()
      where i.streamhub_id = v_hub
        and not exists (select 1 from jsonb_array_elements(v_inputs) e where e ->> 'uid' = i.uid)
        and (i.channel_status <> 0 or i.connection_status <> 0 or i.recorder_status <> 0 or i.quality is not null);
    end if;

    -- Outputs: one row per (streamhub, kind, hub_key); input_uid is translated to the input of this StreamHub.
    insert into public.outputs as o (
      org_id, streamhub_id, kind, hub_key, name, status, input_id, lockstate, mode, message, updated_at
    )
    select v_org, v_hub, (e ->> 'kind')::public.output_kind, e ->> 'hub_key',
      case when e ? 'name' then left(e ->> 'name', 200) else cur.name end,
      case when e ? 'status' then coalesce((e ->> 'status')::integer, 0) else coalesce(cur.status, 0) end,
      case when e ? 'input_uid' then
        (select i.id from public.inputs i where i.streamhub_id = v_hub and i.uid = e ->> 'input_uid')
      else cur.input_id end,
      case when e ? 'lockstate' then coalesce((e ->> 'lockstate')::boolean, false) else coalesce(cur.lockstate, false) end,
      case when e ? 'mode' then left(e ->> 'mode', 200) else cur.mode end,
      case when e ? 'message' then left(e ->> 'message', 500) else cur.message end,
      now()
    from jsonb_array_elements(v_outputs) e
    left join public.outputs cur
      on cur.streamhub_id = v_hub and cur.kind = (e ->> 'kind')::public.output_kind and cur.hub_key = e ->> 'hub_key'
    on conflict (streamhub_id, kind, hub_key) do update set
      name = excluded.name, status = excluded.status, input_id = excluded.input_id,
      lockstate = excluded.lockstate, mode = excluded.mode, message = excluded.message, updated_at = now()
    where (o.name, o.status, o.input_id, o.lockstate, o.mode, o.message)
          is distinct from
          (excluded.name, excluded.status, excluded.input_id, excluded.lockstate, excluded.mode, excluded.message);

    select coalesce(jsonb_agg(jsonb_build_object('uid', i.uid, 'id', i.id) order by i.hub_index), '[]'::jsonb)
      into v_in_map from public.inputs i where i.streamhub_id = v_hub;
    select coalesce(jsonb_agg(jsonb_build_object('kind', o.kind, 'hub_key', o.hub_key, 'id', o.id) order by o.kind, o.hub_key), '[]'::jsonb)
      into v_out_map from public.outputs o where o.streamhub_id = v_hub;
    return jsonb_build_object('ok', true, 'inputs', v_in_map, 'outputs', v_out_map);
  exception
    when data_exception then return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    when others then return jsonb_build_object('ok', false, 'error', 'internal_error');
  end;
end $$;

-- ============ 4. agent_report_links ============
create or replace function public.agent_report_links(jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_body jsonb := $1;
  v_agent uuid; v_org uuid; v_hub uuid; v_err text;
  v_samples jsonb;
  v_count integer;
begin
  select f.o_agent, f.o_org, f.o_hub, f.o_error into v_agent, v_org, v_hub, v_err
  from private.agent_from_token('agent_report_links', 30) f;
  if v_err is not null then
    return jsonb_build_object('ok', false, 'error', v_err);
  end if;
  begin
    if v_body is null or jsonb_typeof(v_body) <> 'object'
       or jsonb_typeof(v_body -> 'samples') is distinct from 'array'
       or jsonb_array_length(v_body -> 'samples') > 64 then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    end if;
    v_samples := v_body -> 'samples';
    if exists (
      select 1 from jsonb_array_elements(v_samples) e
      where jsonb_typeof(e) <> 'object'
        or jsonb_typeof(e -> 'input_id') is distinct from 'string'
        or (e ->> 'input_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or jsonb_typeof(e -> 'ts') is distinct from 'string'
        or jsonb_typeof(e -> 'link_name') is distinct from 'string' or btrim(e ->> 'link_name') = ''
        or length(e ->> 'link_name') > 80
        or not private.json_opt(e, 'rx_kbps', 'number')
        or not private.json_opt(e, 'rtt_ms', 'number')
        or not private.json_opt(e, 'loss_pct', 'number')
    ) then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    end if;
    -- Only the inputs of the Agent's own StreamHub.
    if exists (
      select 1 from jsonb_array_elements(v_samples) e
      where not exists (
        select 1 from public.inputs i where i.id = (e ->> 'input_id')::uuid and i.streamhub_id = v_hub)
    ) then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
    if exists (
      select 1 from jsonb_array_elements(v_samples) e
      where (e ->> 'ts')::timestamptz not between now() - interval '60 seconds' and now() + interval '60 seconds'
    ) then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    end if;

    -- Only for inputs that are live.
    insert into public.link_samples (input_id, ts, link_name, rx_kbps, rtt_ms, loss_pct)
    select i.id, (e ->> 'ts')::timestamptz, e ->> 'link_name',
      round((e ->> 'rx_kbps')::numeric)::integer, round((e ->> 'rtt_ms')::numeric)::integer, (e ->> 'loss_pct')::numeric
    from jsonb_array_elements(v_samples) e
    join public.inputs i on i.id = (e ->> 'input_id')::uuid and i.streamhub_id = v_hub
    where i.channel_status in (2, 3);
    get diagnostics v_count = row_count;
    return jsonb_build_object('ok', true, 'inserted', v_count);
  exception
    when data_exception then return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    when others then return jsonb_build_object('ok', false, 'error', 'internal_error');
  end;
end $$;

-- ============ 5. agent_fetch_commands ============
create or replace function public.agent_fetch_commands(jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_body jsonb := coalesce($1, '{}'::jsonb);
  v_agent uuid; v_org uuid; v_hub uuid; v_err text;
  v_max integer := 10;
  v_commands jsonb;
begin
  select f.o_agent, f.o_org, f.o_hub, f.o_error into v_agent, v_org, v_hub, v_err
  from private.agent_from_token('agent_fetch_commands', 240) f;
  if v_err is not null then
    return jsonb_build_object('ok', false, 'error', v_err);
  end if;
  begin
    if jsonb_typeof(v_body) <> 'object' or not private.json_opt(v_body, 'max', 'number') then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    end if;
    if jsonb_typeof(v_body -> 'max') = 'number' then
      v_max := least(greatest(trunc((v_body ->> 'max')::numeric)::integer, 1), 50);
    end if;

    -- Queued commands already past their expiry are never delivered.
    update public.commands c set status = 'expired', finished_at = now()
    where c.streamhub_id = v_hub and c.status = 'queued' and c.expires_at <= now();

    if private.hub_read_only(v_hub) then
      return jsonb_build_object('ok', true, 'commands', '[]'::jsonb);
    end if;

    with picked as (
      select c.id from public.commands c
      where c.streamhub_id = v_hub and c.status = 'queued' and c.expires_at > now()
        and (c.type ~ '^(live|record|mojo|forward)\.[a-z0-9_.]+$' or c.type in ('route.sdi', 'route.ip', 'files.list'))
      order by c.created_at, c.id
      limit v_max
      for update skip locked
    ), taken as (
      update public.commands c set status = 'running', started_at = now()
      from picked p where c.id = p.id
      returning c.id, c.type, c.params, c.input_id, c.created_at, c.expires_at
    )
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'id', t.id, 'type', t.type, 'params', t.params,
        'input', case when i.id is null then null
                 else jsonb_build_object('id', i.id, 'uid', i.uid, 'hub_index', i.hub_index) end,
        'expires_at', t.expires_at)
      || case when o.id is not null and (starts_with(t.type, 'route.') or starts_with(t.type, 'distribute.'))
           then jsonb_build_object('output', jsonb_build_object('kind', o.kind, 'hub_key', o.hub_key, 'name', o.name))
           else '{}'::jsonb end
      order by t.created_at, t.id), '[]'::jsonb)
    into v_commands
    from taken t
    left join public.inputs i on i.id = t.input_id and i.streamhub_id = v_hub
    left join public.outputs o on o.id::text = t.params ->> 'output_id' and o.streamhub_id = v_hub;

    return jsonb_build_object('ok', true, 'commands', v_commands);
  exception
    when data_exception then return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    when others then return jsonb_build_object('ok', false, 'error', 'internal_error');
  end;
end $$;

-- ============ 6. agent_complete_command ============
create or replace function public.agent_complete_command(jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_body jsonb := $1;
  v_agent uuid; v_org uuid; v_hub uuid; v_err text;
  v_id uuid;
  v_new text;
  v_result jsonb;
  v_error text;
  v_cmd public.commands%rowtype;
begin
  select f.o_agent, f.o_org, f.o_hub, f.o_error into v_agent, v_org, v_hub, v_err
  from private.agent_from_token('agent_complete_command', 120) f;
  if v_err is not null then
    return jsonb_build_object('ok', false, 'error', v_err);
  end if;
  begin
    if v_body is null or jsonb_typeof(v_body) <> 'object' or octet_length(v_body::text) > 32768
       or jsonb_typeof(v_body -> 'command_id') is distinct from 'string'
       or (v_body ->> 'command_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or jsonb_typeof(v_body -> 'status') is distinct from 'string'
       or (v_body ->> 'status') not in ('done', 'failed')
       or not private.json_opt(v_body, 'result', 'object')
       or not private.json_opt(v_body, 'error', 'string') then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    end if;
    v_id := (v_body ->> 'command_id')::uuid;
    v_new := v_body ->> 'status';
    v_result := case when jsonb_typeof(v_body -> 'result') = 'object' then v_body -> 'result' else null end;
    v_error := case when v_new = 'failed' then left(nullif(btrim(v_body ->> 'error'), ''), 500) else null end;

    select c.* into v_cmd from public.commands c where c.id = v_id and c.streamhub_id = v_hub for update;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;

    if v_cmd.status = 'running' then
      update public.commands c set
        status = v_new::public.command_status, result = v_result, error = v_error, finished_at = now()
      where c.id = v_id;
      return jsonb_build_object('ok', true, 'late', false);
    end if;
    -- Closed by the one-minute check for lack of a result: the outcome is kept beside it, once.
    if v_cmd.status = 'failed' and v_cmd.error = 'agent_no_result' then
      if v_cmd.late_at is null then
        update public.commands c set status = v_new::public.command_status, result = v_result, error = v_error
        where c.id = v_id;
      end if;
      return jsonb_build_object('ok', true, 'late', true);
    end if;
    -- Already closed with an outcome: the same outcome sent again changes nothing.
    if v_cmd.status in ('done', 'failed') then
      return jsonb_build_object('ok', true, 'late', false);
    end if;
    return jsonb_build_object('ok', false, 'error', 'invalid_state');
  exception
    when data_exception then return jsonb_build_object('ok', false, 'error', 'invalid_payload');
    when others then return jsonb_build_object('ok', false, 'error', 'internal_error');
  end;
end $$;

-- ============ 7. agent_report_event: token from the header, _token kept for compatibility ============
create or replace function public.agent_report_event(
  _token text default null, _event text default null, _input uuid default null, _payload jsonb default '{}'::jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_agent uuid; v_org uuid; v_hub uuid; v_err text;
  v_payload jsonb := case when jsonb_typeof(_payload) = 'object' then _payload else '{}'::jsonb end;
  v_key text;
  v_event public.agent_events%rowtype;
begin
  select f.o_agent, f.o_org, f.o_hub, f.o_error into v_agent, v_org, v_hub, v_err
  from private.agent_from_token('agent_report_event', 120, _token) f;
  if v_err is not null then
    return jsonb_build_object('ok', false, 'error', v_err);
  end if;
  begin
    if _event is null or _event not in ('live.dropped', 'unit.disconnected', 'loss.high', 'output.error') then
      return jsonb_build_object('ok', false, 'error', 'invalid_event');
    end if;
    if octet_length(v_payload::text) > 8192 then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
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

-- ============ 8. Previews: called only by the agent-preview Edge Function ============
create or replace function public.agent_authorize_preview(_input_id uuid, _mode text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_agent uuid; v_org uuid; v_hub uuid; v_err text;
  v_gap interval;
  v_last timestamptz;
begin
  select f.o_agent, f.o_org, f.o_hub, f.o_error into v_agent, v_org, v_hub, v_err
  from private.agent_from_token('agent-preview', 6000) f;
  if v_err is not null then
    return jsonb_build_object('ok', false, 'error', v_err);
  end if;
  if _mode is null or _mode not in ('thumb', 'live') or _input_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  if not exists (select 1 from public.inputs i where i.id = _input_id and i.streamhub_id = v_hub) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  -- A live preview goes out only while somebody is watching that input.
  if _mode = 'live' and not exists (
    select 1 from public.watch_sessions w where w.input_id = _input_id and w.expires_at > now()
  ) then
    return jsonb_build_object('ok', true, 'watched', false, 'org_id', v_org);
  end if;
  -- One thumbnail every 5 s and one live preview a second per input, with a little slack for jitter.
  v_gap := case when _mode = 'thumb' then interval '4500 milliseconds' else interval '800 milliseconds' end;
  select m.at into v_last from private.agent_preview_marks m
    where m.input_id = _input_id and m.mode = _mode for update;
  if v_last is not null and v_last > clock_timestamp() - v_gap then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  insert into private.agent_preview_marks as m (input_id, mode, at) values (_input_id, _mode, clock_timestamp())
  on conflict (input_id, mode) do update set at = excluded.at;
  return jsonb_build_object(
    'ok', true, 'watched', true, 'org_id', v_org,
    'path', v_org::text || '/' || _input_id::text || '.jpg'
  );
end $$;

create or replace function public.agent_commit_preview(_input_id uuid, _mode text, _frame jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_agent uuid; v_org uuid; v_hub uuid; v_err text;
begin
  select f.o_agent, f.o_org, f.o_hub, f.o_error into v_agent, v_org, v_hub, v_err
  from private.agent_from_token('agent-preview', 6000) f;
  if v_err is not null then
    return jsonb_build_object('ok', false, 'error', v_err);
  end if;
  if _mode is null or _mode not in ('thumb', 'live') or _input_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  if not exists (select 1 from public.inputs i where i.id = _input_id and i.streamhub_id = v_hub) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if _mode = 'thumb' then
    update public.inputs i set preview_updated_at = now() where i.id = _input_id;
    return jsonb_build_object('ok', true, 'sent', true);
  end if;
  if jsonb_typeof(_frame) is distinct from 'object' or jsonb_typeof(_frame -> 'jpeg_base64') is distinct from 'string' then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  if not exists (select 1 from public.watch_sessions w where w.input_id = _input_id and w.expires_at > now()) then
    return jsonb_build_object('ok', true, 'sent', false);
  end if;
  perform realtime.send(_frame, 'frame', 'preview:' || _input_id::text, true);
  return jsonb_build_object('ok', true, 'sent', true);
end $$;

-- ============ Grants: the Agent uses the publishable key, never a login ============
revoke all on function public.agent_heartbeat(jsonb) from public, authenticated;
revoke all on function public.agent_sync_state(jsonb) from public, authenticated;
revoke all on function public.agent_report_links(jsonb) from public, authenticated;
revoke all on function public.agent_fetch_commands(jsonb) from public, authenticated;
revoke all on function public.agent_complete_command(jsonb) from public, authenticated;
revoke all on function public.agent_report_event(text, text, uuid, jsonb) from public, authenticated;
grant execute on function public.agent_heartbeat(jsonb) to anon, service_role;
grant execute on function public.agent_sync_state(jsonb) to anon, service_role;
grant execute on function public.agent_report_links(jsonb) to anon, service_role;
grant execute on function public.agent_fetch_commands(jsonb) to anon, service_role;
grant execute on function public.agent_complete_command(jsonb) to anon, service_role;
grant execute on function public.agent_report_event(text, text, uuid, jsonb) to anon, service_role;
revoke all on function public.agent_authorize_preview(uuid, text) from public, anon, authenticated;
revoke all on function public.agent_commit_preview(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.agent_authorize_preview(uuid, text) to service_role;
grant execute on function public.agent_commit_preview(uuid, text, jsonb) to service_role;

-- ============ 6b. Wake: a data-free broadcast on the Agent's own channel ============
create or replace function public.commands_wake_agent()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_topic text;
begin
  if new.streamhub_id is null or new.status <> 'queued' then
    return null;
  end if;
  select a.wake_topic into v_topic from public.agents a
  where a.streamhub_id = new.streamhub_id and a.revoked_at is null;
  if v_topic is not null then
    begin
      perform realtime.send('{}'::jsonb, 'wake', v_topic, false);
    exception when others then
      null; -- The Agent polls every 5 s anyway: a lost wake never blocks a command.
    end;
  end if;
  return null;
end $$;
revoke all on function public.commands_wake_agent() from public, anon, authenticated;
create trigger commands_wake_agent after insert on public.commands
  for each row execute function public.commands_wake_agent();

-- ============ Read-only StreamHub: no command is accepted ============
create or replace function public.commands_block_read_only()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.streamhub_id is not null and not starts_with(coalesce(new.type, ''), 'org.')
     and private.hub_read_only(new.streamhub_id) then
    raise exception 'streamhub_read_only' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.commands_block_read_only() from public, anon, authenticated;
create trigger commands_block_read_only before insert on public.commands
  for each row execute function public.commands_block_read_only();

create or replace function public.approve_streamhub_firmware(_hub uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  v_name text;
  v_version text;
  v_approved text;
begin
  select s.org_id, s.name, s.firmware_version, s.firmware_approved into v_org, v_name, v_version, v_approved
  from public.streamhubs s where s.id = _hub and not s.is_simulated for update;
  if not found or auth.uid() is null or not public.can_manage_org(v_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_version is null then
    raise exception 'firmware_unknown' using errcode = 'P0001';
  end if;
  if v_approved is not distinct from v_version then
    return;
  end if;
  update public.streamhubs s set firmware_approved = v_version where s.id = _hub;
  perform public.log_admin_event(v_org, 'streamhub.firmware_approved', v_name,
    jsonb_build_object('firmware', v_approved), jsonb_build_object('firmware', v_version));
end $$;
revoke all on function public.approve_streamhub_firmware(uuid) from public, anon;
grant execute on function public.approve_streamhub_firmware(uuid) to authenticated, service_role;

-- ============ Simulator: it now talks through the Agent functions with a token of its own ============
drop function public.sim_apply_tick(uuid, jsonb, jsonb, integer);
drop function public.sim_complete_command(uuid, uuid, jsonb);
drop function public.sim_fail_command(uuid, uuid, text);
drop function public.sim_late_result(uuid, uuid);
drop function public.sim_report_hub(uuid, public.hub_status, text);
drop function public.sim_send_preview(uuid, uuid, jsonb);
drop function public.sim_start_command(uuid, uuid);
drop function public.sim_touch_previews(uuid, uuid[]);
drop function public.sim_create_hub(uuid, jsonb, jsonb);

-- Creates the fake StreamHub with its fake Agent; inputs and outputs arrive through agent_sync_state.
create or replace function public.sim_create_hub(_org uuid, _token_hash text)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_hub uuid;
begin
  if _token_hash is null or _token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_token_hash' using errcode = 'P0001';
  end if;
  select s.id into v_hub from public.streamhubs s where s.org_id = _org and s.is_simulated limit 1;
  if v_hub is null then
    insert into public.streamhubs (org_id, name, location, api_version, firmware_version, capabilities, status, is_simulated)
    values (_org, 'StreamHub simulato', 'Simulatore', '3.3.0', '3.9.1-sim', '{}'::jsonb, 'online', true)
    returning id into v_hub;
  end if;
  insert into public.agents (org_id, streamhub_id, token_hash, version, status)
  values (_org, v_hub, _token_hash, 'sim', 'offline')
  on conflict (streamhub_id) do update set token_hash = excluded.token_hash, revoked_at = null;
  return v_hub;
end $$;
revoke all on function public.sim_create_hub(uuid, text) from public, anon, authenticated;
grant execute on function public.sim_create_hub(uuid, text) to service_role;

-- The only event the simulator still reports itself is the one the database raises for a real
-- Agent ("Agent non raggiungibile"): the one-minute check skips simulated StreamHubs.
create or replace function public.sim_report_event(_hub uuid, _event text, _input uuid, _payload jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_org uuid := public.sim_assert_hub(_hub);
  v_agent uuid;
  v_event public.agent_events%rowtype;
begin
  if _event is distinct from 'agent.offline' or _input is not null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select a.id into v_agent from public.agents a where a.streamhub_id = _hub limit 1;
  insert into public.agent_events (org_id, streamhub_id, agent_id, input_id, event, payload)
  values (v_org, _hub, v_agent, null, _event,
    case when jsonb_typeof(_payload) = 'object' then _payload else '{}'::jsonb end)
  returning * into v_event;
  return jsonb_build_object('alert_id', v_event.alert_id, 'resolved', v_event.resolved_count);
end $$;

-- ============ One-minute check: also clears the Agent bookkeeping ============
create or replace function public.run_watchdog()
returns integer language plpgsql security definer set search_path = '' as $$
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
    where not s.is_simulated and a.last_seen_at is not null and a.revoked_at is null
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

  update public.alerts a set notified_at = null, push_sent_at = null, push_retries = a.push_retries + 1
  where a.resolved_at is null and a.silenced_at is null and a.acknowledged_at is null
    and a.push_retries < 3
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
  delete from private.agent_calls c where c.minute < now() - interval '10 minutes';
  delete from private.agent_preview_marks m where m.at < now() - interval '1 hour';
  delete from public.link_samples l where l.ts < now() - interval '24 hours';
  return v_count;
end $$;