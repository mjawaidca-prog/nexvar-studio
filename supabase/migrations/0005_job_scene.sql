-- 0005_job_scene.sql — presenter scene/setting selection per job.
--
-- STATUS: AUTHORED 2026-11-24 — **NOT APPLIED** to the live database.
-- Apply by hand in the Supabase SQL Editor (paste-safe: single-line
-- literals only, no multi-line strings to corrupt). Until it is applied,
-- the app layer treats every job as scene 'studio-plain' (the column is
-- simply absent from jobs rows) and scene saves on the Supabase backend
-- return false without throwing — see lib/supabase-data.ts sbSetScene.
--
-- The scene library itself lives in code (lib/scenes/index.ts) and the
-- production docs (video-production/studio-kit/SCENES.md); the DB stores
-- only the chosen scene id per job. The CHECK constraint mirrors the v1
-- library ids — extend both together when the library grows.

alter table public.jobs
  add column if not exists scene_id text not null default 'studio-plain';

alter table public.jobs
  drop constraint if exists jobs_scene_id_check;

alter table public.jobs
  add constraint jobs_scene_id_check
  check (scene_id in (
    'studio-plain',
    'desk-computer',
    'classroom-board',
    'stage-audience',
    'office'
  ));

comment on column public.jobs.scene_id is
  'Presenter scene/setting for the avatar segments (lib/scenes library id). Assembly composites the avatar over the scene plate; see studio-kit/SCENES.md.';
