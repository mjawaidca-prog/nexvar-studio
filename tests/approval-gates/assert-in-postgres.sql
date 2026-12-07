-- ============================================================================
-- Nexvar Studio — approval-gate assertions (migration 0008)
--
-- Runs the record_decision / release-manifest rules against a scratch job
-- owned by the real owner profile, impersonating that owner over RLS, and
-- ROLLS EVERYTHING BACK — production data is never changed. A passing run
-- ends with the error:  STAGE2-SQL-TESTS: ALL PASS
-- (the final RAISE is deliberate: it is both the verdict and the rollback
-- guarantee for everything the DO block did after BEGIN).
--
-- Run through the Management API query endpoint (supa.py query) or psql.
-- ============================================================================

begin;
-- Capture the owner id BEFORE switching roles: under `authenticated`, RLS
-- hides every profile except the caller's own, and claims are not set yet.
select set_config('test.owner_id',
                  (select id::text from public.profiles where display_name = 'Muhammad Jawaid'),
                  true);
set local role authenticated;

do $$
declare
  v_owner   uuid := current_setting('test.owner_id')::uuid;
  v_channel uuid;
  v_job     uuid;
  v_fact    uuid;
  v_res     jsonb;
  v_err     text;
  v_status  public.job_status;
  v_rev     integer;
begin
  if v_owner is null then raise exception 'SETUP FAIL: owner profile not found'; end if;
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);

  insert into public.channels (owner_id, slug, name)
  values (v_owner, 'test-0008-channel', 'TEST 0008 (rolled back)')
  returning id into v_channel;

  insert into public.jobs (channel_id, kind, title, status, script_text, slug)
  values (v_channel, 'lesson', 'TEST 0008 job', 'script_review', 'A real script body.', 'test-0008-job')
  returning id into v_job;

  insert into public.facts (channel_id, fact_key, statement, value, source_url, source_excerpt, retrieved_on)
  values (v_channel, 'test-0008-fact', 'Test fact statement', '42', 'https://example.com/source', 'excerpt', current_date)
  returning id into v_fact;

  -- 1. Tap 1 with NO linked facts must be refused.
  begin
    perform public.record_decision('test-0008-job', 'script', 'approved', '');
    raise exception 'FAIL 1: Tap 1 succeeded without linked facts';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%no facts linked%' then raise exception 'FAIL 1: wrong refusal: %', v_err; end if;
  end;

  -- Link the fact; Tap 1 must now succeed and bump the revision.
  insert into public.job_facts (job_id, fact_id) values (v_job, v_fact);
  v_res := public.record_decision('test-0008-job', 'script', 'approved', '');
  select status, revision into v_status, v_rev from public.jobs where id = v_job;
  if v_status <> 'script_approved' or v_rev <> 2 then
    raise exception 'FAIL 2: after Tap 1 status=% revision=% (expected script_approved/2)', v_status, v_rev;
  end if;

  -- Move to package review directly (operator data fix in this scratch txn).
  update public.jobs set status = 'package_review' where id = v_job;

  -- 2. Tap 2 with NO package must be refused.
  begin
    perform public.record_decision('test-0008-job', 'package', 'approved', '');
    raise exception 'FAIL 3: Tap 2 succeeded without a package';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%no package%' then raise exception 'FAIL 3: wrong refusal: %', v_err; end if;
  end;

  -- 3. Tap 2 with captions missing must be refused.
  update public.jobs set package = '{"title":"T","description":"D","captionsStatus":"missing","durationLabel":"0:40","creditCost":0,"creditBreakdown":"","coverCard":""}'::jsonb where id = v_job;
  begin
    perform public.record_decision('test-0008-job', 'package', 'approved', '');
    raise exception 'FAIL 4: Tap 2 succeeded with captions missing';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%captions are missing%' then raise exception 'FAIL 4: wrong refusal: %', v_err; end if;
  end;

  -- 4. Captions ready but NO release manifest must be refused.
  update public.jobs set package = '{"title":"T","description":"D","captionsStatus":"ready","durationLabel":"0:40","creditCost":0,"creditBreakdown":"","coverCard":""}'::jsonb where id = v_job;
  begin
    perform public.record_decision('test-0008-job', 'package', 'approved', '');
    raise exception 'FAIL 5: Tap 2 succeeded without a release manifest';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%no current release manifest%' then raise exception 'FAIL 5: wrong refusal: %', v_err; end if;
  end;

  -- 5. With a bound manifest, Tap 2 succeeds.
  insert into public.release_manifests (job_id, version, manifest, manifest_hash, script_hash, package_hash, created_by)
  select v_job, 1, '{"version":1}'::jsonb, 'test-manifest-hash',
         public.content_hash('script', j), public.content_hash('package', j), v_owner
    from public.jobs j where j.id = v_job;
  v_res := public.record_decision('test-0008-job', 'package', 'approved', '');
  select status into v_status from public.jobs where id = v_job;
  if v_status <> 'package_approved' then
    raise exception 'FAIL 6: after Tap 2 status=% (expected package_approved)', v_status;
  end if;

  -- 6. Manifests cannot be altered by an end-user role: with no UPDATE
  -- policy the write is a silent no-op under RLS; assert the value is intact.
  -- (The immutability TRIGGER — the layer that also stops the service role —
  -- is exercised separately in assert-manifest-trigger.sql.)
  update public.release_manifests set manifest_hash = 'tampered' where job_id = v_job;
  if exists (select 1 from public.release_manifests
             where job_id = v_job and manifest_hash = 'tampered') then
    raise exception 'FAIL 7: release manifest was updated by an end-user role';
  end if;
  delete from public.release_manifests where job_id = v_job;
  if not exists (select 1 from public.release_manifests
                 where job_id = v_job and manifest_hash = 'test-manifest-hash') then
    raise exception 'FAIL 7b: release manifest was deleted by an end-user role';
  end if;

  -- 7. A stranger (valid login, no profile, owns nothing) cannot decide.
  perform set_config('request.jwt.claims',
                     json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  begin
    perform public.record_decision('test-0008-job', 'script', 'approved', '');
    raise exception 'FAIL 8: a non-owner recorded a decision';
  exception when others then
    v_err := sqlerrm;
    if v_err not like '%not found%' and v_err not like '%not owned%' then
      raise exception 'FAIL 8: wrong refusal: %', v_err;
    end if;
  end;

  raise exception 'STAGE2-SQL-TESTS: ALL PASS';
end $$;

rollback;
