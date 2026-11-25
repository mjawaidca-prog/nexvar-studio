import type { SceneId } from "./scenes";

/**
 * Domain types for Nexvar Studio.
 * These mirror supabase/migrations/0001_schema_v1.sql one-for-one so the mock
 * data layer below can be swapped for a Supabase client without redesign.
 */

export type JobStatus =
  | "queued"
  | "script_review"
  | "changes_requested"
  | "script_approved"
  | "in_production"
  | "package_review"
  | "package_approved"
  | "posted";

export type ApprovalStage = "script" | "package";
export type ApprovalDecision = "approved" | "changes_requested";

/**
 * Job kinds. Wave 2 (Stage 3) widened the original three with `quiz`,
 * `promo` and `app_promo` (STAGE3-AGENTS-DESIGN.md §6) so the Quiz and
 * Promo specialists own real kinds instead of borrowing `marketing_short`.
 * Shorts keep `marketing_short` by design (§2.4: a Short is a child
 * marketing_short job). DB mirror: the public.job_kind Postgres enum —
 * see supabase/migrations/0004_job_kinds.sql (authored, not yet applied).
 */
export type JobKind =
  | "training_episode"
  | "lesson"
  | "marketing_short"
  | "quiz"
  | "promo"
  | "app_promo";

/** A row in the Fact Registry — the spine of the studio (Blueprint rule 3). */
export interface Fact {
  id: string;
  key: string;
  statement: string;
  value: string;
  /** Null for non-tax facts (e.g. product behaviour in training episodes). */
  taxYear: number | null;
  sourceUrl: string;
  sourceExcerpt: string;
  retrievedOn: string; // ISO date
}

export interface PackageInfo {
  title: string;
  description: string;
  captionsStatus: "ready" | "missing";
  durationLabel: string;
  /** Total measured HeyGen credits spent producing this package. */
  creditCost: number;
  /** Human-readable split, e.g. "Hook 27 · Close 25 · Narration 3". */
  creditBreakdown: string;
  coverCard: string;
}

export interface Job {
  id: string;
  channelSlug: string;
  kind: JobKind;
  title: string;
  status: JobStatus;
  scriptSummary: string;
  scriptText: string;
  factIds: string[];
  packageInfo: PackageInfo | null;
  /**
   * Presenter scene/setting chosen for this job (lib/scenes library;
   * DB mirror: jobs.scene_id, migration 0005 — authored, not yet applied,
   * so the Supabase layer defaults to "studio-plain" until it lands).
   */
  sceneId: SceneId;
  /** Execution plane claim: which Ren session / worker holds this job. */
  claimedBy: string | null;
  createdAt: string; // ISO date
  statusNote?: string;
}

/** A recorded approval tap. Valid only while contentHash matches current content. */
export interface Approval {
  id: string;
  jobId: string;
  stage: ApprovalStage;
  contentHash: string;
  decision: ApprovalDecision;
  decidedBy: string;
  decidedAt: string; // ISO date-time
  note?: string;
}

export interface CreditEntry {
  id: string;
  date: string; // ISO date
  label: string;
  jobId: string | null;
  /** Blueprint guard: renders run on the plan session (OAuth) only, never an API-key balance. Widened to include "api_key" so a DB row stored under a capped api_key period (see credit_ledger trigger in 0001) can be represented truthfully. */
  authMode: "oauth_plan" | "api_key";
  /** Negative = spend. Always a measured delta, never an estimate (Blueprint rule 9). */
  creditsDelta: number;
  balanceAfter: number;
}

export interface SubscriptionPeriod {
  provider: string;
  plan: string;
  creditPool: number;
  periodStart: string; // ISO date
  renewsOn: string; // ISO date
}

export interface ApprovalState {
  /** Latest approval row for the stage, if any. */
  latest: Approval | null;
  /** True only when the latest decision is "approved" AND its hash matches the current content hash. */
  current: boolean;
  /** True when an approval exists but the content changed after it (approval void). */
  voided: boolean;
  /** Hash of the content as it stands right now. */
  currentHash: string;
}
