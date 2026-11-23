/**
 * Nexvar Studio — Stage 3, Wave 2: the Lesson specialist.
 *
 * Long-form teaching scripts (tax lessons + LedgerPro / Nexvar Pay training
 * episodes). Training: brain/specialists/lesson.md on top of the Brain pack.
 * Output is Tap 1 content — it lands as jobs.scriptText / scriptSummary via
 * the writeback layer, and only Muhammad's tap approves it.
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

const AGENT_ID = "lesson" as const;

const OUTPUT_INSTRUCTIONS = [
  "Write the full script now, in the segment format of the shipped packs:",
  "- First line: `SUMMARY: ` followed by 2–4 sentences (what the viewer will do, the worked example, the proof moment).",
  "- Then the segments, each headed `S<n> · <NAME> (avatar, full screen | screen: <what is shown> | voiceover; …)` followed by the narration lines.",
  "- Training episode shape: S1 hook (avatar) → problem segment → demo segments → proof segment → close (avatar) naming the next episode. Tax lesson shape: course-map framing → hook in the first 10 seconds → principle → worked example → verify out loud → close delivering what the hook promised.",
  "- Every figure you speak traces to a linked fact, spoken in words, and is a Must show on screen at that moment.",
  "- End the script with a `SHOT LIST:` section: per segment, avatar vs screen vs card, and the Must show figures.",
].join("\n");

export async function draftLesson(job: Job, facts: Fact[], options: DraftOptions = {}): Promise<SpecialistOutcome> {
  const llm = options.llm ?? getLlmClient();
  const startedAt = options.startedAt ?? new Date();

  const gate = factGate(job, facts);
  if (!gate.ok) return blockedOutcome(AGENT_ID, job, gate.reason, startedAt, llm);

  let completion: LlmCompletion;
  try {
    completion = await llm.complete({
      purpose: "lesson-draft",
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
