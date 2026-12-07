/**
 * Nexvar Studio — Stage 3, Wave 2: shared machinery for the script
 * specialists (lesson / shorts / promo / quiz).
 *
 * The load-bearing piece is the FACT GATE (STAGE3-AGENTS-DESIGN.md §1.2,
 * §4.1): a specialist may draft only from facts linked to the job
 * (job.factIds) that also resolve against the Fact Registry entries passed
 * in. Zero usable fact links → the draft is REFUSED: the outcome is
 * `blocked` with the reason, no script text is produced, and the run record
 * says `blocked`. There is no path around this in code — a specialist
 * cannot see, and therefore cannot use, an unlinked fact.
 */

import type { Fact, Job } from "../../types";
import { brainPackFor } from "../brain-pack";
import { STUB_DRAFT_BANNER, type LlmClient, type LlmCompletion } from "../llm";
import type { AgentId } from "../registry";

/** One row of the agent_runs table (supabase/migrations/0003), app-shaped. job_id carries the app job id (the jobs.slug in the DB mapping). */
export interface AgentRunRecord {
  agent_id: string;
  job_id: string | null;
  status: "running" | "succeeded" | "failed" | "blocked";
  summary: string;
  llm_tokens_in: number;
  llm_tokens_out: number;
  started_at: string;
  finished_at: string | null;
}

export interface SpecialistDraft {
  agentId: AgentId;
  jobId: string;
  /** "drafted" only when a real (or clearly-labelled stub) script exists and every gate passed. */
  status: "drafted" | "blocked" | "failed";
  /** Empty unless status is "drafted". Stub-produced text always carries STUB_DRAFT_BANNER. */
  scriptText: string;
  scriptSummary: string;
  /** The linked facts the draft was allowed to use — the only facts it may cite. */
  factIdsUsed: string[];
  /** Set when status is "blocked" or "failed": why no draft exists. */
  blockedReason: string | null;
  /** True when the draft came from the stub LLM — fixture text, never a real draft. */
  stub: boolean;
  model: string;
  /**
   * Concurrency guards stamped by the invoker at draft time (migration
   * 0008): the script hash and job revision the draft was generated
   * against. persistDraft passes them to apply_agent_draft(), which
   * refuses to write if either has moved — a concurrent approval or edit
   * becomes a visible conflict, never a silent overwrite.
   */
  baseScriptHash?: string;
  baseRevision?: number;
}

export interface SpecialistOutcome {
  draft: SpecialistDraft;
  run: AgentRunRecord;
}

export interface DraftOptions {
  /** Inject a client (tests); defaults to the process-wide getLlmClient(). */
  llm?: LlmClient;
  /** Run start time (tests pin it); defaults to now. */
  startedAt?: Date;
}

// ---------------------------------------------------------------------------
// The fact gate
// ---------------------------------------------------------------------------

/**
 * The facts a specialist may use for this job: registry entries passed in,
 * filtered to the job's linked fact ids, de-duplicated, in link order.
 * Anything not linked is invisible to the draft — by construction.
 */
export function linkedFactsOnly(job: Job, facts: Fact[]): Fact[] {
  const byId = new Map(facts.map((f) => [f.id, f]));
  const usable: Fact[] = [];
  for (const id of job.factIds) {
    const fact = byId.get(id);
    if (fact && !usable.includes(fact)) usable.push(fact);
  }
  return usable;
}

export type FactGateResult = { ok: true; facts: Fact[] } | { ok: false; reason: string };

export function factGate(job: Job, facts: Fact[]): FactGateResult {
  if (job.factIds.length === 0) {
    return {
      ok: false,
      reason:
        "Job has zero linked facts (job_facts is empty). Drafting refused: no script without linked facts " +
        "(STAGE3-AGENTS-DESIGN.md §1.2). Research & Facts must link sourced facts before any specialist drafts.",
    };
  }
  const usable = linkedFactsOnly(job, facts);
  if (usable.length === 0) {
    return {
      ok: false,
      reason:
        `Job links ${job.factIds.length} fact id(s) (${job.factIds.join(", ")}) but none resolved against the ` +
        "Fact Registry entries provided. Drafting refused: a draft may only use facts that are both linked to " +
        "the job and present in the registry.",
    };
  }
  return { ok: true, facts: usable };
}

// ---------------------------------------------------------------------------
// Prompt assembly
// ---------------------------------------------------------------------------

/** The facts block every drafting prompt carries — the ONLY facts the model may use. */
export function factsBlock(facts: Fact[]): string {
  const lines = facts.map(
    (f) =>
      `- [${f.id}] statement="${f.statement}" value="${f.value}"` +
      (f.taxYear ? ` taxYear=${f.taxYear}` : "") +
      ` source="${f.sourceUrl}" retrieved="${f.retrievedOn}"`,
  );
  return [
    "LINKED FACTS (the only facts you may use — every number, rate, deadline or product claim in your draft must trace to one of these; use nothing else, from memory or anywhere else):",
    ...lines,
  ].join("\n");
}

export function jobBlock(job: Job): string {
  return [`JOB TITLE: ${job.title}`, `JOB KIND: ${job.kind}`, `CHANNEL: ${job.channelSlug}`, `BRIEF: ${job.scriptSummary || "(no brief recorded)"}`].join("\n");
}

