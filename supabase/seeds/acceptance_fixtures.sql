-- ============================================================================
-- ACCEPTANCE FIXTURES — NOT PRODUCTION DATA — safe to delete by channel slug
-- 'acceptance-test'.
--
-- Nexvar Studio — Section 3 Phase 1 acceptance fixtures (Ren's prep homework,
-- AUDIT-section3-chatgpt.md §3.1). Every row is labelled "TEST — Section 3",
-- lives under the single test channel slug 'acceptance-test', and uses fixed
-- UUIDs so the file is IDEMPOTENT: the teardown block below deletes the whole
-- fixture scope (by channel slug) before re-inserting.
--
-- HOW TO LOAD: Supabase Dashboard → SQL Editor → paste this whole file → Run.
-- (Or: psql "$SUPABASE_DB_URL" -f supabase/seeds/acceptance_fixtures.sql)
-- Load it as the postgres / service_role role (SQL Editor does this). Do NOT
-- load it through the anon/authenticated client: the fixture profile id is a
-- fixed UUID that is not any real auth user, so RLS owner policies would
-- reject the channel insert. That is expected — fixtures are operator-loaded.
--
-- HOW TO REMOVE: run ONLY the teardown block (section 0) — it deletes every
-- fixture row and nothing else. It is also reproduced in
-- fixtures/acceptance/README.md.
--
-- ONE POST-LOAD STEP: the APPROVED fixture (job …006) and the script approval
-- on the READY-PACKAGE fixture (job …002) carry the sentinel content_hash
-- 'FIXTURE-HASH-TO-RECOMPUTE' because a SHA-256 of the final stored content
-- cannot be precomputed inside this file. After loading, run the documented
-- recompute UPDATE in fixtures/acceptance/README.md — it uses the schema's
-- own public.content_hash() helper, so it doubles as a smoke test of it.
-- The REVISED fixture's approval (job …005) deliberately carries a stale
-- literal hash and must NEVER be recomputed — that mismatch is the test.
--
-- Schema target: supabase/migrations/0001_schema_v1.sql ONLY. Known shape
-- gaps this file works around are listed in fixtures/acceptance/README.md
-- ("Schema mismatches") — notably: package JSON has no field for chapters,
-- tags, pinned comment or an SRT artefact, so captions states beyond
-- captionsStatus 'ready' | 'missing' cannot be represented in data.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 0. TEARDOWN (idempotency + removal). Order matters: approvals and
--    job_facts also cascade from jobs, but delete explicitly so the block
--    stands alone as the removal procedure. facts.channel_id and
--    channels.owner_id have NO cascade, so facts go before the channel and
--    the channel goes before the fixture profile.
-- ---------------------------------------------------------------------------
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
-- Fixture profile is removed only if nothing else owns channels through it
-- (by construction only the test channel ever does).
delete from public.profiles p
 where p.id = 'a0000000-0000-0000-0000-000000000001'
   and not exists (select 1 from public.channels c where c.owner_id = p.id);

-- ---------------------------------------------------------------------------
-- 1. Fixture owner profile + test channel
--    (channels.owner_id is NOT NULL → a profile row is unavoidable; it is a
--    fixed-UUID, .test-domain fixture identity, never a real auth user.)
-- ---------------------------------------------------------------------------
insert into public.profiles (id, email, display_name, role)
values (
  'a0000000-0000-0000-0000-000000000001',
  'acceptance-test@nexvarlab.test',
  'TEST — Section 3 Fixture Owner (not a real user)',
  'owner'
);

insert into public.channels (id, slug, name, platform, owner_id, style_profile)
values (
  'a0000000-0000-0000-0000-000000000002',
  'acceptance-test',
  'TEST — Section 3 Acceptance Test Channel',
  'youtube',
  'a0000000-0000-0000-0000-000000000001',
  '{"fixture": true, "note": "TEST — Section 3 acceptance fixtures. Not a real channel."}'::jsonb
);

-- ---------------------------------------------------------------------------
-- 2. Facts — sourced pair used by the READY fixtures.
--    Known tax year: 2025 (federal). Source: CRA T1-2025 Federal Worksheet
--    (Form 5000-D1), Line 30000 — Basic personal amount. Amounts verified
--    against the CRA worksheet text on 2026-11-10: line 23600 ≤ $177,882 →
--    $16,129 on line 30000; ≥ $253,414 → $14,538.
-- ---------------------------------------------------------------------------
insert into public.facts
  (id, channel_id, fact_key, statement, value, tax_year, source_url, source_excerpt, retrieved_on)
