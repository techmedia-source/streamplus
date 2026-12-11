-- A1. Commands are refused while the Agent of the StreamHub is not reporting.
create or replace function private.hub_agent_offline(_hub uuid)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.agents a
    where a.streamhub_id = _hub and a.revoked_at is null
      and a.last_seen_at >= now() - interval '15 seconds'
  )
$$;
revoke all on function private.hub_agent_offline(uuid) from public, anon, authenticated, service_role;

create or replace function public.commands_block_agent_offline()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.streamhub_id is not null and not starts_with(coalesce(new.type, ''), 'org.')
     and private.hub_agent_offline(new.streamhub_id) then
    raise exception 'agent_offline' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.commands_block_agent_offline() from public, anon, authenticated, service_role;

create trigger commands_block_agent_offline before insert on public.commands
  for each row execute function public.commands_block_agent_offline();

-- B. Alert rules: limits.
alter table public.alert_rules
  drop constraint alert_rules_event_check,
  drop constraint alert_rules_duration_s_check;
alter table public.alert_rules
  add constraint alert_rules_event_check check (event = any (array[
    'live.dropped', 'unit.disconnected', 'loss.high', 'output.error',
    'agent.offline', 'command.no_response', 'hub.unreachable'])),
  add constraint alert_rules_duration_s_check check (duration_s between 0 and 600),
  add constraint alert_rules_threshold_check check (
    case when event = 'loss.high'
      then threshold is not null and threshold between 1 and 50
      else threshold is null end),
  add constraint alert_rules_window_check check (
    (active_from is null and active_to is null)
    or (active_from is not null and active_to is not null and active_from <> active_to)),
  add constraint alert_rules_notify_roles_check check (
    cardinality(notify_roles) >= 1
    and notify_roles <@ array['owner', 'admin', 'regia', 'operatore']::public.org_role[]);

-- Only these fields can be written by people; the policy (can_manage_org) is unchanged.
revoke insert, update, delete on public.alert_rules from anon, authenticated;
grant update (enabled, threshold, duration_s, active_from, active_to, notify_roles)
  on public.alert_rules to authenticated;

create or replace function public.alert_rules_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.org_id is distinct from old.org_id
     or new.event is distinct from old.event
     or new.timezone is distinct from old.timezone
     or new.created_at is distinct from old.created_at then
    raise exception 'rule_immutable' using errcode = 'P0001';
  end if;
  -- The alerts that say the system is blind cannot be switched off.
  if old.event in ('agent.offline', 'hub.unreachable') and not new.enabled then
    raise exception 'rule_cannot_be_disabled' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.alert_rules_before_update() from public, anon, authenticated, service_role;

create trigger alert_rules_before_update before update on public.alert_rules
  for each row execute function public.alert_rules_before_update();

create or replace function public.alert_rules_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
begin
  if new.enabled is distinct from old.enabled then
    v_before := v_before || jsonb_build_object('enabled', old.enabled);
    v_after := v_after || jsonb_build_object('enabled', new.enabled);
  end if;
  if new.threshold is distinct from old.threshold then
    v_before := v_before || jsonb_build_object('threshold', old.threshold);
    v_after := v_after || jsonb_build_object('threshold', new.threshold);
  end if;
  if new.duration_s is distinct from old.duration_s then
    v_before := v_before || jsonb_build_object('duration_s', old.duration_s);
    v_after := v_after || jsonb_build_object('duration_s', new.duration_s);
  end if;
  if new.active_from is distinct from old.active_from then
    v_before := v_before || jsonb_build_object('active_from', to_char(old.active_from, 'HH24:MI'));
    v_after := v_after || jsonb_build_object('active_from', to_char(new.active_from, 'HH24:MI'));
  end if;
  if new.active_to is distinct from old.active_to then
    v_before := v_before || jsonb_build_object('active_to', to_char(old.active_to, 'HH24:MI'));
    v_after := v_after || jsonb_build_object('active_to', to_char(new.active_to, 'HH24:MI'));
  end if;
  if new.notify_roles is distinct from old.notify_roles then
    v_before := v_before || jsonb_build_object('notify_roles', to_jsonb(old.notify_roles));
    v_after := v_after || jsonb_build_object('notify_roles', to_jsonb(new.notify_roles));
  end if;
  if v_after <> '{}'::jsonb then
    perform public.log_admin_event(new.org_id, 'alert_rule.updated', new.event, v_before, v_after);
  end if;
  return null;
end $$;
revoke all on function public.alert_rules_audit() from public, anon, authenticated, service_role;

create trigger alert_rules_audit after update on public.alert_rules
  for each row execute function public.alert_rules_audit();

-- New rule "StreamHub non raggiungibile".
alter table public.agents add column hub_unreachable_since timestamptz;

