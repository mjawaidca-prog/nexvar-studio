# Nexvar Studio — control plane (Phase 0 + Phase 1 vertical slice)

The web app from `~/workspace/video-production/BLUEPRINT-FINAL.md`: an approval
inbox, a job queue, a fact registry, and a credit ledger for Muhammad Jawaid's
video production — the CloneIQ-style control panel that sits on top of the
production pipeline Ren already runs by hand (see
`~/workspace/video-production/STUDIO-COMPLETION-PLAN.md`).

**Status: LIVE** (deployed Nov 11, 2026; this section updated Dec 7, 2026 —
the original "not deployed / keys not retrieved" text was stale). The app
runs in production at https://nexvar-studio.nexvarlab.com on Vercel with
`STUDIO_DATA_BACKEND=supabase` against the Supabase project
**"nexvar-studio"** (ref `fjihuucawmqyosxrxvee`, ca-central-1, Free plan;
API URL `https://fjihuucawmqyosxrxvee.supabase.co`). Sign-in is real
Supabase Auth (magic-link by default; password by config), content hashing
is SHA-256 with app ↔ SQL parity, and migrations 0001–0008 are applied to
the live database. The in-memory mock remains available for local dev
only — in a production runtime the data layer FAILS CLOSED without
Supabase config unless `STUDIO_ALLOW_MOCK=1` is set explicitly (Arena
hardening, Dec 7, 2026; see `ARENA-FIXES-QUICK-2026-12-07.md` and
migration 0008). Production seed data and acceptance fixtures live under
`supabase/seeds/`; the operator path is `GO-LIVE-RUNBOOK.md`.

## The split: control plane vs execution plane

The blueprint's core architectural decision (Ren's modification #1):

- **Control plane — this app.** State and decisions live here: the job queue,
  the Fact Registry, the two approval taps, the credit ledger. This is the
  only place Muhammad needs to look.
- **Execution plane — Ren's sessions.** The actual production work (HeyGen
  renders via Muhammad's signed-in plan session, LedgerPro captures, assembly,
  captions, loudness, posting packs) happens in Ren's workspace, where the
  pipeline and the HeyGen login already live. Ren **claims jobs from the same
  queue** this app displays (`jobs.claimed_by`), does the work, writes
  measured credit deltas to the ledger, and lands finished packages back here
  for Tap 2.

The queue/manifest contract is identical to the one a future "Studio Bridge"
worker on Muhammad's own PC would use, if the studio ever needs to run
without Ren. Nothing else in the design changes.

## The rules baked in (from the blueprint)

1. **Fact Registry is the spine.** Every number in a script links to a fact
   row (statement, value, tax year, source URL, verbatim excerpt, retrieval
   date). No linked facts → the Approve button is disabled. *No link, no
   script review.*
2. **Two taps, hash-bound.** Tap 1 approves the script; Tap 2 approves the
   finished package. Each approval stores the hash of the exact content
   approved. If the content changes afterwards, the approval shows as
   **VOID** and the job returns to review — try it: the Script Review card
   has a "Simulate a script edit (demo)" button that proves the rule.
3. **Captions gate the package.** A package with missing captions cannot be
   approved (Caption Agent, pulled into the MVP).
4. **Costs are measured, never estimated.** The ledger holds per-render
   credit deltas read off the HeyGen account. Renders run one at a time so
   each delta is attributable.
5. **OAuth-only render guard.** Renders spend the HeyGen *plan* session
   (OAuth). An API key spends a separate pay-go balance and a stray
   `HEYGEN_API_KEY` env var can silently override a stored OAuth login — so
   the schema refuses `api_key` ledger rows unless the subscription period
   carries a Muhammad-approved monthly cap.
6. **Posting stays manual in Phase 1.** Approval releases the posting pack;
   Muhammad posts. (Unaudited YouTube API uploads are locked to private, so
   automation is a Phase-6 errand, not an MVP blocker.)

## Configuration

Copy `.env.example` to `.env.local` (local) or paste the same names into
Vercel → Project → Settings → Environment Variables (deployed). The file
lists names only — no values are committed. Summary:

