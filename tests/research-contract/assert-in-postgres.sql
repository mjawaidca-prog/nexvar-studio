-- ============================================================================
-- Nexvar Studio — Research Desk + Prompt Library assertions (migration 0009)
--
-- Exercises the worker contract and owner RPCs against the LIVE project in
-- one transaction that ROLLS BACK — production data is never changed.
-- Part 1 impersonates the owner (RLS + invoker RPCs); part 2 runs as the
-- SQL session's postgres role, which the worker RPCs accept as the
-- service-role path (same convention as apply_agent_draft, migration 0008).
-- A passing run ends with the error:  RESEARCH-SQL-TESTS: ALL PASS
-- (the final RAISE is deliberate: verdict + rollback guarantee).
-- ============================================================================

begin;
select set_config('test.owner_id',
                  (select id::text from public.profiles where display_name = 'Muhammad Jawaid'),
                  true);
set local role authenticated;

do $$
declare
  v_owner   uuid := current_setting('test.owner_id')::uuid;
  v_stranger uuid := gen_random_uuid();
  v_channel uuid;
  v_cfg     uuid;
  v_cfg_off uuid;
  v_ref     uuid;
  v_run     jsonb;
  v_run2    jsonb;
  v_job     jsonb;
  v_tpl     jsonb;
  v_err     text;
  v_n       int;
  v_status  text;
begin
  if v_owner is null then raise exception 'SETUP FAIL: owner profile not found'; end if;
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);

  select id into v_channel from public.channels where slug = 'agentic-ai';

  -- Setup: an enabled config, a disabled config, one pending reference.
  insert into public.research_configs (owner_id, channel_id, area, audience, max_ideas)
  values (v_owner, v_channel, 'TEST 0009 area', 'test audience', 2)
  returning id into v_cfg;
  insert into public.research_configs (owner_id, channel_id, area, enabled)
  values (v_owner, v_channel, 'TEST 0009 disabled area', false)
  returning id into v_cfg_off;
  insert into public.research_references (owner_id, config_id, source_url, platform, title, transcript_text, transcript_provenance)
  values (v_owner, v_cfg, 'https://www.youtube.com/watch?v=test0009', 'youtube', 'TEST reference', 'A supplied transcript.', 'owner_supplied')
  returning id into v_ref;

  -- 1. request_run creates a queued run; a retry with the same request_id
  --    returns the SAME run (deduplicated).
  v_run := public.request_run(v_cfg, 'test-0009-req-1', 'manual');
  if v_run ->> 'state' <> 'queued' or (v_run ->> 'deduplicated')::boolean then
    raise exception 'FAIL 1: first request_run wrong: %', v_run;
  end if;
  v_run2 := public.request_run(v_cfg, 'test-0009-req-1', 'manual');
  if v_run2 ->> 'run_id' <> v_run ->> 'run_id' or not (v_run2 ->> 'deduplicated')::boolean then
    raise exception 'FAIL 1b: request_run did not deduplicate: % vs %', v_run, v_run2;
  end if;
  perform set_config('test.run_id', v_run ->> 'run_id', true);

  -- 2. A scheduled request is refused while the schedule is disabled.
  begin
    perform public.request_run(v_cfg, 'test-0009-req-sched', 'scheduled');
    raise exception 'FAIL 2: scheduled run accepted while schedule disabled';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%schedule is not enabled%' then raise exception 'FAIL 2: wrong refusal: %', v_err; end if;
  end;

  -- 3. A run on a disabled config is refused.
  begin
    perform public.request_run(v_cfg_off, 'test-0009-req-2', 'manual');
    raise exception 'FAIL 3: run accepted on disabled config';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%is disabled%' then raise exception 'FAIL 3: wrong refusal: %', v_err; end if;
  end;

  -- 4. The worker RPCs are NOT callable by the authenticated end user.
  begin
    perform public.claim_run((v_run ->> 'run_id')::uuid, 'test-worker', 900);
    raise exception 'FAIL 4: claim_run callable by authenticated user';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%permission denied%' and v_err not like '%service role only%' then
      raise exception 'FAIL 4: wrong refusal: %', v_err;
    end if;
  end;

  -- 5. Prompt library: create → v1 + version row; edit → v2; history kept.
  v_tpl := public.save_prompt_template(null, 'TEST prompt', 'Testing', 'purpose', 'body v1',
                                       '[{"name":"topic","description":"The topic","required":true}]'::jsonb,
                                       array['test'], true);
  if (v_tpl ->> 'version')::int <> 1 then raise exception 'FAIL 5: first save not v1: %', v_tpl; end if;
  v_tpl := public.save_prompt_template((v_tpl ->> 'template_id')::uuid, 'TEST prompt', 'Testing', 'purpose', 'body v2',
                                       '[]'::jsonb, array['test'], true);
  if (v_tpl ->> 'version')::int <> 2 then raise exception 'FAIL 5b: second save not v2: %', v_tpl; end if;
  select count(*) into v_n from public.prompt_template_versions
   where template_id = (v_tpl ->> 'template_id')::uuid;
  if v_n <> 2 then raise exception 'FAIL 5c: version history has % rows, expected 2', v_n; end if;
  perform set_config('test.template_id', v_tpl ->> 'template_id', true);

  -- 6. Stranger (valid login, no profile): sees nothing, cannot write as
  --    the owner, cannot save a prompt.
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_stranger, 'role', 'authenticated')::text, true);
  select count(*) into v_n from public.research_configs;
  if v_n <> 0 then raise exception 'FAIL 6: stranger can see % research configs', v_n; end if;
  select count(*) into v_n from public.research_ideas;
  if v_n <> 0 then raise exception 'FAIL 6b: stranger can see % research ideas', v_n; end if;
  begin
    insert into public.research_configs (owner_id, area) values (v_owner, 'stranger forgery');
    raise exception 'FAIL 6c: stranger inserted a config as the owner';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%row-level security%' and v_err not like '%violates row-level%' then
      raise exception 'FAIL 6c: wrong refusal: %', v_err;
    end if;
  end;
  begin
    perform public.save_prompt_template(null, 'stranger prompt', 'X', '', 'body', '[]'::jsonb, '{}', false);
    raise exception 'FAIL 6d: stranger saved a prompt template';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%violates%' and v_err not like '%row-level security%' then
      raise exception 'FAIL 6d: wrong refusal: %', v_err;
    end if;
  end;

  -- Back to the owner for the job-creation checks (needs an idea first —
  -- created in part 2 by the worker; the remaining owner checks run in
  -- part 3 below).
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
end $$;

