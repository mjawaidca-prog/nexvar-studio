# Nexvar Studio — Go-Live Runbook

**Who runs this:** Ren executes every step. Steps marked **[Muhammad tap]**
are the only ones needing Muhammad's hands (a sign-in, a purchase, an
approval tap). Everything else is Ren, in order. Do not skip ahead: each
step's verification must pass before the next step starts.

**End state:** the live app at Vercel, on Supabase, with Episode 1 carried
through it end-to-end (runbook step 9) — that is the Phase 1 exit.

**At every stage until step 9 passes:** the manual pipeline (workspace
production + the manual production log) remains the system of record. The
app is additive; nothing in the manual pipeline depends on it. See step 10.

---

## 1. Preconditions

Already true — verify, don't redo:

- ✅ **Supabase project EXISTS** (created by the browser task; creating a
  project is **not** a runbook step):
  - Name: `nexvar-studio`
  - Project ref: `fjihuucawmqyosxrxvee`
  - Region: `ca-central-1` (Canada Central)
  - Plan: Free · Status: Healthy
  - API URL: `https://fjihuucawmqyosxrxvee.supabase.co`
- ☐ Repo state: `supabase/migrations/0001_schema_v1.sql` present; if a
  `0002_*.sql` (RLS tightening) has landed, it is applied in step 2 as well.
- ☐ Production seed file present (data agent's deliverable under
  `supabase/seeds/`), and acceptance fixtures present at
  `supabase/seeds/acceptance_fixtures.sql` with
  `fixtures/acceptance/README.md`.
- ☐ `.env.example` present at project root (names only — no values anywhere
  in the repo).
- ☐ **Keys in hand (separate config step):** the publishable (anon) key and
  the secret key live in the project's Settings → API page; Ren retrieves
  them through the browser and places them in the env file as a separate
  step — migration application and key placement are pure config steps.
  Nothing in this runbook prints, commits or chats a key value.
- ☐ **[Muhammad tap — later, step 8 only]** Vercel Pro (~$20/mo): a
  monetised channel cannot run on Vercel Hobby (non-commercial terms). It
  is needed **only at the deploy step** — nothing before step 8 waits on it.

## 2. Apply migrations

Order: `0001_schema_v1.sql` first, then `0002_*.sql` **if present** (RLS
tightening). Never edit an applied migration; fixes go in a new migration.

**How (either route):**

- *SQL Editor (simplest):* Supabase Dashboard → project `nexvar-studio` →
  SQL Editor → paste the full migration file → Run. Repeat for 0002.
- *CLI:* `supabase link --project-ref fjihuucawmqyosxrxvee` then
  `supabase db push` (applies pending migrations in filename order).

**Verify (SQL Editor):**

```sql
-- Tables exist (expect: profiles, channels, facts, jobs, job_facts,
-- approvals, subscription_periods, credit_ledger)
select tablename from pg_tables where schemaname = 'public' order by 1;

-- content_hash smoke test (expect a 64-char hex string, no error)
select public.content_hash('script', j)
  from public.jobs j limit 1;   -- (on an empty jobs table use any seeded row after step 4)

-- approval_is_current smoke test (expect: returns a boolean, no error)
select public.approval_is_current('00000000-0000-0000-0000-000000000000'::uuid, 'script');
-- expect: false (no such job) — the point is the function runs.
```

Pass = all 8 tables listed, both functions execute. If 0001 was already
applied by an earlier attempt, re-running it errors on existing objects —
that means "already applied", verify with the queries above instead of
forcing it.

## 3. RLS verification checks

Target state (the go-live bar, per the 0001 header TODO): anon sees
nothing; a signed-in user sees only their own data; approvals are
insert-only for the owner; the credit ledger is append-only.

> ⚠️ **Stub warning:** as authored, 0001 ships *stub* policies
> (authenticated read/write on most tables, approvals `for all`). If no
> 0002 tightening migration exists yet, checks (b)–(d) below will FAIL —
> that is a **stop**: do not proceed to step 5 until the tightening lands.
> The checks are how you prove it landed.

