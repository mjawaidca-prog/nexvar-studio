# Acceptance fixtures — Section 3 Phase 1 (TEST DATA ONLY)

Everything here is **test data**. Every row is labelled `TEST — Section 3`,
lives under the single channel slug **`acceptance-test`**, and can be removed
in one step (bottom of this file) without touching production data. Never copy
fixture rows into a production channel.

- Fixture SQL: `supabase/seeds/acceptance_fixtures.sql` (idempotent —
  delete-then-insert inside the `acceptance-test` scope, fixed UUIDs)
- Acceptance instrument: the adopted Section 3 checklist
  (`AUDIT-section3-chatgpt.md`; source checklist §3.1 is Ren's prep homework)
- Schema target: `supabase/migrations/0001_schema_v1.sql` only

## Fixture inventory — state → job → checklist items

All jobs are on channel `acceptance-test`. Titles below are the exact seeded
titles (minus the shared `TEST — Section 3 · ` prefix).

| # | State | Job (fixed UUID suffix) | Exercises | Expected result |
|---|---|---|---|---|
| J1 | READY (script) | READY — Sourced Script Awaiting Tap 1 (`c…0001`) | F3–F6, S1–S3 | Script, tax year 2025 and both facts visible; Tap 1 available |
| J2 | READY (package) | READY — Complete Package Awaiting Tap 2 (`c…0002`) | P1–P3, P8, T3 | Complete package, `captionsStatus: ready`; Tap 2 available; Tap 1 current after the recompute step |
| J3 | BLOCKED | BLOCKED — Script With NO Linked Facts (`c…0003`) | F1 | Hold explained; **Tap 1 impossible** — no link, no review |
| J4 | BLOCKED (rule) | BLOCKED — Number Linked, Phase-Down RULE Not Linked (`c…0004`) | F2 | Gate holds for an unlinked rule, not only numbers |
| J5 | REVISED | REVISED — Script Edited After Tap 1 (`c…0005`) | S7 (S8 via tester script A) | Approval shows **VOID**; `approval_is_current(script) = false`; fresh review required |
| J6 | APPROVED | APPROVED — Both Taps Approved (`c…0006`) | S3, T3–T4, M3 | After recompute: both approvals current; status `package_approved`, **not** posted |
| J7 | FAILED | FAILED — Package Changes Requested, Captions Missing (`c…0007`) | I4, Q5, S5, T1 | Status `changes_requested`; producer note visible on the job and on the approval row; no approval exists |
| J8 | Package variant | PACKAGE VARIANT — SRT Removed / Captions Missing (`c…0008`) | P4 | Tap 2 blocked; missing captions explained (`captionsStatus: missing`) |
| J9 | Package variant | PACKAGE VARIANT — Placeholder Description (`c…0009`) | P6 | Description is the literal `[DESCRIPTION TBD]`; Tap 2 blocked |
| J10 | Package variant | PACKAGE VARIANT — Description Removed / Empty (`c…0010`) | P5 | Description is `""`; Tap 2 blocked; missing description explained |
| J11 | Package variant | PACKAGE VARIANT — Mismatched Captions From Older Revision (`c…0011`) | P7 | Mismatch **visible** (captions show the superseded 2024 figure $15,705 vs script $16,129); data-level block **not possible today** — see mismatch #2 |

Seeded facts (both on the test channel, tax year **2025**, source = CRA
T1-2025 Federal Worksheet, Form 5000-D1, line 30000; retrieved 2026-11-10;
amounts verified against the CRA worksheet text the same day):

- `test.bpa_2025_max` — number fact: federal basic personal amount maximum
  **$16,129** (line 23600 ≤ $177,882).
- `test.bpa_2025_phasedown_rule` — rule fact: phases down to a **$14,538**
  floor at line-23600 income of $253,414 or more.

The READY / BLOCKED jobs all carry the *same* script text, so the only
difference between J1, J3 and J4 is the fact links — that is what isolates
the Fact Registry gate. Deliberate absences: J3 has **zero** `job_facts`
rows; J4 links the number fact only.

NOT seeded (by design — they belong to other evidence, per §3.1): credit
ledger cases (L1–L7, from Ren's measured production records and the
production seed), blocked-render / rerender records (Q3/Q4/Q6, production
records), and the downloadable test pack / pilot evidence (M1–M6).

## How to load

Prerequisite: migration `0001_schema_v1.sql` applied (runbook step 2).

**Option A — Supabase SQL Editor (preferred):** paste the whole of
`supabase/seeds/acceptance_fixtures.sql` and Run. The file ends with
verification SELECTs — expect `jobs 11 · facts 2 · job_facts 19 ·
approvals 5`.

**Option B — psql:**

```bash
psql "$SUPABASE_DB_URL" -f supabase/seeds/acceptance_fixtures.sql
```

Load as the **postgres / service_role** role (SQL Editor does this
automatically). Do not load through the anon/authenticated client: the
fixture owner profile is a fixed UUID that is not a real `auth.users` row,
so the stub RLS owner policy on `channels` would reject the insert. That is
expected behaviour for operator-loaded fixtures, not a bug.

Then run the APPROVED-state recompute step below — **before** the
acceptance session, or J2/J6 will (correctly) read as not-current.

## APPROVED-state hash recompute (required post-load step)

The seeded approvals for J2 (script) and J6 (script + package) carry the
sentinel `content_hash = 'FIXTURE-HASH-TO-RECOMPUTE'`, because the SHA-256
of the final stored content cannot be precomputed inside the SQL file.
Recompute them with the schema's own helper — this doubles as a smoke test
of `public.content_hash()`:

```sql
update public.approvals a
   set content_hash = public.content_hash(a.stage, j)
  from public.jobs j
  join public.channels c on c.id = j.channel_id
 where a.job_id = j.id
   and c.slug = 'acceptance-test'
   and a.content_hash = 'FIXTURE-HASH-TO-RECOMPUTE';
-- Expected: UPDATE 3
```

The `WHERE` clause is load-bearing: it touches **only** sentinel rows in
the test scope. J5's stale approval
(`FIXTURE-STALE-HASH-DO-NOT-RECOMPUTE-…`) and J7's changes-requested row are
never matched — J5 must stay VOID forever; if it ever reads current, the
fixture (or the helper) is broken and the session stops.

Verify after recompute:

```sql
select public.approval_is_current('c0000000-0000-0000-0000-000000000002', 'script')  as j2_script,   -- expect true
       public.approval_is_current('c0000000-0000-0000-0000-000000000006', 'script')  as j6_script,   -- expect true
       public.approval_is_current('c0000000-0000-0000-0000-000000000006', 'package') as j6_package,  -- expect true
       public.approval_is_current('c0000000-0000-0000-0000-000000000005', 'script')  as j5_script;   -- expect FALSE (VOID by design)
```

## How to remove (complete teardown)

Run this block in the SQL Editor (it is §0 of the fixture file; re-running
the fixture file also runs it first, which is what makes loading
idempotent). It deletes **only** the `acceptance-test` scope:

```sql
delete from public.approvals
 where job_id in (select j.id from public.jobs j
                   join public.channels c on c.id = j.channel_id
                  where c.slug = 'acceptance-test');
delete from public.job_facts
 where job_id in (select j.id from public.jobs j
                   join public.channels c on c.id = j.channel_id
                  where c.slug = 'acceptance-test');
delete from public.jobs
 where channel_id in (select id from public.channels where slug = 'acceptance-test');
delete from public.facts
 where channel_id in (select id from public.channels where slug = 'acceptance-test');
delete from public.channels where slug = 'acceptance-test';
delete from public.profiles p
 where p.id = 'a0000000-0000-0000-0000-000000000001'
   and not exists (select 1 from public.channels c where c.owner_id = p.id);
```

Confirm removal: `select count(*) from public.channels where slug =
'acceptance-test';` → `0`. Production channels are untouched because every
statement is scoped by the test slug / the fixture profile UUID.

## Manual session cases that CANNOT be seeded

These are live-session behaviours, not data. Ren runs the setup; Muhammad
only observes and taps where marked. Each case: setup → steps → expected.

### Tester script A — Stale tab (S8, T7)

Setup (Ren): open J1's Script Review in **Tab A** and leave it open. In
**Tab B** (or via SQL), change J1's script — append the line
`[Revision — stale-tab test]` to `script_text` (or use the app's
simulate-edit control if present). Do not reload Tab A.

Steps:
1. Muhammad switches to Tab A (still showing the old revision).
2. Muhammad taps **Approve** in Tab A. **[Muhammad tap]**

Expected: the stale approval is **not** silently accepted. Either the tap
is refused with a "content changed — review the latest version" message, or
any approval it writes is immediately non-current
(`approval_is_current = false`). Muhammad is directed to the latest
revision and must review it fresh. Record PASS/FAIL for S8; repeat against
J2's Package Review for T7. Afterwards Ren removes the appended revision
line and re-runs the fixture file to restore clean state.

### Tester script B — Expired / signed-out session (A2, A3, A4)

Setup (Ren): copy the private URL of J1. In a second browser (or after
signing out in the first), make sure no valid session exists. For the
expired variant, Ren signs Muhammad in, then deletes/expires the session
from Supabase Dashboard → Authentication → Users (or waits out the token
and revokes refresh tokens) — Ren's hands only.

Steps:
1. Paste J1's URL while signed out. → A2.
2. Sign in when prompted. **[Muhammad tap]** → A3.
3. (Expired variant) With the session expired, open J1 and attempt an
   approval tap. **[Muhammad tap]** → A4.
4. Sign in again and reopen J1.

Expected: A2 — sign-in is required; no script/package content is exposed
while signed out. A3 — after sign-in the **same job** opens, with its
current status (return-to-same-job). A4 — **no false approval success**:
the tap fails or is blocked, and after re-sign-in the job's confirmed
status shows no approval was recorded (cross-check:
`approval_is_current(J1, 'script')` unchanged in the SQL Editor).

### Tester script C — Failed save (S9)

Setup (Ren): open J1's Script Review signed in. Ren makes the save fail in
a controlled way — preferred: browser DevTools → Network → **Offline**
checked (Ren drives DevTools). Fallback: Ren pauses the Supabase project /
points the local app at an unreachable backend in a local build. Production
data is never touched: use the local app or the fixture job only.

Steps:
1. With the failure condition active, Muhammad taps **Approve**. **[Muhammad tap]**
2. Ren restores connectivity.
3. Muhammad refreshes J1; Ren checks the approvals table in SQL Editor.

Expected: the card shows **failure or an uncertain outcome — never
success**. After refresh, the confirmed saved state is checkable and
truthful: either no approval row exists for that tap (status unchanged) or
exactly one exists and the UI matches it. A success banner with no
matching row, or a row with no visible confirmation after refresh, is a
FAIL for S9.

### Also manual (quick, no script needed)

- **A5** — phone-width view of J2's Package Review card: text and decision
  buttons readable, nothing covered or cut off.
- **I5** — empty review list: after fixture teardown (above), open the
  inbox filtered to the test channel: it must say nothing needs review and
  still offer access to work in progress.

## Schema mismatches hit while writing these fixtures (for the data agent)

Full detail in the runbook handoff; summary:

1. **`channels.owner_id` is NOT NULL → fixtures need a `profiles` row**, and
   `approvals.decided_by` FKs to `profiles` too. The production seed faces
   the same constraint for its pre-auth placeholder owner. Fixture profile
   uses a fixed UUID + `.test` email so it can never be confused with the
   bound production owner.
2. **Package shape cannot represent P4/P7/P10 faithfully.** `lib/types.ts`
   `PackageInfo` (mirrored in the `jobs.package` jsonb) has only
   `captionsStatus: 'ready' | 'missing'` — no SRT artefact/reference, no
   caption revision/hash, no chapters, tags or pinned-comment fields. So:
   "SRT removed" collapses into `captionsStatus: 'missing'` (J8);
   "mismatched captions" (J11) can only be recorded in an extra jsonb key
   the app ignores — there is **no data-level gate** for P7 today, and the
   SQL `content_hash('package', …)` covers whatever jsonb is stored while
   the app-side scaffold hash uses `JSON.stringify(packageInfo)` field
   order, so scaffold and SQL hashes for the same package will differ
   (known scaffold-vs-prod divergence; prod is SQL-authoritative).
3. **No `failed` job status.** The 0001 `job_status` enum has no
   `failed`/`blocked` value; FAILED is seeded as `changes_requested` (J7)
   and BLOCKED is a `script_review` job whose gate state lives in
   `job_facts` absence + `status_note`, not in the status column. I4/I5/Q5
   wording ("blocked or failed job explains the issue") is carried by
   `status_note` text only.
4. **`approval_is_current` picks the latest approval by `decided_at`**
   (`max(decided_at)`), so fixture approvals use distinct timestamps per
   (job, stage); ties would make "latest" ambiguous.
