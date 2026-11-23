-- ============================================================================
-- Nexvar Studio — Stage 3, Wave 2: widen public.job_kind
--
-- STATUS: AUTHORED ONLY — NOT applied anywhere. Apply through the normal
-- route (paste-safe SQL in the Supabase SQL Editor) when Wave 2 is approved
-- for deployment. Design: STAGE3-AGENTS-DESIGN.md §6 (Wave 2) + §7.1.
--
-- The original enum (0001) carries only the Stage 1–2 kinds. Wave 2 gives
-- the Quiz and Promo specialists real kinds instead of borrowing
-- 'marketing_short' (design §2.5: promo jobs were parked on marketing_short
-- "until kinds are widened"). Shorts keep 'marketing_short' by design
-- (§2.4: a Short is a child marketing_short job) — no 'short' value here.
--
--   ADDED: 'quiz'       — Quiz Agent jobs (one verified rule → 3-question Short)
--   ADDED: 'promo'      — Promo Agent jobs (product marketing clips)
--   ADDED: 'app_promo'  — Promo Agent jobs for app promos (Deen o Dunya lane)
--
-- TS mirror: lib/types.ts JobKind. The two must not drift.
--
-- Postgres note: ALTER TYPE ... ADD VALUE appends each value at the end of
-- the enum. On PostgreSQL 12+ these statements may run inside a transaction
-- block, but a value added in a transaction may not be USED until that
-- transaction commits — this migration only adds values and uses none, so
-- it is safe as-is. IF NOT EXISTS keeps a re-run harmless.
-- ============================================================================

alter type public.job_kind add value if not exists 'quiz';
alter type public.job_kind add value if not exists 'promo';
alter type public.job_kind add value if not exists 'app_promo';
