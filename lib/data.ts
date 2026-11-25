import { contentHashForPackage, contentHashForScript } from "./hash";
import { getStore } from "./store";
import {
  getSupabaseBackend,
  sbCreditBalance,
  sbCreditsUsed,
  sbGetApprovals,
  sbGetFact,
  sbGetFactsForJob,
  sbGetJob,
  sbGetLatestAgentRun,
  sbGetPeriod,
  sbListCreditEntries,
  sbListFacts,
  sbListJobs,
} from "./supabase-data";
import type { AgentRunRecord } from "./agents/specialists/shared";
import type {
  Approval,
  ApprovalStage,
  ApprovalState,
  CreditEntry,
  Fact,
  Job,
  SubscriptionPeriod,
} from "./types";

/**
 * Data-access module — the ONLY way pages read studio data.
 *
 * Dispatcher: when STUDIO_DATA_BACKEND === "supabase" and a Supabase client
 * can be created, reads go to Supabase (lib/supabase-data.ts, schema in
 * supabase/migrations/0001 + 0002); otherwise they read the in-memory mock
 * store (lib/store.ts). If supabase was requested but is unconfigured, the
 * mock is used and a warning is logged (once) by getSupabaseBackend().
 *
 * All DB-touching functions are async. The two hash helpers stay
 * synchronous — they are pure functions of the job already in hand.
 */

export async function listJobs(): Promise<Job[]> {
  const sb = await getSupabaseBackend();
  if (sb) return sbListJobs(sb);
  return [...getStore().jobs];
}

export async function getJob(id: string): Promise<Job | null> {
  const sb = await getSupabaseBackend();
  if (sb) return sbGetJob(sb, id);
  return getStore().jobs.find((j) => j.id === id) ?? null;
}

export async function getFact(id: string): Promise<Fact | null> {
  const sb = await getSupabaseBackend();
  if (sb) return sbGetFact(sb, id);
  return getStore().facts.find((f) => f.id === id) ?? null;
}

export async function getFactsForJob(job: Job): Promise<Fact[]> {
  const sb = await getSupabaseBackend();
  if (sb) return sbGetFactsForJob(sb, job);
  const facts: Fact[] = [];
  for (const id of job.factIds) {
    const f = getStore().facts.find((x) => x.id === id) ?? null;
    if (f) facts.push(f);
  }
  return facts;
}

export async function listFacts(): Promise<Fact[]> {
  const sb = await getSupabaseBackend();
  if (sb) return sbListFacts(sb);
  return [...getStore().facts];
}

export async function getApprovals(jobId: string): Promise<Approval[]> {
  const sb = await getSupabaseBackend();
  if (sb) return sbGetApprovals(sb, jobId);
  return getStore().approvals.filter((a) => a.jobId === jobId);
}

export function scriptHashOf(job: Job): string {
  return contentHashForScript(job.scriptText);
}

export function packageHashOf(job: Job): string {
  return job.packageInfo ? contentHashForPackage(job.packageInfo) : "";
}

/**
 * Hash-bound approval state (Blueprint rule 5): an approval counts only
 * while the hash it was given against still equals the hash of the content
 * as it stands now. Any later edit voids it — enforced here, in data.
 */
export async function getApprovalState(job: Job, stage: ApprovalStage): Promise<ApprovalState> {
  const currentHash = stage === "script" ? scriptHashOf(job) : packageHashOf(job);
  const rows = (await getApprovals(job.id)).filter((a) => a.stage === stage);
  const latest = rows.length ? rows[rows.length - 1] : null;
  if (!latest) return { latest: null, current: false, voided: false, currentHash };
  const current = latest.decision === "approved" && latest.contentHash === currentHash;
  const voided = latest.decision === "approved" && latest.contentHash !== currentHash;
  return { latest, current, voided, currentHash };
}

/** The job's most recent recorded agent run (specialist invocations, pipeline runs), or null when none exists. */
export async function getLatestAgentRun(jobId: string): Promise<AgentRunRecord | null> {
  const sb = await getSupabaseBackend();
  if (sb) return sbGetLatestAgentRun(sb, jobId);
  const runs = getStore().agentRuns.filter((r) => r.job_id === jobId);
  return runs.length ? runs[runs.length - 1] : null;
}

export async function getPeriod(): Promise<SubscriptionPeriod> {
  const sb = await getSupabaseBackend();
  if (sb) return sbGetPeriod(sb);
  return getStore().period;
}

export async function listCreditEntries(): Promise<CreditEntry[]> {
  const sb = await getSupabaseBackend();
  if (sb) return sbListCreditEntries(sb);
  return [...getStore().creditEntries];
}

export async function creditBalance(): Promise<number> {
  const sb = await getSupabaseBackend();
  if (sb) return sbCreditBalance(sb);
  const entries = getStore().creditEntries;
  return entries.length ? entries[entries.length - 1].balanceAfter : getStore().period.creditPool;
}

export async function creditsUsed(): Promise<number> {
  const sb = await getSupabaseBackend();
  if (sb) return sbCreditsUsed(sb);
  return getStore().creditEntries.reduce((sum, e) => sum + Math.min(0, e.creditsDelta), 0) * -1;
}
