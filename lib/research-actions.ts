"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "./auth";
import { parsePromptInputs, parseTags } from "./prompts";
import {
  sbAddReference,
  sbCreateJobFromIdea,
  sbDecideIdea,
  sbDeletePromptTemplate,
  sbRequestRun,
  sbSavePromptTemplate,
  sbSeedPromptTemplates,
  sbSeedResearchConfigs,
  sbUpdateResearchConfig,
} from "./research-data";
import { getStore, nextId } from "./store";
import { getSupabaseBackend } from "./supabase-data";
import { validateReferenceUrl } from "./url-safety";
import type { JobKind, ResearchIdeaFormat } from "./types";

/**
 * Server actions for the Research Desk + Prompt Library (migration 0009).
 *
 * Same dispatcher discipline as lib/actions.ts: Supabase mode goes through
 * lib/research-data.ts (RLS + the 0009 RPCs carry the rules); mock mode
 * mirrors the same rules against the in-memory store. In Supabase mode a
 * signed-in user is REQUIRED — without one the action redirects to
 * sign-in rather than writing as nobody. Errors are surfaced back to the
 * page via ?error= (never swallowed).
 */

const RESEARCH = "/research";
const PROMPTS = "/prompts";

function back(path: string, params: Record<string, string>): never {
  const qs = new URLSearchParams(params).toString();
  redirect(qs ? `${path}?${qs}` : path);
}

async function requireSbUser(next: string) {
  const user = await getCurrentUser();
  if (!user) redirect(`/signin?next=${encodeURIComponent(next)}`);
  return user;
}

function refreshResearch() {
  revalidatePath(RESEARCH);
  revalidatePath("/");
  revalidatePath("/inbox");
}

// ---------------------------------------------------------------------------
// Research configs
// ---------------------------------------------------------------------------

export async function seedResearchConfigs() {
  const sb = await getSupabaseBackend();
  if (sb) {
    const user = await requireSbUser(RESEARCH);
    const res = await sbSeedResearchConfigs(sb, user.id);
    if (!res.ok) back(RESEARCH, { error: res.error });
  }
  refreshResearch();
  back(RESEARCH, { notice: "Research areas are ready." });
}

export async function updateResearchConfig(formData: FormData) {
  const configId = String(formData.get("configId") ?? "");
  if (!configId) return;
  const channelRaw = String(formData.get("channelSlug") ?? "");
  const maxIdeas = Math.min(24, Math.max(1, Number(formData.get("maxIdeas") ?? 6) || 6));
  const enabled = formData.get("enabled") === "on";
  const audience = String(formData.get("audience") ?? "").trim();

  const sb = await getSupabaseBackend();
  if (sb) {
    await requireSbUser(RESEARCH);
    const res = await sbUpdateResearchConfig(sb, configId, {
      channelSlug: channelRaw === "" ? null : channelRaw,
      maxIdeas,
      enabled,
      audience,
    });
    if (!res.ok) back(RESEARCH, { error: res.error });
  } else {
    const cfg = getStore().researchConfigs.find((c) => c.id === configId);
    if (cfg) {
      cfg.channelSlug = channelRaw === "" ? null : channelRaw;
      cfg.maxIdeas = maxIdeas;
      cfg.enabled = enabled;
      cfg.audience = audience;
    }
  }
  refreshResearch();
  back(RESEARCH, { notice: "Research area updated." });
}

// ---------------------------------------------------------------------------
// References
// ---------------------------------------------------------------------------

