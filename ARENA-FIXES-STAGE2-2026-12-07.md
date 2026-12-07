# Arena hardening — Stage 2 (Dec 7, 2026)

Stage 1 (live RLS verification + tightening) is migration
`supabase/migrations/0007_rls_tightening.sql`, applied live Dec 7, 2026
after snapshotting the pre-change policies to
`supabase/snapshots/2026-12-07-pre-0007-policies.json`. Headline: the
`agent_runs` stub policy (`using (true)` for the public role, full
anon+authenticated grants) was genuinely open while public sign-up was
enabled; profiles also allowed role self-assignment (default `'owner'`
plus column grants), which unlocked the owner-only ledger policies. All
tightened and verified by read-back; the role-guard trigger was proven
end-to-end under an impersonated end-user session. Auth sign-up was left
enabled deliberately — after 0007 a stray sign-up is powerless
(profile defaults to `producer`, cannot self-promote). Disabling sign-up
remains an open recommendation for Muhammad.

This stage (code) implements the rest of Arena's order:

- **(a) Open redirect** — done in the quick fixes (see
  `ARENA-FIXES-QUICK-2026-12-07.md`): shared `lib/safe-next.ts`, 21 checks.
- **(b) Fail closed** — quick fixes made the supabase backend throw when
  its keys are missing. This stage adds the explicit mock flag:
  `getSupabaseBackend()` now also throws in a production runtime when the
  backend is not `supabase` unless `STUDIO_ALLOW_MOCK=1`. Runtime-verified
  in three states: backend=supabase/no keys → 500 "Studio is not
  configured…"; production/no backend/no flag → 500 "Refusing to serve
  the mock store in production…"; production + `STUDIO_ALLOW_MOCK=1` →
  200 mock. CI sets the flag for its build step. Middleware stays a
  pass-through when unconfigured BY DESIGN — non-public env vars are
  compiled away in the Next 16 Edge bundle, so the data layer (Node
  runtime) is the guarantee; documented in `middleware.ts`.
- **(c) Transactional approval gates** — migration
  `supabase/migrations/0008_approval_gates_and_manifests.sql` adds
  `jobs.revision` and the `record_decision()` RPC: row lock, ownership,
  state machine, Tap 1 requires non-empty script + ≥1 linked fact, Tap 2
  requires package + captions ready + current Tap 1 + a bound release
  manifest; approval insert + status change + revision bump are one
  transaction. `sbRecordDecision` now calls the RPC and returns a
  `DecisionResult`; `handleDecision` surfaces refusals on the review
  pages (`?error=` alert card) instead of ignoring the result.
  `buildPostingPack` additionally requires a current Tap 1. SHA-256
  app↔SQL hash parity untouched (hash-parity suite 24/24).
- **(d) Atomic write-back** — `apply_agent_draft()` RPC (service-role
  only): script update + `agent_runs` insert in one transaction, guarded
  by expected job revision + base script hash when a script write is
  pending (run-only writes are never refused, so the run log can't be
  lost). `invoke.ts` stamps every draft with its base hash/revision;
  `writeback.ts` makes exactly one RPC call.
- **(e) Release manifest** — `release_manifests` table (immutable: no
  update/delete policies + a trigger that refuses even for the owner
  role) and `lib/release-manifest.ts`. Design choice: the existing
  7-field package hash is KEPT for display/void semantics; the manifest
  is the additional release record Tap 2 stands behind — full SHA-256 of
  every finished file (video, captions, cover, QC/alignment reports)
  harvested from the hashes the execution plane already records in the
  package extras, plus the current script and package hashes. Posting
  metadata stays outside the manifest. `sbEnsureReleaseManifest` runs
  before a Tap 2 approval and refuses when no file hashes are recorded.
- **(f) Housekeeping** — `npm test` (suite runner, 9 suites),
  `npm run lint` (eslint flat config; 0 errors — two documented
  exceptions: dated `cleanup-*` operator scripts out of scope, and the
  mount-time URL-param pattern in the two auth pages), `npm run
  typecheck`; GitHub Actions CI (lint + typecheck + tests + build on
  Node 24); `next`/`react`/`react-dom` pinned to the installed
  16.4.6 / 19.3.1 / 19.3.1 and `engines.node >=22` declared; production
  voice drift fixed as versioned config (`PRODUCTION_VOICE_VERSION = 2`,
  "Jawaid Muhammad — Energetic Dec 6", id recorded); stale README
  deployment statements updated.

## Verification (all Dec 7, 2026)

- SQL assertion suites against the LIVE database, both ALL PASS, zero
  residue (rolled back): `tests/approval-gates/assert-in-postgres.sql`,
  `tests/approval-gates/assert-manifest-trigger.sql` (see their README).
- `npm test`: 9/9 suites pass. `npx tsc --noEmit`: clean.
  `npm run lint`: 0 errors (4 pre-existing warnings). `next build`:
  passes, including in the no-keys CI configuration.
- Two wave34 fixtures were updated to the new rules (voice lock; the
  publishing fixtures now carry a current Tap 1, plus a new check that a
  current Tap 2 does NOT rescue a void Tap 1).

## Not in this stage (Arena items left open, deliberately)

Database-issued production authorization tokens for the recorded
pipeline; claim-to-fact checklist + fact-evidence snapshotting; the
append-only credit-ledger event redesign (Dec 29 re-baseline decision is
Muhammad's); Fact Registry UI; Vercel Hobby commercial-use question;
backup/restore documentation; disabling public sign-up (recommended).
