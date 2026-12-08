// Package evidence suite (Dec 7, 2026): the read-only projection shown
// beside the Tap 2 decision — QC report rows, caption alignment
// agreement, recorded file hashes, release-manifest status, and the
// playable-video URL rule (only a URL the extras themselves recorded;
// file names are not URLs). Nothing may be invented: unrecorded evidence
// reads as not recorded. Plain node. Run via npm test.
import { register } from "node:module";
register("./loader.mjs", import.meta.url);
import { createHash } from "node:crypto";

const { buildPackageEvidence } = await import("../../lib/package-evidence.ts");

let failures = 0;
function check(label, cond) {
  if (cond) console.log(`ok - ${label}`);
  else { failures++; console.log(`FAIL - ${label}`); }
}

const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");
const pkg = {
  title: "Lesson — Test",
  description: "A test package.",
  captionsStatus: "ready",
  durationLabel: "0:40",
  creditCost: 0,
  creditBreakdown: "Recorded mode · 0 credits",
  coverCard: "cover.png",
};

// 1. No extras at all (the mock-store shape): everything honestly absent.
const bare = buildPackageEvidence(pkg, null, null);
check("bare: no files", bare.files.length === 0);
check("bare: no video url", bare.videoUrl === null);
check("bare: no video name", bare.videoName === null);
check("bare: qc row missing", bare.qcRows.length === 1 && bare.qcRows[0].state === "missing");
check("bare: alignment missing", bare.alignmentRow.state === "missing");
check("bare: manifest absent, zero files", bare.manifest.present === false && bare.manifest.fileCount === 0);

// 2. Recorded-mode extras in the contract shape.
const extras = {
  exports: [
    { name: "final-16x9.mp4", file: "final-16x9.mp4", sha256: sha("video"), durationS: 40, qc: { status: "pass", lufs: -16.1, truePeakDb: -1.4 } },
    { name: "captions.srt", file: "captions.srt", sha256: sha("srt") },
  ],
  qcReport: { name: "qc-report.json", sha256: sha("qc"), status: "pass", lufs: -16.0, truePeakDb: -1.5 },
  alignmentReport: { name: "alignment.json", sha256: sha("align"), wordMatchRate: 0.982, sentencesFound: ["s1", "s2"], sentencesMissing: [] },
};
const ev = buildPackageEvidence(pkg, extras, null);
check("files harvested incl. reports", ev.files.length === 4);
check("video named from export", ev.videoName === "final-16x9.mp4");
check("file name is not a playable url", ev.videoUrl === null);
check("qc report row passes with metrics", ev.qcRows[0].label === "QC report" && ev.qcRows[0].state === "pass" && ev.qcRows[0].detail.includes("LUFS"));
check("per-export qc row present", ev.qcRows.some((r) => r.label === "Export QC — final-16x9.mp4" && r.state === "pass"));
check("alignment summary read", ev.alignmentRow.state === "recorded" && ev.alignmentRow.detail.includes("98.2% word match") && ev.alignmentRow.detail.includes("2 of 2 sentences found"));
check("manifest absent but files countable", ev.manifest.present === false && ev.manifest.fileCount === 4);

// 3. Alignment with missing sentences is a failure, plainly.
const evMissing = buildPackageEvidence(pkg, {
  alignmentReport: { name: "alignment.json", sha256: sha("align"), wordMatchRate: 0.9, sentencesFound: 3, sentencesMissing: 1 },
}, null);
check("missing sentences fail the alignment row", evMissing.alignmentRow.state === "fail" && evMissing.alignmentRow.detail.includes("3 of 4 sentences found"));

// 4. Name-only reports read as recorded, never as passed.
const evNames = buildPackageEvidence(pkg, {
  qcReport: { name: "qc-report.json", sha256: sha("qc") },
  alignmentReport: { name: "alignment.json", sha256: sha("align") },
}, null);
check("name-only qc is recorded, not pass", evNames.qcRows[0].state === "recorded");
check("name-only alignment is recorded", evNames.alignmentRow.state === "recorded");

// 5. A recorded manifest binds the current hashes.
const evBound = buildPackageEvidence(pkg, extras, { manifestHash: "a".repeat(64), fileCount: 4 });
check("manifest present with hash + count", evBound.manifest.present === true && evBound.manifest.manifestHash === "a".repeat(64) && evBound.manifest.fileCount === 4);

// 6. Playable URL only from the video export's own recorded URL fields.
const evUrl = buildPackageEvidence(pkg, {
  exports: [
    { name: "final-16x9.mp4", file: "final-16x9.mp4", sha256: sha("video"), url: "https://cdn.example.com/final-16x9.mp4" },
    { name: "captions.srt", file: "captions.srt", sha256: sha("srt"), url: "https://cdn.example.com/captions.srt" },
  ],
}, null);
check("video url taken from the video export", evUrl.videoUrl === "https://cdn.example.com/final-16x9.mp4");
const evWrongUrl = buildPackageEvidence(pkg, {
  exports: [
    { name: "final-16x9.mp4", file: "final-16x9.mp4", sha256: sha("video") },
    { name: "captions.srt", file: "captions.srt", sha256: sha("srt"), url: "https://cdn.example.com/captions.srt" },
  ],
}, null);
check("caption url never presented as the video", evWrongUrl.videoUrl === null);
const evTop = buildPackageEvidence(pkg, { videoUrl: "https://cdn.example.com/preview.mp4" }, null);
check("top-level videoUrl extra honoured", evTop.videoUrl === "https://cdn.example.com/preview.mp4");

// 7. Hosted preview fields (migration 0010): default to null on every
// shape above; a recorded preview surfaces path + kind, never a URL.
check("no preview fields on legacy shapes", bare.previewPath === null && bare.videoKind === null && ev.previewPath === null && ev.videoKind === null);
const evPreview = buildPackageEvidence(pkg, {
  exports: [{ name: "final-16x9.mp4", file: "final-16x9.mp4", sha256: sha("video") }],
  preview: {
    bucket: "package-previews", path: "test-job/final-16x9.mp4", kind: "original",
    sha256: sha("video"), exportName: "final-16x9.mp4", exportFile: "final-16x9.mp4", exportSha256: sha("video"),
  },
}, null);
check("recorded preview surfaces path + kind, not a URL", evPreview.previewPath === "test-job/final-16x9.mp4" && evPreview.videoKind === "original" && evPreview.videoUrl === null);

if (failures > 0) {
  console.log(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll package-evidence checks passed.");