export async function addReference(formData: FormData) {
  const configId = String(formData.get("configId") ?? "") || null;
  const check = validateReferenceUrl(String(formData.get("sourceUrl") ?? ""));
  if (!check.ok) back(RESEARCH, { error: check.error });
  const title = String(formData.get("title") ?? "").trim() || null;
  const creator = String(formData.get("creator") ?? "").trim() || null;
  const transcript = String(formData.get("transcript") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim();
  if (transcript.length > 20_000) back(RESEARCH, { error: "Transcript is too long (max 20,000 characters)." });

  const sb = await getSupabaseBackend();
  if (sb) {
    const user = await requireSbUser(RESEARCH);
    const res = await sbAddReference(sb, user.id, {
      configId,
      sourceUrl: check.url,
      platform: check.platform,
      title,
      creator,
      transcriptText: transcript || null,
      transcriptProvenance: transcript ? "owner_supplied" : "none",
      ownerNotes: notes,
    });
    if (!res.ok) back(RESEARCH, { error: res.error });
  } else {
    const store = getStore();
    if (
      store.researchReferences.some(
        (r) => r.sourceUrl === check.url && r.configId === configId,
      )
    ) {
      back(RESEARCH, { error: "That URL is already in your reference library for this research area." });
    }
    store.researchReferences.unshift({
      id: nextId(store, "ref"),
      configId,
      runId: null,
      sourceUrl: check.url,
      platform: check.platform,
      title,
      creator,
      publishedAt: null,
      retrievedAt: new Date().toISOString(),
      obtainedVia: "manual",
      transcriptText: transcript || null,
      transcriptProvenance: transcript ? "owner_supplied" : "none",
      metrics: null,
      accessibility: "unknown",
      ownerNotes: notes,
      tags: [],
      status: "pending",
      createdAt: new Date().toISOString(),
    });
  }
  refreshResearch();
  back(RESEARCH, { notice: "Reference saved. It will be analyzed on the next research run." });
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

export async function requestResearchRun(formData: FormData) {
  const configId = String(formData.get("configId") ?? "");
  if (!configId) return;
  const requestId = randomUUID();

  const sb = await getSupabaseBackend();
  if (sb) {
    await requireSbUser(RESEARCH);
    const res = await sbRequestRun(sb, configId, requestId);
    if (!res.ok) back(RESEARCH, { error: res.error });
  } else {
    const store = getStore();
    const cfg = store.researchConfigs.find((c) => c.id === configId);
    if (!cfg) back(RESEARCH, { error: "Research area not found." });
    if (!cfg.enabled) back(RESEARCH, { error: `Research area "${cfg.area}" is disabled.` });
    store.researchRuns.unshift({
      id: nextId(store, "run"),
      configId,
      trigger: "manual",
      state: "queued",
      workerId: null,
      startedAt: null,
      finishedAt: null,
      sourcesProcessed: 0,
      ideasProduced: 0,
      errorSummary: null,
      workerVersion: null,
      createdAt: new Date().toISOString(),
    });
  }
  refreshResearch();
  back(RESEARCH, {
    notice: "Research run queued. The research worker (Ren) picks queued runs up from the execution plane — it has not run yet.",
  });
}

// ---------------------------------------------------------------------------
// Ideas
// ---------------------------------------------------------------------------

export async function decideIdea(formData: FormData) {
  const ideaId = String(formData.get("ideaId") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!ideaId || !["saved", "dismissed", "proposed"].includes(decision)) return;
  const d = decision as "saved" | "dismissed" | "proposed";

  const sb = await getSupabaseBackend();
  if (sb) {
    const user = await requireSbUser(RESEARCH);
    const res = await sbDecideIdea(sb, ideaId, d, reason, user.id);
    if (!res.ok) back(RESEARCH, { error: res.error });
  } else {
    const store = getStore();
    const idea = store.researchIdeas.find((i) => i.id === ideaId);
    if (!idea) back(RESEARCH, { error: "Idea not found." });
    if (idea.status === "job_created") {
      back(RESEARCH, { error: "This idea already became a job; its decision is final." });
    }
    idea.status = d;
    idea.decisionReason = reason || null;
    idea.decidedAt = new Date().toISOString();
    if (d === "dismissed" && idea.referenceId) {
      const ref = store.researchReferences.find((r) => r.id === idea.referenceId);
      if (ref) {
        ref.transcriptText = null;
        ref.transcriptProvenance = "none";
      }
    }
  }
  refreshResearch();
  back(RESEARCH, { notice: `Idea ${d === "proposed" ? "returned to the list" : d}.` });
}

const FORMAT_TO_KIND: Record<ResearchIdeaFormat, JobKind> = {
  short: "marketing_short",
  lesson: "lesson",
  training: "training_episode",
  promo: "promo",
};

function slugifyTitle(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "job";
}

export async function createJobFromIdea(formData: FormData) {
  const ideaId = String(formData.get("ideaId") ?? "");
  if (!ideaId) return;

  const sb = await getSupabaseBackend();
  if (sb) {
    await requireSbUser(RESEARCH);
    const res = await sbCreateJobFromIdea(sb, ideaId, randomUUID());
    if (!res.ok) back(RESEARCH, { error: res.error });
    refreshResearch();
    back(RESEARCH, { jobCreated: res.jobSlug });
  }

  const store = getStore();
  const idea = store.researchIdeas.find((i) => i.id === ideaId);
  if (!idea) back(RESEARCH, { error: "Idea not found." });
  if (idea.createdJobId) back(RESEARCH, { jobCreated: idea.createdJobId });
  if (idea.status === "dismissed") {
    back(RESEARCH, { error: "A dismissed idea cannot become a job — save it again first." });
  }
  if (!idea.channelSlug) {
    back(RESEARCH, { error: "This idea has no target channel yet — set a channel on its research area first." });
  }
  const base = `${slugifyTitle(idea.title).slice(0, 60)}-${idea.id.replace(/[^a-z0-9]/gi, "").slice(0, 8)}`;
  let slug = base;
  for (let n = 2; store.jobs.some((j) => j.id === slug); n++) slug = `${base}-${n}`;
  store.jobs.push({
    id: slug,
    channelSlug: idea.channelSlug,
    kind: FORMAT_TO_KIND[idea.format],
    productionMode: "heygen",
    inputAssets: [],
    title: idea.title,
    status: "queued",
    scriptSummary: `Created from a Research Desk idea. Rationale: ${idea.rationale.slice(0, 400)}`,
    scriptText: "",
    factIds: [],
    packageInfo: null,
    sceneId: "studio-plain",
    productionStyle: "lively_presenter",
    claimedBy: null,
    sourceIdeaId: idea.id,
    createdAt: new Date().toISOString().slice(0, 10),
    statusNote:
      "Created from a Research Desk idea — no script yet; any factual claims in the idea are UNVERIFIED until checked against the Fact Registry.",
  });
  idea.status = "job_created";
  idea.createdJobId = slug;
  idea.decidedAt = idea.decidedAt ?? new Date().toISOString();
  refreshResearch();
  back(RESEARCH, { jobCreated: slug });
}

// ---------------------------------------------------------------------------
// Prompt Library
// ---------------------------------------------------------------------------

export async function seedPromptLibrary() {
  const sb = await getSupabaseBackend();
  if (sb) {
    await requireSbUser(PROMPTS);
    const res = await sbSeedPromptTemplates(sb);
    if (!res.ok) back(PROMPTS, { error: res.error });
  }
  revalidatePath(PROMPTS);
  back(PROMPTS, { notice: "Starter templates are in the library." });
}

export async function savePromptTemplate(formData: FormData) {
  const templateId = String(formData.get("templateId") ?? "") || null;
  const title = String(formData.get("title") ?? "").trim();
  const category = String(formData.get("category") ?? "").trim() || "General";
  const description = String(formData.get("description") ?? "").trim();
  const body = String(formData.get("body") ?? "");
  const parsed = parsePromptInputs(String(formData.get("inputs") ?? ""));
  if (!title) back(PROMPTS, { error: "A title is required." });
  if ("error" in parsed) back(PROMPTS, { error: parsed.error });
  const args = {
    templateId,
    title,
    category,
    description,
    body,
    inputs: parsed.inputs,
    tags: parseTags(String(formData.get("tags") ?? "")),
    sendsToModel: formData.get("sendsToModel") === "on",
  };

  const sb = await getSupabaseBackend();
  if (sb) {
    await requireSbUser(PROMPTS);
    const res = await sbSavePromptTemplate(sb, args);
    if (!res.ok) back(PROMPTS, { error: res.error });
    revalidatePath(PROMPTS);
    back(PROMPTS, { notice: `Saved as version ${res.version}.` });
  }

  const store = getStore();
  const now = new Date().toISOString();
  if (!args.templateId) {
    const id = nextId(store, "prompt");
    store.promptTemplates.push({
      id, title: args.title, category: args.category, description: args.description,
      body: args.body, inputs: args.inputs, tags: args.tags,
      sendsToModel: args.sendsToModel, currentVersion: 1, createdAt: now, updatedAt: now,
    });
    store.promptVersions.push({
      id: `${id}-v1`, templateId: id, version: 1, title: args.title,
      category: args.category, description: args.description, body: args.body,
      inputs: args.inputs, tags: args.tags, sendsToModel: args.sendsToModel,
      editedBy: "Muhammad Jawaid", createdAt: now,
    });
    revalidatePath(PROMPTS);
    back(PROMPTS, { notice: "Saved as version 1." });
  }
  const tpl = store.promptTemplates.find((t) => t.id === args.templateId);
  if (!tpl) back(PROMPTS, { error: "Template not found." });
  tpl.title = args.title;
  tpl.category = args.category;
  tpl.description = args.description;
  tpl.body = args.body;
  tpl.inputs = args.inputs;
  tpl.tags = args.tags;
  tpl.sendsToModel = args.sendsToModel;
  tpl.currentVersion += 1;
  tpl.updatedAt = now;
  store.promptVersions.push({
    id: `${tpl.id}-v${tpl.currentVersion}`, templateId: tpl.id, version: tpl.currentVersion,
    title: tpl.title, category: tpl.category, description: tpl.description, body: tpl.body,
    inputs: tpl.inputs, tags: tpl.tags, sendsToModel: tpl.sendsToModel,
    editedBy: "Muhammad Jawaid", createdAt: now,
  });
  revalidatePath(PROMPTS);
  back(PROMPTS, { notice: `Saved as version ${tpl.currentVersion}.` });
}

export async function deletePromptTemplate(formData: FormData) {
  const templateId = String(formData.get("templateId") ?? "");
  if (!templateId) return;
  const sb = await getSupabaseBackend();
  if (sb) {
    await requireSbUser(PROMPTS);
    const res = await sbDeletePromptTemplate(sb, templateId);
    if (!res.ok) back(PROMPTS, { error: res.error });
  } else {
    const store = getStore();
    store.promptTemplates = store.promptTemplates.filter((t) => t.id !== templateId);
    store.promptVersions = store.promptVersions.filter((v) => v.templateId !== templateId);
  }
  revalidatePath(PROMPTS);
  back(PROMPTS, { notice: "Template deleted (its version history went with it)." });
}
