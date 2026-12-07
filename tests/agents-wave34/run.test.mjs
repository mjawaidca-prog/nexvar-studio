#!/usr/bin/env node
/**
 * Agents Waves 3–4 test runner — plain node, no test framework, no build.
 *
 * Executes the REAL pipeline modules (lib/agents/pipeline/*) via Node's
 * built-in type stripping and the sibling ESM loader. These agents use no
 * LLM, so there is no stub and no network — gates, estimates, plans,
 * verdicts, packs and summaries are pure functions over fixtures:
 *
 *   (a) Production: a script_approved job with a CURRENT Tap 1 gets a
 *       per-segment plan on the locked voice/avatar; estimates match the
 *       measured economics (33 s avatar ≈ 27 credits; 3,901 narration
 *       chars → 3 credits). Missing/void Tap 1 or wrong status → blocked.
 *   (b) Assembly: an in_production job + measured segments → the house
 *       plan shape (intro 2 s, 0.4 s gaps, outro 2 s, order strings,
 *       lower-thirds, totals). Wrong status / existing package / no
 *       segments → blocked.
 *   (c) QA: full green measurements → pass + release; a silence hit →
 *       fail with the defect named; missing measurements → incomplete,
 *       never a pass; no package → blocked.
 *   (d) Publishing: package_approved + current Tap 2 → pack with the
 *       right playlist per kind; a >7-day-old Tap 2 → freshness block;
 *       void Tap 2 → blocked.
 *   (e) Analytics: the real store seed reconciles (pool 800, Ep 7 spent
 *       55 across 3 entries, final balance 663); a doctored balance is
 *       flagged as a reconciliation gap; run-log tallies are exact.
 *
 * Command (from the repo root):
 *
 *     node tests/agents-wave34/run.test.mjs
 *
 * Exit code 0 = all checks pass; 1 = at least one mismatch.
 */

import { register } from "node:module";
register("./loader.mjs", import.meta.url);

const { getStore } = await import("../../lib/store.ts");
const { contentHashForScript, contentHashForPackage } = await import("../../lib/hash.ts");
const {
  planProduction,
  parseScriptSegments,
  estimateAvatarCredits,
  estimateNarrationCredits,
  buildAssemblyPlan,
  evaluatePackage,
  buildPostingPack,
  summarize,
} = await import("../../lib/agents/pipeline/index.ts");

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

const SCRIPT = [
  "S1 · HOOK (avatar, full screen)",
  "Stop filing payroll twice. One run in Nexvar Pay should land in your books by itself — today it does.",
  "S2 · THE SETUP (screen: Payroll page, voiceover)",
  "Open the Payroll page in LedgerPro and connect Nexvar Pay with the API key from Settings.",
  "S3 · CLOSE (avatar, full screen)",
  "That is the whole setup. Next episode, we read the reports it makes possible.",
  "SHOT LIST:",
  "S1 avatar; S2 screen; S3 avatar.",
].join("\n");

function fixtureJob(overrides) {
  return {
    id: "fixture-job",
    channelSlug: "test-channel",
    kind: "training_episode",
    title: "Fixture episode",
    status: "script_approved",
    scriptSummary: "Fixture brief.",
    scriptText: SCRIPT,
    factIds: [],
    packageInfo: null,
    claimedBy: null,
    createdAt: "2026-11-22",
    ...overrides,
  };
}

function approval(jobId, stage, contentHash, decidedAt = "2026-11-24T10:00:00-06:00") {
  return { id: `ap-${stage}`, jobId, stage, contentHash, decision: "approved", decidedBy: "Muhammad Jawaid", decidedAt };
}

const PKG = {
  title: "Fixture Episode — Payroll Sync",
  description: "How a finalized Nexvar Pay run posts its journal into LedgerPro.",
  captionsStatus: "ready",
  durationLabel: "4:06",
  creditCost: 20,
  creditBreakdown: "Hook 6 · Close 5 · Narration 9",
  coverCard: "cover-card.png",
};

const NOW = new Date("2026-11-24T12:00:00-06:00");

/* ------------------------------------------------------------------ */
/* (a) Production                                                      */
/* ------------------------------------------------------------------ */

console.log("(a) Clone/Production — gate, segmentation, estimates:");

check("avatar estimate 33s", estimateAvatarCredits(33), 27);
check("avatar estimate 31s", estimateAvatarCredits(31), 25);
check("narration estimate 3901 chars", estimateNarrationCredits(3901), 3);

{
  const segments = parseScriptSegments(SCRIPT);
  check("segments parsed", segments.map((s) => s.id), ["S1", "S2", "S3"]);
  check("segment kinds", segments.map((s) => s.kind), ["avatar", "narration", "avatar"]);
}

