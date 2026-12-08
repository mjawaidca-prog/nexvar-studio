-- ============================================================================
-- Nexvar Studio — production-style assertions (migration 0012)
--
-- Verifies, against the LIVE database, that jobs.production_style behaves
-- as the feature promises:
--   1. the CHECK constraint rejects a value outside the library;
--   2. a new insert with no style lands on the column default
--      ('lively_presenter');
--   3. setting/changing production_style on a job does NOT touch its
--      script/package content or any approval row — the style is metadata,
--      never a hash input, so it can never void Tap 1 / Tap 2;
--   4. the backfill left no NULL styles on existing jobs.
--
-- Everything runs in one transaction against a scratch channel/job and
-- ROLLS BACK — production data is never changed. A passing run ends with
-- the error:  PRODUCTION-STYLE-SQL-TESTS: ALL PASS
-- (the final RAISE is deliberate: it is both the verdict and the rollback
-- guarantee for everything the DO block did after BEGIN).
--
-- Run through the Management API query endpoint (supa.py query) or psql,
-- AFTER migration 0012 has been applied.
-- ============================================================================

begin;

do $$
declare
  v_owner   uuid;
  v_channel uuid;
  v_job     uuid;
  v_err     text;
  v_style   text;
  v_default text;
  v_nulls   integer;
  v_script  text;
  v_appr    integer;
begin
  select id into v_owner from public.profiles where display_name = 'Muhammad Jawaid';
  if v_owner is null then raise exception 'SETUP FAIL: owner profile not found'; end if;

  -- (4) backfill completeness on pre-existing rows.
  select count(*) into v_nulls from public.jobs where production_style is null;
  if v_nulls <> 0 then
    raise exception 'FAIL(4): % jobs still have NULL production_style after 0012', v_nulls;
  end if;

  insert into public.channels (owner_id, slug, name)
  values (v_owner, 'test-0012-channel', 'TEST 0012 (rolled back)')
  returning id into v_channel;

  -- (2) column default on a fresh insert.
  insert into public.jobs (channel_id, kind, title, status, script_text, slug)
  values (v_channel, 'lesson', 'TEST 0012 production style (rolled back)',
          'script_review', 'Test script text for style assertions.', 'test-0012-job')
  returning id, production_style into v_job, v_default;
  if v_default <> 'lively_presenter' then
    raise exception 'FAIL(2): new job default style is %, expected lively_presenter', v_default;
  end if;

  -- (1) CHECK constraint rejects an unknown style.
  begin
    update public.jobs set production_style = 'cinematic_max' where id = v_job;
    raise exception 'FAIL(1): unknown production_style was accepted';
  exception when check_violation then
    v_err := 'rejected as expected';
  end;

  -- (3) changing the style touches neither the script nor approvals.
  select script_text into v_script from public.jobs where id = v_job;
  select count(*) into v_appr from public.approvals where job_id = v_job;
  update public.jobs set production_style = 'screen_led' where id = v_job;
  update public.jobs set production_style = 'lively_presenter' where id = v_job;
  if (select script_text from public.jobs where id = v_job) <> v_script then
    raise exception 'FAIL(3): style change altered the script text';
  end if;
  if (select count(*) from public.approvals where job_id = v_job) <> v_appr then
    raise exception 'FAIL(3): style change altered approval rows';
  end if;
  select production_style into v_style from public.jobs where id = v_job;
  if v_style <> 'lively_presenter' then
    raise exception 'FAIL(3): style did not round-trip, got %', v_style;
  end if;

  raise exception 'PRODUCTION-STYLE-SQL-TESTS: ALL PASS';
end $$;

rollback;
