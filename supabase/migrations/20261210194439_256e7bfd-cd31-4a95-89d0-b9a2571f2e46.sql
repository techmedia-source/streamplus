-- 1. One rule for who reads commands: 'all' (owner, admin, regia), 'own' (operatore), 'none'.
create or replace function public.command_read_scope(_org uuid)
returns text
language sql
stable security definer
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

drop policy if exists "Members see the commands of their organizations" on public.commands;
create policy "Directors see every command, operators their own"
  on public.commands for select to authenticated
  using (
    case public.command_read_scope(org_id)
      when 'all' then true
      when 'own' then requested_by = (select auth.uid())
      else false
    end
  );

-- 2. The log cannot be changed by people: read and insert only.
revoke update, delete, truncate, references, trigger on public.commands from authenticated, anon;

-- 3. Paging the log.
create index if not exists commands_org_created_idx on public.commands (org_id, created_at desc, id desc);
create index if not exists commands_org_requester_idx on public.commands (org_id, requested_by, created_at desc);

-- 4. Route commands name an output of the same StreamHub, of the command's kind, not locked.
create or replace function public.commands_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_output text;
  v_kind public.output_kind;
  v_locked boolean;
begin
  if not exists (select 1 from public.streamhubs s where s.id = new.streamhub_id and s.org_id = new.org_id) then
    raise exception 'command_wrong_streamhub' using errcode = 'P0001';
  end if;
  if new.input_id is not null and not exists (
    select 1 from public.inputs i
    where i.id = new.input_id and i.org_id = new.org_id and i.streamhub_id = new.streamhub_id
  ) then
    raise exception 'command_wrong_input' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(new.type, ''))) = 0 then
    raise exception 'command_invalid_type' using errcode = 'P0001';
  end if;
  if starts_with(new.type, 'route.') then
    -- NDI routing is not available until it is verified on a real StreamHub.
    if new.type not in ('route.sdi', 'route.ip') then
      raise exception 'command_not_available' using errcode = 'P0001';
    end if;
    if new.input_id is null then
      raise exception 'command_wrong_input' using errcode = 'P0001';
    end if;
    v_output := new.params ->> 'output_id';
    select o.kind, o.lockstate into v_kind, v_locked
    from public.outputs o
    where o.id::text = v_output and o.org_id = new.org_id and o.streamhub_id = new.streamhub_id;
    if not found or 'route.' || v_kind::text <> new.type then
      raise exception 'command_wrong_output' using errcode = 'P0001';
    end if;
    if v_locked then
      raise exception 'command_output_locked' using errcode = 'P0001';
    end if;
  end if;
  if auth.uid() is not null then
    new.requested_by = auth.uid();
  end if;
  new.status = 'queued';
  new.result = null;
  new.error = null;
  new.started_at = null;
  new.finished_at = null;
  new.created_at = now();
  new.expires_at = now() + interval '15 seconds';
  return new;
end $function$;

