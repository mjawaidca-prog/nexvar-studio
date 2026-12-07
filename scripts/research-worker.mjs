#!/usr/bin/env node
/**
 * Research Desk worker — the minimal Ren client (combined brief §9).
 *
 * Processes every QUEUED research run through the migration-0009 worker
 * contract (claim → analyze → submit). This is the ONLY way research runs
 * move; the web app never analyzes anything itself.
 *
 * Env (server-side only, never commit values):
 *   NEXT_PUBLIC_SUPABASE_URL   the Studio project URL
 *   SUPABASE_SERVICE_ROLE_KEY  service-role key (bypasses RLS by design;
 *                              the worker RPCs are the actual contract)
 *   LLM_API_KEY / LLM_BASE_URL / LLM_MODEL (or OPENAI_API_KEY) — optional;
 *                              without a key the deterministic stub answers
 *                              and every analysis is labelled stub.
 *
 * Usage:  node scripts/research-worker.mjs [--worker-id ren-vm-1]
 * Exit 0 when every queued run reached a terminal state (completed,
 * partial, or honestly failed); 1 on a listing/connection failure.
 */

import { register } from "node:module";
register("../tests/agents-llm/loader.mjs", import.meta.url);

const { createClient } = await import("@supabase/supabase-js");
const { runQueuedResearchRuns, RESEARCH_WORKER_VERSION } = await import(
  "../lib/agents/research-worker.ts"
);

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error(
    "research-worker: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set. Nothing was run.",
  );
  process.exit(1);
}

const idArg = process.argv.indexOf("--worker-id");
const workerId = idArg >= 0 ? process.argv[idArg + 1] : `ren-worker-${process.pid}`;

const service = createClient(url, key, { auth: { persistSession: false } });
console.log(`research-worker ${RESEARCH_WORKER_VERSION} running as ${workerId}`);

try {
  const outcomes = await runQueuedResearchRuns(service, workerId);
  if (outcomes.length === 0) console.log("No queued research runs.");
  for (const o of outcomes) {
    console.log(
      `run ${o.runId}: ${o.outcome} — ${o.sourcesProcessed} source(s), ${o.ideasProduced} idea(s). ${o.detail}`,
    );
  }
  process.exit(0);
} catch (err) {
  console.error(`research-worker: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