| Variable | Public? | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Supabase project URL (Project Settings → API) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Supabase anon key — RLS-protected |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret, server-only** | Execution-plane writes; bypasses RLS — never `NEXT_PUBLIC_` |
| `STUDIO_DATA_BACKEND` | Server | `"mock"` (default fallback) \| `"supabase"` |
| `NEXT_PUBLIC_STUDIO_AUTH_METHOD` | Public | `"magic_link"` (default) \| `"password"` |
| `NEXT_PUBLIC_SITE_URL` | Public | Canonical base URL for auth redirects |

`HEYGEN_API_KEY` appears in `.env.example` commented out on purpose — see
rule 5 above. It must stay **unset** in this app's environment so it can
never override the OAuth plan session.

Deploy config is `vercel.json`: framework `nextjs` only. Everything else
(build command, output, routing) uses Vercel's Next.js defaults — no custom
settings are required.

## Run it locally

```bash
cd ~/workspace/nexvar-studio
npm install     # already done in this workspace
cp .env.example .env.local   # optional — leave values blank to run on mock
npm run dev     # http://localhost:3000  (or: npm run build && npm run start)
```

With no Supabase keys (or `STUDIO_DATA_BACKEND=mock`), the app runs on the
in-memory mock store and resets on server restart. With keys filled in and
`STUDIO_DATA_BACKEND=supabase`, reads/writes go to Supabase — pages do not
change, only the layer behind `lib/data.ts` / `lib/actions.ts` does.

Walk-through: `/signin` → **Production Inbox** → open **LedgerPro Training
Ep 7 — Intercompany** → Script Review / Package Review → **Credit Ledger**.
Also seeded: Ep 1 "Getting Started" waiting on its script tap (approve it
and watch the hash-bound state change), and Ep 8 queued. On Supabase, the
same walk-through is driven by the production seed + acceptance fixtures
under `supabase/seeds/`.

## What is mock vs real

