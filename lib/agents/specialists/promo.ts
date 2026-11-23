/**
 * Nexvar Studio — Stage 3, Wave 2: the Promo specialist.
 *
 * Product marketing clips (LedgerPro, Nexvar Pay, Math Academy, Deen o
 * Dunya): 30–60s, one feature shown working, one CTA, per-platform caption
 * copy. Training: brain/specialists/promo.md on top of the Brain pack.
 * Output is Tap 1 content for promo / app_promo jobs.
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

const AGENT_ID = "promo" as const;

const OUTPUT_INSTRUCTIONS = [
  "Write the promo script now (30–60 seconds):",
  "- First line: `SUMMARY: ` followed by the pain, the one feature, and the CTA, in 1–2 sentences.",
  "- Hook = the user's pain or the number. ONE feature only, shown working on the real product. Exactly ONE call to action.",
  "- Claims only from the linked facts. Confident and factual — never concede a product deficiency. No tax-software brands, no competitor logos, no \"best/#1/only/first\" unless a linked fact grades it SAFE.",
  "- After the script, add a `CAPTIONS:` section with the per-platform post copy (Facebook, Instagram, Threads, LinkedIn) and a `COVER CARD:` line.",
].join("\n");

export async function draftPromo(job: Job, facts: Fact[], options: DraftOptions = {}): Promise<SpecialistOutcome> {
  const llm = options.llm ?? getLlmClient();
  const startedAt = options.startedAt ?? new Date();

  const gate = factGate(job, facts);
  if (!gate.ok) return blockedOutcome(AGENT_ID, job, gate.reason, startedAt, llm);

  let completion: LlmCompletion;
  try {
    completion = await llm.complete({
      purpose: "promo-draft",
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
