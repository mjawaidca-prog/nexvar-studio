// Overview "decisions first" suite (Dec 7, 2026): the awaiting-attention
// selection that leads the Overview page — only script_review (Tap 1) and
// package_review (Tap 2) jobs, Tap 1 group first, queue order preserved
// within each group, correct review routes/labels, and an empty result
// when nothing waits (which is what lets the Research hero take the top
// spot). Plain node, same pattern as tests/research-desk. Run via npm test.
import { register } from "node:module";
register("./loader.mjs", import.meta.url);

const { awaitingAttention } = await import("../../lib/overview.ts");

let failures = 0;
function check(label, cond) {
  if (cond) console.log(`ok - ${label}`);
  else { failures++; console.log(`FAIL - ${label}`); }
}

const job = (id, status) => ({
  id,
  title: `Job ${id}`,
  channelSlug: "academy",
  status,
});

// Selection: only the two review statuses are awaiting a tap.
const mixed = [
  job("a", "queued"),
  job("b", "script_review"),
  job("c", "in_production"),
  job("d", "package_review"),
  job("e", "changes_requested"),
  job("f", "script_approved"),
  job("g", "package_approved"),
  job("h", "posted"),
];
const items = awaitingAttention(mixed);
check("only review-status jobs selected", items.map((i) => i.jobId).join(",") === "b,d");
check("tap numbers assigned", items[0].tap === 1 && items[1].tap === 2);

// Ordering: Tap 1 group leads even when the queue interleaves the stages,
// and queue order is preserved inside each group.
const interleaved = [
  job("p1", "package_review"),
  job("s1", "script_review"),
  job("p2", "package_review"),
  job("s2", "script_review"),
];
check(
  "tap 1 group first, stable within groups",
  awaitingAttention(interleaved).map((i) => i.jobId).join(",") === "s1,s2,p1,p2",
);

// Routes and labels point at the existing review screens.
const [tap1, tap2] = awaitingAttention([job("x", "script_review"), job("y", "package_review")]);
check("tap 1 route", tap1.reviewHref === "/jobs/x/script");
check("tap 1 button", tap1.reviewLabel === "Review script");
check("tap 1 badge", tap1.tapLabel === "Tap 1 — script");
check("tap 2 route", tap2.reviewHref === "/jobs/y/package");
check("tap 2 button", tap2.reviewLabel === "Review package");
check("tap 2 badge", tap2.tapLabel === "Tap 2 — package");
check("title and channel carried through", tap1.title === "Job x" && tap1.channelSlug === "academy");

// Empty state: nothing waiting -> no items (the page then renders no
// decisions section and the Research hero leads).
check("no jobs -> empty", awaitingAttention([]).length === 0);
check(
  "no review jobs -> empty",
  awaitingAttention([job("a", "queued"), job("b", "posted")]).length === 0,
);

if (failures > 0) {
  console.log(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll overview checks passed.");
