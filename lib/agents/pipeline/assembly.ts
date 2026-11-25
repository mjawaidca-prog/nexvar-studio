/**
 * Nexvar Studio — Stage 3, Wave 3: the Assembly agent.
 *
 * Builds the assembly plan for a job in production, in the exact shape of
 * the hand-built plans that shipped Ep 1 / Ep 8 / S1-X2 Loans
 * (your_files/nexvar-training-videos/<episode>/build/assembly-plan.json):
 * an ordered assembly list of strings, narration slice map, captions line,
 * loudness line and a total duration estimate — plus the structured fields
 * (cards, gap, join method, lower-thirds) the execution plane works from.
 *
 * House recipe (studio-kit/RECIPE-TRAINING-EPISODE.md + the Nov 21, 2026
 * audio lesson): intro card 2 s → segments joined with 0.4 s gaps → outro
 * card 2 s; ONE ffmpeg pass with the concat FILTER (decode every segment,
 * aresample 48 kHz + pad/trim each audio to its exact length, asetpts) —
 * never stream-copy concat across mixed audio layouts; captions burned in
 * per studio-kit/captions-style.ass AND a captions.srt shipped; lower-third
 * chapter labels at each screen section; loudness −16 LUFS, TP ≤ −1.0 dBTP.
 *
 * This module PLANS the assembly; it does not run ffmpeg and it does not
 * write jobs.packageInfo — the package is recorded by the execution plane
 * once the real files exist, and QA guards it before Tap 2.
 */

import type { Job } from "../../types";
import { DETERMINISTIC_PLAN_BANNER, blockedOutcome, readyOutcome, type PipelineOptions, type PipelineOutcome } from "./shared";

const AGENT_ID = "assembly" as const;

// ---------------------------------------------------------------------------
// The house recipe constants
// ---------------------------------------------------------------------------

export const INTRO_CARD_S = 2;
export const OUTRO_CARD_S = 2;
export const SEGMENT_GAP_S = 0.4;
export const INTRO_CARD_FILE = "studio-kit/intro-card-1920x1080.png";
export const OUTRO_CARD_FILE = "studio-kit/outro-card-1920x1080.png";
export const CAPTION_STYLE_FILE = "studio-kit/captions-style.ass";
export const LOWER_THIRD_FILE = "studio-kit/lower-third-1920x1080.png";
export const LOUDNESS_SPEC = "-16 LUFS / TP <= -1.0 dBTP, one-pass concat-filter assembly";
export const JOIN_METHOD =
  "Single ffmpeg pass, concat FILTER: decode every segment, aresample=48000 + apad/atrim each audio to its exact segment length, asetpts, concat n=v:1:a:1, subtitles in the same graph. Never stream-copy concat (Nov 21, 2026 audio lesson).";
export const CAPTIONS_SPEC =
  "Phrase-timed from the approved script at assembly offsets; burn in per kit captions-style.ass AND ship captions.srt for the caption track (Loans pattern). Cues ≤ ~82 chars.";

// ---------------------------------------------------------------------------
// Inputs / plan
// ---------------------------------------------------------------------------

export interface AssemblySegmentInput {
  /** "S1", "S2", … matching the approved script / production plan. */
  id: string;
  kind: "avatar" | "screens";
  /** Measured duration of the rendered segment / narration slice, seconds. */
  durationS: number;
  /** Where the media lives, e.g. "production/avatar-S1-hook.mp4". */
  sourceFile: string;
  /** What the segment shows, e.g. "Chart of Accounts still(s)" — becomes the order-line note and the lower-third label. */
  label?: string;
  /** Narration slice inside a combined narration file, e.g. "0.00-6.68" (Ep 1/Ep 8 plan format). */
  narrationSlice?: string;
}

export interface LowerThirdCue {
  segmentId: string;
  label: string;
  /** Offset of the segment start in the assembled timeline, seconds. */
  atS: number;
}

