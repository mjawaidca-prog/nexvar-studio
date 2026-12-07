-- ============================================================================
-- Nexvar Studio — migration 0008: transactional approval gates, job revision,
-- release manifests, atomic agent write-back (Arena review, Dec 7, 2026)
--
-- Arena findings addressed:
--   (c) The Tap 1 / Tap 2 rules (linked facts, captions, current prior
--       approval, allowed job state) were enforced only by disabled buttons
--       in the UI, and sbRecordDecision inserted the approval and updated the
--       job in two separate, unchecked operations. record_decision() below
--       performs every check and both writes in ONE transaction, under the
--       caller's identity (SECURITY INVOKER — RLS and auth.uid() apply).
--   (d) persistDraft updated jobs and inserted agent_runs in two calls; a
--       failure between them desynced content and log, and nothing stopped a
--       stale draft overwriting a concurrent edit/approval.
--       apply_agent_draft() does both writes atomically, guarded by the new
--       jobs.revision counter and (when supplied) the script hash the draft
--       was generated against.
--   (e) The Tap 2 hash covered only 7 package metadata fields, not the
--       finished files. release_manifests stores a versioned, immutable
--       manifest of the actual file hashes (video, captions, cover, QC /
--       alignment reports) bound to the current script + package hashes;
--       record_decision() refuses a package approval without a current one.
--       The 7-field hash is unchanged — it still drives display/void
--       semantics (approval_is_current); the manifest is the release record
--       Tap 2 additionally stands behind.
-- ============================================================================

-- --- jobs.revision: optimistic-concurrency counter ----------------------------
-- Bumped by record_decision() and apply_agent_draft() on every write they
-- make to a job's content or status.
alter table public.jobs
  add column if not exists revision integer not null default 1;

-- --- release_manifests --------------------------------------------------------
create table if not exists public.release_manifests (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid not null references public.jobs (id) on delete cascade,
  -- Manifest format version (lib/release-manifest.ts MANIFEST_VERSION).
  version       integer not null default 1,
  -- The canonical manifest payload (file hashes + bound hashes). Immutable.
  manifest      jsonb not null,
  -- sha256 hex of the canonical manifest payload (lib/release-manifest.ts).
  manifest_hash text not null,
  -- The content hashes this manifest is bound to, at creation time.
  script_hash   text not null,
  package_hash  text not null,
  created_by    uuid references public.profiles (id),
  created_at    timestamptz not null default now(),
  unique (job_id, manifest_hash)
);

create index if not exists release_manifests_job_idx
  on public.release_manifests (job_id, created_at desc);

alter table public.release_manifests enable row level security;

-- Read/insert through owned jobs only (same shape as the approvals policies);
-- deliberately NO update or delete policy for any end-user role.
create policy "release_manifests: select via owned job" on public.release_manifests
  for select
  using (exists (select 1 from public.jobs j
                 join public.channels c on c.id = j.channel_id
                 where j.id = release_manifests.job_id and c.owner_id = auth.uid()));

create policy "release_manifests: insert own via owned job" on public.release_manifests
  for insert
  with check (created_by = auth.uid()
              and exists (select 1 from public.jobs j
                          join public.channels c on c.id = j.channel_id
                          where j.id = release_manifests.job_id and c.owner_id = auth.uid()));

-- Immutability for every role, service role included: a manifest is a release
-- record. Correcting one means creating a new manifest, never editing.
create or replace function public.release_manifests_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception 'release_manifests are immutable — create a new manifest instead';
end;
$$;

drop trigger if exists release_manifests_immutable on public.release_manifests;
create trigger release_manifests_immutable
  before update or delete on public.release_manifests
  for each row execute function public.release_manifests_immutable();

