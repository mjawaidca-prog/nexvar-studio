/**
 * Nexvar Studio — Stage 3, Wave 4: the Analytics agent.
 *
 * Read-only by design (registry gate: none — "It recommends; it never acts
 * on a channel"). This module summarises the two data shapes that already
 * exist — agent_runs records (AgentRunRecord, migration 0003 shape) and the
 * credit ledger (CreditEntry) against the subscription period
 * (SubscriptionPeriod) — into the numbers the Brain plans slates with:
 *
 * - per-job measured credit cost (spend only ever counts MEASURED ledger
 *   deltas; estimates never enter the ledger, design §4.8),
 * - per-agent run outcomes and LLM token totals,
 * - a reconciliation check: pool + Σ(all ledger deltas) must equal the
 *   latest recorded balance. When it does not, Analytics says so loudly —
 *   an unreconciled gap (the real 546 → 537 case) means balances are not
 *   trusted until the gap is explained.
 *
 * Platform performance (views/retention) arrives through the Desk's
 * connectors and is NOT part of this module — nothing here invents a view
 * count. Cost-per-finished-video is what the ledger can prove today.
 */

import type { CreditEntry, Job, SubscriptionPeriod } from "../../types";
import type { AgentRunRecord } from "../specialists/shared";
import { DETERMINISTIC_PLAN_BANNER, readyOutcome, type PipelineOptions, type PipelineOutcome } from "./shared";

const AGENT_ID = "analytics" as const;

export interface JobCostSummary {
  jobId: string;
  jobTitle: string;
  status: Job["status"];
  ledgerEntries: number;
  /** Measured credits spent on this job (sum of negative deltas, as a positive number). */
  creditsSpent: number;
  /** Any api_key-auth spend — the ledger guard treats this as exceptional; Analytics flags it. */
  apiKeySpend: number;
}

export interface AgentRunSummary {
  agentId: string;
  runs: number;
  succeeded: number;
  blocked: number;
  failed: number;
  running: number;
  llmTokensIn: number;
  llmTokensOut: number;
}

export interface AnalyticsSummary {
  generatedAt: string;
  period: { provider: string; plan: string; creditPool: number; periodStart: string; renewsOn: string };
  totals: {
    jobsTotal: number;
    jobsPosted: number;
    jobsInPipeline: number;
    agentRuns: number;
    llmTokensIn: number;
    llmTokensOut: number;
    /** All measured spend across the ledger, job-linked or not (voice gates, tests). */
    creditsSpentMeasured: number;
    /** Latest balanceAfter on record; null when the ledger is empty. */
    currentBalance: number | null;
    /** creditPool + Σ(all deltas) — what the latest balance SHOULD be. */
    expectedBalance: number;
    /** expectedBalance − currentBalance. Zero = reconciled. */
    reconciliationDiscrepancy: number;
  };
  perJob: JobCostSummary[];
  perAgent: AgentRunSummary[];
  notes: string[];
}

