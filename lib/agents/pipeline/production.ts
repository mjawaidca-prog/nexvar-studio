/**
 * Nexvar Studio — Stage 3, Wave 3: the Clone / Production agent.
 *
 * Turns a Tap-1-approved script into a HeyGen production spec: per-segment
 * render settings on Muhammad's LOCKED voice and LOCKED photo avatar
 * (video-production/studio-kit/PRODUCTION-LOCK.md, 2026-11-05), plus a
 * credit estimate per segment from the measured plan economics.
 *
 * The gate is the point (registry: requires_tap1): this is the only agent
 * whose downstream step spends credits, so it refuses unless the job is in
 * script_approved AND Tap 1 is current (hash matches — routing.ts
 * approvalCurrent, the same check the Brain routes on).
 *
 * This module PLANS renders; it never executes one. Renders run on the
 * HeyGen plan session (OAuth, never the API key), one at a time, and the
 * ledger records MEASURED deltas after each render — estimates produced
 * here are labelled estimates and are never written to the ledger
 * (STAGE3-AGENTS-DESIGN.md §4.8).
 */

import type { Approval, Job, JobKind } from "../../types";
import { approvalCurrent } from "../routing";
import { DETERMINISTIC_PLAN_BANNER, blockedOutcome, readyOutcome, type PipelineOptions, type PipelineOutcome } from "./shared";

const AGENT_ID = "clone-production" as const;

// ---------------------------------------------------------------------------
// The production lock (PRODUCTION-LOCK.md — do not drift from these values)
// ---------------------------------------------------------------------------

/**
 * Locked production voice — VERSIONED CONFIG (Arena drift fix, Dec 7,
 * 2026: this constant still named the v1 voice a day after v2 locked).
 *   v1: "Jawaid Muhammad — Fresh Nov 5"   (locked Nov 5, 2026 — retired, kept on record)
 *   v2: "Jawaid Muhammad — Energetic Dec 6" (locked Dec 6, 2026 — CURRENT)
 * When the voice is re-locked, bump the version and change the pair below
 * together; never edit the name in place without a version bump.
 */
export const PRODUCTION_VOICE_VERSION = 2;
export const PRODUCTION_VOICE = "Jawaid Muhammad — Energetic Dec 6";
/** HeyGen voice id of the locked v2 clone (Dec 6, 2026 lock record). */
export const PRODUCTION_VOICE_ID = "f3442a9b1ba145b29414891a544377e5";
export const PRODUCTION_AVATAR = "Jawaid Muhammad";
export const PRODUCTION_AVATAR_LOOK = "Favourited look — light-blue blazer over black shirt, smiling, light background";
/** Cloned-voice/avatar output is always flagged as a clone, never passed off as a live recording. */
export const CLONE_FLAG = "AI clone of Muhammad Jawaid (locked voice + photo avatar) — flagged as a clone wherever it ships";

// ---------------------------------------------------------------------------
// Measured credit economics (HeyGen Creator plan session, Oct–Nov 2026)
// ---------------------------------------------------------------------------

/** Turbo avatar renders: ≈0.82 credits/sec (Ep 7: 33 s hook → 27 credits; 31 s close → 25). */
export const TURBO_CREDITS_PER_SECOND = 0.82;
/** Voice-only TTS: 1 credit per 1,000 characters (Ep 7: 3,901 chars → 3 credits). */
export const TTS_CREDITS_PER_1000_CHARS = 1;
/** Rough narration pace used only when a segment carries no measured duration: ≈13 chars/sec spoken. */
export const SPEAKING_CHARS_PER_SECOND = 13;

// ---------------------------------------------------------------------------
// Per-kind render settings
// ---------------------------------------------------------------------------

export interface ProductionKindSettings {
  orientation: "landscape" | "vertical";
  resolution: string;
  /** Short formats open with the cover card as first frame (DECISIONS 2026-11-09). */
  coverCardFirstFrame: boolean;
  notes: string;
}

