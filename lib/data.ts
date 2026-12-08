import { contentHashForPackage, contentHashForScript } from "./hash";
import { buildPackageEvidence, type PackageEvidence } from "./package-evidence";
import { getStore } from "./store";
import {
  sbLatestAnalyses,
  sbListIdeas,
  sbListPromptTemplates,
  sbListPromptVersions,
  sbListReferences,
  sbListResearchConfigs,
  sbListResearchRuns,
} from "./research-data";
import {
  getSupabaseBackend,
  sbCreditBalance,
  sbCreditsUsed,
  sbGetApprovals,
  sbGetFact,
  sbGetFactsForJob,
  sbGetJob,
  sbGetLatestAgentRun,
  sbGetPackageEvidence,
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
  PromptTemplate,
  PromptTemplateVersion,
  ReferenceAnalysis,
  ResearchConfig,
  ResearchIdea,
  ResearchReference,
  ResearchRun,
  SubscriptionPeriod,
} from "./types";

/**
 * Data-access module — the ONLY way pages read studio data.
 *
 * Dispatcher: when STUDIO_DATA_BACKEND === "supabase", reads go to
 * Supabase (lib/supabase-data.ts, schema in supabase/migrations/0001 +
 * 0002) — and if Supabase is unconfigured in that mode, reads throw a
 * hard configuration error instead of silently serving mock data (see
 * getSupabaseBackend). Otherwise they read the in-memory mock store
 * (lib/store.ts).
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

/**
 * Read-only Tap 2 evidence for a job's package (QC report, alignment
 * agreement, recorded file hashes, release-manifest status). Null when
 * the job has no package. The mock store carries only the 7 PackageInfo
 * fields, so mock packages honestly report no recorded evidence.
 */
export async function getPackageEvidence(job: Job): Promise<PackageEvidence | null> {
  const sb = await getSupabaseBackend();
  if (sb) return sbGetPackageEvidence(sb, job.id);
  return job.packageInfo ? buildPackageEvidence(job.packageInfo, null, null) : null;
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

// ---------------------------------------------------------------------------
// Research Desk + Prompt Library reads (migration 0009)
// ---------------------------------------------------------------------------

export async function listResearchConfigs(): Promise<ResearchConfig[]> {
  const sb = await getSupabaseBackend();
  if (sb) return sbListResearchConfigs(sb);
  return [...getStore().researchConfigs];
}

export async function listResearchRuns(): Promise<ResearchRun[]> {
  const sb = await getSupabaseBackend();
  if (sb) return sbListResearchRuns(sb);
  return [...getStore().researchRuns].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listReferences(): Promise<ResearchReference[]> {
  const sb = await getSupabaseBackend();
  if (sb) return sbListReferences(sb);
  return [...getStore().researchReferences].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Latest analysis per reference id (analyses are versioned). */
export async function latestAnalyses(): Promise<Map<string, ReferenceAnalysis>> {
  const sb = await getSupabaseBackend();
  if (sb) return sbLatestAnalyses(sb);
  const map = new Map<string, ReferenceAnalysis>();
  for (const a of getStore().referenceAnalyses) {
    const cur = map.get(a.referenceId);
    if (!cur || a.version > cur.version) map.set(a.referenceId, a);
  }
  return map;
}

export async function listIdeas(): Promise<ResearchIdea[]> {
  const sb = await getSupabaseBackend();
  if (sb) return sbListIdeas(sb);
  return [...getStore().researchIdeas].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listPromptTemplates(): Promise<PromptTemplate[]> {
  const sb = await getSupabaseBackend();
  if (sb) return sbListPromptTemplates(sb);
  return [...getStore().promptTemplates];
}

export async function listPromptVersions(templateId: string): Promise<PromptTemplateVersion[]> {
  const sb = await getSupabaseBackend();
  if (sb) return sbListPromptVersions(sb, templateId);
  return getStore()
    .promptVersions.filter((v) => v.templateId === templateId)
    .sort((a, b) => b.version - a.version);
}