-- --- record_decision: the two taps, enforced in the database ------------------
create or replace function public.record_decision(
  p_job_slug text,
  p_stage public.approval_stage,
  p_decision public.approval_decision,
  p_note text
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_job    public.jobs%rowtype;
  v_hash   text;
  v_status public.job_status;
  v_note   text;
  v_id     uuid;
begin
  if auth.uid() is null then
    raise exception 'record_decision: no signed-in user';
  end if;

  -- Row lock: concurrent decisions on the same job serialise here.
  select * into v_job from public.jobs where slug = p_job_slug for update;
  if not found then
    raise exception 'record_decision: job % not found (or not visible to you)', p_job_slug;
  end if;
  if not exists (select 1 from public.channels c
                 where c.id = v_job.channel_id and c.owner_id = auth.uid()) then
    raise exception 'record_decision: job % is not owned by the caller', p_job_slug;
  end if;

  if p_decision = 'approved' then
    if p_stage = 'script' then
      if v_job.status not in ('queued', 'script_review', 'changes_requested') then
        raise exception 'Tap 1 refused: job state % does not allow script approval', v_job.status;
      end if;
      if coalesce(btrim(v_job.script_text), '') = '' then
        raise exception 'Tap 1 refused: script is empty — no link, no script review';
      end if;
      if not exists (select 1 from public.job_facts jf where jf.job_id = v_job.id) then
        raise exception 'Tap 1 refused: no facts linked to this job — no link, no script review';
      end if;
    else
      if v_job.status not in ('in_production', 'package_review', 'changes_requested') then
        raise exception 'Tap 2 refused: job state % does not allow package approval', v_job.status;
      end if;
      if v_job.package is null then
        raise exception 'Tap 2 refused: job has no package';
      end if;
      if coalesce(v_job.package ->> 'captionsStatus', 'missing') <> 'ready' then
        raise exception 'Tap 2 refused: captions are missing — a package without captions cannot be approved';
      end if;
      if not public.approval_is_current(v_job.id, 'script') then
        raise exception 'Tap 2 refused: no current Tap 1 (script approval missing or void)';
      end if;
      if not exists (select 1 from public.release_manifests m
                     where m.job_id = v_job.id
                       and m.script_hash = public.content_hash('script', v_job)
                       and m.package_hash = public.content_hash('package', v_job)) then
        raise exception 'Tap 2 refused: no current release manifest — record the finished file hashes first';
      end if;
    end if;
  else
    -- changes_requested: only from a review state for that stage.
    if p_stage = 'script' and v_job.status not in ('queued', 'script_review', 'changes_requested') then
      raise exception 'Changes request refused: job state % is not a script review state', v_job.status;
    end if;
    if p_stage = 'package' and v_job.status not in ('in_production', 'package_review', 'changes_requested') then
      raise exception 'Changes request refused: job state % is not a package review state', v_job.status;
    end if;
  end if;

  v_hash := public.content_hash(p_stage, v_job);

  insert into public.approvals (job_id, stage, content_hash, decision, decided_by, note)
  values (v_job.id, p_stage, v_hash, p_decision, auth.uid(), nullif(p_note, ''))
  returning id into v_id;

  v_status := case
    when p_decision = 'approved' and p_stage = 'script' then 'script_approved'::public.job_status
    when p_decision = 'approved' then 'package_approved'::public.job_status
    else 'changes_requested'::public.job_status
  end;
  v_note := case
    when p_decision = 'approved' and p_stage = 'script'
      then 'Script approved (Tap 1) — cleared for render by the execution plane.'
    when p_decision = 'approved'
      then 'Package approved (Tap 2) — cleared for posting (manual, Phase 1).'
    else (case when p_stage = 'script' then 'Script' else 'Package' end)
         || ' changes requested: ' || coalesce(nullif(p_note, ''), '(no note)')
  end;

  update public.jobs
     set status = v_status,
         status_note = v_note,
         revision = revision + 1,
         updated_at = now()
   where id = v_job.id;

  return jsonb_build_object(
    'approval_id', v_id,
    'content_hash', v_hash,
    'status', v_status,
    'revision', v_job.revision + 1
  );
end;
$$;

revoke execute on function public.record_decision(text, public.approval_stage, public.approval_decision, text) from public, anon;
grant execute on function public.record_decision(text, public.approval_stage, public.approval_decision, text) to authenticated, service_role;

-- --- apply_agent_draft: atomic worker write-back -------------------------------
-- Called ONLY by the execution plane's service-role client
-- (lib/agents/writeback.ts). Both writes happen or neither does; the job's
-- revision (and, when supplied, the script hash the draft was generated
-- against) must still match, so a concurrent approval or edit turns the
-- write into a visible conflict instead of a silent overwrite.
create or replace function public.apply_agent_draft(
  p_job_slug text,
  p_script_text text,
  p_script_summary text,
  p_expected_revision integer,
  p_base_script_hash text,
  p_run jsonb
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_job public.jobs%rowtype;
  v_run_id uuid;
begin
  if current_role not in ('service_role', 'postgres', 'supabase_admin') then
    raise exception 'apply_agent_draft: service role only';
  end if;

  select * into v_job from public.jobs where slug = p_job_slug for update;
  if not found then
    raise exception 'apply_agent_draft: job % not found', p_job_slug;
  end if;

  -- The concurrency guards protect the SCRIPT WRITE. A run-only call
  -- (p_script_text null — blocked/failed outcomes still log their run)
  -- must never be refused: losing the run record would blind the Brain.
  if p_script_text is not null then
    if p_expected_revision is not null and v_job.revision <> p_expected_revision then
      raise exception 'apply_agent_draft: revision conflict — expected %, job is at % (a decision or edit landed first; re-read and re-draft)',
        p_expected_revision, v_job.revision;
    end if;
    if p_base_script_hash is not null
       and public.content_hash('script', v_job) <> p_base_script_hash then
      raise exception 'apply_agent_draft: script changed since the draft was generated — refusing to overwrite';
    end if;
  end if;

  if p_script_text is not null then
    update public.jobs
       set script_text = p_script_text,
           script_summary = p_script_summary,
           revision = revision + 1,
           updated_at = now()
     where id = v_job.id
     returning * into v_job;
  end if;

  if p_run is not null then
    insert into public.agent_runs
      (agent_id, job_id, status, summary, llm_tokens_in, llm_tokens_out, started_at, finished_at)
    values (
      p_run ->> 'agent_id',
      v_job.id,
      p_run ->> 'status',
      coalesce(p_run ->> 'summary', ''),
      coalesce((p_run ->> 'llm_tokens_in')::int, 0),
      coalesce((p_run ->> 'llm_tokens_out')::int, 0),
      coalesce((p_run ->> 'started_at')::timestamptz, now()),
      (p_run ->> 'finished_at')::timestamptz
    )
    returning id into v_run_id;
  end if;

  return jsonb_build_object('job_id', v_job.id, 'revision', v_job.revision, 'run_id', v_run_id);
end;
$$;

revoke execute on function public.apply_agent_draft(text, text, text, integer, text, jsonb) from public, anon, authenticated;
grant execute on function public.apply_agent_draft(text, text, text, integer, text, jsonb) to service_role;