export interface AssemblyPlan {
  episode: string;
  jobId: string;
  /** The shipped plan format: ordered human-readable assembly steps. */
  assemblyOrder: string[];
  narrationSlices: Record<string, string>;
  captions: string;
  loudness: string;
  totalEstimateS: number;
  introCardS: number;
  outroCardS: number;
  gapS: number;
  joinMethod: string;
  captionStyleFile: string;
  captionFiles: string[];
  lowerThirds: LowerThirdCue[];
  notes: string[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function buildAssemblyPlan(job: Job, segments: AssemblySegmentInput[], options: PipelineOptions = {}): PipelineOutcome<AssemblyPlan> {
  const startedAt = options.startedAt ?? new Date();

  if (job.status !== "in_production") {
    return blockedOutcome(
      AGENT_ID,
      job,
      `Job is "${job.status}", not in_production. Assembly only plans packages for jobs whose segments are rendered (registry: Assembly works in_production).`,
      startedAt,
    );
  }
  if (job.packageInfo) {
    return blockedOutcome(
      AGENT_ID,
      job,
      "Job already has a package recorded — QA holds the next move (routing: in_production + package → QA). Re-assembly would rewrite package fields and void any Tap 2; Assembly refuses.",
      startedAt,
    );
  }
  if (segments.length === 0) {
    return blockedOutcome(AGENT_ID, job, "No rendered segments supplied — nothing to assemble. Clone/Production renders come first.", startedAt);
  }
  const bad = segments.find((s) => !(s.durationS > 0) || !s.sourceFile);
  if (bad) {
    return blockedOutcome(
      AGENT_ID,
      job,
      `Segment ${bad.id} is missing a measured duration or source file — assembly plans are built from measured media, not guesses.`,
      startedAt,
    );
  }

  const order: string[] = [`intro card (kit intro-card-1920x1080.png, ${INTRO_CARD_S.toFixed(1)}s, silent)`];
  const slices: Record<string, string> = {};
  const lowerThirds: LowerThirdCue[] = [];
  let cursor = INTRO_CARD_S;
  let segmentsTotal = 0;

  segments.forEach((segment, i) => {
    if (i > 0) {
      order.push(`gap ${SEGMENT_GAP_S}`);
      cursor += SEGMENT_GAP_S;
    }
    const note = segment.label ? ` (${segment.label})` : "";
    order.push(`${segment.id} ${segment.kind} ${segment.durationS.toFixed(2)}${note}`);
    if (segment.narrationSlice) slices[segment.id] = segment.narrationSlice;
    if (segment.kind === "screens" && segment.label) {
      lowerThirds.push({ segmentId: segment.id, label: segment.label, atS: round1(cursor) });
    }
    cursor += segment.durationS;
    segmentsTotal += segment.durationS;
  });
  order.push(`outro card (kit outro-card-1920x1080.png, ${OUTRO_CARD_S.toFixed(1)}s, silent)`);

  const gapsTotal = SEGMENT_GAP_S * (segments.length - 1);
  const plan: AssemblyPlan = {
    episode: job.title,
    jobId: job.id,
    assemblyOrder: order,
    narrationSlices: slices,
    captions: CAPTIONS_SPEC,
    loudness: LOUDNESS_SPEC,
    totalEstimateS: round1(INTRO_CARD_S + segmentsTotal + gapsTotal + OUTRO_CARD_S),
    introCardS: INTRO_CARD_S,
    outroCardS: OUTRO_CARD_S,
    gapS: SEGMENT_GAP_S,
    joinMethod: JOIN_METHOD,
    captionStyleFile: CAPTION_STYLE_FILE,
    captionFiles: ["captions.srt (shipped for the caption track)", "burned-in captions via captions-style.ass (same pass)"],
    lowerThirds,
    notes: [
      DETERMINISTIC_PLAN_BANNER,
      "Assemble in ONE ffmpeg pass with the concat filter (see joinMethod) — then QA runs the full audio standard before the package is recorded for Tap 2.",
      "Still-based screen segments need their captures in place before assembly; if a capture is missing, the job waits on Muhammad's screenshots — Assembly never invents a screen.",
    ],
  };

  return readyOutcome(
    AGENT_ID,
    job,
    plan,
    `Assembly plan for "${job.title}": ${segments.length} segment(s), ≈${plan.totalEstimateS}s total (intro ${INTRO_CARD_S}s + segments + ${SEGMENT_GAP_S}s gaps + outro ${OUTRO_CARD_S}s), ${lowerThirds.length} lower-third chapter label(s).`,
    startedAt,
  );
}
