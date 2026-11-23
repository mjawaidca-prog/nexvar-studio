-- ============================================================================
-- Nexvar Studio — Stage 3 agent layer: agent_runs
--
-- STATUS: AUTHORED ONLY — NOT applied anywhere. Apply through the normal
-- route (paste-safe SQL in the Supabase SQL Editor) when Wave 1 is approved
-- for deployment. Design: STAGE3-AGENTS-DESIGN.md §3.
--
-- One row per agent run: which agent worked which job, when, what it cost
-- (LLM tokens are tracked here; HeyGen credits stay in credit_ledger, where
-- they are measured per render), and a human-readable summary. Until this
-- table exists, runs log to jobs.status_note instead — nothing depends on
-- this table yet.
-- ============================================================================

create table public.agent_runs (
  id            uuid primary key default gen_random_uuid(),
  -- Agent id from lib/agents/registry.ts (e.g. 'brain', 'lesson', 'qa').
  agent_id      text not null,
  job_id        uuid references public.jobs (id) on delete set null,
  status        text not null default 'running'
                check (status in ('running', 'succeeded', 'failed', 'blocked')),
  -- What the run did / why it stopped, in operator language.
  summary       text not null default '',
  -- LLM usage for THIS run (never HeyGen credits — those live in
  -- credit_ledger as measured deltas).
  llm_tokens_in  int not null default 0,
  llm_tokens_out int not null default 0,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz
);

create index agent_runs_job_idx on public.agent_runs (job_id, started_at desc);
create index agent_runs_agent_idx on public.agent_runs (agent_id, started_at desc);

alter table public.agent_runs enable row level security;

-- Same stub posture as 0001: owner full access; tighten before any
-- multi-user exposure. Worker writes go through the service role, which
-- bypasses RLS.
create policy "stub: owner full access" on public.agent_runs
  for all using (true) with check (true);
