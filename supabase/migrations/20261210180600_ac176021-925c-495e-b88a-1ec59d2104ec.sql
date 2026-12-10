create type public.hub_status as enum ('ok', 'unreachable', 'auth_error');

alter table public.agents
  add column last_poll_at timestamptz,
  add column hub_status public.hub_status,
  add column hub_last_error text;

comment on column public.agents.last_poll_at is 'Time of the last successful StreamHub poll; written by the Agent (and the simulator) at every successful cycle.';
comment on column public.agents.hub_status is 'Outcome of the last poll cycle: ok, unreachable or auth_error. Null until the first cycle.';
comment on column public.agents.hub_last_error is 'Last error returned by StreamHub, null when the last cycle succeeded.';

grant select (last_poll_at, hub_status, hub_last_error) on public.agents to authenticated;

create or replace function public.sim_apply_tick(_hub uuid, _inputs jsonb, _samples jsonb, _retention_seconds integer)
 returns integer
 language plpgsql
 set search_path to ''
as $function$
declare
  v_count integer;
begin
  perform public.sim_assert_hub(_hub);

  -- updated_at is the time of the last real change, not of the last cycle.
  update public.inputs i set
    channel_status = r.channel_status,
    connection_status = r.connection_status,
    recorder_status = r.recorder_status,
    lat = r.lat,
    lon = r.lon,
    message = r.message,
    mission_id = r.mission_id,
    quality = r.quality,
    state = coalesce(r.state, '{}'::jsonb),
    updated_at = now()
  from jsonb_to_recordset(_inputs) as r(
    id uuid, channel_status integer, connection_status integer, recorder_status integer,
    lat double precision, lon double precision, message text, mission_id text,
    quality public.input_quality, state jsonb
  )
  where i.id = r.id and i.streamhub_id = _hub
    and (i.channel_status, i.connection_status, i.recorder_status, i.lat, i.lon, i.message,
         i.mission_id, i.quality, i.state)
        is distinct from
        (r.channel_status, r.connection_status, r.recorder_status, r.lat, r.lon, r.message,
         r.mission_id, r.quality, coalesce(r.state, '{}'::jsonb));
  get diagnostics v_count = row_count;

  insert into public.link_samples (input_id, ts, link_name, rx_kbps, rtt_ms, loss_pct)
  select i.id, now(), r.link_name, r.rx_kbps, r.rtt_ms, r.loss_pct
  from jsonb_to_recordset(_samples) as r(
    input_id uuid, link_name text, rx_kbps integer, rtt_ms integer, loss_pct numeric
  )
  join public.inputs i on i.id = r.input_id and i.streamhub_id = _hub;

  delete from public.link_samples l using public.inputs i
  where i.id = l.input_id and i.streamhub_id = _hub
    and l.ts < now() - make_interval(secs => greatest(_retention_seconds, 0));

  update public.agents a set
    last_seen_at = now(), last_poll_at = now(), hub_status = 'ok', hub_last_error = null,
    status = 'online'
  where a.streamhub_id = _hub;
  update public.streamhubs s set status = 'online' where s.id = _hub;
  update public.outputs o set
    status = case
      when o.input_id is null then 0
      when exists (select 1 from public.inputs i where i.id = o.input_id and i.channel_status = 2) then 2
      else 1 end,
    updated_at = now()
  where o.streamhub_id = _hub;

  return v_count;
end $function$;

create or replace function public.sim_create_hub(_org uuid, _inputs jsonb, _outputs jsonb)
 returns uuid
 language plpgsql
 set search_path to ''
as $function$
declare
  v_hub uuid;
begin
  select s.id into v_hub from public.streamhubs s where s.org_id = _org and s.is_simulated limit 1;
  if v_hub is not null then
    return v_hub;
  end if;
  insert into public.streamhubs (org_id, name, location, api_version, firmware_version, capabilities, status, is_simulated)
  values (
    _org, 'StreamHub simulato', 'Simulatore', '3.3.0', '3.9.1-sim',
    jsonb_build_object('inputs', jsonb_array_length(_inputs), 'sdi_outputs', jsonb_array_length(_outputs)),
    'online', true
  ) returning id into v_hub;

  insert into public.agents (org_id, streamhub_id, token_hash, version, last_seen_at, last_poll_at, hub_status, status)
  values (_org, v_hub, 'simulated', 'sim', now(), now(), 'ok', 'online');

  insert into public.inputs (
    org_id, streamhub_id, hub_index, uid, hardware_id, display_name, custom_name, channel_status,
    connection_status, recorder_status, product, firmware, lat, lon, message, mission_id, quality, state, updated_at
  )
  select _org, v_hub, r.hub_index, r.uid, r.hardware_id, r.display_name, r.custom_name, r.channel_status,
    r.connection_status, r.recorder_status, r.product, r.firmware, r.lat, r.lon, r.message, r.mission_id,
    r.quality, coalesce(r.state, '{}'::jsonb), now()
  from jsonb_to_recordset(_inputs) as r(
    hub_index integer, uid text, hardware_id text, display_name text, custom_name text, channel_status integer,
    connection_status integer, recorder_status integer, product text, firmware text, lat double precision,
    lon double precision, message text, mission_id text, quality public.input_quality, state jsonb
  );

  insert into public.outputs (org_id, streamhub_id, kind, hub_key, name, mode, input_id, status)
  select _org, v_hub, r.kind, r.hub_key, r.name, r.mode, i.id, case when i.id is null then 0 else 1 end
  from jsonb_to_recordset(_outputs) as r(
    kind public.output_kind, hub_key text, name text, mode text, input_hub_index integer
  )
  left join public.inputs i on i.streamhub_id = v_hub and i.hub_index = r.input_hub_index;

  return v_hub;
end $function$;

create or replace function public.sim_complete_command(_hub uuid, _command uuid, _effect jsonb)
 returns boolean
 language plpgsql
 set search_path to ''
as $function$
declare
  v_input uuid;
begin
  perform public.sim_assert_hub(_hub);

  update public.commands c set
    status = 'done', started_at = now(), finished_at = now(), result = '{"simulated": true}'::jsonb
  where c.id = _command and c.streamhub_id = _hub and c.status = 'queued'
  returning c.input_id into v_input;
  if not found then
    return false;
  end if;

  if v_input is not null and _effect is not null and _effect <> '{}'::jsonb then
    -- links_at_start lives in the Agent's own section of inputs.state (state.agent).
    update public.inputs i set
      channel_status = coalesce((_effect ->> 'channel_status')::integer, i.channel_status),
      recorder_status = coalesce((_effect ->> 'recorder_status')::integer, i.recorder_status),
      state = case when _effect ? 'links_at_start' then
        jsonb_set(
          case when jsonb_typeof(i.state -> 'agent') = 'object' then i.state
               else jsonb_set(coalesce(i.state, '{}'::jsonb), '{agent}', '{}'::jsonb) end,
          '{agent,links_at_start}',
          coalesce(_effect -> 'links_at_start', 'null'::jsonb)
        )
        else i.state end,
      updated_at = now()
    where i.id = v_input and i.streamhub_id = _hub;
  end if;
  return true;
end $function$;

revoke execute on function public.sim_apply_tick(uuid, jsonb, jsonb, integer) from public, anon, authenticated;
revoke execute on function public.sim_create_hub(uuid, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.sim_complete_command(uuid, uuid, jsonb) from public, anon, authenticated;