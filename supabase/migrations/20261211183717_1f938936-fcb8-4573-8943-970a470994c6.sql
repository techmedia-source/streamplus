create function public.stamp_position() returns trigger language plpgsql set search_path = '' as $$ begin new.updated_at := now(); return new; end $$;
revoke all on function public.stamp_position() from public, anon, authenticated;
create trigger input_positions_stamp before insert or update of lat, lon on public.input_positions for each row execute function public.stamp_position();
alter policy "Positions by role, never older than 10 minutes" on public.input_positions using (updated_at >= now() - interval '10 minutes' and public.can_see_position(org_id, input_id));