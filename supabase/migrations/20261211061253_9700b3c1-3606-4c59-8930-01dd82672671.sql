-- ===== Administration log =====
create table public.admin_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  actor_id uuid,
  actor_name text,
  action text not null,
  subject_label text,
  target_user_id uuid,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index admin_events_org_created_idx on public.admin_events (org_id, created_at desc, id desc);
create index admin_events_org_actor_idx on public.admin_events (org_id, actor_id, created_at desc);
create index admin_events_created_idx on public.admin_events (created_at);
revoke all on public.admin_events from public, anon, authenticated, service_role;
grant select on public.admin_events to authenticated, service_role;
alter table public.admin_events enable row level security;
create policy "Directors see every administration event, operators their own"
  on public.admin_events for select to authenticated
  using (
    public.command_read_scope(org_id) = 'all'
    or (public.command_read_scope(org_id) = 'own' and actor_id = auth.uid())
  );

create function public.admin_events_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'admin_event_immutable' using errcode = 'P0001';
end $$;
create trigger admin_events_no_update before update on public.admin_events
  for each row execute function public.admin_events_immutable();

create function public.log_admin_event(
  _org uuid, _action text, _subject text, _before jsonb, _after jsonb,
  _target uuid default null, _actor uuid default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := coalesce(_actor, auth.uid());
  v_name text;
begin
  -- A missing organization means it is being deleted with everything it owns.
  if not exists (select 1 from public.organizations o where o.id = _org) then
    return;
  end if;
  if v_actor is not null then
    select nullif(btrim(p.display_name), '') into v_name from public.profiles p where p.id = v_actor;
  end if;
  insert into public.admin_events (org_id, actor_id, actor_name, action, subject_label, target_user_id, before, after)
  values (_org, v_actor, v_name, _action, nullif(btrim(coalesce(_subject, '')), ''), _target,
          jsonb_strip_nulls(_before), jsonb_strip_nulls(_after));
end $$;
revoke execute on function public.log_admin_event(uuid, text, text, jsonb, jsonb, uuid, uuid) from public, anon, authenticated, service_role;

create function public.audit_person(_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'name', (select nullif(btrim(p.display_name), '') from public.profiles p where p.id = _user),
    'email', (select u.email::text from auth.users u where u.id = _user)
  )
$$;
revoke execute on function public.audit_person(uuid) from public, anon, authenticated, service_role;

-- ===== Audit triggers =====
create function public.streamhubs_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if not new.is_simulated then
      perform public.log_admin_event(new.org_id, 'streamhub.added', new.name, null,
        jsonb_build_object('name', new.name, 'location', new.location));
    end if;
  elsif tg_op = 'UPDATE' then
    if not old.is_simulated and (new.name is distinct from old.name or new.location is distinct from old.location) then
      perform public.log_admin_event(new.org_id, 'streamhub.updated', new.name,
        jsonb_build_object('name', old.name, 'location', old.location),
        jsonb_build_object('name', new.name, 'location', new.location));
    end if;
  elsif not old.is_simulated then
    perform public.log_admin_event(old.org_id, 'streamhub.removed', old.name,
      jsonb_build_object('name', old.name, 'location', old.location), null);
  end if;
  return null;
end $$;
create trigger streamhubs_audit after insert or update or delete on public.streamhubs
  for each row execute function public.streamhubs_audit();

create function public.inputs_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.custom_name is distinct from old.custom_name then
    perform public.log_admin_event(new.org_id, 'input.renamed',
      coalesce(nullif(btrim(new.display_name), ''), '#' || new.hub_index::text),
      jsonb_build_object('name', old.custom_name), jsonb_build_object('name', new.custom_name));
  end if;
  return null;
end $$;
create trigger inputs_audit after update of custom_name on public.inputs
  for each row execute function public.inputs_audit();

alter table public.outputs add column custom_name text;

create function public.outputs_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.custom_name is distinct from old.custom_name then
    perform public.log_admin_event(new.org_id, 'output.renamed',
      coalesce(nullif(btrim(new.name), ''), new.hub_key),
      jsonb_build_object('name', old.custom_name), jsonb_build_object('name', new.custom_name));
  end if;
  return null;
end $$;
create trigger outputs_audit after update of custom_name on public.outputs
  for each row execute function public.outputs_audit();

create function public.memberships_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := coalesce(new.user_id, old.user_id);
  v_org uuid := coalesce(new.org_id, old.org_id);
  v_who jsonb := public.audit_person(v_user);
begin
  if tg_op = 'INSERT' then
    perform public.log_admin_event(v_org, 'member.joined', v_who ->> 'name', null,
      jsonb_build_object('role', new.role, 'email', v_who ->> 'email'), v_user);
  elsif tg_op = 'UPDATE' then
    if new.role is distinct from old.role then
      perform public.log_admin_event(v_org, 'member.role_changed', v_who ->> 'name',
        jsonb_build_object('role', old.role),
        jsonb_build_object('role', new.role, 'email', v_who ->> 'email'), v_user);
    end if;
  else
    -- Somebody who left the organization commands nothing in it.
    delete from public.input_assignments a where a.org_id = v_org and a.user_id = v_user;
    perform public.log_admin_event(v_org, 'member.removed', v_who ->> 'name',
      jsonb_build_object('role', old.role, 'email', v_who ->> 'email'), null, v_user);
  end if;
  return null;
end $$;
create trigger memberships_audit after insert or update or delete on public.memberships
  for each row execute function public.memberships_audit();

create function public.invitations_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.log_admin_event(new.org_id, 'member.invited', null, null,
      jsonb_build_object('role', new.role, 'email', new.email));
  elsif new.revoked_at is not null and old.revoked_at is null and new.accepted_at is null then
    perform public.log_admin_event(new.org_id, 'invitation.revoked', null,
      jsonb_build_object('role', new.role, 'email', new.email), null);
  end if;
  return null;
end $$;
create trigger invitations_audit after insert or update on public.invitations
  for each row execute function public.invitations_audit();

create function public.input_assignments_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_input uuid := coalesce(new.input_id, old.input_id);
  v_user uuid := coalesce(new.user_id, old.user_id);
  v_org uuid := coalesce(new.org_id, old.org_id);
  v_label text;
  v_who jsonb;
begin
  select coalesce(nullif(btrim(i.custom_name), ''), nullif(btrim(i.display_name), ''), '#' || i.hub_index::text)
    into v_label from public.inputs i where i.id = v_input;
  if not found then
    return null; -- the input itself is being deleted
  end if;
  v_who := public.audit_person(v_user);
  if tg_op = 'INSERT' then
    perform public.log_admin_event(v_org, 'assignment.added', v_label, null,
      jsonb_build_object('user', v_who ->> 'name', 'email', v_who ->> 'email'), v_user);
  else
    perform public.log_admin_event(v_org, 'assignment.removed', v_label,
      jsonb_build_object('user', v_who ->> 'name', 'email', v_who ->> 'email'), null, v_user);
  end if;
  return null;
end $$;
create trigger input_assignments_audit after insert or delete on public.input_assignments
  for each row execute function public.input_assignments_audit();

revoke execute on function public.admin_events_immutable(), public.streamhubs_audit(), public.inputs_audit(),
  public.outputs_audit(), public.memberships_audit(), public.invitations_audit(), public.input_assignments_audit()
  from public, anon, authenticated, service_role;

-- ===== Agent enrollment =====
alter table public.agents add column registered_at timestamptz not null default now();
drop index if exists public.agents_streamhub_id_idx;
create unique index agents_streamhub_id_key on public.agents (streamhub_id);

create table public.agent_enrollments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  streamhub_id uuid not null references public.streamhubs(id) on delete cascade,
  token_hash text not null unique,
  created_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 minutes',
  used_at timestamptz,
  revoked_at timestamptz
);
create index agent_enrollments_org_id_idx on public.agent_enrollments (org_id);
create index agent_enrollments_streamhub_id_idx on public.agent_enrollments (streamhub_id);
revoke all on public.agent_enrollments from public, anon, authenticated, service_role;
grant select on public.agent_enrollments to service_role;
alter table public.agent_enrollments enable row level security;

