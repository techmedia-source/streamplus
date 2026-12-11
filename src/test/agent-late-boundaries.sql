-- Run through the database tool. All fixtures roll back at the final P0002 exception.
-- P0001 means a failed assertion; P0002 with the final message means every check passed.
DO $test$
DECLARE
  v_user uuid := gen_random_uuid();
  v_org uuid; v_hub uuid; v_agent uuid; v_cmd uuid; v_late uuid; v_old uuid;
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_answer jsonb; v_row jsonb; v_saved jsonb;
BEGIN
  SET CONSTRAINTS ALL DEFERRED;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub',v_user::text,'role','authenticated','aal','aal2')::text, true);
  v_org := public.create_organization('zz-rollback-late-boundaries');
  v_hub := public.sim_create_hub(v_org, encode(sha256(convert_to(v_token,'UTF8')),'hex'));
  SELECT a.id INTO v_agent FROM public.agents a WHERE a.streamhub_id=v_hub;
  PERFORM set_config('request.headers', jsonb_build_object('x-agent-token',v_token,'x-forwarded-for','198.51.100.250')::text,true);

  INSERT INTO public.commands(org_id,streamhub_id,type,params) VALUES(v_org,v_hub,'record.start','{}') RETURNING id INTO v_cmd;
  PERFORM public.agent_fetch_commands('{}'::jsonb);
  v_answer := public.agent_complete_command(jsonb_build_object('command_id',v_cmd,'status','done','result',jsonb_build_object('hub_status_code',200,'hub_response','{}'::jsonb,'verified',false,'duration_ms',10),'error',null));
  IF v_answer <> '{"ok":true,"late":false}'::jsonb THEN RAISE EXCEPTION 'normal completion failed: %',v_answer; END IF;
  SELECT to_jsonb(l) INTO v_row FROM public.list_command_log(v_org) l WHERE l.id=v_cmd;
  IF v_row->>'phase' IS DISTINCT FROM 'sent_unverifiable' THEN RAISE EXCEPTION 'log did not distinguish unverified recording: %',v_row; END IF;
  IF v_row::text LIKE '%_agent_id%' OR v_row::text LIKE '%'||v_agent::text||'%' THEN RAISE EXCEPTION 'log exposed receiving Agent'; END IF;
  SELECT to_jsonb(l) INTO v_row FROM public.list_command_log(v_org,_phase=>'done') l WHERE l.id=v_cmd;
  IF v_row IS NULL THEN RAISE EXCEPTION 'done filter lost sent recording'; END IF;

  INSERT INTO public.commands(org_id,streamhub_id,type,params) VALUES(v_org,v_hub,'live.start','{}') RETURNING id INTO v_late;
  PERFORM public.agent_fetch_commands('{}'::jsonb);
  PERFORM public.agent_complete_command(jsonb_build_object('command_id',v_late,'status','failed','result',null,'error','hub_timeout'));
  UPDATE public.commands SET expires_at=now()-interval '5 minutes' WHERE id=v_late;
  v_answer := public.agent_complete_command(jsonb_build_object('command_id',v_late,'status','done','result',jsonb_build_object('hub_status_code',200,'hub_response','{}'::jsonb,'verified',true,'duration_ms',45100),'error',null));
  IF v_answer <> '{"ok":true,"late":true}'::jsonb THEN RAISE EXCEPTION 'exact five-minute boundary was refused: %',v_answer; END IF;
  SELECT to_jsonb(c) INTO v_saved FROM public.commands c WHERE id=v_late;
  IF v_saved->>'status' <> 'failed' OR v_saved->>'error' <> 'hub_timeout' OR v_saved->'late_result'->>'status' <> 'done' THEN RAISE EXCEPTION 'late success hid the timeout'; END IF;
  IF v_saved->'result'->>'_agent_id' IS DISTINCT FROM v_agent::text OR v_saved->'late_result'->'result'->>'_agent_id' IS DISTINCT FROM v_agent::text THEN RAISE EXCEPTION 'late result changed delivery receipt'; END IF;
  SELECT to_jsonb(l) INTO v_row FROM public.list_command_log(v_org) l WHERE l.id=v_late;
  IF v_row->>'late_status' IS DISTINCT FROM 'done' OR v_row->>'error' IS DISTINCT FROM 'hub_timeout' THEN RAISE EXCEPTION 'log lost late effect or original timeout'; END IF;
  IF v_row::text LIKE '%_agent_id%' OR v_row::text LIKE '%'||v_agent::text||'%' THEN RAISE EXCEPTION 'late log exposed receiving Agent'; END IF;

  INSERT INTO public.commands(org_id,streamhub_id,type,params) VALUES(v_org,v_hub,'live.start','{}') RETURNING id INTO v_old;
  PERFORM public.agent_fetch_commands('{}'::jsonb);
  PERFORM public.agent_complete_command(jsonb_build_object('command_id',v_old,'status','failed','result',null,'error','hub_timeout'));
  UPDATE public.commands SET expires_at=now()-interval '5 minutes'-interval '1 microsecond' WHERE id=v_old;
  v_answer := public.agent_complete_command(jsonb_build_object('command_id',v_old,'status','done','result',jsonb_build_object('verified',true),'error',null));
  IF v_answer <> '{"ok":false,"error":"command_expired"}'::jsonb THEN RAISE EXCEPTION 'after five-minute boundary was accepted: %',v_answer; END IF;

  RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='PASS: log hides Agent, recording is sent-unverifiable, timeout preserved, exact 5-minute boundary accepted and one microsecond later refused; all fixtures rolled back';
END $test$;