Run in the SQL Editor, inside a transaction you roll back. Simulate roles
with `set local role …` and, for the authenticated case, set the JWT
claims to Muhammad's auth uid (from Dashboard → Authentication → Users,
after step 6's first sign-in — or run this step after step 6 if no uid
exists yet):

```sql
begin;
select set_config('request.jwt.claims',
  '{"sub": "<MUHAMMAD_AUTH_UID>", "role": "authenticated"}', true);

-- (a) As anon → everything denied
set local role anon;
select count(*) from public.jobs;        -- expect: error (permission denied) or 0 rows under RLS
select count(*) from public.credit_ledger; -- expect: denied / 0
set local role postgres;

-- (b) As Muhammad (authenticated, owner) → own data only
set local role authenticated;
select count(*) from public.channels;    -- expect: only channels he owns
insert into public.jobs (channel_id, kind, title)  -- a channel he does NOT own
  values ('<OTHER_OWNER_CHANNEL_ID>', 'lesson', 'rls probe');  -- expect: RLS rejection
set local role postgres;

-- (c) Approvals insert-only: owner can INSERT an approval…
set local role authenticated;
insert into public.approvals (job_id, stage, content_hash, decision, decided_by)
  values ('<OWN_JOB_ID>', 'script', 'rls-probe', 'approved', '<MUHAMMAD_AUTH_UID>');  -- expect: success
update public.approvals set note = 'tamper' where content_hash = 'rls-probe';           -- expect: 0 rows / denied
delete from public.approvals where content_hash = 'rls-probe';                          -- expect: 0 rows / denied
set local role postgres;

-- (d) Ledger append-only
set local role authenticated;
insert into public.credit_ledger (period_id, label, credits_delta, balance_after)
  values ('<PERIOD_ID>', 'rls probe', 0, 0);        -- expect: success (append)
update public.credit_ledger set label = 'tamper' where label = 'rls probe';  -- expect: 0 rows / denied
delete from public.credit_ledger where label = 'rls probe';                  -- expect: 0 rows / denied
set local role postgres;

rollback;  -- probes never persist
```

Pass = every expectation met. Any unexpected success is a FAIL — stop and
fix policies before continuing.

## 4. Production seed

