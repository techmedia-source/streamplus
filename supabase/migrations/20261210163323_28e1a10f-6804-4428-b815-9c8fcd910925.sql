create type public.input_quality as enum ('good', 'warn', 'bad');
create type public.output_kind as enum ('sdi', 'ndi', 'ip');
create type public.command_status as enum ('queued', 'running', 'done', 'failed', 'expired', 'rejected');

-- Owner, admin and regia direct the organization: any command, and input assignments.
create or replace function public.can_direct_org(_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_org_access(_org)
    and public.my_org_role(_org) in ('owner', 'admin', 'regia')
$$;
revoke execute on function public.can_direct_org(uuid) from public, anon;
grant execute on function public.can_direct_org(uuid) to authenticated, service_role;

-- streamhubs ---------------------------------------------------------------
create table public.streamhubs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  location text,
  api_version text,
  firmware_version text,
  capabilities jsonb not null default '{}'::jsonb,
  status text not null default 'offline'
);
create index streamhubs_org_id_idx on public.streamhubs (org_id);
grant select on public.streamhubs to authenticated;
grant all on public.streamhubs to service_role;
alter table public.streamhubs enable row level security;
create policy "Members see the streamhubs of their organizations" on public.streamhubs
  for select to authenticated using (public.has_org_access(org_id));

-- agents -------------------------------------------------------------------
create table public.agents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  streamhub_id uuid not null references public.streamhubs(id) on delete cascade,
  token_hash text not null,
  version text,
  last_seen_at timestamptz,
  status text not null default 'offline'
);
create index agents_org_id_idx on public.agents (org_id);
create index agents_streamhub_id_idx on public.agents (streamhub_id);
-- token_hash is never readable from the app.
grant select (id, org_id, streamhub_id, version, last_seen_at, status) on public.agents to authenticated;
grant all on public.agents to service_role;
alter table public.agents enable row level security;
create policy "Members see the agents of their organizations" on public.agents
  for select to authenticated using (public.has_org_access(org_id));

-- inputs -------------------------------------------------------------------
create table public.inputs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  streamhub_id uuid not null references public.streamhubs(id) on delete cascade,
  hub_index integer not null,
  uid text,
  hardware_id text,
  display_name text,
  custom_name text,
  channel_status integer not null default 0,
  connection_status integer not null default 0,
  recorder_status integer not null default 0,
  product text,
  firmware text,
  lat double precision,
  lon double precision,
  message text,
  mission_id text,
  quality public.input_quality,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique (streamhub_id, hub_index)
);
create index inputs_org_id_idx on public.inputs (org_id);
grant select on public.inputs to authenticated;
grant all on public.inputs to service_role;
alter table public.inputs enable row level security;
create policy "Members see the inputs of their organizations" on public.inputs
  for select to authenticated using (public.has_org_access(org_id));

-- outputs ------------------------------------------------------------------
create table public.outputs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  streamhub_id uuid not null references public.streamhubs(id) on delete cascade,
  kind public.output_kind not null,
  hub_key text not null,
  name text,
  status integer not null default 0,
  input_id uuid references public.inputs(id) on delete set null,
  lockstate boolean not null default false,
  mode text,
  message text,
  updated_at timestamptz not null default now(),
  unique (streamhub_id, kind, hub_key)
);
create index outputs_org_id_idx on public.outputs (org_id);
create index outputs_input_id_idx on public.outputs (input_id);
grant select on public.outputs to authenticated;
grant all on public.outputs to service_role;
alter table public.outputs enable row level security;
create policy "Members see the outputs of their organizations" on public.outputs
  for select to authenticated using (public.has_org_access(org_id));

-- link_samples -------------------------------------------------------------
create table public.link_samples (
  input_id uuid not null references public.inputs(id) on delete cascade,
  ts timestamptz not null default now(),
  link_name text not null,
  rx_kbps integer,
  rtt_ms integer,
  loss_pct numeric(5,2)
);
create index link_samples_input_id_ts_idx on public.link_samples (input_id, ts);
grant select on public.link_samples to authenticated;
grant all on public.link_samples to service_role;
alter table public.link_samples enable row level security;
create policy "Members see the link samples of their organizations" on public.link_samples
  for select to authenticated using (
    exists (select 1 from public.inputs i where i.id = input_id and public.has_org_access(i.org_id))
  );