{
  const job = fixtureJob({});
  const outcome = planProduction(job, [approval(job.id, "script", contentHashForScript(job.scriptText))], { startedAt: NOW });
  check("current Tap 1 → ready", outcome.status, "ready");
  check("plan voice locked", outcome.output.voice, "Jawaid Muhammad — Energetic Dec 6");
  check("plan avatar locked", outcome.output.avatar, "Jawaid Muhammad");
  check("plan authMode", outcome.output.authMode, "oauth_plan");
  check("plan segments", outcome.output.segments.map((s) => s.kind), ["avatar", "narration", "avatar"]);
  check("narration segment has no avatar", outcome.output.segments[1].avatar, null);
  checkTrue("total = sum of segments", outcome.output.totalEstimatedCredits === outcome.output.segments.reduce((s, x) => s + x.estimatedCredits, 0));
  check("run agent", outcome.run.agent_id, "clone-production");
  check("run status", outcome.run.status, "succeeded");
  check("run tokens zero (no LLM)", outcome.run.llm_tokens_in + outcome.run.llm_tokens_out, 0);
}
{
  const job = fixtureJob({});
  const outcome = planProduction(job, [], { startedAt: NOW });
  check("no Tap 1 → blocked", outcome.status, "blocked");
  check("no Tap 1 → no output", outcome.output, null);
  checkTrue("reason names the gate", outcome.blockedReason.includes("Tap 1 is missing or void"));
}
{
  const job = fixtureJob({});
  const stale = approval(job.id, "script", contentHashForScript("a different script entirely"));
  const outcome = planProduction(job, [stale], { startedAt: NOW });
  check("void Tap 1 (hash drift) → blocked", outcome.status, "blocked");
}
{
  const job = fixtureJob({ status: "queued" });
  const outcome = planProduction(job, [], { startedAt: NOW });
  check("queued job → blocked", outcome.status, "blocked");
  checkTrue("reason names the status", outcome.blockedReason.includes("script_approved"));
}
{
  const job = fixtureJob({ scriptText: "A script with no segment headers at all." });
  const outcome = planProduction(job, [approval(job.id, "script", contentHashForScript(job.scriptText))], { startedAt: NOW });
  check("unsegmented script → blocked", outcome.status, "blocked");
}

/* ------------------------------------------------------------------ */
/* (b) Assembly                                                        */
/* ------------------------------------------------------------------ */

console.log("(b) Assembly — house plan shape:");

const SEGMENTS = [
  { id: "S1", kind: "avatar", durationS: 10.54, sourceFile: "production/avatar-S1-hook.mp4" },
  { id: "S2", kind: "screens", durationS: 6.68, sourceFile: "production/narration.mp3", label: "New Company dialog still", narrationSlice: "0.00-6.68" },
  { id: "S3", kind: "avatar", durationS: 6.44, sourceFile: "production/avatar-S3-close.mp4" },
];

{
  const job = fixtureJob({ status: "in_production" });
  const outcome = buildAssemblyPlan(job, SEGMENTS, { startedAt: NOW });
  check("in_production → ready", outcome.status, "ready");
  check("order head", outcome.output.assemblyOrder[0], "intro card (kit intro-card-1920x1080.png, 2.0s, silent)");
  check("order tail", outcome.output.assemblyOrder[outcome.output.assemblyOrder.length - 1], "outro card (kit outro-card-1920x1080.png, 2.0s, silent)");
  check("gap lines", outcome.output.assemblyOrder.filter((l) => l === "gap 0.4").length, 2);
  checkTrue("segment line format", outcome.output.assemblyOrder.includes("S2 screens 6.68 (New Company dialog still)"));
  check("total estimate", outcome.output.totalEstimateS, 28.5);
  check("narration slices", outcome.output.narrationSlices, { S2: "0.00-6.68" });
  check("lower-thirds", outcome.output.lowerThirds, [{ segmentId: "S2", label: "New Company dialog still", atS: 12.9 }]);
  checkTrue("loudness line", outcome.output.loudness.includes("-16 LUFS"));
  checkTrue("captions line names .ass + .srt", outcome.output.captions.includes("captions-style.ass") && outcome.output.captions.includes("captions.srt"));
}
{
  const job = fixtureJob({ status: "script_approved" });
  check("not in_production → blocked", buildAssemblyPlan(job, SEGMENTS, { startedAt: NOW }).status, "blocked");
}
{
  const job = fixtureJob({ status: "in_production", packageInfo: PKG });
  check("package already recorded → blocked", buildAssemblyPlan(job, SEGMENTS, { startedAt: NOW }).status, "blocked");
}
{
  const job = fixtureJob({ status: "in_production" });
  check("no segments → blocked", buildAssemblyPlan(job, [], { startedAt: NOW }).status, "blocked");
  check("unmeasured segment → blocked", buildAssemblyPlan(job, [{ id: "S1", kind: "avatar", durationS: 0, sourceFile: "x.mp4" }], { startedAt: NOW }).status, "blocked");
}

