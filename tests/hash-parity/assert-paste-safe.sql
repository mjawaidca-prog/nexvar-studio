-- ============================================================================
-- Hash-parity assertions for Postgres — Nexvar Studio
-- GENERATED from fixtures.json by generate_sql_assertions.py; do not
-- edit expected values by hand — regenerate instead.
--
-- STATUS: this script CANNOT RUN in the build environment (no live DB).
-- Run it AFTER migrations 0001 + 0002 are applied (0002 implements
-- docs/HASH-CANONICAL-FORM.md: public.canonical_package_string(jsonb)
-- and the fixed public.content_hash). Any failed assertion raises an
-- exception and psql exits non-zero (ON_ERROR_STOP is set below).
--
-- Run with:
--   psql "$DATABASE_URL" -f tests/hash-parity/assert-in-postgres.sql
-- or paste into the Supabase SQL editor.
-- ============================================================================

\set ON_ERROR_STOP on
set client_encoding = 'UTF8';

-- ---------------------------------------------------------------------------
-- 1. Script stage: content_hash('script', job) == fixture SHA-256.
--    (A jobs composite is built in memory — no rows are inserted.)
-- ---------------------------------------------------------------------------
-- script fixture: empty-string
do $$
declare v_job public.jobs;
begin
  v_job.script_text := '';
  if public.content_hash('script'::public.approval_stage, v_job) <> 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' then
    raise exception 'script hash mismatch: empty-string';
  end if;
end $$;

-- script fixture: plain-ascii-multiline
do $$
declare v_job public.jobs;
begin
  v_job.script_text := 'S1 - HOOK' || chr(10) || '"Post it once, and the mirror entry writes itself."' || chr(10) || 'S2 - DEMO' || chr(10) || 'A $5,000 transfer from Holdings to Renovations.';
  if public.content_hash('script'::public.approval_stage, v_job) <> '36cb49a69af219eb5665681b09bd30224f0c3aa4e53c8465855ccc398ce9c86f' then
    raise exception 'script hash mismatch: plain-ascii-multiline';
  end if;
end $$;

-- script fixture: unicode-em-dash-middle-dot-accents-emoji
do $$
declare v_job public.jobs;
begin
  v_job.script_text := 'S1 · HOOK — «Post once, reconcile to zéro»' || chr(10) || 'Café · naïve · résumé · Über — coûts: 5 000 $ · LedgerPro™ … fin 🎬';
  if public.content_hash('script'::public.approval_stage, v_job) <> '6cbfe5d8f1243e6cc406fa8421f0f66b88745e00d07fb432c2f2870e103689b8' then
    raise exception 'script hash mismatch: unicode-em-dash-middle-dot-accents-emoji';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Package stage: canonical string and content_hash agree with fixtures.
-- ---------------------------------------------------------------------------
-- package fixture: ep7-like-credit-55-unicode-breakdown
do $$
declare v_job public.jobs;
begin
  if public.canonical_package_string('{"title":"How to Record an Intercompany Transfer in LedgerPro (Both Companies, One Entry)","description":"Two related companies? Stop typing every intercompany entry twice. Post a $5,000 transfer between Prairie Peak Holdings and Prairie Peak Renovations, watch LedgerPro write the mirror entry automatically, void the pair the correct way, and prove the two companies reconcile to $0.00. (Full posting pack: POSTING-PACK.md in the episode folder.)","captionsStatus":"ready","durationLabel":"5:22","creditCost":55,"creditBreakdown":"Avatar hook 27 · Avatar close 25 · Voice narration (S2–S9) 3","coverCard":"cover-card.png — his photo + hook, kit template (first frame)"}'::jsonb) <> '{"captionsStatus":"ready","coverCard":"cover-card.png — his photo + hook, kit template (first frame)","creditBreakdown":"Avatar hook 27 · Avatar close 25 · Voice narration (S2–S9) 3","creditCost":55,"description":"Two related companies? Stop typing every intercompany entry twice. Post a $5,000 transfer between Prairie Peak Holdings and Prairie Peak Renovations, watch LedgerPro write the mirror entry automatically, void the pair the correct way, and prove the two companies reconcile to $0.00. (Full posting pack: POSTING-PACK.md in the episode folder.)","durationLabel":"5:22","title":"How to Record an Intercompany Transfer in LedgerPro (Both Companies, One Entry)"}' then
    raise exception 'canonical string mismatch: ep7-like-credit-55-unicode-breakdown';
  end if;
  v_job.package := '{"title":"How to Record an Intercompany Transfer in LedgerPro (Both Companies, One Entry)","description":"Two related companies? Stop typing every intercompany entry twice. Post a $5,000 transfer between Prairie Peak Holdings and Prairie Peak Renovations, watch LedgerPro write the mirror entry automatically, void the pair the correct way, and prove the two companies reconcile to $0.00. (Full posting pack: POSTING-PACK.md in the episode folder.)","captionsStatus":"ready","durationLabel":"5:22","creditCost":55,"creditBreakdown":"Avatar hook 27 · Avatar close 25 · Voice narration (S2–S9) 3","coverCard":"cover-card.png — his photo + hook, kit template (first frame)"}'::jsonb;
  if public.content_hash('package'::public.approval_stage, v_job) <> '1b61a79af21902d6d9c1aad0a5a0d424a444e77af39ee1a7c3490839b84002c6' then
    raise exception 'package hash mismatch: ep7-like-credit-55-unicode-breakdown';
  end if;
end $$;

