/**
 * Nexvar Studio — Stage 3, Wave 3: the QA agent.
 *
 * The house QC standard as an executable checks spec (STAGE3-AGENTS-DESIGN.md
 * §4.6, the standard written after Muhammad caught the Loans episode's
 * silent middle on 2026-11-22): a render is never verified on frames alone.
 *
 * QA_CHECKS is the checklist — each entry names the tool, the exact command
 * shape, and what passing means. evaluatePackage() applies MEASUREMENTS
 * taken by the execution plane (ffmpeg/ffprobe output) to that spec and
 * returns a verdict:
 *
 * - "pass"       — every applicable check was measured and passed. Only a
 *                  pass may release the job to package_review (registry
 *                  gate: guards_tap2).
 * - "fail"       — at least one measured check failed; defects are listed
 *                  and the job stays in in_production.
 * - "incomplete" — at least one applicable check was never measured. An
 *                  unmeasured check is NOT a pass; QA says so rather than
 *                  waving the package through.
 *
 * This module judges measurements; it does not run ffmpeg itself.
 */

import type { Job } from "../../types";
import { blockedOutcome, readyOutcome, type PipelineOptions, type PipelineOutcome } from "./shared";

const AGENT_ID = "qa" as const;

// ---------------------------------------------------------------------------
// The standard (design §4.6 — do not loosen these numbers quietly)
// ---------------------------------------------------------------------------

export const SILENCE_NOISE_DB = -45;
export const SILENCE_MIN_DURATION_S = 3;
export const SEGMENT_VOLUME_MIN_DB = -20;
export const SEGMENT_VOLUME_MAX_DB = -17;
export const INTEGRATED_LUFS_TARGET = -16;
export const INTEGRATED_LUFS_TOLERANCE = 1;
export const TRUE_PEAK_MAX_DBTP = -1.0;
export const CAPTION_CUE_MAX_CHARS = 82;
/** Cover card hold on slide-based Shorts, counted inside the length cap (DECISIONS 2026-11-09). */
export const COVER_CARD_HOLD_S = 1.5;

// ---------------------------------------------------------------------------
// The checks spec
// ---------------------------------------------------------------------------

export interface QACheckSpec {
  id: string;
  name: string;
  tool: string;
  /** Command template; <file> / <start> / <segment> are filled by the execution plane. */
  command: string;
  expect: string;
  /** The standing rule this check enforces. */
  standard: string;
  /** Short formats only (cover card first frame); false = applies to every package. */
  shortFormatsOnly: boolean;
}

export const QA_CHECKS: readonly QACheckSpec[] = [
  {
    id: "silence-map",
    name: "Full silence map",
    tool: "ffmpeg silencedetect",
    command: "ffmpeg -i <file> -af silencedetect=noise=-45dB:d=3 -f null -",
    expect: "Zero silence hits across the whole cut",
    standard: "Design §4.6 — the Nov 21, 2026 Loans audio fault (mono narration joined into a stereo file, closing segment silent) is why this map exists. Frames alone never verify a render.",
    shortFormatsOnly: false,
  },
  {
    id: "segment-volume",
    name: "Per-segment narration volume",
    tool: "ffmpeg volumedetect",
    command: "ffmpeg -ss <start> -t 10 -i <file> -af volumedetect -f null -  (once per segment, 10-second window inside it)",
    expect: "Mean volume ≈ −17 to −20 dB inside EVERY segment",
    standard: "Design §4.6 — a segment can be present in the file and still be silent or buried; every segment is measured, not sampled.",
    shortFormatsOnly: false,
  },
  {
    id: "integrated-loudness",
    name: "Integrated loudness",
    tool: "ffmpeg loudnorm (measure) / ebur128",
    command: "ffmpeg -i <file> -af loudnorm=print_format=json -f null -",
    expect: "Integrated loudness −16 LUFS (±1)",
    standard: "House loudness standard for every shipped cut.",
    shortFormatsOnly: false,
  },
  {
    id: "true-peak",
    name: "True peak ceiling",
    tool: "ffmpeg loudnorm (measure) / ebur128",
    command: "ffmpeg -i <file> -af ebur128=peak=true -f null -",
    expect: "True peak ≤ −1.0 dBTP",
    standard: "House loudness standard — no clipped peaks on any platform transcode.",
    shortFormatsOnly: false,
  },
  {
    id: "captions-srt",
    name: "Captions file shipped",
    tool: "file check + cue audit",
    command: "test -s captions.srt && audit cues (each ≤ ~82 chars, timed to the final cut)",
    expect: "captions.srt exists, is non-empty, and PackageInfo.captionsStatus is \"ready\"",
    standard: "Existing Studio gate, generalized: a package cannot be approved without subtitle captions (DECISIONS.md). Training videos are watched muted at work — captions are the lesson.",
    shortFormatsOnly: false,
  },
  {
    id: "captions-burned",
    name: "Captions burned in",
    tool: "frame grabs at caption cues",
    command: "ffmpeg -ss <cue-time> -i <file> -frames:v 1 grab.png  (at several cue times)",
    expect: "Boxed captions visible per studio-kit/captions-style.ass at the grabbed cues",
    standard: "Assembly recipe: captions are burned in the same ffmpeg pass AND shipped as .srt — both, not either.",
    shortFormatsOnly: false,
  },
  {
    id: "cover-card-first-frame",
    name: "Cover card is the first frame",
    tool: "frame grab at t=0",
    command: "ffmpeg -i <file> -frames:v 1 first-frame.png",
    expect: "First frame is the cover card (his photo + the hook in big bold text), held ≈1.5 s, counted inside the length cap",
    standard: "Standing rule (2026-10-21, DECISIONS 2026-11-09): slide-based Shorts/Reels open with the cover card so the platform-picked cover frame is never a blank slide.",
    shortFormatsOnly: true,
  },
  {
    id: "transcript-vs-script",
    name: "Narration matches the approved script",
    tool: "word-level transcription (faster-whisper) + diff",
    command: "transcribe_words.py <file> → diff transcript against the Tap-1-approved scriptText",
    expect: "Verbatim match, including every figure and account number (a single wrong number is a material defect)",
    standard: "Design §4.1/§4.9 + DECISIONS Q4: any wrong number a viewer would act on is material — hold and correct through the approval path.",
    shortFormatsOnly: false,
  },
  {
    id: "package-fields",
    name: "Package record complete",
    tool: "PackageInfo audit",
    command: "(data check on jobs.packageInfo)",
    expect: "Title, description, captions status, duration, measured credit cost + breakdown, and cover card all recorded",
    standard: "The Nov 23, 2026 lesson: a package recorded without its packageInfo shows \"No package yet\" at Tap 2 — the fields ARE the review.",
    shortFormatsOnly: false,
  },
];