export const PRODUCTION_SETTINGS_BY_KIND: Record<JobKind, ProductionKindSettings> = {
  training_episode: {
    orientation: "landscape",
    resolution: "1920x1080",
    coverCardFirstFrame: false,
    notes: "Avatar hook/close full-screen landscape; screen segments carry narration audio only (no avatar render).",
  },
  lesson: {
    orientation: "landscape",
    resolution: "1920x1080",
    coverCardFirstFrame: false,
    notes: "Avatar hook/close landscape; lesson body may use presenter corner-circle framing (photo-avatar teeth limit, PRODUCTION-LOCK.md).",
  },
  marketing_short: {
    orientation: "vertical",
    resolution: "1080x1920",
    coverCardFirstFrame: true,
    notes: "Short/Reel cut: cover card first frame ≈1.5 s, counted inside the ≤60 s cap; one sentence selection serves YouTube Short + Facebook Reel.",
  },
  quiz: {
    orientation: "vertical",
    resolution: "1080x1920",
    coverCardFirstFrame: true,
    notes: "Quiz Short: question cards + avatar framing, cover card first frame ≈1.5 s inside the cap.",
  },
  promo: {
    orientation: "landscape",
    resolution: "1920x1080",
    coverCardFirstFrame: false,
    notes: "Hero promo landscape; vertical/Short cuts are derived from the same renders at Assembly, not re-rendered.",
  },
  app_promo: {
    orientation: "landscape",
    resolution: "1920x1080",
    coverCardFirstFrame: false,
    notes: "Hero promo landscape; cuts derived at Assembly.",
  },
};

// ---------------------------------------------------------------------------
// Script segmentation
// ---------------------------------------------------------------------------

export type SegmentRenderKind = "avatar" | "narration";

export interface ScriptSegment {
  /** "S1", "S2", … as headed in the approved script. */
  id: string;
  /** The full header line, e.g. "S1 · HOOK (avatar, full screen)". */
  header: string;
  kind: SegmentRenderKind;
  /** Spoken text under the header (narration lines only). */
  text: string;
  chars: number;
}

const SEGMENT_HEADER = /^S(\d+)\s*·\s*(.+)$/;

/**
 * Split an approved script into its segments. The shipped script format
 * heads each segment `S<n> · <NAME> (<staging>)`; a segment renders on the
 * avatar when its header says so, otherwise its text is narration audio
 * over screens/cards. Parsing stops at a SHOT LIST section. Returns [] when
 * the script has no segment structure — the caller blocks on that.
 */
export function parseScriptSegments(scriptText: string): ScriptSegment[] {
  const segments: ScriptSegment[] = [];
  let current: { id: string; header: string; kind: SegmentRenderKind; lines: string[] } | null = null;
  const flush = () => {
    if (!current) return;
    const text = current.lines.join("\n").trim();
    segments.push({ id: current.id, header: current.header, kind: current.kind, text, chars: text.length });
  };
  for (const rawLine of scriptText.split("\n")) {
    const line = rawLine.trim();
    if (/^SHOT LIST\b/i.test(line)) break;
    const m = SEGMENT_HEADER.exec(line);
    if (m) {
      flush();
      current = {
        id: `S${m[1]}`,
        header: line,
        kind: /avatar/i.test(line) ? "avatar" : "narration",
        lines: [],
      };
    } else if (current && line.length > 0) {
      current.lines.push(line);
    }
  }
  flush();
  return segments;
}

// ---------------------------------------------------------------------------
// Credit estimates — labelled estimates, never ledger entries
// ---------------------------------------------------------------------------

export function estimateAvatarCredits(durationS: number): number {
  return Math.max(1, Math.round(durationS * TURBO_CREDITS_PER_SECOND));
}

export function estimateNarrationCredits(chars: number): number {
  return Math.max(1, Math.floor((chars / 1000) * TTS_CREDITS_PER_1000_CHARS));
}

export function estimateSegmentSeconds(segment: ScriptSegment): number {
  return Math.max(1, Math.round(segment.chars / SPEAKING_CHARS_PER_SECOND));
}

// ---------------------------------------------------------------------------
// The production plan
// ---------------------------------------------------------------------------

export interface SegmentProductionSpec {
  segmentId: string;
  header: string;
  kind: SegmentRenderKind;
  voice: string;
  /** Avatar segments only; narration renders voice-only (no avatar, no video). */
  avatar: string | null;
  avatarLook: string | null;
  orientation: "landscape" | "vertical";
  resolution: string;
  /** Renders run on the plan session only — the ledger refuses api_key rows without an approved cap. */
  authMode: "oauth_plan";
  chars: number;
  estimatedSeconds: number;
  estimatedCredits: number;
  estimateBasis: string;
}

