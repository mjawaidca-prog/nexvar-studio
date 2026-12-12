#!/usr/bin/env node
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve, isAbsolute } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const renderer = fileURLToPath(new URL("../recorded/render.mjs", import.meta.url));
const safeId = /^[a-z0-9][a-z0-9-]{0,62}$/;
const sha = /^[a-f0-9]{64}$/i;
const read = (f) => JSON.parse(readFileSync(f, "utf8"));
const hash = (s) => createHash("sha256").update(s).digest("hex");
const json = (data) => JSON.stringify(data, null, 2) + "\n";

function args(argv) {
  const a = {};
  while (argv.length) {
    const k = argv.shift();
    if (k === "--check" && !a.check) a.check = true;
    else if (["--batch", "--out", "--only"].includes(k) && !a[k]) {
      const v = argv.shift();
      if (!v || v.startsWith("--")) throw new Error(`Missing value for ${k}.`);
      a[k] = v;
    } else throw new Error(`Unknown or duplicate argument: ${k}.`);
  }
  if (!a["--batch"] || !a.check && !a["--out"] || a.check && a["--out"]) {
    throw new Error("Usage: node pipeline/batch/run.mjs --batch week.json (--check | --out NEW_FOLDER) [--only JOB_ID]");
  }
  return a;
}

function collect(batchFile) {
  const batch = read(batchFile);
  if (batch.version !== 1 || !safeId.test(batch.batchId ?? "") || !Array.isArray(batch.jobs)
    || batch.jobs.length < 1 || batch.jobs.length > 8) {
    throw new Error("Expected a version 1 batch with a safe batchId and 1 to 8 jobs.");
  }
  const used = new Set();
  let long = 0;
  let shorts = 0;
  const jobs = batch.jobs.map((item, i) => {
    if (!item || !safeId.test(item.jobId ?? "") || used.has(item.jobId)
      || typeof item.manifest !== "string" || !item.manifest.trim()) {
      throw new Error(`Job ${i + 1} needs a unique safe jobId and a local manifest path.`);
    }
    used.add(item.jobId);
    const p = resolve(dirname(batchFile), item.manifest);
    const bytes = readFileSync(p);
    const m = JSON.parse(bytes);
    if (m.jobId !== item.jobId || m.productionMode !== "recorded_footage"
      || !Array.isArray(m.exports) || m.exports.length !== 1
      || !["16:9", "9:16"].includes(m.exports[0]?.aspect)
      || typeof m.assetsRoot !== "string" || !isAbsolute(m.assetsRoot)
      || typeof m.graphics?.kitDir !== "string" || !isAbsolute(m.graphics.kitDir)
      || !sha.test(m.approvedScriptHash ?? "")
      || !Array.isArray(m.segments) || m.segments.length === 0
      || m.segments.some((s) => !s || !sha.test(s.narrationSha256 ?? ""))) {
      throw new Error(`${item.jobId}: expected matching recorded job, one export, absolute asset/kit paths and hashed narration for every scene.`);
    }
    const { aspect } = m.exports[0];
    if (aspect === "16:9") long++;
    else shorts++;
    return { jobId: item.jobId, manifest: p, manifestHash: hash(bytes), scriptHash: m.approvedScriptHash.toLowerCase(), aspect };
  });
  if (long > 1 || shorts > 7) throw new Error("A batch supports at most one lesson and seven shorts.");
  return { batchId: batch.batchId, jobs };
}

function invoke(job, dir, check) {
  const info = { jobId: job.jobId, aspect: job.aspect, manifestHash: job.manifestHash, scriptHash: job.scriptHash };
  try {
    if (hash(readFileSync(job.manifest)) !== job.manifestHash) return { ...info, status: "manifest_changed" };
    const result = spawnSync(process.execPath,
      [renderer, "--manifest", job.manifest, "--out", dir, ...(check ? ["--check"] : [])],
      { stdio: ["ignore", "ignore", "inherit"] });
    if (result.error) return { ...info, status: "worker_failed", reason: result.error.message };
    const report = read(join(dir, "report.json"));
    if (result.status !== 0) return { ...info, status: report.status, exitCode: result.status,
      details: report.missing ?? report.reason ?? report.error ?? report.totalS ?? null };
    if (check && report.status === "preflight_passed")
      return { ...info, status: "preflight_passed", exports: report.plannedExports };
    if (!check && report.status === "done") {
      const packageBytes = readFileSync(join(dir, "package.json"));
      if (JSON.parse(packageBytes).exports?.length === 1) {
        return { ...info, status: "ready_for_package_review", package: `${job.jobId}/package.json`,
          packageSha256: hash(packageBytes), exports: report.exports };
      }
    }
    return { ...info, status: "unexpected_worker_result" };
  } catch (e) {
    return { ...info, status: "worker_failed", reason: e.message };
  }
}

function main() {
  const a = args(process.argv.slice(2));
  const batch = collect(resolve(a["--batch"]));
  const jobs = a["--only"] ? batch.jobs.filter((j) => j.jobId === a["--only"]) : batch.jobs;
  if (!jobs.length) throw new Error("The requested job is not in this batch.");
  const scratch = mkdtempSync(join(tmpdir(), "nexvar-batch-"));
  let checks;
  try { checks = jobs.map((j) => invoke(j, join(scratch, j.jobId), true)); }
  finally { rmSync(scratch, { recursive: true, force: true }); }
  const blocked = checks.some((j) => j.status !== "preflight_passed");
  if (a.check || blocked) {
    process.stdout.write(json({ batchId: batch.batchId, status: blocked ? "preflight_blocked" : "preflight_passed", jobs: checks }));
    return blocked ? 2 : 0;
  }
  const runDir = resolve(a["--out"]);
  // The parent must exist; exclusive mkdir keeps each run's evidence intact.
  mkdirSync(runDir);
  const results = [];
  for (const j of jobs) {
    results.push(invoke(j, join(runDir, j.jobId), false));
    writeFileSync(join(runDir, "batch-report.json"), json({ batchId: batch.batchId, status: "running", jobs: results }));
  }
  const failed = results.some((j) => j.status !== "ready_for_package_review");
  const report = { batchId: batch.batchId, status: failed ? "needs_attention" : "ready_for_package_review", jobs: results };
  writeFileSync(join(runDir, "batch-report.json"), json(report));
  process.stdout.write(json(report));
  return failed ? 3 : 0;
}

try { process.exitCode = main(); }
catch (e) { console.error(e.message); process.exitCode = 1; }
