/**
 * Research Desk — the execution-plane worker (combined brief §4/§6 step 5).
 *
 * Ren (or a future worker) runs this against QUEUED research runs. It is
 * deliberately narrow: the only database writes it can make are the three
 * worker RPCs from migration 0009 — claim_run, submit_run_result,
 * mark_run_failed — over a service-role connection. It has NO path to
 * approvals, job status, the credit ledger, or publishing: the RPC set is
 * the whole contract.
 *
 * Flow per run: claim (lease) → for each pending reference in the work
 * list, run the Reference Analyzer (lib/agents/research.ts) → submit the
 * analyses + idea proposals in ONE atomic result. A reference marked
 * inaccessible is recorded as a failed analysis without any model call —
 * it is never described as analyzed.
 *
 * Run it via scripts/research-worker.mjs (service-role env required).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { getLlmClient, type LlmClient } from "./llm";
import { analyzeReference, type AnalysisDraft } from "./research";
import type { ResearchConfig, ResearchReference } from "../types";

export const RESEARCH_WORKER_VERSION = "research-worker-1";

interface ClaimReference {
  id: string;
  source_url: string;
  platform: string;
  title: string | null;
  creator: string | null;
  has_transcript: boolean;
  transcript_text: string | null;
  transcript_provenance: ResearchReference["transcriptProvenance"];
  owner_notes: string;
  metrics: ResearchReference["metrics"];
  accessibility: ResearchReference["accessibility"];
}

interface ClaimResult {
  claimed: boolean;
  reason?: string;
  run_id?: string;
  attempt_id?: string;
  config?: {
    id: string;
    area: string;
    audience: string;
    topic_terms: string[];
    exclusions: string[];
    max_ideas: number;
    channel_id: string | null;
  };
  references?: ClaimReference[];
}

export interface RunOutcome {
  runId: string;
  outcome: "completed" | "partial" | "failed" | "not_claimed";
  ideasProduced: number;
  sourcesProcessed: number;
  detail: string;
}

function toReference(r: ClaimReference, configId: string): ResearchReference {
  return {
    id: r.id,
    configId,
    runId: null,
    sourceUrl: r.source_url,
    platform: r.platform,
    title: r.title,
    creator: r.creator,
    publishedAt: null,
    retrievedAt: new Date().toISOString(),
    obtainedVia: "manual",
    transcriptText: r.transcript_text,
    transcriptProvenance: r.transcript_provenance,
    metrics: r.metrics,
    accessibility: r.accessibility,
    ownerNotes: r.owner_notes ?? "",
    tags: [],
    status: "pending",
    createdAt: new Date().toISOString(),
  };
}

function analysisPayload(refId: string, draft: AnalysisDraft): Record<string, unknown> {
  return {
    reference_id: refId,
    status: draft.status,
    input_coverage: draft.inputCoverage,
    summary: draft.summary,
    hook: draft.hook,
    problem: draft.problem,
    development: draft.development,
    cta: draft.cta,
    format_notes: draft.formatNotes,
    relevance: draft.relevance,
    adaptation_angles: draft.adaptationAngles,
    limitations: draft.limitations,
    confidence: draft.confidence,
    provider: draft.provider,
    model: draft.model,
    prompt_version: draft.promptVersion,
    stub: draft.stub,
  };
}

function inaccessibleDraft(ref: ResearchReference, llm: LlmClient): AnalysisDraft {
  return {
    status: "failed",
    inputCoverage: "metadata_only",
    summary: null, hook: null, problem: null, development: null, cta: null,
    formatNotes: null, relevance: null, adaptationAngles: [],
    limitations: "This reference is marked inaccessible — it was NOT analyzed. Add an accessible link or a supplied transcript and run again.",
    confidence: null,
    provider: llm.provider, model: llm.model,
    promptVersion: "research-v1", stub: llm.isStub,
    ideas: [],
  };
}

export async function processResearchRun(
  service: SupabaseClient,
  runId: string,
  workerId: string,
  llm: LlmClient = getLlmClient(),
): Promise<RunOutcome> {
  const { data: claimData, error: claimError } = await service.rpc("claim_run", {
    p_run_id: runId,
    p_worker_id: workerId,
    p_lease_seconds: 900,
  });
  if (claimError) {
    return { runId, outcome: "failed", ideasProduced: 0, sourcesProcessed: 0, detail: `claim failed: ${claimError.message}` };
  }
  const claim = (claimData ?? {}) as ClaimResult;
  if (!claim.claimed || !claim.attempt_id || !claim.config) {
    return { runId, outcome: "not_claimed", ideasProduced: 0, sourcesProcessed: 0, detail: claim.reason ?? "not claimable" };
  }

  try {
    const config: Pick<ResearchConfig, "area" | "audience" | "topicTerms" | "exclusions" | "maxIdeas"> = {
      area: claim.config.area,
      audience: claim.config.audience,
      topicTerms: claim.config.topic_terms ?? [],
      exclusions: claim.config.exclusions ?? [],
      maxIdeas: claim.config.max_ideas ?? 6,
    };
    const analyses: Record<string, unknown>[] = [];
    const ideas: Record<string, unknown>[] = [];
    for (const r of claim.references ?? []) {
      const ref = toReference(r, claim.config.id);
      const draft = r.accessibility === "inaccessible"
        ? inaccessibleDraft(ref, llm)
        : await analyzeReference(llm, ref, config);
      analyses.push(analysisPayload(r.id, draft));
      for (const idea of draft.ideas) {
        ideas.push({
          reference_id: r.id,
          title: idea.title,
          rationale: idea.rationale,
          suggested_hook: idea.suggestedHook,
          outline: idea.outline,
          format: idea.format,
        });
      }
    }

    const { data, error } = await service.rpc("submit_run_result", {
      p_run_id: runId,
      p_attempt_id: claim.attempt_id,
      p_result: {
        worker_version: RESEARCH_WORKER_VERSION,
        sources_processed: analyses.length,
        analyses,
        ideas,
      },
    });
    if (error) throw new Error(`submit failed: ${error.message}`);
    const res = (data ?? {}) as { state?: string; ideas_produced?: number };
    return {
      runId,
      outcome: res.state === "partial" ? "partial" : "completed",
      ideasProduced: res.ideas_produced ?? 0,
      sourcesProcessed: analyses.length,
      detail: `state=${res.state ?? "?"}`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await service.rpc("mark_run_failed", {
      p_run_id: runId,
      p_attempt_id: claim.attempt_id,
      p_error: message.slice(0, 500),
    });
    return { runId, outcome: "failed", ideasProduced: 0, sourcesProcessed: 0, detail: message };
  }
}

/** Finds queued runs and processes each in turn. Returns one outcome per run. */
export async function runQueuedResearchRuns(
  service: SupabaseClient,
  workerId: string,
  llm: LlmClient = getLlmClient(),
): Promise<RunOutcome[]> {
  const { data, error } = await service
    .from("research_runs")
    .select("id")
    .eq("state", "queued")
    .order("created_at", { ascending: true })
    .limit(10);
  if (error) throw new Error(`could not list queued runs: ${error.message}`);
  const outcomes: RunOutcome[] = [];
  for (const row of (data ?? []) as { id: string }[]) {
    outcomes.push(await processResearchRun(service, row.id, workerId, llm));
  }
  return outcomes;
}