export interface ProductionPlan {
  jobId: string;
  jobTitle: string;
  kind: JobKind;
  voice: string;
  avatar: string;
  avatarLook: string;
  cloneFlag: string;
  authMode: "oauth_plan";
  settings: ProductionKindSettings;
  segments: SegmentProductionSpec[];
  totalEstimatedCredits: number;
  totalAvatarSeconds: number;
  totalNarrationChars: number;
  notes: string[];
}

export function planProduction(job: Job, approvals: Approval[] = [], options: PipelineOptions = {}): PipelineOutcome<ProductionPlan> {
  const startedAt = options.startedAt ?? new Date();

  if (job.status !== "script_approved") {
    return blockedOutcome(
      AGENT_ID,
      job,
      `Job is "${job.status}", not script_approved. Clone/Production only plans renders for Tap-1-approved scripts (registry gate: requires_tap1).`,
      startedAt,
    );
  }
  if (!approvalCurrent(job, approvals, "script")) {
    return blockedOutcome(
      AGENT_ID,
      job,
      "Tap 1 is missing or void (script changed after approval, or no approval on record). Clone/Production refuses to plan credit spend on a non-current approval.",
      startedAt,
    );
  }

  const segments = parseScriptSegments(job.scriptText);
  if (segments.length === 0) {
    return blockedOutcome(
      AGENT_ID,
      job,
      "Approved script has no segment structure (no `S<n> · …` headers) — nothing to spec renders from. The script specialist must re-draft in segment format.",
      startedAt,
    );
  }

  const settings = PRODUCTION_SETTINGS_BY_KIND[job.kind];
  const specs: SegmentProductionSpec[] = segments.map((segment) => {
    const estimatedSeconds = estimateSegmentSeconds(segment);
    const isAvatar = segment.kind === "avatar";
    return {
      segmentId: segment.id,
      header: segment.header,
      kind: segment.kind,
      voice: PRODUCTION_VOICE,
      avatar: isAvatar ? PRODUCTION_AVATAR : null,
      avatarLook: isAvatar ? PRODUCTION_AVATAR_LOOK : null,
      orientation: settings.orientation,
      resolution: settings.resolution,
      authMode: "oauth_plan",
      chars: segment.chars,
      estimatedSeconds,
      estimatedCredits: isAvatar ? estimateAvatarCredits(estimatedSeconds) : estimateNarrationCredits(segment.chars),
      estimateBasis: isAvatar
        ? `Turbo ≈${TURBO_CREDITS_PER_SECOND} credits/sec × ~${estimatedSeconds}s (duration estimated from ${segment.chars} chars at ≈${SPEAKING_CHARS_PER_SECOND} chars/sec; re-measure off the HeyGen account after the render)`
        : `Voice-only TTS at ${TTS_CREDITS_PER_1000_CHARS} credit per 1,000 chars × ${segment.chars} chars`,
    };
  });

  const plan: ProductionPlan = {
    jobId: job.id,
    jobTitle: job.title,
    kind: job.kind,
    voice: PRODUCTION_VOICE,
    avatar: PRODUCTION_AVATAR,
    avatarLook: PRODUCTION_AVATAR_LOOK,
    cloneFlag: CLONE_FLAG,
    authMode: "oauth_plan",
    settings,
    segments: specs,
    totalEstimatedCredits: specs.reduce((s, x) => s + x.estimatedCredits, 0),
    totalAvatarSeconds: specs.filter((x) => x.kind === "avatar").reduce((s, x) => s + x.estimatedSeconds, 0),
    totalNarrationChars: specs.filter((x) => x.kind === "narration").reduce((s, x) => s + x.chars, 0),
    notes: [
      DETERMINISTIC_PLAN_BANNER,
      "Estimates are planning figures only — the credit ledger records MEASURED deltas read off the HeyGen account after each render, one render at a time (design §4.8).",
      "Renders run on the HeyGen plan session (OAuth) only; HEYGEN_API_KEY stays unset.",
      settings.notes,
    ],
  };

  return readyOutcome(
    AGENT_ID,
    job,
    plan,
    `Production plan for "${job.title}": ${specs.length} segment(s), ≈${plan.totalEstimatedCredits} credits estimated (avatar ${plan.totalAvatarSeconds}s Turbo + ${plan.totalNarrationChars} narration chars). Locked voice/avatar; plan session only.`,
    startedAt,
  );
}