create or replace function public.seed_alert_rules(_org uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.alert_rules (org_id, event, threshold, duration_s) values
    (_org, 'live.dropped', null, 0),
    (_org, 'unit.disconnected', null, 0),
    (_org, 'loss.high', 5, 10),
    (_org, 'output.error', null, 0),
    (_org, 'agent.offline', null, 60),
    (_org, 'command.no_response', null, 0)
  on conflict (org_id, event) do nothing;
  insert into public.alert_rules (org_id, event, threshold, duration_s, notify_roles) values
    (_org, 'hub.unreachable', null, 30, array['owner', 'admin', 'regia']::public.org_role[])
  on conflict (org_id, event) do nothing
$$;

insert into public.alert_rules (org_id, event, threshold, duration_s, notify_roles)
select o.id, 'hub.unreachable', null, 30, array['owner', 'admin', 'regia']::public.org_role[]
from public.organizations o
on conflict (org_id, event) do nothing;

create or replace function public.close_alert(_id uuid, _note text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_alert public.alerts%rowtype;
  v_name text;
  v_note text := btrim(coalesce(_note, ''));
begin
  select * into v_alert from public.alerts a where a.id = _id for update;
  if not found or v_uid is null or not public.can_direct_org(v_alert.org_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_alert.resolved_at is not null then
    raise exception 'alert_already_closed' using errcode = 'P0001';
  end if;
  if v_alert.silenced_at is not null then
    raise exception 'alert_already_silenced' using errcode = 'P0001';
  end if;
  if char_length(v_note) < 3 or char_length(v_note) > 500 then
    raise exception 'alert_note_required' using errcode = 'P0001';
  end if;
  select nullif(btrim(p.display_name), '') into v_name from public.profiles p where p.id = v_uid;
  if v_alert.event in ('unit.disconnected', 'loss.high', 'output.error', 'agent.offline', 'hub.unreachable') then
    update public.alerts a set
      silenced_at = now(), silenced_by = v_uid, silenced_by_name = v_name, close_note = v_note
    where a.id = _id;
    return 'silenced';
  end if;
  update public.alerts a set
    resolved_at = now(), resolved_by = v_uid, resolved_by_name = v_name, close_note = v_note
  where a.id = _id;
  return 'closed';
end $$;

create or replace function public.raise_alert(_org uuid, _event text, _input uuid, _payload jsonb, _key text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rule public.alert_rules%rowtype;
  v_payload jsonb := case when jsonb_typeof(_payload) = 'object' then _payload else '{}'::jsonb end;
  v_value numeric;
  v_duration numeric;
  v_local time;
  v_input uuid;
  v_hub uuid;
  v_input_label text;
  v_hub_label text;
  v_key text;
  v_id uuid;
begin
  if not exists (select 1 from public.organizations o where o.id = _org and o.delete_after is null) then
    return null;
  end if;
  select * into v_rule from public.alert_rules r where r.org_id = _org and r.event = _event and r.enabled;
  if not found then
    return null;
  end if;
  if jsonb_typeof(v_payload -> 'value') = 'number' then
    v_value := (v_payload ->> 'value')::numeric;
  end if;
  if jsonb_typeof(v_payload -> 'duration_s') = 'number' then
    v_duration := (v_payload ->> 'duration_s')::numeric;
  end if;
  if v_rule.threshold is not null and coalesce(v_value, 0) <= v_rule.threshold then
    return null;
  end if;
  if v_rule.duration_s > 0 and coalesce(v_duration, 0) < v_rule.duration_s then
    return null;
  end if;
  if v_rule.active_from is not null and v_rule.active_to is not null then
    v_local := (now() at time zone v_rule.timezone)::time;
    if v_rule.active_from <= v_rule.active_to then
      if not (v_local >= v_rule.active_from and v_local < v_rule.active_to) then return null; end if;
    else
      if not (v_local >= v_rule.active_from or v_local < v_rule.active_to) then return null; end if;
    end if;
  end if;

  if _input is not null then
    select i.id, i.streamhub_id,
      coalesce(nullif(btrim(i.custom_name), ''), nullif(btrim(i.display_name), ''), '#' || i.hub_index::text)
      into v_input, v_hub, v_input_label
    from public.inputs i where i.id = _input and i.org_id = _org;
    if not found then
      return null;
    end if;
  end if;
  if v_hub is null and (v_payload ->> 'streamhub_id') ~ '^[0-9a-fA-F-]{36}$' then
    select s.id into v_hub from public.streamhubs s
    where s.id = (v_payload ->> 'streamhub_id')::uuid and s.org_id = _org;
  end if;
  if v_hub is not null then
    select s.name into v_hub_label from public.streamhubs s where s.id = v_hub;
  end if;

  -- Conditions that last have one open alert per subject; momentary events one per occurrence.
  v_key := coalesce(
    nullif(btrim(coalesce(_key, '')), ''),
    case when _event in ('unit.disconnected', 'loss.high', 'output.error', 'agent.offline', 'hub.unreachable')
      then coalesce(v_input::text, v_hub::text, 'org') end,
    gen_random_uuid()::text
  );

  insert into public.alerts (
    org_id, rule_id, event, subject_key, input_id, streamhub_id, input_label, streamhub_label,
    payload, notify_roles
  ) values (
    _org, v_rule.id, _event, v_key, v_input, v_hub, v_input_label, v_hub_label, v_payload, v_rule.notify_roles
  )
  on conflict (org_id, event, subject_key) where resolved_at is null do nothing
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.agent_heartbeat(jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_body jsonb := $1;
  v_agent uuid; v_org uuid; v_hub uuid; v_err text;
  v_info jsonb;
  v_status text;
  v_topic text;
  v_quality jsonb;
  v_watched jsonb;
  v_started timestamptz;
  v_since timestamptz;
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
      started_at = coalesce(v_started, a.started_at),
      hub_unreachable_since = case when v_status = 'unreachable'
        then coalesce(a.hub_unreachable_since, now()) else null end
    where a.id = v_agent
    returning a.wake_topic, a.hub_unreachable_since into v_topic, v_since;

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

    -- "StreamHub non raggiungibile": the Agent answers but cannot reach its StreamHub. Opened
    -- once the condition has lasted as long as the rule says, closed when it ends.
    if not exists (select 1 from public.streamhubs s where s.id = v_hub and s.is_simulated) then
      if v_status = 'unreachable' then
        perform public.raise_alert(
          v_org, 'hub.unreachable', null,
          jsonb_build_object(
            'streamhub_id', v_hub,
            'duration_s', floor(extract(epoch from (now() - v_since)))
          ),
          v_hub::text
        );
      else
        perform public.resolve_alert(v_org, 'hub.unreachable', null, v_hub::text);
      end if;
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