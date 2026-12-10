-- 1. Every app function: empty search_path (bodies already use fully qualified names), no execute for anon/public.
alter function public.accept_invitation(text) set search_path = '';
alter function public.can_assign_role(public.org_role, public.org_role) set search_path = '';
alter function public.can_command(uuid, uuid, text) set search_path = '';
alter function public.can_direct_org(uuid) set search_path = '';
alter function public.can_manage_org(uuid) set search_path = '';
alter function public.can_reset_member_mfa(uuid, uuid) set search_path = '';
alter function public.commands_before_insert() set search_path = '';
alter function public.commands_before_update() set search_path = '';
alter function public.create_invitation(uuid, text, public.org_role) set search_path = '';
alter function public.create_organization(text) set search_path = '';
alter function public.enforce_membership_rules() set search_path = '';
alter function public.get_invitation(text) set search_path = '';
alter function public.handle_new_user() set search_path = '';
alter function public.has_org_access(uuid) set search_path = '';
alter function public.is_org_member(uuid) set search_path = '';
alter function public.list_org_members(uuid) set search_path = '';
alter function public.my_org_role(uuid) set search_path = '';
alter function public.profiles_before_update() set search_path = '';
alter function public.revoke_invitation(uuid) set search_path = '';
alter function public.set_updated_at() set search_path = '';

revoke execute on function public.accept_invitation(text) from public, anon;
revoke execute on function public.can_assign_role(public.org_role, public.org_role) from public, anon;
revoke execute on function public.can_command(uuid, uuid, text) from public, anon;
revoke execute on function public.can_direct_org(uuid) from public, anon;
revoke execute on function public.can_manage_org(uuid) from public, anon;
revoke execute on function public.can_reset_member_mfa(uuid, uuid) from public, anon;
revoke execute on function public.commands_before_insert() from public, anon, authenticated;
revoke execute on function public.commands_before_update() from public, anon, authenticated;
revoke execute on function public.create_invitation(uuid, text, public.org_role) from public, anon;
revoke execute on function public.create_organization(text) from public, anon;
revoke execute on function public.enforce_membership_rules() from public, anon, authenticated;
revoke execute on function public.get_invitation(text) from public; -- anon keeps it: the invite page is read before sign-in
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.has_org_access(uuid) from public, anon;
revoke execute on function public.is_org_member(uuid) from public, anon;
revoke execute on function public.list_org_members(uuid) from public, anon;
revoke execute on function public.my_org_role(uuid) from public, anon;
revoke execute on function public.profiles_before_update() from public, anon, authenticated;
revoke execute on function public.revoke_invitation(uuid) from public, anon;
revoke execute on function public.set_updated_at() from public, anon, authenticated;

-- 2. streamhubs.is_simulated: set at creation, never changed afterwards.
alter table public.streamhubs add column is_simulated boolean not null default false;
update public.streamhubs set is_simulated = true where capabilities @> '{"simulated": true}'::jsonb;
create unique index streamhubs_one_simulated_per_org on public.streamhubs (org_id) where is_simulated;

create function public.streamhubs_before_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.is_simulated is distinct from old.is_simulated then
    raise exception 'is_simulated_immutable' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.streamhubs_before_update() from public, anon, authenticated;
create trigger streamhubs_before_update before update on public.streamhubs
  for each row execute function public.streamhubs_before_update();

-- 3. Simulator writes: only through these functions, only on a hub with is_simulated = true.
create function public.sim_assert_hub(_hub uuid)
returns uuid language plpgsql stable set search_path = '' as $$
declare
  v_org uuid;
begin
  select s.org_id into v_org from public.streamhubs s where s.id = _hub and s.is_simulated;
  if v_org is null then
    raise exception 'not_simulated' using errcode = '42501';
  end if;
  return v_org;
end $$;

