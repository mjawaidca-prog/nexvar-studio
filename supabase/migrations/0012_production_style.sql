-- 0012_production_style.sql — per-job production style (visual layout).
--
-- Muhammad's decision, 2026-12-08: the LIVELY PRESENTER style — presenter
-- on screen for the whole video with an animated panel beside him
-- (studio-kit/STYLE-LIVELY-PRESENTER.md) — is the house style for EVERY
-- Studio video on every channel. Screen-led (full-screen footage, avatar
-- bookends) remains available as a per-job exception, chosen on the Script
-- Review screen BEFORE Tap 1, so no credits are ever spent producing the
-- wrong look.
--
-- The style is production metadata ONLY: it is not an input to the script
-- hash (script text verbatim) or the package hash (the 7 PackageInfo
-- fields), so setting or changing it never voids an approval — the same
-- contract as jobs.scene_id (migration 0005). The library lives in code
-- (lib/production-styles.ts); the DB stores only the chosen id per job.
-- Extend both together when the library grows.
--
-- Backfill (same transaction): jobs not yet produced get the new house
-- default; jobs already produced or in production keep the truthful
-- historical label 'screen_led' (every video made before 2026-12-08 was
-- produced screen-led — the lively style did not exist). The column stays
-- nullable so a pre-migration row can read as "unset"; the app maps unset
-- to the house default. The column DEFAULT covers new inserts.

alter table public.jobs
  add column if not exists production_style text;

alter table public.jobs
  drop constraint if exists jobs_production_style_check;

alter table public.jobs
  add constraint jobs_production_style_check
  check (production_style is null or production_style in (
    'lively_presenter',
    'screen_led'
  ));

alter table public.jobs
  alter column production_style set default 'lively_presenter';

-- Not yet produced -> the new house style.
update public.jobs
  set production_style = 'lively_presenter'
  where production_style is null
    and status in ('queued', 'script_review', 'script_approved');

-- Already produced / in production -> the truthful historical label.
update public.jobs
  set production_style = 'screen_led'
  where production_style is null
    and status in ('in_production', 'package_review', 'package_approved',
                   'posted', 'changes_requested');

comment on column public.jobs.production_style is
  'Production style / visual layout for the video (lib/production-styles.ts id): lively_presenter = presenter on screen throughout with an animated panel beside him (house default, 2026-12-08); screen_led = full-screen footage with avatar bookends. Production metadata only — never a hash input, changing it never voids an approval.';
