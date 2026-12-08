#!/usr/bin/env node
/**
 * Package preview upload — the execution-plane step that gives Tap 2 a
 * real video player (migration 0010, Dec 7, 2026).
 *
 * Run this when submitting a package (alongside recording the export
 * hashes the release manifest binds): it uploads the finished video to
 * the PRIVATE `package-previews` Storage bucket and records the object
 * PATH in the package jsonb extras under the `preview` key. The package
 * page server exchanges the path for a short-lived signed URL at render
 * time, for the owner's session only.
 *
 * Safety rules (all enforced, all refusals are loud):
 *   - The source file MUST hash-match the recorded export it claims to
 *     preview. A mismatch means the wrong file — refuse, never upload.
 *   - A web-playable MP4 (H.264/AAC, within the 50 MiB bucket cap) is
 *     uploaded as-is and recorded kind "original" — its hash IS the
 *     export hash in the manifest.
 *   - Anything else is compressed to a 720p H.264/AAC viewing copy and
 *     recorded kind "viewing_copy" — the UI labels it as a viewing copy
 *     and the manifest keeps covering the real export.
 *   - The canonical package hash and the release-manifest hash are
 *     computed before and after recording and MUST be identical — the
 *     `preview` extras key is outside both. A move aborts the report
 *     (the record write is the last step; a hash move would mean the
 *     design assumption broke, and the operator must hear about it).
 *   - Nothing here touches approvals, job status, or the 7 hashed
 *     PackageInfo fields. The only write is jobs.package || preview.
 *
 * Env (server-side only, never commit values):
 *   NEXT_PUBLIC_SUPABASE_URL   the Studio project URL
 *   SUPABASE_SERVICE_ROLE_KEY  service-role key (bypasses RLS by design;
 *                              storage writes exist only through it)
 *   NEXT_PUBLIC_SUPABASE_ANON_KEY  the project's public anon key. Only
 *                              used when the service key arrives as an
 *                              hsurr: surrogate (the secure connector
 *                              runner, custom.supabase-studio-service):
 *                              the surrogate is swapped only inside the
 *                              Authorization header, so the anon key
 *                              rides as the gateway's apikey header and
 *                              the service role still comes from
 *                              Authorization. See serviceFetch below.
 *
 * Preferred run path (no key ever touches a file or a log):
 *   python3 ~/workspace/custom-connectors/custom.supabase-studio-service/bin/studio_service.py \
 *     exec -- node scripts/package-preview.mjs --job <slug> --file <final.mp4>
 *
 * Usage:
 *   node scripts/package-preview.mjs --job <slug> --file <final.mp4> [--export <name-or-file>] [--dry-run]
 *
 * --dry-run probes and hashes the file and prints the plan without
 * uploading or writing (job checks included when the env is configured;
 * without keys it runs local-only and says so).
 *
 * Exit codes: 0 done · 1 usage/env refusal · 2 wrong file / job state ·
 * 3 upload or record failure · 4 hash moved (should never happen).
 */

import { register } from "node:module";
register("../tests/package-evidence/loader.mjs", import.meta.url);

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

const { createClient } = await import("@supabase/supabase-js");
const { contentHashForPackage } = await import("../lib/hash.ts");
const { buildReleaseManifest, manifestHash } = await import("../lib/release-manifest.ts");
const {
  PREVIEW_BUCKET,
  PREVIEW_MAX_BYTES,
  decidePreviewKind,
  previewObjectPath,
  viewingCopyFileName,
} = await import("../lib/preview.ts");

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sha256File(path) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(path);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

function probeFile(path) {
  const out = execFileSync(
    "ffprobe",
    ["-v", "error", "-show_format", "-show_streams", "-of", "json", path],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  );
  const json = JSON.parse(out);
  const streams = Array.isArray(json.streams) ? json.streams : [];
  const video = streams.find((s) => s.codec_type === "video");
  const audio = streams.find((s) => s.codec_type === "audio");
  if (!video) throw new Error("ffprobe found no video stream in the file.");
  return {
    formatName: String(json.format?.format_name ?? ""),
    videoCodec: String(video.codec_name ?? ""),
    audioCodec: audio ? String(audio.codec_name ?? "") : null,
    sizeBytes: statSync(path).size,
  };
}

function videoExportsOf(pkg) {
  const list = pkg && Array.isArray(pkg.exports) ? pkg.exports : [];
  return list
    .filter((e) => e && typeof e === "object")
    .map((e) => ({
      name: typeof e.name === "string" && e.name ? e.name : typeof e.file === "string" ? e.file : "",
      file: typeof e.file === "string" && e.file ? e.file : typeof e.name === "string" ? e.name : "",
      sha256: typeof e.sha256 === "string" ? e.sha256 : "",
    }))
    .filter((e) => e.name && /\.(mp4|mov|webm)$/i.test(e.file || e.name));
}

