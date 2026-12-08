import { DEFAULT_RESEARCH_AREAS, STARTER_PROMPTS } from "./research-defaults";
import type { SupabaseClient } from "./supabase-data";
import type {
  PromptInput,
  PromptTemplate,
  PromptTemplateVersion,
  ReferenceAnalysis,
  ReferenceMetrics,
  ResearchConfig,
  ResearchIdea,
  ResearchReference,
  ResearchRun,
} from "./types";

/**
 * Supabase implementation for the Research Desk + Prompt Library
 * (migration 0009). Called by the dispatchers in lib/data.ts and the
 * server actions in lib/research-actions.ts — pages never touch this
 * module directly. Everything runs on the authenticated server client, so
 * RLS (owner_id = auth.uid()) governs every row; the transactional rules
 * live in the migration's RPCs (request_run, create_job_from_idea,
 * save_prompt_template).
 */

function first<T>(v: T | T[] | null): T | null {
  if (v === null) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

// ---------------------------------------------------------------------------
// Row shapes
// ---------------------------------------------------------------------------

interface ConfigRow {
  id: string;
  channel_id: string | null;
  area: string;
  audience: string;
  topic_terms: string[];
  exclusions: string[];
  max_ideas: number;
  enabled: boolean;
  schedule_enabled: boolean;
  schedule_local_time: string;
  schedule_timezone: string;
  channels: { slug: string } | { slug: string }[] | null;
}

interface RunRow {
  id: string;
  config_id: string;
  trigger: "manual" | "scheduled";
  state: ResearchRun["state"];
  worker_id: string | null;
  started_at: string | null;
  finished_at: string | null;
  sources_processed: number;
  ideas_produced: number;
  error_summary: string | null;
  worker_version: string | null;
  created_at: string;
}

interface ReferenceRow {
  id: string;
  config_id: string | null;
  run_id: string | null;
  source_url: string;
  platform: string;
  title: string | null;
  creator: string | null;
  published_at: string | null;
  retrieved_at: string;
  obtained_via: ResearchReference["obtainedVia"];
  transcript_text: string | null;
  transcript_provenance: ResearchReference["transcriptProvenance"];
  metrics: ReferenceMetrics | null;
  accessibility: ResearchReference["accessibility"];
  owner_notes: string;
  tags: string[];
  status: ResearchReference["status"];
  created_at: string;
}

interface AnalysisRow {
  id: string;
  reference_id: string;
  version: number;
  status: ReferenceAnalysis["status"];
  input_coverage: ReferenceAnalysis["inputCoverage"];
  summary: string | null;
  hook: ReferenceAnalysis["hook"];
  problem: ReferenceAnalysis["problem"];
  development: ReferenceAnalysis["development"];
  cta: ReferenceAnalysis["cta"];
  format_notes: string | null;
  relevance: string | null;
  adaptation_angles: string[];
  limitations: string | null;
  confidence: ReferenceAnalysis["confidence"];
  provider: string | null;
  model: string | null;
  prompt_version: string | null;
  stub: boolean;
  created_at: string;
}

interface IdeaRow {
  id: string;
  config_id: string | null;
  run_id: string | null;
  reference_id: string | null;
  analysis_id: string | null;
  title: string;
  rationale: string;
  suggested_hook: string;
  outline: string;
  format: ResearchIdea["format"];
  claims_status: ResearchIdea["claimsStatus"];
  status: ResearchIdea["status"];
  decision_reason: string | null;
  decided_at: string | null;
  created_job_id: string | null;
  created_at: string;
  channels: { slug: string } | { slug: string }[] | null;
  jobs: { slug: string | null } | { slug: string | null }[] | null;
}

interface PromptRow {
  id: string;
  title: string;
  category: string;
  description: string;
  body: string;
  inputs: PromptInput[] | null;
  tags: string[];
  sends_to_model: boolean;
  current_version: number;
  created_at: string;
  updated_at: string;
}

interface PromptVersionRow extends PromptRow {
  template_id: string;
  version: number;
  edited_by: string | null;
  profiles: { display_name: string } | { display_name: string }[] | null;
}

// ---------------------------------------------------------------------------
// Mappers
// ---------------------------------------------------------------------------

function toConfig(r: ConfigRow): ResearchConfig {
  return {
    id: r.id,
    channelSlug: first(r.channels)?.slug ?? null,
    area: r.area,
    audience: r.audience,
    topicTerms: r.topic_terms ?? [],
    exclusions: r.exclusions ?? [],
    maxIdeas: r.max_ideas,
    enabled: r.enabled,
    scheduleEnabled: r.schedule_enabled,
    scheduleLocalTime: r.schedule_local_time,
    scheduleTimezone: r.schedule_timezone,
  };
}

function toReference(r: ReferenceRow): ResearchReference {
  return {
    id: r.id,
    configId: r.config_id,
    runId: r.run_id,
    sourceUrl: r.source_url,
    platform: r.platform,
    title: r.title,
    creator: r.creator,
    publishedAt: r.published_at,
    retrievedAt: r.retrieved_at,
    obtainedVia: r.obtained_via,
    transcriptText: r.transcript_text,
    transcriptProvenance: r.transcript_provenance,
    metrics: r.metrics,
    accessibility: r.accessibility,
    ownerNotes: r.owner_notes,
    tags: r.tags ?? [],
    status: r.status,
    createdAt: r.created_at,
  };
}

function toAnalysis(r: AnalysisRow): ReferenceAnalysis {
  return {
    id: r.id,
    referenceId: r.reference_id,
    version: r.version,
    status: r.status,
    inputCoverage: r.input_coverage,
    summary: r.summary,
    hook: r.hook,
    problem: r.problem,
    development: r.development,
    cta: r.cta,
    formatNotes: r.format_notes,
    relevance: r.relevance,
    adaptationAngles: r.adaptation_angles ?? [],
    limitations: r.limitations,
    confidence: r.confidence,
    provider: r.provider,
    model: r.model,
    promptVersion: r.prompt_version,
    stub: r.stub,
    createdAt: r.created_at,
  };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export async function sbListResearchConfigs(client: SupabaseClient): Promise<ResearchConfig[]> {
  const { data } = await client
    .from("research_configs")
    .select("*, channels(slug)")
    .order("created_at", { ascending: true });
  return ((data ?? []) as unknown as ConfigRow[]).map(toConfig);
}

export async function sbListResearchRuns(client: SupabaseClient): Promise<ResearchRun[]> {
  const { data } = await client
    .from("research_runs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(25);
  return ((data ?? []) as unknown as RunRow[]).map((r) => ({
    id: r.id,
    configId: r.config_id,
    trigger: r.trigger,
    state: r.state,
    workerId: r.worker_id,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    sourcesProcessed: r.sources_processed,
    ideasProduced: r.ideas_produced,
    errorSummary: r.error_summary,
    workerVersion: r.worker_version,
    createdAt: r.created_at,
  }));
}

export async function sbListReferences(client: SupabaseClient): Promise<ResearchReference[]> {
  const { data } = await client
    .from("research_references")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(100);
  return ((data ?? []) as unknown as ReferenceRow[]).map(toReference);
}

/** Latest analysis per reference (analyses are versioned, never overwritten). */
export async function sbLatestAnalyses(client: SupabaseClient): Promise<Map<string, ReferenceAnalysis>> {
  const { data } = await client
    .from("reference_analyses")
    .select("*")
    .order("version", { ascending: false })
    .limit(200);
  const map = new Map<string, ReferenceAnalysis>();
  for (const row of (data ?? []) as unknown as AnalysisRow[]) {
    if (!map.has(row.reference_id)) map.set(row.reference_id, toAnalysis(row));
  }
  return map;
}

export async function sbListIdeas(client: SupabaseClient): Promise<ResearchIdea[]> {
  const { data } = await client
    .from("research_ideas")
    .select("*, channels(slug), jobs:created_job_id(slug)")
    .order("created_at", { ascending: false })
    .limit(100);
  return ((data ?? []) as unknown as IdeaRow[]).map((r) => ({
    id: r.id,
    configId: r.config_id,
    runId: r.run_id,
    referenceId: r.reference_id,
    analysisId: r.analysis_id,
    channelSlug: first(r.channels)?.slug ?? null,
    title: r.title,
    rationale: r.rationale,
    suggestedHook: r.suggested_hook,
    outline: r.outline,
    format: r.format,
    claimsStatus: r.claims_status,
    status: r.status,
    decisionReason: r.decision_reason,
    decidedAt: r.decided_at,
    createdJobId: first(r.jobs)?.slug ?? null,
    createdAt: r.created_at,
  }));
}

export async function sbListPromptTemplates(client: SupabaseClient): Promise<PromptTemplate[]> {
  const { data } = await client
    .from("prompt_templates")
    .select("*")
    .order("category", { ascending: true })
    .order("title", { ascending: true });
  return ((data ?? []) as unknown as PromptRow[]).map((r) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    description: r.description,
    body: r.body,
    inputs: r.inputs ?? [],
    tags: r.tags ?? [],
    sendsToModel: r.sends_to_model,
    currentVersion: r.current_version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function sbListPromptVersions(
  client: SupabaseClient,
  templateId: string,
): Promise<PromptTemplateVersion[]> {
  const { data } = await client
    .from("prompt_template_versions")
    .select("*, profiles(display_name)")
    .eq("template_id", templateId)
    .order("version", { ascending: false });
  return ((data ?? []) as unknown as PromptVersionRow[]).map((r) => ({
    id: r.id,
    templateId: r.template_id,
    version: r.version,
    title: r.title,
    category: r.category,
    description: r.description,
    body: r.body,
    inputs: r.inputs ?? [],
    tags: r.tags ?? [],
    sendsToModel: r.sends_to_model,
    editedBy: first(r.profiles)?.display_name ?? "",
    createdAt: r.created_at,
  }));
}

// ---------------------------------------------------------------------------
// Writes (owner actions; transactional rules live in the 0009 RPCs)
// ---------------------------------------------------------------------------

export type WriteResult = { ok: true } | { ok: false; error: string };

async function channelIdForSlug(client: SupabaseClient, slug: string | null): Promise<string | null> {
  if (!slug) return null;
  const { data } = await client.from("channels").select("id").eq("slug", slug).maybeSingle();
  return data ? (data as { id: string }).id : null;
}

/** Creates the three default research areas for the owner (idempotent by area). */
export async function sbSeedResearchConfigs(client: SupabaseClient, userId: string): Promise<WriteResult> {
  const existing = await sbListResearchConfigs(client);
  const have = new Set(existing.map((c) => c.area));
  for (const area of DEFAULT_RESEARCH_AREAS) {
    if (have.has(area.area)) continue;
    const channelId = await channelIdForSlug(client, area.channelSlug);
    const { error } = await client.from("research_configs").insert({
      owner_id: userId,
      channel_id: channelId,
      area: area.area,
      audience: area.audience,
      topic_terms: area.topicTerms,
      exclusions: area.exclusions,
      max_ideas: 6,
    });
    if (error) return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function sbUpdateResearchConfig(
  client: SupabaseClient,
  configId: string,
  patch: { channelSlug?: string | null; maxIdeas?: number; enabled?: boolean; audience?: string },
): Promise<WriteResult> {
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.channelSlug !== undefined) update.channel_id = await channelIdForSlug(client, patch.channelSlug);
  if (patch.maxIdeas !== undefined) update.max_ideas = patch.maxIdeas;
  if (patch.enabled !== undefined) update.enabled = patch.enabled;
  if (patch.audience !== undefined) update.audience = patch.audience;
  const { error } = await client.from("research_configs").update(update).eq("id", configId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function sbAddReference(
  client: SupabaseClient,
  userId: string,
  fields: {
    configId: string | null;
    sourceUrl: string;
    platform: string;
    title: string | null;
    creator: string | null;
    transcriptText: string | null;
    transcriptProvenance: ResearchReference["transcriptProvenance"];
    ownerNotes: string;
  },
): Promise<WriteResult & { id?: string }> {
  const { data, error } = await client
    .from("research_references")
    .insert({
      owner_id: userId,
      config_id: fields.configId,
      source_url: fields.sourceUrl,
      platform: fields.platform,
      title: fields.title,
      creator: fields.creator,
      transcript_text: fields.transcriptText,
      transcript_provenance: fields.transcriptProvenance,
      owner_notes: fields.ownerNotes,
      obtained_via: "manual",
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") {
      return { ok: false, error: "That URL is already in your reference library for this research area." };
    }
    return { ok: false, error: error.message };
  }
  return { ok: true, id: (data as { id: string }).id };
}

export async function sbRequestRun(
  client: SupabaseClient,
  configId: string,
  requestId: string,
): Promise<{ ok: true; runId: string; deduplicated: boolean } | { ok: false; error: string }> {
  const { data, error } = await client.rpc("request_run", {
    p_config_id: configId,
    p_request_id: requestId,
    p_trigger: "manual",
  });
  if (error) return { ok: false, error: error.message };
  const r = (data ?? {}) as { run_id?: string; deduplicated?: boolean };
  return { ok: true, runId: r.run_id ?? "", deduplicated: Boolean(r.deduplicated) };
}

export async function sbDecideIdea(
  client: SupabaseClient,
  ideaId: string,
  decision: "saved" | "dismissed" | "proposed",
  reason: string,
  userId: string,
): Promise<WriteResult> {
  const { data: idea, error: readError } = await client
    .from("research_ideas")
    .select("id, reference_id, status")
    .eq("id", ideaId)
    .maybeSingle();
  if (readError) return { ok: false, error: readError.message };
  if (!idea) return { ok: false, error: "Idea not found." };
  const row = idea as { reference_id: string | null; status: string };
  if (row.status === "job_created") {
    return { ok: false, error: "This idea already became a job; its decision is final." };
  }
  const { error } = await client
    .from("research_ideas")
    .update({
      status: decision,
      decision_reason: reason || null,
      decided_by: userId,
      decided_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", ideaId);
  if (error) return { ok: false, error: error.message };
  // Retention rule (owner decision, Dec 7 2026): dismissing an idea
  // deletes the third-party transcript held for it; the analysis and the
  // decision record stay as the audit trail.
  if (decision === "dismissed" && row.reference_id) {
    await client
      .from("research_references")
      .update({ transcript_text: null, transcript_provenance: "none", updated_at: new Date().toISOString() })
      .eq("id", row.reference_id);
  }
  return { ok: true };
}

export async function sbCreateJobFromIdea(
  client: SupabaseClient,
  ideaId: string,
  requestId: string,
): Promise<{ ok: true; jobSlug: string; deduplicated: boolean } | { ok: false; error: string }> {
  const { data, error } = await client.rpc("create_job_from_idea", {
    p_idea_id: ideaId,
    p_request_id: requestId,
  });
  if (error) return { ok: false, error: error.message };
  const r = (data ?? {}) as { job_slug?: string; deduplicated?: boolean };
  return { ok: true, jobSlug: r.job_slug ?? "", deduplicated: Boolean(r.deduplicated) };
}

export async function sbSavePromptTemplate(
  client: SupabaseClient,
  args: {
    templateId: string | null;
    title: string;
    category: string;
    description: string;
    body: string;
    inputs: PromptInput[];
    tags: string[];
    sendsToModel: boolean;
  },
): Promise<{ ok: true; templateId: string; version: number } | { ok: false; error: string }> {
  const { data, error } = await client.rpc("save_prompt_template", {
    p_template_id: args.templateId,
    p_title: args.title,
    p_category: args.category,
    p_description: args.description,
    p_body: args.body,
    p_inputs: args.inputs,
    p_tags: args.tags,
    p_sends_to_model: args.sendsToModel,
  });
  if (error) return { ok: false, error: error.message };
  const r = (data ?? {}) as { template_id?: string; version?: number };
  return { ok: true, templateId: r.template_id ?? "", version: r.version ?? 1 };
}

export async function sbDeletePromptTemplate(client: SupabaseClient, templateId: string): Promise<WriteResult> {
  const { error } = await client.from("prompt_templates").delete().eq("id", templateId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

/** Seeds the starter templates via the save RPC (idempotent: no-op when the library is non-empty). */
export async function sbSeedPromptTemplates(client: SupabaseClient): Promise<WriteResult> {
  const existing = await sbListPromptTemplates(client);
  if (existing.length > 0) return { ok: true };
  for (const p of STARTER_PROMPTS) {
    const res = await sbSavePromptTemplate(client, {
      templateId: null,
      title: p.title,
      category: p.category,
      description: p.description,
      body: p.body,
      inputs: p.inputs,
      tags: p.tags,
      sendsToModel: p.sendsToModel,
    });
    if (!res.ok) return res;
  }
  return { ok: true };
}
