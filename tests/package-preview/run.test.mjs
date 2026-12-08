// Package preview suite (migration 0010, Dec 7, 2026): the recorded
// preview contract — parse the extras `preview` record defensively, the
// as-is vs viewing-copy decision, and the two invariants the whole
// feature stands on:
//   (1) recording a preview NEVER moves the canonical package hash;
//   (2) recording a preview NEVER changes the release manifest.
// Plus the evidence projection: a storage PATH is surfaced as a path
// (never as a playable URL — the data layer mints the signed URL), and
// the preview kind rides along for the UI label. Plain node. Run via
// npm test.
import { register } from "node:module";
register("./loader.mjs", import.meta.url);
import { createHash } from "node:crypto";

const {
  PREVIEW_BUCKET,
  PREVIEW_MAX_BYTES,
  PREVIEW_SIGNED_URL_TTL_S,
  decidePreviewKind,
  isSafePreviewPath,
  isWebPlayableOriginal,
  parseRecordedPreview,
  previewObjectPath,
  resolvePreviewSignedUrl,
  viewingCopyFileName,
} = await import("../../lib/preview.ts");
const { contentHashForPackage } = await import("../../lib/hash.ts");
const { buildReleaseManifest, manifestHash } = await import("../../lib/release-manifest.ts");
const { buildPackageEvidence } = await import("../../lib/package-evidence.ts");

let failures = 0;
function check(label, cond) {
  if (cond) console.log(`ok - ${label}`);
  else { failures++; console.log(`FAIL - ${label}`); }
}

const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");
const exportSha = sha("the real export bytes");

// --- parseRecordedPreview ---------------------------------------------------
const goodOriginal = {
  preview: {
    bucket: "package-previews",
    path: "ep7-job/final-16x9.mp4",
    kind: "original",
    sha256: exportSha,
    bytes: 123456,
    contentType: "video/mp4",
    exportName: "final-16x9",
    exportFile: "final-16x9.mp4",
    exportSha256: exportSha,
    recordedAt: "2026-12-07T00:00:00.000Z",
  },
};
const parsed = parseRecordedPreview(goodOriginal);
check("original record parses", parsed !== null && parsed.kind === "original" && parsed.path === "ep7-job/final-16x9.mp4");
check("original record keeps export binding", parsed?.exportSha256 === exportSha && parsed?.exportFile === "final-16x9.mp4");

const copySha = sha("the compressed copy bytes");
const parsedCopy = parseRecordedPreview({
  preview: { ...goodOriginal.preview, kind: "viewing_copy", sha256: copySha, path: "ep7-job/final-16x9-720p.mp4" },
});
check("viewing copy parses with its own hash", parsedCopy !== null && parsedCopy.kind === "viewing_copy" && parsedCopy.sha256 === copySha);

check("no extras → null", parseRecordedPreview(null) === null && parseRecordedPreview({}) === null);
check("wrong bucket refused", parseRecordedPreview({ preview: { ...goodOriginal.preview, bucket: "lesson-videos" } }) === null);
check("traversal path refused", parseRecordedPreview({ preview: { ...goodOriginal.preview, path: "../secrets.mp4" } }) === null);
check("absolute path refused", parseRecordedPreview({ preview: { ...goodOriginal.preview, path: "/etc/passwd" } }) === null);
check("single-segment path refused", parseRecordedPreview({ preview: { ...goodOriginal.preview, path: "file.mp4" } }) === null);
check("original with mismatched hash refused", parseRecordedPreview({ preview: { ...goodOriginal.preview, sha256: copySha } }) === null);
check("bogus kind refused", parseRecordedPreview({ preview: { ...goodOriginal.preview, kind: "thumbnail" } }) === null);
check("non-hex hash refused", parseRecordedPreview({ preview: { ...goodOriginal.preview, sha256: "xyz", exportSha256: "xyz" } }) === null);

// --- isSafePreviewPath -------------------------------------------------------
check("safe path accepted", isSafePreviewPath("job-slug/final-16x9.mp4") === true);
check("backslash refused", isSafePreviewPath("job\\final.mp4") === false);
check("dot segment refused", isSafePreviewPath("job/./final.mp4") === false);
check("empty refused", isSafePreviewPath("") === false && isSafePreviewPath(null) === false);

