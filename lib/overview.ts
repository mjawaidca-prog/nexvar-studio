/**
 * Overview helpers (ChatGPT design review, approved Dec 7, 2026):
 * "decisions first" — the Overview leads with the actual jobs awaiting
 * Muhammad's taps, not counts. Pure functions of the job list so the
 * selection and ordering are unit-testable without the data layer.
 *
 * Ordering: Tap 1 (script review) before Tap 2 (package review) — the
 * script gate is upstream of the package gate — preserving queue order
 * within each group (listJobs returns jobs in creation order).
 */

import type { Job } from "./types";

export interface AwaitingItem {
  jobId: string;
  title: string;
  channelSlug: string;
  /** Which of Muhammad's two taps this job is waiting on. */
  tap: 1 | 2;
  /** Badge copy, e.g. "Tap 1 — script". */
  tapLabel: string;
  /** The job's existing review route for this stage. */
  reviewHref: string;
  /** Button copy, e.g. "Review script". */
  reviewLabel: string;
  /** Meta line under the title, e.g. "channel · script review". */
  stageLabel: string;
}

export function awaitingAttention(jobs: Job[]): AwaitingItem[] {
  const items: AwaitingItem[] = [];
  for (const job of jobs) {
    if (job.status !== "script_review") continue;
    items.push({
      jobId: job.id,
      title: job.title,
      channelSlug: job.channelSlug,
      tap: 1,
      tapLabel: "Tap 1 — script",
      reviewHref: `/jobs/${job.id}/script`,
      reviewLabel: "Review script",
      stageLabel: "script review",
    });
  }
  for (const job of jobs) {
    if (job.status !== "package_review") continue;
    items.push({
      jobId: job.id,
      title: job.title,
      channelSlug: job.channelSlug,
      tap: 2,
      tapLabel: "Tap 2 — package",
      reviewHref: `/jobs/${job.id}/package`,
      reviewLabel: "Review package",
      stageLabel: "package review",
    });
  }
  return items;
}
