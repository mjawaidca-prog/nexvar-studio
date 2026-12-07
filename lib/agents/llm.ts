/**
 * Nexvar Studio — Stage 3, Wave 2: the agents' LLM client.
 *
 * One small abstraction every specialist calls through:
 *
 * - When an LLM API key is set, completions go to a chat-completions API
 *   (gpt-4o-mini class by default). No SDK dependency — a plain fetch,
 *   server-side only.
 *
 * PROVIDER SWITCH (added 2026-11-24): any OpenAI-compatible provider can
 * serve drafting — OpenAI, SenseNova (token.sensenova.ai), or another
 * compatible endpoint — selected purely by environment:
 *   LLM_API_KEY   the provider key (falls back to OPENAI_API_KEY)
 *   LLM_BASE_URL  provider base, e.g. https://token.sensenova.ai/v1
 *                 (default https://api.openai.com/v1)
 *   LLM_MODEL     model id at that provider (falls back to OPENAI_MODEL,
 *                 then gpt-4o-mini — a custom provider MUST set its own)
 * Resolution lives in resolveLlmConfig() so it is unit-testable and the
 * Agents page can report the configured provider honestly.
 * - When it is NOT set, a deterministic stub answers instead, so the whole
 *   wave verifies locally with no key and no spend. Stub output is ALWAYS
 *   labelled as stub — in the completion metadata (`stub: true`) and in the
 *   text itself — and specialists carry that label into every draft they
 *   produce from it. A stub draft is fixture text for pipeline verification;
 *   it must never be presented as a real draft (design §4, hash honesty).
 *
 * The stub is configurable for tests: `createStubLlmClient({ quizSolver })`
 * controls whether the stub's blind quiz re-solve agrees or disagrees with
 * its own fixture key.
 */

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LlmCompletionRequest {
  messages: LlmMessage[];
  /** What this call is for, e.g. "lesson-draft", "quiz-draft", "quiz-resolve". Specialists set it; the stub dispatches on it. */
  purpose: string;
  temperature?: number;
  maxTokens?: number;
}

export interface LlmCompletion {
  text: string;
  model: string;
  /** True when the deterministic stub produced this — never a real model. */
  stub: boolean;
  tokensIn: number;
  tokensOut: number;
}

export interface LlmClient {
  readonly isStub: boolean;
  readonly model: string;
  /** Display label of the serving provider ("OpenAI", "SenseNova", a host, or "stub"). */
  readonly provider: string;
  complete(req: LlmCompletionRequest): Promise<LlmCompletion>;
}

/** Banner specialists prepend to any script text the stub produced. */
export const STUB_DRAFT_BANNER =
  "[STUB DRAFT — produced by the deterministic stub LLM because OPENAI_API_KEY is not configured. " +
  "This is fixture text for pipeline verification, NOT a real draft. Do not approve, render, or publish it.]";

const DEFAULT_MODEL = "gpt-4o-mini";
const OPENAI_BASE_URL = "https://api.openai.com/v1";

// ---------------------------------------------------------------------------
// Provider configuration (the switch)
// ---------------------------------------------------------------------------

export interface LlmConfig {
  /** True when any API key is configured (LLM_API_KEY or OPENAI_API_KEY). */
  configured: boolean;
  /** Display label derived from the base URL host. */
  provider: string;
  baseUrl: string;
  model: string;
  apiKey?: string;
}

/** Human label for a provider base URL: known hosts get brand names. */
export function providerLabelFor(baseUrl: string): string {
  try {
    const host = new URL(baseUrl).hostname;
    if (host === "api.openai.com") return "OpenAI";
    if (host === "token.sensenova.ai" || host.endsWith(".sensenova.ai") || host === "sensenova.ai") return "SenseNova";
    return host;
  } catch {
    return "custom provider";
  }
}

/**
 * Resolve the provider configuration from an environment (defaults to the
 * process env). Pure — the factory and the Agents page both read through it.
 */
export function resolveLlmConfig(env: NodeJS.ProcessEnv = process.env): LlmConfig {
  const apiKey = env.LLM_API_KEY || env.OPENAI_API_KEY || undefined;
  const baseUrl = (env.LLM_BASE_URL || OPENAI_BASE_URL).replace(/\/+$/, "");
  const model = env.LLM_MODEL || env.OPENAI_MODEL || DEFAULT_MODEL;
  return { configured: Boolean(apiKey), provider: providerLabelFor(baseUrl), baseUrl, model, apiKey };
}

