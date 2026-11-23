#!/usr/bin/env node
/**
 * Agents-routing test runner — plain node, no test framework, no build.
 *
 * Executes the REAL lib/agents/routing.ts (and registry.ts, hash.ts,
 * store.ts) via Node's built-in type stripping (Node >= 23.6 / 24) and
 * checks deterministic Brain routing (STAGE3-AGENTS-DESIGN.md §6, Wave 1):
 *
 *   1. Every seeded job in lib/store.ts routes where the design says:
 *        posted          → no agent, no work
 *        script_review   → Muhammad (Tap 1), never an agent
 *        queued          → Research & Facts first
 *   2. Synthetic jobs prove the gated routes:
 *        script_approved + current Tap 1  → clone-production
 *        script_approved + void/no Tap 1  → brain (Production refuses)
 *        package_approved + current Tap 2 → publishing
 *        package_approved + void Tap 2    → brain (Publishing refuses)
 *        changes_requested                → the kind's script specialist
 *        in_production (no package)       → assembly
 *        in_production (package exists)   → qa
 *        package_review                   → Muhammad (Tap 2), never an agent
 *   3. Every routed agent exists in the registry, and the two credit/posting
 *      gates carry the registry gates the design promises
 *      (clone-production = requires_tap1, publishing = requires_tap2).
 *
 * Command (from the repo root):
 *
 *     node tests/agents-routing/run.test.mjs
 *
 * Exit code 0 = all checks pass; 1 = at least one mismatch.
 */

// The Studio tree's TS files use extensionless relative imports (resolved by
// Next.js/tsc, not by Node's ESM loader), so register the sibling loader
// first, then dynamic-import the real modules.
import { register } from "node:module";
register("./loader.mjs", import.meta.url);

const { getStore } = await import("../../lib/store.ts");
const { routeJob, scriptSpecialistFor } = await import("../../lib/agents/routing.ts");
const { getAgent } = await import("../../lib/agents/registry.ts");
const { contentHashForPackage, contentHashForScript } = await import("../../lib/hash.ts");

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

function route(job, approvals = []) {
  const d = routeJob(job, approvals);
  // Registry consistency: any routed agent must exist in the registry.
  if (d.agent !== null) getAgent(d.agent);
  return d;
}

/* ------------------------------------------------------------------ */
/* 1. Seeded jobs (lib/store.ts)                                       */
/* ------------------------------------------------------------------ */

console.log("Seeded jobs — routing per STAGE3-AGENTS-DESIGN.md §6:");

const store = getStore();
const expectedSeedRoutes = {
  "ep7-intercompany": { agent: null, waitingOn: null }, // posted → no work
  "ep1-getting-started": { agent: null, waitingOn: "muhammad" }, // Tap 1
  "ep-loans-no-spreadsheet": { agent: null, waitingOn: "muhammad" }, // Tap 1
  "ep8-payroll-sync": { agent: "research-facts", waitingOn: null }, // research first
};

check("seeded job count", store.jobs.length, Object.keys(expectedSeedRoutes).length);

for (const job of store.jobs) {
  const d = route(job, store.approvals);
  const expected = expectedSeedRoutes[job.id];
  console.log(
    `  ${job.id} [${job.kind}/${job.status}] → agent=${d.agent ?? "—"} waitingOn=${d.waitingOn ?? "—"} :: ${d.reason}`,
  );
  check(`${job.id} agent`, d.agent, expected.agent);
  check(`${job.id} waitingOn`, d.waitingOn, expected.waitingOn);
}

/* ------------------------------------------------------------------ */
/* 2. Synthetic gated routes                                           */
/* ------------------------------------------------------------------ */

console.log("Synthetic jobs — gated routes:");

const baseJob = {
  id: "synthetic",
  channelSlug: "ledgerpro-training",
  kind: "training_episode",
  title: "Synthetic routing probe",
  scriptSummary: "",
  scriptText: "Hook. Body. Close.",
  factIds: ["fact-prairie-peak"],
  packageInfo: null,
  claimedBy: null,
  createdAt: "2026-11-22",
};

