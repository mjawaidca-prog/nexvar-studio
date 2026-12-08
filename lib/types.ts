import type { SceneId } from "./scenes";
import type { ProductionStyle } from "./production-styles";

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

/**
 * Production mode — chosen explicitly at job creation, never a fallback
 * (docs/RECORDED-MODE-CONTRACT.md §1). `heygen` is the existing avatar/voice
 * path; `recorded_footage` renders Muhammad's recorded narration + screen
 * footage with no provider call anywhere in the path. DB mirror:
 * jobs.production_mode / credit_ledger.production_mode — see
 * supabase/migrations/0006_recorded_footage_mode.sql (authored, not yet
 * applied), so the Supabase layer defaults to "heygen" until it lands.
 */
export type ProductionMode = "heygen" | "recorded_footage";

/** A recording registered on a recorded-mode job (contract §2). */
export interface JobInputAsset {
  id: string; // "asset-narration-s1", stable per job
  role: "narration" | "screen" | "presenter";
  /** Human label, e.g. "Narration S4 — Post a $5,000 transfer". */
  label: string;
  /** Workspace-relative or absolute path, or an https URL for stored media. */
  path: string;
  /** SHA-256 (hex) of the file at registration time; null when not yet hashed. */
  sha256: string | null;
  /** Measured media duration in seconds when known (ffprobe), else null. */
  durationS: number | null;
  required: boolean;
}

export interface PackageInfo {
  title: string;
  description: string;
  captionsStatus: "ready" | "missing";
  durationLabel: string;
  /**
   * Total measured credits spent producing this package. HeyGen-mode
   * packages carry the measured HeyGen spend; recorded-footage packages
   * always carry 0 (no provider is called — the 0-credit ledger entry is
   * the cost proof, contract §2).
   */
  creditCost: number;
  /** Human-readable split, e.g. "Hook 27 · Close 25 · Narration 3". */
  creditBreakdown: string;
  coverCard: string;
}