-- input_assignments --------------------------------------------------------
create table public.input_assignments (
  org_id uuid not null references public.organizations(id) on delete cascade,
  input_id uuid not null references public.inputs(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (input_id, user_id)
);
create index input_assignments_org_id_idx on public.input_assignments (org_id);
create index input_assignments_user_id_idx on public.input_assignments (user_id);
grant select, insert, delete on public.input_assignments to authenticated;
grant all on public.input_assignments to service_role;
alter table public.input_assignments enable row level security;
create policy "Members see the assignments of their organizations" on public.input_assignments
  for select to authenticated using (public.has_org_access(org_id));
create policy "Owner, admin and regia assign inputs" on public.input_assignments
  for insert to authenticated with check (
    public.can_direct_org(org_id)
    and exists (select 1 from public.inputs i where i.id = input_id and i.org_id = input_assignments.org_id)
    and exists (select 1 from public.memberships m where m.org_id = input_assignments.org_id and m.user_id = input_assignments.user_id)
  );
create policy "Owner, admin and regia remove assignments" on public.input_assignments
  for delete to authenticated using (public.can_direct_org(org_id));

-- watch_sessions -----------------------------------------------------------
create table public.watch_sessions (
  user_id uuid not null references public.profiles(id) on delete cascade,
  input_id uuid not null references public.inputs(id) on delete cascade,
  expires_at timestamptz not null default (now() + interval '30 seconds'),
  primary key (user_id, input_id)
);
create index watch_sessions_input_id_idx on public.watch_sessions (input_id);
grant select, insert, update, delete on public.watch_sessions to authenticated;
grant all on public.watch_sessions to service_role;
alter table public.watch_sessions enable row level security;
create policy "Users see their own watch sessions" on public.watch_sessions
  for select to authenticated using (user_id = auth.uid());
create policy "Users open watch sessions on inputs they can see" on public.watch_sessions
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (select 1 from public.inputs i where i.id = input_id and public.has_org_access(i.org_id))
  );
create policy "Users renew their own watch sessions" on public.watch_sessions
  for update to authenticated using (user_id = auth.uid()) with check (
    user_id = auth.uid()
    and exists (select 1 from public.inputs i where i.id = input_id and public.has_org_access(i.org_id))
  );
create policy "Users close their own watch sessions" on public.watch_sessions
  for delete to authenticated using (user_id = auth.uid());

-- Who may send which command ----------------------------------------------
create or replace function public.can_command(_user_id uuid, _input_id uuid, _type text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid;
  v_role public.org_role;
begin
  if _user_id is null or _input_id is null or _type is null then
    return false;
  end if;
  select i.org_id into v_org from public.inputs i where i.id = _input_id;
  if v_org is null then
    return false;
  end if;
  -- A signed-in caller asks about themselves, or about a member of an organization they can see.
  if auth.uid() is not null and _user_id <> auth.uid() and not public.has_org_access(v_org) then
    return false;
  end if;
  select m.role into v_role from public.memberships m where m.org_id = v_org and m.user_id = _user_id;
  if v_role in ('owner', 'admin', 'regia') then
    return true;
  end if;
  if v_role = 'operatore' then
    return (
        _type in ('live.start', 'live.stop', 'live.set_latency', 'live.set_bitrate')
        or starts_with(_type, 'record.')
        or starts_with(_type, 'mojo.')
      )
      and exists (
        select 1 from public.input_assignments a where a.input_id = _input_id and a.user_id = _user_id
      );
  end if;
  return false;
end $$;
revoke execute on function public.can_command(uuid, uuid, text) from public, anon;
grant execute on function public.can_command(uuid, uuid, text) to authenticated, service_role;

-- commands -----------------------------------------------------------------
create table public.commands (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  streamhub_id uuid not null references public.streamhubs(id) on delete cascade,
  input_id uuid references public.inputs(id) on delete cascade,
  type text not null,
  params jsonb not null default '{}'::jsonb,
  requested_by uuid,
  status public.command_status not null default 'queued',
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '15 seconds'),
  started_at timestamptz,
  finished_at timestamptz
);
create index commands_org_id_idx on public.commands (org_id);
create index commands_streamhub_queue_idx on public.commands (streamhub_id, status, created_at);
create index commands_input_id_idx on public.commands (input_id);
grant select, insert on public.commands to authenticated;
grant all on public.commands to service_role;
alter table public.commands enable row level security;
create policy "Members see the commands of their organizations" on public.commands
  for select to authenticated using (public.has_org_access(org_id));
create policy "Members send the commands their role allows" on public.commands
  for insert to authenticated with check (
    public.has_org_access(org_id)
    and case
      when input_id is not null then public.can_command(auth.uid(), input_id, type)
      else public.can_direct_org(org_id)
    end
  );

create or replace function public.commands_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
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
end $$;

create or replace function public.commands_before_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.type is distinct from old.type
     or new.params is distinct from old.params
     or new.requested_by is distinct from old.requested_by then
    raise exception 'command_immutable' using errcode = 'P0001';
  end if;
  return new;
end $$;

revoke execute on function public.commands_before_insert() from public, anon, authenticated;
revoke execute on function public.commands_before_update() from public, anon, authenticated;

create trigger commands_before_insert before insert on public.commands
  for each row execute function public.commands_before_insert();
create trigger commands_before_update before update on public.commands
  for each row execute function public.commands_before_update();

-- Realtime -----------------------------------------------------------------
alter publication supabase_realtime add table public.inputs;
alter publication supabase_realtime add table public.outputs;
alter publication supabase_realtime add table public.commands;
alter publication supabase_realtime add table public.agents;