# Nexvar Studio — control plane (Phase 0 + Phase 1 vertical slice)

The web app from `~/workspace/video-production/BLUEPRINT-FINAL.md`: an approval
inbox, a job queue, a fact registry, and a credit ledger for Muhammad Jawaid's
video production — the CloneIQ-style control panel that sits on top of the
production pipeline Ren already runs by hand (see
`~/workspace/video-production/STUDIO-COMPLETION-PLAN.md`).

**Status: wired and ready, awaiting project keys + deploy.** The go-live
program has landed in code: a Supabase data layer sits behind the
`STUDIO_DATA_BACKEND` flag (the in-memory mock remains the no-keys fallback),
sign-in is real Supabase Auth (magic-link by default; password by config),
and content hashing is SHA-256 with app ↔ SQL parity. Production seed data
and acceptance fixtures live under `supabase/seeds/`, and the step-by-step
operator path is `GO-LIVE-RUNBOOK.md`.

**Nothing is deployed yet.** The Supabase project **exists** (created
Nov 10, 2026: **"nexvar-studio"**, ref `fjihuucawmqyosxrxvee`, region
ca-central-1 / Canada Central, Free plan, Healthy; API URL
`https://fjihuucawmqyosxrxvee.supabase.co`) — but its **API keys are not yet
retrieved**: the publishable (anon) key and the secret key live in the
project's Settings → API page, and Ren will fetch them through the browser
and place them in the env file as a separate step. With no keys configured
the app still runs exactly as the local scaffold did — mock data, no spend.
Nothing here spends HeyGen credits or posts anything.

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
| Deployment | **Not deployed** — `vercel.json` is ready; awaiting keys + Muhammad's Vercel Pro tap |

## Remaining steps to go live (in order)

The full operator path, with exact clicks and checks, is
**`GO-LIVE-RUNBOOK.md`** — follow it; this is only the outline.

1. **Supabase project — CREATED** (Nov 10, 2026): "nexvar-studio", ref
   `fjihuucawmqyosxrxvee`, ca-central-1 (Canada Central), Free plan,
   Healthy (note: Free pauses when idle off-season; Pro is $25/mo if that
   ever bites). Apply the migrations in `supabase/migrations/`, then load
   the production seed + acceptance fixtures from `supabase/seeds/`.
2. **Retrieve the keys, then paste them into env** — the publishable
   (anon) key and the secret key are **not yet retrieved**; they live in
   the project's **Settings → API** page, and Ren fetches them through the
   browser and places them as a separate step (pure config). Then set
   `NEXT_PUBLIC_SUPABASE_URL` (already recorded in `.env.example`),
   `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`
   locally in `.env.local` and in Vercel for the deployment. Set
   `STUDIO_DATA_BACKEND=supabase`, `NEXT_PUBLIC_SITE_URL` to the deployed
   origin, and register that origin as an allowed Auth redirect URL.
3. **Vercel Pro — Muhammad's tap.** ⚠️ **Vercel Hobby is non-commercial**:
   a monetised channel needs **Vercel Pro (~$20/mo)**. That purchase is
   **Muhammad's decision** — nothing to buy until he says go.
4. **Deploy** to Vercel (`vercel.json` already pins framework `nextjs`;
   all other settings are Vercel's Next.js defaults).
5. **Section 3 acceptance session** — run the acceptance fixtures from
   `supabase/seeds/` against the live deployment per `GO-LIVE-RUNBOOK.md`
   Section 3: sign-in (magic link), hash-parity check, both approval taps,
   VOID-on-edit, captions gate, and ledger balance.
6. **Episode 1 through the live app** — Phase 1 exit: one real episode
   flows end-to-end through the deployed app — facts → script tap →
   render → package tap → posted — with its cost visible in the ledger.
   (Episode 7 already did this by hand; the app run is the formality.)

Later phases per the blueprint: Brain (retrieval + style profile), Shorts +
Caption agents, Clones module, thumbnail/quiz agents, posting automation.
