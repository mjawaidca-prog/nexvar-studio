# lib/agents — how an agent run flows

Stage 3 turns Studio's execution plane into software: specialized agents
(defined in `registry.ts`, designed in `../../STAGE3-AGENTS-DESIGN.md`) claim
jobs from the same queue the app displays and do the production work Ren's
sessions do by hand today. The control plane — inbox, Fact Registry, Tap 1 /
Tap 2 approvals, credit ledger — does not change.

## One run, step by step

1. **Wake.** A worker run starts (on demand or on a schedule) and asks the
   Brain which job is next. Wave 1 routing is deterministic: by job status
   and kind, using `registry.ts` — no LLM involved yet.
2. **Route.** The Brain picks the specialist whose `jobStatuses` cover the
   job's current state and whose gate preconditions hold:
   - `queued` → Research & Facts first (no fact links, no scripting).
   - Facts linked → the script specialist for the job's kind
     (`lesson` / `shorts` / `promo` / `quiz`).
   - `script_approved` with a *current* Tap 1 → Clone/Production.
   - `in_production` → Assembly, then QA.
   - `package_approved` with a *current* Tap 2 → Publishing.
   - `posted` → Analytics (read-only).
   - `script_review` / `package_review` → **nobody**. Those states belong to
     Muhammad. The worker waits.
3. **Claim.** The run sets `jobs.claimed_by` to its run id, so the inbox
   shows who holds the job. Claims go stale: a claim older than the run
   threshold is re-offered by the Brain, so a crashed run never wedges a job.
4. **Read.** Inputs come through `lib/data.ts` — the same layer the app
   uses, Supabase in production, mock locally (`STUDIO_DATA_BACKEND`).
   Agents never query tables directly.
5. **Work.** The specialist does its one job (see its `purpose` in the
   registry). Drafts are written whole, never patched, so a re-run is safe.
6. **Write back.** Results land through the data layer: script fields,
   `packageInfo`, `job_facts` links, measured `credit_ledger` deltas,
   `status_note` for anything Muhammad or the next agent needs to know.
   Until the `agent_runs` table exists (Wave 1 migration, authored not
   applied), the run summary also goes into `status_note`.
7. **Release.** The claim is cleared and the job sits in its new state —
   most importantly, in `script_review` or `package_review`, where only
   Muhammad's tap moves it further.

## The gates are load-bearing

- Transitions into `script_approved` and `package_approved` live in
  `lib/actions.ts` (human server actions). **Worker code must never write
  them.** An agent that "approves its own work" is a design violation, not
  a shortcut.
- Clone/Production checks the Tap 1 approval is *current* (hash matches)
  before spending a single credit. Publishing does the same for Tap 2.
- QA sits between Assembly and `package_review`: no QA pass, no package
  review — the generalization of the existing captions gate.
- Any agent edit after a tap voids that tap (existing SHA-256 hash rule,
  app ↔ SQL parity). Agents surface voids; they never work around them.

## Waves 3–4 — the pipeline modules (`lib/agents/pipeline/`)

Production, Assembly, QA, Publishing and Analytics are deterministic spec
builders, not executors. Each takes the job (plus approvals / measurements /
ledger rows) and returns an artefact + an `agent_runs`-shaped record:

- **Clone/Production** (`pipeline/production.ts`) — refuses without a
  *current* Tap 1; emits the per-segment HeyGen spec on the locked
  voice/avatar with labelled credit estimates (Turbo ≈0.82 credits/sec;
  TTS 1 credit per 1,000 chars). Estimates never touch the ledger.
- **Assembly** (`pipeline/assembly.ts`) — emits the assembly plan in the
  shipped Ep 1 / Ep 8 format (intro card 2 s, 0.4 s gaps, outro card 2 s,
  concat-filter join, captions .ass + .srt, lower-third chapter labels).
- **QA** (`pipeline/qa.ts`) — the §4.6 standard as a checks spec
  (`QA_CHECKS`) plus an evaluator over measured values: pass / fail /
  incomplete. An unmeasured check is never a pass.
- **Publishing** (`pipeline/publishing.ts`) — refuses without a current
  Tap 2; builds the posting pack (playlist routing, destinations, chapters
  rule, freshness recheck per DECISIONS.md Q2). It prepares packs; it
  never posts.
- **Analytics** (`pipeline/analytics.ts`) — read-only summariser over
  `agent_runs` + `credit_ledger`, including the pool-vs-balance
  reconciliation check.

Verified by `tests/agents-wave34/run.test.mjs` (plain node, stub-free —
these agents use no LLM).

## Costs, briefly

LLM calls are gpt-4o-mini class, tracked per run. HeyGen renders run on the
OAuth plan session only (`HEYGEN_API_KEY` stays unset — the ledger refuses
`api_key` rows without an approved cap). Full model:
`../../STAGE3-AGENTS-DESIGN.md` §5.

## LLM provider switch

Drafting goes through `llm.ts`, which speaks the OpenAI chat-completions
format to any compatible provider, chosen by environment only:

- `LLM_API_KEY` — the provider key (falls back to `OPENAI_API_KEY`)
- `LLM_BASE_URL` — provider base (default `https://api.openai.com/v1`;
  SenseNova: `https://token.sensenova.ai/v1`)
- `LLM_MODEL` — model id at that provider (falls back to `OPENAI_MODEL`,
  then `gpt-4o-mini`; a custom provider must set its own model id)

No key → the labelled deterministic stub drafts instead. Resolution is
pure (`resolveLlmConfig`) and covered by `tests/agents-llm/run.test.mjs`.
The Agents page reports the configured provider + model from the same
resolution, so what the page says is what the client will use.
