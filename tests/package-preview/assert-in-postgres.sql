-- ============================================================================
-- Nexvar Studio — package-preview assertions (migration 0010)
--
-- Proves, against the LIVE database, in one rolled-back transaction:
--   1. The `package-previews` bucket exists, is private, and is capped.
--   2. storage.objects carries exactly one policy (owner SELECT) — no
--      write policies for end-user roles at all.
--   3. The owner session can read objects in the bucket (the signed-URL
--      mint path) but cannot insert or delete them — writes exist only
--      through the service role (no INSERT/DELETE policies).
--   4. A signed-in stranger (no profile) sees nothing and cannot insert.
--   5. Anon sees nothing and cannot insert.
--   6. Recording a `preview` key in a job's package extras does NOT move
--      the SQL canonical package hash (content_hash parity with the app).
--
-- Ends with the deliberate error:  PACKAGE-PREVIEW-SQL-TESTS: ALL PASS
-- (the RAISE is both the verdict and the rollback guarantee).
--
-- Run through the Management API query endpoint (supa.py query) or psql.
-- ============================================================================

begin;
select set_config('test.owner_id',
                  (select id::text from public.profiles where display_name = 'Muhammad Jawaid'),
                  true);

do $$
declare
  v_owner   uuid := current_setting('test.owner_id')::uuid;
  v_channel uuid;
  v_job     uuid;
  v_jobrow  public.jobs;
  v_hash1   text;
  v_hash2   text;
  v_err     text;
  v_count   integer;
begin
  if v_owner is null then raise exception 'SETUP FAIL: owner profile not found'; end if;

  -- 1. Bucket shape.
  if not exists (select 1 from storage.buckets
                 where id = 'package-previews' and public = false
                   and file_size_limit = 52428800
                   and allowed_mime_types @> array['video/mp4']) then
    raise exception 'FAIL 1: package-previews bucket missing, public, or uncapped';
  end if;

  -- 2. Exactly one storage.objects policy, and it is the owner SELECT.
  select count(*) into v_count from pg_policies
   where schemaname = 'storage' and tablename = 'objects';
  if v_count <> 1 then
    raise exception 'FAIL 2: expected exactly 1 storage.objects policy, found %', v_count;
  end if;
  if not exists (select 1 from pg_policies
                 where schemaname = 'storage' and tablename = 'objects'
                   and policyname = 'package-previews: owner read' and cmd = 'SELECT') then
    raise exception 'FAIL 2b: the owner-read SELECT policy is missing';
  end if;

  -- Scratch job for the hash check (rolled back with everything else).
  insert into public.channels (owner_id, slug, name)
  values (v_owner, 'test-0010-channel', 'TEST 0010 (rolled back)')
  returning id into v_channel;

  insert into public.jobs (channel_id, kind, title, status, script_text, slug, package)
  values (v_channel, 'lesson', 'TEST 0010 job', 'package_review', 'A real script body.', 'test-0010-job',
          jsonb_build_object(
            'title', 'Test package', 'description', 'desc', 'captionsStatus', 'ready',
            'durationLabel', '1:00', 'creditCost', 0, 'creditBreakdown', 'none',
            'coverCard', 'cover.png',
            'exports', jsonb_build_array(jsonb_build_object(
              'name', 'final-16x9', 'file', 'final-16x9.mp4',
              'sha256', repeat('a', 64)))))
  returning id into v_job;

  select * into v_jobrow from public.jobs where id = v_job;
  v_hash1 := public.content_hash('package', v_jobrow);

  -- 6 (early, while still postgres): the preview key must not move the hash.
  update public.jobs
     set package = package || jsonb_build_object('preview', jsonb_build_object(
           'bucket', 'package-previews', 'path', 'test-0010-job/final-16x9.mp4',
           'kind', 'original', 'sha256', repeat('a', 64),
           'exportName', 'final-16x9', 'exportFile', 'final-16x9.mp4',
           'exportSha256', repeat('a', 64)))
   where id = v_job;
  select * into v_jobrow from public.jobs where id = v_job;
  v_hash2 := public.content_hash('package', v_jobrow);
  if v_hash1 is distinct from v_hash2 then
    raise exception 'FAIL 6: recording a preview moved the SQL package hash (% -> %)', v_hash1, v_hash2;
  end if;

  -- Simulate an uploaded object (the service role's insert, done here as
  -- postgres): a metadata row is what the policies govern.
  insert into storage.objects (bucket_id, name)
  values ('package-previews', 'test-0010-job/final-16x9.mp4');

  -- 3. Owner session: read allowed (the signed-URL mint path); insert and
  -- delete refused — writes exist only through the service role.
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  select count(*) into v_count from storage.objects where bucket_id = 'package-previews';
  if v_count <> 1 then raise exception 'FAIL 3: owner cannot read the preview object (saw %)', v_count; end if;

  v_err := null;
  begin
    insert into storage.objects (bucket_id, name)
    values ('package-previews', 'test-0010-job/owner-direct.mp4');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'FAIL 3b: owner session inserted directly — uploads must be service-role only'; end if;

  -- A delete attempt must leave the row standing. (Current Supabase also
  -- raises storage.protect_delete() on direct SQL deletes — either way,
  -- with no DELETE policy the object survives an owner-session attempt.)
  begin
    delete from storage.objects where bucket_id = 'package-previews';
  exception when others then
    -- refused outright — equally good; the count below is the assertion
    null;
  end;
  select count(*) into v_count from storage.objects where bucket_id = 'package-previews';
  if v_count <> 1 then raise exception 'FAIL 3c: owner session deleted a preview object — a DELETE policy exists'; end if;

  -- 4. Stranger session (valid login, no profile): blind + cannot insert.
  perform set_config('request.jwt.claims',
                     json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  select count(*) into v_count from storage.objects where bucket_id = 'package-previews';
  if v_count <> 0 then raise exception 'FAIL 4: a stranger can see preview objects'; end if;
  v_err := null;
  begin
    insert into storage.objects (bucket_id, name)
    values ('package-previews', 'test-0010-job/stranger.mp4');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'FAIL 4b: a stranger inserted a preview object'; end if;
  if v_err not like '%row-level security%' then
    raise exception 'FAIL 4b: wrong refusal: %', v_err;
  end if;

  -- 5. Anon: blind + cannot insert.
  perform set_config('request.jwt.claims', '{}', true);
  execute 'set local role anon';
  select count(*) into v_count from storage.objects where bucket_id = 'package-previews';
  if v_count <> 0 then raise exception 'FAIL 5: anon can see preview objects'; end if;
  v_err := null;
  begin
    insert into storage.objects (bucket_id, name)
    values ('package-previews', 'test-0010-job/anon.mp4');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'FAIL 5b: anon inserted a preview object'; end if;
  if v_err not like '%row-level security%' and v_err not like '%permission denied%' then
    raise exception 'FAIL 5b: wrong refusal: %', v_err;
  end if;

  raise exception 'PACKAGE-PREVIEW-SQL-TESTS: ALL PASS';
end $$;

rollback;
