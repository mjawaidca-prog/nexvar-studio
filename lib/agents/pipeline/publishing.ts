/**
 * Nexvar Studio — Stage 3, Wave 4: the Publishing agent.
 *
 * The expert publisher's PREP half: given a Tap-2-approved package, build
 * the posting pack — title, description, captions status, playlist routing,
 * destinations, chapters rule, pinned links comment, LinkedIn text — and
 * run the freshness recheck (DECISIONS.md Q2) before anything is handed
 * off.
 *
 * This agent PREPARES packs; it NEVER posts (parent instruction, and the
 * house rule: nothing publishes without Muhammad's approval — Tap 2 is
 * that approval, and the hand-off itself goes to the Social Media Desk for
 * training videos per the Nov 21, 2026 exception, or back to Muhammad as a
 * ready-to-post pack for everything else).
 *
 * The gate (registry: requires_tap2): refuses unless the job is in
 * package_approved AND Tap 2 is current (hash matches) AND Tap 1 is
 * still current (Arena review, Dec 7, 2026 — a void script approval is
 * not rescued by a current package approval). A stale approval
 * (>7 days, DECISIONS Q2) also blocks: the pack is not built until the
 * facts are re-verified — the job goes back, it does not go out.
 */

import type { Approval, Job, JobKind } from "../../types";
import { approvalCurrent } from "../routing";
import { DETERMINISTIC_PLAN_BANNER, blockedOutcome, readyOutcome, type PipelineOptions, type PipelineOutcome } from "./shared";

const AGENT_ID = "publishing" as const;

/** DECISIONS.md Q2: recheck applicability if more than this many days pass between package approval and posting. */
export const FRESHNESS_WINDOW_DAYS = 7;

// ---------------------------------------------------------------------------
// Playlist routing (verified against the live channel, Nov 22–24, 2026)
// ---------------------------------------------------------------------------

export function playlistFor(job: Job): string {
  switch (job.kind) {
    case "training_episode":
      return "Product Training";
    case "lesson":
      return "Learn";
    case "promo":
    case "app_promo":
      return "Nexvar Lab Updates";
    case "marketing_short":
      return "Follows the parent job's playlist (training → Product Training, lesson → Learn)";
    case "quiz":
      return "Learn";
  }
}

/** Long formats carry chapters derived from the finished export; short formats never do (DECISIONS 2026-11-09). */
export function chaptersRuleFor(kind: JobKind): string {
  switch (kind) {
    case "training_episode":
    case "lesson":
      return "Chapters required — derive timestamps from the finished export at posting time and put them in the description.";
    case "promo":
    case "app_promo":
      return "No chapters — promo cuts are short-form; chapters are never improvised.";
    case "marketing_short":
    case "quiz":
      return "Chapters N/A — Shorts/Reels/Stories carry no chapter list (DECISIONS 2026-11-09); the agent never improvises this.";
  }
}

/**
 * Who physically posts (Nov 21, 2026 workflow + exception): training videos
 * are handed to the Social Media Desk, which posts them; everything else is
 * a ready-to-post pack Muhammad posts himself.
 */
export function postingRouteFor(kind: JobKind): { route: "social_media_desk" | "ready_to_post_pack"; note: string } {
  if (kind === "training_episode") {
    return {
      route: "social_media_desk",
      note: "Hand off to the Social Media Desk (Muhammad's Nov 21, 2026 exception for training videos): full episode to the Product Training playlist + the 60–90 s Short; Muhammad does not post these himself.",
    };
  }
  return {
    route: "ready_to_post_pack",
    note: "Ready-to-post pack for Muhammad — he posts this himself (standing video-posting workflow, 2026-11-06).",
  };
}

export function destinationsFor(job: Job): string[] {
  switch (job.kind) {
    case "training_episode":
      return ["YouTube (full episode, Product Training playlist)", "YouTube Short / Facebook Reel (60–90 s trailer cut)", "Facebook (trailer post)", "LinkedIn (episode post)"];
    case "lesson":
      return ["YouTube (full lesson, Learn playlist)", "Facebook (lesson post)"];
    case "marketing_short":
    case "quiz":
      return ["YouTube Short", "Facebook Reel (mirrors the Short — DECISIONS 2026-11-09)", "Instagram Reel"];
    case "promo":
    case "app_promo":
      return ["YouTube (Nexvar Lab Updates playlist)", "LinkedIn (native video post)", "Facebook"];
  }
}

// ---------------------------------------------------------------------------
// The posting pack
// ---------------------------------------------------------------------------

export interface FreshnessCheck {
  /** decidedAt of the current Tap 2 approval. */
  approvedAt: string;
  ageDays: number;
  windowDays: number;
  recheckRequired: boolean;
  reason: string;
}

