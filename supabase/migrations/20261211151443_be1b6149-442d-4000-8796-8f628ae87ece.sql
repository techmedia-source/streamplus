DO $migration$
DECLARE v_sql text; v_old text; v_new text;
BEGIN
  SELECT pg_get_functiondef('public.agent_fetch_commands(jsonb)'::regprocedure) INTO v_sql;
  v_old := $old$update public.commands c set status = 'running', started_at = now()$old$;
  v_new := $new$update public.commands c set status = 'running', started_at = now(), result = jsonb_build_object('_agent_id', v_agent::text)$new$;
  IF position(v_old in v_sql) = 0 THEN RAISE EXCEPTION 'agent_fetch_commands definition changed'; END IF;
  EXECUTE replace(v_sql, v_old, v_new);

  SELECT pg_get_functiondef('public.agent_complete_command(jsonb)'::regprocedure) INTO v_sql;
  v_old := $old$    if v_cmd.status = 'running' then$old$;
  v_new := $new$    -- Receipt was recorded at delivery, never inferred from today's Agent.
    if v_cmd.result ? '_agent_id' and (v_cmd.result ->> '_agent_id') is distinct from v_agent::text then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
    if v_cmd.result ? '_agent_id' then
      v_result := coalesce(v_result, '{}'::jsonb) || jsonb_build_object('_agent_id', v_cmd.result ->> '_agent_id');
    end if;
    if v_cmd.status = 'running' then$new$;
  IF position(v_old in v_sql) = 0 THEN RAISE EXCEPTION 'agent_complete_command running branch changed'; END IF;
  v_sql := replace(v_sql, v_old, v_new);
  v_old := $old$if v_cmd.status = 'failed' and v_cmd.error = 'agent_no_result' then$old$;
  v_new := $new$if v_cmd.status = 'failed' and (v_cmd.error = 'agent_no_result' or (v_cmd.error = 'hub_timeout' and v_new = 'done')) then
      if (v_cmd.result ->> '_agent_id') is distinct from v_agent::text then
        return jsonb_build_object('ok', false, 'error', 'forbidden');
      end if;
      if now() > v_cmd.expires_at + interval '5 minutes' then
        return jsonb_build_object('ok', false, 'error', 'command_expired');
      end if;
      if v_cmd.error = 'hub_timeout' and (v_result -> 'verified') is distinct from 'true'::jsonb then
        return jsonb_build_object('ok', false, 'error', 'invalid_payload');
      end if;$new$;
  IF position(v_old in v_sql) = 0 THEN RAISE EXCEPTION 'agent_complete_command late branch changed'; END IF;
  EXECUTE replace(v_sql, v_old, v_new);

  SELECT pg_get_functiondef('public.commands_before_update()'::regprocedure) INTO v_sql;
  v_old := $old$  if old.status = 'failed' and old.error = 'agent_no_result' then$old$;
  v_new := $new$  -- Preserve the delivery receipt across every subsequent write.
  if old.result ? '_agent_id' and (new.result ->> '_agent_id') is distinct from (old.result ->> '_agent_id') then
    raise exception 'command_immutable' using errcode = 'P0001';
  end if;
  if old.status = 'failed' and old.error in ('agent_no_result', 'hub_timeout') then$new$;
  IF position(v_old in v_sql) = 0 THEN RAISE EXCEPTION 'commands_before_update late branch changed'; END IF;
  v_sql := replace(v_sql, v_old, v_new);
  v_old := $old$      if old.late_at is not null then$old$;
  v_new := $new$      if (old.result ->> '_agent_id') is null then
        raise exception 'forbidden' using errcode = 'P0001';
      end if;
      if now() > old.expires_at + interval '5 minutes' then
        raise exception 'command_expired' using errcode = 'P0001';
      end if;
      if old.error = 'hub_timeout' and (new.status <> 'done' or (new.result -> 'verified') is distinct from 'true'::jsonb) then
        raise exception 'invalid_payload' using errcode = 'P0001';
      end if;
      if old.late_at is not null then$new$;
  IF position(v_old in v_sql) = 0 THEN RAISE EXCEPTION 'commands_before_update result branch changed'; END IF;
  EXECUTE replace(v_sql, v_old, v_new);

  SELECT pg_get_functiondef('public.list_command_log(uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,text,timestamp with time zone,uuid,integer,text)'::regprocedure) INTO v_sql;
  v_old := $old$    case when c.status = 'queued' and c.expires_at < now() then 'expired' else c.status::text end,$old$;
  v_new := $new$    case when c.status = 'queued' and c.expires_at < now() then 'expired' when c.status = 'done' and c.result -> 'verified' = 'false'::jsonb then 'sent_unverifiable' else c.status::text end,$new$;
  IF position(v_old in v_sql) = 0 THEN RAISE EXCEPTION 'list_command_log display phase changed'; END IF;
  v_sql := replace(v_sql, v_old, v_new);
  v_old := $old$    c.late_result ->> 'status',$old$;
  v_new := $new$    case when c.late_result ->> 'status' = 'done' and c.late_result -> 'result' -> 'verified' = 'false'::jsonb then 'sent_unverifiable' else c.late_result ->> 'status' end,$new$;
  IF position(v_old in v_sql) = 0 THEN RAISE EXCEPTION 'list_command_log late phase changed'; END IF;
  EXECUTE replace(v_sql, v_old, v_new);
END $migration$;