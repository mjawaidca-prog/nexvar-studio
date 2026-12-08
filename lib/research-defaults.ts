/**
 * Research Desk + Prompt Library defaults (migration 0009).
 *
 * The first three research areas are Muhammad's Dec 7, 2026 decisions;
 * the fourth ("Viral topics", with its YouTube discovery step in
 * scripts/research-discover.mjs) is his Dec 8, 2026 addition. The
 * starter prompt templates are original Nexvar-owned text (brief §12 —
 * never copied third-party prompts), seeded only when the owner asks
 * (mock store seeds them directly; the Supabase path seeds on an explicit
 * owner action so production data is never created silently).
 */

import type { PromptInput } from "./types";

export interface ResearchAreaDefault {
  area: string;
  audience: string;
  topicTerms: string[];
  exclusions: string[];
  /** Channel slug the area's jobs land on; null = owner sets it later. */
  channelSlug: string | null;
  /** Job kind the area usually produces (display/default only). */
  format: "short" | "lesson" | "training" | "promo";
}

export const DEFAULT_RESEARCH_AREAS: ResearchAreaDefault[] = [
  {
    area: "Canadian tax and accounting",
    audience: "Nexvar Lab (YouTube) — Canadian individuals and small-business owners",
    topicTerms: ["RRSP", "TFSA", "FHSA", "GST/HST", "T2", "T2125", "payroll remittance", "CRA deadlines"],
    exclusions: ["US tax", "crypto trading", "day trading"],
    channelSlug: null,
    format: "lesson",
  },
  {
    area: "LedgerPro and product training",
    audience: "Nexvar LedgerPro Training (YouTube) — Canadian bookkeepers and business owners using LedgerPro / Nexvar Pay",
    topicTerms: ["LedgerPro", "intercompany", "payroll sync", "chart of accounts", "month-end", "Nexvar Pay"],
    exclusions: ["competitor products"],
    channelSlug: "ledgerpro-training",
    format: "training",
  },
  {
    area: "Viral topics",
    audience: "Nexvar Lab and Agentic AI, In Plain English (YouTube) — Canadian individuals and small-business owners who follow tax, money and practical-AI content",
    // The terms double as the discovery search phrases for
    // scripts/research-discover.mjs (yt-dlp ytsearch, Dec 8, 2026).
    topicTerms: ["Canada tax tips", "RRSP TFSA Canada", "CRA small business tax Canada", "GST HST Canada explained", "small business mistakes", "bookkeeping tips for small business", "small business accounting tips", "AI agents for small business", "AI automation for business", "ChatGPT for small business"],
    exclusions: ["US tax", "crypto trading", "day trading", "get-rich-quick schemes", "celebrity gossip", "pranks"],
    channelSlug: null,
    format: "short",
  },
  {
    area: "Practical AI education",
    audience: "Agentic AI, In Plain English (YouTube) — small-business owners new to AI agents",
    topicTerms: ["AI agents", "automation", "small business AI", "workflows", "approvals"],
    exclusions: ["model benchmarks", "developer frameworks"],
    channelSlug: "agentic-ai",
    format: "lesson",
  },
];

export interface StarterPrompt {
  title: string;
  category: string;
  description: string;
  body: string;
  inputs: PromptInput[];
  tags: string[];
  sendsToModel: boolean;
}

export const STARTER_PROMPTS: StarterPrompt[] = [
  {
    title: "Educational video script",
    category: "YouTube",
    description: "Turn a verified topic into a structured, approachable lesson with a clear next step for the viewer.",
    body: [
      "Write a lesson script on {{topic}} for Canadian small-business owners.",
      "Open with the pain the viewer recognises, state the verified facts plainly (only facts supplied in this session — flag anything unverified instead of inventing figures), work one concrete example end to end, and close with the single next step.",
      "Voice: clear, credible, coach-like. Short sentences. No hype.",
    ].join("\n\n"),
    inputs: [{ name: "topic", description: "The lesson topic, with its verified facts attached.", required: true }],
    tags: ["lesson", "education"],
    sendsToModel: true,
  },
  {
    title: "Shorts hook generator",
    category: "Short form",
    description: "Explore original opening angles for a 30–60 second educational video on a topic Muhammad already covers.",
    body: [
      "Propose five original hooks for a Short about {{topic}}.",
      "Each hook: one spoken line, under twelve words, pain-first or curiosity-first, no clickbait, no claim that is not already verified. Then note which hook you would pick and why, in one sentence.",
    ].join("\n\n"),
    inputs: [{ name: "topic", description: "The Short's topic.", required: true }],
    tags: ["hooks", "shorts"],
    sendsToModel: true,
  },
  {
    title: "LinkedIn post from a lesson",
    category: "LinkedIn",
    description: "Adapt an approved lesson into a concise, platform-native professional post in Muhammad's voice.",
    body: [
      "Turn the approved lesson below into a LinkedIn post: a strong first line, three short paragraphs at most, one practical takeaway, and a closing question. Keep every figure exactly as it appears in the lesson. No hashtags beyond two.",
      "Lesson:\n{{lesson}}",
    ].join("\n\n"),
    inputs: [{ name: "lesson", description: "The approved lesson script or summary.", required: true }],
    tags: ["linkedin", "repurpose"],
    sendsToModel: true,
  },
  {
    title: "Nexvar voice guide",
    category: "Voice & style",
    description: "The standing style reference for drafts: clear, credible and recognisably Muhammad's. A reference document — using it means pasting it alongside a drafting prompt.",
    body: [
      "Write like a trusted accountant explaining things to a busy owner: plain words, real numbers, one idea per sentence.",
      "Never promise outcomes, never use hype words (\"game-changer\", \"secret\", \"hack\"), never present an unverified figure as fact.",
      "Structure most pieces as: the pain, the point, the proof or example, the next step.",
    ].join("\n\n"),
    inputs: [],
    tags: ["voice", "brand"],
    sendsToModel: false,
  },
];
