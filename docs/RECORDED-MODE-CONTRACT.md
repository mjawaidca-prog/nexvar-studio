# Recorded-Footage Production Mode — Milestone 1 Contract

Approved by Muhammad 2026-12-06. This document is the shared contract between
the Studio app changes and the deterministic render pipeline. Both sides build
to exactly these shapes; if a shape must change, change it HERE first.

## 1. Concepts

- Every job has a **production mode**, chosen explicitly at job creation:
  `heygen` (existing path, default for all pre-existing jobs) or
  `recorded_footage` (new path: Muhammad's recorded narration + screen
  footage in, finished exports out — no HeyGen call anywhere in the path).
- Mode is NEVER a fallback: nothing crosses modes automatically.
- Recorded-mode jobs carry **input assets** (the recordings) on the job.
- Approvals are unchanged: Tap 1 hash = sha256(script_text); Tap 2 hash =
  canonical package JSON (lib/hash.ts). Production mode and input assets are
  NOT part of either hash — so a graphics/edit change with unchanged speech
  voids only Tap 2; Tap 1 stands.

## 2. App types (lib/types.ts)

```ts
export type ProductionMode = "heygen" | "recorded_footage";

export interface JobInputAsset {
  id: string;                       // "asset-narration-s1", stable per job
  role: "narration" | "screen" | "presenter";
  label: string;                    // human label, e.g. "Narration S4 — Post a $5,000 transfer"
  /** Workspace-relative or absolute path, or an https URL for stored media. */
  path: string;
  /** SHA-256 (hex) of the file at registration time; null when not yet hashed. */
  sha256: string | null;
  /** Measured media duration in seconds when known (ffprobe), else null. */
  durationS: number | null;
  required: boolean;
}

// Job gains:  productionMode: ProductionMode;  inputAssets: JobInputAsset[];
// CreditEntry gains:  productionMode: ProductionMode;
// CreditEntry.authMode widens to "oauth_plan" | "api_key" | "none"
//   ("none" = no provider session involved — recorded-mode entries).
```

Recorded-mode ledger entries: `creditsDelta: 0`, `authMode: "none"`,
`productionMode: "recorded_footage"`, `balanceAfter` = balance before the
entry (unchanged). The entry's existence is the zero-cost proof.

## 3. DB (migration 0006, authored in the 0005 style — paste-safe, applied by hand)

- `jobs.production_mode text not null default 'heygen'` + CHECK in
  ('heygen','recorded_footage'); `jobs.input_assets jsonb not null default '[]'`.
- `credit_ledger.production_mode text not null default 'heygen'` + same CHECK.
- `alter type public.render_auth_mode add value if not exists 'none';`
  (own statement; note in the migration header that ADD VALUE cannot run
  inside a transaction block with statements that use the new value).
- App layer degrades gracefully pre-migration, exactly like scene_id (0005):
  absent columns read as mode 'heygen' / assets [] / entry mode 'heygen'.

## 4. lib/recorded.ts (new, pure, NO HeyGen imports — isolation is testable)

Exports:
- `PRODUCTION_MODES`, `PRODUCTION_MODE_LABEL: Record<ProductionMode, string>`
- `missingRequiredAssets(job: Job): JobInputAsset[]` — required assets with
  no path or no sha256 (registration-level completeness).
- `buildRecordedLedgerEntry(args: { id: string; date: string; jobId: string;
  jobTitle: string; balanceBefore: number }): CreditEntry` — delta 0 entry.
- `spokenTextBySegment(scriptText: string): { id: string; text: string }[]` —
  spoken lines per `S<n> · …` segment (headers and SHOT LIST excluded), the
  single source the pipeline's captions and the caption-match check share.
- `buildSrt(cues: { startS: number; endS: number; text: string }[]): string`
  and `splitCues(text: string, maxChars = 82): string[]` (sentence/phrase
  split, house caption rule ≤ ~82 chars).

## 5. Render pipeline (pipeline/recorded/, standalone Node, zero deps)

`node pipeline/recorded/render.mjs --manifest <manifest.json> --out <dir>`

- Written in plain Node (stdlib only: fs, path, crypto, child_process).
  It imports NOTHING from lib/ and NOTHING HeyGen-related; the string
  "heygen" must not appear in any pipeline source file (the audit greps it).
- Every external command it spawns (ffprobe / ffmpeg / the kit render.sh)
  is appended to `<out>/commands.log` and to report.json — the zero-HeyGen
  evidence is this log plus the source audit.
