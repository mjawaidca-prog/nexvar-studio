#!/usr/bin/env node
/**
 * Runs every test suite under tests/ (each is a plain-node run.test.mjs,
 * executed against the real TypeScript sources via Node's type stripping —
 * Node >= 23.6 / 24, matching the declared engine).
 *
 *     npm test
 *
 * Exit code 0 only when every suite passes. The SQL assertion suites
 * under tests/approval-gates/ are NOT run here: they need a live Supabase
 * project and are executed through the Management API (see their headers).
 */
import { readdirSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const suites = readdirSync(join(root, "tests"), { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(root, "tests", d.name, "run.test.mjs")))
  .map((d) => d.name)
  .sort();

let failed = 0;
for (const suite of suites) {
  console.log(`\n=== tests/${suite} ===`);
  const result = spawnSync(process.execPath, [join(root, "tests", suite, "run.test.mjs")], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    failed += 1;
    console.log(`--- tests/${suite}: FAILED (exit ${result.status})`);
  }
}

console.log(`\n${suites.length - failed}/${suites.length} suites passed.`);
process.exit(failed === 0 ? 0 : 1);