export function summarize(
  jobs: Job[],
  creditEntries: CreditEntry[],
  agentRuns: AgentRunRecord[],
  period: SubscriptionPeriod,
  options: PipelineOptions = {},
): PipelineOutcome<AnalyticsSummary> {
  const startedAt = options.startedAt ?? new Date();

  const perJob: JobCostSummary[] = jobs.map((job) => {
    const entries = creditEntries.filter((e) => e.jobId === job.id);
    return {
      jobId: job.id,
      jobTitle: job.title,
      status: job.status,
      ledgerEntries: entries.length,
      creditsSpent: -entries.filter((e) => e.creditsDelta < 0).reduce((s, e) => s + e.creditsDelta, 0),
      apiKeySpend: -entries.filter((e) => e.creditsDelta < 0 && e.authMode === "api_key").reduce((s, e) => s + e.creditsDelta, 0),
    };
  });

  const byAgent = new Map<string, AgentRunSummary>();
  for (const run of agentRuns) {
    const row = byAgent.get(run.agent_id) ?? {
      agentId: run.agent_id,
      runs: 0,
      succeeded: 0,
      blocked: 0,
      failed: 0,
      running: 0,
      llmTokensIn: 0,
      llmTokensOut: 0,
    };
    row.runs += 1;
    row[run.status] += 1;
    row.llmTokensIn += run.llm_tokens_in;
    row.llmTokensOut += run.llm_tokens_out;
    byAgent.set(run.agent_id, row);
  }
  const perAgent = [...byAgent.values()].sort((a, b) => a.agentId.localeCompare(b.agentId));

  const totalDelta = creditEntries.reduce((s, e) => s + e.creditsDelta, 0);
  const creditsSpentMeasured = -creditEntries.filter((e) => e.creditsDelta < 0).reduce((s, e) => s + e.creditsDelta, 0);
  const latestEntry = creditEntries.length > 0 ? creditEntries[creditEntries.length - 1] : null;
  const currentBalance = latestEntry ? latestEntry.balanceAfter : null;
  const expectedBalance = period.creditPool + totalDelta;
  const reconciliationDiscrepancy = currentBalance === null ? 0 : expectedBalance - currentBalance;

  const notes: string[] = [DETERMINISTIC_PLAN_BANNER];
  if (creditEntries.length === 0) {
    notes.push("Ledger is empty — no measured spend to summarise. Estimates are never substituted for measured deltas.");
  }
  if (reconciliationDiscrepancy !== 0) {
    notes.push(
      `LEDGER DOES NOT RECONCILE: pool ${period.creditPool} + deltas ${totalDelta} = ${expectedBalance} expected, but the latest recorded balance is ${currentBalance} (gap ${reconciliationDiscrepancy}). Do not trust balances until the gap is explained — check the HeyGen account's Usage & History against the ledger.`,
    );
  } else if (currentBalance !== null) {
    notes.push(`Ledger reconciles: pool + all deltas = latest balance (${currentBalance}).`);
  }
  for (const row of perJob) {
    if (row.status === "posted" && row.ledgerEntries === 0) {
      notes.push(`"${row.jobTitle}" is posted but has NO ledger entries — its true credit cost is unknown; cost-per-video cannot be computed for it.`);
    }
    if (row.apiKeySpend > 0) {
      notes.push(`"${row.jobTitle}" carries ${row.apiKeySpend} credits of api_key-auth spend — exceptional under the ledger guard; confirm it sat under an approved cap.`);
    }
  }
  notes.push("Platform performance (views, retention, clicks) is not in this summary — it arrives via the Desk's connectors; this module reports only what the ledger and run log prove.");

  const summary: AnalyticsSummary = {
    generatedAt: startedAt.toISOString(),
    period: {
      provider: period.provider,
      plan: period.plan,
      creditPool: period.creditPool,
      periodStart: period.periodStart,
      renewsOn: period.renewsOn,
    },
    totals: {
      jobsTotal: jobs.length,
      jobsPosted: jobs.filter((j) => j.status === "posted").length,
      jobsInPipeline: jobs.filter((j) => j.status !== "posted").length,
      agentRuns: agentRuns.length,
      llmTokensIn: agentRuns.reduce((s, r) => s + r.llm_tokens_in, 0),
      llmTokensOut: agentRuns.reduce((s, r) => s + r.llm_tokens_out, 0),
      creditsSpentMeasured,
      currentBalance,
      expectedBalance,
      reconciliationDiscrepancy,
    },
    perJob,
    perAgent,
    notes,
  };

  return readyOutcome(
    AGENT_ID,
    null,
    summary,
    `Analytics summary: ${summary.totals.jobsPosted}/${summary.totals.jobsTotal} job(s) posted, ${creditsSpentMeasured} credits measured spend, balance ${currentBalance ?? "—"}, reconciliation gap ${reconciliationDiscrepancy}, ${agentRuns.length} agent run(s) on record. Read-only — nothing acted on.`,
    startedAt,
  );
}