-- ---------------------------------------------------------------------------
-- Part 2: worker path (postgres role = service-role path).
-- ---------------------------------------------------------------------------
reset role;

do $$
declare
  v_run_id  uuid := current_setting('test.run_id')::uuid;
  v_owner   uuid := current_setting('test.owner_id')::uuid;
  v_claim   jsonb;
  v_claim2  jsonb;
  v_attempt uuid;
  v_submit  jsonb;
  v_result  jsonb;
  v_err     text;
  v_n       int;
  v_ref     uuid;
begin
  -- 7. Claim succeeds and returns the pending reference as the work list.
  v_claim := public.claim_run(v_run_id, 'test-worker', 900);
  if not (v_claim ->> 'claimed')::boolean then
    raise exception 'FAIL 7: claim refused: %', v_claim;
  end if;
  if jsonb_array_length(v_claim -> 'references') <> 1 then
    raise exception 'FAIL 7b: work list should hold 1 reference: %', v_claim -> 'references';
  end if;
  v_attempt := (v_claim ->> 'attempt_id')::uuid;
  v_ref := (v_claim -> 'references' -> 0 ->> 'id')::uuid;
  perform set_config('test.attempt_id', v_attempt::text, true);
  perform set_config('test.ref_id', v_ref::text, true);

  -- 8. A second claim while the lease is live is refused.
  v_claim2 := public.claim_run(v_run_id, 'other-worker', 900);
  if (v_claim2 ->> 'claimed')::boolean then
    raise exception 'FAIL 8: second claim succeeded during a live lease';
  end if;

  -- 9. Submit with the WRONG attempt is refused.
  begin
    perform public.submit_run_result(v_run_id, gen_random_uuid(), '{"analyses":[],"ideas":[]}'::jsonb);
    raise exception 'FAIL 9: submit accepted a wrong attempt';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%attempt does not match%' then raise exception 'FAIL 9: wrong refusal: %', v_err; end if;
  end;

  -- 10. Submit the real result: one analysis + ideas over the cap (3
  --     offered, config max_ideas = 2 → exactly 2 land).
  v_result := jsonb_build_object(
    'worker_version', 'test-worker-1',
    'sources_processed', 1,
    'analyses', jsonb_build_array(jsonb_build_object(
      'reference_id', v_ref, 'status', 'completed', 'input_coverage', 'full_transcript',
      'summary', 'A test analysis.', 'provider', 'test', 'model', 'test-model',
      'prompt_version', 'research-v1', 'stub', true, 'confidence', 'low')),
    'ideas', jsonb_build_array(
      jsonb_build_object('reference_id', v_ref, 'title', 'TEST idea one', 'format', 'short'),
      jsonb_build_object('reference_id', v_ref, 'title', 'TEST idea two', 'format', 'lesson'),
      jsonb_build_object('reference_id', v_ref, 'title', 'TEST idea three (over cap)', 'format', 'lesson')));
  v_submit := public.submit_run_result(v_run_id, v_attempt, v_result);
  if v_submit ->> 'state' <> 'completed' or (v_submit ->> 'ideas_produced')::int <> 2 then
    raise exception 'FAIL 10: submit wrong: %', v_submit;
  end if;
  select count(*) into v_n from public.research_ideas where run_id = v_run_id;
  if v_n <> 2 then raise exception 'FAIL 10b: % ideas in DB, expected 2 (cap)', v_n; end if;
  select status into v_err from public.research_references where id = v_ref;
  if v_err <> 'analyzed' then raise exception 'FAIL 10c: reference status %, expected analyzed', v_err; end if;

  -- 11. Retry of the same submit is idempotent.
  v_submit := public.submit_run_result(v_run_id, v_attempt, v_result);
  if not (v_submit ->> 'already_submitted')::boolean then
    raise exception 'FAIL 11: retry not recognised as already submitted: %', v_submit;
  end if;
  select count(*) into v_n from public.research_ideas where run_id = v_run_id;
  if v_n <> 2 then raise exception 'FAIL 11b: retry duplicated ideas (% rows)', v_n; end if;

  -- 12. mark_run_failed after a successful submit is refused (state stands).
  v_submit := public.mark_run_failed(v_run_id, v_attempt, 'late failure');
  if (v_submit ->> 'marked_failed')::boolean then
    raise exception 'FAIL 12: failed-mark overwrote a submitted run';
  end if;

  -- 13. The worker path created NO approvals and touched NO job.
  select count(*) into v_n from public.approvals a
   where a.decided_at > now() - interval '1 hour'
     and a.job_id in (select id from public.jobs where source_idea_id is not null);
  if v_n <> 0 then raise exception 'FAIL 13: worker path produced approvals'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- Part 3: owner creates a job from an idea (invoker path).
