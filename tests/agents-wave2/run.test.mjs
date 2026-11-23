#!/usr/bin/env node
/**
 * Agents Wave 2 test runner — plain node, no test framework, no build.
 *
 * Executes the REAL Wave 2 modules (lib/agents/llm.ts, brain-pack.ts,
 * specialists/*, writeback.ts, routing.ts, store.ts) via Node's built-in
 * type stripping and the sibling ESM loader, with the deterministic stub
 * LLM (no OPENAI_API_KEY, no network, no database):
 *
 *   (a) Each script specialist drafts against a fixture job WITH linked
 *       facts → a structurally valid, stub-labelled draft + a succeeded
 *       agent_runs-shaped run record.
 *   (b) The fact gate refuses: a job with zero fact links, and a job whose
 *       links don't resolve against the registry entries provided →
 *       blocked outcome, no script text, blocked run record.
 *   (c) The Quiz blind re-solve gate: stub solver "agree" → draft passes;
 *       stub solver "disagree" → draft blocked, gate named in the reason.
 *   (d) The real queued seed job (Ep 8 — Payroll Sync) is routed per the
 *       design (Research & Facts first) and then drafted by the Lesson
 *       specialist from its linked facts; the draft + run record are saved
 *       to proof-ep8-payroll-sync.md next to this file (local proof only —
 *       nothing is written to any database).
 *   (e) Writeback: pure transforms (draft → rows) behave, a blocked draft
 *       writes no script update, mock persistence writes script fields +
 *       the run record, and the module exposes no approval-writing path.
 *   (f) New job kinds route to their specialists (quiz → quiz,
 *       promo/app_promo → promo) via routing.ts.
 *
 * Command (from the repo root):
 *
 *     node tests/agents-wave2/run.test.mjs
 *
 * Exit code 0 = all checks pass; 1 = at least one mismatch.
 */

import { register } from "node:module";
register("./loader.mjs", import.meta.url);

import { writeFileSync } from "node:fs";

const { getStore } = await import("../../lib/store.ts");
const { routeJob, scriptSpecialistFor } = await import("../../lib/agents/routing.ts");
const { createStubLlmClient, STUB_DRAFT_BANNER } = await import("../../lib/agents/llm.ts");
const { draftForJob, draftQuiz } = await import("../../lib/agents/specialists/index.ts");
const { draftToJobScriptUpdate, runToAgentRunsInsert, persistDraft } = await import("../../lib/agents/writeback.ts");
const writebackModule = await import("../../lib/agents/writeback.ts");

let checks = 0;
let failures = 0;

function check(label, actual, expected) {
  checks += 1;
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    console.log(`  ok    ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${label}`);
    console.log(`        expected: ${e}`);
    console.log(`        actual:   ${a}`);
  }
}

function checkTrue(label, value) {
  check(label, Boolean(value), true);
}

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const FACT_TAX = {
  id: "fact-test-tfsa",
  key: "tfsa.annual_dollar_limit",
  statement: "The TFSA annual dollar limit is indexed to inflation and rounded to the nearest $500",
  value: "$7,000 for 2026 (illustrative fixture)",
  taxYear: 2026,
  sourceUrl: "https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/tax-free-savings-account.html",
  sourceExcerpt: "Fixture excerpt for local verification.",
  retrievedOn: "2026-11-22",
};
const FACT_PRODUCT = {
  id: "fact-test-payroll",
  key: "payroll.sync_behaviour",
  statement: "Nexvar Pay posts one payroll journal per pay run into LedgerPro, and a reversed run reverses that journal",
  value: "One journal per pay run; reversal supported",
  taxYear: null,
  sourceUrl: "workspace://fixture/payroll-sync",
  sourceExcerpt: "Fixture excerpt for local verification.",
  retrievedOn: "2026-11-22",
};
const REGISTRY = [FACT_TAX, FACT_PRODUCT];

function fixtureJob(overrides) {
  return {
    id: "fixture-job",
    channelSlug: "test-channel",
    kind: "lesson",
    title: "Fixture job",
    status: "queued",
    scriptSummary: "Fixture brief.",
    scriptText: "",
    factIds: [],
    packageInfo: null,
    claimedBy: null,
    createdAt: "2026-11-22",
    ...overrides,
  };
}

/* ------------------------------------------------------------------ */
/* (a) Each specialist drafts with linked facts (stub LLM)             */
/* ------------------------------------------------------------------ */

console.log("(a) Specialists drafting with linked facts — stub LLM:");

const specialistCases = [
  { kind: "lesson", title: "Fixture lesson", facts: [FACT_TAX], agent: "lesson" },
  { kind: "training_episode", title: "Fixture training episode", facts: [FACT_PRODUCT], agent: "lesson" },
  { kind: "marketing_short", title: "Fixture short", facts: [FACT_TAX], agent: "shorts" },
  { kind: "promo", title: "Fixture promo", facts: [FACT_PRODUCT], agent: "promo" },
  { kind: "app_promo", title: "Fixture app promo", facts: [FACT_PRODUCT], agent: "promo" },
  { kind: "quiz", title: "Fixture quiz", facts: [FACT_TAX], agent: "quiz" },
];

