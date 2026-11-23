/**
 * Nexvar Studio — Stage 3, Wave 2: the agents' LLM client.
 *
 * One small abstraction every specialist calls through:
 *
 * - When `OPENAI_API_KEY` is set, completions go to the OpenAI chat API
 *   (gpt-4o-mini class by default; `OPENAI_MODEL` overrides). No SDK
 *   dependency — a plain fetch, server-side only.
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
  complete(req: LlmCompletionRequest): Promise<LlmCompletion>;
}

/** Banner specialists prepend to any script text the stub produced. */
export const STUB_DRAFT_BANNER =
  "[STUB DRAFT — produced by the deterministic stub LLM because OPENAI_API_KEY is not configured. " +
  "This is fixture text for pipeline verification, NOT a real draft. Do not approve, render, or publish it.]";

const DEFAULT_MODEL = "gpt-4o-mini";

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

// ---------------------------------------------------------------------------
// Real client (OpenAI chat completions via fetch)
// ---------------------------------------------------------------------------

class OpenAiLlmClient implements LlmClient {
  readonly isStub = false;
  readonly model: string;
  readonly #apiKey: string;

  constructor(apiKey: string, model: string) {
    this.#apiKey = apiKey;
    this.model = model;
  }

  async complete(req: LlmCompletionRequest): Promise<LlmCompletion> {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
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
      throw new Error(`OpenAI completion failed (${res.status}) for purpose "${req.purpose}"`);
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
 * The process-wide client: the real OpenAI client when OPENAI_API_KEY is
 * configured, the deterministic stub otherwise. Shared so multi-call flows
 * (Quiz draft → blind re-solve) run against one client instance.
 */
export function getLlmClient(): LlmClient {
  if (shared) return shared;
  const apiKey = process.env.OPENAI_API_KEY;
  if (apiKey) {
    shared = new OpenAiLlmClient(apiKey, process.env.OPENAI_MODEL ?? DEFAULT_MODEL);
  } else {
    shared = new StubLlmClient();
  }
  return shared;
}
