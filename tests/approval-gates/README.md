# Approval-gate SQL assertion suites (migration 0008)

These suites assert the transactional approval gates, the release-manifest
immutability trigger, and the atomic write-back RPC **against a live
Supabase project**. They are NOT part of `npm test` (which is plain-node
only) — run them deliberately, e.g. after applying a new migration.

- `assert-in-postgres.sql` — end-user path: impersonates the owner via
  JWT claims under `set local role authenticated`. Asserts Tap 1 is
  refused with no linked facts ("no link, no script review") and succeeds
  after linking; Tap 2 is refused with no package, missing captions, and
  no bound release manifest, and succeeds with one; manifests cannot be
  altered or deleted by an end-user role; a stranger (valid login, no
  profile) cannot record a decision. Everything runs inside one
  transaction that ROLLS BACK — no production residue.
- `assert-manifest-trigger.sql` — superuser path (RLS bypassed, so the
  trigger is the only barrier): manifest UPDATE and DELETE are refused;
  `apply_agent_draft` happy path writes script + run row and bumps the
  job revision; a stale revision is refused ("revision conflict"); a
  stale base script hash is refused ("script changed since the draft was
  generated"). Also rolled back.

Run (Management API SQL runner, Muse Studio access connection):

```
python3 ~/workspace/custom-connectors/custom.supabase-nexvarlab/bin/supa.py \
  query fjihuucawmqyosxrxvee tests/approval-gates/assert-in-postgres.sql
```

Both suites end by raising an exception with an `ALL PASS` marker on
success (the runner reports it as an error payload — that IS the pass
signal; any earlier assertion failure names the failed check instead).
First run: Dec 7, 2026 — both suites ALL PASS against the live project.
