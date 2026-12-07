#!/usr/bin/env node
/**
 * Release-manifest test runner — plain node, no test framework, no build.
 *
 * Executes the REAL lib/release-manifest.ts via Node's built-in type
 * stripping (Node >= 23.6 / 24) and checks the manifest contract behind
 * migration 0008's Tap 2 gate:
 *
 *   1. File hashes are harvested from recorded-pipeline package extras
 *      (exports[] + qc/alignment report objects) and classified by role.
 *   2. Malformed hashes are ignored — a manifest never invents a hash.
 *   3. The manifest binds the CURRENT script + package hashes.
 *   4. The canonical form (and therefore manifestHash) is independent of
 *      the order files were recorded in, and changes when any file hash,
 *      the script, or a package field changes.
 *   5. Posting metadata on the package (postedUrl, …) does NOT change
 *      the manifest — post-approval data must never void an approval.
 *
 * Command (from the repo root):
 *
 *     node tests/release-manifest/run.test.mjs
 *
 * Exit code 0 = all checks pass; 1 = at least one mismatch.
 */

import { register } from "node:module";
register("./loader.mjs", import.meta.url);

import { createHash } from "node:crypto";

const { buildReleaseManifest, canonicalManifestString, harvestReleaseFiles, manifestHash } =
  await import("../../lib/release-manifest.ts");
const { contentHashForPackage, contentHashForScript } = await import("../../lib/hash.ts");

let checks = 0;
let failures = 0;
function check(label, actual, expected) {
  checks += 1;
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures += 1;
    console.log(`FAIL ${label}\n  expected: ${e}\n  actual:   ${a}`);
  }
}

const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");
const VIDEO = sha("video-bytes");
const SRT = sha("caption-bytes");
const COVER = sha("cover-bytes");
const QC = sha("qc-bytes");
const ALIGN = sha("align-bytes");

const pkg = {
  title: "Lesson — Test",
  description: "A test package.",
  captionsStatus: "ready",
  durationLabel: "0:40",
  creditCost: 13,
  creditBreakdown: "Hook 13",
  coverCard: "cover.png",
};
const job = { id: "test-job", scriptText: "Script body v1." };

const extras = {
  exports: [
    { name: "final-16x9.mp4", file: "final-16x9.mp4", sha256: VIDEO, durationS: 40 },
    { name: "captions.srt", file: "captions.srt", sha256: SRT },
    { name: "cover-9x16.png", file: "cover-9x16.png", sha256: COVER },
    { name: "broken.mp4", file: "broken.mp4", sha256: "not-a-hash" },
    { name: "final-16x9.mp4", file: "final-16x9.mp4", sha256: VIDEO, durationS: 40 },
  ],
  qcReport: { name: "qc-report.json", sha256: QC },
  alignmentReport: { name: "alignment.json", sha256: ALIGN },
  postedUrl: "https://youtube.com/watch?v=example",
};

// 1 + 2. Harvest + classification + malformed/dup handling.
const files = harvestReleaseFiles(extras);
check("harvested file count (dup + malformed dropped)", files.length, 5);
check(
  "roles classified",
  files.map((f) => f.role).sort(),
  ["alignment_report", "captions", "cover", "qc_report", "video"],
);
check("no malformed hash survives", files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256)), true);
check("empty extras harvest nothing", harvestReleaseFiles(null), []);
check("non-object extras harvest nothing", harvestReleaseFiles("nope"), []);

// 3. Binding.
const manifest = buildReleaseManifest(job, pkg, extras);
check("manifest version", manifest.version, 1);
check("script hash bound", manifest.scriptHash, contentHashForScript(job.scriptText));
check("package hash bound", manifest.packageHash, contentHashForPackage(pkg));

// 4. Order independence + sensitivity.
const shuffled = { ...extras, exports: [...extras.exports].reverse() };
check(
  "canonical form is order-independent",
  canonicalManifestString(buildReleaseManifest(job, pkg, shuffled)),
  canonicalManifestString(manifest),
);
const changedFile = { ...extras, exports: [{ name: "final-16x9.mp4", file: "final-16x9.mp4", sha256: sha("other-video") }] };
check(
  "manifest hash changes when a file changes",
  manifestHash(buildReleaseManifest(job, pkg, changedFile)) !== manifestHash(manifest),
  true,
);
check(
  "manifest hash changes when the script changes",
  manifestHash(buildReleaseManifest({ ...job, scriptText: "Script body v2." }, pkg, extras)) !== manifestHash(manifest),
  true,
);
check(
  "manifest hash changes when a package field changes",
  manifestHash(buildReleaseManifest(job, { ...pkg, title: "Lesson — Retitled" }, extras)) !== manifestHash(manifest),
  true,
);

// 5. Posting metadata is outside the manifest.
const withPost = { ...extras, postedUrl: "https://youtube.com/watch?v=DIFFERENT" };
check(
  "posting metadata does not move the manifest",
  manifestHash(buildReleaseManifest(job, pkg, withPost)),
  manifestHash(manifest),
);

console.log(`\nrelease-manifest: ${checks - failures}/${checks} checks passed.`);
process.exit(failures === 0 ? 0 : 1);
