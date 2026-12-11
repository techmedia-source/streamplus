-- ============ 3. Outputs that are no longer on the StreamHub ============
alter table public.outputs add column present boolean not null default true;

-- ============ 2. Address of the Agent behind the Edge Function ============
create or replace function private.agent_from_token(
  _fn text, _per_minute integer, _token text default null,
  out o_agent uuid, out o_org uuid, out o_hub uuid, out o_error text
)
language plpgsql security definer set search_path = '' as $$
declare
  v_headers jsonb;
  v_role text;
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
  begin
    v_role := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
  exception when others then
    v_role := null;
  end;
  v_token := coalesce(nullif(v_headers ->> 'x-agent-token', ''), nullif(_token, ''));
  -- Only a caller holding the service role key (the agent-preview Edge Function) may say which
  -- address the Agent has; from anybody else x-agent-ip is ignored.
  if v_role = 'service_role' then
    v_ip := nullif(left(btrim(coalesce(v_headers ->> 'x-agent-ip', '')), 64), '');
  end if;
  v_ip := coalesce(
    v_ip,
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

-- ============ 3. agent_sync_state: a full snapshot marks missing outputs as not present ============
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
    -- An output the Agent reports is present again.
    insert into public.outputs as o (
      org_id, streamhub_id, kind, hub_key, name, status, input_id, lockstate, mode, message, present, updated_at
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
      true,
      now()
    from jsonb_array_elements(v_outputs) e
    left join public.outputs cur
      on cur.streamhub_id = v_hub and cur.kind = (e ->> 'kind')::public.output_kind and cur.hub_key = e ->> 'hub_key'
    on conflict (streamhub_id, kind, hub_key) do update set
      name = excluded.name, status = excluded.status, input_id = excluded.input_id,
      lockstate = excluded.lockstate, mode = excluded.mode, message = excluded.message,
      present = true, updated_at = now()
    where (o.name, o.status, o.input_id, o.lockstate, o.mode, o.message, o.present)
          is distinct from
          (excluded.name, excluded.status, excluded.input_id, excluded.lockstate, excluded.mode, excluded.message, true);

    -- Full snapshot: an output that is no longer there is marked not present and carries no input.
    -- It is never deleted: the Registro keeps its name.
    if (v_body ->> 'full')::boolean then
      update public.outputs o set present = false, input_id = null, updated_at = now()
      where o.streamhub_id = v_hub and o.present
        and not exists (
          select 1 from jsonb_array_elements(v_outputs) e
          where (e ->> 'kind')::public.output_kind = o.kind and e ->> 'hub_key' = o.hub_key
        );
    end if;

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

-- No command goes to an output that is not on the StreamHub any more.
create or replace function public.commands_block_absent_output()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.params ? 'output_id' and exists (
    select 1 from public.outputs o
    where o.id::text = new.params ->> 'output_id' and not o.present
  ) then
    raise exception 'output_not_present' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.commands_block_absent_output() from public, anon, authenticated;
create trigger commands_block_absent_output before insert on public.commands
  for each row execute function public.commands_block_absent_output();

-- ============ 1. Live previews never enter the database ============
-- The Edge Function broadcasts a live frame itself, over the HTTP interface of Realtime;
-- this function only records a stored thumbnail.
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
  if _mode is distinct from 'thumb' or _input_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  if not exists (select 1 from public.inputs i where i.id = _input_id and i.streamhub_id = v_hub) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  update public.inputs i set preview_updated_at = now() where i.id = _input_id;
  return jsonb_build_object('ok', true, 'sent', true);
end $$;
revoke all on function public.agent_commit_preview(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.agent_commit_preview(uuid, text, jsonb) to service_role;

-- How many Realtime messages the database holds for a topic: the check that live frames are not stored.
create or replace function public.realtime_message_count(_topic text)
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from realtime.messages m where m.topic = _topic
$$;
revoke all on function public.realtime_message_count(text) from public, anon, authenticated;
grant execute on function public.realtime_message_count(text) to service_role;