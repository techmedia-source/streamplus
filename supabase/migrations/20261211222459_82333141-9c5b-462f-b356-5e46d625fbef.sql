create table public.alert_event_kinds (
  event text primary key check (event = btrim(event) and char_length(event) between 3 and 60),
  lasting boolean not null
);
comment on table public.alert_event_kinds is
  'The one place that says whether an alert event is a condition that lasts (one open alert per subject, silenced by hand, closed when it ends) or a moment (closed by hand).';

grant select on public.alert_event_kinds to authenticated;
grant select on public.alert_event_kinds to service_role;
revoke all on public.alert_event_kinds from anon, public;

alter table public.alert_event_kinds enable row level security;
create policy "Signed-in people read the classification" on public.alert_event_kinds
  for select to authenticated using (true);

insert into public.alert_event_kinds (event, lasting) values
  ('unit.disconnected', true),
  ('loss.high', true),
  ('output.error', true),
  ('agent.offline', true),
  ('hub.unreachable', true),
  ('live.dropped', false),
  ('command.no_response', false);

-- A rule can only watch a classified event.
alter table public.alert_rules drop constraint alert_rules_event_check;
alter table public.alert_rules
  add constraint alert_rules_event_fkey foreign key (event)
  references public.alert_event_kinds (event)
  on update restrict on delete restrict
  deferrable initially immediate;

-- true: lasts; false: a moment; null: not classified. Never raises.
create function private.alert_event_lasting(_event text)
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
  select k.lasting from public.alert_event_kinds k where k.event = _event
$function$;
revoke all on function private.alert_event_lasting(text) from public, anon, authenticated;

create or replace function public.raise_alert(_org uuid, _event text, _input uuid, _payload jsonb, _key text)
 returns uuid
 language plpgsql
 security definer
 set search_path to ''
as $function$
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
  v_lasting boolean;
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
  -- The classification lives in alert_event_kinds; an event missing there is treated as lasting.
  v_lasting := private.alert_event_lasting(_event);
  v_key := coalesce(
    nullif(btrim(coalesce(_key, '')), ''),
    case when coalesce(v_lasting, true)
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

  if v_id is not null and v_lasting is null then
    perform public.log_admin_event(_org, 'alert.unclassified', coalesce(v_input_label, v_hub_label), null,
      jsonb_build_object('alert', _event));
  end if;
  return v_id;
end $function$;

create or replace function public.close_alert(_id uuid, _note text)
 returns text
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_alert public.alerts%rowtype;
  v_name text;
  v_note text := btrim(coalesce(_note, ''));
  v_lasting boolean;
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
  -- The classification lives in alert_event_kinds; an event missing there is treated as lasting.
  v_lasting := private.alert_event_lasting(v_alert.event);
  if v_lasting is null then
    perform public.log_admin_event(v_alert.org_id, 'alert.unclassified',
      coalesce(v_alert.input_label, v_alert.streamhub_label), null,
      jsonb_build_object('alert', v_alert.event));
  end if;
  if coalesce(v_lasting, true) then
    update public.alerts a set
      silenced_at = now(), silenced_by = v_uid, silenced_by_name = v_name, close_note = v_note
    where a.id = _id;
    return 'silenced';
  end if;
  update public.alerts a set
    resolved_at = now(), resolved_by = v_uid, resolved_by_name = v_name, close_note = v_note
  where a.id = _id;
  return 'closed';
end $function$;