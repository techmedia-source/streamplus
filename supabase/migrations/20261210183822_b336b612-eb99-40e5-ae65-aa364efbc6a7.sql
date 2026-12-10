-- Private Broadcast topic preview:{input_id}: only members of the input's organization listen.
create policy "Members receive the previews of their organizations inputs"
on realtime.messages for select to authenticated
using (
  realtime.messages.extension = 'broadcast'
  and realtime.topic() like 'preview:%'
  and exists (
    select 1 from public.inputs i
    where i.id::text = substr(realtime.topic(), 9)
      and public.has_org_access(i.org_id)
  )
);

create or replace function public.sim_apply_tick(_hub uuid, _inputs jsonb, _samples jsonb, _retention_seconds integer)
 returns integer
 language plpgsql
 set search_path to ''
as $function$
declare
  v_count integer;
begin
  perform public.sim_assert_hub(_hub);

  -- state, lat and lon are optional: the simulator sends them when the quality class changes or
  -- at most every 5 seconds. updated_at is the time of the last real change.
  update public.inputs i set
    channel_status = r.channel_status,
    connection_status = r.connection_status,
    recorder_status = r.recorder_status,
    lat = coalesce(r.lat, i.lat),
    lon = coalesce(r.lon, i.lon),
    message = r.message,
    mission_id = r.mission_id,
    quality = r.quality,
    state = coalesce(r.state, i.state),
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
        (r.channel_status, r.connection_status, r.recorder_status, coalesce(r.lat, i.lat),
         coalesce(r.lon, i.lon), r.message, r.mission_id, r.quality, coalesce(r.state, i.state));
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
  where o.streamhub_id = _hub
    and o.status is distinct from (case
      when o.input_id is null then 0
      when exists (select 1 from public.inputs i where i.id = o.input_id and i.channel_status = 2) then 2
      else 1 end);

  return v_count;
end $function$;

-- A cycle in which the Agent is alive but StreamHub does not answer or refuses the key.
create or replace function public.sim_report_hub(_hub uuid, _status public.hub_status, _error text)
 returns void
 language plpgsql
 set search_path to ''
as $function$
begin
  perform public.sim_assert_hub(_hub);
  update public.agents a set
    last_seen_at = now(),
    last_poll_at = case when _status = 'ok' then now() else a.last_poll_at end,
    hub_status = _status,
    hub_last_error = case when _status = 'ok' then null else _error end,
    status = 'online'
  where a.streamhub_id = _hub;
end $function$;

create or replace function public.sim_fail_command(_hub uuid, _command uuid, _error text)
 returns boolean
 language plpgsql
 set search_path to ''
as $function$
begin
  perform public.sim_assert_hub(_hub);
  update public.commands c set
    status = 'failed', started_at = now(), finished_at = now(), error = _error,
    result = '{"simulated": true}'::jsonb
  where c.id = _command and c.streamhub_id = _hub and c.status = 'queued';
  return found;
end $function$;

create or replace function public.sim_complete_command(_hub uuid, _command uuid, _effect jsonb)
 returns boolean
 language plpgsql
 set search_path to ''
as $function$
declare
  v_input uuid;
  v_state jsonb;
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
    select i.state into v_state from public.inputs i where i.id = v_input and i.streamhub_id = _hub;
    v_state := coalesce(v_state, '{}'::jsonb);
    -- links_at_start lives in the Agent's own section of inputs.state (state.agent).
    if _effect ? 'links_at_start' then
      if jsonb_typeof(v_state -> 'agent') is distinct from 'object' then
        v_state := jsonb_set(v_state, '{agent}', '{}'::jsonb);
      end if;
      v_state := jsonb_set(v_state, '{agent,links_at_start}', coalesce(_effect -> 'links_at_start', 'null'::jsonb));
    end if;
    -- Latency and bitrate commands change the live parameters StreamHub reports.
    if jsonb_typeof(_effect -> 'live_info') = 'object' and jsonb_typeof(v_state -> 'liveInfo') = 'object' then
      v_state := jsonb_set(v_state, '{liveInfo}', (v_state -> 'liveInfo') || (_effect -> 'live_info'));
    end if;
    update public.inputs i set
      channel_status = coalesce((_effect ->> 'channel_status')::integer, i.channel_status),
      recorder_status = coalesce((_effect ->> 'recorder_status')::integer, i.recorder_status),
      state = v_state,
      updated_at = now()
    where i.id = v_input and i.streamhub_id = _hub;
  end if;
  return true;
end $function$;

-- One preview frame on the private topic of an input, only while somebody is watching it.
create or replace function public.sim_send_preview(_hub uuid, _input uuid, _payload jsonb)
 returns boolean
 language plpgsql
 set search_path to ''
as $function$
begin
  perform public.sim_assert_hub(_hub);
  if not exists (select 1 from public.inputs i where i.id = _input and i.streamhub_id = _hub) then
    return false;
  end if;
  if not exists (select 1 from public.watch_sessions w where w.input_id = _input and w.expires_at > now()) then
    return false;
  end if;
  perform realtime.send(_payload, 'frame', 'preview:' || _input::text, true);
  return true;
end $function$;

revoke execute on function public.sim_apply_tick(uuid, jsonb, jsonb, integer) from public, anon, authenticated;
revoke execute on function public.sim_complete_command(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.sim_report_hub(uuid, public.hub_status, text) from public, anon, authenticated;
revoke execute on function public.sim_fail_command(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.sim_send_preview(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.sim_report_hub(uuid, public.hub_status, text) to service_role;
grant execute on function public.sim_fail_command(uuid, uuid, text) to service_role;
grant execute on function public.sim_send_preview(uuid, uuid, jsonb) to service_role;