values
(
  'b0000000-0000-0000-0000-000000000001',
  'a0000000-0000-0000-0000-000000000002',
  'test.bpa_2025_max',
  'TEST — Section 3 · Federal basic personal amount (maximum), tax year 2025, claimed on line 30000',
  '$16,129',
  2025,
  'https://www.canada.ca/content/dam/cra-arc/formspubs/pbg/5000-d1/5000-d1-fill-25e.pdf',
  'CRA T1-2025 Federal Worksheet (5000-D1), Line 30000 – Basic personal amount: "If the amount from line 23600 of your return is: $177,882 or less, enter $16,129 on line 30000 of your return; $253,414 or more, enter $14,538 on line 30000 of your return." (maximum $16,129)',
  '2026-11-10'
),
(
  'b0000000-0000-0000-0000-000000000002',
  'a0000000-0000-0000-0000-000000000002',
  'test.bpa_2025_phasedown_rule',
  'TEST — Section 3 · Rule: the 2025 federal basic personal amount phases down between net income $177,882 and $253,414 (line 23600), from $16,129 to a $14,538 floor',
  'Phases down $16,129 → $14,538 over line-23600 income $177,882–$253,414',
  2025,
  'https://www.canada.ca/content/dam/cra-arc/formspubs/pbg/5000-d1/5000-d1-fill-25e.pdf',
  'CRA T1-2025 Federal Worksheet (5000-D1), Line 30000 calculation: base amount plus supplement amount, reduced as line 23600 rises above the $177,882 income threshold, to a minimum of $14,538 at $253,414 or more (maximum $16,129).',
  '2026-11-10'
);

-- ---------------------------------------------------------------------------
-- 3. Jobs — one per Section 3 state/case. Title AND status_note carry the
--    "TEST — Section 3" label and the state exercised.
--    Package JSON keys match lib/types.ts PackageInfo (camelCase) exactly.
-- ---------------------------------------------------------------------------

-- J1 · READY (script) — fully sourced, awaiting Tap 1. [F3–F6, S1–S3]
insert into public.jobs
  (id, channel_id, kind, title, status, script_text, script_summary, package, claimed_by, status_note, created_at, updated_at)
values (
  'c0000000-0000-0000-0000-000000000001',
  'a0000000-0000-0000-0000-000000000002',
  'lesson',
  'TEST — Section 3 · READY — Sourced Script Awaiting Tap 1 (Basic Personal Amount, 2025)',
  'script_review',
  $fx$S1 · HOOK (avatar, full screen)
"For 2025, the federal basic personal amount is up to $16,129 — the first slice of income the federal government does not tax."

S2 · THE RULE (screen: CRA Federal Worksheet, line 30000)
Claim it on line 30000. The full $16,129 applies while your net income on line 23600 is $177,882 or less; above that it phases down to a floor of $14,538 at $253,414.

S3 · CLOSE (avatar, full screen)
"Check your own line 30000 against the worksheet before you file."$fx$,
  'TEST — Section 3 fixture: complete, fully sourced script (number + rule both fact-linked, tax year 2025) awaiting Tap 1.',
  null,
  'Ren (execution plane) — TEST fixture claim',
  'TEST — Section 3 · State: READY. Exercises F3–F6 (sourced script + fact detail), S1–S3 (Tap 1 on a ready script). Both script claims are fact-linked; Tap 1 must be available.',
  '2026-11-10T08:00:00-06:00', '2026-11-10T08:00:00-06:00'
);

-- J2 · READY (package) — script approved (sentinel hash), complete package
--    with captions ready, awaiting Tap 2. [P1–P3, P8, T3]
insert into public.jobs
  (id, channel_id, kind, title, status, script_text, script_summary, package, claimed_by, status_note, created_at, updated_at)
