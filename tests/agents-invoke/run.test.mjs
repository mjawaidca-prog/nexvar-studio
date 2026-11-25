#!/usr/bin/env node
/**
 * Agents invocation-path test runner — plain node, no test framework.
 *
 * Executes the REAL invocation module (lib/agents/invoke.ts) with the real
 * specialists, writeback and mock store, via Node's type stripping and the
 * sibling ESM loader, with the deterministic stub LLM (no OPENAI_API_KEY,
 * no network, no database):
 *
 *   (a) Right specialist by kind: each job kind routes to its registry
 *       specialist (training_episode/lesson → lesson, marketing_short →
 *       shorts, quiz → quiz, promo/app_promo → promo), the draft is
 *       written back to the store job, and the run is recorded.
 *   (b) Refusal on wrong state: script_review (a draft already at Tap 1)
 *       and package states refuse; the script is untouched and a blocked
 *       run is recorded with the reason.
 *   (c) The approved script is sacred: script_approved with a CURRENT
 *       (hash-matching) Tap 1 refuses — the approved text is never
 *       overwritten; script_approved with a VOID approval refuses as a
 *       stale approval, naming the escalation instead of redrafting.
 *   (d) Stub honesty end-to-end: the written-back draft carries
 *       STUB_DRAFT_BANNER, the summary is [STUB]-prefixed, the result
 *       reports stub: true, and the run summary says STUB.
 *   (e) The fact gate through the invocation path: a queued job with
 *       zero linked facts comes back blocked, writes nothing, and the
 *       blocked run is recorded.
 *   (f) changes_requested redrafts: the old draft is replaced whole and
 *       the run is recorded.
 *   (g) draftingGuard as a pure function over the state matrix.
 *
 * Command (from the repo root):
 *
 *     node tests/agents-invoke/run.test.mjs
 *
 * Exit code 0 = all checks pass; 1 = at least one mismatch.
 */

import { register } from "node:module";
register("./loader.mjs", import.meta.url);

delete process.env.STUDIO_DATA_BACKEND; // writeback must take the mock path

const { getStore } = await import("../../lib/store.ts");
const { contentHashForScript } = await import("../../lib/hash.ts");
const { createStubLlmClient, STUB_DRAFT_BANNER } = await import("../../lib/agents/llm.ts");
const { draftingGuard, invokeScriptSpecialist } = await import("../../lib/agents/invoke.ts");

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

const FACT = {
  id: "fact-invoke-1",
  key: "invoke.fixture",
  statement: "The fixture rule used by the invocation tests",
  value: "forty-two (fixture)",
  taxYear: null,
  sourceUrl: "https://example.invalid/fixture",
  sourceExcerpt: "Fixture excerpt.",
  retrievedOn: "2026-11-24",
};
const FACTS = [FACT];

function makeJob(overrides) {
  return {
    id: overrides.id,
    channelSlug: "ledgerpro-training",
    kind: "training_episode",
    title: `Invoke fixture — ${overrides.id}`,
    status: "queued",
    scriptSummary: "Fixture brief for the invocation tests.",
    scriptText: "",
    factIds: [FACT.id],
    packageInfo: null,
    sceneId: "studio-plain",
    claimedBy: null,
    createdAt: "2026-11-24",
    ...overrides,
  };
}

const store = getStore();
function seedJob(job) {
  store.jobs.push(job);
  return job;
}
function storedJob(id) {
  return store.jobs.find((j) => j.id === id);
}
function runsFor(id) {
  return store.agentRuns.filter((r) => r.job_id === id);
}

const stub = () => createStubLlmClient();

/* ------------------------------------------------------------------ */
/* (a) Right specialist by kind + write-back + run recorded            */
/* ------------------------------------------------------------------ */

console.log("\n(a) right specialist by kind");
const KIND_CASES = [
  ["training_episode", "lesson"],
  ["lesson", "lesson"],
  ["marketing_short", "shorts"],
  ["quiz", "quiz"],
  ["promo", "promo"],
  ["app_promo", "promo"],
];
for (const [kind, expectedAgent] of KIND_CASES) {
  const job = seedJob(makeJob({ id: `invoke-kind-${kind}`, kind }));
  const result = await invokeScriptSpecialist(job, FACTS, [], { llm: stub() });
  check(`${kind}: outcome kind`, result.kind, "drafted");
  check(`${kind}: specialist invoked`, result.run.agent_id, expectedAgent);
  check(`${kind}: persisted`, result.persist.persisted, true);
  checkTrue(`${kind}: draft written back to the store job`, storedJob(job.id).scriptText.length > 0);
  check(`${kind}: exactly one run recorded`, runsFor(job.id).length, 1);
  check(`${kind}: run status`, runsFor(job.id)[0].status, "succeeded");
}

/* ------------------------------------------------------------------ */
/* (d) Stub labelling survives the whole path                          */
/* ------------------------------------------------------------------ */

console.log("\n(d) stub draft written back labelled");
{
  const written = storedJob("invoke-kind-training_episode");
  checkTrue("script text opens with STUB_DRAFT_BANNER", written.scriptText.startsWith(STUB_DRAFT_BANNER));
  checkTrue("script summary is [STUB]-prefixed", written.scriptSummary.startsWith("[STUB]"));
  const job = seedJob(makeJob({ id: "invoke-stub-check", kind: "lesson" }));
  const result = await invokeScriptSpecialist(job, FACTS, [], { llm: stub() });
  check("result reports stub", result.stub, true);
  checkTrue("run summary says STUB", result.run.summary.includes("STUB"));
}