/**
 * The system prompt for a specialist: the Brain pack inheritance (voice,
 * rules, formats) + the specialist's own pack + the hard constraints.
 */
export function systemPromptFor(agentId: AgentId): string {
  const pack = brainPackFor(agentId);
  return [
    `You are the ${agentId} specialist in Nexvar Studio, writing in Muhammad Jawaid's voice for his channels.`,
    "HARD CONSTRAINTS: Use ONLY the linked facts provided in the user message — no other numbers, rates, deadlines or product claims, from memory or anywhere else. No tax-software brand names. Canadian English. Numbers spoken in narration are written in words.",
    "",
    "=== YOUR SPECIALIST PACK ===",
    pack.specialist,
    "",
    "=== BRAIN PACK: VOICE & STYLE ===",
    pack.voiceAndStyle,
    "",
    "=== BRAIN PACK: STANDING RULES ===",
    pack.rules,
    "",
    "=== BRAIN PACK: FORMATS ===",
    pack.formats,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Outcome builders
// ---------------------------------------------------------------------------

function runRecord(
  agentId: AgentId,
  job: Job,
  status: AgentRunRecord["status"],
  summary: string,
  tokensIn: number,
  tokensOut: number,
  startedAt: Date,
): AgentRunRecord {
  return {
    agent_id: agentId,
    job_id: job.id,
    status,
    summary,
    llm_tokens_in: tokensIn,
    llm_tokens_out: tokensOut,
    started_at: startedAt.toISOString(),
    finished_at: new Date().toISOString(),
  };
}

export function blockedOutcome(agentId: AgentId, job: Job, reason: string, startedAt: Date, llm: LlmClient): SpecialistOutcome {
  return {
    draft: {
      agentId,
      jobId: job.id,
      status: "blocked",
      scriptText: "",
      scriptSummary: "",
      factIdsUsed: [],
      blockedReason: reason,
      stub: llm.isStub,
      model: llm.model,
    },
    run: runRecord(agentId, job, "blocked", `Blocked: ${reason}`, 0, 0, startedAt),
  };
}

export function failedOutcome(
  agentId: AgentId,
  job: Job,
  reason: string,
  startedAt: Date,
  llm: LlmClient,
  completions: LlmCompletion[] = [],
): SpecialistOutcome {
  const tokensIn = completions.reduce((s, c) => s + c.tokensIn, 0);
  const tokensOut = completions.reduce((s, c) => s + c.tokensOut, 0);
  return {
    draft: {
      agentId,
      jobId: job.id,
      status: "failed",
      scriptText: "",
      scriptSummary: "",
      factIdsUsed: [],
      blockedReason: reason,
      stub: llm.isStub,
      model: llm.model,
    },
    run: runRecord(agentId, job, "failed", `Failed: ${reason}`, tokensIn, tokensOut, startedAt),
  };
}

export interface DraftedParts {
  scriptText: string;
  scriptSummary: string;
  /** Extra sentence(s) appended to the run summary (e.g. the Quiz gate verdict). */
  runNote?: string;
}

/**
 * Build a successful outcome. Stub labelling is applied HERE, centrally, so
 * no specialist can forget it: stub text gets the banner in the script and
 * a [STUB] prefix in the summary, and the run summary says so.
 */
export function draftedOutcome(
  agentId: AgentId,
  job: Job,
  factsUsed: Fact[],
  completions: LlmCompletion[],
  parts: DraftedParts,
  startedAt: Date,
  llm: LlmClient,
): SpecialistOutcome {
  const stub = llm.isStub;
  const scriptText = stub ? `${STUB_DRAFT_BANNER}\n\n${parts.scriptText}` : parts.scriptText;
  const scriptSummary = stub && !parts.scriptSummary.startsWith("[STUB]") ? `[STUB] ${parts.scriptSummary}` : parts.scriptSummary;
  const tokensIn = completions.reduce((s, c) => s + c.tokensIn, 0);
  const tokensOut = completions.reduce((s, c) => s + c.tokensOut, 0);
  const summary =
    `Drafted script for "${job.title}" from ${factsUsed.length} linked fact(s) (${factsUsed.map((f) => f.id).join(", ")}).` +
    (stub ? " STUB LLM — fixture text, not a real draft." : "") +
    (parts.runNote ? ` ${parts.runNote}` : "");
  return {
    draft: {
      agentId,
      jobId: job.id,
      status: "drafted",
      scriptText,
      scriptSummary,
      factIdsUsed: factsUsed.map((f) => f.id),
      blockedReason: null,
      stub,
      model: llm.model,
    },
    run: runRecord(agentId, job, "succeeded", summary, tokensIn, tokensOut, startedAt),
  };
}

/**
 * Split a plain-text completion into summary + script. Specialists instruct
 * the model to lead with a `SUMMARY: ...` line; when it doesn't, the first
 * non-empty line becomes the summary and the whole text is the script.
 */
export function splitSummaryAndScript(text: string): { summary: string; script: string } {
  const trimmed = text.trim();
  const match = /^SUMMARY:\s*(.+)\n?/.exec(trimmed);
  if (match) {
    return { summary: match[1].trim(), script: trimmed.slice(match[0].length).trim() };
  }
  const firstLine = trimmed.split("\n").find((l) => l.trim().length > 0) ?? "";
  return { summary: firstLine.trim().slice(0, 280), script: trimmed };
}