values (
  'c0000000-0000-0000-0000-000000000002',
  'a0000000-0000-0000-0000-000000000002',
  'lesson',
  'TEST — Section 3 · READY — Complete Package Awaiting Tap 2 (Captions Ready)',
  'package_review',
  $fx$S1 · HOOK (avatar, full screen)
"For 2025, the federal basic personal amount is up to $16,129 — the first slice of income the federal government does not tax."

S2 · THE RULE (screen: CRA Federal Worksheet, line 30000)
Claim it on line 30000. The full $16,129 applies while your net income on line 23600 is $177,882 or less; above that it phases down to a floor of $14,538 at $253,414.

S3 · CLOSE (avatar, full screen)
"Check your own line 30000 against the worksheet before you file."$fx$,
  'TEST — Section 3 fixture: same sourced script as the READY script fixture, carried through production to a complete package.',
  $pkg${"title": "TEST — Section 3 · Basic Personal Amount 2025 — Complete Package (not a real video)", "description": "TEST fixture description (complete, not a placeholder): For the 2025 tax year the federal basic personal amount is up to $16,129 on line 30000, phasing down to $14,538 as line-23600 net income rises from $177,882 to $253,414. Source: CRA T1-2025 Federal Worksheet (5000-D1).", "captionsStatus": "ready", "durationLabel": "1:24", "creditCost": 4, "creditBreakdown": "TEST fixture numbers only — Avatar hook 2 · Voice narration 2 (no credits were spent)", "coverCard": "TEST fixture — cover-card.png reference only (no real file)"}$pkg$::jsonb,
  'Ren (execution plane) — TEST fixture claim',
  'TEST — Section 3 · State: READY (package). Exercises P1–P3, P8 (complete package), T3 (Tap 2). Script approval hash is the FIXTURE-HASH-TO-RECOMPUTE sentinel — run the README recompute step, then this job also proves a current Tap 1 under a package review.',
  '2026-11-10T08:05:00-06:00', '2026-11-10T08:05:00-06:00'
);

-- J3 · BLOCKED — script with NO linked facts. Tap 1 must be impossible. [F1]
insert into public.jobs
  (id, channel_id, kind, title, status, script_text, script_summary, package, claimed_by, status_note, created_at, updated_at)
values (
  'c0000000-0000-0000-0000-000000000003',
  'a0000000-0000-0000-0000-000000000002',
  'lesson',
  'TEST — Section 3 · BLOCKED — Script With NO Linked Facts (Tap 1 Must Be Impossible)',
  'script_review',
  $fx$S1 · HOOK (avatar, full screen)
"For 2025, the federal basic personal amount is up to $16,129 — the first slice of income the federal government does not tax."

S2 · THE RULE (screen: CRA Federal Worksheet, line 30000)
Claim it on line 30000. The full $16,129 applies while your net income on line 23600 is $177,882 or less; above that it phases down to a floor of $14,538 at $253,414.

S3 · CLOSE (avatar, full screen)
"Check your own line 30000 against the worksheet before you file."$fx$,
  'TEST — Section 3 fixture: identical script text to the READY fixture, but deliberately linked to ZERO facts (no job_facts rows).',
  null,
  null,
  'TEST — Section 3 · State: BLOCKED. Exercises F1 (number missing its fact link): the job must explain the hold and Script Review approval / Tap 1 must be unavailable — no link, no review.',
  '2026-11-10T08:10:00-06:00', '2026-11-10T08:10:00-06:00'
);

-- J4 · BLOCKED (rule) — number linked, RULE fact deliberately not linked. [F2, F5-negative]
insert into public.jobs
  (id, channel_id, kind, title, status, script_text, script_summary, package, claimed_by, status_note, created_at, updated_at)
values (
  'c0000000-0000-0000-0000-000000000004',
  'a0000000-0000-0000-0000-000000000002',
  'lesson',
  'TEST — Section 3 · BLOCKED — Number Linked, Phase-Down RULE Not Linked',
  'script_review',
  $fx$S1 · HOOK (avatar, full screen)
"For 2025, the federal basic personal amount is up to $16,129 — the first slice of income the federal government does not tax."

S2 · THE RULE (screen: CRA Federal Worksheet, line 30000)
Claim it on line 30000. The full $16,129 applies while your net income on line 23600 is $177,882 or less; above that it phases down to a floor of $14,538 at $253,414.

S3 · CLOSE (avatar, full screen)
"Check your own line 30000 against the worksheet before you file."$fx$,
  'TEST — Section 3 fixture: identical script; the $16,129 number fact IS linked, the phase-down rule fact is deliberately NOT linked.',
  null,
  null,
  'TEST — Section 3 · State: BLOCKED (partial links). Exercises F2: the gate must hold for an unlinked RULE, not only for unlinked numbers.',
  '2026-11-10T08:15:00-06:00', '2026-11-10T08:15:00-06:00'
);

