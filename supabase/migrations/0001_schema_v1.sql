-- ============================================================================
-- Nexvar Studio — Supabase schema v1
-- Phase 0/1 vertical slice (see BLUEPRINT-FINAL.md).
--
-- STATUS: SCAFFOLD. This file is authored but NOT applied anywhere.
-- To go live: create the Supabase project, run this migration, then swap
-- lib/store.ts internals for a Supabase client (pages do not change).
--
-- Design rules carried from the blueprint:
--   * Fact Registry is the spine — every script number links to a fact row
--     (source URL + excerpt + retrieval date + tax year). No link, no review.
--   * Two taps, hash-bound — approvals store the SHA-256 of the content they
--     approved; an approval is valid only while that hash still equals the
--     hash of the current content. Any edit voids it, enforced in data.
--   * Renders run on the HeyGen PLAN SESSION (OAuth) only. The credit ledger
--     refuses auth_mode = 'api_key' rows unless an approved monthly cap is set
--     on the subscription period (a stray HEYGEN_API_KEY must never silently
--     spend the pay-go balance).
--   * Costs are measured per-render deltas, never estimates.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Profiles & channels
-- ---------------------------------------------------------------------------

-- App users. id mirrors auth.users once Supabase Auth is wired.
create table public.profiles (
  id          uuid primary key default gen_random_uuid(),
  email       text not null unique,
  display_name text not null,
  role        text not null default 'owner' check (role in ('owner', 'producer')),
  created_at  timestamptz not null default now()
);