/* ------------------------------------------------------------------ */
/* (b) Refusal on wrong state                                          */
/* ------------------------------------------------------------------ */

console.log("\n(b) refusal on wrong state");
for (const status of ["script_review", "in_production", "package_review", "package_approved", "posted"]) {
  const original = `ORIGINAL SCRIPT — ${status}`;
  const job = seedJob(makeJob({ id: `invoke-state-${status}`, status, scriptText: original }));
  const result = await invokeScriptSpecialist(job, FACTS, [], { llm: stub() });
  check(`${status}: refused`, result.kind, "refused");
  checkTrue(`${status}: reason given`, typeof result.reason === "string" && result.reason.length > 0);
  check(`${status}: script untouched`, storedJob(job.id).scriptText, original);
  check(`${status}: blocked run recorded`, runsFor(job.id).map((r) => r.status), ["blocked"]);
}

/* ------------------------------------------------------------------ */
/* (c) Current approval is never overwritten; stale approval refuses   */
/* ------------------------------------------------------------------ */

console.log("\n(c) approval protection");
{
  const approvedText = "THE APPROVED SCRIPT — hash-bound.";
  const job = seedJob(
    makeJob({ id: "invoke-approved", status: "script_approved", scriptText: approvedText }),
  );
  const approvals = [
    {
      id: "appr-invoke-1",
      jobId: job.id,
      stage: "script",
      contentHash: contentHashForScript(approvedText),
      decision: "approved",
      decidedBy: "Muhammad Jawaid",
      decidedAt: "2026-11-24T00:00:00.000Z",
    },
  ];
  const result = await invokeScriptSpecialist(job, FACTS, approvals, { llm: stub() });
  check("current Tap 1: refused", result.kind, "refused");
  checkTrue("current Tap 1: reason names the current approval", result.reason.includes("CURRENT"));
  check("current Tap 1: approved script untouched", storedJob(job.id).scriptText, approvedText);
  check("current Tap 1: refusal run recorded", runsFor(job.id).map((r) => r.status), ["blocked"]);

  const staleJob = seedJob(
    makeJob({ id: "invoke-stale", status: "script_approved", scriptText: "EDITED AFTER APPROVAL" }),
  );
  const staleApprovals = [
    { ...approvals[0], id: "appr-invoke-2", jobId: staleJob.id, contentHash: contentHashForScript("THE OLD TEXT") },
  ];
  const stale = await invokeScriptSpecialist(staleJob, FACTS, staleApprovals, { llm: stub() });
  check("void Tap 1: refused", stale.kind, "refused");
  checkTrue("void Tap 1: reason names the stale/void approval", /VOID|stale/.test(stale.reason));
  check("void Tap 1: script untouched", storedJob(staleJob.id).scriptText, "EDITED AFTER APPROVAL");
}

/* ------------------------------------------------------------------ */
/* (e) Fact gate through the invocation path                           */
/* ------------------------------------------------------------------ */

console.log("\n(e) fact gate");
{
  const job = seedJob(makeJob({ id: "invoke-nofacts", factIds: [] }));
  const result = await invokeScriptSpecialist(job, FACTS, [], { llm: stub() });
  check("zero facts: blocked (not refused — the guard passed, the gate stopped it)", result.kind, "blocked");
  check("zero facts: nothing written", storedJob(job.id).scriptText, "");
  check("zero facts: blocked run recorded", runsFor(job.id).map((r) => r.status), ["blocked"]);
}

/* ------------------------------------------------------------------ */
/* (f) changes_requested redrafts                                      */
/* ------------------------------------------------------------------ */

console.log("\n(f) changes_requested redraft");
{
  const job = seedJob(
    makeJob({ id: "invoke-redraft", status: "changes_requested", scriptText: "OLD DRAFT — to be replaced." }),
  );
  const result = await invokeScriptSpecialist(job, FACTS, [], { llm: stub() });
  check("redraft: drafted", result.kind, "drafted");
  checkTrue("redraft: old draft replaced whole", !storedJob(job.id).scriptText.includes("OLD DRAFT"));
  check("redraft: run recorded", runsFor(job.id).map((r) => r.status), ["succeeded"]);
}

/* ------------------------------------------------------------------ */
/* (g) draftingGuard, pure                                             */
/* ------------------------------------------------------------------ */

console.log("\n(g) draftingGuard matrix");
{
  const base = makeJob({ id: "invoke-guard" });
  check("queued → ok", draftingGuard({ ...base, status: "queued" }, []).ok, true);
  check("changes_requested → ok", draftingGuard({ ...base, status: "changes_requested" }, []).ok, true);
  check("script_review → refused", draftingGuard({ ...base, status: "script_review" }, []).ok, false);
  check("posted → refused", draftingGuard({ ...base, status: "posted" }, []).ok, false);
  const approvedJob = { ...base, status: "queued", scriptText: "SOME SCRIPT" };
  const currentApproval = [
    {
      id: "appr-guard",
      jobId: base.id,
      stage: "script",
      contentHash: contentHashForScript("SOME SCRIPT"),
      decision: "approved",
      decidedBy: "Muhammad Jawaid",
      decidedAt: "2026-11-24T00:00:00.000Z",
    },
  ];
  check(
    "current approval refuses even from a draftable status",
    draftingGuard(approvedJob, currentApproval).ok,
    false,
  );
}

/* ------------------------------------------------------------------ */

console.log(`\n${checks} checks, ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