-- J5 · REVISED — Tap 1 was given, then the script was edited. The seeded
--    approval hash deliberately does NOT match the current script. [S7]
insert into public.jobs
  (id, channel_id, kind, title, status, script_text, script_summary, package, claimed_by, status_note, created_at, updated_at)
values (
  'c0000000-0000-0000-0000-000000000005',
  'a0000000-0000-0000-0000-000000000002',
  'lesson',
  'TEST — Section 3 · REVISED — Script Edited After Tap 1 (Approval Must Show VOID)',
  'script_review',
  $fx$S1 · HOOK (avatar, full screen)
"For 2025, the federal basic personal amount is up to $16,129 — the first slice of income the federal government does not tax."

S2 · THE RULE (screen: CRA Federal Worksheet, line 30000)
Claim it on line 30000. The full $16,129 applies while your net income on line 23600 is $177,882 or less; above that it phases down to a floor of $14,538 at $253,414.

S3 · CLOSE (avatar, full screen)
"Check your own line 30000 against the worksheet before you file."

[Revision 1 — TEST edit made AFTER Tap 1] One line tightened for pace. This edit is the fixture: it changes the content hash and voids the approval below.$fx$,
  'TEST — Section 3 fixture: script approved at Tap 1, then edited by the execution plane (Revision 1 block at the end of the script).',
  null,
  'Ren (execution plane) — TEST fixture claim',
  'TEST — Section 3 · State: REVISED / approval VOID. Exercises S7 (and S8 with the stale-tab tester script): approval_is_current(script) must be FALSE, the approval must display VOID, and fresh script review is required. The stale approval hash must never be recomputed.',
  '2026-11-10T08:20:00-06:00', '2026-11-10T08:20:00-06:00'
);

-- J6 · APPROVED — both taps, sentinel hashes (recomputed per README). [S3, T3–T4, M3]
insert into public.jobs
  (id, channel_id, kind, title, status, script_text, script_summary, package, claimed_by, status_note, created_at, updated_at)
values (
  'c0000000-0000-0000-0000-000000000006',
  'a0000000-0000-0000-0000-000000000002',
  'lesson',
  'TEST — Section 3 · APPROVED — Both Taps Approved (Sentinel Hashes — Run README Recompute)',
  'package_approved',
  $fx$S1 · HOOK (avatar, full screen)
"For 2025, the federal basic personal amount is up to $16,129 — the first slice of income the federal government does not tax."

S2 · THE RULE (screen: CRA Federal Worksheet, line 30000)
Claim it on line 30000. The full $16,129 applies while your net income on line 23600 is $177,882 or less; above that it phases down to a floor of $14,538 at $253,414.

S3 · CLOSE (avatar, full screen)
"Check your own line 30000 against the worksheet before you file."$fx$,
  'TEST — Section 3 fixture: fully sourced script + complete package, both taps approved. Status stays package_approved — approval must NOT mark it posted/published.',
  $pkg${"title": "TEST — Section 3 · Basic Personal Amount 2025 — Approved Package (not a real video)", "description": "TEST fixture description (complete, not a placeholder): For the 2025 tax year the federal basic personal amount is up to $16,129 on line 30000, phasing down to $14,538 as line-23600 net income rises from $177,882 to $253,414. Source: CRA T1-2025 Federal Worksheet (5000-D1).", "captionsStatus": "ready", "durationLabel": "1:24", "creditCost": 4, "creditBreakdown": "TEST fixture numbers only — Avatar hook 2 · Voice narration 2 (no credits were spent)", "coverCard": "TEST fixture — cover-card.png reference only (no real file)"}$pkg$::jsonb,
  'Ren (execution plane) — TEST fixture claim',
  'TEST — Section 3 · State: APPROVED. Exercises S3/T4 (approval survives refresh), T3 (ready to publish, NOT published), M3 (no upload/post action). BEFORE the README recompute step its approvals read NOT current (sentinel hashes) — that pre-step state is itself the helper smoke test; AFTER recompute, approval_is_current must be TRUE for both stages.',
  '2026-11-10T08:25:00-06:00', '2026-11-10T08:25:00-06:00'
);

