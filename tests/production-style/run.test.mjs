#!/usr/bin/env node
/**
 * Production-style suite (Dec 8, 2026): the per-job production style
 * (lib/production-styles.ts + migration 0012) — library values, the house
 * default, stored-value coercion, the picker copy Muhammad approved, and
 * the load-bearing guarantee: CHANGING THE STYLE NEVER VOIDS AN APPROVAL.
 *
 * The guarantee is structural, and this suite proves it at the level it
 * lives: the script hash is a function of the script text alone and the
 * package hash of exactly the 7 PackageInfo fields (lib/hash.ts), so a
 * job's style cannot enter either hash input. The suite recomputes the
 * approval state exactly as lib/data.ts getApprovalState does (current =
 * latest decision approved AND its contentHash equals the current hash)
 * before and after a style flip, and includes sensitivity controls —
 * script/package edits DO flip the state to void — so the invariance is
 * not vacuous. The database half of the same guarantee (a style UPDATE
 * touches neither script text nor approval rows; CHECK constraint; column
 * default) is asserted live by tests/production-style/assert-0012.sql.
 *
 * Plain node, same pattern as tests/hash-parity. Run via npm test.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_PRODUCTION_STYLE,
  PRODUCTION_STYLES,
  isProductionStyle,
  productionStyleInfo,
  toProductionStyle,
} from "../../lib/production-styles.ts";
import { contentHashForPackage, contentHashForScript } from "../../lib/hash.ts";

let failures = 0;
function check(label, cond) {
  if (cond) console.log(`ok - ${label}`);
  else { failures++; console.log(`FAIL - ${label}`); }
}

// --- The library -----------------------------------------------------------
check("exactly two styles", PRODUCTION_STYLES.length === 2);
check(
  "style ids are the migration's allowed values",
  PRODUCTION_STYLES.map((s) => s.id).join(",") === "lively_presenter,screen_led",
);
check("house default is lively_presenter", DEFAULT_PRODUCTION_STYLE === "lively_presenter");
check("isProductionStyle accepts both", isProductionStyle("lively_presenter") && isProductionStyle("screen_led"));
check(
  "isProductionStyle rejects everything else",
  !isProductionStyle("cinematic") && !isProductionStyle("") && !isProductionStyle(null) && !isProductionStyle(undefined),
);
check("unset coerces to the house default", toProductionStyle(null) === "lively_presenter");
check("garbage coerces to the house default", toProductionStyle("bogus") === "lively_presenter");
check("stored values pass through", toProductionStyle("screen_led") === "screen_led");
check(
  "picker copy matches the approved cards",
  productionStyleInfo("lively_presenter").pickerDetail === "You stay on screen, animated panel beside you" &&
    productionStyleInfo("screen_led").pickerDetail === "Full-screen footage, you bookend it",
);

// --- Migration drift guard: code library and DB constraint stay in step ---
const migration = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../supabase/migrations/0012_production_style.sql"),
  "utf8",
);
check("migration allows lively_presenter", migration.includes("'lively_presenter'"));
check("migration allows screen_led", migration.includes("'screen_led'"));
check("migration default is lively_presenter", migration.includes("set default 'lively_presenter'"));

// --- The no-void guarantee --------------------------------------------------
const pkg = {
  title: "From Invoices to CRA",
  description: "d",
  captionsReady: true,
  durationSec: 347,
  creditCost: 60,
  creditBreakdown: "Speech 20 · Avatar 40",
  coverCard: "cover.png",
};
const job = {
  scriptText: "S1 — Hook. [PANEL: phrase | You approve first.] The script.",
  packageInfo: pkg,
  productionStyle: "lively_presenter",
};
// The approval-state rule, exactly as lib/data.ts getApprovalState applies it.
function approvalCurrent(j, stage, approval) {
  const currentHash =
    stage === "script" ? contentHashForScript(j.scriptText) : contentHashForPackage(j.packageInfo);
  return approval.decision === "approved" && approval.contentHash === currentHash;
}
const scriptApproval = { decision: "approved", contentHash: contentHashForScript(job.scriptText) };
const packageApproval = { decision: "approved", contentHash: contentHashForPackage(job.packageInfo) };
check("baseline: script approval current", approvalCurrent(job, "script", scriptApproval));
check("baseline: package approval current", approvalCurrent(job, "package", packageApproval));

const flipped = { ...job, productionStyle: "screen_led" };
check("style flip keeps Tap 1 current", approvalCurrent(flipped, "script", scriptApproval));
check("style flip keeps Tap 2 current", approvalCurrent(flipped, "package", packageApproval));
check(
  "hash inputs are style-blind",
  contentHashForScript(flipped.scriptText) === scriptApproval.contentHash &&
    contentHashForPackage(flipped.packageInfo) === packageApproval.contentHash,
);

// Sensitivity controls: real content edits MUST void — otherwise the
// invariance above proves nothing.
check(
  "control: a script edit voids Tap 1",
  !approvalCurrent({ ...job, scriptText: job.scriptText + " edited" }, "script", scriptApproval),
);
check(
  "control: a package edit voids Tap 2",
  !approvalCurrent({ ...job, packageInfo: { ...pkg, creditCost: 61 } }, "package", packageApproval),
);

if (failures) {
  console.log(`\nproduction-style: ${failures} FAILURE(S)`);
  process.exit(1);
}
console.log("\nproduction-style: ALL PASS");
