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
 *   NEXT_PUBLIC_SUPABASE_ANON_KEY  the project's public anon key. Only
 *                              used when the service key arrives as an
 *                              hsurr: surrogate (the secure connector
 *                              runner, custom.supabase-studio-service):
 *                              the surrogate is swapped only inside the
 *                              Authorization header, so the anon key
 *                              rides as the gateway's apikey header and
 *                              the service role still comes from
 *                              Authorization. See serviceFetch below.
 *   LLM_API_KEY / LLM_BASE_URL / LLM_MODEL (or OPENAI_API_KEY) — the
 *                              drafting provider config. When no LLM key
 *                              is in the env, the worker reads the
 *                              SenseNova worker key from the
 *                              worker_secrets table (migration 0011,
 *                              service-role only) in-process and defaults
 *                              LLM_BASE_URL / LLM_MODEL to SenseNova
 *                              unless the env sets them. The key is never
 *                              printed, logged, or written anywhere.
 *                              With no key from either source the
 *                              deterministic stub answers and every
 *                              analysis is labelled stub.
 *
 * Preferred run path (no key ever touches a file or a log):
 *   python3 ~/workspace/custom-connectors/custom.supabase-studio-service/bin/studio_service.py \
 *     exec -- node scripts/research-worker.mjs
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
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.error(
    "research-worker: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set. Nothing was run.",
  );
  process.exit(1);
}

/**
 * Fetch wrapper for surrogate-delivered service keys — the same pattern
 * as scripts/package-preview.mjs. Supabase's gateway demands an `apikey`
 * header as well as `Authorization`; the connector egress layer swaps an
 * hsurr: surrogate only inside `Authorization` and strips it from any
 * other header, so a surrogate sent as apikey never arrives. Sending the
 * project's public anon key as apikey (a browser-shipped value, not a
 * secret) satisfies the gateway while the Authorization header carries
 * the service role, which is where PostgREST takes the role from. Only
 * used when the service key is a surrogate; a real key in env keeps the
 * stock behaviour.
 */
function serviceFetch(serviceKey, anonKey) {
  return (input, init = {}) => {
    const headers = new Headers(
      init.headers ?? (input && typeof input === "object" ? input.headers : undefined),
    );
    headers.set("apikey", anonKey);
    headers.set("Authorization", `Bearer ${serviceKey}`);
    return fetch(input, { ...init, headers });
  };
}

const surrogateMode = Boolean(anonKey && key.startsWith("hsurr:"));
const service = createClient(url, key, {
  auth: { persistSession: false },
  ...(surrogateMode ? { global: { fetch: serviceFetch(key, anonKey) } } : {}),
});

// ---------------------------------------------------------------------------
// LLM key sourcing. Env wins. With no env key, fall back to the SenseNova
// worker key Muhammad stored in worker_secrets (migration 0011; RLS on,
// no policies — only this service-role connection can read it). The value
// is held in process memory only: never printed, logged, or written.
// ---------------------------------------------------------------------------

const SENSENOVA_BASE_URL = "https://token.sensenova.ai/v1";
const SENSENOVA_MODEL = "sensenova-6.8-flash-lite";

if (!process.env.LLM_API_KEY && !process.env.OPENAI_API_KEY) {
  const { data, error } = await service
    .from("worker_secrets")
    .select("secret")
    .eq("name", "sensenova_api_key")
    .maybeSingle();
  if (!error && data && typeof data.secret === "string" && data.secret) {
    process.env.LLM_API_KEY = data.secret;
    if (!process.env.LLM_BASE_URL) process.env.LLM_BASE_URL = SENSENOVA_BASE_URL;
    if (!process.env.LLM_MODEL) process.env.LLM_MODEL = SENSENOVA_MODEL;
    console.log(
      "research-worker: LLM key sourced from worker_secrets (SenseNova worker key); " +
        "base URL and model default to SenseNova unless the env sets them.",
    );
  } else {
    console.log(
      "research-worker: no LLM key in env or worker_secrets — analyses will come from the labelled stub.",
    );
  }
}

const idArg = process.argv.indexOf("--worker-id");
const workerId = idArg >= 0 ? process.argv[idArg + 1] : `ren-worker-${process.pid}`;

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