const pkg = {
  title: "Synthetic package",
  description: "Probe package.",
  captionsStatus: "ready",
  durationLabel: "1:00",
  creditCost: 10,
  creditBreakdown: "Probe 10",
  coverCard: "cover-card.png",
};

function approval(jobId, stage, hash, decision = "approved") {
  return {
    id: `appr-${jobId}-${stage}`,
    jobId,
    stage,
    contentHash: hash,
    decision,
    decidedBy: "Muhammad Jawaid",
    decidedAt: "2026-11-22T00:00:00-06:00",
  };
}

// script_approved + current Tap 1 → clone-production
{
  const job = { ...baseJob, status: "script_approved" };
  const d = route(job, [approval(job.id, "script", contentHashForScript(job.scriptText))]);
  check("script_approved + current Tap 1 → clone-production", d.agent, "clone-production");
}
// script_approved + void Tap 1 (stale hash) → brain, never production
{
  const job = { ...baseJob, status: "script_approved" };
  const d = route(job, [approval(job.id, "script", "stale-hash-from-before-an-edit")]);
  check("script_approved + void Tap 1 → brain", d.agent, "brain");
}
// script_approved + no approval row at all → brain
{
  const job = { ...baseJob, status: "script_approved" };
  check("script_approved + no Tap 1 → brain", route(job, []).agent, "brain");
}
// package_approved + current Tap 2 → publishing
{
  const job = { ...baseJob, status: "package_approved", packageInfo: pkg };
  const d = route(job, [approval(job.id, "package", contentHashForPackage(pkg))]);
  check("package_approved + current Tap 2 → publishing", d.agent, "publishing");
}
// package_approved + void Tap 2 → brain, never publishing
{
  const job = { ...baseJob, status: "package_approved", packageInfo: pkg };
  const d = route(job, [approval(job.id, "package", "stale-hash")]);
  check("package_approved + void Tap 2 → brain", d.agent, "brain");
}
// changes_requested → the kind's script specialist
{
  const ep = { ...baseJob, status: "changes_requested", kind: "training_episode" };
  check("changes_requested training_episode → lesson", route(ep).agent, "lesson");
  const short = { ...baseJob, status: "changes_requested", kind: "marketing_short" };
  check("changes_requested marketing_short → shorts", route(short).agent, "shorts");
  check("scriptSpecialistFor(lesson kind)", scriptSpecialistFor({ ...baseJob, kind: "lesson" }), "lesson");
}
// in_production: no package → assembly; package exists → qa
{
  const noPkg = { ...baseJob, status: "in_production", packageInfo: null };
  check("in_production, no package → assembly", route(noPkg).agent, "assembly");
  const withPkg = { ...baseJob, status: "in_production", packageInfo: pkg };
  check("in_production, package exists → qa", route(withPkg).agent, "qa");
}
// package_review → Muhammad, never an agent
{
  const job = { ...baseJob, status: "package_review", packageInfo: pkg };
  const d = route(job);
  check("package_review agent", d.agent, null);
  check("package_review waitingOn", d.waitingOn, "muhammad");
}

/* ------------------------------------------------------------------ */
/* 3. Registry gates behind the routes                                 */
/* ------------------------------------------------------------------ */

console.log("Registry gates:");
check("clone-production gate", getAgent("clone-production").approvalGate, "requires_tap1");
check("publishing gate", getAgent("publishing").approvalGate, "requires_tap2");
check("qa gate", getAgent("qa").approvalGate, "guards_tap2");
check("research-facts gate", getAgent("research-facts").approvalGate, "feeds_tap1");
check("brain gate", getAgent("brain").approvalGate, "none");

/* ------------------------------------------------------------------ */

console.log(`\n${checks} checks, ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