export interface PostingPack {
  jobId: string;
  jobTitle: string;
  kind: JobKind;
  title: string;
  description: string;
  captionsStatus: "ready" | "missing";
  durationLabel: string;
  creditCost: number;
  creditBreakdown: string;
  coverCard: string;
  playlist: string;
  destinations: string[];
  chaptersRule: string;
  /** Short formats open with the cover card as first frame (verified by QA before this pack exists). */
  coverCardFirstFrame: boolean;
  linksComment: string;
  linkedInText: string;
  postingRoute: "social_media_desk" | "ready_to_post_pack";
  freshness: FreshnessCheck;
  notes: string[];
}

function latestPackageApproval(approvals: Approval[], jobId: string): Approval | null {
  const rows = approvals.filter((a) => a.jobId === jobId && a.stage === "package");
  return rows.length > 0 ? rows[rows.length - 1] : null;
}

export function buildPostingPack(job: Job, approvals: Approval[] = [], options: PipelineOptions = {}): PipelineOutcome<PostingPack> {
  const startedAt = options.startedAt ?? new Date();
  const now = startedAt;

  if (job.status !== "package_approved") {
    return blockedOutcome(
      AGENT_ID,
      job,
      `Job is "${job.status}", not package_approved. Publishing only prepares packs for Tap-2-approved packages (registry gate: requires_tap2).`,
      startedAt,
    );
  }
  if (!job.packageInfo) {
    return blockedOutcome(AGENT_ID, job, "Job has no package recorded — there is nothing to publish. Assembly/QA come first.", startedAt);
  }
  if (!approvalCurrent(job, approvals, "package")) {
    return blockedOutcome(
      AGENT_ID,
      job,
      "Tap 2 is missing or void (package changed after approval, or no approval on record). Publishing refuses to prepare a pack on a non-current approval.",
      startedAt,
    );
  }
  if (!approvalCurrent(job, approvals, "script")) {
    return blockedOutcome(
      AGENT_ID,
      job,
      "Tap 1 is missing or void (script changed after its approval, or no approval on record). A current Tap 2 does not rescue a void Tap 1 — publishing refuses to prepare a pack (Arena review, Dec 7, 2026).",
      startedAt,
    );
  }

  const approval = latestPackageApproval(approvals, job.id)!;
  const ageDays = Math.max(0, Math.floor((now.getTime() - new Date(approval.decidedAt).getTime()) / 86_400_000));
  const freshness: FreshnessCheck = {
    approvedAt: approval.decidedAt,
    ageDays,
    windowDays: FRESHNESS_WINDOW_DAYS,
    recheckRequired: ageDays > FRESHNESS_WINDOW_DAYS,
    reason:
      ageDays > FRESHNESS_WINDOW_DAYS
        ? `${ageDays} days since Tap 2 — beyond the ${FRESHNESS_WINDOW_DAYS}-day freshness window (DECISIONS.md Q2).`
        : `${ageDays} day(s) since Tap 2 — inside the ${FRESHNESS_WINDOW_DAYS}-day freshness window.`,
  };
  if (freshness.recheckRequired) {
    return blockedOutcome(
      AGENT_ID,
      job,
      `Freshness recheck required: ${freshness.reason} The job goes back for re-verification of its facts before any pack is built — a stale approval never ships (DECISIONS.md Q2). The same applies immediately on any material CRA/source change, whatever the age.`,
      startedAt,
    );
  }

  const pkg = job.packageInfo;
  const route = postingRouteFor(job.kind);
  const isShort = job.kind === "marketing_short" || job.kind === "quiz";
  const watchLine = `Watch: ${pkg.title} — Nexvar Lab`;
  const pack: PostingPack = {
    jobId: job.id,
    jobTitle: job.title,
    kind: job.kind,
    title: pkg.title,
    description: pkg.description,
    captionsStatus: pkg.captionsStatus,
    durationLabel: pkg.durationLabel,
    creditCost: pkg.creditCost,
    creditBreakdown: pkg.creditBreakdown,
    coverCard: pkg.coverCard,
    playlist: playlistFor(job),
    destinations: destinationsFor(job),
    chaptersRule: chaptersRuleFor(job.kind),
    coverCardFirstFrame: isShort,
    linksComment: "Pinned links comment: the product/topic links named in the package description go in the FIRST comment, pinned — never only in the description.",
    linkedInText: `${pkg.title}\n\n${pkg.description}\n\n${watchLine}`,
    postingRoute: route.route,
    freshness,
    notes: [
      DETERMINISTIC_PLAN_BANNER,
      "This pack is a hand-off artefact. Publishing prepares; it never posts. " + route.note,
      "After posting, the live links are recorded on the job and the job moves to posted; Ren verifies + links within one business day of receiving a live link (DECISIONS.md Q3).",
    ],
  };

  return readyOutcome(
    AGENT_ID,
    job,
    pack,
    `Posting pack for "${job.title}": playlist "${pack.playlist}", ${pack.destinations.length} destination(s), route ${pack.postingRoute}; freshness OK (${freshness.reason}). Pack prepared — nothing posted.`,
    startedAt,
  );
}
