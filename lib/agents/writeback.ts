/**
 * Nexvar Studio — Stage 3, Wave 2: the worker write path.
 *
 * This is the ONLY module through which agent (worker) code persists
 * anything. It can do exactly two things:
 *
 *   1. Write a specialist's draft into the job's script fields
 *      (script_text / script_summary) — drafts are written whole.
 *   2. Append the run's record to agent_runs (migration 0003).
 *
 * It deliberately contains NO approval code: nothing here creates, reads
 * for decision, or modifies approval rows, and nothing here moves a job
 * into `script_approved` or `package_approved`. Those transitions live in
 * lib/actions.ts (human server actions) and stay human-only (design §3,
 * lib/agents/README.md "The gates are load-bearing"). Job STATUS is not
 * written here either — moving a drafted job to `script_review` is the
 * Brain's routing decision, recorded through the data layer, not a side
 * effect of persisting a draft.
 *
 * Backends follow the house pattern (STUDIO_DATA_BACKEND):
 * - "mock" (default): writes land in the in-memory store (lib/store.ts) —
 *   the job's script fields and the store's agentRuns log.
 * - "supabase": writes go through a service-role client
 *   (SUPABASE_SERVICE_ROLE_KEY, which bypasses RLS by design — see
 *   migration 0002 header) and land through the apply_agent_draft() RPC
 *   (migration 0008): one transaction for the script write + run insert,
 *   guarded by the job's revision and the draft's base script hash. If
 *   the key/URL are not configured, persist reports `persisted: false`
 *   with the reason instead of throwing or silently falling back.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getStore } from "../store";
import type { AgentRunRecord, SpecialistDraft } from "./specialists/shared";

// ---------------------------------------------------------------------------
// Pure transformations (draft → rows) — unit-tested without any backend
// ---------------------------------------------------------------------------

export interface JobScriptUpdate {
  /** App job id = jobs.slug in the DB mapping (lib/supabase-data.ts). */
  slug: string;
  script_text: string;
  script_summary: string;
}

/** A drafted outcome becomes a script-fields update; blocked/failed drafts write nothing. */
export function draftToJobScriptUpdate(draft: SpecialistDraft): JobScriptUpdate | null {
  if (draft.status !== "drafted") return null;
  return { slug: draft.jobId, script_text: draft.scriptText, script_summary: draft.scriptSummary };
}

export interface AgentRunsInsert {
  agent_id: string;
  /** The jobs row's uuid PK in the DB; null when unknown (the column is ON DELETE SET NULL / nullable by design). */
  job_id: string | null;
  status: AgentRunRecord["status"];
  summary: string;
  llm_tokens_in: number;
  llm_tokens_out: number;
  started_at: string;
  finished_at: string | null;
}

/** An app-shaped run record becomes an agent_runs insert row (job uuid resolved by the caller). */
export function runToAgentRunsInsert(run: AgentRunRecord, jobUuid: string | null): AgentRunsInsert {
  return {
    agent_id: run.agent_id,
    job_id: jobUuid,
    status: run.status,
    summary: run.summary,
    llm_tokens_in: run.llm_tokens_in,
    llm_tokens_out: run.llm_tokens_out,
    started_at: run.started_at,
    finished_at: run.finished_at,
  };
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

export interface PersistResult {
  persisted: boolean;
  backend: "mock" | "supabase";
  /** Set when persisted is false: what was missing or what failed. */
  reason?: string;
}

function serviceClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

/**
 * Persist a specialist outcome: the draft's script fields (when drafted)
 * plus the run record (always — blocked and failed runs are recorded too;
 * that log is how the Brain sees quality). Never touches approvals.
 */
export async function persistDraft(draft: SpecialistDraft, run: AgentRunRecord): Promise<PersistResult> {
  if (process.env.STUDIO_DATA_BACKEND === "supabase") {
    const client = serviceClient();
    if (!client) {
      return {
        persisted: false,
        backend: "supabase",
        reason: "STUDIO_DATA_BACKEND=supabase but NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not configured — nothing written.",
      };
    }
    // ONE transactional RPC (migration 0008): the script write and the
    // agent_runs insert commit together or not at all, and the write is
    // refused when the job's revision or script hash has moved since the
    // draft was generated (draft.baseRevision / draft.baseScriptHash,
    // stamped by the invoker) — a concurrent approval or edit becomes a
    // visible conflict here, never a silent overwrite. When the draft
    // carries no stamped revision, fall back to the job's current one.
    const update = draftToJobScriptUpdate(draft);
    let expectedRevision = draft.baseRevision ?? null;
    if (update && expectedRevision === null) {
      const { data: jobRow, error: jobError } = await client
        .from("jobs")
        .select("revision")
        .eq("slug", draft.jobId)
        .maybeSingle();
      if (jobError) return { persisted: false, backend: "supabase", reason: `Job lookup failed: ${jobError.message}` };
      expectedRevision = (jobRow as { revision?: number } | null)?.revision ?? null;
    }

    const { error: rpcError } = await client.rpc("apply_agent_draft", {
      p_job_slug: draft.jobId,
      p_script_text: update ? update.script_text : null,
      p_script_summary: update ? update.script_summary : null,
      p_expected_revision: expectedRevision,
      p_base_script_hash: draft.baseScriptHash ?? null,
      p_run: runToAgentRunsInsert(run, null),
    });
    if (rpcError) return { persisted: false, backend: "supabase", reason: `Write-back failed: ${rpcError.message}` };
    return { persisted: true, backend: "supabase" };
  }

  // Mock backend: the in-memory store is the database.
  const store = getStore();
  const update = draftToJobScriptUpdate(draft);
  if (update) {
    const job = store.jobs.find((j) => j.id === update.slug);
    if (!job) return { persisted: false, backend: "mock", reason: `No mock job with id "${update.slug}".` };
    job.scriptText = update.script_text;
    job.scriptSummary = update.script_summary;
  }
  store.agentRuns.push(run);
  return { persisted: true, backend: "mock" };
}
