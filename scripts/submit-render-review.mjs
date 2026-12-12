#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createReadStream, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { PREVIEW_BUCKET, PREVIEW_MAX_BYTES, decidePreviewKind } from "../lib/preview.ts";
import { reviewObjectPath, saveAgainstSnapshot, serviceFetch, sha256 } from "./review-handoff.mjs";

const safeId = /^[a-z0-9][a-z0-9-]{0,62}$/;
const digest = /^[a-f0-9]{64}$/;
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const required = (condition, message) => { if (!condition) throw new Error(message); };
const hashFile = async (path) => {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
};

function localArtifact(root, file) {
  const path = realpathSync(join(root, file));
  const rel = relative(root, path);
  required(rel && !rel.startsWith("..") && statSync(path).isFile(), `Not a local render artifact: ${file}`);
  return path;
}

/** Trust the designated operator's render folder, not a job's browser inputs. */
export async function loadCandidate(receiptPath, jobId) {
  required(safeId.test(jobId ?? ""), "Use a valid --job slug.");
  const receipt = json(receiptPath);
  const rows = Array.isArray(receipt.jobs) ? receipt.jobs.filter((job) => job?.jobId === jobId) : [];
  const row = rows[0];
  required(rows.length === 1 && row.status === "ready_for_package_review"
    && row.package === `${jobId}/package.json` && ["16:9", "9:16"].includes(row.aspect)
    && [row.scriptHash, row.manifestHash, row.packageSha256].every((value) => digest.test(value ?? "")),
  "No completed, hash-bound render for this job. Re-render using this draft's batch runner.");
  const root = realpathSync(dirname(receiptPath));
  const pkgPath = localArtifact(root, row.package);
  const bytes = readFileSync(pkgPath);
  required(sha256(bytes) === row.packageSha256, "Render package changed after the batch completed.");
  const pkg = JSON.parse(bytes);
  required(Array.isArray(pkg.exports) && pkg.exports.length === 1 && pkg.creditCost === 0
    && pkg.captionsStatus === "ready" && pkg.ledgerEntry?.creditsDelta === 0
    && pkg.ledgerEntry?.productionMode === "recorded_footage", "Not a completed zero-provider render with captions.");
  for (const key of ["title", "description", "durationLabel", "creditBreakdown", "coverCard"]) {
    required(typeof pkg[key] === "string" && pkg[key].trim(), `Package needs a nonempty ${key}.`);
  }
  const video = pkg.exports[0];
  required(typeof video?.name === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(video.name)
    && video.file === `${video.name}.mp4` && video.qc?.pass === true
    && Number.isFinite(video.durationS) && video.durationS > 0
    && row.exports?.length === 1 && row.exports[0]?.sha256 === video.sha256
    && row.exports[0]?.file === video.file, "Render has no passing video export matching its receipt.");
  const definitions = [
    [video, video.file],
    [pkg.captionsFile, `${video.name}.srt`],
    [pkg.qcReport, `qc-${video.name}.json`],
    [pkg.coverFile, `graphics/${row.aspect === "9:16" ? "short-cover" : "intro-card"}.mp4`],
  ];
  const files = [];
  for (const [entry, expected] of definitions) {
    required(entry?.file === expected && digest.test(entry.sha256 ?? ""), `Missing evidence for ${expected}.`);
    const path = localArtifact(root, `${jobId}/${expected}`);
    required(statSync(path).size > 0 && await hashFile(path) === entry.sha256, `Mismatched render artifact: ${expected}.`);
    files.push(path);
  }
  const qc = json(files[2]);
  required(qc.pass === true && qc.file === video.file && qc.durationS === video.durationS
    && Object.keys(qc.gates ?? {}).length > 0 && Object.values(qc.gates).every((gate) => gate === true)
    && qc.streams?.video?.width === (row.aspect === "9:16" ? 1080 : 1920)
    && qc.streams?.video?.height === (row.aspect === "9:16" ? 1920 : 1080),
  "The QC report does not match the export.");
  // Restrict the write to known metadata; do not import URLs, paths to the
  // execution machine, approvals, ledger entries, or arbitrary extras.
  const packageData = {
    title: pkg.title, description: pkg.description, captionsStatus: "ready",
    durationLabel: pkg.durationLabel, creditCost: 0, creditBreakdown: pkg.creditBreakdown, coverCard: pkg.coverCard,
    exports: [
      { name: video.file, file: video.file, sha256: video.sha256, durationS: video.durationS, qc: {
        pass: true, integratedLufs: qc.loudness?.integratedLUFS, truePeakDb: qc.loudness?.truePeakDb,
      } },
      { name: pkg.captionsFile.file, file: pkg.captionsFile.file, sha256: pkg.captionsFile.sha256 },
    ],
    qcReport: { name: pkg.qcReport.file, sha256: pkg.qcReport.sha256, pass: true },
    coverFile: { name: pkg.coverFile.file, sha256: pkg.coverFile.sha256 },
    renderSubmission: { packageSha256: row.packageSha256, scriptHash: row.scriptHash, manifestHash: row.manifestHash },
  };
  return { row, video, videoPath: files[0], packageData };
}

