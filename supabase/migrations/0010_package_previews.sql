-- ============================================================================
-- Nexvar Studio — migration 0010: package preview hosting (Dec 7, 2026)
--
-- Tap 2's review screen has a video player, but until now Studio held no
-- playable copy of a finished export: packages record exports as file
-- names + SHA-256 hashes (the files live on the execution plane), so the
-- player always degraded to its labelled placeholder. Muhammad approved
-- preview hosting (Dec 7, 2026): when a package is submitted, the
-- execution plane uploads the finished video — or a compressed 720p
-- viewing copy of it — to a PRIVATE Storage bucket and records the object
-- PATH in the package jsonb extras under the `preview` key. The package
-- page server then mints a short-lived signed URL for the owner's
-- authenticated session at render time (lib/supabase-data.ts).
--
-- What this migration does — storage only:
--   * Creates the private bucket `package-previews` (public = false),
--     capped at 50 MiB per object (the Free-plan ceiling) and restricted
--     to video mime types.
--   * ONE policy on storage.objects: SELECT for profiles with
--     role = 'owner' (the 0007 pattern), scoped to this bucket. That is
--     what lets the owner's session client mint signed URLs and read
--     objects. There are deliberately NO insert/update/delete policies:
--     uploads and removals happen only through the service role (the
--     execution plane's scripts/package-preview.mjs), which bypasses RLS
--     by design — the same split as profiles (0007 §2). Anon gets
--     nothing; a signed-in non-owner gets nothing.
--
-- Hash safety: the recorded `preview` key lives in the package jsonb
-- EXTRAS. The canonical package hash (app lib/hash.ts, SQL
-- canonical_package_string in 0002) reads exactly the 7 PackageInfo
-- fields, and the release-manifest harvest (lib/release-manifest.ts)
-- reads only exports/qcReport/alignmentReport/coverFile — so recording,
-- replacing or removing a preview can never move a package hash, void an
-- approval, or alter a manifest. Proven by
-- tests/package-preview/assert-in-postgres.sql (rolled back) and the
-- package-preview node suite.
--
-- Pre-change live state (no buckets, no storage.objects policies):
--   supabase/snapshots/2026-12-07-pre-0010-storage.json
-- ============================================================================

-- --- 1. The bucket -----------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'package-previews',
  'package-previews',
  false,
  52428800, -- 50 MiB — the Free-plan per-object ceiling
  array['video/mp4', 'video/webm', 'video/quicktime']
)
on conflict (id) do nothing;

-- --- 2. Owner-only read policy ------------------------------------------------
drop policy if exists "package-previews: owner read" on storage.objects;

create policy "package-previews: owner read" on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'package-previews'
    and exists (select 1 from public.profiles p
                where p.id = auth.uid() and p.role = 'owner')
  );

-- No INSERT / UPDATE / DELETE policies are created on purpose: with RLS
-- enabled and no policy, end-user roles can neither write nor delete
-- objects in this bucket. The service role bypasses RLS for the
-- execution plane's uploads.