/* ------------------------------------------------------------------ */
/* (c) QA                                                              */
/* ------------------------------------------------------------------ */

console.log("(c) QA — verdicts over measured values:");

const GREEN = {
  silenceHits: 0,
  segmentVolumesDb: [-18.2, -19.1, -17.5],
  integratedLufs: -16.1,
  truePeakDbtp: -1.3,
  captionsSrtPresent: true,
  captionsBurnedIn: true,
  transcriptMatchesScript: true,
};

{
  const job = fixtureJob({ status: "in_production", packageInfo: PKG });
  const outcome = evaluatePackage(job, GREEN, { startedAt: NOW });
  check("all green → ready outcome", outcome.status, "ready");
  check("all green → verdict pass", outcome.output.verdict, "pass");
  check("pass releases to package_review", outcome.output.releasesToPackageReview, true);
  check("pass has no defects", outcome.output.defects, []);
  check("long format skips cover-card check", outcome.output.checks.some((c) => c.checkId === "cover-card-first-frame"), false);
}
{
  const job = fixtureJob({ status: "in_production", packageInfo: PKG });
  const outcome = evaluatePackage(job, { ...GREEN, silenceHits: 2 }, { startedAt: NOW });
  check("silence hits → verdict fail", outcome.output.verdict, "fail");
  check("fail does not release", outcome.output.releasesToPackageReview, false);
  checkTrue("defect names the silence map", outcome.output.defects.some((d) => d.includes("Silence map")));
}
{
  const job = fixtureJob({ status: "in_production", packageInfo: PKG });
  const outcome = evaluatePackage(job, { silenceHits: 0 }, { startedAt: NOW });
  check("unmeasured checks → incomplete, never pass", outcome.output.verdict, "incomplete");
  check("incomplete does not release", outcome.output.releasesToPackageReview, false);
}
{
  const job = fixtureJob({ status: "in_production", packageInfo: { ...PKG, captionsStatus: "missing" } });
  const outcome = evaluatePackage(job, GREEN, { startedAt: NOW });
  check("captions not ready → fail", outcome.output.verdict, "fail");
}
{
  const job = fixtureJob({ status: "in_production", packageInfo: PKG, kind: "marketing_short" });
  const outcome = evaluatePackage(job, { ...GREEN, coverCardFirstFrame: false }, { startedAt: NOW });
  check("short without cover card first frame → fail", outcome.output.verdict, "fail");
  const okOutcome = evaluatePackage(job, { ...GREEN, coverCardFirstFrame: true }, { startedAt: NOW });
  check("short with cover card → pass", okOutcome.output.verdict, "pass");
}
{
  const job = fixtureJob({ status: "in_production", packageInfo: null });
  check("no package → blocked", evaluatePackage(job, GREEN, { startedAt: NOW }).status, "blocked");
}

/* ------------------------------------------------------------------ */
/* (d) Publishing                                                      */
/* ------------------------------------------------------------------ */

console.log("(d) Publishing — pack building + freshness gate:");

