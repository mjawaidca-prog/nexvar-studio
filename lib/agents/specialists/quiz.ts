/**
 * Nexvar Studio — Stage 3, Wave 2: the Quiz specialist + blind re-solve gate.
 *
 * One verified tax rule → a 3-question quiz Short. Training:
 * brain/specialists/quiz.md on top of the Brain pack.
 *
 * THE GATE (design §2.6, rules §A): after drafting, a SECOND, SEPARATE
 * model call answers the questions blind — it receives the questions and
 * options only, never the key or the explanations. It must agree with the
 * key on every question. Any disagreement BLOCKS the draft: no script text
 * is produced, the run records `blocked` with the disagreement named. The
 * drafting agent cannot waive this; the two calls are independent by
 * construction (the resolve prompt is built from the parsed questions, and
 * the key never enters it).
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
  systemPromptFor,
  type DraftOptions,
  type SpecialistOutcome,
} from "./shared";

const AGENT_ID = "quiz" as const;

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

const DRAFT_INSTRUCTIONS = [
  "Write the quiz now. Respond with ONLY a JSON object — no prose, no code fences — in exactly this shape:",
  '{"questions":[{"question":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"..."}]}',
  "Rules: exactly 3 questions, all built from ONE linked fact (the rule). 4 options each. One unambiguously correct answer per question, re-derived from the linked fact. Distractors plausible but wrong. The correct choice is never systematically the longest option, and its position varies across the three questions. Each explanation is one line tied to the source fact.",
].join("\n");

const RESOLVE_INSTRUCTIONS = [
  "Answer the quiz questions below using only the questions and options shown. Respond with ONLY a JSON array of the three correct option indices, e.g. [1,0,2]. No prose.",
].join("\n");

function extractJson(text: string): unknown {
  const start = text.indexOf("{") >= 0 && (text.indexOf("[") < 0 || text.indexOf("{") < text.indexOf("[")) ? text.indexOf("{") : text.indexOf("[");
  const end = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

function parseQuiz(text: string): QuizQuestion[] | null {
  const parsed = extractJson(text) as { questions?: unknown } | null;
  if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length !== 3) return null;
  const questions: QuizQuestion[] = [];
  for (const raw of parsed.questions) {
    const q = raw as Partial<QuizQuestion>;
    if (
      typeof q.question !== "string" ||
      !Array.isArray(q.options) ||
      q.options.length !== 4 ||
      !q.options.every((o) => typeof o === "string") ||
      typeof q.correctIndex !== "number" ||
      q.correctIndex < 0 ||
      q.correctIndex > 3 ||
      typeof q.explanation !== "string"
    ) {
      return null;
    }
    questions.push({ question: q.question, options: q.options as string[], correctIndex: q.correctIndex, explanation: q.explanation });
  }
  return questions;
}

function parseResolve(text: string): number[] | null {
  const parsed = extractJson(text);
  if (!Array.isArray(parsed) || parsed.length !== 3 || !parsed.every((n) => typeof n === "number" && n >= 0 && n <= 3)) return null;
  return parsed as number[];
}

/** Render the Tap-1 script text from a gate-passed question set (Short format: cover card first, card → reveal → explanation). */
export function renderQuizScript(questions: QuizQuestion[], facts: Fact[]): string {
  const factLine = facts.map((f) => `${f.statement} — ${f.value}`).join(" · ");
  const lines: string[] = [
    "COVER CARD (frame 1) — his photo + the hook: the rule's surprising edge, in big bold text.",
    `RULE (from linked fact${facts.length > 1 ? "s" : ""}): ${factLine}`,
    "",
  ];
  questions.forEach((q, i) => {
    lines.push(`Q${i + 1} · QUESTION CARD`);
    lines.push(q.question);
    q.options.forEach((opt, j) => lines.push(`   ${"ABCD"[j]}) ${opt}`));
    lines.push(`REVEAL: ${"ABCD"[q.correctIndex]}) ${q.options[q.correctIndex]}`);
    lines.push(`WHY: ${q.explanation}`);
    lines.push("");
  });
  lines.push("CLOSE — one engagement question (answer in the comments), Lesson pointer, follow.");
  return lines.join("\n");
}

