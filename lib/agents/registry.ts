/**
 * Nexvar Studio — Stage 3 agent registry.
 *
 * The machine-readable roster from STAGE3-AGENTS-DESIGN.md (§2). This file is
 * the single source of truth the Brain routes on; if the design doc and this
 * registry ever disagree, that is a bug — fix one of them in the same change.
 *
 * Wave 1 scope: definitions + deterministic routing only.
 * Wave 2 adds the execution layer for the script specialists: the LLM
 * client (lib/agents/llm.ts — OpenAI when OPENAI_API_KEY is set, a
 * labelled deterministic stub otherwise), the drafting modules
 * (lib/agents/specialists/), and the worker write path
 * (lib/agents/writeback.ts). Routing stays deterministic and LLM-free.
 * Waves 3–4 add the pipeline modules (lib/agents/pipeline/): Production
 * plans renders + credit estimates behind a current Tap 1, Assembly emits
 * the house assembly plan, QA evaluates measured checks against the §4.6
 * standard, Publishing builds posting packs behind a current Tap 2 (it
 * never posts), and Analytics summarises the run log + credit ledger.
 * All five are deterministic spec builders — labelled plans, honest
 * refusals — not background executors.
 */

import type { JobStatus } from "../types";

export type AgentId =
  | "brain"
  | "research-facts"
  | "lesson"
  | "shorts"
  | "promo"
  | "quiz"
  | "clone-production"
  | "assembly"
  | "qa"
  | "publishing"
  | "analytics";

/**
 * Where Muhammad's approval gates sit relative to the agent.
 *
 * - "none"                  — no gate of its own (still bound by upstream gates).
 * - "feeds_tap1"            — its output is a precondition for Tap 1 to exist
 *                             (no fact links → no script review).
 * - "produces_tap1_content" — its output IS the content Tap 1 approves.
 * - "requires_tap1"         — may only run while a current (hash-matching)
 *                             Tap 1 approval exists. This is the credit-spend gate.
 * - "produces_tap2_content" — its output becomes the content Tap 2 approves.
 * - "guards_tap2"           — the package cannot reach package_review until
 *                             this agent passes it.
 * - "requires_tap2"         — may only run while a current Tap 2 approval exists.
 */
export type AgentApprovalGate =
  | "none"
  | "feeds_tap1"
  | "produces_tap1_content"
  | "requires_tap1"
  | "produces_tap2_content"
  | "guards_tap2"
  | "requires_tap2";

export type AgentWave = 1 | 2 | 3 | 4;

export interface AgentDefinition {
  id: AgentId;
  name: string;
  /** Build wave that brings this agent to life (STAGE3-AGENTS-DESIGN.md §6). */
  wave: AgentWave;
  purpose: string;
  inputs: string[];
  outputs: string[];
  tools: string[];
  /** Supabase tables the agent reads or writes. */
  tables: string[];
  /** Job statuses the agent works on or moves jobs between. */
  jobStatuses: JobStatus[];
  approvalGate: AgentApprovalGate;
  /** One line on how the gate binds this agent, in operator language. */
  gateNote: string;
}

