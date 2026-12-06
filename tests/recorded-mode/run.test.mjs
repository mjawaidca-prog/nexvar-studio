#!/usr/bin/env node
/**
 * Recorded-mode test runner — plain node, no test framework, no build.
 *
 * Executes the REAL lib/recorded.ts and lib/store.ts via Node's built-in
 * type stripping (Node >= 23.6 / 24) and checks the app side of the
 * recorded-footage production mode (docs/RECORDED-MODE-CONTRACT.md):
 *
 *   a. Every seeded job defaults to productionMode 'heygen' with empty
 *      inputAssets; every seeded credit entry is mode 'heygen'.
 *   b. buildRecordedLedgerEntry yields the zero-cost proof entry:
 *      creditsDelta 0, authMode 'none', productionMode
 *      'recorded_footage', balanceAfter == balanceBefore.
 *   c. missingRequiredAssets flags exactly the required assets lacking
 *      a path or a sha256 (optional assets and complete assets pass).
 *   d. spokenTextBySegment on the store's EP7 script returns 10 segments
 *      with the S1 spoken text matching verbatim; splitCues keeps every
 *      cue ≤ 82 chars and rejoins to the original text
 *      (whitespace-normalised) for every EP7 segment.
 *   e. ISOLATION: lib/recorded.ts imports nothing from the avatar-render
 *      pipeline and no module path mentioning the provider — the word
 *      may appear in this module only as data (mode values / labels).
 *
 * Command (from the repo root):
 *
 *     node tests/recorded-mode/run.test.mjs
 *
 * Exit code 0 = all checks pass; 1 = at least one mismatch.
 */

// The Studio tree's TS files use extensionless relative imports (resolved by
// Next.js/tsc, not by Node's ESM loader), so register the sibling loader
// first, then dynamic-import the real modules.
import { register } from "node:module";
import { readFileSync } from "node:fs";
register("./loader.mjs", import.meta.url);

const { getStore } = await import("../../lib/store.ts");
const {
  buildRecordedLedgerEntry,
  buildSrt,
  missingRequiredAssets,
  spokenTextBySegment,
  splitCues,
} = await import("../../lib/recorded.ts");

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

/* ------------------------------------------------------------------ */
/* a. Seeded defaults                                                  */
/* ------------------------------------------------------------------ */

console.log("Seeded store — recorded-mode defaults:");

const store = getStore();
check("seeded job count", store.jobs.length, 4);
for (const job of store.jobs) {
  check(`${job.id} productionMode`, job.productionMode, "heygen");
  check(`${job.id} inputAssets`, job.inputAssets, []);
}
check("seeded credit entry count", store.creditEntries.length, 7);
for (const entry of store.creditEntries) {
  check(`${entry.id} productionMode`, entry.productionMode, "heygen");
}

/* ------------------------------------------------------------------ */
/* b. Zero-cost ledger entry                                           */
/* ------------------------------------------------------------------ */

console.log("buildRecordedLedgerEntry — zero-cost proof:");

const entry = buildRecordedLedgerEntry({
  id: "cr-test",
  date: "2026-12-06",
  jobId: "ep7-intercompany-recorded-staging",
  jobTitle: "LedgerPro Training Ep 7 — Intercompany (Recorded Footage Staging Test)",
  balanceBefore: 663,
});
check("creditsDelta", entry.creditsDelta, 0);
check("authMode", entry.authMode, "none");
check("productionMode", entry.productionMode, "recorded_footage");
check("balanceAfter == balanceBefore", entry.balanceAfter, 663);
check("jobId", entry.jobId, "ep7-intercompany-recorded-staging");

/* ------------------------------------------------------------------ */
/* c. missingRequiredAssets                                            */
/* ------------------------------------------------------------------ */

console.log("missingRequiredAssets — registration completeness:");

const probeJob = {
  ...store.jobs[0],
  productionMode: "recorded_footage",
  inputAssets: [
    { id: "a-complete", role: "narration", label: "Complete", path: "video-production/proof-run-ep7/narration/s2.mp3", sha256: "a".repeat(64), durationS: 12.5, required: true },
    { id: "a-no-hash", role: "narration", label: "No hash", path: "video-production/proof-run-ep7/narration/s3.mp3", sha256: null, durationS: null, required: true },
    { id: "a-no-path", role: "screen", label: "No path", path: "", sha256: "b".repeat(64), durationS: null, required: true },
    { id: "a-optional-empty", role: "presenter", label: "Optional, unregistered", path: "", sha256: null, durationS: null, required: false },
  ],
};
check(
  "flags exactly the required assets lacking path/sha256",
  missingRequiredAssets(probeJob).map((a) => a.id),
  ["a-no-hash", "a-no-path"],
);
check(
  "no assets → nothing missing",
  missingRequiredAssets({ ...probeJob, inputAssets: [] }),
  [],
);

/* ------------------------------------------------------------------ */
/* d. Segment parse + caption split on the real EP7 script             */
/* ------------------------------------------------------------------ */

console.log("spokenTextBySegment + splitCues — EP7 script:");

const ep7 = store.jobs.find((j) => j.id === "ep7-intercompany");
const segments = spokenTextBySegment(ep7.scriptText);
check("segment count", segments.length, 10);
check(
  "segment ids",
  segments.map((s) => s.id),
  ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10"],
);
check(
  "S1 spoken text (avatar hook, verbatim)",
  segments[0].text,
  '"If you run two companies, you already know this pain: every transfer between them gets typed twice — once in each set of books. In LedgerPro you post it once, and the mirror entry writes itself."',
);
check(
  "S9 spoken text (reconciliation, verbatim)",
  segments[8].text,
  "Difference $0.00 · Status: Matched. If the two companies disagree, this screen is where you find out — before your accountant does.",
);
for (const seg of segments) {
  const cues = splitCues(seg.text);
  check(`${seg.id} every cue ≤ 82 chars`, cues.every((c) => c.length <= 82), true);
  check(
    `${seg.id} cues rejoin to the original text`,
    cues.join(" "),
    seg.text.replace(/\s+/g, " ").trim(),
  );
}
check("splitCues of empty text", splitCues(""), []);
check(
  "buildSrt shape",
  buildSrt([{ startS: 0, endS: 2.5, text: "Hello." }]),
  "1\n00:00:00,000 --> 00:00:02,500\nHello.\n",
);

/* ------------------------------------------------------------------ */
/* e. Isolation — lib/recorded.ts imports                            */
/* ------------------------------------------------------------------ */

console.log("Isolation — lib/recorded.ts source audit:");

const source = readFileSync(new URL("../../lib/recorded.ts", import.meta.url), "utf8");
check("no import path mentioning the provider", /from\s+["'][^"']*heygen/i.test(source), false);
check("no import of agents/pipeline/production", /agents\/pipeline\/production/.test(source), false);
check(
  "imports types from lib/types only",
  [...source.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]),
  ["./types"],
);

/* ------------------------------------------------------------------ */

console.log(`\n${checks} checks, ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
