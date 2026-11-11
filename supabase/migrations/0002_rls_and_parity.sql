-- ============================================================================
-- Nexvar Studio — migration 0002: hash parity, slug ids, FK cascades,
-- approval hardening, and RLS tightening (replaces ALL 0001 stub policies).
-- Date: 2026-11-10. Apply AFTER 0001_schema_v1.sql.
--
-- Single-operator design: the only human user is Muhammad (profiles.role =
-- 'owner'). There is no multi-user / producer access in this phase.
-- Ren's execution plane connects with the SERVICE-ROLE key
-- (SUPABASE_SERVICE_ROLE_KEY), which BYPASSES Row Level Security by design
-- in Supabase — RLS below governs only the authenticated app user
-- (auth.uid()); it is not, and is not meant to be, a control on the
-- service-role execution plane.
--
-- Contents:
--   1. Canonical package hash (docs/HASH-CANONICAL-FORM.md §5) — replaces
--      0001's package::text hashing, which the app cannot reproduce.
--   2. approval_is_current() tie hardening (same-timestamp changes_requested
--      defeats an approval).
--   3. jobs.slug — the app routes jobs by slug ('ep7-intercompany'); the
--      uuid PK stays the internal/FK identity.
--   4. ON UPDATE CASCADE on channels.owner_id and approvals.decided_by so
--      the placeholder profile can be re-keyed to Muhammad's real
--      auth.users id after first sign-in (see seeds/production_seed.sql).
--   5. RLS: every 0001 stub policy is dropped by name and replaced.
--      The OAuth/api-key guard lives in the 0001 trigger
--      (credit_ledger_api_key_needs_cap); the credit_ledger policies below
--      additionally make the ledger append-only for the app user.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Canonical package hash — implements docs/HASH-CANONICAL-FORM.md §5
--    exactly. Do not build the canonical string from jsonb fragments
--    ((pkg -> 'title')::text renders jsonb's own format) and do not use
--    pkg::text anywhere in it.
-- ---------------------------------------------------------------------------

-- Helper: one field as a canonical JSON string literal, or raise.
create or replace function public.canonical_json_string(
  p_package jsonb, p_key text
) returns text language plpgsql immutable as $$
begin
  if jsonb_typeof(p_package -> p_key) is distinct from 'string' then
    raise exception
      'canonical_package_string: field % must be a JSON string', p_key;
  end if;
  return to_jsonb(p_package ->> p_key)::text;
end $$;

create or replace function public.canonical_package_string(
  p_package jsonb
) returns text language plpgsql immutable as $$
declare
  v_credit numeric;
begin
  if p_package is null or jsonb_typeof(p_package) <> 'object' then
    raise exception 'canonical_package_string: package must be a jsonb object';
  end if;
  if jsonb_typeof(p_package -> 'creditCost') is distinct from 'number' then
    raise exception 'canonical_package_string: creditCost must be a JSON number';
  end if;
  v_credit := (p_package ->> 'creditCost')::numeric;
  if v_credit <> trunc(v_credit) then
    raise exception 'canonical_package_string: creditCost must be an integer';
  end if;

  return '{'
    || '"captionsStatus":'  || public.canonical_json_string(p_package, 'captionsStatus')
    || ',"coverCard":'      || public.canonical_json_string(p_package, 'coverCard')
    || ',"creditBreakdown":' || public.canonical_json_string(p_package, 'creditBreakdown')
    || ',"creditCost":'     || trunc(v_credit)::bigint::text
    || ',"description":'    || public.canonical_json_string(p_package, 'description')
    || ',"durationLabel":'  || public.canonical_json_string(p_package, 'durationLabel')
    || ',"title":'          || public.canonical_json_string(p_package, 'title')
    || '}';
end $$;

-- content_hash: same signature as 0001 (approval_is_current keeps working);
-- script branch byte-identical to 0001; package branch now canonical.
-- Extra package JSONB keys (postedUrl etc.) are outside the hashed payload
-- by design — canonical_package_string reads exactly the 7 PackageInfo
-- fields. A NULL package hashes the empty string (parity with 0001).
create or replace function public.content_hash(
  p_stage public.approval_stage, p_job public.jobs
) returns text language plpgsql immutable as $$
begin
  return encode(sha256(convert_to(
    case p_stage
      when 'script' then p_job.script_text
      when 'package' then
        case when p_job.package is null then ''
             else public.canonical_package_string(p_job.package)
        end
    end, 'UTF8')), 'hex');
end $$;

-- ---------------------------------------------------------------------------
-- 2. approval_is_current() — tie hardening.
--    0001 tested a.decided_at = max(decided_at): if an 'approved' row and a
--    'changes_requested' row for the same job+stage share the exact max
--    timestamp, the approved row would still read CURRENT — wrong.
--    Choice (documented here): latest-row semantics with a conservative
--    tie-break — a changes_requested row at the same max timestamp DEFEATS
--    currency. A tie between two approved rows is harmless (either way the
--    stage was approved against the tested hash), so no further tie-break
--    is needed.
-- ---------------------------------------------------------------------------
create or replace function public.approval_is_current(p_job_id uuid, p_stage public.approval_stage)
returns boolean language sql stable as $$
  select exists (
    select 1
    from public.approvals a
    join public.jobs j on j.id = a.job_id
    where a.job_id = p_job_id
      and a.stage = p_stage
      and a.decision = 'approved'
      and a.content_hash = public.content_hash(p_stage, j)
      and a.decided_at = (
        select max(a2.decided_at) from public.approvals a2
        where a2.job_id = a.job_id and a2.stage = a.stage
      )
      and not exists (
        select 1 from public.approvals a3
        where a3.job_id = a.job_id
          and a3.stage = a.stage
          and a3.decided_at = a.decided_at
          and a3.decision = 'changes_requested'
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- 3. jobs.slug — app-facing stable id ('ep7-intercompany'). Nullable for
--    pre-existing rows; the production seed and the app always set it.
--    Unique: Postgres unique permits multiple NULLs, existing rows are safe.
-- ---------------------------------------------------------------------------
alter table public.jobs add column slug text unique;
comment on column public.jobs.slug is
  'App-facing stable job id used in routes (/jobs/<slug>); uuid PK remains the FK identity. Added by 0002.';

-- ---------------------------------------------------------------------------
-- 4. Owner binding: ON UPDATE CASCADE on the two FKs that reference
--    profiles(id) from operator-owned rows, so the runbook binding step —
--    UPDATE profiles SET id = <Muhammad's real auth.users id> WHERE id =
--    <seeded placeholder> — re-keys channels and approvals automatically.
--    (facts/jobs/job_facts do not reference profiles; subscription_periods
--    and credit_ledger do not either.)
-- ---------------------------------------------------------------------------
alter table public.channels
  drop constraint channels_owner_id_fkey,
  add constraint channels_owner_id_fkey
    foreign key (owner_id) references public.profiles (id) on update cascade;

alter table public.approvals
  drop constraint approvals_decided_by_fkey,
  add constraint approvals_decided_by_fkey
    foreign key (decided_by) references public.profiles (id) on update cascade;

-- ---------------------------------------------------------------------------
-- 5. RLS tightening — drop every 0001 stub policy by name, then replace.
--    (RLS itself was enabled on all tables in 0001 and stays enabled.
--    Absence of a policy for a command = that command is denied for the
--    authenticated role; the service-role key bypasses RLS by design.)
-- ---------------------------------------------------------------------------
drop policy if exists "stub: owner full access"      on public.profiles;
drop policy if exists "stub: owner full access"      on public.channels;
drop policy if exists "stub: authenticated read"     on public.facts;
drop policy if exists "stub: authenticated write"    on public.facts;
drop policy if exists "stub: authenticated read"     on public.jobs;
drop policy if exists "stub: authenticated write"    on public.jobs;
drop policy if exists "stub: authenticated read"     on public.job_facts;
drop policy if exists "stub: authenticated write"    on public.job_facts;
drop policy if exists "stub: owner decides"          on public.approvals;
drop policy if exists "stub: authenticated read"     on public.subscription_periods;
drop policy if exists "stub: authenticated read"     on public.credit_ledger;
drop policy if exists "stub: producer appends"       on public.credit_ledger;

-- profiles: a user sees and edits only their own profile row, and can only
-- create a row for their own auth id (first-sign-in profile bootstrap).
create policy "profiles: select own" on public.profiles
  for select using (id = auth.uid());
create policy "profiles: insert own" on public.profiles
  for insert with check (id = auth.uid());
create policy "profiles: update own" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());
-- (no DELETE policy — profiles are not deleted through the app)

-- channels: full access only to channels the caller owns.
create policy "channels: owner all" on public.channels
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- facts: full access to global facts (channel_id IS NULL) and to facts of
-- channels the caller owns. (Subqueries ARE legal in policies.)
create policy "facts: global or owned channel" on public.facts
  for all
  using (
    channel_id is null
    or exists (
      select 1 from public.channels c
      where c.id = facts.channel_id and c.owner_id = auth.uid()
    )
  )
  with check (
    channel_id is null
    or exists (
      select 1 from public.channels c
      where c.id = facts.channel_id and c.owner_id = auth.uid()
    )
  );

-- jobs: full access via channel ownership.
create policy "jobs: owned channel all" on public.jobs
  for all
  using (
    exists (
      select 1 from public.channels c
      where c.id = jobs.channel_id and c.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.channels c
      where c.id = jobs.channel_id and c.owner_id = auth.uid()
    )
  );

-- job_facts: full access via the job's channel ownership.
create policy "job_facts: owned channel all" on public.job_facts
  for all
  using (
    exists (
      select 1 from public.jobs j
      join public.channels c on c.id = j.channel_id
      where j.id = job_facts.job_id and c.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.jobs j
      join public.channels c on c.id = j.channel_id
      where j.id = job_facts.job_id and c.owner_id = auth.uid()
    )
  );

-- approvals: INSERT-ONLY for the app user. Read via the job's channel
-- ownership; insert only as oneself (decided_by = auth.uid()) and only for
-- a job on an owned channel. NO update/delete policies — approval history
-- is append-only; a new decision is a new row.
create policy "approvals: select via owned job" on public.approvals
  for select
  using (
    exists (
      select 1 from public.jobs j
      join public.channels c on c.id = j.channel_id
      where j.id = approvals.job_id and c.owner_id = auth.uid()
    )
  );
create policy "approvals: insert own decision on owned job" on public.approvals
  for insert
  with check (
    decided_by = auth.uid()
    and exists (
      select 1 from public.jobs j
      join public.channels c on c.id = j.channel_id
      where j.id = approvals.job_id and c.owner_id = auth.uid()
    )
  );

-- subscription_periods: owner-profile only (a profiles row with
-- id = auth.uid() AND role = 'owner'). No DELETE — periods are history and
-- cap changes are Muhammad's, made as updates/inserts, never erasures.
create policy "subscription_periods: owner select" on public.subscription_periods
  for select
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );
create policy "subscription_periods: owner insert" on public.subscription_periods
  for insert
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );
create policy "subscription_periods: owner update" on public.subscription_periods
  for update
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

-- credit_ledger: APPEND-ONLY for the app user — SELECT + INSERT for the
-- owner profile only; NO update/delete policies (a wrong row is corrected
-- by a compensating row, never edited). The api_key cap guard itself is
-- enforced for every writer (including service role) by the 0001 trigger
-- credit_ledger_api_key_needs_cap, not by these policies.
create policy "credit_ledger: owner select" on public.credit_ledger
  for select
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );
create policy "credit_ledger: owner insert" on public.credit_ledger
  for insert
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );
