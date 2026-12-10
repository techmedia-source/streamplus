-- ============ Types and shared helpers ============
create type public.org_role as enum ('owner', 'admin', 'regia', 'operatore', 'viewer');

create function public.set_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ============ Tables ============
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organizations_name_length check (char_length(btrim(name)) between 2 and 80)
);

-- Deferrable so database rule checks can run inside a rolled-back transaction without creating accounts.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade deferrable initially immediate,
  display_name text not null default '',
  locale text not null default 'it',
  theme text not null default 'dark',
  last_organization_id uuid references public.organizations (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_locale_valid check (locale in ('it', 'en')),
  constraint profiles_theme_valid check (theme in ('dark', 'light')),
  constraint profiles_display_name_length check (char_length(display_name) <= 80)
);
create index profiles_last_organization_id_idx on public.profiles (last_organization_id);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.org_role not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint memberships_org_user_unique unique (org_id, user_id)
);
create index memberships_user_id_idx on public.memberships (user_id);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  email text not null,
  role public.org_role not null,
  token_hash text not null unique,
  invited_by uuid,
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_by uuid,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint invitations_email_normalized check (email = lower(btrim(email)))
);
create index invitations_org_id_idx on public.invitations (org_id);
create index invitations_org_email_idx on public.invitations (org_id, email);

-- ============ Grants ============
grant select, update (name) on public.organizations to authenticated;
grant all on public.organizations to service_role;

grant select, update (display_name, locale, theme, last_organization_id) on public.profiles to authenticated;
grant all on public.profiles to service_role;

grant select, update (role), delete on public.memberships to authenticated;
grant all on public.memberships to service_role;

-- token_hash is never readable by the app.
grant select (id, org_id, email, role, invited_by, expires_at, accepted_at, revoked_at, created_at)
  on public.invitations to authenticated;
grant all on public.invitations to service_role;

-- ============ Access helpers (security definer: no RLS recursion) ============
create function public.is_org_member(_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships m where m.org_id = _org and m.user_id = auth.uid())
$$;

create function public.my_org_role(_org uuid)
returns public.org_role language sql stable security definer set search_path = public as $$
  select m.role from public.memberships m where m.org_id = _org and m.user_id = auth.uid()
$$;

-- Data access: any member; owner and admin only after the authenticator code (aal2).
create function public.has_org_access(_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = _org and m.user_id = auth.uid()
      and (m.role not in ('owner', 'admin') or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2')
  )
$$;

create function public.can_manage_org(_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = _org and m.user_id = auth.uid()
      and m.role in ('owner', 'admin')
      and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
  )
$$;

-- An owner assigns any role; an admin assigns up to admin; nobody else assigns roles.
create function public.can_assign_role(_actor public.org_role, _target public.org_role)
returns boolean language sql immutable set search_path = public as $$
  select case
    when _actor = 'owner' then true
    when _actor = 'admin' then _target <> 'owner'
    else false
  end
$$;

-- ============ Signup: profile row ============
create function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    insert into public.profiles (id, display_name, locale)
    values (
      new.id,
      left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 80),
      case when new.raw_user_meta_data ->> 'locale' in ('it', 'en')
        then new.raw_user_meta_data ->> 'locale' else 'it' end
    )
    on conflict (id) do nothing;
  exception when others then
    -- Never block a signup: the profile is created again on first use.
    raise warning 'handle_new_user failed for %: %', new.id, sqlerrm;
  end;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============ Profile rules ============
create function public.profiles_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at = now();
  if new.last_organization_id is not null
     and new.last_organization_id is distinct from old.last_organization_id
     and not exists (
       select 1 from public.memberships m
       where m.org_id = new.last_organization_id and m.user_id = new.id
     ) then
    new.last_organization_id = null;
  end if;
  return new;
end $$;

create trigger profiles_before_update before update on public.profiles
  for each row execute function public.profiles_before_update();

create trigger organizations_set_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();