export interface Job {
  id: string;
  channelSlug: string;
  kind: JobKind;
  /** Production mode, chosen explicitly at creation (contract §1–§2). */
  productionMode: ProductionMode;
  /** Recordings registered on the job; only recorded-mode jobs carry any. */
  inputAssets: JobInputAsset[];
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
  /**
   * Production style / visual layout chosen for this job
   * (lib/production-styles library; DB mirror: jobs.production_style,
   * migration 0012, applied live 2026-12-08). Production metadata only —
   * never a hash input, so changing it never voids an approval.
   */
  productionStyle: ProductionStyle;
  /** Execution plane claim: which Ren session / worker holds this job. */
  claimedBy: string | null;
  createdAt: string; // ISO date
  statusNote?: string;
  /**
   * Optimistic-concurrency counter (DB: jobs.revision, migration 0008).
   * Bumped by record_decision() and apply_agent_draft() on every content
   * or status write; agent drafts carry the revision they were generated
   * against so a stale write-back conflicts instead of overwriting.
   * Absent in the mock store, which is single-process by construction.
   */
  revision?: number;
  /**
   * Research Desk provenance (DB: jobs.source_idea_id, migration 0009):
   * the research_ideas row this job was created from, or null for jobs
   * that did not come from the Research Desk.
   */
  sourceIdeaId?: string | null;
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
  /** Blueprint guard: renders run on the plan session (OAuth) only, never an API-key balance. Widened to include "api_key" so a DB row stored under a capped api_key period (see credit_ledger trigger in 0001) can be represented truthfully. "none" = no provider session involved — recorded-mode entries (contract §2). */
  authMode: "oauth_plan" | "api_key" | "none";
  /** Mode of the run this entry records; recorded-mode entries are the 0-credit cost proof. */
  productionMode: ProductionMode;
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

// ---------------------------------------------------------------------------
// Research Desk (migration 0009; combined Phase 1 brief §3)
// ---------------------------------------------------------------------------

export type ResearchRunState = "queued" | "running" | "completed" | "failed" | "partial";
export type ResearchReferenceStatus = "pending" | "analyzed" | "failed";
export type ResearchIdeaStatus = "proposed" | "saved" | "dismissed" | "job_created";
export type ResearchIdeaFormat = "short" | "lesson" | "training" | "promo";
export type InputCoverage = "metadata_only" | "notes" | "transcript_excerpt" | "full_transcript";

export interface ResearchConfig {
  id: string;
  channelSlug: string | null;
  area: string;
  audience: string;
  topicTerms: string[];
  exclusions: string[];
  maxIdeas: number;
  enabled: boolean;
  /** Schedule stays off until the owner approves activation separately. */
  scheduleEnabled: boolean;
  scheduleLocalTime: string; // "HH:MM" local
  scheduleTimezone: string; // IANA, e.g. "America/Edmonton"
}

export interface ResearchRun {
  id: string;
  configId: string;
  trigger: "manual" | "scheduled";
  state: ResearchRunState;
  workerId: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  sourcesProcessed: number;
  ideasProduced: number;
  errorSummary: string | null;
  workerVersion: string | null;
  createdAt: string;
}

/** Metrics as OBSERVED at a timestamp; absent fields are unknown, never 0. */
export interface ReferenceMetrics {
  views?: number;
  likes?: number;
  comments?: number;
  observedAt?: string;
}

export interface ResearchReference {
  id: string;
  configId: string | null;
  runId: string | null;
  sourceUrl: string;
  platform: string;
  title: string | null;
  creator: string | null;
  publishedAt: string | null;
  retrievedAt: string;
  obtainedVia: "manual" | "youtube_research" | "operator";
  /** Owner/operator-supplied text only — a link alone is never a transcript. */
  transcriptText: string | null;
  transcriptProvenance: "owner_supplied" | "public_captions" | "operator_excerpt" | "none";
  metrics: ReferenceMetrics | null;
  accessibility: "accessible" | "inaccessible" | "unknown";
  ownerNotes: string;
  tags: string[];
  status: ResearchReferenceStatus;
  createdAt: string;
}

export interface AnalysisSection {
  text: string;
  evidence?: string;
}

export interface ReferenceAnalysis {
  id: string;
  referenceId: string;
  version: number;
  status: "completed" | "failed" | "unconfigured";
  inputCoverage: InputCoverage;
  summary: string | null;
  hook: AnalysisSection | null;
  problem: AnalysisSection | null;
  development: AnalysisSection | null;
  cta: AnalysisSection | null;
  formatNotes: string | null;
  relevance: string | null;
  adaptationAngles: string[];
  limitations: string | null;
  confidence: "low" | "medium" | "high" | null;
  provider: string | null;
  model: string | null;
  promptVersion: string | null;
  /** True when the deterministic stub produced this — never a real model. */
  stub: boolean;
  createdAt: string;
}

export interface ResearchIdea {
  id: string;
  configId: string | null;
  runId: string | null;
  referenceId: string | null;
  analysisId: string | null;
  channelSlug: string | null;
  title: string;
  rationale: string;
  suggestedHook: string;
  outline: string;
  format: ResearchIdeaFormat;
  /** Display state only: claims are unverified until checked in the job flow. */
  claimsStatus: "unverified" | "checked";
  status: ResearchIdeaStatus;
  decisionReason: string | null;
  decidedAt: string | null;
  /** App job id (slug) once created — at most one job per idea. */
  createdJobId: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Prompt Library (migration 0009; brief §12)
// ---------------------------------------------------------------------------

export interface PromptInput {
  name: string;
  description: string;
  required: boolean;
}

export interface PromptTemplate {
  id: string;
  title: string;
  category: string;
  /** What the template is for, in one or two sentences. */
  description: string;
  body: string;
  inputs: PromptInput[];
  tags: string[];
  /**
   * Disclosure flag: true means USING this template sends content to a
   * model. The library itself never invokes anything (brief §12).
   */
  sendsToModel: boolean;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface PromptTemplateVersion {
  id: string;
  templateId: string;
  version: number;
  title: string;
  category: string;
  description: string;
  body: string;
  inputs: PromptInput[];
  tags: string[];
  sendsToModel: boolean;
  editedBy: string;
  createdAt: string;
}