/** What the Agents page reports: is a key set, whose, and which model. */
export function llmProviderSummary(): { configured: boolean; provider: string; model: string } {
  const c = resolveLlmConfig();
  return { configured: c.configured, provider: c.provider, model: c.model };
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

// ---------------------------------------------------------------------------
// Real client (OpenAI-compatible chat completions via fetch)
// ---------------------------------------------------------------------------

class ChatCompletionsClient implements LlmClient {
  readonly isStub = false;
  readonly model: string;
  readonly provider: string;
  readonly #apiKey: string;
  readonly #baseUrl: string;

  constructor(config: LlmConfig & { apiKey: string }) {
    this.#apiKey = config.apiKey;
    this.#baseUrl = config.baseUrl;
    this.model = config.model;
    this.provider = config.provider;
  }

  async complete(req: LlmCompletionRequest): Promise<LlmCompletion> {
    const res = await fetch(`${this.#baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.#apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: req.messages,
        temperature: req.temperature ?? 0.4,
        max_tokens: req.maxTokens,
      }),
    });
    if (!res.ok) {
      throw new Error(`${this.provider} completion failed (${res.status}) for purpose "${req.purpose}"`);
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = data.choices?.[0]?.message?.content ?? "";
    return {
      text,
      model: this.model,
      stub: false,
      tokensIn: data.usage?.prompt_tokens ?? estimateTokens(req.messages.map((m) => m.content).join("\n")),
      tokensOut: data.usage?.completion_tokens ?? estimateTokens(text),
    };
  }
}

// ---------------------------------------------------------------------------
// Deterministic stub client
// ---------------------------------------------------------------------------

export type StubHandler = (req: LlmCompletionRequest) => string;

export interface StubOptions {
  /** Replace the default fixture generator entirely (tests use this for exotic cases). */
  handler?: StubHandler;
  /**
   * How the stub's blind quiz re-solve answers relative to the fixture key
   * it generated: "agree" (default) returns the key; "disagree" flips one
   * answer so the Quiz gate must block.
   */
  quizSolver?: "agree" | "disagree";
}

const STUB_MODEL = "stub-deterministic (no OPENAI_API_KEY)";

function firstFactFromPrompt(prompt: string): { statement: string; value: string } {
  const stmt = /statement="([^"]*)"/.exec(prompt);
  const val = /value="([^"]*)"/.exec(prompt);
  return {
    statement: stmt?.[1] ?? "the verified rule in the linked fact",
    value: val?.[1] ?? "the verified figure",
  };
}

function jobTitleFromPrompt(prompt: string): string {
  const m = /JOB TITLE: (.+)/.exec(prompt);
  return m?.[1]?.trim() ?? "Untitled job";
}

/**
 * The default fixture generator. Deterministic: same prompt → same text.
 * Quiz fixtures are self-consistent — the draft call's key is remembered on
 * the client instance so the resolve call can agree (or, in "disagree"
 * mode, deliberately miss one).
 */
function makeDefaultStubHandler(quizSolver: "agree" | "disagree", memory: { quizKey: number[] | null }): StubHandler {
  return (req) => {
    const userText = req.messages.filter((m) => m.role === "user").map((m) => m.content).join("\n");

    if (req.purpose === "quiz-draft") {
      const fact = firstFactFromPrompt(userText);
      const quiz = {
        questions: [
          {
            question: `Which figure matches the verified rule? (${fact.statement})`,
            options: ["A different figure entirely", fact.value, "Exactly double the verified figure", "There is no verified figure"],
            correctIndex: 1,
            explanation: `The verified figure is ${fact.value}, per the linked registry fact.`,
          },
          {
            question: "What does the verified rule say?",
            options: [fact.statement, "It applies only in December", "It was repealed last year", "It doubles every amount it touches"],
            correctIndex: 0,
            explanation: "That is the rule as recorded in the Fact Registry, with its source.",
          },
          {
            question: "Where does this rule come from?",
            options: ["A social media post", "A guess", "The verified source recorded in the Fact Registry", "Last year's wall calendar"],
            correctIndex: 2,
            explanation: "Every quiz rule traces to a sourced registry fact — that is the whole point of the format.",
          },
        ],
      };
      memory.quizKey = quiz.questions.map((q) => q.correctIndex);
      return JSON.stringify(quiz);
    }

    if (req.purpose === "quiz-resolve") {
      const key = memory.quizKey ?? [1, 0, 2];
      const answers = [...key];
      if (quizSolver === "disagree") {
        answers[1] = (answers[1] + 1) % 4;
      }
      return JSON.stringify(answers);
    }

    if (req.purpose === "reference-analysis") {
      // Research Desk fixture (lib/agents/research.ts): deterministic,
      // clearly-labelled structural analysis + one idea proposal.
      const titleM = /REFERENCE TITLE: (.+)/.exec(userText);
      const areaM = /RESEARCH AREA: (.+)/.exec(userText);
      const refTitle = titleM?.[1]?.trim() ?? "(unknown reference)";
      const area = areaM?.[1]?.trim() ?? "the configured area";
      return JSON.stringify({
        summary: `[STUB] Fixture structural analysis of "${refTitle}" for ${area}.`,
        hook: { text: "[STUB] Opens on the audience's pain in the first seconds.", evidence: "fixture" },
        problem: { text: "[STUB] Names one concrete problem the audience recognises.", evidence: "fixture" },
        development: { text: "[STUB] Develops the point in small, ordered steps.", evidence: "fixture" },
        cta: { text: "[STUB] Closes with one clear next step for the viewer.", evidence: "fixture" },
        formatNotes: "[STUB] Fixture format note — short vertical explainer pacing.",
        relevance: `[STUB] Fixture relevance note for ${area}.`,
        adaptationAngles: ["[STUB] Reframe the structure around a Canadian example from the Fact Registry."],
        limitations: "Stub analysis: produced by the deterministic fixture because no LLM API key is configured. Not a real analysis.",
        confidence: "low",
        ideas: [
          {
            title: `[STUB] Fixture idea from "${refTitle}"`,
            rationale: "[STUB] Fixture rationale — the structure looked reusable for the configured audience.",
            suggestedHook: "[STUB] Fixture hook angle, written fresh for Muhammad's audience.",
            outline: "1. Pain-first hook\n2. The verified point, plainly\n3. One clear next step",
            format: "short",
          },
        ],
      });
    }

    // Generic script-draft fixture (lesson / shorts / promo).
    const fact = firstFactFromPrompt(userText);
    const title = jobTitleFromPrompt(userText);
    return [
      `SUMMARY: [STUB] Fixture draft for "${title}", built only from the linked facts supplied in the prompt.`,
      `S1 · HOOK (avatar, full screen)`,
      `[STUB FIXTURE] Pain-first opening for "${title}", in Muhammad's coach voice.`,
      `S2 · THE POINT (screen)`,
      `[STUB FIXTURE] The verified fact, stated plainly: ${fact.statement} — ${fact.value}.`,
      `S3 · CLOSE (avatar, full screen)`,
      `[STUB FIXTURE] Recap, verify-out-loud beat, and the named next step.`,
    ].join("\n");
  };
}

class StubLlmClient implements LlmClient {
  readonly isStub = true;
  readonly model = STUB_MODEL;
  readonly provider = "stub";
  readonly #handler: StubHandler;

  constructor(options: StubOptions = {}) {
    const memory = { quizKey: null as number[] | null };
    this.#handler = options.handler ?? makeDefaultStubHandler(options.quizSolver ?? "agree", memory);
  }

  async complete(req: LlmCompletionRequest): Promise<LlmCompletion> {
    const text = this.#handler(req);
    return {
      text,
      model: this.model,
      stub: true,
      tokensIn: estimateTokens(req.messages.map((m) => m.content).join("\n")),
      tokensOut: estimateTokens(text),
    };
  }
}

export function createStubLlmClient(options: StubOptions = {}): LlmClient {
  return new StubLlmClient(options);
}

// ---------------------------------------------------------------------------
// Factory — one shared instance per process
// ---------------------------------------------------------------------------

let shared: LlmClient | null = null;

/**
 * The process-wide client: the real provider client when an LLM API key is
 * configured (see resolveLlmConfig — OpenAI by default, any compatible
 * provider via LLM_BASE_URL), the deterministic stub otherwise. Shared so
 * multi-call flows (Quiz draft → blind re-solve) run against one instance.
 */
export function getLlmClient(): LlmClient {
  if (shared) return shared;
  const config = resolveLlmConfig();
  if (config.apiKey) {
    shared = new ChatCompletionsClient({ ...config, apiKey: config.apiKey });
  } else {
    shared = new StubLlmClient();
  }
  return shared;
}
