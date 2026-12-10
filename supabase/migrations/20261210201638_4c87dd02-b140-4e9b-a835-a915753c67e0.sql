create extension if not exists pg_cron with schema pg_catalog;

-- 1. Deleting an input or a StreamHub keeps its commands.
alter table public.commands
  drop constraint commands_input_id_fkey,
  drop constraint commands_streamhub_id_fkey;
alter table public.commands alter column streamhub_id drop not null;
alter table public.commands
  add constraint commands_input_id_fkey foreign key (input_id)
    references public.inputs(id) on delete set null,
  add constraint commands_streamhub_id_fkey foreign key (streamhub_id)
    references public.streamhubs(id) on delete set null;

-- 2. Snapshot of the names at the time the command was sent.
alter table public.commands
  add column input_label text,
  add column output_label text,
  add column streamhub_label text,
  add column replaced_input_label text;

create index if not exists commands_created_idx on public.commands (created_at);

-- The retention job is the only deletion: no role of the app or of the Agent deletes commands.
revoke delete, truncate on public.commands from anon, authenticated, service_role;

create or replace function public.commands_before_insert()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_output text;
  v_kind public.output_kind;
  v_locked boolean;
  v_output_name text;
  v_output_key text;
  v_current uuid;
begin
  -- The snapshot is written here only: a value sent by the client is discarded.
  new.input_label = null;
  new.output_label = null;
  new.streamhub_label = null;
  new.replaced_input_label = null;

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
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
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
  return new;
end $function$;

-- 3. The log reads the snapshot. "expired" only while still queued after the expiry.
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
  _limit integer default 50
)
 returns table(
   id uuid, created_at timestamptz, type text, params jsonb, phase text, error text,
   duration_ms integer, requested_by uuid, user_name text, user_email text, input_id uuid,
   input_label text, output_label text, replaced_input_label text, streamhub_label text
 )
 language sql
 stable security definer
 set search_path to ''
as $function$
  with me as (
    select public.command_read_scope(_org) as scope, public.can_manage_org(_org) as manages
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
    c.streamhub_label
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
      _before is null
      or c.created_at < _before
      or (c.created_at = _before and _before_id is not null and c.id < _before_id)
    )
  order by c.created_at desc, c.id desc
  limit least(greatest(coalesce(_limit, 50), 1), 1000)
$function$;

revoke execute on function public.list_command_log(uuid, timestamptz, timestamptz, uuid, uuid, text, text, timestamptz, uuid, integer) from public, anon;
grant execute on function public.list_command_log(uuid, timestamptz, timestamptz, uuid, uuid, text, text, timestamptz, uuid, integer) to authenticated, service_role;