// --- the upload decision ------------------------------------------------------
const playable = { formatName: "mov,mp4,m4a,3gp,3g2,mj2", videoCodec: "h264", audioCodec: "aac", sizeBytes: 20 * 1024 * 1024 };
check("h264/aac mp4 within cap → original", decidePreviewKind(playable) === "original" && isWebPlayableOriginal(playable));
check("silent h264 mp4 → original", decidePreviewKind({ ...playable, audioCodec: null }) === "original");
check("hevc → viewing copy", decidePreviewKind({ ...playable, videoCodec: "hevc" }) === "viewing_copy");
check("mkv container → viewing copy", decidePreviewKind({ ...playable, formatName: "matroska,webm" }) === "viewing_copy");
check("mp3 audio → viewing copy", decidePreviewKind({ ...playable, audioCodec: "mp3" }) === "viewing_copy");
check("over the cap → viewing copy", decidePreviewKind({ ...playable, sizeBytes: PREVIEW_MAX_BYTES + 1 }) === "viewing_copy");
check("at the cap → original", decidePreviewKind({ ...playable, sizeBytes: PREVIEW_MAX_BYTES }) === "original");

// --- path helpers --------------------------------------------------------------
check("object path is slug/file", previewObjectPath("ep7-job", "final-16x9.mp4") === "ep7-job/final-16x9.mp4");
check("viewing copy name", viewingCopyFileName("tutorial-16x9.mp4") === "tutorial-16x9-720p.mp4");
check("bucket constant", PREVIEW_BUCKET === "package-previews");

// --- the two invariants ---------------------------------------------------------
const pkgFields = {
  title: "Lesson — Test",
  description: "A test package.",
  captionsStatus: "ready",
  durationLabel: "0:40",
  creditCost: 0,
  creditBreakdown: "Recorded mode · 0 credits",
  coverCard: "cover.png",
};
const extrasBase = {
  exports: [{ name: "final-16x9", file: "final-16x9.mp4", sha256: exportSha, durationS: 40 }],
  qcReport: { name: "qc-report.json", sha256: sha("qc"), status: "pass" },
};
const pkgBare = { ...pkgFields, ...extrasBase };
const pkgWithPreview = { ...pkgFields, ...extrasBase, preview: goodOriginal.preview };

check(
  "package hash identical with and without the preview key",
  contentHashForPackage(pkgBare) === contentHashForPackage(pkgWithPreview),
);
const job = { id: "test-job", scriptText: "A real script body." };
check(
  "manifest hash identical with and without the preview key",
  manifestHash(buildReleaseManifest(job, pkgFields, extrasBase)) ===
    manifestHash(buildReleaseManifest(job, pkgFields, { ...extrasBase, preview: goodOriginal.preview })),
);
check(
  "manifest file list ignores the preview key",
  buildReleaseManifest(job, pkgFields, { ...extrasBase, preview: goodOriginal.preview }).files.length ===
    buildReleaseManifest(job, pkgFields, extrasBase).files.length,
);

// --- evidence projection ---------------------------------------------------------
const ev = buildPackageEvidence(pkgFields, pkgWithPreview, null);
check("evidence surfaces the preview path", ev.previewPath === "ep7-job/final-16x9.mp4");
check("evidence carries the preview kind", ev.videoKind === "original");
check("a storage path is never presented as a playable URL", ev.videoUrl === null);

const evCopy = buildPackageEvidence(pkgFields, { ...extrasBase, preview: { ...goodOriginal.preview, kind: "viewing_copy", sha256: copySha, path: "ep7-job/final-16x9-720p.mp4" } }, null);
check("viewing copy kind reaches the evidence", evCopy.videoKind === "viewing_copy" && evCopy.previewPath === "ep7-job/final-16x9-720p.mp4");

const evBare = buildPackageEvidence(pkgFields, extrasBase, null);
check("no preview recorded → nulls", evBare.previewPath === null && evBare.videoKind === null);

// --- signed-URL resolution (the data layer's mint, with a fake signer) --------
let signerCalls = [];
const fakeSigner = async (bucket, path, ttl) => {
  signerCalls.push([bucket, path, ttl]);
  return "https://signed.example/object?token=abc";
};
check(
  "recorded preview resolves to the signed URL",
  (await resolvePreviewSignedUrl(parsed, fakeSigner)) === "https://signed.example/object?token=abc",
);
check(
  "signer receives bucket, path and the one-hour TTL",
  signerCalls.length === 1 &&
    signerCalls[0][0] === PREVIEW_BUCKET &&
    signerCalls[0][1] === "ep7-job/final-16x9.mp4" &&
    signerCalls[0][2] === PREVIEW_SIGNED_URL_TTL_S &&
    PREVIEW_SIGNED_URL_TTL_S === 3600,
);
signerCalls = [];
check("no preview → no signing attempt, null URL", (await resolvePreviewSignedUrl(null, fakeSigner)) === null && signerCalls.length === 0);
check(
  "a refusing signer resolves to null, never throws",
  (await resolvePreviewSignedUrl(parsed, async () => { throw new Error("policy refused"); })) === null,
);
check(
  "a null from the signer stays null",
  (await resolvePreviewSignedUrl(parsed, async () => null)) === null,
);

if (failures > 0) {
  console.log(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll package-preview checks passed.");
