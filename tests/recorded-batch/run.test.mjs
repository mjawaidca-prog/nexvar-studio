import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { register } from "node:module";
import { loadCandidate, stagingUrl, submitRender } from "../../scripts/submit-render-review.mjs";
register("../package-preview/loader.mjs", import.meta.url);
const { buildReleaseManifest } = await import("../../lib/release-manifest.ts");
const { buildPackageEvidence } = await import("../../lib/package-evidence.ts");
const submitCli = fileURLToPath(new URL("../../scripts/submit-render-review.mjs", import.meta.url));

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
    title: "Fictional pilot", package: { description: "A test package." }, segments: [{ id: "S1", narration: "demo.wav",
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
  const receiptPath = join(dir, "render", "batch-report.json");
  const checked = spawnSync(process.execPath, [submitCli, "--receipt", receiptPath, "--job", "short"],
    { env: { PATH: process.env.PATH }, encoding: "utf8" });
  assert.equal(checked.status, 0, checked.stderr);
  const check = JSON.parse(checked.stdout);
  assert.equal(check.status, "local_check_passed");
  assert.equal(check.wroteToStudio, false);

  const candidate = await loadCandidate(receiptPath, "short");
  const initial = { id: "db-short", revision: 4, status: "script_approved",
    production_mode: "recorded_footage", script_text: script, package: null, updated_at: "2026-12-12T16:00:00Z" };
  function adapter(job, { approved = true, race = false, uploadFail = false } = {}) {
    const observations = { patches: [], reads: 0, uploads: [], predicates: [] };
    const client = {
      from(table) {
        assert.equal(table, "jobs");
        return {
          select() { observations.reads++; return { eq: () => ({ maybeSingle: async () => ({ data: job }) }) }; },
          update(patch) {
            observations.patches.push(patch);
            const builder = {
              eq(key, val) { observations.predicates.push([key, val]); return builder; },
              is(key, val) { observations.predicates.push([key, val]); return builder; },
              select() { return { maybeSingle: async () => ({ data: race ? null : { id: job.id } }) }; },
            };
            return builder;
          },
        };
      },
      rpc: async (fn, parameters) => {
        assert.equal(fn, "approval_is_current");
        assert.deepEqual(parameters, { p_job_id: job.id, p_stage: "script" });
        return { data: approved };
      },
      storage: { from(bucket) {
        assert.equal(bucket, "package-previews");
        return { async upload(path, bytes) {
          observations.uploads.push([path, hash(bytes)]);
          return { error: uploadFail ? { message: "fixture write refusal" } : null };
        } };
      } },
    };
    return { client, observations };
  }
  const first = adapter(initial);
  const saved = await submitRender(first.client, candidate);
  assert.equal(saved.status, "submitted_for_package_review");
  const [write] = first.observations.patches;
  assert.equal(write.status, "package_review");
  assert.equal(write.revision, 5);
  assert.equal(write.package.preview.exportSha256, pkg.exports[0].sha256);
  assert.deepEqual(first.observations.uploads, [[write.package.preview.path, pkg.exports[0].sha256]]);
  assert.deepEqual(Object.fromEntries(first.observations.predicates),
    { id: "db-short", revision: 4, status: "script_approved", production_mode: "recorded_footage",
      updated_at: initial.updated_at, script_text: script, package: null });
  assert.deepEqual(buildReleaseManifest({ id: "short", scriptText: script }, write.package, write.package).files
    .map((file) => file.role), ["captions", "cover", "qc_report", "video"]);
  assert.equal(buildPackageEvidence(write.package, write.package, null).previewPath, write.package.preview.path);
  const wrongPreview = { ...write.package, preview: { ...write.package.preview, exportName: "other.mp4" } };
  assert.equal(buildPackageEvidence(write.package, wrongPreview, null).previewPath, null);

  const duplicate = adapter({ ...initial, status: "package_review", package: write.package });
  assert.equal((await submitRender(duplicate.client, candidate)).status, "already_in_package_review");
  assert.equal(duplicate.observations.uploads.length, 0);
  const posted = adapter({ ...initial, status: "posted", package: write.package });
  await assert.rejects(() => submitRender(posted.client, candidate), /only accepts a first package/);
  assert.equal(posted.observations.uploads.length, 0);
  const stale = adapter({ ...initial, script_text: "A revised script." });
  await assert.rejects(() => submitRender(stale.client, candidate), /script changed/);
  const revoked = adapter(initial, { approved: false });
  await assert.rejects(() => submitRender(revoked.client, candidate), /No verifiable current Tap 1/);
  assert.equal(revoked.observations.uploads.length, 0);
  const conflict = adapter(initial, { race: true });
  await assert.rejects(() => submitRender(conflict.client, candidate), /Job changed during upload/);
  const refused = adapter(initial, { uploadFail: true });
  await assert.rejects(() => submitRender(refused.client, candidate), /preview upload failed/);
  assert.equal(refused.observations.patches.length, 0);
  assert.throws(() => stagingUrl("https://fjihuucawmqyosxrxvee.supabase.co"), /live project is refused/);

  const captionsPath = join(dir, "render", "short", "primary.srt");
  const captionBytes = readFileSync(captionsPath);
  writeFileSync(captionsPath, "different captions");
  await assert.rejects(() => loadCandidate(receiptPath, "short"), /Mismatched render artifact/);
  writeFileSync(captionsPath, captionBytes);

  const noOverwrite = run("--out", join(dir, "render"), "--only", "short");
  assert.equal(noOverwrite.status, 1);
  console.log("Batch preflight, approval hash, motion validation, actual MP4/SRT/QC, submission guards, and no-overwrite checks passed.");
} finally { rmSync(dir, { recursive: true, force: true }); }
