# Recorded-Footage Render Pipeline — Nexvar Studio Milestone 1

A deterministic, standalone render pipeline that turns **supplied** narration
audio + screen stills into finished video exports. It follows §5 of
`~/workspace/nexvar-studio/docs/RECORDED-MODE-CONTRACT.md` exactly.

## Isolation statement

This pipeline makes **no provider calls of any kind** — no network requests,
no AI/avatar/voice services (no HeyGen anywhere in the path; the word appears
in this README only, never in pipeline source, and the audit greps the source
tree for it). The only external commands it ever spawns are `ffprobe`,
`ffmpeg`, and the HyperFrames kit's own `render.sh`. **Every spawned command
is logged** — timestamped, one per line — to `<out>/commands.log` and into
`report.json`. That log plus the source audit is the zero-provider evidence.
The pipeline imports nothing from the Studio app (`lib/`); it is plain
Node.js, standard library only (`fs`, `path`, `crypto`, `child_process`),
zero npm dependencies.

## Usage

```bash
node pipeline/recorded/render.mjs --manifest <manifest.json> --out <dir>
```

The output directory is created if needed. Scratch and intermediates live
under the output directory (never `/tmp`, which is a small tmpfs on this VM).

### Outputs

| File | When | Contents |
|---|---|---|
| `report.json` | always, even on a block | status, hashes, every command run, per-export results, failure details |
| `commands.log` | always | timestamped log of every spawned command |
| `graphics/` | graphics step | params files written from the manifest + rendered card MP4s |
| `<export>.srt` | per export | caption sidecar built from the approved script only |
| `<export>.mp4` | per export | the assembled export (captions burned in) |
| `qc-<export>.json` | per export | stream sanity, loudness, silence map, gate verdicts |
| `package.json` | success only | the 7 PackageInfo fields + `exports[]` + zero-credit `ledgerEntry` |

## Manifest format

See `manifest.fixture.json` for a complete worked instance. Shape (contract §5):

```json
{
  "jobId": "…", "productionMode": "recorded_footage",
  "title": "…", "scriptText": "…", "approvedScriptHash": "<sha256 hex>",
  "assetsRoot": "/abs/path",
  "segments": [
    { "id": "S1", "label": "Meet the companies",
      "narration": "narration/s2.mp3", "narrationSha256": "<sha256 hex>",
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

Notes:

- Segment `narration` / `stills` paths resolve against `assetsRoot`
  (absolute paths are used as-is). A still may also be an object
  `{ "file": "…", "sha256": "…" }`, or still hashes may be given as a
  parallel `stillsSha256` array; whenever a hash is present it is verified.
- A segment may carry `"card": "title"` instead of `stills` — it is rendered
  as a deterministic ffmpeg drawtext title card (Liberation Sans Bold,
  navy `#0B2447` background, gold `#E8B33C` text; the Ep 7 build palette),
  using the segment's `cardTitle` or `label` as the text.
- Graphics params are written verbatim from `manifest.graphics` to
  `out/graphics/<template>.params`. Two documented defaults are filled only
  when absent: the intro card falls back to the cover's `PHOTO` (the intro
  template requires one), and the outro gets `TITLE_SIZE=86` (the kit's
  fitted size).
- `scriptText` uses `S<n> · HEADER` segment headers; parsing stops at a
  `SHOT LIST` heading. Only the spoken lines under each header are captioned.

## How a render runs (contract §5, in order, fail-fast)

1. **Mode + Tap 1** — `productionMode` must be `recorded_footage` and
   `sha256(scriptText)` (UTF-8, hex) must equal `approvedScriptHash`.
2. **Input validation** — every narration and still must exist and, when the
   manifest carries a sha256, hash-match. **All** failures are collected and
   reported; nothing is ever substituted.
3. **Graphics** — the kit renders intro-card + outro-card (16:9) and
   short-cover (9:16) via `<kitDir>/render.sh <template> <params> <out.mp4>`.
4. **Assembly** — ONE ffmpeg invocation per export, concat **filter** graph
   (never stream-copy concat): every input is decoded; each audio is
   `aresample=48000`, `apad` + `atrim` to its exact slot length, `asetpts`;
   video is `fps=30`, scale/pad to the export size, `setsar=1`. Cards and
   gaps get silent `anullsrc` tracks. Segment timing comes from ffprobe
   (narration duration); a segment's stills split its duration equally.
   Timelines: 16:9 = intro (2.0 s or the intro `DURATION`) → segments with
   0.4 s silent gaps → outro. 9:16 = cover 1.5 s → the manifest's selected
   segments with 0.4 s gaps, stills reframed by scale+pad onto a navy
   1080×1920 canvas in the same filter graph (no pre-render). A 9:16 total
   over **60.0 s** fails with exit 4 **before** any rendering — segment
   selection is a manifest decision, never a silent trim.