create function public.sim_create_hub(_org uuid, _inputs jsonb, _outputs jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_hub uuid;
begin
  select s.id into v_hub from public.streamhubs s where s.org_id = _org and s.is_simulated limit 1;
  if v_hub is not null then
    return v_hub;
  end if;
  insert into public.streamhubs (org_id, name, location, api_version, firmware_version, capabilities, status, is_simulated)
  values (
    _org, 'StreamHub simulato', 'Simulatore', 'v1', '3.9.1-sim',
    jsonb_build_object('inputs', jsonb_array_length(_inputs), 'sdi_outputs', jsonb_array_length(_outputs)),
    'online', true
  ) returning id into v_hub;

  insert into public.agents (org_id, streamhub_id, token_hash, version, last_seen_at, status)
  values (_org, v_hub, 'simulated', 'sim', now(), 'online');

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
end $$;

create function public.sim_apply_tick(_hub uuid, _inputs jsonb, _samples jsonb, _retention_seconds integer)
returns integer language plpgsql set search_path = '' as $$
declare
  v_count integer;
begin
  perform public.sim_assert_hub(_hub);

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
  where i.id = r.id and i.streamhub_id = _hub;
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

  update public.agents a set last_seen_at = now(), status = 'online' where a.streamhub_id = _hub;
  update public.streamhubs s set status = 'online' where s.id = _hub;
  update public.outputs o set
    status = case
      when o.input_id is null then 0
      when exists (select 1 from public.inputs i where i.id = o.input_id and i.channel_status = 2) then 2
      else 1 end,
    updated_at = now()
  where o.streamhub_id = _hub;

  return v_count;
end $$;

create function public.sim_complete_command(_hub uuid, _command uuid, _effect jsonb)
returns boolean language plpgsql set search_path = '' as $$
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
    update public.inputs i set
      channel_status = coalesce((_effect ->> 'channel_status')::integer, i.channel_status),
      recorder_status = coalesce((_effect ->> 'recorder_status')::integer, i.recorder_status),
      state = case when _effect ? 'state' then i.state || (_effect -> 'state') else i.state end,
      updated_at = now()
    where i.id = v_input and i.streamhub_id = _hub;
  end if;
  return true;
end $$;

create function public.sim_remove_hub(_hub uuid)
returns boolean language plpgsql set search_path = '' as $$
begin
  perform public.sim_assert_hub(_hub);
  delete from public.streamhubs s where s.id = _hub and s.is_simulated;
  return true;
end $$;

revoke execute on function public.sim_assert_hub(uuid) from public, anon, authenticated;
revoke execute on function public.sim_create_hub(uuid, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.sim_apply_tick(uuid, jsonb, jsonb, integer) from public, anon, authenticated;
revoke execute on function public.sim_complete_command(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.sim_remove_hub(uuid) from public, anon, authenticated;
grant execute on function public.sim_assert_hub(uuid) to service_role;
grant execute on function public.sim_create_hub(uuid, jsonb, jsonb) to service_role;
grant execute on function public.sim_apply_tick(uuid, jsonb, jsonb, integer) to service_role;
grant execute on function public.sim_complete_command(uuid, uuid, jsonb) to service_role;
grant execute on function public.sim_remove_hub(uuid) to service_role;

-- 4. Quality thresholds, one row per organization, tuned during the pilot.
create table public.org_quality_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  residual_loss_warn_pct numeric(6,3) not null default 0.1,
  residual_loss_bad_pct numeric(6,3) not null default 1,
  link_loss_warn_pct numeric(6,3) not null default 1,
  link_loss_bad_pct numeric(6,3) not null default 5,
  link_rtt_warn_ms integer not null default 150,
  link_rtt_bad_ms integer not null default 400,
  updated_at timestamptz not null default now(),
  constraint org_quality_residual_order check (
    residual_loss_warn_pct >= 0 and residual_loss_warn_pct < residual_loss_bad_pct and residual_loss_bad_pct <= 100
  ),
  constraint org_quality_link_loss_order check (
    link_loss_warn_pct >= 0 and link_loss_warn_pct < link_loss_bad_pct and link_loss_bad_pct <= 100
  ),
  constraint org_quality_link_rtt_order check (link_rtt_warn_ms >= 0 and link_rtt_warn_ms < link_rtt_bad_ms)
);
grant select, update on public.org_quality_settings to authenticated;
grant all on public.org_quality_settings to service_role;
alter table public.org_quality_settings enable row level security;
create policy "Members see the quality thresholds of their organizations" on public.org_quality_settings
  for select to authenticated using (public.has_org_access(org_id));
create policy "Owners and admins tune the quality thresholds" on public.org_quality_settings
  for update to authenticated using (public.can_manage_org(org_id)) with check (public.can_manage_org(org_id));
create trigger org_quality_settings_set_updated_at before update on public.org_quality_settings
  for each row execute function public.set_updated_at();

create function public.organizations_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.org_quality_settings (org_id) values (new.id) on conflict (org_id) do nothing;
  return new;
end $$;
revoke execute on function public.organizations_after_insert() from public, anon, authenticated;
create trigger organizations_after_insert after insert on public.organizations
  for each row execute function public.organizations_after_insert();

insert into public.org_quality_settings (org_id)
select o.id from public.organizations o on conflict (org_id) do nothing;

-- 5. Watch sessions: 20 seconds from opening or from the last renewal, decided here.
alter table public.watch_sessions alter column expires_at set default (now() + interval '20 seconds');
create function public.watch_sessions_set_expiry()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.expires_at = now() + interval '20 seconds';
  return new;
end $$;
revoke execute on function public.watch_sessions_set_expiry() from public, anon, authenticated;
create trigger watch_sessions_set_expiry before insert or update on public.watch_sessions
  for each row execute function public.watch_sessions_set_expiry();