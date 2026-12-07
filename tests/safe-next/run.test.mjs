#!/usr/bin/env node
/**
 * safeNext regression test runner — plain node, no test framework, no build.
 *
 * Executes the REAL lib/safe-next.ts via Node's built-in type stripping
 * (Node >= 22.6 with --experimental-strip-types; enabled by default in
 * Node >= 23.6 / 24).
 *
 * Covers the open-redirect case from the Arena review (Dec 7, 2026,
 * commit 9834c21): the old check only rejected targets starting with
 * `//`, so `/\evil.com` passed — and `new URL("/\\evil.com", base)`
 * resolves to `https://evil.com/`. The fixed guard parses the target
 * against the trusted base and requires the result to stay on that origin.
 *
 * Command (from the repo root):
 *
 *     node tests/safe-next/run.test.mjs
 *
 * Exit code 0 = all checks pass; 1 = at least one mismatch.
 */

import { safeNext } from "../../lib/safe-next.ts";

const BASE = "https://nexvar-studio.nexvarlab.com";
const FALLBACK = "/inbox";

// [input, expected] — the expected value is the redirect target safeNext
// must return; anything else would be an open redirect or a breakage.
const CASES = [
  // Legitimate same-origin targets stay exactly as given.
  ["/inbox", "/inbox"],
  ["/jobs/00000000-0000-4000-8000-000000000318/package", "/jobs/00000000-0000-4000-8000-000000000318/package"],
  ["/ledger?period=2026-12", "/ledger?period=2026-12"],
  ["/signin#top", "/signin#top"],
  // Empty / missing input falls back.
  [null, FALLBACK],
  ["", FALLBACK],
  // Protocol-relative and absolute external hosts fall back.
  ["//evil.com", FALLBACK],
  ["//evil.com/inbox", FALLBACK],
  ["https://evil.com/inbox", FALLBACK],
  ["https://nexvar-studio.nexvarlab.com.evil.com/", FALLBACK],
  // The Arena case: backslash treated as a slash by URL parsing.
  ["/\\evil.com", FALLBACK],
  ["/\\/evil.com", FALLBACK],
  // A lone leading backslash with no slash after it is NOT an escape:
  // the parser treats it as a same-origin path, so it is safe — just a
  // path on our own host that 404s. Same for encoded slashes inside
  // a path segment: they never leave our origin.
  ["\\evil.com", "/evil.com"],
  ["/%5cevil.com", "/%5cevil.com"],
  ["/%2Fevil.com", "/%2Fevil.com"],
  // Non-http schemes fall back.
  ["javascript:alert(1)", FALLBACK],
  ["data:text/html,hi", FALLBACK],
  // Same-origin absolute URL is safe: it is reduced to its path.
  ["https://nexvar-studio.nexvarlab.com/jobs/abc", "/jobs/abc"],
  // A different port is a different origin.
  ["https://nexvar-studio.nexvarlab.com:8443/inbox", FALLBACK],
];

let failures = 0;
for (const [input, expected] of CASES) {
  const got = safeNext(input, BASE);
  if (got !== expected) {
    failures += 1;
    console.error(`FAIL safeNext(${JSON.stringify(input)}) => ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`);
  }
}

// The callback's real-world base: NEXT_PUBLIC_SITE_URL wins, request
// origin is the fallback — both must behave the same way.
const local = safeNext("/\\evil.com", "http://localhost:3000");
if (local !== FALLBACK) {
  failures += 1;
  console.error(`FAIL safeNext("/\\\\evil.com", localhost base) => ${JSON.stringify(local)}, expected ${JSON.stringify(FALLBACK)}`);
}
const localOk = safeNext("/jobs/abc?x=1", "http://localhost:3000");
if (localOk !== "/jobs/abc?x=1") {
  failures += 1;
  console.error(`FAIL safeNext("/jobs/abc?x=1", localhost base) => ${JSON.stringify(localOk)}, expected "/jobs/abc?x=1"`);
}

if (failures === 0) {
  console.log(`safe-next: all ${CASES.length + 2} checks pass`);
  process.exit(0);
}
console.error(`safe-next: ${failures} check(s) failed`);
process.exit(1);