5. **Captions** — cues come from the approved script text only: spoken lines
   split into cues of ≤ 82 chars on sentence, then phrase, then word
   boundaries; each cue is timed proportionally by character position inside
   its segment's slot (segment start = its position in that export's
   timeline, cards and gaps included). Written as `<export>.srt` and burned
   in via the ffmpeg `subtitles` filter in the same assembly pass.
   Concatenating a segment's cue text reproduces the script line exactly
   (modulo whitespace).
6. **QC** — per export: ffprobe stream sanity (h264 + aac, expected size),
   loudnorm analysis (integrated LUFS + true peak), and a silencedetect map
   (`noise=-45dB:d=1.0`). Gates: LUFS within −16 ± 1.0; true peak ≤ −1.0 dBTP;
   duration within 0.5 s of plan; no silence run outside the expected silent
   regions (cards + gaps, ±0.15 s tolerance). Any gate failure → exit 5 and
   **no `package.json`**.
7. **Package** — `package.json` carries the 7 PackageInfo fields
   (`captionsStatus: "ready"`, `durationLabel` from the 16:9 export,
   `creditCost: 0`, the recorded-mode `creditBreakdown`, `coverCard` naming
   the 9:16 cover render + the 16:9 export's sha256 prefix), plus
   `exports[]` (`name`, `file`, `sha256`, `durationS`, QC summary) and
   `ledgerEntry` (`creditsDelta: 0`, `productionMode: "recorded_footage"`).

## Loudness choice

**Single-pass** `loudnorm=I=-16:TP=-1.5:LRA=11` on the final audio mix of
each export, inside the assembly graph. Chosen over measured two-pass for
determinism: the same inputs always produce the same filter graph and the
same output, with no analysis state carried between runs. QC then measures
the finished file with a loudnorm analysis pass and enforces the contract
gates (−16 ± 1.0 LUFS, TP ≤ −1.0 dBTP), so a single-pass miss fails loudly
instead of shipping.

## Exit codes

| Code | `report.json` status | Meaning |
|---|---|---|
| 0 | `done` | exports built, QC passed, `package.json` written |
| 1 | `error` / `assembly_failed` | unreadable manifest or an ffmpeg assembly failure |
| 2 | `blocked_script_hash` | mode is not `recorded_footage`, or script hash ≠ approved hash |
| 3 | `blocked_missing_inputs` | inputs missing or hash-mismatched; `report.missing` lists every `{segment, file, reason}` |
| 4 | `short_over_cap` | 9:16 export total exceeds 60.0 s (checked before rendering) |
| 5 | `qc_failed` | an export failed a QC gate; details in `qc-<name>.json`; no `package.json` |
| 6 | `graphics_failed` | a kit `render.sh` call failed; stderr tail recorded in the report |

## Staging fixture

`manifest.fixture.json` is the contract §6 staging fixture: the Ep 7
intercompany material in `~/workspace/video-production/proof-run-ep7`
(narration `s2–s9.mp3`, stills in `assembly/work/`), renumbered S1–S8.
Its `scriptText` is the words **actually spoken** in those recordings —
verified by transcription against the narration MP3s and the shipped Ep 7
captions (segment boundaries line up with the 0.4 s gaps) — sourced from
`~/workspace/video-production/studio-builds/recorded-mode-staging/fixture-script.txt`
(trailing newline stripped; sha256
`d2b7d8e75b160fdfcc08542aedd23bb4a306c58bbd35c0822e5449fd30ce09bb`).
Note this spoken script is longer than, and differs from, the draft script
stored in the Studio app's seed data — the recordings are ground truth.
S6 ("The four kinds") has no still of its own in the fixture set, so it
uses a `"card": "title"` title card. The Short selects S4 + S8 (cover
1.5 s + 33.78 s + 0.4 s gap + 22.75 s ≈ 58.4 s, under the 60 s cap).

## Batch production and motion clips

See the [weekly operator runbook](../../docs/WEEKLY-VIDEO-PRODUCTION.md) for
the batch entry point, one-export-per-job plan, and the opt-in hashed
`motion` scene. Use `--check` on this worker with a scratch output directory
to stop after media and timeline validation and before rendering graphics.
The batch runner handles that scratch directory for you. Legacy title and
still scenes continue to use their existing path.
