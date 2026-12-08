-- ============================================================================
-- Nexvar Studio — migration 0009: Research Desk + Prompt Library
-- (Combined Phase 1 + redesign brief, Dec 7, 2026; owner-approved.)
--
-- Adds the FRONT END of the content workflow: research areas, runs,
-- references, structural analyses and idea cards — plus the owner-managed
-- Prompt Library (brief §12). Nothing here can approve, render, publish or
-- spend: the worker contract below has no path to approvals, job status
-- transitions beyond creating a QUEUED job, or the credit ledger.
--
-- Security shape (brief §5, following the 0002/0007 pattern — NOT the old
-- 0003 stub):
--   * Every new table carries owner_id and RLS scoped to owner_id =
--     auth.uid(). No policy grants anon anything; table grants to anon are
--     revoked explicitly.
--   * Owner writes happen under the caller's identity (SECURITY INVOKER
--     RPCs + RLS). Worker writes happen ONLY through the three
--     service-role-checked RPCs (claim / submit / mark-failed), mirroring
--     apply_agent_draft (0008): the execution plane's service-role
--     connection is trusted, the functions are the contract.
--   * create_job_from_idea is transactional and idempotent: at most ONE
--     job per idea, always status 'queued', provenance kept both ways
--     (research_ideas.created_job_id and jobs.source_idea_id).
--
-- Retention (owner decision, Dec 7 2026): when an idea is dismissed, the
-- app clears the transcript text of its reference (decision recorded on
-- the idea); analyses and metadata are kept as the audit trail.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Research configs — one row per research area (brief §3.1)
-- ---------------------------------------------------------------------------
create table public.research_configs (
  id                uuid primary key default gen_random_uuid(),
  owner_id          uuid not null references public.profiles (id) on update cascade,
  channel_id        uuid references public.channels (id),
  area              text not null,
  audience          text not null default '',
  topic_terms       text[] not null default '{}',
  exclusions        text[] not null default '{}',
  max_ideas         int  not null default 6 check (max_ideas between 1 and 24),
  enabled           boolean not null default true,
  -- Schedule stays DISABLED until the owner accepts the manual path and
  -- approves activation separately (brief §3.1 / §10). Stored here so the
  -- app can show the configured time + next local run honestly.
  schedule_enabled  boolean not null default false,
  schedule_local_time text not null default '04:00',
  schedule_timezone text not null default 'America/Edmonton',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (owner_id, area)
);

-- ---------------------------------------------------------------------------
-- Research runs (brief §3.5)
-- ---------------------------------------------------------------------------
create table public.research_runs (
  id                uuid primary key default gen_random_uuid(),
  config_id         uuid not null references public.research_configs (id) on delete cascade,
  owner_id          uuid not null references public.profiles (id) on update cascade,
  request_id        text not null,
  trigger           text not null default 'manual' check (trigger in ('manual', 'scheduled')),
  state             text not null default 'queued'
                    check (state in ('queued', 'running', 'completed', 'failed', 'partial')),
  worker_id         text,
  attempt_id        uuid,
  lease_expires_at  timestamptz,
  started_at        timestamptz,
  finished_at       timestamptz,
  sources_processed int not null default 0,
  ideas_produced    int not null default 0,
  error_summary     text,
  worker_version    text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (owner_id, request_id)
);
create index research_runs_owner_time_idx on public.research_runs (owner_id, created_at desc);
create index research_runs_claim_idx    on public.research_runs (state, lease_expires_at);

-- ---------------------------------------------------------------------------
-- References — manual intake first (brief §3.2). A link alone is metadata,
-- never a transcript; metrics are observations with a timestamp or absent.
-- ---------------------------------------------------------------------------
create table public.research_references (
  id                    uuid primary key default gen_random_uuid(),
  owner_id              uuid not null references public.profiles (id) on update cascade,
  config_id             uuid references public.research_configs (id) on delete set null,
  run_id                uuid references public.research_runs (id) on delete set null,
  source_url            text not null,
  platform              text not null default 'web',
  title                 text,
  creator               text,
  published_at          timestamptz,
  retrieved_at          timestamptz not null default now(),
  obtained_via          text not null default 'manual'
                        check (obtained_via in ('manual', 'youtube_research', 'operator')),
  transcript_text       text,
  transcript_provenance text not null default 'none'
                        check (transcript_provenance in ('owner_supplied', 'public_captions', 'operator_excerpt', 'none')),
  -- {views?, likes?, comments?, observedAt} — absent keys mean UNKNOWN,
  -- never zero (brief §3.2).
  metrics               jsonb,
  accessibility         text not null default 'unknown'
                        check (accessibility in ('accessible', 'inaccessible', 'unknown')),
  owner_notes           text not null default '',
  tags                  text[] not null default '{}',
  status                text not null default 'pending'
                        check (status in ('pending', 'analyzed', 'failed')),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (owner_id, config_id, source_url)
);
create index research_references_config_status_idx
  on public.research_references (config_id, status, created_at);

