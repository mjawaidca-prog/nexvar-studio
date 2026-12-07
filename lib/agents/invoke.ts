/**
 * Nexvar Studio — Stage 3: the specialist INVOCATION PATH.
 *
 * Until this module existed, the Wave 2 script specialists were library
 * modules exercised only by tests: lib/agents/writeback.ts was written but
 * nothing in app/ ever called it, so in-app drafting could not happen even
 * with OPENAI_API_KEY configured (AUDIT-WHATS-LEFT.md §2, item 1). This is
 * the missing caller. The server action in lib/actions.ts
 * (runScriptSpecialist) is a thin shell over invokeScriptSpecialist; all
 * the rules live here so they are unit-testable without Next.js.
 *
 * The Tap 1 model is load-bearing and is enforced BEFORE any drafting:
 *
 * - A job whose script approval is CURRENT (latest decision "approved" and
 *   its hash matches the script as it stands — routing.ts approvalCurrent)
 *   is NEVER drafted over. An approved script is hash-bound; replacing it
 *   from a button would silently void Muhammad's tap.
 * - Drafting is allowed only from `queued` (first draft) and
 *   `changes_requested` (redraft against Muhammad's notes) — the states
 *   routing.ts sends to a script specialist. Approval states
 *   (script_review / package_review) route to Muhammad, never to an agent;
 *   production and later states are past the drafting point. A
 *   `script_approved` job whose approval is missing or VOID is a stale
 *   approval state: the Brain escalates it for re-review, it does not
 *   redraft over it.
 * - Every invocation — drafted, blocked by the specialist's own gates,
 *   failed, or refused here — is recorded in agent_runs through
 *   writeback.persistDraft (the ONLY worker write path). Refusals build a
 *   blocked draft + blocked run in the same shape the specialists produce,
 *   so the run log is complete: the Brain sees refusals too.
 * - A written-back draft is just a draft: script_text / script_summary via
 *   writeback, nothing else. It carries NO approval. Moving the job to
 *   script_review afterwards is the caller's routing decision (the server
 *   action does it through the data layer), and the draft then awaits
 *   Tap 1 exactly like a hand-written one.
 * - Stub honesty is inherited, not re-implemented: without
 *   OPENAI_API_KEY the specialists draft through the labelled deterministic
 *   stub (STUB_DRAFT_BANNER in the script text, [STUB] in the summary, the
 *   run summary says so), and this module surfaces `stub: true` so the UI
 *   presents the draft as a stub — never as a real LLM draft.
 */

import type { Approval, Fact, Job } from "../types";
import { contentHashForScript } from "../hash";
import { getLlmClient } from "./llm";
import type { AgentId } from "./registry";
import { getAgent } from "./registry";
import { approvalCurrent, scriptSpecialistFor } from "./routing";
import { draftForJob } from "./specialists/index";
import { blockedOutcome, type AgentRunRecord, type DraftOptions, type SpecialistDraft } from "./specialists/shared";
import { persistDraft, type PersistResult } from "./writeback";

// ---------------------------------------------------------------------------
// The drafting guard — pure, unit-tested
// ---------------------------------------------------------------------------

export type DraftingGuardResult = { ok: true } | { ok: false; reason: string };

/** Job states from which a script specialist may draft (routing.ts: queued → draft after facts; changes_requested → redraft). */
export const DRAFTABLE_STATUSES: readonly Job["status"][] = ["queued", "changes_requested"];

/**
 * May a script specialist draft this job right now? The current-approval
 * check comes FIRST and applies in every state: a hash-current Tap 1 is
 * never drafted over, whatever the status column claims.
 */