-- package fixture: zero-credit-empty-string-fields
do $$
declare v_job public.jobs;
begin
  if public.canonical_package_string('{"title":"Draft Short — Untitled","description":"","captionsStatus":"missing","durationLabel":"0:00","creditCost":0,"creditBreakdown":"","coverCard":""}'::jsonb) <> '{"captionsStatus":"missing","coverCard":"","creditBreakdown":"","creditCost":0,"description":"","durationLabel":"0:00","title":"Draft Short — Untitled"}' then
    raise exception 'canonical string mismatch: zero-credit-empty-string-fields';
  end if;
  v_job.package := '{"title":"Draft Short — Untitled","description":"","captionsStatus":"missing","durationLabel":"0:00","creditCost":0,"creditBreakdown":"","coverCard":""}'::jsonb;
  if public.content_hash('package'::public.approval_stage, v_job) <> 'bebec6554a0d8b79640d7486325181de54a8b7cecafe7486fe4e5a02c9d07ef3' then
    raise exception 'package hash mismatch: zero-credit-empty-string-fields';
  end if;
end $$;

-- package fixture: unicode-heavy-with-extra-db-keys-ignored
do $$
declare v_job public.jobs;
begin
  if public.canonical_package_string('{"title":"Café · Guide — L''impôt simplifié 🎬","description":"Résumé — “déjà vu” · 100% vérifié · coût: 0 $ …","captionsStatus":"ready","durationLabel":"1:05","creditCost":13,"creditBreakdown":"Hook 7 · Close 6 — café","coverCard":"cover — café.png","postedUrl":"https://example.invalid/posted/123","internalNote":"not part of the approval payload"}'::jsonb) <> '{"captionsStatus":"ready","coverCard":"cover — café.png","creditBreakdown":"Hook 7 · Close 6 — café","creditCost":13,"description":"Résumé — “déjà vu” · 100% vérifié · coût: 0 $ …","durationLabel":"1:05","title":"Café · Guide — L''impôt simplifié 🎬"}' then
    raise exception 'canonical string mismatch: unicode-heavy-with-extra-db-keys-ignored';
  end if;
  v_job.package := '{"title":"Café · Guide — L''impôt simplifié 🎬","description":"Résumé — “déjà vu” · 100% vérifié · coût: 0 $ …","captionsStatus":"ready","durationLabel":"1:05","creditCost":13,"creditBreakdown":"Hook 7 · Close 6 — café","coverCard":"cover — café.png","postedUrl":"https://example.invalid/posted/123","internalNote":"not part of the approval payload"}'::jsonb;
  if public.content_hash('package'::public.approval_stage, v_job) <> '1ba8482719ef0e137679f663517edcea09b1318f48dd81b7d8d31cbcd8229699' then
    raise exception 'package hash mismatch: unicode-heavy-with-extra-db-keys-ignored';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. End-to-end: approval_is_current() is true while content is unchanged
--    and false after an edit. Runs in a transaction and ROLLS BACK —
--    no test rows survive.
-- ---------------------------------------------------------------------------
begin;
do $$
declare
  v_profile uuid := gen_random_uuid();
  v_channel uuid := gen_random_uuid();
  v_job     uuid := gen_random_uuid();
begin
  insert into public.profiles (id, email, display_name) values (v_profile, 'hash-parity@example.invalid', 'Hash Parity Test');
  insert into public.channels (id, slug, name, owner_id) values (v_channel, 'hash-parity-test', 'Hash Parity Test', v_profile);
  insert into public.jobs (id, channel_id, kind, title, status, script_text, script_summary, package) values (v_job, v_channel, 'lesson', 'Hash parity', 'package_review', 'S1 · HOOK — «Post once, reconcile to zéro»' || chr(10) || 'Café · naïve · résumé · Über — coûts: 5 000 $ · LedgerPro™ … fin 🎬', '', '{"title":"How to Record an Intercompany Transfer in LedgerPro (Both Companies, One Entry)","description":"Two related companies? Stop typing every intercompany entry twice. Post a $5,000 transfer between Prairie Peak Holdings and Prairie Peak Renovations, watch LedgerPro write the mirror entry automatically, void the pair the correct way, and prove the two companies reconcile to $0.00. (Full posting pack: POSTING-PACK.md in the episode folder.)","captionsStatus":"ready","durationLabel":"5:22","creditCost":55,"creditBreakdown":"Avatar hook 27 · Avatar close 25 · Voice narration (S2–S9) 3","coverCard":"cover-card.png — his photo + hook, kit template (first frame)"}'::jsonb);
  insert into public.approvals (job_id, stage, content_hash, decision, decided_by) values (v_job, 'script', '6cbfe5d8f1243e6cc406fa8421f0f66b88745e00d07fb432c2f2870e103689b8', 'approved', v_profile);
  insert into public.approvals (job_id, stage, content_hash, decision, decided_by) values (v_job, 'package', '1b61a79af21902d6d9c1aad0a5a0d424a444e77af39ee1a7c3490839b84002c6', 'approved', v_profile);
  if not public.approval_is_current(v_job, 'script'::public.approval_stage) then
    raise exception 'approval_is_current(script) should be true';
  end if;
  if not public.approval_is_current(v_job, 'package'::public.approval_stage) then
    raise exception 'approval_is_current(package) should be true';
  end if;
  update public.jobs set script_text = script_text || ' edited' where id = v_job;
  if public.approval_is_current(v_job, 'script'::public.approval_stage) then
    raise exception 'approval_is_current(script) should be false after edit';
  end if;
end $$;
rollback;

select 'HASH PARITY (Postgres): ALL PASS' as result;
