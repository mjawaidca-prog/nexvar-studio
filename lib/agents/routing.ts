/**
 * Nexvar Studio — Stage 3, Wave 1: deterministic Brain routing.
 *
 * A pure function over the agent registry + job state (STAGE3-AGENTS-DESIGN.md
 * §6, Wave 1). No LLM, no I/O: given a job (and its approval rows), decide who
 * holds the next move. The Brain (§2.1) routes; it never approves, spends, or
 * posts — and neither does this function. It only names the next worker.
 *
 * Routing rules (design §2, §3):
 * - queued              → Research & Facts first. No script without linked
 *                         facts; research reuses/completes the fact set, then
 *                         the kind's script specialist drafts.
 * - changes_requested   → back to the kind's script specialist for a redraft.
 * - script_review       → Muhammad (Tap 1). Approval states NEVER route to
 * - package_review      → Muhammad (Tap 2). an agent.
 * - script_approved     → Clone/Production, but ONLY while Tap 1 is current
 *                         (hash matches). Missing/void approval → Brain
 *                         escalation; Production refuses to spend.
 * - in_production       → Assembly until a package exists, then QA (QA guards
 *                         Tap 2: no pass, no package_review).
 * - package_approved    → Publishing, but ONLY while Tap 2 is current.
 *                         Missing/void approval → Brain escalation.
 * - posted              → no pipeline work. Analytics reads posted jobs on
 *                         its own cadence; it is never routed a job.
 */

import { contentHashForPackage, contentHashForScript } from "../hash";
import type { Approval, ApprovalStage, Job } from "../types";
import { getAgent, type AgentId } from "./registry";

export interface RouteDecision {
  jobId: string;
  /** Agent that should pick the job up next; null when no agent may act. */
  agent: AgentId | null;
  /** Set when the next move belongs to a human gate (or to nobody). */
  waitingOn: "muhammad" | null;
  /** Operator-language explanation of the route, for the inbox / run log. */
  reason: string;
}

/** Which script specialist owns a job kind (design §2.3–§2.6). */
const SPECIALIST_BY_KIND: Record<Job["kind"], AgentId> = {
  training_episode: "lesson",
  lesson: "lesson",
  marketing_short: "shorts",
  quiz: "quiz",
  promo: "promo",
  app_promo: "promo",
};

export function scriptSpecialistFor(job: Job): AgentId {
  return SPECIALIST_BY_KIND[job.kind];
}

function latestApproval(approvals: Approval[], jobId: string, stage: ApprovalStage): Approval | null {
  const rows = approvals.filter((a) => a.jobId === jobId && a.stage === stage);
  return rows.length > 0 ? rows[rows.length - 1] : null;
}

/**
 * Is the stage's approval CURRENT? Mirrors lib/data.ts getApprovalState:
 * latest decision is "approved" AND its hash matches the content as it
 * stands right now. Anything else (missing, changes requested, hash drift)
 * is not current, and gated agents must refuse to run.
 */
export function approvalCurrent(job: Job, approvals: Approval[], stage: ApprovalStage): boolean {
  const latest = latestApproval(approvals, job.id, stage);
  if (!latest || latest.decision !== "approved") return false;
  const currentHash =
    stage === "script"
      ? contentHashForScript(job.scriptText)
      : job.packageInfo
        ? contentHashForPackage(job.packageInfo)
        : "";
  return latest.contentHash === currentHash;
}

export function routeJob(job: Job, approvals: Approval[] = []): RouteDecision {
  const base = { jobId: job.id, waitingOn: null as "muhammad" | null };

  switch (job.status) {
    case "queued": {
      const specialist = scriptSpecialistFor(job);
      return {
        ...base,
        agent: "research-facts",
        reason:
          job.factIds.length === 0
            ? `Queued with no facts linked — Research & Facts first; the ${getAgent(specialist).name} drafts only once facts are ready.`
            : `Queued — Research & Facts confirms/completes the fact set first; then the ${getAgent(specialist).name} drafts.`,
      };
    }

    case "changes_requested": {
      const specialist = scriptSpecialistFor(job);
      return {
        ...base,
        agent: specialist,
        reason: `Muhammad requested changes — back to the ${getAgent(specialist).name} for a redraft against his notes.`,
      };
    }

    case "script_review":
      return {
        ...base,
        agent: null,
        waitingOn: "muhammad",
        reason: "Script is at Tap 1 — approval states route to Muhammad, never to an agent.",
      };

    case "script_approved": {
      if (approvalCurrent(job, approvals, "script")) {
        return {
          ...base,
          agent: "clone-production",
          reason: "Tap 1 is current — Clone/Production may render (plan credits, one render at a time).",
        };
      }
      return {
        ...base,
        agent: "brain",
        reason:
          "Status says script_approved but Tap 1 is missing or void (content changed after approval) — Brain escalates; Clone/Production refuses to spend on a non-current approval.",
      };
    }

    case "in_production": {
      if (job.packageInfo) {
        return {
          ...base,
          agent: "qa",
          reason: "A package exists — QA checks it against the approved script, facts and the audio/caption standard before it may reach Tap 2.",
        };
      }
      return {
        ...base,
        agent: "assembly",
        reason: "In production with no package yet — Assembly builds the package from the rendered segments and captures.",
      };
    }

    case "package_review":
      return {
        ...base,
        agent: null,
        waitingOn: "muhammad",
        reason: "Package is at Tap 2 — approval states route to Muhammad, never to an agent.",
      };

    case "package_approved": {
      if (approvalCurrent(job, approvals, "package")) {
        return {
          ...base,
          agent: "publishing",
          reason: "Tap 2 is current — Publishing may post (freshness recheck applies).",
        };
      }
      return {
        ...base,
        agent: "brain",
        reason:
          "Status says package_approved but Tap 2 is missing or void (package changed after approval) — Brain escalates; Publishing refuses to post on a non-current approval.",
      };
    }

    case "posted":
      return {
        ...base,
        agent: null,
        reason: "Posted — pipeline complete, no work. Analytics reads posted jobs on its own cadence.",
      };
  }
}
