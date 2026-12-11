-- Check of the alert event classification (public.alert_event_kinds). Always rolled back: it
-- ends with RAISE, so nothing stays in the database. Run it with the SQL tool or the SQL editor.
-- Success reads "ROLLBACK_OK ..." with every value as listed at the end; any other error is a failure.
do $$
declare
  v_org uuid; v_hub uuid; v_in uuid; v_alert uuid; v_mom uuid;
  a uuid := gen_random_uuid();
  v_tok text := repeat('k', 48);
  r jsonb; n int; out text := ''; v_missing text; v_seen timestamptz;
begin
  -- 1. Every event of a rule or of an alert is classified.
  select string_agg(distinct e.event, ',') into v_missing
  from (select event from public.alert_rules union select event from public.alerts) e
  where not exists (select 1 from public.alert_event_kinds k where k.event = e.event);
  if v_missing is not null then
    raise exception 'alert_event_unclassified %', v_missing using errcode = 'P0001';
  end if;

  set constraints public.profiles_id_fkey deferred;
  insert into public.profiles (id, display_name, locale, theme) values (a, 'Regia Test', 'it', 'dark');
  insert into public.organizations (name) values ('zz-test-kinds') returning id into v_org;
  insert into public.memberships (org_id, user_id, role) values (v_org, a, 'regia');
  insert into public.streamhubs (org_id, name, capabilities, status, is_simulated)
    values (v_org, 'H1', '{}', 'online', false) returning id into v_hub;
  insert into public.agents (org_id, streamhub_id, token_hash, hub_unreachable_since)
    values (v_org, v_hub, encode(sha256(convert_to(v_tok, 'UTF8')), 'hex'), now() - interval '40 seconds');
  insert into public.inputs (org_id, streamhub_id, hub_index, uid, channel_status, connection_status, recorder_status, state)
    values (v_org, v_hub, 1, 'zz-test-1', 0, 0, 0, '{}') returning id into v_in;

  -- 2. A rule cannot watch an event that is not classified.
  begin
    insert into public.alert_rules (org_id, event, enabled, duration_s, timezone, notify_roles)
      values (v_org, 'zz.unknown', true, 0, 'Europe/Rome', array['owner']::public.org_role[]);
    out := out || 'unknown_rule=ALLOWED';
  exception when foreign_key_violation then out := out || 'unknown_rule=refused';
  end;

  -- 3. A classified momentary event is closed at once.
  v_mom := public.raise_alert(v_org, 'live.dropped', v_in, '{}'::jsonb, null);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  out := out || ' | moment=' || public.close_alert(v_mom, 'prova');
  perform set_config('request.jwt.claims', '', true);

  -- 4. The classification of hub.unreachable goes missing (possible only inside this block).
  set constraints all deferred;
  delete from public.alert_event_kinds where event = 'hub.unreachable';
  perform set_config('request.headers', json_build_object('x-agent-token', v_tok)::text, true);
  r := public.agent_heartbeat(jsonb_build_object('hub_status', 'unreachable', 'hub_last_error', 'prova'));
  out := out || ' | beat_ok=' || coalesce(r ->> 'ok', 'null') || coalesce(' ' || (r ->> 'error'), '');
  select last_seen_at into v_seen from public.agents where streamhub_id = v_hub;
  out := out || ' | seen=' || (v_seen is not null);
  select count(*), min(id::text)::uuid into n, v_alert from public.alerts
    where org_id = v_org and event = 'hub.unreachable' and resolved_at is null and subject_key = v_hub::text;
  out := out || ' | open=' || n;
  select count(*) into n from public.admin_events
    where org_id = v_org and action = 'alert.unclassified' and after ->> 'alert' = 'hub.unreachable' and subject_label = 'H1';
  out := out || ' | log=' || n;

  -- A second beat neither opens a second alert nor logs again.
  r := public.agent_heartbeat(jsonb_build_object('hub_status', 'unreachable', 'hub_last_error', 'prova'));
  select count(*) into n from public.alerts where org_id = v_org and event = 'hub.unreachable';
  out := out || ' | beat2_ok=' || coalesce(r ->> 'ok', 'null') || ' alerts=' || n;
  select count(*) into n from public.admin_events where org_id = v_org and action = 'alert.unclassified';
  out := out || ' log=' || n;

  -- 5. Closed by hand, it is treated as lasting (silenced) and logged with who did it.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  out := out || ' | unclassified_close=' || public.close_alert(v_alert, 'prova');
  select count(*) into n from public.admin_events
    where org_id = v_org and action = 'alert.unclassified' and actor_id = a;
  out := out || ' log_by_person=' || n;

  raise exception 'ROLLBACK_OK %', out using errcode = 'P0001';
end $$;
-- Expected: ROLLBACK_OK unknown_rule=refused | moment=closed | beat_ok=true | seen=true | open=1 | log=1 | beat2_ok=true alerts=1 log=1 | unclassified_close=silenced log_by_person=1
