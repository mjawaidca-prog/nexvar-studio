/**
 * Nexvar Studio — Stage 3, Waves 3–4: shared machinery for the pipeline
 * agents (clone-production / assembly / qa / publishing / analytics).
 *
 * Same contract as the Wave 2 script specialists (specialists/shared.ts),
 * adapted to what these agents are: deterministic spec/checklist builders.
 * None of them calls an LLM, and none of them executes the outside world —
 * Production does not render, Assembly does not run ffmpeg, Publishing does
 * not post. Each produces the exact artefact the execution plane (a Ren
 * session, the Social Media Desk) works from, or an honest refusal.
 *
 * Honesty rules, mirroring the stub-labelling convention of Wave 2:
 * - Every output carries DETERMINISTIC_PLAN_BANNER in its notes: it is a
 *   plan/spec, never a completed action, and must not be presented as one.
 * - A gated agent whose gate fails returns `blocked` with the reason and
 *   NO output — there is no path around the gate in code.
 * - Every run — ready, blocked or failed — produces an agent_runs-shaped
 *   record (the same AgentRunRecord the specialists use), with zero LLM
 *   tokens: these agents think in rules, not tokens.
 */

import type { Job } from "../../types";
import type { AgentId } from "../registry";
import type { AgentRunRecord } from "../specialists/shared";

export type { AgentRunRecord };

/** Prefixed to every pipeline agent's notes so a plan is never mistaken for a done action. */
export const DETERMINISTIC_PLAN_BANNER =
  "[DETERMINISTIC PLAN — produced by Studio's built-in rules engine; no live tool was executed. " +
  "This is a spec/checklist for the execution plane (Ren session / Social Media Desk), not a completed action.]";

export interface PipelineOutcome<T> {
  agentId: AgentId;
  /** The job this run was for; null for job-less runs (Analytics summaries). */
  jobId: string | null;
  /** "ready" only when a real output exists and every gate passed. */
  status: "ready" | "blocked" | "failed";
  /** Null unless status is "ready". */
  output: T | null;
  /** Set when status is "blocked" or "failed": why no output exists. */
  blockedReason: string | null;
  run: AgentRunRecord;
}

export interface PipelineOptions {
  /** Run start time (tests pin it); defaults to now. Also the "now" for age/freshness maths. */
  startedAt?: Date;
}

function runRecord(
  agentId: AgentId,
  job: Job | null,
  status: AgentRunRecord["status"],
  summary: string,
  startedAt: Date,
): AgentRunRecord {
  return {
    agent_id: agentId,
    job_id: job ? job.id : null,
    status,
    summary,
    llm_tokens_in: 0,
    llm_tokens_out: 0,
    started_at: startedAt.toISOString(),
    finished_at: new Date().toISOString(),
  };
}

export function readyOutcome<T>(agentId: AgentId, job: Job | null, output: T, summary: string, startedAt: Date): PipelineOutcome<T> {
  return {
    agentId,
    jobId: job ? job.id : null,
    status: "ready",
    output,
    blockedReason: null,
    run: runRecord(agentId, job, "succeeded", summary, startedAt),
  };
}

export function blockedOutcome<T>(agentId: AgentId, job: Job | null, reason: string, startedAt: Date): PipelineOutcome<T> {
  return {
    agentId,
    jobId: job ? job.id : null,
    status: "blocked",
    output: null,
    blockedReason: reason,
    run: runRecord(agentId, job, "blocked", `Blocked: ${reason}`, startedAt),
  };
}

export function failedOutcome<T>(agentId: AgentId, job: Job | null, reason: string, startedAt: Date): PipelineOutcome<T> {
  return {
    agentId,
    jobId: job ? job.id : null,
    status: "failed",
    output: null,
    blockedReason: reason,
    run: runRecord(agentId, job, "failed", `Failed: ${reason}`, startedAt),
  };
}