async function makePreview(candidate) {
  const { videoPath, video } = candidate;
  const probe = JSON.parse(execFileSync("ffprobe", [
    "-v", "error", "-show_format", "-show_streams", "-of", "json", videoPath,
  ], { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }));
  const videoStream = probe.streams?.find((s) => s.codec_type === "video");
  required(videoStream?.codec_name === "h264" && probe.streams?.some((s) => s.codec_type === "audio" && s.codec_name === "aac"),
    "Expected a playable H.264/AAC render.");
  const kind = decidePreviewKind({
    formatName: String(probe.format?.format_name ?? ""), videoCodec: "h264",
    audioCodec: "aac", sizeBytes: statSync(videoPath).size,
  });
  if (kind === "original") {
    const bytes = readFileSync(videoPath);
    required(sha256(bytes) === video.sha256, "Video changed after validation.");
    return { bytes, kind };
  }
  const tmp = mkdtempSync(join(tmpdir(), "nexvar-review-"));
  try {
    const file = join(tmp, "preview.mp4");
    required(await hashFile(videoPath) === video.sha256, "Video changed before preview conversion.");
    execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-i", videoPath,
      "-vf", "scale=w=1280:h=1280:force_original_aspect_ratio=decrease:force_divisible_by=2",
      "-c:v", "libx264", "-crf", "25", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k",
      "-movflags", "+faststart", file], { stdio: "ignore" });
    required(await hashFile(videoPath) === video.sha256, "Video changed during preview conversion.");
    required(statSync(file).size <= PREVIEW_MAX_BYTES, "Viewing copy exceeds the existing private storage limit.");
    return { bytes: readFileSync(file), kind };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