-- ---------------------------------------------------------------------------
set local role authenticated;

do $$
declare
  v_owner  uuid := current_setting('test.owner_id')::uuid;
  v_run_id uuid := current_setting('test.run_id')::uuid;
  v_idea   uuid;
  v_idea2  uuid;
  v_job    jsonb;
  v_job2   jsonb;
  v_err    text;
  v_status public.job_status;
  v_src    uuid;
  v_n      int;
begin
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  select id into v_idea from public.research_ideas where run_id = v_run_id order by created_at limit 1;

  -- 14. Create job: lands QUEUED, provenance linked both ways, no approval.
  v_job := public.create_job_from_idea(v_idea, 'test-0009-jobreq-1');
  select status, source_idea_id into v_status, v_src from public.jobs where id = (v_job ->> 'job_id')::uuid;
  if v_status <> 'queued' then raise exception 'FAIL 14: job status %, expected queued', v_status; end if;
  if v_src <> v_idea then raise exception 'FAIL 14b: job.source_idea_id does not point back at the idea'; end if;
  select created_job_id into v_src from public.research_ideas where id = v_idea;
  if v_src <> (v_job ->> 'job_id')::uuid then raise exception 'FAIL 14c: idea.created_job_id not set'; end if;
  select count(*) into v_n from public.approvals where job_id = (v_job ->> 'job_id')::uuid;
  if v_n <> 0 then raise exception 'FAIL 14d: job creation produced an approval'; end if;

  -- 15. Retry returns the same job — one job per idea.
  v_job2 := public.create_job_from_idea(v_idea, 'test-0009-jobreq-1-retry');
  if v_job2 ->> 'job_id' <> v_job ->> 'job_id' or not (v_job2 ->> 'deduplicated')::boolean then
    raise exception 'FAIL 15: second create_job made a new job: % vs %', v_job, v_job2;
  end if;

  -- 16. A dismissed idea cannot become a job.
  select id into v_idea2 from public.research_ideas where run_id = v_run_id and id <> v_idea limit 1;
  update public.research_ideas set status = 'dismissed' where id = v_idea2;
  begin
    perform public.create_job_from_idea(v_idea2, 'test-0009-jobreq-2');
    raise exception 'FAIL 16: dismissed idea became a job';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%dismissed idea cannot become a job%' then raise exception 'FAIL 16: wrong refusal: %', v_err; end if;
  end;

  raise exception 'RESEARCH-SQL-TESTS: ALL PASS';
end $$;

rollback;
