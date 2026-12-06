-- 0006_recorded_footage_mode.sql — production mode per job + per ledger entry.
--
-- STATUS: AUTHORED 2026-12-06 — **NOT APPLIED** to the live database.
-- Apply by hand in the Supabase SQL Editor (paste-safe: single-line
-- literals only, no multi-line strings to corrupt). Until it is applied,
-- the app layer treats every job as mode 'heygen' with no input assets
-- and every ledger entry as mode 'heygen' (the columns are simply absent
-- from rows) — see lib/supabase-data.ts toProductionMode / toInputAssets,
-- the same graceful degradation as scene_id (0005).
--
-- The shapes are fixed by docs/RECORDED-MODE-CONTRACT.md §2–§3: a job's
-- production mode is chosen explicitly at creation and is never a
-- fallback; recorded-mode runs write a 0-credit ledger entry with
-- auth_mode 'none' as their zero-cost proof.
--
-- TRANSACTION NOTE: `alter type ... add value` cannot run inside a
-- transaction block together with statements that USE the new value.
-- Nothing in this file uses 'none' — the app writes it only after this
-- migration has been applied — so the statements below may run together;
-- if the SQL Editor wraps the paste in a transaction and the ADD VALUE
-- statement errors, run that one statement on its own first, then the
-- rest.

alter table public.jobs
  add column if not exists production_mode text not null default 'heygen';

alter table public.jobs
  add column if not exists input_assets jsonb not null default '[]'::jsonb;

alter table public.jobs
  drop constraint if exists jobs_production_mode_check;

alter table public.jobs
  add constraint jobs_production_mode_check
  check (production_mode in ('heygen', 'recorded_footage'));

alter table public.credit_ledger
  add column if not exists production_mode text not null default 'heygen';

alter table public.credit_ledger
  drop constraint if exists credit_ledger_production_mode_check;

alter table public.credit_ledger
  add constraint credit_ledger_production_mode_check
  check (production_mode in ('heygen', 'recorded_footage'));

alter type public.render_auth_mode add value if not exists 'none';

comment on column public.jobs.production_mode is
  'Production mode chosen explicitly at job creation (RECORDED-MODE-CONTRACT.md): heygen = avatar/voice path; recorded_footage = recorded narration + screen footage, no provider call. Never a fallback.';

comment on column public.jobs.input_assets is
  'Recordings registered on a recorded-mode job: jsonb array of {id, role, label, path, sha256, durationS, required} (lib/types.ts JobInputAsset). Empty for heygen-mode jobs.';

comment on column public.credit_ledger.production_mode is
  'Mode of the run this entry records. Recorded-mode entries carry credits_delta 0 and auth_mode ''none'' — the entry itself is the zero-cost proof.';