export async function submitRender(client, candidate) {
  const { row, video, packageData } = candidate;
  const { data: job, error } = await client.from("jobs")
    .select("id, revision, status, production_mode, script_text, package, updated_at")
    .eq("slug", row.jobId).maybeSingle();
  if (error) throw new Error(`Studio job lookup failed: ${error.message}`);
  required(job && job.production_mode === "recorded_footage", "Job not found or not in recorded mode.");
  required(sha256(job.script_text) === row.scriptHash, "Studio's script changed since this render.");
  const approval = await client.rpc("approval_is_current", { p_job_id: job.id, p_stage: "script" });
  required(!approval.error && approval.data === true, "No verifiable current Tap 1 approval.");
  const prior = job.package?.preview;
  if (job.status === "package_review" && job.package?.renderSubmission?.packageSha256 === row.packageSha256
    && prior?.exportSha256 === video.sha256 && prior?.path === reviewObjectPath(row.jobId, prior.sha256 ?? "")) {
    return { status: "already_in_package_review", jobId: row.jobId, exportSha256: video.sha256 };
  }
  required(["script_approved", "in_production"].includes(job.status) && job.package === null
    && Number.isInteger(job.revision), "Pilot only accepts a first package. Existing packages, revisions and posted jobs are unchanged.");
  const { bytes, kind } = await makePreview(candidate);
  const sha = sha256(bytes);
  const path = reviewObjectPath(row.jobId, sha);
  // Retries write identical bytes at this digest-keyed path, never a newer
  // revision's object. Storage and database are separate: a conflict can
  // leave an unlinked private object, but cannot advance the wrong job.
  const upload = await client.storage.from(PREVIEW_BUCKET)
    .upload(path, bytes, { contentType: "video/mp4", upsert: true });
  if (upload.error) throw new Error(`Private preview upload failed: ${upload.error.message}`);
  await saveAgainstSnapshot(client, job, {
    package: { ...packageData, preview: {
      bucket: PREVIEW_BUCKET, path, kind, sha256: sha, bytes: bytes.length, contentType: "video/mp4",
      exportName: video.file, exportFile: video.file, exportSha256: video.sha256, recordedAt: new Date().toISOString(),
    } },
    status: "package_review", status_note: "Recorded render and private preview ready for Tap 2. Not approved.",
    revision: job.revision + 1, updated_at: new Date().toISOString(),
  });
  return { status: "submitted_for_package_review", jobId: row.jobId, exportSha256: video.sha256, previewKind: kind };
}

// Explicit staging gate. No defaults from the production app's config.
export function stagingUrl(value) {
  const url = new URL(value);
  required(url.pathname === "/" && !url.username && !url.password && !url.search && !url.hash,
    "Use the root URL for the pilot Supabase project.");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && url.protocol === "http:";
  const hosted = url.protocol === "https:" && !url.port && /^[a-z0-9]+\.supabase\.co$/.test(url.hostname)
    && url.hostname !== "fjihuucawmqyosxrxvee.supabase.co";
  required(local || hosted, "Use local Supabase or a separate staging project; the Nexvar live project is refused.");
  return url.origin;
}

async function main() {
  const args = {};
  const argv = process.argv.slice(2);
  while (argv.length) {
    const key = argv.shift(), value = argv.shift();
    required(["--receipt", "--job", "--submit-to-staging"].includes(key) && value
      && !value.startsWith("--") && !args[key], "Usage: node scripts/submit-render-review.mjs --receipt batch-report.json --job JOB [--submit-to-staging URL]");
    args[key] = value;
  }
  required(args["--receipt"] && args["--job"], "--receipt and --job are required.");
  const candidate = await loadCandidate(args["--receipt"], args["--job"]);
  if (!args["--submit-to-staging"]) {
    const { kind } = await makePreview(candidate);
    console.log(JSON.stringify({ status: "local_check_passed", jobId: candidate.row.jobId,
      exportSha256: candidate.video.sha256, previewKind: kind, wroteToStudio: false }));
    return;
  }
  const url = stagingUrl(args["--submit-to-staging"]);
  required(process.env.NEXVAR_STAGING_SUPABASE_URL && stagingUrl(process.env.NEXVAR_STAGING_SUPABASE_URL) === url,
    "The explicit staging URL must match NEXVAR_STAGING_SUPABASE_URL.");
  const key = process.env.NEXVAR_STAGING_SERVICE_ROLE_KEY, anon = process.env.NEXVAR_STAGING_ANON_KEY;
  required(key && (!key.startsWith("hsurr:") || anon), "Provide dedicated staging credentials outside the repository.");
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(key.startsWith("hsurr:") ? { global: { fetch: serviceFetch(key, anon) } } : {}),
  });
  console.log(JSON.stringify(await submitRender(client, candidate)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(`Review handoff: ${error.message}`); process.exitCode = 1; });
}
