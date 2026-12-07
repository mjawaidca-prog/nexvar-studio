-- ============================================================================
-- Nexvar Studio — release-manifest immutability trigger + apply_agent_draft
-- assertions (migration 0008), run as the database owner (postgres), which
-- bypasses RLS — the trigger is the only thing standing in the way, exactly
-- as it is for the service role. Everything runs in one transaction and
-- ROLLS BACK. A passing run ends with:  STAGE2-SQL-TESTS-2: ALL PASS
-- ============================================================================

begin;

do $$
declare
  v_job    uuid := (select id from public.jobs limit 1);
  v_slug   text;
  v_rev    integer;
  v_err    text;
  v_res    jsonb;
  v_before text;
  v_after  text;
begin
  if v_job is null then raise exception 'SETUP FAIL: no jobs exist'; end if;
  select slug, revision, script_text into v_slug, v_rev, v_before from public.jobs where id = v_job;

  insert into public.release_manifests (job_id, version, manifest, manifest_hash, script_hash, package_hash)
  values (v_job, 1, '{"version":1}'::jsonb, 'trigger-test-hash', 's', 'p');

  -- 1. UPDATE must be refused by the trigger even for the table owner.
  begin
    update public.release_manifests set manifest_hash = 'tampered' where job_id = v_job and manifest_hash = 'trigger-test-hash';
    raise exception 'FAIL T1: manifest UPDATE went through for postgres';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%immutable%' then raise exception 'FAIL T1: wrong refusal: %', v_err; end if;
  end;

  -- 2. DELETE must be refused too.
  begin
    delete from public.release_manifests where job_id = v_job and manifest_hash = 'trigger-test-hash';
    raise exception 'FAIL T2: manifest DELETE went through for postgres';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%immutable%' then raise exception 'FAIL T2: wrong refusal: %', v_err; end if;
  end;

  -- 3. apply_agent_draft happy path: script write + run insert + revision bump.
  v_res := public.apply_agent_draft(
    v_slug, 'Rewritten by the SQL test (rolled back).', 'test summary', v_rev, null,
    '{"agent_id":"sql-test","status":"succeeded","summary":"t","llm_tokens_in":1,"llm_tokens_out":2,"started_at":"2026-12-07T00:00:00Z","finished_at":"2026-12-07T00:01:00Z"}'::jsonb);
  select script_text, revision into v_after, v_rev from public.jobs where id = v_job;
  if v_after <> 'Rewritten by the SQL test (rolled back).' then
    raise exception 'FAIL T3: script not written by apply_agent_draft';
  end if;
  if not exists (select 1 from public.agent_runs where job_id = v_job and agent_id = 'sql-test') then
    raise exception 'FAIL T3b: agent_runs row missing after apply_agent_draft';
  end if;

  -- 4. Stale revision must conflict, not overwrite.
  begin
    perform public.apply_agent_draft(v_slug, 'stale write', 'x', v_rev - 1, null, null);
    raise exception 'FAIL T4: stale-revision write went through';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%revision conflict%' then raise exception 'FAIL T4: wrong refusal: %', v_err; end if;
  end;

  -- 5. A base script hash from before the T3 write must conflict.
  begin
    perform public.apply_agent_draft(
      v_slug, 'stale write 2', 'x', null,
      encode(sha256(convert_to(v_before, 'UTF8')), 'hex'), null);
    raise exception 'FAIL T5: base-hash-conflicting write went through';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%script changed since the draft was generated%' then
      raise exception 'FAIL T5: wrong refusal: %', v_err;
    end if;
  end;

  raise exception 'STAGE2-SQL-TESTS-2: ALL PASS';
end $$;

rollback;