{
  const job = fixtureJob({ status: "package_approved", packageInfo: PKG });
  const outcome = buildPostingPack(
    job,
    [approval(job.id, "script", contentHashForScript(job.scriptText)), approval(job.id, "package", contentHashForPackage(PKG))],
    { startedAt: NOW },
  );
  check("current Tap 2 → ready", outcome.status, "ready");
  check("training playlist", outcome.output.playlist, "Product Training");
  check("training route = Desk", outcome.output.postingRoute, "social_media_desk");
  check("pack title from package", outcome.output.title, PKG.title);
  check("freshness inside window", outcome.output.freshness.recheckRequired, false);
  checkTrue("pack notes say it never posts", outcome.output.notes.some((n) => n.includes("never posts")));
}
{
  const job = fixtureJob({ status: "package_approved", packageInfo: PKG, kind: "promo" });
  const outcome = buildPostingPack(
    job,
    [approval(job.id, "script", contentHashForScript(job.scriptText)), approval(job.id, "package", contentHashForPackage(PKG))],
    { startedAt: NOW },
  );
  check("promo playlist", outcome.output.playlist, "Nexvar Lab Updates");
  check("promo route = ready-to-post pack", outcome.output.postingRoute, "ready_to_post_pack");
}
{
  // Arena (Dec 7, 2026): a current Tap 2 must NOT rescue a void Tap 1.
  const job = fixtureJob({ status: "package_approved", packageInfo: PKG });
  const outcome = buildPostingPack(job, [approval(job.id, "package", contentHashForPackage(PKG))], { startedAt: NOW });
  check("current Tap 2 + no Tap 1 → blocked", outcome.status, "blocked");
  checkTrue("reason names Tap 1", outcome.blockedReason.includes("Tap 1 is missing or void"));
}
{
  const job = fixtureJob({ status: "package_approved", packageInfo: PKG });
  const old = approval(job.id, "package", contentHashForPackage(PKG), "2026-11-01T10:00:00-06:00");
  const outcome = buildPostingPack(
    job,
    [approval(job.id, "script", contentHashForScript(job.scriptText)), old],
    { startedAt: NOW },
  );
  check("Tap 2 aged 23 days → freshness block", outcome.status, "blocked");
  checkTrue("reason names the freshness rule", outcome.blockedReason.includes("Freshness recheck"));
}
{
  const job = fixtureJob({ status: "package_approved", packageInfo: PKG });
  const outcome = buildPostingPack(job, [], { startedAt: NOW });
  check("no Tap 2 → blocked", outcome.status, "blocked");
}
{
  const job = fixtureJob({ status: "package_review", packageInfo: PKG });
  const outcome = buildPostingPack(job, [approval(job.id, "package", contentHashForPackage(PKG))], { startedAt: NOW });
  check("still at Tap 2 (package_review) → blocked", outcome.status, "blocked");
}

/* ------------------------------------------------------------------ */
/* (e) Analytics                                                       */
/* ------------------------------------------------------------------ */

console.log("(e) Analytics — ledger + run-log summary over the real seed:");

{
  const store = getStore();
  const outcome = summarize(store.jobs, store.creditEntries, store.agentRuns, store.period, { startedAt: NOW });
  check("summary ready", outcome.status, "ready");
  check("run is job-less", outcome.run.job_id, null);
  check("seed spend reconciles to zero gap", outcome.output.totals.reconciliationDiscrepancy, 0);
  check("seed current balance", outcome.output.totals.currentBalance, 663);
  const ep7 = outcome.output.perJob.find((j) => j.jobId === "ep7-intercompany");
  check("Ep 7 measured spend (27+25+3)", ep7.creditsSpent, 55);
  check("Ep 7 ledger entries", ep7.ledgerEntries, 3);
  checkTrue("reconcile note present", outcome.output.notes.some((n) => n.includes("Ledger reconciles")));
}
{
  const store = getStore();
  const doctored = store.creditEntries.map((e, i) => (i === store.creditEntries.length - 1 ? { ...e, balanceAfter: e.balanceAfter - 9 } : e));
  const outcome = summarize(store.jobs, doctored, store.agentRuns, store.period, { startedAt: NOW });
  check("doctored balance → gap of 9", outcome.output.totals.reconciliationDiscrepancy, 9);
  checkTrue("gap is flagged loudly", outcome.output.notes.some((n) => n.includes("LEDGER DOES NOT RECONCILE")));
}
{
  const runs = [
    { agent_id: "lesson", job_id: "j1", status: "succeeded", summary: "", llm_tokens_in: 100, llm_tokens_out: 40, started_at: NOW.toISOString(), finished_at: NOW.toISOString() },
    { agent_id: "lesson", job_id: "j2", status: "blocked", summary: "", llm_tokens_in: 0, llm_tokens_out: 0, started_at: NOW.toISOString(), finished_at: NOW.toISOString() },
    { agent_id: "qa", job_id: "j1", status: "succeeded", summary: "", llm_tokens_in: 0, llm_tokens_out: 0, started_at: NOW.toISOString(), finished_at: NOW.toISOString() },
  ];
  const outcome = summarize([], [], runs, getStore().period, { startedAt: NOW });
  const lesson = outcome.output.perAgent.find((a) => a.agentId === "lesson");
  check("per-agent runs", lesson.runs, 2);
  check("per-agent blocked", lesson.blocked, 1);
  check("per-agent tokens", lesson.llmTokensIn + lesson.llmTokensOut, 140);
  check("empty ledger → balance null", outcome.output.totals.currentBalance, null);
}

/* ------------------------------------------------------------------ */

console.log(`\n${checks} checks, ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