-- ---------------------------------------------------------------------------
-- Analyses — versioned, never overwritten (brief §3.3)
-- ---------------------------------------------------------------------------
create table public.reference_analyses (
  id                uuid primary key default gen_random_uuid(),
  reference_id      uuid not null references public.research_references (id) on delete cascade,
  owner_id          uuid not null references public.profiles (id) on update cascade,
  run_id            uuid references public.research_runs (id) on delete set null,
  version           int  not null default 1,
  status            text not null check (status in ('completed', 'failed', 'unconfigured')),
  input_coverage    text not null default 'metadata_only'
                    check (input_coverage in ('metadata_only', 'notes', 'transcript_excerpt', 'full_transcript')),
  summary           text,
  hook              jsonb,
  problem           jsonb,
  development       jsonb,
  cta               jsonb,
  format_notes      text,
  relevance         text,
  adaptation_angles text[] not null default '{}',
  limitations       text,
  confidence        text check (confidence in ('low', 'medium', 'high')),
  provider          text,
  model             text,
  prompt_version    text,
  stub              boolean not null default false,
  created_at        timestamptz not null default now(),
  unique (reference_id, version)
);
create index reference_analyses_latest_idx
  on public.reference_analyses (reference_id, version desc);

-- ---------------------------------------------------------------------------
-- Ideas — suggestions, not jobs (brief §3.4)
-- ---------------------------------------------------------------------------
create table public.research_ideas (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null references public.profiles (id) on update cascade,
  config_id       uuid references public.research_configs (id) on delete set null,
  run_id          uuid references public.research_runs (id) on delete set null,
  reference_id    uuid references public.research_references (id) on delete set null,
  analysis_id     uuid references public.reference_analyses (id) on delete set null,
  channel_id      uuid references public.channels (id),
  title           text not null,
  rationale       text not null default '',
  suggested_hook  text not null default '',
  outline         text not null default '',
  format          text not null default 'lesson'
                  check (format in ('short', 'lesson', 'training', 'promo')),
  -- Factual claims in an idea are UNVERIFIED until checked against the
  -- Fact Registry inside the job flow (brief §3.4). This flag is display
  -- state only; it never gates or grants anything.
  claims_status   text not null default 'unverified' check (claims_status in ('unverified', 'checked')),
  status          text not null default 'proposed'
                  check (status in ('proposed', 'saved', 'dismissed', 'job_created')),
  decision_reason text,
  decided_by      uuid references public.profiles (id),
  decided_at      timestamptz,
  created_job_id  uuid references public.jobs (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index research_ideas_owner_status_idx
  on public.research_ideas (owner_id, status, created_at desc);

-- Job-side provenance link (the idea row also stores created_job_id).
alter table public.jobs
  add column if not exists source_idea_id uuid references public.research_ideas (id);

-- ---------------------------------------------------------------------------
-- Prompt Library (brief §12) — owner-managed templates + version history.
-- The library NEVER invokes a model: sends_to_model is a disclosure flag
-- shown in the UI ("using this template sends content to a model"), not a
-- behaviour of this table.
-- ---------------------------------------------------------------------------
create table public.prompt_templates (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null references public.profiles (id) on update cascade,
  title           text not null,
  category        text not null default 'General',
  description     text not null default '',
  body            text not null default '',
  inputs          jsonb not null default '[]'::jsonb,
  tags            text[] not null default '{}',
  sends_to_model  boolean not null default false,
  current_version int  not null default 1,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index prompt_templates_owner_idx on public.prompt_templates (owner_id, category, title);

create table public.prompt_template_versions (
  id              uuid primary key default gen_random_uuid(),
  template_id     uuid not null references public.prompt_templates (id) on delete cascade,
  version         int  not null,
  title           text not null,
  category        text not null,
  description     text not null,
  body            text not null,
  inputs          jsonb not null,
  tags            text[] not null,
  sends_to_model  boolean not null,
  edited_by       uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  unique (template_id, version)
);

-- ===========================================================================
-- RLS — owner-scoped on every new table (brief §5). Absence of a policy for
-- a command denies it for the authenticated role; the service role bypasses
-- RLS by design and is constrained by the RPC role checks below.
-- ===========================================================================
alter table public.research_configs       enable row level security;
alter table public.research_runs          enable row level security;
alter table public.research_references    enable row level security;
alter table public.reference_analyses     enable row level security;
alter table public.research_ideas         enable row level security;
alter table public.prompt_templates       enable row level security;
alter table public.prompt_template_versions enable row level security;

create policy "research_configs: owner select" on public.research_configs
  for select using (owner_id = auth.uid());
create policy "research_configs: owner insert" on public.research_configs
  for insert with check (owner_id = auth.uid());
create policy "research_configs: owner update" on public.research_configs
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "research_runs: owner select" on public.research_runs
  for select using (owner_id = auth.uid());
create policy "research_runs: owner insert" on public.research_runs
  for insert with check (owner_id = auth.uid());
-- (no owner UPDATE/DELETE: run states move only through the worker RPCs)

create policy "research_references: owner select" on public.research_references
  for select using (owner_id = auth.uid());
create policy "research_references: owner insert" on public.research_references
  for insert with check (owner_id = auth.uid());
create policy "research_references: owner update" on public.research_references
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "reference_analyses: owner select" on public.reference_analyses
  for select using (owner_id = auth.uid());
-- (analyses are written by the worker RPCs only — no owner insert/update)

create policy "research_ideas: owner select" on public.research_ideas
  for select using (owner_id = auth.uid());
create policy "research_ideas: owner update" on public.research_ideas
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
-- (ideas are created by submit_run_result; job links by create_job_from_idea)

create policy "prompt_templates: owner select" on public.prompt_templates
  for select using (owner_id = auth.uid());
create policy "prompt_templates: owner insert" on public.prompt_templates
  for insert with check (owner_id = auth.uid());
create policy "prompt_templates: owner update" on public.prompt_templates
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "prompt_templates: owner delete" on public.prompt_templates
  for delete using (owner_id = auth.uid());

create policy "prompt_versions: owner select" on public.prompt_template_versions
  for select using (
    exists (select 1 from public.prompt_templates t
            where t.id = prompt_template_versions.template_id
              and t.owner_id = auth.uid())
  );
create policy "prompt_versions: owner insert" on public.prompt_template_versions
  for insert with check (
    edited_by = auth.uid()
    and exists (select 1 from public.prompt_templates t
                where t.id = prompt_template_versions.template_id
                  and t.owner_id = auth.uid())
  );

-- Grants: authenticated gets exactly what the policies allow; anon nothing.
revoke all on public.research_configs, public.research_runs,
  public.research_references, public.reference_analyses,
  public.research_ideas, public.prompt_templates,
  public.prompt_template_versions from anon, public;
grant select, insert, update on public.research_configs    to authenticated;
grant select, insert         on public.research_runs       to authenticated;
grant select, insert, update on public.research_references to authenticated;
grant select                 on public.reference_analyses  to authenticated;
grant select, update         on public.research_ideas      to authenticated;
grant select, insert, update, delete on public.prompt_templates to authenticated;
grant select, insert         on public.prompt_template_versions to authenticated;
grant all on public.research_configs, public.research_runs,
  public.research_references, public.reference_analyses,
  public.research_ideas, public.prompt_templates,
  public.prompt_template_versions to service_role;

-- ===========================================================================
-- Worker + owner contract (brief §4)
-- ===========================================================================

-- 1. request_run — owner (invoker) or operator (service role, for the
--    scheduled trigger once separately approved). Deduplicated by
--    (owner_id, request_id): a retry returns the original run.
create or replace function public.request_run(
  p_config_id uuid,
  p_request_id text,
  p_trigger text default 'manual'
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_cfg   public.research_configs%rowtype;
  v_run   public.research_runs%rowtype;
begin
  if p_trigger not in ('manual', 'scheduled') then
    raise exception 'request_run: trigger must be manual or scheduled';
  end if;
  if coalesce(btrim(p_request_id), '') = '' then
    raise exception 'request_run: request_id is required (idempotency key)';
  end if;

  select * into v_cfg from public.research_configs where id = p_config_id;
  if not found then
    raise exception 'request_run: research config % not found (or not visible to you)', p_config_id;
  end if;
  if auth.uid() is not null and v_cfg.owner_id <> auth.uid() then
    raise exception 'request_run: config % is not owned by the caller', p_config_id;
  end if;
  if auth.uid() is null and current_role not in ('service_role', 'postgres', 'supabase_admin') then
    raise exception 'request_run: no signed-in user';
  end if;
  if not v_cfg.enabled then
    raise exception 'request_run: research area "%" is disabled', v_cfg.area;
  end if;
  if p_trigger = 'scheduled' and not v_cfg.schedule_enabled then
    raise exception 'request_run: schedule is not enabled for "%" — scheduled runs stay off until the owner approves them', v_cfg.area;
  end if;

  select * into v_run from public.research_runs
   where owner_id = v_cfg.owner_id and request_id = p_request_id;
  if found then
    return jsonb_build_object('run_id', v_run.id, 'state', v_run.state, 'deduplicated', true);
  end if;

  insert into public.research_runs (config_id, owner_id, request_id, trigger)
  values (v_cfg.id, v_cfg.owner_id, p_request_id, p_trigger)
  returning * into v_run;

  return jsonb_build_object('run_id', v_run.id, 'state', v_run.state, 'deduplicated', false);
end;
$$;

-- 2. claim_run — worker only (service role). Atomic claim with a lease;
--    an expired lease on a running run may be re-claimed. Returns the
--    config snapshot and the config's pending references as the work list.
create or replace function public.claim_run(
  p_run_id uuid,
  p_worker_id text,
  p_lease_seconds int default 900
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_run    public.research_runs%rowtype;
  v_cfg    public.research_configs%rowtype;
  v_refs   jsonb;
begin
  if current_role not in ('service_role', 'postgres', 'supabase_admin') then
    raise exception 'claim_run: service role only — the research worker connects with the service-role key';
  end if;

  update public.research_runs
     set state = 'running',
         worker_id = p_worker_id,
         attempt_id = gen_random_uuid(),
         lease_expires_at = now() + make_interval(secs => greatest(p_lease_seconds, 60)),
         started_at = coalesce(started_at, now()),
         updated_at = now()
   where id = p_run_id
     and (state = 'queued' or (state = 'running' and lease_expires_at < now()))
   returning * into v_run;
  if not found then
    return jsonb_build_object('claimed', false,
      'reason', 'run is not claimable (not queued, or another worker holds a live lease)');
  end if;

  select * into v_cfg from public.research_configs where id = v_run.config_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'source_url', r.source_url, 'platform', r.platform,
           'title', r.title, 'creator', r.creator,
           'has_transcript', r.transcript_text is not null,
           'transcript_text', r.transcript_text,
           'transcript_provenance', r.transcript_provenance,
           'owner_notes', r.owner_notes, 'metrics', r.metrics,
           'accessibility', r.accessibility
         ) order by r.created_at), '[]'::jsonb)
    into v_refs
    from public.research_references r
   where r.config_id = v_run.config_id and r.status = 'pending';

  return jsonb_build_object(
    'claimed', true,
    'run_id', v_run.id,
    'attempt_id', v_run.attempt_id,
    'lease_expires_at', v_run.lease_expires_at,
    'config', jsonb_build_object(
      'id', v_cfg.id, 'area', v_cfg.area, 'audience', v_cfg.audience,
      'topic_terms', v_cfg.topic_terms, 'exclusions', v_cfg.exclusions,
      'max_ideas', v_cfg.max_ideas, 'channel_id', v_cfg.channel_id),
    'references', v_refs
  );
end;
$$;

-- 3. submit_run_result — worker only. Validates the attempt + lease,
--    persists analyses + ideas atomically, moves the run to completed /
--    partial. A retry with the same attempt after success returns the
--    stored summary instead of duplicating rows.
create or replace function public.submit_run_result(
  p_run_id uuid,
  p_attempt_id uuid,
  p_result jsonb
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_run     public.research_runs%rowtype;
  v_cfg     public.research_configs%rowtype;
  v_a       jsonb;
  v_i       jsonb;
  v_ref     public.research_references%rowtype;
  v_ana_id  uuid;
  v_ver     int;
  v_ideas   int := 0;
  v_failed  int := 0;
  v_state   text;
begin
  if current_role not in ('service_role', 'postgres', 'supabase_admin') then
    raise exception 'submit_run_result: service role only';
  end if;
  if p_result is null or jsonb_typeof(p_result) <> 'object' then
    raise exception 'submit_run_result: result must be a JSON object';
  end if;

  select * into v_run from public.research_runs where id = p_run_id for update;
  if not found then
    raise exception 'submit_run_result: run % not found', p_run_id;
  end if;

  -- Idempotent retry: the same attempt already landed.
  if v_run.state in ('completed', 'partial') and v_run.attempt_id = p_attempt_id then
    return jsonb_build_object('submitted', true, 'already_submitted', true,
      'state', v_run.state, 'ideas_produced', v_run.ideas_produced,
      'sources_processed', v_run.sources_processed);
  end if;
  if v_run.state <> 'running' or v_run.attempt_id is distinct from p_attempt_id then
    raise exception 'submit_run_result: attempt does not match the live claim for run %', p_run_id;
  end if;
  if v_run.lease_expires_at < now() then
    raise exception 'submit_run_result: lease for run % has expired — re-claim before submitting', p_run_id;
  end if;

  select * into v_cfg from public.research_configs where id = v_run.config_id;

  -- Analyses first, so ideas can link to them.
  for v_a in select * from jsonb_array_elements(coalesce(p_result -> 'analyses', '[]'::jsonb))
  loop
    select * into v_ref from public.research_references
     where id = (v_a ->> 'reference_id')::uuid and owner_id = v_run.owner_id;
    if not found then
      raise exception 'submit_run_result: reference % is not part of this run''s owner scope', v_a ->> 'reference_id';
    end if;
    select coalesce(max(version), 0) + 1 into v_ver
      from public.reference_analyses where reference_id = v_ref.id;
    insert into public.reference_analyses (
      reference_id, owner_id, run_id, version, status, input_coverage,
      summary, hook, problem, development, cta, format_notes, relevance,
      adaptation_angles, limitations, confidence, provider, model,
      prompt_version, stub)
    values (
      v_ref.id, v_run.owner_id, v_run.id, v_ver,
      coalesce(v_a ->> 'status', 'completed'),
      coalesce(v_a ->> 'input_coverage', 'metadata_only'),
      v_a ->> 'summary', v_a -> 'hook', v_a -> 'problem', v_a -> 'development',
      v_a -> 'cta', v_a ->> 'format_notes', v_a ->> 'relevance',
      coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(v_a -> 'adaptation_angles', '[]'::jsonb)) x), '{}'),
      v_a ->> 'limitations', v_a ->> 'confidence', v_a ->> 'provider',
      v_a ->> 'model', v_a ->> 'prompt_version',
      coalesce((v_a ->> 'stub')::boolean, false))
    returning id into v_ana_id;

    update public.research_references
       set status = case when coalesce(v_a ->> 'status', 'completed') = 'completed'
                         then 'analyzed' else 'failed' end,
           run_id = v_run.id, updated_at = now()
     where id = v_ref.id;
    if coalesce(v_a ->> 'status', 'completed') <> 'completed' then
      v_failed := v_failed + 1;
    end if;
  end loop;

  -- Ideas (capped at the config's max_ideas per run — brief §10 decision).
  for v_i in select * from jsonb_array_elements(coalesce(p_result -> 'ideas', '[]'::jsonb))
  loop
    exit when v_ideas >= v_cfg.max_ideas;
    select * into v_ref from public.research_references
     where id = (v_i ->> 'reference_id')::uuid and owner_id = v_run.owner_id;
    if not found then
      raise exception 'submit_run_result: idea references unknown reference %', v_i ->> 'reference_id';
    end if;
    select id into v_ana_id from public.reference_analyses
     where reference_id = v_ref.id order by version desc limit 1;
    insert into public.research_ideas (
      owner_id, config_id, run_id, reference_id, analysis_id, channel_id,
      title, rationale, suggested_hook, outline, format)
    values (
      v_run.owner_id, v_run.config_id, v_run.id, v_ref.id, v_ana_id,
      v_cfg.channel_id,
      coalesce(nullif(btrim(v_i ->> 'title'), ''), 'Untitled idea'),
      coalesce(v_i ->> 'rationale', ''), coalesce(v_i ->> 'suggested_hook', ''),
      coalesce(v_i ->> 'outline', ''),
      case when v_i ->> 'format' in ('short', 'lesson', 'training', 'promo')
           then v_i ->> 'format' else 'lesson' end);
    v_ideas := v_ideas + 1;
  end loop;

  v_state := case when v_failed > 0 then 'partial' else 'completed' end;
  update public.research_runs
     set state = v_state,
         sources_processed = coalesce((p_result ->> 'sources_processed')::int,
                                      jsonb_array_length(coalesce(p_result -> 'analyses', '[]'::jsonb))),
         ideas_produced = v_ideas,
         error_summary = nullif(p_result ->> 'error_summary', ''),
         worker_version = nullif(p_result ->> 'worker_version', ''),
         finished_at = now(), updated_at = now()
   where id = v_run.id;

  return jsonb_build_object('submitted', true, 'already_submitted', false,
    'state', v_state, 'ideas_produced', v_ideas,
    'sources_processed', coalesce((p_result ->> 'sources_processed')::int,
                                   jsonb_array_length(coalesce(p_result -> 'analyses', '[]'::jsonb))));
end;
$$;

-- 4. mark_run_failed — worker only; keeps any partial results already
--    submitted (a failed run after a successful submit is refused — the
--    submitted state stands).
create or replace function public.mark_run_failed(
  p_run_id uuid,
  p_attempt_id uuid,
  p_error text
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_run public.research_runs%rowtype;
begin
  if current_role not in ('service_role', 'postgres', 'supabase_admin') then
    raise exception 'mark_run_failed: service role only';
  end if;
  select * into v_run from public.research_runs where id = p_run_id for update;
  if not found then
    raise exception 'mark_run_failed: run % not found', p_run_id;
  end if;
  if v_run.state in ('completed', 'partial') then
    return jsonb_build_object('marked_failed', false,
      'reason', 'run already submitted a result; its state stands');
  end if;
  if v_run.state <> 'running' or v_run.attempt_id is distinct from p_attempt_id then
    raise exception 'mark_run_failed: attempt does not match the live claim for run %', p_run_id;
  end if;
  update public.research_runs
     set state = 'failed', error_summary = nullif(btrim(p_error), ''),
         finished_at = now(), updated_at = now()
   where id = v_run.id;
  return jsonb_build_object('marked_failed', true, 'state', 'failed');
end;
$$;

-- 5. create_job_from_idea — owner only (invoker). Transactional, at most
--    one job per idea, job starts QUEUED with no script, no approval, no
--    spend. The job kind maps from the idea's format.
create or replace function public.create_job_from_idea(
  p_idea_id uuid,
  p_request_id text
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_idea  public.research_ideas%rowtype;
  v_job   public.jobs%rowtype;
  v_slug  text;
  v_base  text;
  v_n     int := 2;
  v_kind  public.job_kind;
begin
  if auth.uid() is null then
    raise exception 'create_job_from_idea: no signed-in user';
  end if;
  select * into v_idea from public.research_ideas where id = p_idea_id for update;
  if not found or v_idea.owner_id <> auth.uid() then
    raise exception 'create_job_from_idea: idea % not found (or not owned by the caller)', p_idea_id;
  end if;

  -- Idempotent: a job already exists for this idea — return it.
  if v_idea.created_job_id is not null then
    select * into v_job from public.jobs where id = v_idea.created_job_id;
    return jsonb_build_object('job_id', v_job.id, 'job_slug', v_job.slug, 'deduplicated', true);
  end if;
  if v_idea.status = 'dismissed' then
    raise exception 'create_job_from_idea: a dismissed idea cannot become a job — save it again first';
  end if;
  if v_idea.channel_id is null then
    raise exception 'create_job_from_idea: this idea has no target channel yet — set a channel on its research area first';
  end if;

  v_kind := case v_idea.format
    when 'short'    then 'marketing_short'::public.job_kind
    when 'training' then 'training_episode'::public.job_kind
    when 'promo'    then 'promo'::public.job_kind
    else 'lesson'::public.job_kind
  end;

  v_base := lower(regexp_replace(v_idea.title, '[^a-zA-Z0-9]+', '-', 'g'));
  v_base := trim(both '-' from v_base);
  if v_base = '' then v_base := 'research-idea'; end if;
  v_slug := left(v_base, 60) || '-' || left(v_idea.id::text, 8);
  while exists (select 1 from public.jobs where slug = v_slug) loop
    v_slug := left(v_base, 54) || '-' || left(v_idea.id::text, 8) || '-' || v_n;
    v_n := v_n + 1;
  end loop;

  insert into public.jobs (
    channel_id, kind, title, status, script_text, script_summary,
    slug, source_idea_id, status_note)
  values (
    v_idea.channel_id, v_kind, v_idea.title, 'queued', '',
    'Created from a Research Desk idea. Rationale: ' || left(v_idea.rationale, 400),
    v_slug, v_idea.id,
    'Created from a Research Desk idea — no script yet; any factual claims in the idea are UNVERIFIED until checked against the Fact Registry.')
  returning * into v_job;

  update public.research_ideas
     set status = 'job_created', created_job_id = v_job.id,
         decided_by = coalesce(decided_by, auth.uid()),
         decided_at = coalesce(decided_at, now()),
         updated_at = now()
   where id = v_idea.id;

  return jsonb_build_object('job_id', v_job.id, 'job_slug', v_job.slug, 'deduplicated', false);
end;
$$;

-- 6. save_prompt_template — owner only (invoker). One transaction: the
--    template row and its new version snapshot land together; version
--    history is the audit trail (brief §12).
create or replace function public.save_prompt_template(
  p_template_id uuid,
  p_title text,
  p_category text,
  p_description text,
  p_body text,
  p_inputs jsonb,
  p_tags text[],
  p_sends_to_model boolean
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_t public.prompt_templates%rowtype;
  v_version int;
begin
  if auth.uid() is null then
    raise exception 'save_prompt_template: no signed-in user';
  end if;
  if coalesce(btrim(p_title), '') = '' then
    raise exception 'save_prompt_template: a title is required';
  end if;
  if p_inputs is not null and jsonb_typeof(p_inputs) <> 'array' then
    raise exception 'save_prompt_template: inputs must be a JSON array';
  end if;

  if p_template_id is null then
    insert into public.prompt_templates (
      owner_id, title, category, description, body, inputs, tags,
      sends_to_model, current_version)
    values (
      auth.uid(), btrim(p_title), coalesce(nullif(btrim(p_category), ''), 'General'),
      coalesce(p_description, ''), coalesce(p_body, ''),
      coalesce(p_inputs, '[]'::jsonb), coalesce(p_tags, '{}'),
      coalesce(p_sends_to_model, false), 1)
    returning * into v_t;
    v_version := 1;
  else
    update public.prompt_templates
       set title = btrim(p_title),
           category = coalesce(nullif(btrim(p_category), ''), 'General'),
           description = coalesce(p_description, ''),
           body = coalesce(p_body, ''),
           inputs = coalesce(p_inputs, '[]'::jsonb),
           tags = coalesce(p_tags, '{}'),
           sends_to_model = coalesce(p_sends_to_model, false),
           current_version = current_version + 1,
           updated_at = now()
     where id = p_template_id and owner_id = auth.uid()
     returning * into v_t;
    if not found then
      raise exception 'save_prompt_template: template % not found (or not owned by the caller)', p_template_id;
    end if;
    v_version := v_t.current_version;
  end if;

  insert into public.prompt_template_versions (
    template_id, version, title, category, description, body, inputs,
    tags, sends_to_model, edited_by)
  values (
    v_t.id, v_version, v_t.title, v_t.category, v_t.description, v_t.body,
    v_t.inputs, v_t.tags, v_t.sends_to_model, auth.uid());

  return jsonb_build_object('template_id', v_t.id, 'version', v_version);
end;
$$;

revoke execute on function public.request_run(uuid, text, text) from public, anon;
revoke execute on function public.claim_run(uuid, text, int) from public, anon, authenticated;
revoke execute on function public.submit_run_result(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.mark_run_failed(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.create_job_from_idea(uuid, text) from public, anon;
revoke execute on function public.save_prompt_template(uuid, text, text, text, text, jsonb, text[], boolean) from public, anon;
grant execute on function public.request_run(uuid, text, text) to authenticated, service_role;
grant execute on function public.claim_run(uuid, text, int) to service_role;
grant execute on function public.submit_run_result(uuid, uuid, jsonb) to service_role;
grant execute on function public.mark_run_failed(uuid, uuid, text) to service_role;
grant execute on function public.create_job_from_idea(uuid, text) to authenticated, service_role;
grant execute on function public.save_prompt_template(uuid, text, text, text, text, jsonb, text[], boolean) to authenticated, service_role;