-- ============ Membership rules (hold for every path, the service role included) ============
create function public.enforce_membership_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_actor_role public.org_role;
begin
  if tg_op = 'UPDATE' then
    if new.org_id <> old.org_id or new.user_id <> old.user_id then
      raise exception 'membership_immutable' using errcode = 'P0001';
    end if;
    new.updated_at = now();
    if new.role = old.role then
      return new;
    end if;
  end if;

  -- Serialise changes per organization; a missing row means the organization itself is being deleted.
  perform 1 from public.organizations o where o.id = old.org_id for update;
  if not found then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  if v_actor is not null then
    if v_actor = old.user_id then
      if tg_op = 'UPDATE' then
        raise exception 'cannot_change_own_role' using errcode = '42501';
      end if;
      -- Leaving an organization is allowed, subject to the last-owner rule below.
    else
      select m.role into v_actor_role from public.memberships m
        where m.org_id = old.org_id and m.user_id = v_actor;
      if v_actor_role is null or v_actor_role not in ('owner', 'admin') then
        raise exception 'forbidden' using errcode = '42501';
      end if;
      if v_actor_role = 'admin' and old.role = 'owner' then
        raise exception 'admin_cannot_touch_owner' using errcode = '42501';
      end if;
      if tg_op = 'UPDATE' and not public.can_assign_role(v_actor_role, new.role) then
        raise exception 'role_not_allowed' using errcode = '42501';
      end if;
    end if;
  end if;

  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    if not exists (
      select 1 from public.memberships m
      where m.org_id = old.org_id and m.role = 'owner' and m.id <> old.id
    ) then
      raise exception 'last_owner' using errcode = 'P0001';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; else return new; end if;
end $$;

create trigger memberships_enforce_rules before update or delete on public.memberships
  for each row execute function public.enforce_membership_rules();

-- ============ Row level security ============
alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.invitations enable row level security;

create policy "Members see their organizations" on public.organizations
  for select to authenticated using (public.is_org_member(id));
create policy "Owners and admins rename the organization" on public.organizations
  for update to authenticated using (public.can_manage_org(id)) with check (public.can_manage_org(id));

create policy "Users see their own profile" on public.profiles
  for select to authenticated using (id = auth.uid());
create policy "Users update their own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "Members see memberships of their organizations" on public.memberships
  for select to authenticated using (user_id = auth.uid() or public.has_org_access(org_id));
create policy "Owners and admins change roles" on public.memberships
  for update to authenticated using (public.can_manage_org(org_id)) with check (public.can_manage_org(org_id));
create policy "Owners and admins remove members, members can leave" on public.memberships
  for delete to authenticated using (user_id = auth.uid() or public.can_manage_org(org_id));

create policy "Owners and admins see invitations" on public.invitations
  for select to authenticated using (public.can_manage_org(org_id));

-- ============ Operations ============
-- Signing up without an invitation: create your organization and become its owner.
create function public.create_organization(_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(_name, ''));
  v_org uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
  if exists (select 1 from public.memberships m where m.user_id = v_uid) then
    raise exception 'already_member' using errcode = 'P0001';
  end if;
  insert into public.profiles (id) values (v_uid) on conflict (id) do nothing;
  insert into public.organizations (name, created_by) values (v_name, v_uid) returning id into v_org;
  insert into public.memberships (org_id, user_id, role) values (v_org, v_uid, 'owner');
  update public.profiles set last_organization_id = v_org where id = v_uid;
  return v_org;
end $$;

create function public.create_invitation(_org uuid, _email text, _role public.org_role)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(_email, '')));
  v_token text;
  v_id uuid;
  v_expires timestamptz;
begin
  if v_uid is null or not public.can_manage_org(_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not public.can_assign_role(public.my_org_role(_org), _role) then
    raise exception 'role_not_allowed' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
    raise exception 'invalid_email' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.memberships m join auth.users u on u.id = m.user_id
    where m.org_id = _org and lower(u.email) = v_email
  ) then
    raise exception 'already_member' using errcode = 'P0001';
  end if;

  -- One open invitation per email: a new link replaces the previous one.
  update public.invitations i set revoked_at = now()
    where i.org_id = _org and i.email = v_email and i.accepted_at is null and i.revoked_at is null;

  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.invitations (org_id, email, role, token_hash, invited_by)
    values (_org, v_email, _role, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_uid)
    returning id, expires_at into v_id, v_expires;

  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires);
end $$;