-- A channel profile (Blueprint: "Channel 2 = new profile, no code").
create table public.channels (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,            -- e.g. 'ledgerpro-training'
  name        text not null,                   -- e.g. 'Nexvar LedgerPro Training'
  platform    text not null default 'youtube',
  owner_id    uuid not null references public.profiles (id),
  -- Style profile lives here: voice/avatar defaults, pinned exemplars,
  -- 👍/👎 style diffs (Brain = retrieval + style profile, no fine-tuning).
  style_profile jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Fact Registry (the spine)
-- ---------------------------------------------------------------------------

create table public.facts (
  id             uuid primary key default gen_random_uuid(),
  channel_id     uuid references public.channels (id),
  fact_key       text not null,                -- stable key, e.g. 'ic.baseline_balance'
  statement      text not null,
  value          text not null,
  tax_year       int,                          -- null for non-tax facts
  source_url     text not null,                -- CRA page / Act / verification record
  source_excerpt text not null,
  retrieved_on   date not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (channel_id, fact_key)
);

-- ---------------------------------------------------------------------------
-- Production jobs — the queue the execution plane (Ren) claims from
-- ---------------------------------------------------------------------------

create type public.job_status as enum (
  'queued', 'script_review', 'changes_requested', 'script_approved',
  'in_production', 'package_review', 'package_approved', 'posted'
);

create type public.job_kind as enum ('lesson', 'training_episode', 'marketing_short');

create table public.jobs (
  id            uuid primary key default gen_random_uuid(),
  channel_id    uuid not null references public.channels (id),
  kind          public.job_kind not null,
  title         text not null,
  status        public.job_status not null default 'queued',
  script_text   text not null default '',
  script_summary text not null default '',
  -- Finished package (Tap 2 payload): title, description, captions status,
  -- duration, measured credit cost + breakdown, cover card reference.
  package       jsonb,
  -- Execution-plane claim: Ren's session claims a job before working it;
  -- the same contract the future "Studio Bridge" worker would use.
  claimed_by    text,
  claimed_at    timestamptz,
  status_note   text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Which facts a job's script relies on (no link, no script review).
create table public.job_facts (
  job_id  uuid not null references public.jobs (id) on delete cascade,
  fact_id uuid not null references public.facts (id),
  primary key (job_id, fact_id)
);

-- ---------------------------------------------------------------------------
-- Approvals — two taps, hash-bound
-- ---------------------------------------------------------------------------

create type public.approval_stage as enum ('script', 'package');
create type public.approval_decision as enum ('approved', 'changes_requested');

create table public.approvals (
  id           uuid primary key default gen_random_uuid(),
  job_id       uuid not null references public.jobs (id) on delete cascade,
  stage        public.approval_stage not null,
  -- SHA-256 (hex) of the exact content approved: script_text for Tap 1,
  -- canonical package JSON for Tap 2.
  content_hash text not null,
  decision     public.approval_decision not null,
  decided_by   uuid not null references public.profiles (id),
  note         text,
  decided_at   timestamptz not null default now()
);

-- Canonical content hash helper (must match what the app computes).
create or replace function public.content_hash(p_stage public.approval_stage, p_job public.jobs)
returns text language sql immutable as $$
  select encode(sha256(convert_to(
    case p_stage
      when 'script'  then p_job.script_text
      when 'package' then coalesce(p_job.package::text, '')
    end, 'UTF8')), 'hex');
$$;

-- An approval is CURRENT only if it is the latest decision for its stage,
-- it approved, and its hash still matches the content as it stands now.
-- Posting (Phase 1: manual pack hand-off) must require current approvals
-- for BOTH stages — enforce in the posting action, backed by this function.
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
  );
$$;

-- ---------------------------------------------------------------------------
-- Subscription periods & credit ledger (measured deltas only)
-- ---------------------------------------------------------------------------

create table public.subscription_periods (
  id            uuid primary key default gen_random_uuid(),
  provider      text not null default 'heygen',
  plan          text not null,                 -- e.g. 'Creator — $29/mo'
  credit_pool   int not null,                  -- e.g. 800
  period_start  date not null,
  renews_on     date not null,
  -- API overflow stays OFF unless Muhammad approves a monthly cap (dollars).
  -- null = API renders refused outright.
  api_monthly_cap_cents int,
  created_at    timestamptz not null default now()
);

create type public.render_auth_mode as enum ('oauth_plan', 'api_key');

create table public.credit_ledger (
  id            uuid primary key default gen_random_uuid(),
  period_id     uuid not null references public.subscription_periods (id),
  job_id        uuid references public.jobs (id),
  label         text not null,
  auth_mode     public.render_auth_mode not null default 'oauth_plan',
  credits_delta int not null,                  -- negative = spend; MEASURED, never estimated
  balance_after int not null,
  created_at    timestamptz not null default now()
  -- Blueprint guard: an api_key spend is only storable when the period has
  -- an approved cap. (App-layer cap enforcement compares month spend to cap.)
  -- CORRECTION (2026-11-10): the guard was originally written here as a CHECK
  -- constraint containing an EXISTS subquery. Postgres forbids subqueries in
  -- CHECK constraints, so 0001 as first authored would FAIL to apply. The
  -- identical rule is enforced instead by the BEFORE INSERT OR UPDATE
  -- trigger + function immediately below (0001 has never been applied
  -- anywhere, so this in-place correction is safe). Do not restore the CHECK.
);

-- Trigger function enforcing the credit_ledger api-key guard (see above):
-- an api_key row is refused unless its subscription period has
-- api_monthly_cap_cents NOT NULL. BEFORE INSERT OR UPDATE mirrors exactly
-- the rows a CHECK constraint would have validated.
create or replace function public.enforce_credit_ledger_api_key_cap()
returns trigger language plpgsql as $$
begin
  if new.auth_mode = 'api_key' and not exists (
    select 1 from public.subscription_periods p
    where p.id = new.period_id and p.api_monthly_cap_cents is not null
  ) then
    raise exception
      'credit_ledger: auth_mode = ''api_key'' requires api_monthly_cap_cents NOT NULL on the subscription period (blueprint guard)';
  end if;
  return new;
end $$;

create trigger credit_ledger_api_key_needs_cap
  before insert or update on public.credit_ledger
  for each row execute function public.enforce_credit_ledger_api_key_cap();

-- ============================================================================
-- Row Level Security — STUBS.
-- RLS is enabled on every table with a permissive owner-only policy so the
-- slice can be wired quickly. TIGHTEN BEFORE GO-LIVE: scope by channel
-- membership, split producer vs owner rights (only the owner may insert
-- approvals), and make credit_ledger append-only (revoke UPDATE/DELETE).
-- ============================================================================

alter table public.profiles            enable row level security;
alter table public.channels            enable row level security;
alter table public.facts               enable row level security;
alter table public.jobs                enable row level security;
alter table public.job_facts           enable row level security;
alter table public.approvals           enable row level security;
alter table public.subscription_periods enable row level security;
alter table public.credit_ledger       enable row level security;

-- Stub policy pattern (owner full access via auth.uid() once Auth is wired).
-- TODO(go-live): replace with channel-scoped policies.
create policy "stub: owner full access" on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());
create policy "stub: owner full access" on public.channels
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "stub: authenticated read" on public.facts
  for select using (auth.role() = 'authenticated');
create policy "stub: authenticated write" on public.facts
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
create policy "stub: authenticated read" on public.jobs
  for select using (auth.role() = 'authenticated');
create policy "stub: authenticated write" on public.jobs
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
create policy "stub: authenticated read" on public.job_facts
  for select using (auth.role() = 'authenticated');
create policy "stub: authenticated write" on public.job_facts
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
create policy "stub: owner decides" on public.approvals
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
create policy "stub: authenticated read" on public.subscription_periods
  for select using (auth.role() = 'authenticated');
create policy "stub: authenticated read" on public.credit_ledger
  for select using (auth.role() = 'authenticated');
create policy "stub: producer appends" on public.credit_ledger
  for insert with check (auth.role() = 'authenticated');