for (const c of specialistCases) {
  const job = fixtureJob({ kind: c.kind, title: c.title, factIds: c.facts.map((f) => f.id) });
  const outcome = await draftForJob(job, REGISTRY, { llm: createStubLlmClient() });
  check(`${c.kind} → agent`, outcome.draft.agentId, c.agent);
  check(`${c.kind} → draft status`, outcome.draft.status, "drafted");
  checkTrue(`${c.kind} → script non-empty`, outcome.draft.scriptText.length > 0);
  checkTrue(`${c.kind} → stub banner present`, outcome.draft.scriptText.startsWith(STUB_DRAFT_BANNER));
  check(`${c.kind} → draft.stub`, outcome.draft.stub, true);
  check(`${c.kind} → factIdsUsed`, outcome.draft.factIdsUsed, c.facts.map((f) => f.id));
  check(`${c.kind} → run status`, outcome.run.status, "succeeded");
  check(`${c.kind} → run agent_id`, outcome.run.agent_id, c.agent);
  checkTrue(`${c.kind} → run tokens counted`, outcome.run.llm_tokens_in > 0 && outcome.run.llm_tokens_out > 0);
}

/* ------------------------------------------------------------------ */
/* (b) Fact-gate refusals                                              */
/* ------------------------------------------------------------------ */

console.log("(b) Fact gate — zero usable links means refusal:");

{
  const job = fixtureJob({ kind: "lesson", title: "No facts at all", factIds: [] });
  const outcome = await draftForJob(job, REGISTRY, { llm: createStubLlmClient() });
  check("zero factIds → draft blocked", outcome.draft.status, "blocked");
  check("zero factIds → no script text", outcome.draft.scriptText, "");
  check("zero factIds → run blocked", outcome.run.status, "blocked");
  checkTrue("zero factIds → reason names the rule", outcome.draft.blockedReason.includes("zero linked facts"));
}
{
  const job = fixtureJob({ kind: "promo", title: "Dangling links", factIds: ["fact-does-not-exist"] });
  const outcome = await draftForJob(job, REGISTRY, { llm: createStubLlmClient() });
  check("unresolved links → draft blocked", outcome.draft.status, "blocked");
  check("unresolved links → no script text", outcome.draft.scriptText, "");
  checkTrue("unresolved links → reason explains", outcome.draft.blockedReason.includes("none resolved"));
}
{
  // A fact present in the registry but NOT linked to the job must be invisible.
  const job = fixtureJob({ kind: "lesson", title: "One linked, one not", factIds: [FACT_TAX.id] });
  const outcome = await draftForJob(job, REGISTRY, { llm: createStubLlmClient() });
  check("unlinked registry fact not used", outcome.draft.factIdsUsed, [FACT_TAX.id]);
}

/* ------------------------------------------------------------------ */
/* (c) Quiz blind re-solve gate                                        */
/* ------------------------------------------------------------------ */

console.log("(c) Quiz blind re-solve gate:");

{
  const job = fixtureJob({ kind: "quiz", title: "Gate agree", factIds: [FACT_TAX.id] });
  const outcome = await draftQuiz(job, REGISTRY, { llm: createStubLlmClient({ quizSolver: "agree" }) });
  check("agree → drafted", outcome.draft.status, "drafted");
  checkTrue("agree → script has 3 questions", (outcome.draft.scriptText.match(/QUESTION CARD/g) ?? []).length === 3);
  checkTrue("agree → run notes the pass", outcome.run.summary.includes("Blind re-solve gate: PASS"));
}
{
  const job = fixtureJob({ kind: "quiz", title: "Gate disagree", factIds: [FACT_TAX.id] });
  const outcome = await draftQuiz(job, REGISTRY, { llm: createStubLlmClient({ quizSolver: "disagree" }) });
  check("disagree → draft blocked", outcome.draft.status, "blocked");
  check("disagree → no script text", outcome.draft.scriptText, "");
  check("disagree → run blocked", outcome.run.status, "blocked");
  checkTrue("disagree → reason names the gate", outcome.draft.blockedReason.includes("Blind re-solve gate FAILED"));
}

/* ------------------------------------------------------------------ */
/* (f) New kinds route to their specialists                            */
/* ------------------------------------------------------------------ */

console.log("(f) Routing for the widened kinds:");

for (const [kind, agent] of [["quiz", "quiz"], ["promo", "promo"], ["app_promo", "promo"], ["marketing_short", "shorts"]]) {
  const job = fixtureJob({ kind, status: "changes_requested", factIds: [FACT_TAX.id] });
  check(`changes_requested ${kind} → ${agent}`, routeJob(job).agent, agent);
  check(`scriptSpecialistFor(${kind})`, scriptSpecialistFor(job), agent);
}