-- 5. The log, with the names a member cannot read from the tables (other people's profiles).
create or replace function public.list_command_log(
  _org uuid,
  _from timestamptz default null,
  _to timestamptz default null,
  _user uuid default null,
  _input uuid default null,
  _type text default null,
  _phase text default null,
  _before timestamptz default null,
  _before_id uuid default null,
  _limit integer default 50
)
returns table (
  id uuid,
  created_at timestamptz,
  type text,
  params jsonb,
  phase text,
  error text,
  duration_ms integer,
  requested_by uuid,
  user_name text,
  user_email text,
  input_id uuid,
  input_name text,
  input_slot integer,
  output_name text,
  output_kind public.output_kind,
  streamhub_name text
)
language sql
stable security definer
set search_path = ''
as $$
  with me as (
    select public.command_read_scope(_org) as scope, public.can_manage_org(_org) as manages
  )
  select
    c.id,
    c.created_at,
    c.type,
    c.params,
    case when c.status in ('queued', 'running') and c.expires_at < now() then 'expired' else c.status::text end,
    c.error,
    (extract(epoch from (c.finished_at - c.created_at)) * 1000)::integer,
    c.requested_by,
    nullif(btrim(p.display_name), ''),
    case when me.manages then u.email::text end,
    c.input_id,
    coalesce(nullif(btrim(i.custom_name), ''), nullif(btrim(i.display_name), '')),
    i.hub_index,
    o.name,
    o.kind,
    s.name
  from public.commands c
  cross join me
  join public.streamhubs s on s.id = c.streamhub_id
  left join public.profiles p on p.id = c.requested_by
  left join auth.users u on u.id = c.requested_by
  left join public.inputs i on i.id = c.input_id
  left join public.outputs o
    on starts_with(c.type, 'route.') and o.org_id = c.org_id and o.id::text = c.params ->> 'output_id'
  where c.org_id = _org
    and (me.scope = 'all' or (me.scope = 'own' and c.requested_by = auth.uid()))
    and (_from is null or c.created_at >= _from)
    and (_to is null or c.created_at < _to)
    and (_user is null or c.requested_by = _user)
    and (_input is null or c.input_id = _input)
    and (_type is null or c.type = _type)
    and (
      _phase is null
      or _phase = case when c.status in ('queued', 'running') and c.expires_at < now() then 'expired' else c.status::text end
    )
    and (
      _before is null
      or c.created_at < _before
      or (c.created_at = _before and _before_id is not null and c.id < _before_id)
    )
  order by c.created_at desc, c.id desc
  limit least(greatest(coalesce(_limit, 50), 1), 1000)
$$;
revoke execute on function public.list_command_log(uuid, timestamptz, timestamptz, uuid, uuid, text, text, timestamptz, uuid, integer) from public, anon;
grant execute on function public.list_command_log(uuid, timestamptz, timestamptz, uuid, uuid, text, text, timestamptz, uuid, integer) to authenticated, service_role;

-- People who sent commands (former members included), for the log's filter.
create or replace function public.list_command_log_users(_org uuid)
returns table (user_id uuid, user_name text, user_email text)
language sql
stable security definer
set search_path = ''
as $$
  with me as (
    select public.command_read_scope(_org) as scope, public.can_manage_org(_org) as manages
  ), senders as (
    select distinct c.requested_by
    from public.commands c
    cross join me
    where c.org_id = _org and c.requested_by is not null
      and (me.scope = 'all' or (me.scope = 'own' and c.requested_by = auth.uid()))
  )
  select s.requested_by, nullif(btrim(p.display_name), ''), case when me.manages then u.email::text end
  from senders s
  cross join me
  left join public.profiles p on p.id = s.requested_by
  left join auth.users u on u.id = s.requested_by
  order by 2 nulls last, 1
$$;
revoke execute on function public.list_command_log_users(uuid) from public, anon;
grant execute on function public.list_command_log_users(uuid) to authenticated, service_role;

-- 6. Simulator: outputs of every kind, locked outputs, and routing.
create or replace function public.sim_create_hub(_org uuid, _inputs jsonb, _outputs jsonb)
returns uuid
language plpgsql
set search_path = ''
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
    jsonb_build_object(
      'inputs', jsonb_array_length(_inputs),
      'sdi_outputs', (select count(*) from jsonb_array_elements(_outputs) e where e ->> 'kind' = 'sdi'),
      'ndi_outputs', (select count(*) from jsonb_array_elements(_outputs) e where e ->> 'kind' = 'ndi'),
      'ip_outputs', (select count(*) from jsonb_array_elements(_outputs) e where e ->> 'kind' = 'ip')
    ),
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

  -- status: SDI and NDI 0 stop, 2 play; IP 1 idle, 2 running (StreamHub codes).
  insert into public.outputs (org_id, streamhub_id, kind, hub_key, name, mode, input_id, status, lockstate)
  select _org, v_hub, r.kind, r.hub_key, r.name, r.mode, i.id,
    case when i.id is not null then 2 when r.kind = 'ip' then 1 else 0 end,
    coalesce(r.lockstate, false)
  from jsonb_to_recordset(_outputs) as r(
    kind public.output_kind, hub_key text, name text, mode text, input_hub_index integer, lockstate boolean
  )
  left join public.inputs i on i.streamhub_id = v_hub and i.hub_index = r.input_hub_index;

  return v_hub;
end $function$;

create or replace function public.sim_complete_command(_hub uuid, _command uuid, _effect jsonb)
returns boolean
language plpgsql
set search_path = ''
as $function$
declare
  v_input uuid;
  v_type text;
  v_params jsonb;
  v_state jsonb;
begin
  perform public.sim_assert_hub(_hub);

  update public.commands c set
    status = 'done', started_at = now(), finished_at = now(), result = '{"simulated": true}'::jsonb
  where c.id = _command and c.streamhub_id = _hub and c.status = 'queued'
  returning c.input_id, c.type, c.params into v_input, v_type, v_params;
  if not found then
    return false;
  end if;

  -- Routing: the output now carries the input of the command.
  if v_input is not null and starts_with(v_type, 'route.') then
    update public.outputs o set input_id = v_input, status = 2, message = null, updated_at = now()
    where o.id::text = v_params ->> 'output_id' and o.streamhub_id = _hub and not o.lockstate;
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