export function draftingGuard(job: Job, approvals: Approval[]): DraftingGuardResult {
  if (approvalCurrent(job, approvals, "script")) {
    return {
      ok: false,
      reason:
        "Tap 1 is CURRENT for the script as it stands — drafting would overwrite a hash-bound approved script. " +
        "Refused: an approved script is never replaced by a specialist run (Blueprint rule 5).",
    };
  }

  switch (job.status) {
    case "queued":
    case "changes_requested":
      return { ok: true };
    case "script_review":
      return {
        ok: false,
        reason:
          "A draft is already at Tap 1 awaiting Muhammad's decision — approval states route to Muhammad, never to an agent. " +
          "He approves it or requests changes before any redraft.",
      };
    case "script_approved":
      return {
        ok: false,
        reason:
          "Status says script_approved but Tap 1 is missing or VOID (the script changed after approval) — a stale approval. " +
          "Refused: the Brain escalates this for Muhammad's re-review at Tap 1; a specialist does not redraft over a stale approval.",
      };
    case "in_production":
      return {
        ok: false,
        reason: "The job is already in production — the script is locked by the render. Drafting refused.",
      };
    case "package_review":
      return {
        ok: false,
        reason: "A package is at Tap 2 awaiting Muhammad's decision — approval states route to Muhammad, never to an agent. Drafting refused.",
      };
    case "package_approved":
      return {
        ok: false,
        reason: "The package is Tap-2 approved and cleared for posting — the script is final. Drafting refused.",
      };
    case "posted":
      return { ok: false, reason: "The job is posted — the pipeline is complete. Drafting refused." };
  }
}

// ---------------------------------------------------------------------------
// Invocation
// ---------------------------------------------------------------------------

export interface SpecialistInvocationResult {
  /**
   * drafted — a draft was produced (check `stub` and `persisted`).
   * blocked — the specialist's own gates refused (e.g. the fact gate).
   * failed  — the specialist run failed (e.g. the Quiz re-solve gate, an LLM error).
   * refused — the drafting guard stopped the run before any drafting.
   */
  kind: "drafted" | "blocked" | "failed" | "refused";
  agentId: AgentId;
  /** Registry display name of the specialist, e.g. "Lesson Agent". */
  specialistName: string;
  /** True when the draft came from the deterministic stub (no OPENAI_API_KEY) — fixture text, never a real draft. */
  stub: boolean;
  /** The refusal / block / failure reason; null on a clean draft. */
  reason: string | null;
  draft: SpecialistDraft;
  run: AgentRunRecord;
  persist: PersistResult;
}

/**
 * Stamp a draft with the job state it was generated against (migration
 * 0008): apply_agent_draft() refuses the write-back if the script hash or
 * revision has since moved, so a concurrent approval/edit surfaces as a
 * conflict instead of being silently overwritten.
 */
function stampDraftBase(job: Job, draft: SpecialistDraft) {
  draft.baseScriptHash = contentHashForScript(job.scriptText);
  draft.baseRevision = job.revision;
}

/**
 * Invoke the job kind's script specialist and write the outcome back.
 * Never touches approvals; never moves job status (the caller routes a
 * persisted draft to script_review through the data layer).
 */
export async function invokeScriptSpecialist(
  job: Job,
  facts: Fact[],
  approvals: Approval[],
  options: DraftOptions = {},
): Promise<SpecialistInvocationResult> {
  const agentId = scriptSpecialistFor(job);
  const specialistName = getAgent(agentId).name;
  const llm = options.llm ?? getLlmClient();
  const startedAt = options.startedAt ?? new Date();

  const guard = draftingGuard(job, approvals);
  if (!guard.ok) {
    const outcome = blockedOutcome(agentId, job, guard.reason, startedAt, llm);
    stampDraftBase(job, outcome.draft);
    const persist = await persistDraft(outcome.draft, outcome.run);
    return {
      kind: "refused",
      agentId,
      specialistName,
      stub: outcome.draft.stub,
      reason: guard.reason,
      draft: outcome.draft,
      run: outcome.run,
      persist,
    };
  }

  const outcome = await draftForJob(job, facts, { ...options, llm });
  stampDraftBase(job, outcome.draft);
  const persist = await persistDraft(outcome.draft, outcome.run);
  return {
    kind: outcome.draft.status,
    agentId,
    specialistName,
    stub: outcome.draft.stub,
    reason: outcome.draft.blockedReason,
    draft: outcome.draft,
    run: outcome.run,
    persist,
  };
}
