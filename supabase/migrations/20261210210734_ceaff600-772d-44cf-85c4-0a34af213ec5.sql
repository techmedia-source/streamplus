-- ============================================================
-- 1. Organizations: suspension before deletion
-- ============================================================
alter table public.organizations
  add column deletion_requested_at timestamptz,
  add column deletion_requested_by uuid,
  add column delete_after timestamptz;
create index organizations_delete_after_idx on public.organizations (delete_after) where delete_after is not null;

-- Members change the name only; the deletion fields are written by the functions below.
revoke update on public.organizations from anon, authenticated;
grant update (name) on public.organizations to authenticated;

create or replace function public.org_suspended(_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.organizations o where o.id = _org and o.delete_after is not null)
$$;
revoke all on function public.org_suspended(uuid) from public, anon;
grant execute on function public.org_suspended(uuid) to authenticated, service_role;

-- While an organization is suspended only its owners get in.
create or replace function public.has_org_access(_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = _org and m.user_id = auth.uid()
      and (m.role not in ('owner', 'admin') or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2')
      and (m.role = 'owner' or not public.org_suspended(_org))
  )
$$;

create or replace function public.can_manage_org(_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = _org and m.user_id = auth.uid()
      and m.role in ('owner', 'admin')
      and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      and (m.role = 'owner' or not public.org_suspended(_org))
  )
$$;

-- The authenticator code was entered in the last 10 minutes.
create or replace function public.has_fresh_code()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    and exists (
      select 1
      from jsonb_array_elements(
        case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end
      ) a
      where jsonb_typeof(a) = 'object'
        and a ->> 'method' = 'totp'
        and (a ->> 'timestamp') ~ '^[0-9]+$'
        and (a ->> 'timestamp')::bigint > extract(epoch from now()) - 600
    )
$$;
revoke all on function public.has_fresh_code() from public, anon;
grant execute on function public.has_fresh_code() to authenticated, service_role;

create or replace function public.request_organization_deletion(_org uuid, _name text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_after timestamptz := now() + interval '30 days';
begin
  if v_uid is null or not public.can_manage_org(_org) or public.my_org_role(_org) is distinct from 'owner' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not public.has_fresh_code() then
    raise exception 'fresh_code_required' using errcode = '42501';
  end if;
  select o.name into v_name from public.organizations o where o.id = _org and o.delete_after is null for update;
  if not found then
    raise exception 'org_already_suspended' using errcode = 'P0001';
  end if;
  if lower(btrim(coalesce(_name, ''))) <> lower(btrim(v_name)) then
    raise exception 'org_name_mismatch' using errcode = 'P0001';
  end if;
  update public.organizations o set
    deletion_requested_at = now(), deletion_requested_by = v_uid, delete_after = v_after
  where o.id = _org;
  perform set_config('streamplus.org_event', '1', true);
  insert into public.commands (org_id, type, params, requested_by)
  values (_org, 'org.deletion_requested', jsonb_build_object('delete_after', v_after), v_uid);
  perform set_config('streamplus.org_event', '', true);
  return v_after;
end $$;
revoke all on function public.request_organization_deletion(uuid, text) from public, anon;
grant execute on function public.request_organization_deletion(uuid, text) to authenticated;

create or replace function public.cancel_organization_deletion(_org uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.can_manage_org(_org) or public.my_org_role(_org) is distinct from 'owner' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform 1 from public.organizations o where o.id = _org and o.delete_after is not null for update;
  if not found then
    raise exception 'org_not_suspended' using errcode = 'P0001';
  end if;
  update public.organizations o set
    deletion_requested_at = null, deletion_requested_by = null, delete_after = null
  where o.id = _org;
  perform set_config('streamplus.org_event', '1', true);
  insert into public.commands (org_id, type, params, requested_by)
  values (_org, 'org.deletion_cancelled', '{}'::jsonb, v_uid);
  perform set_config('streamplus.org_event', '', true);
end $$;
revoke all on function public.cancel_organization_deletion(uuid) from public, anon;
grant execute on function public.cancel_organization_deletion(uuid) to authenticated;

create or replace function public.purge_deleted_organizations()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  delete from public.organizations o where o.delete_after is not null and o.delete_after <= now();
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.purge_deleted_organizations() from public, anon, authenticated;

-- ============================================================
-- 2. Commands: late result, organization events, suspension
-- ============================================================
alter table public.commands
  add column late_result jsonb,
  add column late_at timestamptz;
create index commands_running_idx on public.commands (started_at) where status = 'running';

create or replace function public.commands_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare
  v_output text;
  v_kind public.output_kind;
  v_locked boolean;
  v_output_name text;
  v_output_key text;
  v_current uuid;
begin
  -- The snapshot and the late result are written by the database only.
  new.input_label = null;
  new.output_label = null;
  new.streamhub_label = null;
  new.replaced_input_label = null;
  new.late_result = null;
  new.late_at = null;

  -- Organization events (deletion started or cancelled) are written by their own functions.
  if starts_with(coalesce(new.type, ''), 'org.') then
    if coalesce(current_setting('streamplus.org_event', true), '') <> '1' then
      raise exception 'command_not_available' using errcode = 'P0001';
    end if;
    new.streamhub_id = null;
    new.input_id = null;
    new.requested_by = coalesce(auth.uid(), new.requested_by);
    new.status = 'done';
    new.result = null;
    new.error = null;
    new.created_at = now();
    new.started_at = now();
    new.finished_at = now();
    new.expires_at = now();
    return new;
  end if;

  if public.org_suspended(new.org_id) then
    raise exception 'organization_suspended' using errcode = 'P0001';
  end if;

  select s.name into new.streamhub_label
  from public.streamhubs s where s.id = new.streamhub_id and s.org_id = new.org_id;
  if not found then
    raise exception 'command_wrong_streamhub' using errcode = 'P0001';
  end if;
  if new.input_id is not null then
    select coalesce(nullif(btrim(i.custom_name), ''), nullif(btrim(i.display_name), ''), '#' || i.hub_index::text)
      into new.input_label
    from public.inputs i
    where i.id = new.input_id and i.org_id = new.org_id and i.streamhub_id = new.streamhub_id;
    if not found then
      raise exception 'command_wrong_input' using errcode = 'P0001';
    end if;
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
    select o.kind, o.lockstate, o.name, o.hub_key, o.input_id
      into v_kind, v_locked, v_output_name, v_output_key, v_current
    from public.outputs o
    where o.id::text = v_output and o.org_id = new.org_id and o.streamhub_id = new.streamhub_id;
    if not found or 'route.' || v_kind::text <> new.type then
      raise exception 'command_wrong_output' using errcode = 'P0001';
    end if;
    if v_locked then
      raise exception 'command_output_locked' using errcode = 'P0001';
    end if;
    new.output_label = coalesce(nullif(btrim(v_output_name), ''), v_output_key);
    if v_current is not null and v_current <> new.input_id then
      select coalesce(nullif(btrim(i.custom_name), ''), nullif(btrim(i.display_name), ''), '#' || i.hub_index::text)
        into new.replaced_input_label
      from public.inputs i where i.id = v_current;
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

create or replace function public.commands_before_update()
returns trigger language plpgsql set search_path = '' as $function$
begin
  if new.type is distinct from old.type
     or new.params is distinct from old.params
     or new.requested_by is distinct from old.requested_by
     or new.org_id is distinct from old.org_id
     or new.created_at is distinct from old.created_at
     or new.input_label is distinct from old.input_label
     or new.output_label is distinct from old.output_label
     or new.streamhub_label is distinct from old.streamhub_label
     or new.replaced_input_label is distinct from old.replaced_input_label then
    raise exception 'command_immutable' using errcode = 'P0001';
  end if;
  -- A reference only goes away with the row it points to; it never moves to another row.
  if (new.input_id is not null and new.input_id is distinct from old.input_id)
     or (new.streamhub_id is not null and new.streamhub_id is distinct from old.streamhub_id) then
    raise exception 'command_immutable' using errcode = 'P0001';
  end if;
  -- A command closed for lack of a result keeps that outcome: a result written afterwards is
  -- stored beside it, once, and never replaces it.
  if old.status = 'failed' and old.error = 'agent_no_result' then
    if new.status in ('done', 'failed', 'rejected')
       and (new.status is distinct from old.status
            or new.error is distinct from old.error
            or new.result is distinct from old.result) then
      if old.late_at is not null then
        raise exception 'command_late_result_exists' using errcode = 'P0001';
      end if;
      new.late_result = jsonb_strip_nulls(
        jsonb_build_object('status', new.status::text, 'result', new.result, 'error', new.error)
      );
      new.late_at = now();
    else
      new.late_result = old.late_result;
      new.late_at = old.late_at;
    end if;
    new.status = old.status;
    new.result = old.result;
    new.error = old.error;
    new.started_at = old.started_at;
    new.finished_at = old.finished_at;
    return new;
  end if;
  if new.late_result is distinct from old.late_result or new.late_at is distinct from old.late_at then
    raise exception 'command_immutable' using errcode = 'P0001';
  end if;
  return new;
end $function$;

-- Registro: search on the snapshot names and the late result.
drop function public.list_command_log(uuid, timestamptz, timestamptz, uuid, uuid, text, text, timestamptz, uuid, integer);
create function public.list_command_log(
  _org uuid,
  _from timestamptz default null,
  _to timestamptz default null,
  _user uuid default null,
  _input uuid default null,
  _type text default null,
  _phase text default null,
  _before timestamptz default null,
  _before_id uuid default null,
  _limit integer default 50,
  _search text default null
)
returns table(
  id uuid, created_at timestamptz, type text, params jsonb, phase text, error text, duration_ms integer,
  requested_by uuid, user_name text, user_email text, input_id uuid, input_label text, output_label text,
  replaced_input_label text, streamhub_label text, late_status text, late_error text, late_at timestamptz
)
language sql stable security definer set search_path = '' as $function$
  with me as (
    select public.command_read_scope(_org) as scope, public.can_manage_org(_org) as manages,
      nullif(btrim(coalesce(_search, '')), '') as search
  )
  select
    c.id,
    c.created_at,
    c.type,
    c.params,
    case when c.status = 'queued' and c.expires_at < now() then 'expired' else c.status::text end,
    c.error,
    (extract(epoch from (c.finished_at - c.created_at)) * 1000)::integer,
    c.requested_by,
    nullif(btrim(p.display_name), ''),
    case when me.manages then u.email::text end,
    c.input_id,
    c.input_label,
    c.output_label,
    c.replaced_input_label,
    c.streamhub_label,
    c.late_result ->> 'status',
    c.late_result ->> 'error',
    c.late_at
  from public.commands c
  cross join me
  left join public.profiles p on p.id = c.requested_by
  left join auth.users u on u.id = c.requested_by
  where c.org_id = _org
    and (me.scope = 'all' or (me.scope = 'own' and c.requested_by = auth.uid()))
    and (_from is null or c.created_at >= _from)
    and (_to is null or c.created_at < _to)
    and (_user is null or c.requested_by = _user)
    and (_input is null or c.input_id = _input)
    and (_type is null or c.type = _type)
    and (
      _phase is null
      or _phase = case when c.status = 'queued' and c.expires_at < now() then 'expired' else c.status::text end
    )
    and (
      me.search is null
      or position(lower(me.search) in lower(coalesce(c.input_label, ''))) > 0
      or position(lower(me.search) in lower(coalesce(c.output_label, ''))) > 0
    )
    and (
      _before is null
      or c.created_at < _before
      or (c.created_at = _before and _before_id is not null and c.id < _before_id)
    )
  order by c.created_at desc, c.id desc
  limit least(greatest(coalesce(_limit, 50), 1), 1000)
$function$;
revoke all on function public.list_command_log(uuid, timestamptz, timestamptz, uuid, uuid, text, text, timestamptz, uuid, integer, text) from public, anon;
grant execute on function public.list_command_log(uuid, timestamptz, timestamptz, uuid, uuid, text, text, timestamptz, uuid, integer, text) to authenticated, service_role;

-- ============================================================
-- 3. Alerts
-- ============================================================
create table public.alert_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  event text not null check (event in (
    'live.dropped', 'unit.disconnected', 'loss.high', 'output.error', 'agent.offline', 'command.no_response'
  )),
  enabled boolean not null default true,
  threshold numeric,
  duration_s integer not null default 0 check (duration_s >= 0),
  active_from time,
  active_to time,
  timezone text not null default 'Europe/Rome',
  notify_roles public.org_role[] not null default '{owner,admin,regia,operatore}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, event)
);
grant select on public.alert_rules to authenticated;
grant update (enabled, threshold, duration_s, active_from, active_to, timezone, notify_roles) on public.alert_rules to authenticated;
grant all on public.alert_rules to service_role;
alter table public.alert_rules enable row level security;
create policy "Members see the alert rules of their organizations" on public.alert_rules
  for select to authenticated using (public.has_org_access(org_id));
create policy "Owners and admins change the alert rules" on public.alert_rules
  for update to authenticated using (public.can_manage_org(org_id)) with check (public.can_manage_org(org_id));
create trigger alert_rules_set_updated_at before update on public.alert_rules
  for each row execute function public.set_updated_at();

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  rule_id uuid references public.alert_rules(id) on delete set null,
  event text not null,
  subject_key text not null,
  input_id uuid references public.inputs(id) on delete set null,
  streamhub_id uuid references public.streamhubs(id) on delete set null,
  input_label text,
  streamhub_label text,
  payload jsonb not null default '{}'::jsonb,
  notify_roles public.org_role[] not null,
  opened_at timestamptz not null default now(),
  acknowledged_by uuid,
  acknowledged_by_name text,
  acknowledged_at timestamptz,
  resolved_at timestamptz,
  notified_at timestamptz
);
create unique index alerts_open_subject_idx on public.alerts (org_id, event, subject_key) where resolved_at is null;
create index alerts_org_opened_idx on public.alerts (org_id, opened_at desc);
create index alerts_input_idx on public.alerts (input_id);
create index alerts_streamhub_idx on public.alerts (streamhub_id);
create index alerts_rule_idx on public.alerts (rule_id);
grant select on public.alerts to authenticated;
grant select, insert, update on public.alerts to service_role;
alter table public.alerts enable row level security;

create or replace function public.can_see_alert(_org uuid, _roles public.org_role[], _input uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_org_access(_org)
    and public.my_org_role(_org) = any(_roles)
    and (
      public.my_org_role(_org) <> 'operatore'
      or (_input is not null and exists (
        select 1 from public.input_assignments a where a.input_id = _input and a.user_id = auth.uid()
      ))
    )
$$;
revoke all on function public.can_see_alert(uuid, public.org_role[], uuid) from public, anon;
grant execute on function public.can_see_alert(uuid, public.org_role[], uuid) to authenticated, service_role;

create policy "Members see the alerts meant for their role" on public.alerts
  for select to authenticated using (public.can_see_alert(org_id, notify_roles, input_id));

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
grant select, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;
alter table public.push_subscriptions enable row level security;
create policy "Users see their own devices" on public.push_subscriptions
  for select to authenticated using (user_id = auth.uid());
create policy "Users remove their own devices" on public.push_subscriptions
  for delete to authenticated using (user_id = auth.uid());

-- A device belongs to whoever enabled notifications on it last.
create or replace function public.save_push_subscription(_endpoint text, _p256dh text, _auth text, _user_agent text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if coalesce(_endpoint, '') !~ '^https://' or char_length(_endpoint) > 2000
     or char_length(coalesce(_p256dh, '')) not between 20 and 400
     or char_length(coalesce(_auth, '')) not between 8 and 200 then
    raise exception 'invalid_subscription' using errcode = 'P0001';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (v_uid, _endpoint, _p256dh, _auth, left(_user_agent, 300))
  on conflict (endpoint) do update set
    user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
    user_agent = excluded.user_agent
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

create or replace function public.seed_alert_rules(_org uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.alert_rules (org_id, event, threshold, duration_s) values
    (_org, 'live.dropped', null, 0),
    (_org, 'unit.disconnected', null, 0),
    (_org, 'loss.high', 5, 10),
    (_org, 'output.error', null, 0),
    (_org, 'agent.offline', null, 60),
    (_org, 'command.no_response', null, 0)
  on conflict (org_id, event) do nothing
$$;
revoke all on function public.seed_alert_rules(uuid) from public, anon, authenticated;

create or replace function public.organizations_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $function$
begin
  insert into public.org_quality_settings (org_id) values (new.id) on conflict (org_id) do nothing;
  perform public.seed_alert_rules(new.id);
  return new;
end $function$;

insert into public.alert_rules (org_id, event, threshold, duration_s)
select o.id, r.event, r.threshold, r.duration_s
from public.organizations o
cross join (values
  ('live.dropped', null::numeric, 0),
  ('unit.disconnected', null, 0),
  ('loss.high', 5, 10),
  ('output.error', null, 0),
  ('agent.offline', null, 60),
  ('command.no_response', null, 0)
) as r(event, threshold, duration_s)
on conflict (org_id, event) do nothing;

-- Evaluates the active rule for an event and opens an alert. Returns its id, or null when no
-- alert was opened (no rule, rule off, below threshold or duration, outside the time window,
-- organization suspended, or the same alert is already open).
create or replace function public.raise_alert(_org uuid, _event text, _input uuid, _payload jsonb, _key text)
returns uuid language plpgsql security definer set search_path = '' as $$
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
    case when _event in ('unit.disconnected', 'loss.high', 'output.error', 'agent.offline')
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
revoke all on function public.raise_alert(uuid, text, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.raise_alert(uuid, text, uuid, jsonb, text) to service_role;

create or replace function public.resolve_alert(_org uuid, _event text, _input uuid, _key text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  update public.alerts a set resolved_at = now()
  where a.org_id = _org and a.event = _event and a.resolved_at is null
    and (
      (nullif(btrim(coalesce(_key, '')), '') is not null and a.subject_key = btrim(_key))
      or (nullif(btrim(coalesce(_key, '')), '') is null and _input is not null and a.input_id = _input)
    );
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.resolve_alert(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.resolve_alert(uuid, text, uuid, text) to service_role;

-- Marks the alert as notified and returns who receives the notification. A second call returns nobody.
create or replace function public.claim_alert_push(_alert uuid)
returns table(
  subscription_id uuid, endpoint text, p256dh text, auth text, locale text,
  event text, org_name text, input_label text, streamhub_label text, payload jsonb
)
language plpgsql security definer set search_path = '' as $$
declare
  v_alert public.alerts%rowtype;
begin
  update public.alerts a set notified_at = now()
  where a.id = _alert and a.notified_at is null
  returning * into v_alert;
  if not found or public.org_suspended(v_alert.org_id) then
    return;
  end if;
  return query
    select ps.id, ps.endpoint, ps.p256dh, ps.auth, p.locale,
      v_alert.event, o.name, v_alert.input_label, v_alert.streamhub_label, v_alert.payload
    from public.memberships m
    join public.organizations o on o.id = m.org_id
    join public.profiles p on p.id = m.user_id
    join public.push_subscriptions ps on ps.user_id = m.user_id
    where m.org_id = v_alert.org_id
      and m.role = any(v_alert.notify_roles)
      and (
        m.role <> 'operatore'
        or (v_alert.input_id is not null and exists (
          select 1 from public.input_assignments ia
          where ia.input_id = v_alert.input_id and ia.user_id = m.user_id
        ))
      );
end $$;
revoke all on function public.claim_alert_push(uuid) from public, anon, authenticated;
grant execute on function public.claim_alert_push(uuid) to service_role;

-- "Ci penso io": once, by someone who sees the alert.
create or replace function public.acknowledge_alert(_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_alert public.alerts%rowtype;
  v_name text;
begin
  select * into v_alert from public.alerts a where a.id = _id for update;
  if not found or v_uid is null
     or not public.can_see_alert(v_alert.org_id, v_alert.notify_roles, v_alert.input_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_alert.acknowledged_at is not null then
    raise exception 'alert_already_taken' using errcode = 'P0001';
  end if;
  select nullif(btrim(p.display_name), '') into v_name from public.profiles p where p.id = v_uid;
  update public.alerts a set
    acknowledged_by = v_uid, acknowledged_by_name = v_name, acknowledged_at = now()
  where a.id = _id;
end $$;
revoke all on function public.acknowledge_alert(uuid) from public, anon;
grant execute on function public.acknowledge_alert(uuid) to authenticated;

-- Every minute: commands left running for over 60 seconds are closed, and real Agents silent for
-- over 15 seconds raise "agent offline" (the rule decides after how long).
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
    where not s.is_simulated and a.last_seen_at is not null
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
  return v_count;
end $$;
revoke all on function public.run_watchdog() from public, anon, authenticated;

alter publication supabase_realtime add table public.alerts;

-- ============================================================
-- 4. Simulator: running state, late result
-- ============================================================
create or replace function public.sim_start_command(_hub uuid, _command uuid)
returns boolean language plpgsql set search_path = '' as $$
begin
  perform public.sim_assert_hub(_hub);
  update public.commands c set status = 'running', started_at = now()
  where c.id = _command and c.streamhub_id = _hub and c.status = 'queued';
  return found;
end $$;
revoke all on function public.sim_start_command(uuid, uuid) from public, anon, authenticated;
grant execute on function public.sim_start_command(uuid, uuid) to service_role;

create or replace function public.sim_late_result(_hub uuid, _command uuid)
returns boolean language plpgsql set search_path = '' as $$
begin
  perform public.sim_assert_hub(_hub);
  update public.commands c set status = 'done', result = '{"simulated": true}'::jsonb
  where c.id = _command and c.streamhub_id = _hub
    and c.status = 'failed' and c.error = 'agent_no_result' and c.late_at is null;
  return found;
end $$;
revoke all on function public.sim_late_result(uuid, uuid) from public, anon, authenticated;
grant execute on function public.sim_late_result(uuid, uuid) to service_role;

create or replace function public.sim_fail_command(_hub uuid, _command uuid, _error text)
returns boolean language plpgsql set search_path = '' as $function$
begin
  perform public.sim_assert_hub(_hub);
  update public.commands c set
    status = 'failed', started_at = coalesce(c.started_at, now()), finished_at = now(), error = _error,
    result = '{"simulated": true}'::jsonb
  where c.id = _command and c.streamhub_id = _hub and c.status in ('queued', 'running');
  return found;
end $function$;

create or replace function public.sim_complete_command(_hub uuid, _command uuid, _effect jsonb)
returns boolean language plpgsql set search_path = '' as $function$
declare
  v_input uuid;
  v_type text;
  v_params jsonb;
  v_state jsonb;
begin
  perform public.sim_assert_hub(_hub);

  update public.commands c set
    status = 'done', started_at = coalesce(c.started_at, now()), finished_at = now(),
    result = '{"simulated": true}'::jsonb
  where c.id = _command and c.streamhub_id = _hub and c.status in ('queued', 'running')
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