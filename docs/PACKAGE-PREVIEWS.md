# Package Previews — Tap 2's Video Player

Approved by Muhammad 2026-12-07. This is the operator contract for the
hosted package preview: how a finished video becomes playable on the
Tap 2 review screen, and the guarantees around it.

## Why

A package records its finished exports as file names + SHA-256 hashes;
the files themselves live on the execution plane (Ren's workspace). The
release manifest (migration 0008) binds Tap 2 to those hashes, but
Studio held no playable copy, so the review screen's player always
degraded to a placeholder and Muhammad reviewed viewing copies outside
the app. Preview hosting closes that gap without touching the approval
model.

## How it works

1. **Storage** — migration `0010_package_previews.sql` creates the
   PRIVATE bucket `package-previews` (not public; 50 MiB per-object cap,
   the Free-plan ceiling; video mime types only). Its only policy is
   SELECT for profiles with role `owner` (the 0007 pattern). There are
   no insert/update/delete policies: uploads and removals happen only
   through the service role.
2. **Upload** — at package submission, the execution plane runs the
   upload step (below). It uploads the finished video and records the
   object PATH in the package jsonb extras under the `preview` key
   (shape specified in `lib/preview.ts`). Only the path is recorded —
   never a URL.
3. **Playback** — the package page server (`sbGetPackageEvidence`)
   exchanges the recorded path for a signed URL valid for one hour,
   minted with the owner's authenticated session. Anyone else — anon, a
   signed-in non-owner — cannot mint one (the bucket policy refuses),
   and the screen falls back to its labelled placeholder.

## The upload step

For a new recorded batch on staging, see the [one-step receipt handoff](WEEKLY-VIDEO-PRODUCTION.md#draft-follow-up-one-render-receipt-to-tap-2).
The standalone command below remains available for attaching a preview to an existing package.

Preferred — through the secure connector runner, so the service-role
key is delivered as a surrogate in memory and never touches a file, an
env dump, or a log (connector `custom.supabase-studio-service`):

```sh
python3 ~/workspace/custom-connectors/custom.supabase-studio-service/bin/studio_service.py \
  exec -- node scripts/package-preview.mjs --job <slug> --file <final.mp4> [--export <name-or-file>] [--dry-run]
```

The runner also sets `NEXT_PUBLIC_SUPABASE_ANON_KEY` from `.env.local`:
in surrogate mode the script sends that public key as the gateway's
`apikey` header while the service role rides in `Authorization` (the
surrogate is only ever swapped inside `Authorization`). Fallback — a
real key in the environment directly:

```sh
NEXT_PUBLIC_SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… \
  node scripts/package-preview.mjs --job <slug> --file <final.mp4> [--export <name-or-file>] [--dry-run]
```

Run it when submitting a package, alongside recording the export hashes.
It enforces, in order:

- **Right file**: the file's SHA-256 must equal the recorded export's
  hash. A mismatch is a hard refusal — the wrong file never uploads.
- **As-is vs viewing copy**: a web-playable MP4 (H.264 video, AAC or no
  audio, ≤ 50 MiB) uploads as-is and is recorded `kind: "original"` —
  the playing file IS the export in the manifest. Anything else is
  compressed (720p H.264/AAC, faststart) and recorded
  `kind: "viewing_copy"`; the review screen labels it as a viewing copy
  and the manifest keeps covering the real export.
- **Hash proof**: after recording, the script recomputes the canonical
  package hash and the release-manifest hash and prints both before /
  after. They must be identical (exit 4 if a hash ever moves).

`--dry-run` probes and hashes the file and prints the plan without
uploading or writing; without the service-role key in the environment a
real run refuses cleanly (exit 1) and a dry run degrades to local-only.

## Guarantees

- The `preview` extras key is outside the canonical package hash
  (exactly the 7 PackageInfo fields — `lib/hash.ts`, SQL
  `canonical_package_string`) and outside the release-manifest harvest.
  Recording, replacing, or removing a preview cannot void Tap 1 or
  Tap 2, and cannot change a manifest. Proven by
  `tests/package-preview/` (node suite + rolled-back SQL assertions,
  including impersonated owner/stranger/anon storage checks and a
  SQL-side hash-stability check).
- Packages recorded before this feature simply have no `preview` key:
  their review screens keep the honest placeholder. Backfilling one is
  the same upload step, run late — it changes nothing else on the job.
- New object paths are `<job slug>/<preview SHA-256>.mp4`. A retry can
  replace only identical bytes. The link is saved only if the original job
  and package snapshot still match. Existing preview links remain readable.

## Costs and limits

- Storage is the Free plan's shared allowance; viewing copies are the
  default for anything large, and originals are capped at 50 MiB by the
  bucket itself. A finished long-form export over the cap always goes
  up as a viewing copy.
- Signed URLs expire after one hour; the page mints a fresh one on
  every render, so an open review tab may need a refresh after an hour.
