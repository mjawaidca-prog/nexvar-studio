#!/usr/bin/env node
/**
 * Research Desk — viral discovery (owner-approved Dec 8, 2026).
 *
 * The discovery sibling of scripts/research-worker.mjs. For the
 * "Viral topics" research area it:
 *   1. scans YouTube with yt-dlp (`ytsearch`) across the config's
 *      topic_terms — the terms double as the area's search phrases;
 *   2. ranks candidates by OBSERVED view count and velocity
 *      (views per day since upload, from a full metadata fetch);
 *   3. registers the top few as research_references
 *      (obtained_via = 'youtube_research', metrics observed with a
 *      timestamp — absent metrics are unknown, never invented);
 *   4. fetches public captions where YouTube offers them
 *      (transcript_provenance = 'public_captions'); where none exist
 *      the reference stays metadata-only and the analysis says so;
 *   5. requests a manual run through the request_run RPC and, unless
 *      --no-process is given, runs the standard research worker to
 *      process it. The worker contract is untouched: discovery only
 *      ADDS pending references and requests the run.
 *
 * Governance (brief §3/§5): references are FORMAT/structure sources.
 * Their claims are never treated as verified; ideas come out of the
 * analyzer labelled claims-unverified, exactly like manual references.
 *
 * Env: same as research-worker.mjs (NEXT_PUBLIC_SUPABASE_URL,
 * SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SUPABASE_ANON_KEY for the
 * surrogate runner). yt-dlp is resolved from YT_DLP_BIN, then
 * ~/workspace/tools/yt-dlp-venv/bin/yt-dlp, then PATH.
 *
 * Preferred run path:
 *   python3 ~/workspace/custom-connectors/custom.supabase-studio-service/bin/studio_service.py \
 *     exec -- node scripts/research-discover.mjs
 *
 * Usage: node scripts/research-discover.mjs [--area "Viral topics"]
 *        [--keep 4] [--per-query 8] [--max-age-days 180] [--no-process]
 * Exit 0 on success (including "nothing new worth registering");
 * 1 on a connection/config/discovery failure.
 */

import { execFile, spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

const { createClient } = await import("@supabase/supabase-js");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.error(
    "research-discover: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set. Nothing was run.",
  );
  process.exit(1);
}

