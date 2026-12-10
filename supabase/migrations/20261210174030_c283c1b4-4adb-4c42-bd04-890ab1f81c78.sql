alter table public.inputs add column preview_updated_at timestamptz;

create function public.can_read_preview(_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org text := split_part(coalesce(_name, ''), '/', 1);
  v_file text := split_part(coalesce(_name, ''), '/', 2);
  v_uuid constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
begin
  -- Only {org_id}/{input_id}.jpg is a preview.
  if v_org !~ ('^' || v_uuid || '$')
     or v_file !~ ('^' || v_uuid || '\.jpg$')
     or split_part(_name, '/', 3) <> '' then
    return false;
  end if;
  return public.has_org_access(v_org::uuid)
    and exists (
      select 1 from public.inputs i
      where i.id = left(v_file, 36)::uuid and i.org_id = v_org::uuid
    );
end $$;

revoke execute on function public.can_read_preview(text) from public, anon;
grant execute on function public.can_read_preview(text) to authenticated, service_role;

create policy "Members read the previews of their organizations"
  on storage.objects for select to authenticated
  using (bucket_id = 'previews' and public.can_read_preview(name));

create function public.sim_touch_previews(_hub uuid, _inputs uuid[])
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform public.sim_assert_hub(_hub);
  update public.inputs i set preview_updated_at = now()
  where i.streamhub_id = _hub and i.id = any(coalesce(_inputs, '{}'::uuid[]));
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke execute on function public.sim_touch_previews(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.sim_touch_previews(uuid, uuid[]) to service_role;