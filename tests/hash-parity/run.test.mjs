#!/usr/bin/env node
/**
 * Hash-parity test runner — plain node, no test framework, no build.
 *
 * Executes the REAL lib/hash.ts via Node's built-in type stripping
 * (Node >= 22.6 with --experimental-strip-types; enabled by default in
 * Node >= 23.6 / 24) and checks it against fixtures.json, whose expected
 * values were computed INDEPENDENTLY by generate_expected.py
 * (Python hashlib + json.dumps canonicalizer) and spot-checked with
 * sha256sum.
 *
 * Command (from the repo root):
 *
 *     node tests/hash-parity/run.test.mjs
 *
 * (On Node 22.x add --experimental-strip-types.)
 *
 * Exit code 0 = all checks pass; 1 = at least one mismatch.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  canonicalPackageString,
  contentHash,
  contentHashForPackage,
  contentHashForScript,
  sha256Hex,
} from "../../lib/hash.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = JSON.parse(
  readFileSync(join(here, "fixtures.json"), "utf8"),
);

let checks = 0;
let failures = 0;

function check(label, actual, expected) {
  checks += 1;
  if (actual === expected) {
    console.log(`  ok    ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${label}`);
    console.log(`        expected: ${expected}`);
    console.log(`        actual:   ${actual}`);
  }
}

console.log("scripts:");
for (const s of fixtures.scripts) {
  check(`${s.name}: sha256Hex`, sha256Hex(s.input), s.expectedSha256);
  check(
    `${s.name}: contentHashForScript`,
    contentHashForScript(s.input),
    s.expectedSha256,
  );
  check(
    `${s.name}: contentHash (legacy)`,
    contentHash(s.input),
    s.expectedSha256,
  );
}

console.log("packages:");
for (const p of fixtures.packages) {
  check(
    `${p.name}: canonicalPackageString`,
    canonicalPackageString(p.input),
    p.expectedCanonical,
  );
  check(
    `${p.name}: contentHashForPackage`,
    contentHashForPackage(p.input),
    p.expectedSha256,
  );
  check(
    `${p.name}: sha256Hex(canonical)`,
    sha256Hex(p.expectedCanonical),
    p.expectedSha256,
  );

  // Key-order independence: rebuild the input with keys in reverse
  // insertion order — canonical form and hash must not change.
  const shuffled = {};
  for (const key of Object.keys(p.input).reverse()) {
    shuffled[key] = p.input[key];
  }
  check(
    `${p.name}: key order does not matter`,
    canonicalPackageString(shuffled),
    p.expectedCanonical,
  );

  // Extra keys are outside the hashed payload: adding another one must
  // not change the hash.
  const withExtra = { ...p.input, postedUrl: "https://example.invalid/x" };
  check(
    `${p.name}: extra keys ignored`,
    contentHashForPackage(withExtra),
    p.expectedSha256,
  );
}

console.log(
  `\n${fixtures.scripts.length} script fixtures, ` +
    `${fixtures.packages.length} package fixtures, ` +
    `${checks} checks: ${checks - failures} passed, ${failures} failed`,
);

if (failures > 0) {
  process.exit(1);
}
console.log("HASH PARITY: ALL PASS");