1. Run the production seed (data agent's file under `supabase/seeds/`) in
   the SQL Editor / `psql`, exactly as its own header instructs.
2. **Verify:**
   - Ledger: latest `credit_ledger.balance_after` = **663** (800 pool −
     137 measured spend, period renewing 2026-11-29).
   - Episode 7 job present with status **`posted`** (shown as PUBLISHED —
     publish approved Nov 9, 2026), its package and both approvals seeded.
   - The seed's placeholder owner profile exists, ready for the binding in
     step 6. **Do not hand-edit the placeholder** — binding is step 6.

```sql
select balance_after from public.credit_ledger order by created_at desc limit 1;  -- expect 663
select title, status from public.jobs where title ilike '%Intercompany%';          -- expect Ep 7 · posted
```

## 5. Wire environment variables

Names come from **`.env.example`** (project root) — this runbook names
them only; values never appear here, in chat, or in git.

| Variable | Where the value comes from | Where it goes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | The project API URL (step 1) | `.env.local` + Vercel env |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Settings → API — publishable (anon) key | `.env.local` + Vercel env |
| `SUPABASE_SERVICE_ROLE_KEY` | Settings → API — secret key | `.env.local` + Vercel env (server-only; **never** `NEXT_PUBLIC_`, never in the browser) |
| `STUDIO_DATA_BACKEND` | Set to `supabase` (was `mock`) | `.env.local` + Vercel env |
| `NEXT_PUBLIC_STUDIO_AUTH_METHOD` | `magic_link` (settled default) | `.env.local` + Vercel env |
| `NEXT_PUBLIC_SITE_URL` | Local: `http://localhost:3000`; production: the Vercel origin (fill at step 8, then redeploy) | `.env.local` + Vercel env |

Key placement is the separate config step from step 1: Ren retrieves the
publishable (anon) key and the secret key from the project's Settings →
API page through the browser and places them in the env file.

Also in Supabase: Dashboard → Authentication → URL Configuration — add the
site URL(s) above to the allowed redirect URLs, or magic links will land
nowhere.

**Hard rule:** `HEYGEN_API_KEY` stays **UNSET** in every environment
(local and Vercel). A stray key silently switches renders to the pay-go
API balance instead of Muhammad's OAuth plan session. Verify it is absent
before deploy (`vercel env ls` / local env check — names only).

Local smoke check: run the app locally with `STUDIO_DATA_BACKEND=supabase`
and confirm the inbox reads the seeded Ep 7 from Supabase (not the mock
store) before touching Vercel.

## 6. First sign-in + owner binding — [Muhammad tap]

1. **[Muhammad tap]** Muhammad opens `/signin`, enters his email, clicks
   the magic link in the email. He is now an `auth.users` row.
2. Ren takes his auth **uid** (Dashboard → Authentication → Users) and runs
   the production seed's **owner-binding step** exactly as the seed file
   specifies (it re-points the placeholder profile / channel ownership at
   the real uid). Verify:

```sql
select c.slug, c.owner_id from public.channels c;   -- owner_id = Muhammad's auth uid on every production channel
select id, email from public.profiles;              -- the bound profile id = the same uid
```

3. **Sign-in acceptance checks (from Section 3 §3.2):**
   - **A2** — Sign out, reopen a copied private job link → sign-in
     required, no private content exposed.
   - **A3** — Open the job link signed out, then sign in → the **same
     job** opens after sign-in, with its current status
     (return-to-same-job).
   - **A4** — Expired-session case: use fixtures README *Tester script B*;
     an approval attempt on an expired session must produce **no false
     approval success**, and after re-sign-in the confirmed status is
     clear.
   - (A1 is the sign-in itself; A5 is checked in step 7's session.)

Pass = binding verified in SQL **and** A2–A4 behave as above.

## 7. Acceptance fixtures + Section 3 session

1. Load fixtures (SQL Editor): run `supabase/seeds/acceptance_fixtures.sql`
   in full — expect the verification SELECTs to report
   `jobs 11 · facts 2 · job_facts 19 · approvals 5`.
2. Run the **hash recompute UPDATE** from `fixtures/acceptance/README.md`
   (expect `UPDATE 3`), then its 4-way `approval_is_current` verification
   (J2 script true; J6 script + package true; J5 script **false** — VOID
   by design).
3. Run the Section 3 session with Muhammad **[Muhammad taps: the approval
   taps and checks the session calls for]**, working the checklist against
   the fixture jobs (mapping table in the fixtures README) plus the three
   manual tester scripts (stale tab, expired session, failed save).
   Record every item PASS / FAIL / NOT TESTED with job + version on any
   fail — a missing case is NOT TESTED, never an assumed pass.
4. **Remove the fixtures** (teardown block in the fixtures README);
   confirm `acceptance-test` channel count = 0. Production data must be
   byte-for-byte what step 4 left.

Pass = checklist fully run; any FAIL returns the build for fixes and the
session re-runs for the failed IDs only.

## 8. Deploy to Vercel — [Muhammad tap first]

1. **[Muhammad tap]** Muhammad upgrades the Vercel account/project to
   **Pro** (~$20/mo). Nothing deploys before this tap.
2. Ren links the project (`vercel link`), sets the production env vars
   from step 5 (with `NEXT_PUBLIC_SITE_URL` = the production origin), and
   confirms `HEYGEN_API_KEY` is **absent** from the Vercel env list.
3. Deploy: `vercel --prod` (or git-push deploy if the repo is connected —
   production branch per the project's Vercel settings).
4. Add the production origin to Supabase Authentication → URL
   Configuration redirect URLs; if `NEXT_PUBLIC_SITE_URL` changed,
   redeploy so the build picks it up.
5. **Production smoke test** (signed in as Muhammad):
   - `/` loads; `/signin` magic-link flow completes on the live origin.
   - `/inbox` lists Ep 7 (posted) and Ep 1 (awaiting Tap 1) from Supabase.
   - `/jobs/<ep7-id>` shows the real Ep 7 script, package and both
     approvals current.
   - `/jobs/<ep7-id>/script` and `/jobs/<ep7-id>/package` render; approval
     states match `approval_is_current` in SQL.
   - `/ledger` shows pool 800, balance **663**, renewal 2026-11-29.
   - Signed-out visit to a job URL redirects to sign-in (A2 on prod).

Pass = every smoke item matches the database. Any mismatch = fix forward
or roll back per step 10; do not start step 9 on a lying UI.

## 9. Episode 1 through the live app — Phase 1 exit

One real episode, end-to-end, no manual-pipeline shortcuts:

1. **Facts** — Ep 1's facts already ride in the production seed / are
   entered in the Fact Registry; confirm every script claim is linked
   (no link, no review).
2. **Tap 1** — **[Muhammad tap]** Muhammad approves the Ep 1 script in the
   live app. Ren verifies the approval row + hash currency in SQL.
3. **Ren claims the job** — set `claimed_by` (execution plane claim), run
   production exactly as the manual pipeline does today (HeyGen plan
   session / OAuth only, one render at a time), and write each **measured**
   credit delta to `credit_ledger` as it happens.
4. **Package** — Ren lands the finished package on the job (title,
   description, captions ready — captions and a real description are
   gates, not niceties).
5. **Tap 2** — **[Muhammad tap]** Muhammad approves the package.
6. **Manual post** — **[Muhammad tap]** Muhammad posts it himself
   (Phase 1 posting is manual); Ren verifies the live link within one
   business day and records it.
7. Confirm the cost is visible: Ep 1's ledger entries sum to the measured
   render spend, and the balance moved by exactly that.

Pass = **Phase 1 exit**: one real lesson through the app, both taps,
manually published, Ren-verified, cost visible (checklist M4–M6).

## 10. Rollback — at every stage

**Standing rule:** until step 9 passes, the manual pipeline (workspace
production + the manual production log) is the system of record. The app
is additive — no manual process reads from it, so falling back loses
nothing and corrupts nothing.

- **Steps 2–4 fail (migrations/seed):** fix forward with a new migration,
  or wipe and re-apply: the database holds no unique production truth yet
  (Ep 7 and the ledger originate from the manual records). Manual pipeline
  unaffected.
- **Steps 5–6 fail (env/auth/binding):** set `STUDIO_DATA_BACKEND=mock`
  locally to keep developing; production work continues manually. Re-run
  binding — never hand-merge profiles.
- **Step 7 fails (acceptance):** fixtures are removed by the teardown
  block (slug-scoped; production untouched). Build returns for fixes;
  manual pipeline continues.
- **Step 8 fails (deploy):** disable the app without data loss —
  `vercel rollback` to the previous deployment, or remove the production
  domain / pause the Vercel project. Supabase data stays intact and
  exportable (`supabase db dump` / SQL Editor) at all times; nothing in
  the manual pipeline ever pointed at the app.
- **Step 9 fails mid-episode:** finish that episode through the manual
  pipeline exactly as Ep 7 was produced, log it manually, and treat the
  app run as a failed test — the episode is not blocked by the app.
- **After step 9 passes:** the app becomes the control plane of record;
  the manual log is kept as the archive/backup, and rollback from then on
  means "app down → produce manually and backfill", never data loss.

**Never** roll back by deleting Supabase tables or the project: the
project (`fjihuucawmqyosxrxvee`) and its data are the durable asset; the
deploy is the disposable layer.