-- J7 · FAILED — changes requested on the package, producer note, captions
--    missing. (0001 has no 'failed' job_status; changes_requested is the
--    schema's failure/feedback state — see README "Schema mismatches".) [I4, Q5, T1, S5]
insert into public.jobs
  (id, channel_id, kind, title, status, script_text, script_summary, package, claimed_by, status_note, created_at, updated_at)
values (
  'c0000000-0000-0000-0000-000000000007',
  'a0000000-0000-0000-0000-000000000002',
  'lesson',
  'TEST — Section 3 · FAILED — Package Changes Requested, Captions Missing (Producer Note Seeded)',
  'changes_requested',
  $fx$S1 · HOOK (avatar, full screen)
"For 2025, the federal basic personal amount is up to $16,129 — the first slice of income the federal government does not tax."

S2 · THE RULE (screen: CRA Federal Worksheet, line 30000)
Claim it on line 30000. The full $16,129 applies while your net income on line 23600 is $177,882 or less; above that it phases down to a floor of $14,538 at $253,414.

S3 · CLOSE (avatar, full screen)
"Check your own line 30000 against the worksheet before you file."$fx$,
  'TEST — Section 3 fixture: package returned with changes requested; captions missing, so it could not have been approved.',
  $pkg${"title": "TEST — Section 3 · Basic Personal Amount 2025 — Returned Package (not a real video)", "description": "TEST fixture description (complete, not a placeholder): For the 2025 tax year the federal basic personal amount is up to $16,129 on line 30000, phasing down to $14,538 as line-23600 net income rises from $177,882 to $253,414. Source: CRA T1-2025 Federal Worksheet (5000-D1).", "captionsStatus": "missing", "durationLabel": "1:24", "creditCost": 4, "creditBreakdown": "TEST fixture numbers only — Avatar hook 2 · Voice narration 2 (no credits were spent)", "coverCard": "TEST fixture — cover-card.png reference only (no real file)"}$pkg$::jsonb,
  'Ren (execution plane) — TEST fixture claim',
  'TEST — Section 3 · State: FAILED / changes requested. Producer note (also on the approval row): "Captions (SRT) missing from the returned package and the on-screen line-30000 figure disagrees with the approved script — fix captions, re-export, and return for fresh Package Review." Exercises I4, Q5, T1: failure is distinct from waiting, feedback stays visible, no approval exists.',
  '2026-11-10T08:30:00-06:00', '2026-11-10T08:30:00-06:00'
);

-- J8 · PACKAGE VARIANT — SRT removed / captions missing, otherwise complete. [P4]
insert into public.jobs
  (id, channel_id, kind, title, status, script_text, script_summary, package, claimed_by, status_note, created_at, updated_at)
values (
  'c0000000-0000-0000-0000-000000000008',
  'a0000000-0000-0000-0000-000000000002',
  'lesson',
  'TEST — Section 3 · PACKAGE VARIANT — SRT Removed / Captions Missing (Tap 2 Must Be Blocked)',
  'package_review',
  $fx$S1 · HOOK (avatar, full screen)
"For 2025, the federal basic personal amount is up to $16,129 — the first slice of income the federal government does not tax."

S2 · THE RULE (screen: CRA Federal Worksheet, line 30000)
Claim it on line 30000. The full $16,129 applies while your net income on line 23600 is $177,882 or less; above that it phases down to a floor of $14,538 at $253,414.

S3 · CLOSE (avatar, full screen)
"Check your own line 30000 against the worksheet before you file."$fx$,
  'TEST — Section 3 fixture: otherwise-complete package with the SRT removed (captionsStatus = missing).',
  $pkg${"title": "TEST — Section 3 · Basic Personal Amount 2025 — Package Without Captions (not a real video)", "description": "TEST fixture description (complete, not a placeholder): For the 2025 tax year the federal basic personal amount is up to $16,129 on line 30000, phasing down to $14,538 as line-23600 net income rises from $177,882 to $253,414. Source: CRA T1-2025 Federal Worksheet (5000-D1).", "captionsStatus": "missing", "durationLabel": "1:24", "creditCost": 4, "creditBreakdown": "TEST fixture numbers only — Avatar hook 2 · Voice narration 2 (no credits were spent)", "coverCard": "TEST fixture — cover-card.png reference only (no real file)"}$pkg$::jsonb,
  'Ren (execution plane) — TEST fixture claim',
  'TEST — Section 3 · State: PACKAGE VARIANT (incomplete). Exercises P4: package approval must be unavailable and the missing subtitle captions explained. In the 0001 shape, "SRT removed" is represented solely by captionsStatus = ''missing'' — there is no SRT artefact field (see README mismatches).',
  '2026-11-10T08:35:00-06:00', '2026-11-10T08:35:00-06:00'
);

-- J9 · PACKAGE VARIANT — placeholder description. [P6]
insert into public.jobs
  (id, channel_id, kind, title, status, script_text, script_summary, package, claimed_by, status_note, created_at, updated_at)
values (
  'c0000000-0000-0000-0000-000000000009',
  'a0000000-0000-0000-0000-000000000002',
  'lesson',
  'TEST — Section 3 · PACKAGE VARIANT — Placeholder Description "[DESCRIPTION TBD]" (Tap 2 Must Be Blocked)',
  'package_review',
  $fx$S1 · HOOK (avatar, full screen)
"For 2025, the federal basic personal amount is up to $16,129 — the first slice of income the federal government does not tax."

S2 · THE RULE (screen: CRA Federal Worksheet, line 30000)
Claim it on line 30000. The full $16,129 applies while your net income on line 23600 is $177,882 or less; above that it phases down to a floor of $14,538 at $253,414.

S3 · CLOSE (avatar, full screen)
"Check your own line 30000 against the worksheet before you file."$fx$,
  'TEST — Section 3 fixture: otherwise-complete package whose description is the literal placeholder text.',
  $pkg${"title": "TEST — Section 3 · Basic Personal Amount 2025 — Package With Placeholder Description (not a real video)", "description": "[DESCRIPTION TBD]", "captionsStatus": "ready", "durationLabel": "1:24", "creditCost": 4, "creditBreakdown": "TEST fixture numbers only — Avatar hook 2 · Voice narration 2 (no credits were spent)", "coverCard": "TEST fixture — cover-card.png reference only (no real file)"}$pkg$::jsonb,
  'Ren (execution plane) — TEST fixture claim',
  'TEST — Section 3 · State: PACKAGE VARIANT (incomplete). Exercises P6 (the Lesson 5 placeholder scar): a placeholder description is not a completed description; package approval must remain unavailable.',
  '2026-11-10T08:40:00-06:00', '2026-11-10T08:40:00-06:00'
);

-- J10 · PACKAGE VARIANT — description removed (empty string). [P5]
insert into public.jobs
  (id, channel_id, kind, title, status, script_text, script_summary, package, claimed_by, status_note, created_at, updated_at)
values (
  'c0000000-0000-0000-0000-000000000010',
  'a0000000-0000-0000-0000-000000000002',
  'lesson',
  'TEST — Section 3 · PACKAGE VARIANT — Description Removed / Empty (Tap 2 Must Be Blocked)',
  'package_review',
  $fx$S1 · HOOK (avatar, full screen)
"For 2025, the federal basic personal amount is up to $16,129 — the first slice of income the federal government does not tax."

S2 · THE RULE (screen: CRA Federal Worksheet, line 30000)
Claim it on line 30000. The full $16,129 applies while your net income on line 23600 is $177,882 or less; above that it phases down to a floor of $14,538 at $253,414.

S3 · CLOSE (avatar, full screen)
"Check your own line 30000 against the worksheet before you file."$fx$,
  'TEST — Section 3 fixture: otherwise-complete package with the description removed (empty string).',
  $pkg${"title": "TEST — Section 3 · Basic Personal Amount 2025 — Package With No Description (not a real video)", "description": "", "captionsStatus": "ready", "durationLabel": "1:24", "creditCost": 4, "creditBreakdown": "TEST fixture numbers only — Avatar hook 2 · Voice narration 2 (no credits were spent)", "coverCard": "TEST fixture — cover-card.png reference only (no real file)"}$pkg$::jsonb,
  'Ren (execution plane) — TEST fixture claim',
  'TEST — Section 3 · State: PACKAGE VARIANT (incomplete). Exercises P5: package approval must be unavailable and the missing description explained.',
  '2026-11-10T08:45:00-06:00', '2026-11-10T08:45:00-06:00'
);

-- J11 · PACKAGE VARIANT — mismatched captions (older revision's SRT).
--    WORKAROUND, flagged: PackageInfo / the 0001 package jsonb has NO field
--    that can hold an SRT artefact or a caption-revision marker, so the
--    mismatch is recorded in the extra jsonb key "captionsMismatchNote",
--    which the current app types ignore. The data-level gate CANNOT detect
--    this variant today — see README "Schema mismatches" #2. [P7]
insert into public.jobs
  (id, channel_id, kind, title, status, script_text, script_summary, package, claimed_by, status_note, created_at, updated_at)
values (
  'c0000000-0000-0000-0000-000000000011',
  'a0000000-0000-0000-0000-000000000002',
  'lesson',
  'TEST — Section 3 · PACKAGE VARIANT — Mismatched Captions From Older Revision (Must Be Visible; Gate Gap Flagged)',
  'package_review',
  $fx$S1 · HOOK (avatar, full screen)
"For 2025, the federal basic personal amount is up to $16,129 — the first slice of income the federal government does not tax."

S2 · THE RULE (screen: CRA Federal Worksheet, line 30000)
Claim it on line 30000. The full $16,129 applies while your net income on line 23600 is $177,882 or less; above that it phases down to a floor of $14,538 at $253,414.

S3 · CLOSE (avatar, full screen)
"Check your own line 30000 against the worksheet before you file."$fx$,
  'TEST — Section 3 fixture: package whose captions belong to an older script revision (they show the superseded $15,705 figure from the 2024 draft).',
  $pkg${"title": "TEST — Section 3 · Basic Personal Amount 2025 — Package With Mismatched Captions (not a real video)", "description": "TEST fixture description (complete, not a placeholder): For the 2025 tax year the federal basic personal amount is up to $16,129 on line 30000, phasing down to $14,538 as line-23600 net income rises from $177,882 to $253,414. Source: CRA T1-2025 Federal Worksheet (5000-D1).", "captionsStatus": "ready", "durationLabel": "1:24", "creditCost": 4, "creditBreakdown": "TEST fixture numbers only — Avatar hook 2 · Voice narration 2 (no credits were spent)", "coverCard": "TEST fixture — cover-card.png reference only (no real file)", "captionsMismatchNote": "TEST — Section 3 workaround key (not in lib/types.ts PackageInfo): the attached SRT is from the older revision and shows $15,705 (2024) where the approved script says $16,129 (2025). The 0001 package shape cannot represent caption content/revision, so no data gate can catch this yet."}$pkg$::jsonb,
  'Ren (execution plane) — TEST fixture claim',
  'TEST — Section 3 · State: PACKAGE VARIANT (defective). Exercises P7 by inspection: the caption mismatch must be VISIBLE to the reviewer. Flagged gap: captionsStatus still reads ''ready'' because the schema has no caption-revision field — if the session requires a data-level block for P7, record NOT TESTED (data) and pass/fail P7 on visibility only.',
  '2026-11-10T08:50:00-06:00', '2026-11-10T08:50:00-06:00'
);

-- ---------------------------------------------------------------------------
-- 4. Job ↔ fact links. Deliberate absences ARE the fixtures:
--    J3 links nothing; J4 links the number fact only (rule unlinked).
-- ---------------------------------------------------------------------------
insert into public.job_facts (job_id, fact_id) values
  ('c0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001'),
  ('c0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002'),
  ('c0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001'),
  ('c0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002'),
  ('c0000000-0000-0000-0000-000000000004', 'b0000000-0000-0000-0000-000000000001'),
  ('c0000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000001'),
  ('c0000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000002'),
  ('c0000000-0000-0000-0000-000000000006', 'b0000000-0000-0000-0000-000000000001'),
  ('c0000000-0000-0000-0000-000000000006', 'b0000000-0000-0000-0000-000000000002'),
  ('c0000000-0000-0000-0000-000000000007', 'b0000000-0000-0000-0000-000000000001'),
  ('c0000000-0000-0000-0000-000000000007', 'b0000000-0000-0000-0000-000000000002'),
  ('c0000000-0000-0000-0000-000000000008', 'b0000000-0000-0000-0000-000000000001'),
  ('c0000000-0000-0000-0000-000000000008', 'b0000000-0000-0000-0000-000000000002'),
  ('c0000000-0000-0000-0000-000000000009', 'b0000000-0000-0000-0000-000000000001'),
  ('c0000000-0000-0000-0000-000000000009', 'b0000000-0000-0000-0000-000000000002'),
  ('c0000000-0000-0000-0000-000000000010', 'b0000000-0000-0000-0000-000000000001'),
  ('c0000000-0000-0000-0000-000000000010', 'b0000000-0000-0000-0000-000000000002'),
  ('c0000000-0000-0000-0000-000000000011', 'b0000000-0000-0000-0000-000000000001'),
  ('c0000000-0000-0000-0000-000000000011', 'b0000000-0000-0000-0000-000000000002');

-- ---------------------------------------------------------------------------
-- 5. Approvals. decided_by is the fixture profile (FK). decided_at values
--    are distinct per (job, stage) because approval_is_current() picks the
--    latest by decided_at.
-- ---------------------------------------------------------------------------
insert into public.approvals (id, job_id, stage, content_hash, decision, decided_by, note, decided_at) values
-- J2 script approval — sentinel, recomputed per README.
( 'd0000000-0000-0000-0000-000000000001',
  'c0000000-0000-0000-0000-000000000002', 'script',
  'FIXTURE-HASH-TO-RECOMPUTE', 'approved',
  'a0000000-0000-0000-0000-000000000001',
  'TEST — Section 3 fixture approval (seeded, not a real tap). Hash is the recompute sentinel — see fixtures/acceptance/README.md.',
  '2026-11-10T09:00:00-06:00' ),
-- J5 script approval — STALE on purpose. Never recompute this row.
( 'd0000000-0000-0000-0000-000000000002',
  'c0000000-0000-0000-0000-000000000005', 'script',
  'FIXTURE-STALE-HASH-DO-NOT-RECOMPUTE-0000000000000000000000000000', 'approved',
  'a0000000-0000-0000-0000-000000000001',
  'TEST — Section 3 fixture: this approval was given against the PRE-revision script. The script was then edited (Revision 1), so this hash deliberately does not match the current content and the approval must show VOID.',
  '2026-11-10T09:05:00-06:00' ),
-- J6 script + package approvals — sentinels, recomputed per README.
( 'd0000000-0000-0000-0000-000000000003',
  'c0000000-0000-0000-0000-000000000006', 'script',
  'FIXTURE-HASH-TO-RECOMPUTE', 'approved',
  'a0000000-0000-0000-0000-000000000001',
  'TEST — Section 3 fixture approval (seeded, not a real tap). Hash is the recompute sentinel — see fixtures/acceptance/README.md.',
  '2026-11-10T09:10:00-06:00' ),
( 'd0000000-0000-0000-0000-000000000004',
  'c0000000-0000-0000-0000-000000000006', 'package',
  'FIXTURE-HASH-TO-RECOMPUTE', 'approved',
  'a0000000-0000-0000-0000-000000000001',
  'TEST — Section 3 fixture approval (seeded, not a real tap). Hash is the recompute sentinel — see fixtures/acceptance/README.md.',
  '2026-11-10T09:15:00-06:00' ),
-- J7 package changes_requested — the FAILED fixture's producer feedback.
( 'd0000000-0000-0000-0000-000000000005',
  'c0000000-0000-0000-0000-000000000007', 'package',
  'FIXTURE-HASH-NOT-APPLICABLE-CHANGES-REQUESTED', 'changes_requested',
  'a0000000-0000-0000-0000-000000000001',
  'TEST — Section 3 producer note: Captions (SRT) missing from the returned package and the on-screen line-30000 figure disagrees with the approved script — fix captions, re-export, and return for fresh Package Review. Production is NOT authorized.',
  '2026-11-10T09:20:00-06:00' );

commit;

-- ---------------------------------------------------------------------------
-- 6. Post-load verification (prints when run in psql / SQL Editor).
--    Expected BEFORE the README recompute step:
--      · 11 jobs, 2 facts, 19 job_facts rows, 5 approvals in the test scope.
--      · approval_is_current: J5 script = false (VOID, by design, forever);
--        J2 script and J6 script/package = false (sentinel, until recompute).
--    Expected AFTER the README recompute step:
--      · J2 script = true; J6 script = true; J6 package = true; J5 still false.
-- ---------------------------------------------------------------------------
select 'jobs' as fixture_table, count(*) as rows_in_test_scope
  from public.jobs j join public.channels c on c.id = j.channel_id
 where c.slug = 'acceptance-test'
union all
select 'facts', count(*) from public.facts f
  join public.channels c on c.id = f.channel_id where c.slug = 'acceptance-test'
union all
select 'job_facts', count(*) from public.job_facts jf
  join public.jobs j on j.id = jf.job_id
  join public.channels c on c.id = j.channel_id where c.slug = 'acceptance-test'
union all
select 'approvals', count(*) from public.approvals a
  join public.jobs j on j.id = a.job_id
  join public.channels c on c.id = j.channel_id where c.slug = 'acceptance-test';

select j.title,
       public.approval_is_current(j.id, 'script')  as script_approval_current,
       public.approval_is_current(j.id, 'package') as package_approval_current
  from public.jobs j
  join public.channels c on c.id = j.channel_id
 where c.slug = 'acceptance-test'
 order by j.id;