export const AGENT_REGISTRY: readonly AgentDefinition[] = [
  {
    id: "brain",
    name: "Brain / Showrunner",
    wave: 1,
    purpose:
      "Coordinator and keeper of Muhammad's voice. Routes each job to the right specialist, sequences the pipeline, enforces the standing rules, and stops work at the approval gates. Holds the per-channel style profile.",
    inputs: [
      "Jobs in queued / changes_requested",
      "Channel style profile (channels.style_profile)",
      "Muhammad's change-request notes on returned jobs",
    ],
    outputs: [
      "Per-job work plan (specialists, in order)",
      "Claim and routing decisions (jobs.claimed_by)",
      "Escalation notes on the job when blocked (jobs.status_note)",
    ],
    tools: ["LLM via API (Wave 2+; Wave 1 routing is deterministic)", "lib/data.ts reads", "Data-layer writes for claims/notes"],
    tables: ["channels", "jobs"],
    jobStatuses: ["queued", "changes_requested", "script_review"],
    approvalGate: "none",
    gateNote: "Can never approve, spend credits, or post. Prepares work for the gates; Muhammad's taps are the only way through them.",
  },
  {
    id: "research-facts",
    name: "Research & Facts",
    wave: 1,
    purpose:
      "Builds and maintains the Fact Registry — the spine. Gathers every fact a script will need, each with statement, value, tax year, source URL, verbatim excerpt and retrieval date. If a fact cannot be sourced, the job waits; this agent never invents a number.",
    inputs: ["Job brief / topic", "Channel style profile", "Existing Fact Registry rows (reuse before re-fetching)"],
    outputs: ["New / updated facts rows", "job_facts links for the job", "Facts-ready signal, or a gap report to the Brain"],
    tools: [
      "Web retrieval against primary sources (CRA Canada.ca / T4127 / provincial sources)",
      "Live product screens and Help content for product facts",
      "Fact Registry reads/writes via the data layer",
    ],
    tables: ["facts", "job_facts", "jobs"],
    jobStatuses: ["queued"],
    approvalGate: "feeds_tap1",
    gateNote: "Tap 1 cannot happen without its links — no link, no script review (existing Studio rule).",
  },
  {
    id: "lesson",
    name: "Lesson Agent",
    wave: 2,
    purpose:
      "Long-form teaching scripts: tax lessons and LedgerPro / Nexvar Pay training episodes. Segment-structured (avatar hook/close + narrated screen segments), worked examples built only from linked facts, shot list included.",
    inputs: ["Job brief", "Linked facts for the job", "Channel style profile", "Feature Help article / staged demo captures (training episodes)"],
    outputs: ["jobs.scriptText + jobs.scriptSummary ready for Tap 1", "Shot list (avatar vs screen vs card segments)"],
    tools: ["LLM via API with the Brain's style profile", "Fact Registry reads"],
    tables: ["jobs", "job_facts", "facts"],
    jobStatuses: ["queued", "changes_requested", "script_review"],
    approvalGate: "produces_tap1_content",
    gateNote: "Its script is exactly what Tap 1 approves — hash-bound the moment Muhammad taps.",
  },
  {
    id: "shorts",
    name: "Shorts / Reels Agent",
    wave: 2,
    purpose:
      "Hook-first short-form cuts (≤60s Short/Reel, ≤26s story version, 60–90s training trailer). One sentence selection serves YouTube Short and Facebook Reel; chapters are N/A for short formats and are never improvised.",
    inputs: ["Finished lesson/episode (script + package) or a standalone brief", "Linked facts for any number spoken on screen"],
    outputs: ["Short script + on-screen text", "Cover-card spec (his photo + hook, big bold text)", "Cut list for Assembly"],
    tools: ["LLM via API with the Brain's style profile", "Fact Registry reads"],
    tables: ["jobs", "job_facts", "facts"],
    jobStatuses: ["queued", "changes_requested", "script_review"],
    approvalGate: "produces_tap1_content",
    gateNote: "Same Tap 1 / Tap 2 flow as any job — a Short is a job, not a shortcut.",
  },
  {
    id: "promo",
    name: "Promo Agent",
    wave: 2,
    purpose:
      "Product marketing clips (LedgerPro, Nexvar Pay, Math Academy, Deen o Dunya): 30–60s scripts with on-screen text and a call to action. Confident and factual; never promotes a tax-software brand; never concedes a product deficiency in viewer-facing copy.",
    inputs: ["Feature / release notes", "Product facts verified against the live product", "Channel style profile"],
    outputs: ["Promo script + on-screen text", "Caption copy for the post"],
    tools: ["LLM via API with the Brain's style profile", "Fact Registry reads", "Product Help content"],
    tables: ["jobs", "job_facts", "facts"],
    jobStatuses: ["queued", "changes_requested", "script_review"],
    approvalGate: "produces_tap1_content",
    gateNote: "Tap 1 / Tap 2 as usual.",
  },
  {
    id: "quiz",
    name: "Quiz Agent",
    wave: 2,
    purpose:
      "One verified tax rule → a 3-question quiz Short. Every question is built from a linked fact; the correct answer is re-derived from the source, distractors are plausible but wrong, and the correct choice is never systematically the longest.",
    inputs: ["A linked fact (rule + source)", "Channel style profile"],
    outputs: ["Quiz script (question cards, answer reveal, one-line explanations)", "Cover-card spec"],
    tools: ["LLM via API with the Brain's style profile", "Blind re-solve pass (a second model call must agree with the answer key)"],
    tables: ["jobs", "job_facts", "facts"],
    jobStatuses: ["queued", "changes_requested", "script_review"],
    approvalGate: "produces_tap1_content",
    gateNote: "Tap 1 / Tap 2 as usual — and the blind re-solve must pass before the Brain may move the job to script_review.",
  },
  {
    id: "clone-production",
    name: "Clone / Production Agent",
    wave: 3,
    purpose:
      "The HeyGen operator. Turns a Tap-1-approved script into rendered media with Muhammad's locked photo avatar and locked voice: avatar hook/close segments and narration audio for screen segments. The only agent that spends credits — one render at a time, each delta measured off the HeyGen account.",
    inputs: ["Job in script_approved with a CURRENT Tap 1", "Segment / shot list", "Current subscription period + ledger balance"],
    outputs: ["Rendered segment files (avatar MP4s, narration MP3s)", "Measured per-render credit_ledger entries", "Job moved to in_production"],
    tools: ["HeyGen CLI/MCP on the OAuth plan session (never the API key)", "Credit ledger writes via the data layer"],
    tables: ["jobs", "credit_ledger", "subscription_periods"],
    jobStatuses: ["script_approved", "in_production"],
    approvalGate: "requires_tap1",
    gateNote: "Refuses to run if the script approval is missing or void. Plan credits only; HEYGEN_API_KEY stays unset.",
  },
  {
    id: "assembly",
    name: "Assembly Agent",
    wave: 3,
    purpose:
      "Builds the finished package: screen segments with narration, cover card, burned-in captions + captions.srt, end card, loudness normalisation — and writes the PackageInfo Tap 2 will judge.",
    inputs: ["Rendered segments", "Staged demo captures", "SRT built from the approved script", "Posting-pack template"],
    outputs: ["Finished video + captions file + cover card", "jobs.packageInfo (title, description, captions status, duration, measured credit cost + breakdown, cover card)"],
    tools: [
      "ffmpeg single-pass concat FILTER graph (never stream-copy concat across mixed audio layouts; aresample 48kHz + pad/trim per segment)",
      "PIL for frames and cover cards",
      "ffmpeg subtitles filter, boxed style, cues ≤ ~82 chars",
    ],
    tables: ["jobs"],
    jobStatuses: ["in_production", "package_review"],
    approvalGate: "produces_tap2_content",
    gateNote: "Its package is what Tap 2 approves — but it only reaches package_review after QA passes it.",
  },
  {
    id: "qa",
    name: "QA Agent",
    wave: 3,
    purpose:
      "The independent, adversarial checker. Verifies the package against the approved script, the linked facts and the technical standards before Muhammad sees it. A failure goes back with a defect list; it never reaches package_review.",
    inputs: ["Finished package", "Approved script", "Linked facts", "Standing rules (STAGE3-AGENTS-DESIGN.md §4)"],
    outputs: ["Pass/fail verdict with a defect list", "On pass: job released to package_review", "On fail: defects in jobs.status_note, job held in in_production"],
    tools: [
      "ffprobe + ffmpeg silencedetect (full map, −45 dB, d=3 — expect zero hits)",
      "ffmpeg volumedetect, 10-second window inside EVERY segment (≈ −17 to −20 dB narration)",
      "Frame grabs",
      "Transcript-vs-script diff and fact cross-check (LLM via API)",
    ],
    tables: ["jobs", "job_facts", "facts"],
    jobStatuses: ["in_production", "package_review"],
    approvalGate: "guards_tap2",
    gateNote: "No QA pass, no package review. Generalizes the existing captions gate: captions missing already blocks Tap 2.",
  },
  {
    id: "publishing",
    name: "Publishing Agent",
    wave: 4,
    purpose:
      "The expert publisher. Puts a Tap-2-approved package in front of the audience correctly: episode → its playlist, Short with cover card as first frame, posting pack (title, description, chapters for long formats, pinned links comment, LinkedIn text). Applies the freshness recheck before posting.",
    inputs: ["Job in package_approved with a CURRENT Tap 2", "Package + posting pack", "Channel playlist map"],
    outputs: ["Live links recorded on the job", "Job moved to posted", "Hand-off report (placements, links, anything unassigned)"],
    tools: ["Social Media Desk connectors (YouTube, Facebook, Instagram, LinkedIn)"],
    tables: ["jobs"],
    jobStatuses: ["package_approved", "posted"],
    approvalGate: "requires_tap2",
    gateNote: "Refuses to run on a missing or void Tap 2. Freshness recheck: >7 days since approval, or a material source change, sends the job back for re-verification first.",
  },
  {
    id: "analytics",
    name: "Analytics Agent",
    wave: 4,
    purpose:
      "Closes the loop. Pulls performance for posted jobs, reconciles ledger cost against results, and feeds the Brain evidence: which hooks, formats and topics earn their credits.",
    inputs: ["Posted jobs + live links", "Platform analytics", "credit_ledger"],
    outputs: ["Per-job / per-channel performance notes on the job record", "Slate recommendations to the Brain"],
    tools: ["Platform analytics via the Desk's connectors", "Credit ledger reads"],
    tables: ["jobs", "credit_ledger"],
    jobStatuses: ["posted"],
    approvalGate: "none",
    gateNote: "Read-only by design. It recommends; it never acts on a channel.",
  },
];

const AGENTS_BY_ID: ReadonlyMap<AgentId, AgentDefinition> = new Map(
  AGENT_REGISTRY.map((agent) => [agent.id, agent]),
);

export function getAgent(id: AgentId): AgentDefinition {
  const agent = AGENTS_BY_ID.get(id);
  if (!agent) {
    throw new Error(`Unknown agent id: ${id}`);
  }
  return agent;
}

export function agentsInWave(wave: AgentWave): AgentDefinition[] {
  return AGENT_REGISTRY.filter((agent) => agent.wave === wave);
}

/** Script specialists — the agents whose output is Tap 1 content. */
export function scriptSpecialists(): AgentDefinition[] {
  return AGENT_REGISTRY.filter((agent) => agent.approvalGate === "produces_tap1_content");
}