const SHORT_KINDS: ReadonlySet<Job["kind"]> = new Set(["marketing_short", "quiz"]);

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

/** Measurements the execution plane brings back from the tools above. Undefined = never measured. */
export interface QAMeasurements {
  silenceHits?: number;
  /** One mean-volume reading per segment, dB. */
  segmentVolumesDb?: number[];
  integratedLufs?: number;
  truePeakDbtp?: number;
  captionsSrtPresent?: boolean;
  captionsBurnedIn?: boolean;
  coverCardFirstFrame?: boolean;
  transcriptMatchesScript?: boolean;
}

export type QACheckStatus = "pass" | "fail" | "not_measured";

export interface QACheckResult {
  checkId: string;
  name: string;
  status: QACheckStatus;
  detail: string;
}

export interface QAReport {
  jobId: string;
  jobTitle: string;
  verdict: "pass" | "fail" | "incomplete";
  checks: QACheckResult[];
  /** Human-readable defect list — on fail/incomplete this is what goes into jobs.status_note. */
  defects: string[];
  /** True only on verdict "pass": QA releases the job to package_review. */
  releasesToPackageReview: boolean;
}

function measured(checkId: string, ok: boolean, passDetail: string, failDetail: string): QACheckResult {
  const spec = QA_CHECKS.find((c) => c.id === checkId)!;
  return { checkId, name: spec.name, status: ok ? "pass" : "fail", detail: ok ? passDetail : failDetail };
}

function notMeasured(checkId: string): QACheckResult {
  const spec = QA_CHECKS.find((c) => c.id === checkId)!;
  return { checkId, name: spec.name, status: "not_measured", detail: `Not measured — run: ${spec.command}` };
}