create function public.revoke_invitation(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_inv public.invitations%rowtype;
begin
  select * into v_inv from public.invitations i where i.id = _id for update;
  if not found or auth.uid() is null or not public.can_manage_org(v_inv.org_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not public.can_assign_role(public.my_org_role(v_inv.org_id), v_inv.role) then
    raise exception 'role_not_allowed' using errcode = '42501';
  end if;
  if v_inv.accepted_at is not null then
    raise exception 'invite_used' using errcode = 'P0001';
  end if;
  update public.invitations i set revoked_at = coalesce(i.revoked_at, now()) where i.id = _id;
end $$;

-- What the holder of a link sees before signing in.
create function public.get_invitation(_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_inv public.invitations%rowtype;
  v_org_name text;
begin
  select * into v_inv from public.invitations i
    where i.token_hash = encode(sha256(convert_to(coalesce(_token, ''), 'UTF8')), 'hex');
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  select o.name into v_org_name from public.organizations o where o.id = v_inv.org_id;
  return jsonb_build_object(
    'status', case
      when v_inv.revoked_at is not null then 'revoked'
      when v_inv.accepted_at is not null then 'used'
      when v_inv.expires_at <= now() then 'expired'
      else 'valid' end,
    'organization_name', v_org_name,
    'email', v_inv.email,
    'role', v_inv.role,
    'expires_at', v_inv.expires_at
  );
end $$;

create function public.accept_invitation(_token text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
  v_inv public.invitations%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select lower(u.email), u.email_confirmed_at into v_email, v_confirmed from auth.users u where u.id = v_uid;

  select * into v_inv from public.invitations i
    where i.token_hash = encode(sha256(convert_to(coalesce(_token, ''), 'UTF8')), 'hex')
    for update;
  if not found then
    raise exception 'invite_not_found' using errcode = 'P0001';
  end if;
  if v_inv.revoked_at is not null then
    raise exception 'invite_revoked' using errcode = 'P0001';
  end if;
  if v_inv.accepted_at is not null then
    raise exception 'invite_used' using errcode = 'P0001';
  end if;
  if v_inv.expires_at <= now() then
    raise exception 'invite_expired' using errcode = 'P0001';
  end if;
  if v_email is null or v_email <> v_inv.email then
    raise exception 'invite_email_mismatch' using errcode = '42501';
  end if;
  if v_confirmed is null then
    raise exception 'email_not_confirmed' using errcode = '42501';
  end if;

  insert into public.profiles (id) values (v_uid) on conflict (id) do nothing;
  insert into public.memberships (org_id, user_id, role) values (v_inv.org_id, v_uid, v_inv.role)
    on conflict (org_id, user_id) do nothing;
  update public.invitations i set accepted_at = now(), accepted_by = v_uid where i.id = v_inv.id;
  update public.profiles set last_organization_id = v_inv.org_id where id = v_uid;
  return v_inv.org_id;
end $$;

-- Member list: names for every member; email and authenticator status only for owner and admin.
create function public.list_org_members(_org uuid)
returns table (user_id uuid, display_name text, email text, role public.org_role, joined_at timestamptz, mfa_factors integer)
language sql stable security definer set search_path = public as $$
  select
    m.user_id,
    p.display_name,
    case when public.can_manage_org(_org) then u.email::text end,
    m.role,
    m.created_at,
    case when public.can_manage_org(_org) then (
      select count(*)::integer from auth.mfa_factors f where f.user_id = m.user_id and f.status = 'verified'
    ) end
  from public.memberships m
  join public.profiles p on p.id = m.user_id
  left join auth.users u on u.id = m.user_id
  where m.org_id = _org and public.has_org_access(_org)
  order by m.created_at
$$;

-- Only an owner (with the authenticator code entered) resets another member's authenticator.
create function public.can_reset_member_mfa(_org uuid, _user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and _user <> auth.uid()
    and public.can_manage_org(_org)
    and public.my_org_role(_org) = 'owner'
    and exists (select 1 from public.memberships m where m.org_id = _org and m.user_id = _user)
$$;

-- ============ Function privileges ============
revoke execute on function
  public.set_updated_at(), public.handle_new_user(), public.profiles_before_update(), public.enforce_membership_rules()
  from public, anon, authenticated;

revoke execute on function
  public.is_org_member(uuid), public.my_org_role(uuid), public.has_org_access(uuid), public.can_manage_org(uuid),
  public.can_assign_role(public.org_role, public.org_role), public.create_organization(text),
  public.create_invitation(uuid, text, public.org_role), public.revoke_invitation(uuid),
  public.get_invitation(text), public.accept_invitation(text), public.list_org_members(uuid),
  public.can_reset_member_mfa(uuid, uuid)
  from public, anon;

grant execute on function
  public.is_org_member(uuid), public.my_org_role(uuid), public.has_org_access(uuid), public.can_manage_org(uuid),
  public.can_assign_role(public.org_role, public.org_role), public.create_organization(text),
  public.create_invitation(uuid, text, public.org_role), public.revoke_invitation(uuid),
  public.get_invitation(text), public.accept_invitation(text), public.list_org_members(uuid),
  public.can_reset_member_mfa(uuid, uuid)
  to authenticated, service_role;

-- The invitation page is opened before signing in.
grant execute on function public.get_invitation(text) to anon;