/** Same surrogate fetch wrapper as scripts/research-worker.mjs. */
function serviceFetch(serviceKey, anon) {
  return (input, init = {}) => {
    const headers = new Headers(
      init.headers ?? (input && typeof input === "object" ? input.headers : undefined),
    );
    headers.set("apikey", anon);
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
// Args
// ---------------------------------------------------------------------------

function argValue(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const AREA = argValue("--area", "Viral topics");
const KEEP = Math.max(1, parseInt(argValue("--keep", "4"), 10) || 4);
const PER_QUERY = Math.max(1, parseInt(argValue("--per-query", "8"), 10) || 8);
const MAX_AGE_DAYS = Math.max(1, parseInt(argValue("--max-age-days", "180"), 10) || 180);
const MIN_VIEWS = 10_000;
const NO_PROCESS = process.argv.includes("--no-process");

const YT_DLP =
  process.env.YT_DLP_BIN ||
  [join(homedir(), "workspace/tools/yt-dlp-venv/bin/yt-dlp"), "yt-dlp"].find((p) =>
    p === "yt-dlp" ? true : existsSync(p),
  );

async function ytDlp(args, timeoutMs = 90_000) {
  const { stdout } = await execFileP(YT_DLP, args, {
    timeout: timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env },
  });
  return stdout;
}

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

async function searchQuery(term) {
  const out = await ytDlp(["--flat-playlist", "--dump-json", "--no-warnings", `ytsearch${PER_QUERY}:${term}`]);
  const hits = [];
  for (const line of out.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    try {
      const j = JSON.parse(t);
      if (j.id && typeof j.view_count === "number") {
        hits.push({
          id: j.id,
          url: `https://www.youtube.com/watch?v=${j.id}`,
          title: j.title ?? "(untitled)",
          creator: j.channel ?? j.uploader ?? null,
          views: j.view_count,
          query: term,
        });
      }
    } catch {
      /* skip unparseable lines */
    }
  }
  return hits;
}

async function fullInfo(candidate) {
  const out = await ytDlp(["--dump-json", "--no-download", "--no-warnings", candidate.url]);
  const j = JSON.parse(out);
  const upload = typeof j.upload_date === "string" && /^\d{8}$/.test(j.upload_date)
    ? new Date(Date.UTC(+j.upload_date.slice(0, 4), +j.upload_date.slice(4, 6) - 1, +j.upload_date.slice(6, 8)))
    : null;
  const ageDays = upload ? Math.max(1, (Date.now() - upload.getTime()) / 86_400_000) : null;
  return {
    ...candidate,
    title: j.title ?? candidate.title,
    creator: j.channel ?? j.uploader ?? candidate.creator,
    views: typeof j.view_count === "number" ? j.view_count : candidate.views,
    likes: typeof j.like_count === "number" ? j.like_count : null,
    comments: typeof j.comment_count === "number" ? j.comment_count : null,
    publishedAt: upload ? upload.toISOString() : null,
    ageDays,
    velocity: ageDays ? Math.round((typeof j.view_count === "number" ? j.view_count : candidate.views) / ageDays) : null,
  };
}

function vttToText(vtt) {
  const lines = [];
  for (const raw of vtt.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("WEBVTT") || line.includes("-->") || /^(Kind|Language):/.test(line)) continue;
    const text = line.replace(/<[^>]+>/g, "").trim();
    if (text && lines[lines.length - 1] !== text) lines.push(text);
  }
  return lines.join(" ").replace(/\s+/g, " ").trim();
}

async function fetchTranscript(candidate) {
  const dir = await mkdtemp(join(tmpdir(), "viral-subs-"));
  try {
    await ytDlp(
      ["--write-subs", "--write-auto-subs", "--sub-langs", "en.*", "--sub-format", "vtt",
       "--skip-download", "--no-warnings", "-o", join(dir, "%(id)s.%(ext)s"), candidate.url],
      120_000,
    );
    const files = (await readdir(dir)).filter((f) => f.endsWith(".vtt"));
    if (!files.length) return null;
    files.sort();
    const text = vttToText(await readFile(join(dir, files[0]), "utf8"));
    return text.length >= 200 ? text.slice(0, 100_000) : null;
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const { data: config, error: cfgError } = await service
  .from("research_configs")
  .select("id, owner_id, area, topic_terms, max_ideas, enabled")
  .eq("area", AREA)
  .maybeSingle();
if (cfgError || !config) {
  console.error(`research-discover: config "${AREA}" not found (${cfgError?.message ?? "no row"}). Nothing was run.`);
  process.exit(1);
}
if (!config.enabled) {
  console.error(`research-discover: config "${AREA}" is disabled. Nothing was run.`);
  process.exit(1);
}
const terms = config.topic_terms ?? [];
if (!terms.length) {
  console.error("research-discover: config has no topic_terms to search. Nothing was run.");
  process.exit(1);
}

console.log(`research-discover: scanning YouTube for "${AREA}" across ${terms.length} search phrases…`);
const byId = new Map();
for (const term of terms) {
  try {
    const hits = await searchQuery(term);
    for (const h of hits) if (!byId.has(h.id)) byId.set(h.id, h);
    console.log(`  "${term}": ${hits.length} hits`);
  } catch (err) {
    console.log(`  "${term}": search failed (${err instanceof Error ? err.message.split("\n")[0] : String(err)})`);
  }
}
const scanned = [...byId.values()];
console.log(`research-discover: ${scanned.length} unique candidates scanned.`);

// Full metadata for the strongest candidates, then rank by velocity.
const shortlist = scanned.sort((a, b) => b.views - a.views).slice(0, 15);
const enriched = [];
for (const c of shortlist) {
  try {
    enriched.push(await fullInfo(c));
  } catch {
    console.log(`  metadata fetch failed for ${c.url} — dropped`);
  }
}
const eligible = enriched
  .filter((c) => c.views >= MIN_VIEWS && c.ageDays !== null && c.ageDays <= MAX_AGE_DAYS && c.velocity !== null)
  .sort((a, b) => (b.velocity ?? 0) - (a.velocity ?? 0) || b.views - a.views);
console.log("research-discover: ranked candidates (views/day · views · age):");
for (const c of eligible) {
  console.log(`  ${c.velocity}/day · ${c.views} views · ${Math.round(c.ageDays)}d · ${c.title} [${c.query}]`);
}
const kept = eligible.slice(0, KEEP);
if (!kept.length) {
  console.log("research-discover: no candidate cleared the view/velocity floor. Nothing registered, no run requested.");
  process.exit(0);
}

// Skip anything this config already holds (unique owner+config+url).
const { data: existing } = await service
  .from("research_references")
  .select("source_url")
  .eq("config_id", config.id);
const have = new Set((existing ?? []).map((r) => r.source_url));

const observedAt = new Date().toISOString();
let registered = 0;
for (const c of kept) {
  if (have.has(c.url)) {
    console.log(`  already registered, skipping: ${c.title}`);
    continue;
  }
  const transcript = await fetchTranscript(c);
  const metrics = { views: c.views, observedAt };
  if (c.likes !== null) metrics.likes = c.likes;
  if (c.comments !== null) metrics.comments = c.comments;
  const { error } = await service.from("research_references").insert({
    owner_id: config.owner_id,
    config_id: config.id,
    source_url: c.url,
    platform: "youtube",
    title: c.title,
    creator: c.creator,
    published_at: c.publishedAt,
    obtained_via: "youtube_research",
    transcript_text: transcript,
    transcript_provenance: transcript ? "public_captions" : "none",
    metrics,
    accessibility: "accessible",
    tags: ["viral-discovery", `query:${c.query}`, `velocity:${c.velocity}/day`],
  });
  if (error) {
    console.log(`  insert failed for ${c.url}: ${error.message}`);
    continue;
  }
  registered += 1;
  console.log(
    `  registered: ${c.title} — ${c.views} views, ~${c.velocity}/day, transcript ${transcript ? `${transcript.length} chars (public captions)` : "none (metadata only)"}`,
  );
}
if (!registered) {
  console.log("research-discover: nothing new registered. No run requested.");
  process.exit(0);
}

// Request the run through the normal RPC, then hand over to the worker.
const requestId = `viral-discovery-${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 8)}`;
const { data: runReq, error: runError } = await service.rpc("request_run", {
  p_config_id: config.id,
  p_request_id: requestId,
  p_trigger: "manual",
});
if (runError) {
  console.error(`research-discover: references registered but request_run failed: ${runError.message}`);
  process.exit(1);
}
console.log(`research-discover: run requested — ${JSON.stringify(runReq)}`);

if (NO_PROCESS) {
  console.log("research-discover: --no-process given. Run scripts/research-worker.mjs to process the queue.");
  process.exit(0);
}

console.log("research-discover: handing over to scripts/research-worker.mjs…");
const child = spawn(process.execPath, ["scripts/research-worker.mjs"], { stdio: "inherit", env: process.env });
child.on("exit", (code) => process.exit(code ?? 1));