export function evaluatePackage(job: Job, measurements: QAMeasurements, options: PipelineOptions = {}): PipelineOutcome<QAReport> {
  const startedAt = options.startedAt ?? new Date();

  if (!job.packageInfo) {
    return blockedOutcome(
      AGENT_ID,
      job,
      "Job has no package recorded — nothing to QA. Assembly/execution records the package first; QA guards it before Tap 2.",
      startedAt,
    );
  }
  const pkg = job.packageInfo;
  const isShort = SHORT_KINDS.has(job.kind);
  const results: QACheckResult[] = [];

  results.push(
    measurements.silenceHits === undefined
      ? notMeasured("silence-map")
      : measured(
          "silence-map",
          measurements.silenceHits === 0,
          "Silence map clean: zero hits at −45 dB / 3 s across the whole cut.",
          `Silence map found ${measurements.silenceHits} hit(s) at −45 dB / 3 s — dead air or a dropped segment.`,
        ),
  );

  if (measurements.segmentVolumesDb === undefined || measurements.segmentVolumesDb.length === 0) {
    results.push(notMeasured("segment-volume"));
  } else {
    const out = measurements.segmentVolumesDb
      .map((db, i) => ({ db, i }))
      .filter(({ db }) => db < SEGMENT_VOLUME_MIN_DB || db > SEGMENT_VOLUME_MAX_DB);
    results.push(
      measured(
        "segment-volume",
        out.length === 0,
        `All ${measurements.segmentVolumesDb.length} segment(s) in the −17..−20 dB narration band.`,
        `Segment volume out of band (−17..−20 dB): ${out.map(({ db, i }) => `segment ${i + 1} at ${db} dB`).join("; ")}.`,
      ),
    );
  }

  results.push(
    measurements.integratedLufs === undefined
      ? notMeasured("integrated-loudness")
      : measured(
          "integrated-loudness",
          Math.abs(measurements.integratedLufs - INTEGRATED_LUFS_TARGET) <= INTEGRATED_LUFS_TOLERANCE,
          `Integrated loudness ${measurements.integratedLufs} LUFS (target −16 ±1).`,
          `Integrated loudness ${measurements.integratedLufs} LUFS — outside −16 ±1 LUFS.`,
        ),
  );

  results.push(
    measurements.truePeakDbtp === undefined
      ? notMeasured("true-peak")
      : measured(
          "true-peak",
          measurements.truePeakDbtp <= TRUE_PEAK_MAX_DBTP,
          `True peak ${measurements.truePeakDbtp} dBTP (≤ −1.0).`,
          `True peak ${measurements.truePeakDbtp} dBTP — above the −1.0 dBTP ceiling.`,
        ),
  );

  results.push(
    measurements.captionsSrtPresent === undefined
      ? notMeasured("captions-srt")
      : measured(
          "captions-srt",
          measurements.captionsSrtPresent && pkg.captionsStatus === "ready",
          "captions.srt shipped and PackageInfo.captionsStatus is \"ready\".",
          !measurements.captionsSrtPresent
            ? "captions.srt missing or empty — no package reaches Tap 2 without captions."
            : `PackageInfo.captionsStatus is "${pkg.captionsStatus}", not "ready".`,
        ),
  );

  results.push(
    measurements.captionsBurnedIn === undefined
      ? notMeasured("captions-burned")
      : measured(
          "captions-burned",
          measurements.captionsBurnedIn,
          "Burned-in captions confirmed on frame grabs (kit boxed style).",
          "Burned-in captions not visible on frame grabs — captions must be in the picture AND in the .srt.",
        ),
  );

  if (isShort) {
    results.push(
      measurements.coverCardFirstFrame === undefined
        ? notMeasured("cover-card-first-frame")
        : measured(
            "cover-card-first-frame",
            measurements.coverCardFirstFrame,
            "First frame is the cover card (his photo + hook).",
            "First frame is NOT the cover card — a slide-based Short never opens on content or a blank slide.",
          ),
    );
  }

  results.push(
    measurements.transcriptMatchesScript === undefined
      ? notMeasured("transcript-vs-script")
      : measured(
          "transcript-vs-script",
          measurements.transcriptMatchesScript,
          "Transcript matches the Tap-1-approved script verbatim.",
          "Transcript differs from the approved script — any wrong figure/account number is a material defect (DECISIONS Q4).",
        ),
  );

  const missingFields = [
    pkg.title ? null : "title",
    pkg.description ? null : "description",
    pkg.durationLabel ? null : "duration",
    pkg.creditBreakdown ? null : "credit breakdown",
    pkg.coverCard ? null : "cover card",
  ].filter((x): x is string => x !== null);
  results.push(
    measured(
      "package-fields",
      missingFields.length === 0,
      "PackageInfo complete (title, description, captions status, duration, credit cost + breakdown, cover card).",
      `PackageInfo incomplete — missing: ${missingFields.join(", ")}.`,
    ),
  );

  const defects = results.filter((r) => r.status !== "pass").map((r) => `${r.name}: ${r.detail}`);
  const anyFail = results.some((r) => r.status === "fail");
  const anyUnmeasured = results.some((r) => r.status === "not_measured");
  const verdict: QAReport["verdict"] = anyFail ? "fail" : anyUnmeasured ? "incomplete" : "pass";

  const report: QAReport = {
    jobId: job.id,
    jobTitle: job.title,
    verdict,
    checks: results,
    defects,
    releasesToPackageReview: verdict === "pass",
  };

  const summary =
    verdict === "pass"
      ? `QA PASS for "${job.title}" — all ${results.length} checks measured and green; job may proceed to package_review.`
      : verdict === "fail"
        ? `QA FAIL for "${job.title}" — ${defects.length} defect(s); job held in in_production. First: ${defects[0]}`
        : `QA INCOMPLETE for "${job.title}" — ${defects.length} check(s) unmeasured or failing; an unmeasured check is not a pass. First: ${defects[0]}`;

  return readyOutcome(AGENT_ID, job, report, summary, startedAt);
}