export async function draftQuiz(job: Job, facts: Fact[], options: DraftOptions = {}): Promise<SpecialistOutcome> {
  const llm = options.llm ?? getLlmClient();
  const startedAt = options.startedAt ?? new Date();

  const gate = factGate(job, facts);
  if (!gate.ok) return blockedOutcome(AGENT_ID, job, gate.reason, startedAt, llm);

  // Call 1 — draft the question set (with the key).
  let draftCompletion: LlmCompletion;
  try {
    draftCompletion = await llm.complete({
      purpose: "quiz-draft",
      temperature: 0.3,
      messages: [
        { role: "system", content: systemPromptFor(AGENT_ID) },
        { role: "user", content: [jobBlock(job), "", factsBlock(gate.facts), "", DRAFT_INSTRUCTIONS].join("\n") },
      ],
    });
  } catch (err) {
    return failedOutcome(AGENT_ID, job, `Quiz draft completion failed: ${err instanceof Error ? err.message : String(err)}`, startedAt, llm);
  }

  const questions = parseQuiz(draftCompletion.text);
  if (!questions) {
    return failedOutcome(AGENT_ID, job, "Quiz draft was not a valid 3-question set (parse/validation failed) — no draft produced.", startedAt, llm, [draftCompletion]);
  }

  // Call 2 — the blind re-solve. Built ONLY from the parsed questions and
  // options: the key and explanations never enter this prompt.
  const blindPaper = questions
    .map((q, i) => `Q${i + 1}: ${q.question}\n${q.options.map((o, j) => `   ${j}) ${o}`).join("\n")}`)
    .join("\n\n");
  let resolveCompletion: LlmCompletion;
  try {
    resolveCompletion = await llm.complete({
      purpose: "quiz-resolve",
      temperature: 0,
      messages: [
        { role: "system", content: "You are an independent checker answering quiz questions from the questions and options alone." },
        { role: "user", content: [RESOLVE_INSTRUCTIONS, "", blindPaper].join("\n") },
      ],
    });
  } catch (err) {
    return failedOutcome(AGENT_ID, job, `Blind re-solve completion failed: ${err instanceof Error ? err.message : String(err)}`, startedAt, llm, [draftCompletion]);
  }

  const answers = parseResolve(resolveCompletion.text);
  if (!answers) {
    return failedOutcome(AGENT_ID, job, "Blind re-solve returned no usable answers — gate cannot pass, no draft produced.", startedAt, llm, [draftCompletion, resolveCompletion]);
  }

  const disagreements = questions
    .map((q, i) => (answers[i] !== q.correctIndex ? i : -1))
    .filter((i) => i >= 0);
  if (disagreements.length > 0) {
    const detail = disagreements
      .map((i) => `Q${i + 1}: key=${questions[i].correctIndex}, blind solve=${answers[i]}`)
      .join("; ");
    return {
      draft: {
        agentId: AGENT_ID,
        jobId: job.id,
        status: "blocked",
        scriptText: "",
        scriptSummary: "",
        factIdsUsed: gate.facts.map((f) => f.id),
        blockedReason:
          `Blind re-solve gate FAILED — the independent solve disagreed with the answer key (${detail}). ` +
          "Draft blocked: the quiz must be rewritten or the fact re-checked; the gate is never waived (design §2.6).",
        stub: llm.isStub,
        model: llm.model,
      },
      run: {
        agent_id: AGENT_ID,
        job_id: job.id,
        status: "blocked",
        summary: `Blind re-solve gate failed (${detail}) — draft blocked before script review.`,
        llm_tokens_in: draftCompletion.tokensIn + resolveCompletion.tokensIn,
        llm_tokens_out: draftCompletion.tokensOut + resolveCompletion.tokensOut,
        started_at: startedAt.toISOString(),
        finished_at: new Date().toISOString(),
      },
    };
  }

  // Gate passed — render the script from the verified question set.
  const fact = gate.facts[0];
  const summary = `Quiz on one verified rule: ${fact.statement} (${fact.value}). 3 questions; blind re-solve agreed with the key 3/3.`;
  return draftedOutcome(
    AGENT_ID,
    job,
    gate.facts,
    [draftCompletion, resolveCompletion],
    { scriptText: renderQuizScript(questions, gate.facts), scriptSummary: summary, runNote: "Blind re-solve gate: PASS (3/3 agreement)." },
    startedAt,
    llm,
  );
}
