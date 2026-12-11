import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../../pipeline/batch/run.mjs", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "nexvar-test-"));
const hash = (s) => createHash("sha256").update(s).digest("hex");
const put = (name, data) => writeFileSync(join(dir, name), JSON.stringify(data));
const read = (name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const batch = (...ids) => put("batch.json", { version: 1, batchId: "pilot", jobs: ids.map((id) => ({ jobId: id, manifest: `${id}.json` })) });
const run = (...extra) => spawnSync(process.execPath, [cli, "--batch", join(dir, "batch.json"), ...extra], { encoding: "utf8" });
function ff(...args) {
  const r = spawnSync("ffmpeg", ["-nostdin", "-v", "error", "-y", ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
}
try {
  mkdirSync(join(dir, "kit"));
  writeFileSync(join(dir, "kit", "render.sh"), `#!/bin/bash
set -eu
touch "${dir}/kit-called"
if [[ "$1" == short-cover ]]; then size=1080x1920; else size=1920x1080; fi
ffmpeg -nostdin -y -v error -f lavfi -i "color=c=navy:s=$size:r=30" -t 2 -c:v libx264 -threads 2 -preset ultrafast -pix_fmt yuv420p "$3"
`);
  ff("-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000", "-t", "9", join(dir, "demo.wav"));
  ff("-f", "lavfi", "-i", "testsrc2=size=240x426:rate=30", "-t", "11", "-c:v", "libx264",
    "-threads", "2", "-pix_fmt", "yuv420p", join(dir, "motion.mp4"));
  const script = "S1 · SAMPLE\nA fictional preview for the local render test.";
  const mk = (jobId, aspect) => ({
    jobId, productionMode: "recorded_footage", assetsRoot: dir, scriptText: script, approvedScriptHash: hash(script),
    title: "Fictional pilot", segments: [{ id: "S1", narration: "demo.wav",
      narrationSha256: hash(readFileSync(join(dir, "demo.wav"))),
      motion: { file: "motion.mp4", sha256: hash(readFileSync(join(dir, "motion.mp4"))), startS: 0.25 } }],
    graphics: { kitDir: join(dir, "kit") }, exports: [{ name: "primary", aspect }],
  });
  const long = mk("lesson", "16:9"), short = mk("short", "9:16");
  put("lesson.json", long); put("short.json", short); batch("lesson", "short");
  const dry = run("--check");
  assert.equal(dry.status, 0, dry.stderr || dry.stdout);
  assert.equal(JSON.parse(dry.stdout).jobs.length, 2);
  assert.equal(existsSync(join(dir, "kit-called")), false);
  assert.equal(JSON.parse(dry.stdout).jobs[1].exports[0].durationS, 10.5);
  const altered = { ...short, approvedScriptHash: "0".repeat(64) };
  put("short.json", altered);
  const denied = run("--out", join(dir, "must-not-exist"));
  assert.equal(denied.status, 2, denied.stdout);
  assert.equal(JSON.parse(denied.stdout).jobs[1].status, "blocked_script_hash");
  assert.equal(existsSync(join(dir, "must-not-exist")), false);
  const wrongHash = structuredClone(short); wrongHash.segments[0].motion.sha256 = "0".repeat(64);
  put("short.json", wrongHash);
  assert.equal(JSON.parse(run("--check").stdout).jobs[1].details[0].reason, "motion_sha256_mismatch");
  const tooShort = structuredClone(short); tooShort.segments[0].motion.startS = 3.0;
  put("short.json", tooShort);
  assert.equal(JSON.parse(run("--check").stdout).jobs[1].details, "motion_does_not_cover_narration");
  const unknownScene = structuredClone(short); unknownScene.exports[0].segmentIds = ["S2"];
  put("short.json", unknownScene);
  assert.equal(JSON.parse(run("--check").stdout).jobs[1].status, "blocked_invalid_timeline");
  put("short.json", short);
  const done = run("--out", join(dir, "render"), "--only", "short");
  assert.equal(done.status, 0, done.stderr || done.stdout + JSON.stringify(read("render/short/qc-primary.json")));
  const pkg = read("render/short/package.json");
  const report = read("render/batch-report.json");
  assert.equal(report.status, "ready_for_package_review");
  assert.equal(pkg.creditCost, 0);
  assert.equal(pkg.exports[0].qc.pass, true);
  assert.equal(pkg.exports[0].sha256, hash(readFileSync(join(dir, "render/short/primary.mp4"))));
  assert.match(readFileSync(join(dir, "render/short/primary.srt"), "utf8"), /A fictional preview/);
  const noOverwrite = run("--out", join(dir, "render"), "--only", "short");
  assert.equal(noOverwrite.status, 1);
  console.log("Batch preflight, approval hash, motion validation, actual MP4/SRT/QC, and no-overwrite checks passed.");
} finally { rmSync(dir, { recursive: true, force: true }); }
