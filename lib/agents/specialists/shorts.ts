/**
 * Nexvar Studio — Stage 3, Wave 2: the Shorts / Reels specialist.
 *
 * Hook-first short-form cuts (≤60s Short/Reel, ≤26s Story, 60–90s training
 * trailer). Training: brain/specialists/shorts.md on top of the Brain pack.
 * Output is Tap 1 content for a (child) marketing_short job.
 */

import type { Fact, Job } from "../../types";
import { getLlmClient, type LlmCompletion } from "../llm";
import {
  blockedOutcome,
  draftedOutcome,
  factGate,
  factsBlock,
  failedOutcome,
  jobBlock,
  splitSummaryAndScript,
  systemPromptFor,
  type DraftOptions,
  type SpecialistOutcome,
} from "./shared";

const AGENT_ID = "shorts" as const;

const OUTPUT_INSTRUCTIONS = [
  "Write the Short script now, scene by scene:",
  "- First line: `SUMMARY: ` followed by the one idea + the hook, in 1–2 sentences.",
  "- Scene 1 is ALWAYS the cover card (his photo + the hook in big bold text, ≈1.5s, counted inside the length cap).",
  "- Hook inside the first 2 seconds — a number, a mistake, or a deadline. One idea only. Principle in one plain sentence, then the smallest proof that makes it stick.",
  "- Mark the whole sentences that form the ≤26s Story cut with `[STORY]` at the start of the line — the Story is cut from this same render, never re-rendered.",
  "- End with ONE call to action OR one engagement question — never both.",
  "- Total length ≤60s of speech (trailer from a finished episode: 60–90s, action segment → proof screen). No chapters — N/A for short formats, never improvise them.",
  "- Include the on-screen text per scene and a `COVER CARD:` line with the exact hook text for the card.",
].join("\n");

export async function draftShorts(job: Job, facts: Fact[], options: DraftOptions = {}): Promise<SpecialistOutcome> {
  const llm = options.llm ?? getLlmClient();
  const startedAt = options.startedAt ?? new Date();

  const gate = factGate(job, facts);
  if (!gate.ok) return blockedOutcome(AGENT_ID, job, gate.reason, startedAt, llm);

  let completion: LlmCompletion;
  try {
    completion = await llm.complete({
      purpose: "shorts-draft",
      messages: [
        { role: "system", content: systemPromptFor(AGENT_ID) },
        { role: "user", content: [jobBlock(job), "", factsBlock(gate.facts), "", OUTPUT_INSTRUCTIONS].join("\n") },
      ],
    });
  } catch (err) {
    return failedOutcome(AGENT_ID, job, `LLM completion failed: ${err instanceof Error ? err.message : String(err)}`, startedAt, llm);
  }

  if (!completion.text.trim()) {
    return failedOutcome(AGENT_ID, job, "LLM returned an empty draft.", startedAt, llm, [completion]);
  }

  const { summary, script } = splitSummaryAndScript(completion.text);
  return draftedOutcome(AGENT_ID, job, gate.facts, [completion], { scriptText: script, scriptSummary: summary }, startedAt, llm);
}