create function public.issue_agent_enrollment(_hub uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_hub public.streamhubs%rowtype;
  v_token text;
  v_expires timestamptz;
begin
  select * into v_hub from public.streamhubs s where s.id = _hub for update;
  if not found or v_hub.is_simulated then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.agent_enrollments e set revoked_at = now()
    where e.streamhub_id = _hub and e.used_at is null and e.revoked_at is null;
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.agent_enrollments (org_id, streamhub_id, token_hash, created_by)
    values (v_hub.org_id, _hub, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), auth.uid())
    returning expires_at into v_expires;
  perform public.log_admin_event(v_hub.org_id, 'agent.enrollment_created', v_hub.name, null,
    jsonb_build_object('expires_at', v_expires));
  return jsonb_build_object('streamhub_id', _hub, 'token', v_token, 'expires_at', v_expires);
end $$;
revoke execute on function public.issue_agent_enrollment(uuid) from public, anon, authenticated, service_role;

create function public.add_streamhub(_org uuid, _name text, _location text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(coalesce(_name, ''));
  v_location text := nullif(btrim(coalesce(_location, '')), '');
  v_hub uuid;
begin
  if auth.uid() is null or not public.can_manage_org(_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if public.org_suspended(_org) then
    raise exception 'organization_suspended' using errcode = 'P0001';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;
  if char_length(coalesce(v_location, '')) > 120 then
    raise exception 'invalid_location' using errcode = 'P0001';
  end if;
  insert into public.streamhubs (org_id, name, location) values (_org, v_name, v_location) returning id into v_hub;
  return public.issue_agent_enrollment(v_hub);
end $$;

create function public.create_agent_enrollment(_hub uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
begin
  select s.org_id into v_org from public.streamhubs s where s.id = _hub;
  if not found or auth.uid() is null or not public.can_manage_org(v_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if public.org_suspended(v_org) then
    raise exception 'organization_suspended' using errcode = 'P0001';
  end if;
  return public.issue_agent_enrollment(_hub);
end $$;

create function public.streamhub_enrollment(_hub uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select max(e.expires_at)
  from public.agent_enrollments e
  join public.streamhubs s on s.id = e.streamhub_id
  where e.streamhub_id = _hub and e.used_at is null and e.revoked_at is null and e.expires_at > now()
    and public.can_manage_org(s.org_id)
$$;

create function public.update_streamhub(_hub uuid, _name text, _location text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  v_name text := btrim(coalesce(_name, ''));
  v_location text := nullif(btrim(coalesce(_location, '')), '');
begin
  select s.org_id into v_org from public.streamhubs s where s.id = _hub and not s.is_simulated for update;
  if not found or auth.uid() is null or not public.can_manage_org(v_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;
  if char_length(coalesce(v_location, '')) > 120 then
    raise exception 'invalid_location' using errcode = 'P0001';
  end if;
  update public.streamhubs s set name = v_name, location = v_location where s.id = _hub;
end $$;

create function public.remove_streamhub(_hub uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
begin
  select s.org_id into v_org from public.streamhubs s where s.id = _hub and not s.is_simulated for update;
  if not found or auth.uid() is null or not public.can_manage_org(v_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform public.resolve_alert(v_org, 'agent.offline', null, _hub::text);
  delete from public.streamhubs s where s.id = _hub;
end $$;

create function public.revoke_agent(_agent uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_agent public.agents%rowtype;
  v_hub text;
begin
  select * into v_agent from public.agents a where a.id = _agent for update;
  if not found or auth.uid() is null or not public.can_manage_org(v_agent.org_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_agent.revoked_at is not null then
    raise exception 'agent_already_revoked' using errcode = 'P0001';
  end if;
  update public.agents a set revoked_at = now(), status = 'offline' where a.id = _agent;
  update public.agent_enrollments e set revoked_at = now()
    where e.streamhub_id = v_agent.streamhub_id and e.used_at is null and e.revoked_at is null;
  perform public.resolve_alert(v_agent.org_id, 'agent.offline', null, v_agent.streamhub_id::text);
  select s.name into v_hub from public.streamhubs s where s.id = v_agent.streamhub_id;
  perform public.log_admin_event(v_agent.org_id, 'agent.revoked', v_hub,
    jsonb_build_object('version', v_agent.version, 'registered_at', v_agent.registered_at), null);
end $$;

create function public.register_agent(_token text, _version text default null, _ip text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ip text := coalesce(nullif(btrim(coalesce(_ip, '')), ''), 'unknown');
  v_enr public.agent_enrollments%rowtype;
  v_hub text;
  v_token text;
  v_version text := left(nullif(btrim(coalesce(_version, '')), ''), 40);
  v_agent uuid;
begin
  if (select count(*) from public.agent_auth_failures f
      where f.ip = v_ip and f.created_at > now() - interval '1 minute') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  if _token is not null and length(_token) >= 32 then
    select * into v_enr from public.agent_enrollments e
      where e.token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex') for update;
  end if;
  if v_enr.id is null then
    insert into public.agent_auth_failures (ip) values (v_ip);
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;
  if v_enr.used_at is not null then
    return jsonb_build_object('ok', false, 'error', 'token_used');
  end if;
  if v_enr.revoked_at is not null then
    return jsonb_build_object('ok', false, 'error', 'token_revoked');
  end if;
  if v_enr.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'token_expired');
  end if;
  if public.org_suspended(v_enr.org_id) then
    return jsonb_build_object('ok', false, 'error', 'organization_suspended');
  end if;
  select s.name into v_hub from public.streamhubs s
    where s.id = v_enr.streamhub_id and not s.is_simulated for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  -- One Agent per StreamHub: the new one replaces whatever was there.
  delete from public.agents a where a.streamhub_id = v_enr.streamhub_id;
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.agents (org_id, streamhub_id, token_hash, version, status)
    values (v_enr.org_id, v_enr.streamhub_id, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_version, 'offline')
    returning id into v_agent;
  update public.agent_enrollments e set used_at = now() where e.id = v_enr.id;
  perform public.resolve_alert(v_enr.org_id, 'agent.offline', null, v_enr.streamhub_id::text);
  perform public.log_admin_event(v_enr.org_id, 'agent.registered', v_hub, null,
    jsonb_build_object('version', v_version));
  return jsonb_build_object('ok', true, 'token', v_token, 'agent_id', v_agent,
    'streamhub_id', v_enr.streamhub_id, 'org_id', v_enr.org_id);
end $$;

-- ===== Names =====
create function public.rename_input(_input uuid, _name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  v_name text := nullif(btrim(coalesce(_name, '')), '');
begin
  select i.org_id into v_org from public.inputs i where i.id = _input for update;
  if not found or auth.uid() is null or not public.can_manage_org(v_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(coalesce(v_name, '')) > 80 then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;
  update public.inputs i set custom_name = v_name where i.id = _input;
end $$;

create function public.rename_output(_output uuid, _name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  v_name text := nullif(btrim(coalesce(_name, '')), '');
begin
  select o.org_id into v_org from public.outputs o where o.id = _output for update;
  if not found or auth.uid() is null or not public.can_manage_org(v_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(coalesce(v_name, '')) > 80 then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;
  update public.outputs o set custom_name = v_name where o.id = _output;
end $$;

-- ===== Authenticator reset, written by the app's server after the reset =====
create function public.log_member_mfa_reset(_org uuid, _actor uuid, _user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_who jsonb;
begin
  if not exists (select 1 from public.memberships m where m.org_id = _org and m.user_id = _actor and m.role = 'owner')
     or not exists (select 1 from public.memberships m where m.org_id = _org and m.user_id = _user) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_who := public.audit_person(_user);
  perform public.log_admin_event(_org, 'member.mfa_reset', v_who ->> 'name', null,
    jsonb_build_object('email', v_who ->> 'email'), _user, _actor);
end $$;

-- ===== Reading the administration log =====
create function public.list_admin_log(
  _org uuid, _from timestamptz default null, _to timestamptz default null, _user uuid default null,
  _action text default null, _search text default null, _before timestamptz default null,
  _before_id uuid default null, _limit integer default 50
) returns table(id uuid, created_at timestamptz, action text, actor_id uuid, user_name text, user_email text,
  subject_label text, target_user_id uuid, before jsonb, after jsonb)
language sql stable security definer set search_path = '' as $$
  with me as (
    select public.command_read_scope(_org) as scope, public.can_manage_org(_org) as manages,
      nullif(btrim(coalesce(_search, '')), '') as search
  )
  select e.id, e.created_at, e.action, e.actor_id,
    coalesce(e.actor_name, nullif(btrim(p.display_name), '')),
    case when me.manages then u.email::text end,
    e.subject_label, e.target_user_id,
    case when me.manages then e.before else e.before - 'email' end,
    case when me.manages then e.after else e.after - 'email' end
  from public.admin_events e
  cross join me
  left join public.profiles p on p.id = e.actor_id
  left join auth.users u on u.id = e.actor_id
  where e.org_id = _org
    and (me.scope = 'all' or (me.scope = 'own' and e.actor_id = auth.uid()))
    and (_from is null or e.created_at >= _from)
    and (_to is null or e.created_at < _to)
    and (_user is null or e.actor_id = _user)
    and (_action is null or e.action = _action)
    and (me.search is null or position(lower(me.search) in lower(coalesce(e.subject_label, ''))) > 0)
    and (_before is null or e.created_at < _before
         or (e.created_at = _before and _before_id is not null and e.id < _before_id))
  order by e.created_at desc, e.id desc
  limit least(greatest(coalesce(_limit, 50), 1), 1000)
$$;

create function public.list_admin_log_users(_org uuid)
returns table(user_id uuid, user_name text, user_email text)
language sql stable security definer set search_path = '' as $$
  with me as (
    select public.command_read_scope(_org) as scope, public.can_manage_org(_org) as manages
  ), actors as (
    select distinct e.actor_id from public.admin_events e cross join me
    where e.org_id = _org and e.actor_id is not null
      and (me.scope = 'all' or (me.scope = 'own' and e.actor_id = auth.uid()))
  )
  select a.actor_id, nullif(btrim(p.display_name), ''), case when me.manages then u.email::text end
  from actors a cross join me
  left join public.profiles p on p.id = a.actor_id
  left join auth.users u on u.id = a.actor_id
  order by 2 nulls last, 1
$$;

revoke execute on function
  public.add_streamhub(uuid, text, text), public.create_agent_enrollment(uuid), public.streamhub_enrollment(uuid),
  public.update_streamhub(uuid, text, text), public.remove_streamhub(uuid), public.revoke_agent(uuid),
  public.register_agent(text, text, text), public.rename_input(uuid, text), public.rename_output(uuid, text),
  public.log_member_mfa_reset(uuid, uuid, uuid),
  public.list_admin_log(uuid, timestamptz, timestamptz, uuid, text, text, timestamptz, uuid, integer),
  public.list_admin_log_users(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.add_streamhub(uuid, text, text), public.create_agent_enrollment(uuid), public.streamhub_enrollment(uuid),
  public.update_streamhub(uuid, text, text), public.remove_streamhub(uuid), public.revoke_agent(uuid),
  public.rename_input(uuid, text), public.rename_output(uuid, text),
  public.list_admin_log(uuid, timestamptz, timestamptz, uuid, text, text, timestamptz, uuid, integer),
  public.list_admin_log_users(uuid)
  to authenticated;
grant execute on function public.register_agent(text, text, text), public.log_member_mfa_reset(uuid, uuid, uuid) to service_role;

-- ===== Organization deletion now writes the administration log =====
create or replace function public.request_organization_deletion(_org uuid, _name text)
 returns timestamp with time zone
 language plpgsql security definer set search_path to '' as $function$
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
  perform public.log_admin_event(_org, 'org.deletion_requested', v_name, null,
    jsonb_build_object('delete_after', v_after));
  return v_after;
end $function$;

create or replace function public.cancel_organization_deletion(_org uuid)
 returns void
 language plpgsql security definer set search_path to '' as $function$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_after timestamptz;
begin
  if v_uid is null or not public.can_manage_org(_org) or public.my_org_role(_org) is distinct from 'owner' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select o.name, o.delete_after into v_name, v_after
    from public.organizations o where o.id = _org and o.delete_after is not null for update;
  if not found then
    raise exception 'org_not_suspended' using errcode = 'P0001';
  end if;
  update public.organizations o set
    deletion_requested_at = null, deletion_requested_by = null, delete_after = null
  where o.id = _org;
  perform public.log_admin_event(_org, 'org.deletion_cancelled', v_name,
    jsonb_build_object('delete_after', v_after), null);
end $function$;

-- ===== The command snapshot uses the output's custom name =====
create or replace function public.commands_before_insert()
 returns trigger
 language plpgsql security definer set search_path to '' as $function$
declare
  v_output text;
  v_kind public.output_kind;
  v_locked boolean;
  v_output_name text;
  v_output_custom text;
  v_output_key text;
  v_current uuid;
begin
  new.input_label = null;
  new.output_label = null;
  new.streamhub_label = null;
  new.replaced_input_label = null;
  new.late_result = null;
  new.late_at = null;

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
    if new.type not in ('route.sdi', 'route.ip') then
      raise exception 'command_not_available' using errcode = 'P0001';
    end if;
    if new.input_id is null then
      raise exception 'command_wrong_input' using errcode = 'P0001';
    end if;
    v_output := new.params ->> 'output_id';
    select o.kind, o.lockstate, o.name, o.custom_name, o.hub_key, o.input_id
      into v_kind, v_locked, v_output_name, v_output_custom, v_output_key, v_current
    from public.outputs o
    where o.id::text = v_output and o.org_id = new.org_id and o.streamhub_id = new.streamhub_id;
    if not found or 'route.' || v_kind::text <> new.type then
      raise exception 'command_wrong_output' using errcode = 'P0001';
    end if;
    if v_locked then
      raise exception 'command_output_locked' using errcode = 'P0001';
    end if;
    new.output_label = coalesce(nullif(btrim(v_output_custom), ''), nullif(btrim(v_output_name), ''), v_output_key);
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

-- ===== A revoked Agent is not "offline": it was switched off on purpose =====
create or replace function public.run_watchdog()
 returns integer
 language plpgsql security definer set search_path to '' as $function$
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
    where not s.is_simulated and a.last_seen_at is not null and a.revoked_at is null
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

  update public.alerts a set notified_at = null, push_sent_at = null, push_retries = a.push_retries + 1
  where a.resolved_at is null and a.silenced_at is null and a.acknowledged_at is null
    and a.push_retries < 3
    and a.opened_at < now() - interval '30 seconds'
    and not public.org_suspended(a.org_id)
    and (
      a.notified_at is null
      or (a.notified_at < now() - interval '30 seconds'
          and (a.push_sent_at is null
               or (a.push_notified_count = 0 and a.push_recipient_count > 0)))
    );

  delete from public.agent_auth_failures f where f.created_at < now() - interval '1 hour';
  delete from public.agent_events e where e.created_at < now() - interval '30 days';
  return v_count;
end $function$;

select cron.schedule('admin-events-retention-12-months', '24 3 * * *',
  $$delete from public.admin_events where created_at < now() - interval '12 months'$$);