function contentTypeFor(fileName) {
  if (/\.webm$/i.test(fileName)) return "video/webm";
  if (/\.mov$/i.test(fileName)) return "video/quicktime";
  return "video/mp4";
}

/**
 * Fetch wrapper for surrogate-delivered service keys. Supabase's gateway
 * demands an `apikey` header as well as `Authorization`; the connector
 * egress layer swaps an hsurr: surrogate only inside `Authorization`
 * and strips it from any other header, so a surrogate sent as apikey
 * never arrives. Sending the project's public anon key as apikey (a
 * browser-shipped value, not a secret) satisfies the gateway while the
 * Authorization header carries the service role, which is where
 * PostgREST and Storage take the role from. Only used when the service
 * key is a surrogate; a real key in env keeps the stock behaviour.
 */
function serviceFetch(serviceKey, anonKey) {
  return (input, init = {}) => {
    const headers = new Headers(
      init.headers ?? (input && typeof input === "object" ? input.headers : undefined),
    );
    headers.set("apikey", anonKey);
    headers.set("Authorization", `Bearer ${serviceKey}`);
    return fetch(input, { ...init, headers });
  };
}

function parseArgs(argv) {
  const args = { dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") args.dryRun = true;
    else if (a === "--job") args.job = argv[++i];
    else if (a === "--file") args.file = argv[++i];
    else if (a === "--export") args.export = argv[++i];
    else throw new Error(`unknown argument: ${a}`);
  }
  return args;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.job || !args.file) {
    console.error("usage: node scripts/package-preview.mjs --job <slug> --file <final.mp4> [--export <name-or-file>] [--dry-run]");
    process.exit(1);
  }
  if (!existsSync(args.file)) {
    console.error(`package-preview: file not found: ${args.file}`);
    process.exit(1);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const surrogateMode = Boolean(key && anonKey && key.startsWith("hsurr:"));
  const client =
    url && key
      ? createClient(url, key, {
          auth: { persistSession: false },
          ...(surrogateMode ? { global: { fetch: serviceFetch(key, anonKey) } } : {}),
        })
      : null;
  if (!client && !args.dryRun) {
    console.error(
      "package-preview: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set. Nothing was uploaded or written.",
    );
    process.exit(1);
  }

  // --- The local file: probe + hash -------------------------------------
  const probe = probeFile(args.file);
  const sourceSha = await sha256File(args.file);
  const kind = decidePreviewKind(probe);
  console.log(`file:    ${args.file}`);
  console.log(`probe:   format=${probe.formatName} video=${probe.videoCodec} audio=${probe.audioCodec ?? "none"} bytes=${probe.sizeBytes}`);
  console.log(`sha256:  ${sourceSha}`);
  console.log(`plan:    ${kind === "original" ? "upload as-is (web-playable, within cap)" : "compress to a 720p viewing copy, then upload"}`);

  // --- The job + recorded export ----------------------------------------
  let job = null;
  let chosen = null;
  if (client) {
    const { data, error } = await client
      .from("jobs")
      .select("id, slug, script_text, package")
      .eq("slug", args.job)
      .maybeSingle();
    if (error) {
      console.error(`package-preview: job lookup failed: ${error.message}`);
      process.exit(3);
    }
    if (!data) {
      console.error(`package-preview: no job with slug "${args.job}".`);
      process.exit(2);
    }
    job = data;
    if (!job.package) {
      console.error("package-preview: the job has no package recorded — record the package first, then its preview.");
      process.exit(2);
    }
    const candidates = videoExportsOf(job.package);
    if (candidates.length === 0) {
      console.error("package-preview: the package records no video export — nothing to preview.");
      process.exit(2);
    }
    chosen = args.export
      ? candidates.find((c) => c.name === args.export || c.file === args.export)
      : candidates.length === 1
        ? candidates[0]
        : null;
    if (!chosen) {
      console.error(
        args.export
          ? `package-preview: no video export matches "${args.export}". Recorded: ${candidates.map((c) => c.file).join(", ")}`
          : `package-preview: the package records ${candidates.length} video exports — pick one with --export. Recorded: ${candidates.map((c) => c.file).join(", ")}`,
      );
      process.exit(2);
    }
    console.log(`export:  ${chosen.file} (recorded sha256 ${chosen.sha256.slice(0, 12)}…)`);
    if (sourceSha !== chosen.sha256) {
      console.error(
        "package-preview: REFUSING — the file's sha256 does not match the recorded export. " +
          "This is not the finished export the package stands behind; upload nothing.",
      );
      process.exit(2);
    }
  } else {
    console.log("job:     (dry-run without env — job/export checks skipped; nothing will be written)");
  }

  // --- Prepare the upload payload ----------------------------------------
  let uploadPath = args.file;
  let uploadName = basename(args.file);
  if (kind === "viewing_copy") {
    uploadName = viewingCopyFileName(chosen?.file ?? basename(args.file));
    uploadPath = join(tmpdir(), `package-preview-${process.pid}-${uploadName}`);
    console.log(`ffmpeg:  building viewing copy → ${uploadName}`);
    if (!args.dryRun || client) {
      execFileSync(
        "ffmpeg",
        [
          "-y", "-v", "error", "-i", args.file,
          "-vf", "scale=w=1280:h=720:force_original_aspect_ratio=decrease:force_divisible_by=2",
          "-c:v", "libx264", "-profile:v", "high", "-crf", "21", "-preset", "medium",
          "-movflags", "+faststart", "-c:a", "aac", "-b:a", "128k",
          uploadPath,
        ],
        { stdio: "inherit" },
      );
    } else {
      console.log("ffmpeg:  (skipped in local-only dry-run)");
    }
  }
  const uploadExists = existsSync(uploadPath);
  const uploadSha = uploadExists ? await sha256File(uploadPath) : kind === "original" ? sourceSha : "(not built in dry-run)";
  const uploadBytes = uploadExists ? statSync(uploadPath).size : probe.sizeBytes;
  if (uploadExists && uploadBytes > PREVIEW_MAX_BYTES) {
    console.error(`package-preview: the ${kind === "original" ? "file" : "viewing copy"} is ${uploadBytes} bytes, over the ${PREVIEW_MAX_BYTES}-byte bucket cap. Refusing.`);
    process.exit(2);
  }

  const objectPath = previewObjectPath(args.job, uploadName);
  console.log(`target:  ${PREVIEW_BUCKET}/${objectPath} (${uploadBytes} bytes, sha256 ${String(uploadSha).slice(0, 12)}…)`);

  if (args.dryRun) {
    console.log("dry-run: no upload, no write. Done.");
    process.exit(0);
  }

  // --- Upload -------------------------------------------------------------
  const { error: uploadError } = await client.storage
    .from(PREVIEW_BUCKET)
    .upload(objectPath, readFileSync(uploadPath), { contentType: contentTypeFor(uploadName), upsert: true });
  if (uploadError) {
    console.error(`package-preview: upload failed: ${uploadError.message}`);
    process.exit(3);
  }
  console.log("upload:  done");

  // --- Record the path on the package extras ------------------------------
  const pkgBefore = job.package;
  const hashBefore = contentHashForPackage(pkgBefore);
  const manifestBefore = manifestHash(buildReleaseManifest({ id: args.job, scriptText: job.script_text }, pkgBefore, pkgBefore));

  const record = {
    bucket: PREVIEW_BUCKET,
    path: objectPath,
    kind,
    sha256: uploadSha,
    bytes: uploadBytes,
    contentType: contentTypeFor(uploadName),
    exportName: chosen.name,
    exportFile: chosen.file,
    exportSha256: chosen.sha256,
    recordedAt: new Date().toISOString(),
  };
  const pkgAfter = { ...pkgBefore, preview: record };
  const { error: updateError } = await client.from("jobs").update({ package: pkgAfter }).eq("slug", args.job);
  if (updateError) {
    console.error(`package-preview: uploaded, but recording the preview on the package failed: ${updateError.message}`);
    process.exit(3);
  }

  const { data: reread } = await client.from("jobs").select("package").eq("slug", args.job).maybeSingle();
  const hashAfter = contentHashForPackage(reread.package);
  const manifestAfter = manifestHash(buildReleaseManifest({ id: args.job, scriptText: job.script_text }, reread.package, reread.package));
  console.log(`record:  preview written to the package extras of ${args.job}`);
  console.log(`hash:    package ${hashBefore.slice(0, 12)}… → ${hashAfter.slice(0, 12)}… ${hashBefore === hashAfter ? "(unchanged)" : "(MOVED!)"}`);
  console.log(`manifest: ${manifestBefore.slice(0, 12)}… → ${manifestAfter.slice(0, 12)}… ${manifestBefore === manifestAfter ? "(unchanged)" : "(MOVED!)"}`);
  if (hashBefore !== hashAfter || manifestBefore !== manifestAfter) {
    console.error("package-preview: a hash moved — the preview key was supposed to be outside both. Investigate before Tap 2.");
    process.exit(4);
  }
  console.log("done:    Tap 2 will now mint a signed URL and play this preview for the owner.");
}

main().catch((err) => {
  console.error(`package-preview: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