| Piece | State |
|---|---|
| Episode 7 job, script, package, approvals | **Real data** — the completed proof run (publish approved Nov 9, 2026) |
| Credit ledger (800 pool, gates 82, Ep 7 = 55, balance 663, renews Nov 29, 2026) | **Real numbers** from the HeyGen account |
| Fact Registry rows for Ep 7 | **Real** — sourced from the Nov 5, 2026 capture verification record |
| Ep 1 script | Real draft for the next core-six episode |
| Data storage | **Both, by flag** — Supabase data layer behind `STUDIO_DATA_BACKEND=supabase`; in-memory mock (`lib/store.ts`) remains the default no-keys fallback and resets on server restart |
| Sign-in | **Real** — Supabase Auth: magic-link by default (`NEXT_PUBLIC_STUDIO_AUTH_METHOD=magic_link`), password by config. The old placeholder boundary is replaced; route shape (`/signin` → `/inbox`) unchanged |
| Content hash | **SHA-256, with parity** — the app hash and the Postgres `content_hash` function produce identical digests, so an approval validated in the UI validates in SQL (the scaffold's FNV-1a demo hash is retired) |
| Supabase schema | **Authored** — `supabase/migrations/`; target project created Nov 10, 2026 (`nexvar-studio`, ca-central-1); migrations applied per runbook (see Remaining steps) |
| Production seed + acceptance fixtures | **Authored** — under `supabase/seeds/`; loaded after migrations, exercised in the acceptance session (runbook Section 3) |
| HeyGen rendering from the app | Not wired — renders stay in Ren's sessions (execution plane) |
| Deployment | **Live** — Vercel (Hobby), custom domain nexvar-studio.nexvarlab.com, Supabase backend, migrations 0001–0009 applied |

## Redesign + Research Desk + Prompt Library (Dec 7, 2026)

Built from the combined implementation brief (visual redesign + Phase 1
Research Desk + Prompt Library), delivered to a **feature branch for
preview approval** — production merge is Muhammad's separate call.

- **Shell**: navy sidebar (`#101c35`), gold accents, light canvas; all
  pages (Overview, Inbox, Research Desk, Pipeline, Agents, Prompt
  Library, Assets, Credit Ledger, job pages) render inside
  `components/ui/StudioShell.tsx`. The Fact Registry nav item is a
  non-interactive **Planned** label — no browsing route exists, and the
  shell never links to an imaginary page.
- **Overview** (`/`): jobs awaiting Tap 1 / Tap 2, fresh research ideas,
  production counts, and the credit balance **from the app ledger,
  labelled as such**. The provider (HeyGen) balance is a separate number
  observed at the provider; the app never presents its own ledger value
  as the provider balance.
- **Research Desk** (`/research`, migration `0009`): three owner-scoped
  research areas (Canadian tax & accounting, LedgerPro/product training,
  practical AI education; 6 ideas per run default). Manual URL intake +
  owner-supplied transcript/notes; SSRF-safe URL validation
  (`lib/url-safety.ts`); the app **never fetches reference URLs** in this
  phase. Analysis runs through the existing `lib/agents/llm.ts`
  abstraction (SenseNova; deterministic stub when unconfigured, badged as
  such) producing structured Hook / Problem / Development-Twist / CTA +
  relevance + adaptation angles, with model, prompt version and input
  coverage recorded. References are inspiration, never fact sources;
  idea claims stay **unverified** until checked in the job flow.
  Worker contract: `request_run` / `claim_run` (service-role, lease) /
  `submit_run_result` / `mark_run_failed` / `create_job_from_idea`
  (transactional, one job per idea, job starts `queued` with
  `jobs.source_idea_id` provenance; the worker path cannot create
  approvals, renders or spend). Runner: `node scripts/research-worker.mjs`
  (needs `SUPABASE_SERVICE_ROLE_KEY` in the runner's env). Preferred run
  path is the secure connector runner (`custom.supabase-studio-service`
  `exec`), which delivers the service-role key in memory only; the script
  then sources its SenseNova drafting key from the `worker_secrets` table
  (migration `0011`, service-role only) when no LLM key is in the env —
  env configuration always wins, and no key is ever printed or written.
  **The schedule is DISABLED** (`schedule_enabled=false` on every config;
  scheduled triggers are refused by `request_run`) until Muhammad
  approves activation separately. Dismissing an idea deletes the linked
  reference's transcript (retention rule).
- **Prompt Library** (`/prompts`, same migration): owner-managed
  templates with categories/tags, search, declared inputs, an explicit
  "sends content to a model" flag, and full version history
  (`prompt_template_versions`). Original Nexvar prompts only. The
  library is inert: no invocation, approvals, publishing or spend.
- Verification: `tests/research-desk/` + `tests/prompt-library/` node
  suites; `tests/research-contract/assert-in-postgres.sql` asserts the
  RPC/RLS contract against the live database in a rolled-back
  transaction.

## Go-live history & what remains

Go-live completed Nov 11, 2026 (the step-by-step record is
`GO-LIVE-RUNBOOK.md`): Supabase project created Nov 10, 2026, keys
retrieved and set in Vercel, Section 3 acceptance session passed, and real
episodes have flowed end-to-end through the live app since (Episode 7,
S1-X2 Loans, Hero Promo, the Agentic AI series). Known standing items:

- ⚠️ **Vercel Hobby is non-commercial**: a monetised channel needs
  **Vercel Pro (~$20/mo)** — Muhammad's decision, still open.
- Supabase Free pauses when idle off-season; Pro is $25/mo if that bites.
- Supabase Auth still uses the built-in email sender (magic-link rate
  limits); the Brevo custom-SMTP fix is planned, not done.
- **Dec 7, 2026 Arena hardening** (migrations 0007 + 0008): live RLS
  tightened (agent_runs stub policy replaced, profile role self-assignment
  closed, global-fact writes owner-only); the two taps are enforced by the
  transactional `record_decision()` RPC; worker write-back is the atomic
  `apply_agent_draft()` RPC with revision/hash guards; Tap 2 additionally
  requires an immutable release manifest of the finished file hashes
  (`lib/release-manifest.ts`). CI (lint + typecheck + tests + build) runs
  on GitHub Actions; framework versions are pinned and the Node engine is
  declared in `package.json`.
- **Dec 7, 2026 package previews** (migration 0010): the Tap 2 review
  screen plays the finished video. The execution plane uploads the
  export (or a 720p viewing copy) to the private `package-previews`
  Storage bucket via `scripts/package-preview.mjs` and records the
  object path in the package extras; the page server mints a one-hour
  signed URL for the owner's session only. The preview key is outside
  the package hash and the manifest — see `docs/PACKAGE-PREVIEWS.md`.

Later phases per the blueprint: Brain (retrieval + style profile), Shorts +
Caption agents, Clones module, thumbnail/quiz agents, posting automation.
