-- Last known position of each input, apart from inputs so that its own rule decides who reads it.
create table public.input_positions (
  input_id uuid primary key references public.inputs(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  updated_at timestamptz not null default now()
);
create index input_positions_org_id_idx on public.input_positions (org_id);

revoke all on public.input_positions from anon, authenticated, public;
grant select on public.input_positions to authenticated;
grant all on public.input_positions to service_role;

alter table public.input_positions enable row level security;

-- Who may read the position of an input: owner, admin and regia all of them, an operatore only
-- the inputs assigned to them, a viewer none.
create function public.can_see_position(_org uuid, _input uuid)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select public.has_org_access(_org) and (
    public.my_org_role(_org) in ('owner', 'admin', 'regia')
    or (
      public.my_org_role(_org) = 'operatore'
      and exists (
        select 1 from public.input_assignments a
        where a.input_id = _input and a.user_id = auth.uid()
      )
    )
  )
$$;
revoke all on function public.can_see_position(uuid, uuid) from public, anon;
grant execute on function public.can_see_position(uuid, uuid) to authenticated, service_role;

-- A position older than 10 minutes is no longer shown to anyone.
create policy "Positions by role, never older than 10 minutes"
  on public.input_positions for select to authenticated
  using (updated_at > now() - interval '10 minutes' and public.can_see_position(org_id, input_id));

alter publication supabase_realtime add table public.input_positions;

CREATE OR REPLACE FUNCTION public.agent_sync_state(jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      recorder_status, product, firmware, message, mission_id, quality, state, updated_at
    )
    select v_org, v_hub, e ->> 'uid', (e ->> 'hub_index')::integer,
      case when e ? 'hardware_id' then left(e ->> 'hardware_id', 200) else cur.hardware_id end,
      case when e ? 'display_name' then left(e ->> 'display_name', 200) else cur.display_name end,
      case when e ? 'channel_status' then coalesce((e ->> 'channel_status')::integer, 0) else coalesce(cur.channel_status, 0) end,
      case when e ? 'connection_status' then coalesce((e ->> 'connection_status')::integer, 0) else coalesce(cur.connection_status, 0) end,
      case when e ? 'recorder_status' then coalesce((e ->> 'recorder_status')::integer, 0) else coalesce(cur.recorder_status, 0) end,
      case when e ? 'product' then left(e ->> 'product', 200) else cur.product end,
      case when e ? 'firmware' then left(e ->> 'firmware', 200) else cur.firmware end,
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
      message = excluded.message, mission_id = excluded.mission_id,
      quality = excluded.quality, state = excluded.state, updated_at = now()
    where (i.hub_index, i.hardware_id, i.display_name, i.channel_status, i.connection_status, i.recorder_status,
           i.product, i.firmware, i.message, i.mission_id, i.quality, i.state)
          is distinct from
          (excluded.hub_index, excluded.hardware_id, excluded.display_name, excluded.channel_status,
           excluded.connection_status, excluded.recorder_status, excluded.product, excluded.firmware,
           excluded.message, excluded.mission_id, excluded.quality, excluded.state);

    -- Last position only, one row per input, kept apart so that its own policy decides who reads it.
    -- Written when a connected unit reports coordinates; otherwise the row is left to age.
    insert into public.input_positions as p (input_id, org_id, lat, lon, updated_at)
    select i.id, v_org, (e ->> 'lat')::double precision, (e ->> 'lon')::double precision, now()
    from jsonb_array_elements(v_inputs) e
    join public.inputs i on i.streamhub_id = v_hub and i.uid = e ->> 'uid'
    where jsonb_typeof(e -> 'lat') = 'number' and jsonb_typeof(e -> 'lon') = 'number'
      and i.connection_status <> 0
    on conflict (input_id) do update set
      org_id = excluded.org_id, lat = excluded.lat, lon = excluded.lon, updated_at = now();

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
end $function$;

alter table public.inputs drop column lat, drop column lon;