/* ------------------------------------------------------------------ */
/* (e) Writeback — transforms, mock persistence, no approvals          */
/* ------------------------------------------------------------------ */

console.log("(e) Writeback layer:");

{
  const job = fixtureJob({ kind: "lesson", title: "Writeback probe", factIds: [FACT_TAX.id] });
  const outcome = await draftForJob(job, REGISTRY, { llm: createStubLlmClient() });

  const update = draftToJobScriptUpdate(outcome.draft);
  check("draft → update slug", update?.slug, job.id);
  checkTrue("draft → update carries script", update?.script_text === outcome.draft.scriptText);

  const blockedJob = fixtureJob({ kind: "lesson", title: "Blocked probe", factIds: [] });
  const blocked = await draftForJob(blockedJob, REGISTRY, { llm: createStubLlmClient() });
  check("blocked draft → no update", draftToJobScriptUpdate(blocked.draft), null);

  const insert = runToAgentRunsInsert(outcome.run, "00000000-0000-0000-0000-000000000000");
  check("run → insert agent_id", insert.agent_id, "lesson");
  check("run → insert job uuid", insert.job_id, "00000000-0000-0000-0000-000000000000");
  check("run → insert status", insert.status, "succeeded");

  // Mock persistence against a throwaway job in the real store shape.
  const store = getStore();
  const probe = { ...job, id: "wave2-writeback-probe", scriptText: "", scriptSummary: "" };
  store.jobs.push(probe);
  const probeOutcome = await draftForJob(probe, REGISTRY, { llm: createStubLlmClient() });
  const runsBefore = store.agentRuns.length;
  const result = await persistDraft(probeOutcome.draft, probeOutcome.run);
  check("mock persist → persisted", result.persisted, true);
  check("mock persist → backend", result.backend, "mock");
  checkTrue("mock persist → script fields written", probe.scriptText.length > 0 && probe.scriptSummary.length > 0);
  check("mock persist → run recorded", store.agentRuns.length, runsBefore + 1);
  store.jobs.splice(store.jobs.indexOf(probe), 1);
  store.agentRuns.splice(runsBefore, 1);

  // The write path must expose no approval surface at all.
  check("writeback exports", Object.keys(writebackModule).sort(), ["draftToJobScriptUpdate", "persistDraft", "runToAgentRunsInsert"]);
}

/* ------------------------------------------------------------------ */
/* (d) Ep 8 — the real queued job, routed + drafted (proof)            */
/* ------------------------------------------------------------------ */

console.log("(d) Ep 8 Payroll Sync — real seed job proof:");

{
  const store = getStore();
  const ep8 = store.jobs.find((j) => j.id === "ep8-payroll-sync");
  checkTrue("ep8 exists in the seed", ep8);
  check("ep8 status", ep8.status, "queued");
  check("ep8 kind", ep8.kind, "training_episode");

  const decision = routeJob(ep8, store.approvals);
  check("ep8 route → research first", decision.agent, "research-facts");
  check("ep8 specialist → lesson", scriptSpecialistFor(ep8), "lesson");

  const ep8Facts = store.facts.filter((f) => ep8.factIds.includes(f.id));
  check("ep8 linked facts resolve", ep8Facts.map((f) => f.id), ep8.factIds);

  const outcome = await draftForJob(ep8, ep8Facts, { llm: createStubLlmClient() });
  check("ep8 draft status", outcome.draft.status, "drafted");
  check("ep8 draft agent", outcome.draft.agentId, "lesson");
  check("ep8 factIdsUsed", outcome.draft.factIdsUsed, ep8.factIds);

  const proof = [
    "# Wave 2 proof — Ep 8 Payroll Sync drafted by the Lesson specialist",
    "",
    "Generated by tests/agents-wave2/run.test.mjs (deterministic stub LLM — no OPENAI_API_KEY,",
    "no database writes; the draft was NOT persisted anywhere). Local proof only.",
    "",
    `- Job: ${ep8.id} — ${ep8.title} [${ep8.kind} / ${ep8.status}]`,
    `- Route (Wave 1 Brain routing): ${decision.agent} — ${decision.reason}`,
    `- Specialist: ${outcome.draft.agentId} · Draft status: ${outcome.draft.status} · Stub: ${outcome.draft.stub} · Model: ${outcome.draft.model}`,
    `- Facts used: ${outcome.draft.factIdsUsed.join(", ")}`,
    "",
    "## Script summary",
    "",
    outcome.draft.scriptSummary,
    "",
    "## Script text",
    "",
    outcome.draft.scriptText,
    "",
    "## Run record (agent_runs shape)",
    "",
    "```json",
    JSON.stringify(outcome.run, null, 2),
    "```",
    "",
  ].join("\n");
  writeFileSync(new URL("./proof-ep8-payroll-sync.md", import.meta.url), proof);
  console.log("  proof written → tests/agents-wave2/proof-ep8-payroll-sync.md");
}

/* ------------------------------------------------------------------ */

console.log(`\n${checks} checks, ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