- Steps, in order, fail-fast:
  1. **Validate mode + Tap 1**: manifest.productionMode must be
     "recorded_footage"; sha256(manifest.scriptText) must equal
     manifest.approvedScriptHash → else STOP, exit 2, report.json
     status "blocked_script_hash".
  2. **Validate inputs**: every segment's narration file and still files
     must exist and (when the manifest carries sha256) hash-match. Collect
     ALL failures; if any, STOP — exit 3, report.json status
     "blocked_missing_inputs" with the exact list. No substitution, ever.
  3. **Graphics**: HyperFrames kit renders via the kit's own render.sh
     (path from manifest.graphics.kitDir): intro-card + outro-card (16:9),
     short-cover (9:16). Params files generated from manifest.graphics.
  4. **Assemble** each export in ONE ffmpeg pass with the concat FILTER
     (house rule: decode all, aresample=48000 + apad/atrim each audio to
     its exact segment length, asetpts; never stream-copy concat).
     Timeline per export: [16:9] intro card 2.0s → segments with 0.4s gaps
     → outro card 2.0s. [9:16] cover card 1.5s → selected segments, 0.4s
     gaps, no outro. A segment's stills split its narration duration
     equally; a segment with `"card": "title"` gets a deterministic
     ffmpeg-drawtext title card instead of stills. 9:16 segments are
     reframed on a navy canvas (still scaled to fit 1080 wide).
     Short cap: a 9:16 export whose total exceeds 60.0s FAILS (exit 4) —
     segment selection is a human/manifest decision, never a silent trim.
  5. **Captions**: cues from the APPROVED script text only (same segment
     parse + ≤82-char split as lib/recorded.ts), timed proportionally by
     character count inside each segment's slot. Per export: `<name>.srt`
     sidecar + burned-in via the ffmpeg subtitles filter in the same pass.
  6. **Audio QC** per export (report.json + qc-<name>.json): integrated
     LUFS + true peak (ffmpeg loudnorm analysis), silencedetect map
     (noise=-45dB, d=1.0). Gates: LUFS within −16 ± 1.0; TP ≤ −1.0 dBTP;
     no silence run > 1.0s outside the expected silent regions (cards and
     0.4s gaps, ±0.15s tolerance). Loudness is normalised in the assembly
     graph (loudnorm I=-16, TP=-1.5, linear where possible). QC failure →
     exit 5, no package.json written.
  7. **Package**: `<out>/package.json` = the 7 PackageInfo fields
     (title, description from manifest.package; captionsStatus "ready";
     durationLabel from the 16:9 export, m:ss; creditCost 0;
     creditBreakdown naming the recorded mode + 0 credits; coverCard
     naming the 9:16 cover render + the 16:9 export sha256 prefix) PLUS
     `exports: [{ name, file, sha256, durationS, qc }]` and
     `ledgerEntry` (label + creditsDelta 0 + productionMode
     "recorded_footage"). report.json status "done".

Manifest shape (fixture instance lives beside it as manifest.fixture.json):

```json
{
  "jobId": "…", "productionMode": "recorded_footage",
  "title": "…", "scriptText": "…", "approvedScriptHash": "<sha256 hex>",
  "assetsRoot": "/abs/path",
  "segments": [
    { "id": "S1", "label": "Meet the companies",
      "narration": "narration/s2.mp3", "narrationSha256": "…",
      "stills": ["assembly/work/img-s2.png"] }
  ],
  "graphics": { "kitDir": "/abs/path/studio-kit/hyperframes",
    "intro":  { "TITLE1": "…", "TITLE2": "…", "SUB1": "…", "SUB2": "…", "FOOTER": "…", "DURATION": "2" },
    "outro":  { "TITLE": "…", "SUB": "…", "URL": "…", "FOOTER": "…", "DURATION": "2" },
    "cover":  { "LINE1": "…", "LINE2": "…", "FOOTER": "…", "THEME": "nexvar", "DURATION": "1.5", "PHOTO": "/abs/path/photo.jpg" } },
  "package": { "title": "…", "description": "…" },
  "exports": [
    { "name": "tutorial-16x9", "aspect": "16:9" },
    { "name": "short-9x16", "aspect": "9:16", "segmentIds": ["S4", "S8"] }
  ]
}
```

## 6. Staging test (acceptance proof)

- Env: local production build (`next build && next start`), mock backend,
  NO HeyGen credentials in the environment at all.
- Fixtures: Ep 7 Intercompany material in
  ~/workspace/video-production/proof-run-ep7 (narration s2–s9.mp3 +
  assembly/work/img-s*.png stills). The test job's script = the Ep 7
  S2–S9 spoken lines verbatim, renumbered S1–S8, all narration-over-screen
  segments. Short = S4 (post the transfer) + S8 (reconciliation).
- Flow: create job (mode explicit) → Tap 1 → pipeline → record package →
  ledger entry (delta 0) → Tap 2 → posting pack (route: social desk) →
  graphics-only change → re-render → re-package → Tap 1 still current,
  Tap 2 void → new Tap 2. Caption-match: SRT text == approved script text
  per export. Evidence bundle outside the repo tree.

## 7. Weekly batch and optional motion clips

The [weekly production pilot](WEEKLY-VIDEO-PRODUCTION.md) is an additive
worker change. A scene can supply `motion: { file, sha256, startS? }` in
place of stills or a title card. `file` resolves like a still. The 64-digit
hash is required. `startS` defaults to zero and must be finite and
non-negative. The input must have a video stream long enough to cover
the scene's narration from that offset. Its embedded audio is ignored.
Existing still and title manifests remain valid.

The wrapper accepts one export per job and at most one landscape lesson
plus seven portrait jobs. The 60-second portrait cap remains. A local
preflight is not an approval, and a completed render is not a publishing
authorization. Both Studio approvals, submission, and publishing
evidence keep their existing contracts.
