import { createSupabaseServerClient } from "./supabase/server";
import { buildReleaseManifest, manifestHash } from "./release-manifest";
import { buildPackageEvidence, type PackageEvidence } from "./package-evidence";
import { parseRecordedPreview, resolvePreviewSignedUrl } from "./preview";
import { DEFAULT_SCENE_ID, isSceneId, type SceneId } from "./scenes";
import { toProductionStyle, type ProductionStyle } from "./production-styles";
import type { AgentRunRecord } from "./agents/specialists/shared";
import type {
  Approval,
  ApprovalDecision,
  ApprovalStage,
  CreditEntry,
  Fact,
  Job,
  JobInputAsset,
  PackageInfo,
  ProductionMode,
  SubscriptionPeriod,
} from "./types";

/**
 * Supabase data layer — the live counterpart of the mock store (lib/store.ts).
 *
 * lib/data.ts and lib/actions.ts are dispatchers: when
 * STUDIO_DATA_BACKEND === "supabase", they call the functions here (and
 * fail closed with a hard error if Supabase is unconfigured — see
 * getSupabaseBackend); otherwise they use the in-memory mock.
 * Ren's execution plane may also write with the service-role key, which
 * bypasses RLS by design (see migration 0002 header); this module uses the
 * regular authenticated server client, so RLS governs every call.
 *
 * Mapping rules (app types ← DB rows):
 *   Job.id          = jobs.slug            (uuid PK stays internal)
 *   Job.channelSlug = channels.slug        (via channels join)
 *   Job.factIds     = facts.fact_key list  (via job_facts; stable keys)
 *   Fact.id         = facts.fact_key       (stable key, not the uuid)
 *   Approval.jobId  = jobs.slug;  Approval.decidedBy = profiles.display_name
 *   CreditEntry.date = credit_ledger.created_at::date (ISO date slice)
 *   PackageInfo     = exactly the 7 camelCase fields of jobs.package jsonb;
 *                     extra jsonb keys (postedUrl, …) are posting metadata
 *                     outside the hashed payload and are not surfaced here.
 */

export type SupabaseClient = NonNullable<
  Awaited<ReturnType<typeof createSupabaseServerClient>>
>;

let warnedUnconfigured = false;

/**
 * Returns a Supabase client when the supabase backend is selected AND
 * configured; null when another backend (the local mock) is selected.
 *
 * Fail-closed (Arena review, Dec 7, 2026, commit 9834c21): when
 * STUDIO_DATA_BACKEND=supabase but the keys are missing, this THROWS
 * instead of silently falling back to the mock store. A deployment
 * mistake must surface as a hard configuration error — never as demo
 * data with taps that look successful but persist nothing.
 *
 * Mock mode is explicit: in a production runtime (NODE_ENV=production)
 * the mock store is served ONLY when STUDIO_ALLOW_MOCK=1 is also set —
 * so a production deploy that lost its backend setting fails closed too,
 * instead of quietly serving demo data. Local development
 * (NODE_ENV!=production) keeps the zero-config mock default.
 */
export async function getSupabaseBackend(): Promise<SupabaseClient | null> {
  if (process.env.STUDIO_DATA_BACKEND !== "supabase") {
    if (process.env.NODE_ENV === "production" && process.env.STUDIO_ALLOW_MOCK !== "1") {
      throw new Error(
        "Studio is not configured: STUDIO_DATA_BACKEND is not 'supabase' in a production runtime, " +
          "and STUDIO_ALLOW_MOCK is not set. Refusing to serve the mock store in production. " +
          "Set STUDIO_DATA_BACKEND=supabase with the Supabase keys, or set STUDIO_ALLOW_MOCK=1 for an intentional mock deployment.",
      );
    }
    return null;
  }
  const client = await createSupabaseServerClient();
  if (!client) {
    if (!warnedUnconfigured) {
      warnedUnconfigured = true;
      console.error(
        "[nexvar-studio] STUDIO_DATA_BACKEND=supabase but Supabase is not configured " +
          "(NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY missing) — refusing to fall back to the mock store.",
      );
    }
    throw new Error(
      "Studio is not configured: STUDIO_DATA_BACKEND=supabase but the Supabase URL/key are missing. " +
        "Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY, or unset STUDIO_DATA_BACKEND for local mock mode.",
    );
  }
  return client;
}

// ---------------------------------------------------------------------------
// Row shapes (only the columns this layer reads)
// ---------------------------------------------------------------------------

interface JobRow {
  id: string;
  slug: string | null;
  kind: Job["kind"];
  title: string;
  status: Job["status"];
  script_text: string;
  script_summary: string;
  package: Record<string, unknown> | null;
  /** Migration 0006 (authored, not yet applied) — absent on the live DB until it lands. */
  production_mode?: string | null;
  input_assets?: unknown;
  /** Migration 0005 (authored, not yet applied) — absent on the live DB until it lands. */
  scene_id?: string | null;
  /** Migration 0012 — production style (applied live 2026-12-08). */
  production_style?: string | null;
  claimed_by: string | null;
  /** Migration 0008 — optimistic-concurrency counter. */
  revision?: number | null;
  /** Migration 0009 — Research Desk provenance (idea this job came from). */
  source_idea_id?: string | null;
  status_note: string | null;
  created_at: string;
  channels: { slug: string } | { slug: string }[] | null;
}

interface FactRow {
  fact_key: string;
  statement: string;
  value: string;
  tax_year: number | null;
  source_url: string;
  source_excerpt: string;
  retrieved_on: string;
}

interface ApprovalRow {
  id: string;
  stage: ApprovalStage;
  content_hash: string;
  decision: ApprovalDecision;
  note: string | null;
  decided_at: string;
  jobs: { slug: string | null } | { slug: string | null }[] | null;
  profiles: { display_name: string } | { display_name: string }[] | null;
}

interface CreditRow {
  id: string;
  label: string;
  auth_mode: CreditEntry["authMode"];
  /** Migration 0006 (authored, not yet applied) — absent on the live DB until it lands. */
  production_mode?: string | null;
  credits_delta: number;
  balance_after: number;
  created_at: string;
  jobs: { slug: string | null } | { slug: string | null }[] | null;
}

interface PeriodRow {
  provider: string;
  plan: string;
  credit_pool: number;
  period_start: string;
  renews_on: string;
}

// ---------------------------------------------------------------------------
// Mappers
// ---------------------------------------------------------------------------

function first<T>(v: T | T[] | null): T | null {
  if (v === null) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

function toPackageInfo(raw: Record<string, unknown> | null): PackageInfo | null {
  if (!raw) return null;
  return {
    title: String(raw.title ?? ""),
    description: String(raw.description ?? ""),
    captionsStatus: raw.captionsStatus === "missing" ? "missing" : "ready",
    durationLabel: String(raw.durationLabel ?? ""),
    creditCost: typeof raw.creditCost === "number" ? raw.creditCost : Number(raw.creditCost ?? 0),
    creditBreakdown: String(raw.creditBreakdown ?? ""),
    coverCard: String(raw.coverCard ?? ""),
  };
}

function toFact(row: FactRow): Fact {
  return {
    id: row.fact_key,
    key: row.fact_key,
    statement: row.statement,
    value: row.value,
    taxYear: row.tax_year,
    sourceUrl: row.source_url,
    sourceExcerpt: row.source_excerpt,
    retrievedOn: row.retrieved_on,
  };
}

function toProductionMode(raw: string | null | undefined): ProductionMode {
  return raw === "recorded_footage" ? "recorded_footage" : "heygen";
}

function toInputAssets(raw: unknown): JobInputAsset[] {
  if (!Array.isArray(raw)) return [];
  const out: JobInputAsset[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    out.push({
      id: String(r.id ?? ""),
      role: r.role === "screen" || r.role === "presenter" ? r.role : "narration",
      label: String(r.label ?? ""),
      path: String(r.path ?? ""),
      sha256: typeof r.sha256 === "string" ? r.sha256 : null,
      durationS: typeof r.durationS === "number" ? r.durationS : null,
      required: r.required === true,
    });
  }
  return out;
}

function toJob(row: JobRow, factKeys: string[]): Job {
  return {
    id: row.slug ?? row.id,
    channelSlug: first(row.channels)?.slug ?? "",
    kind: row.kind,
    productionMode: toProductionMode(row.production_mode),
    inputAssets: toInputAssets(row.input_assets),
    title: row.title,
    status: row.status,
    scriptSummary: row.script_summary,
    scriptText: row.script_text,
    factIds: factKeys,
    packageInfo: toPackageInfo(row.package),
    sceneId: isSceneId(row.scene_id) ? row.scene_id : DEFAULT_SCENE_ID,
    productionStyle: toProductionStyle(row.production_style),
    claimedBy: row.claimed_by,
    revision: row.revision ?? undefined,
    sourceIdeaId: row.source_idea_id ?? null,
    createdAt: row.created_at.slice(0, 10),
    statusNote: row.status_note ?? undefined,
  };
}

const JOB_SELECT = "*, channels(slug)";

/** Fact keys linked to a job uuid, in job_facts insertion order. */
async function factKeysForJob(client: SupabaseClient, jobUuid: string): Promise<string[]> {
  const { data } = await client
    .from("job_facts")
    .select("facts(fact_key)")
    .eq("job_id", jobUuid);
  const rows = (data ?? []) as unknown as {
    facts: { fact_key: string } | { fact_key: string }[] | null;
  }[];
  return rows
    .map((r) => first(r.facts)?.fact_key)
    .filter((k): k is string => typeof k === "string");
}

async function toJobs(client: SupabaseClient, rows: JobRow[]): Promise<Job[]> {
  const out: Job[] = [];
  for (const row of rows) out.push(toJob(row, await factKeysForJob(client, row.id)));
  return out;
}

// ---------------------------------------------------------------------------
// Reads (mirrors of lib/data.ts)
// ---------------------------------------------------------------------------

export async function sbListJobs(client: SupabaseClient): Promise<Job[]> {
  const { data } = await client
    .from("jobs")
    .select(JOB_SELECT)
    .order("created_at", { ascending: true });
  return toJobs(client, (data ?? []) as unknown as JobRow[]);
}

export async function sbGetJob(client: SupabaseClient, slug: string): Promise<Job | null> {
  const { data } = await client
    .from("jobs")
    .select(JOB_SELECT)
    .eq("slug", slug)
    .maybeSingle();
  if (!data) return null;
  const rows = await toJobs(client, [data as unknown as JobRow]);
  return rows[0] ?? null;
}

export async function sbGetFact(client: SupabaseClient, key: string): Promise<Fact | null> {
  const { data } = await client
    .from("facts")
    .select("*")
    .eq("fact_key", key)
    .limit(1);
  const row = ((data ?? []) as unknown as FactRow[])[0];
  return row ? toFact(row) : null;
}

export async function sbGetFactsForJob(client: SupabaseClient, job: Job): Promise<Fact[]> {
  const facts: Fact[] = [];
  for (const key of job.factIds) {
    const f = await sbGetFact(client, key);
    if (f) facts.push(f);
  }
  return facts;
}

export async function sbListFacts(client: SupabaseClient): Promise<Fact[]> {
  const { data } = await client.from("facts").select("*").order("fact_key", { ascending: true });
  return ((data ?? []) as unknown as FactRow[]).map(toFact);
}

export async function sbGetApprovals(client: SupabaseClient, jobSlug: string): Promise<Approval[]> {
  // Resolve the uuid via a slug lookup on jobs (approvals store the uuid FK).
  const { data: jobRow } = await client.from("jobs").select("id").eq("slug", jobSlug).maybeSingle();
  if (!jobRow) return [];
  const jobUuid = (jobRow as { id: string }).id;
  const { data } = await client
    .from("approvals")
    .select("*, jobs(slug), profiles(display_name)")
    .eq("job_id", jobUuid)
    .order("decided_at", { ascending: true });
  return ((data ?? []) as unknown as ApprovalRow[]).map((r) => ({
    id: r.id,
    jobId: first(r.jobs)?.slug ?? jobSlug,
    stage: r.stage,
    contentHash: r.content_hash,
    decision: r.decision,
    decidedBy: first(r.profiles)?.display_name ?? "",
    decidedAt: r.decided_at,
    note: r.note ?? undefined,
  }));
}

export async function sbGetPeriod(client: SupabaseClient): Promise<SubscriptionPeriod> {
  const { data } = await client
    .from("subscription_periods")
    .select("*")
    .order("period_start", { ascending: false })
    .limit(1);
  const row = ((data ?? []) as unknown as PeriodRow[])[0];
  if (!row) {
    return { provider: "", plan: "", creditPool: 0, periodStart: "", renewsOn: "" };
  }
  return {
    provider: row.provider,
    plan: row.plan,
    creditPool: row.credit_pool,
    periodStart: row.period_start,
    renewsOn: row.renews_on,
  };
}

export async function sbListCreditEntries(client: SupabaseClient): Promise<CreditEntry[]> {
  const { data } = await client
    .from("credit_ledger")
    .select("*, jobs(slug)")
    .order("created_at", { ascending: true });
  return ((data ?? []) as unknown as CreditRow[]).map((r) => ({
    id: r.id,
    date: r.created_at.slice(0, 10),
    label: r.label,
    jobId: first(r.jobs)?.slug ?? null,
    authMode: r.auth_mode,
    productionMode: toProductionMode(r.production_mode),
    creditsDelta: r.credits_delta,
    balanceAfter: r.balance_after,
  }));
}

export async function sbCreditBalance(client: SupabaseClient): Promise<number> {
  const entries = await sbListCreditEntries(client);
  if (entries.length) return entries[entries.length - 1].balanceAfter;
  const period = await sbGetPeriod(client);
  return period.creditPool;
}

export async function sbCreditsUsed(client: SupabaseClient): Promise<number> {
  const entries = await sbListCreditEntries(client);
  return entries.reduce((sum, e) => sum + Math.min(0, e.creditsDelta), 0) * -1;
}

// ---------------------------------------------------------------------------
// Writes (mirrors of lib/actions.ts)
// ---------------------------------------------------------------------------

interface JobWriteRow {
  id: string;
  script_text: string;
  package: Record<string, unknown> | null;
  status: Job["status"];
}

export type DecisionResult =
  | { ok: true; status: string; contentHash: string }
  | { ok: false; error: string };

/**
 * Records an approval through the record_decision() RPC (migration 0008).
 *
 * ALL of the tap rules now live in the database, in one transaction: the
 * caller must own the job; Tap 1 requires a non-empty script and at least
 * one linked fact; Tap 2 requires a package with captions ready, a current
 * Tap 1, and a release manifest bound to the current hashes; the approval
 * insert and the job status change commit or roll back together. The
 * result is RETURNED, never swallowed — callers must surface `error` to
 * the user (the Nov 23 "dead tap" confusion is the scar this replaces).
 * decided_by inside the RPC is auth.uid() of the caller's session.
 */
export async function sbRecordDecision(
  client: SupabaseClient,
  jobSlug: string,
  stage: ApprovalStage,
  decision: ApprovalDecision,
  note: string,
): Promise<DecisionResult> {
  const { data, error } = await client.rpc("record_decision", {
    p_job_slug: jobSlug,
    p_stage: stage,
    p_decision: decision,
    p_note: note,
  });
  if (error) return { ok: false, error: error.message };
  const result = (data ?? {}) as { status?: string; content_hash?: string };
  return { ok: true, status: result.status ?? "", contentHash: result.content_hash ?? "" };
}

/**
 * READ-ONLY package evidence for the Tap 2 review screen (Dec 7, 2026):
 * the QC / alignment / recorded-file evidence from the package jsonb
 * extras, plus whether a release_manifests row bound to the job's
 * CURRENT script+package hashes already exists. Writes nothing — the
 * manifest itself is still created only by sbEnsureReleaseManifest on
 * the decision path. When the extras record a hosted preview (migration
 * 0010), a short-lived signed URL is minted for this session and set as
 * the evidence's videoUrl. Returns null when the job or its package is
 * absent.
 */
export async function sbGetPackageEvidence(
  client: SupabaseClient,
  jobSlug: string,
): Promise<PackageEvidence | null> {
  const { data } = await client
    .from("jobs")
    .select("id, script_text, package")
    .eq("slug", jobSlug)
    .maybeSingle();
  if (!data) return null;
  const job = data as unknown as JobWriteRow;

  const pkg = toPackageInfo(job.package);
  if (!pkg) return null;

  const expected = buildReleaseManifest({ id: jobSlug, scriptText: job.script_text }, pkg, job.package);
  let stored: { manifestHash: string; fileCount: number } | null = null;
  if (expected.files.length > 0) {
    const hash = manifestHash(expected);
    const { data: row } = await client
      .from("release_manifests")
      .select("manifest_hash, manifest")
      .eq("job_id", job.id)
      .eq("manifest_hash", hash)
      .maybeSingle();
    if (row) {
      const m = row as { manifest_hash: string; manifest: { files?: unknown } };
      stored = {
        manifestHash: m.manifest_hash,
        fileCount: Array.isArray(m.manifest?.files) ? m.manifest.files.length : expected.files.length,
      };
    }
  }
  const evidence = buildPackageEvidence(pkg, job.package, stored);

  // Hosted preview (migration 0010): the extras record a storage PATH,
  // never a URL. Exchange it for a short-lived signed URL using THIS
  // session's client — the bucket's owner-read policy means the mint
  // only succeeds for the owner's authenticated session; anyone else
  // (or any failure) leaves videoUrl as the projection produced it, so
  // the review screen falls back to its honest placeholder. Read-only:
  // signing writes nothing.
  if (evidence.previewPath) {
    const signedUrl = await resolvePreviewSignedUrl(
      parseRecordedPreview(job.package),
      async (bucket, path, ttl) => {
        const { data } = await client.storage.from(bucket).createSignedUrl(path, ttl);
        return data?.signedUrl ?? null;
      },
    );
    if (signedUrl) evidence.videoUrl = signedUrl;
  }
  return evidence;
}

export type ManifestResult = { ok: true; manifestHash: string } | { ok: false; error: string };

/**
 * Ensures a release manifest exists for the job's CURRENT script+package
 * hashes (lib/release-manifest.ts), creating it from the file hashes the
 * execution plane recorded in the package jsonb extras when missing.
 * Tap 2 (record_decision) refuses approval without one. Idempotent: an
 * existing manifest for the same content is returned as-is; manifests are
 * immutable, so changed files simply produce a new manifest row.
 */
export async function sbEnsureReleaseManifest(
  client: SupabaseClient,
  jobSlug: string,
  decidedByUserId: string,
): Promise<ManifestResult> {
  const { data } = await client
    .from("jobs")
    .select("id, script_text, package")
    .eq("slug", jobSlug)
    .maybeSingle();
  if (!data) return { ok: false, error: `Job ${jobSlug} not found.` };
  const job = data as unknown as JobWriteRow;

  const pkg = toPackageInfo(job.package);
  if (!pkg) return { ok: false, error: "Job has no package — there is nothing to bind a release manifest to." };

  const manifest = buildReleaseManifest(
    { id: jobSlug, scriptText: job.script_text },
    pkg,
    job.package,
  );
  if (manifest.files.length === 0) {
    return {
      ok: false,
      error:
        "No finished-file hashes are recorded on this package, so no release manifest can be built. " +
        "The execution plane must record the export file hashes (video, captions, cover, QC report) on the package before Tap 2.",
    };
  }
  const hash = manifestHash(manifest);

  const { data: existing } = await client
    .from("release_manifests")
    .select("manifest_hash")
    .eq("job_id", job.id)
    .eq("manifest_hash", hash)
    .maybeSingle();
  if (existing) return { ok: true, manifestHash: hash };

  const { error: insertError } = await client.from("release_manifests").insert({
    job_id: job.id,
    version: manifest.version,
    manifest: {
      version: manifest.version,
      jobSlug: manifest.jobSlug,
      scriptHash: manifest.scriptHash,
      packageHash: manifest.packageHash,
      files: manifest.files,
    },
    manifest_hash: hash,
    script_hash: manifest.scriptHash,
    package_hash: manifest.packageHash,
    created_by: decidedByUserId,
  });
  if (insertError) return { ok: false, error: `Release manifest could not be recorded: ${insertError.message}` };
  return { ok: true, manifestHash: hash };
}

/**
 * Sets the job's presenter scene (jobs.scene_id). Returns false until
 * migration 0005 is applied to the live DB — the column does not exist yet,
 * so the update errors and the UI keeps showing the default. Never throws.
 */
export async function sbSetScene(
  client: SupabaseClient,
  jobSlug: string,
  sceneId: SceneId,
): Promise<boolean> {
  const { error } = await client.from("jobs").update({ scene_id: sceneId }).eq("slug", jobSlug);
  return !error;
}

/**
 * Sets the job's production style (jobs.production_style, migration 0012).
 * Production metadata only — the style is not a hash input, so this never
 * voids an approval. Never throws.
 */
export async function sbSetProductionStyle(
  client: SupabaseClient,
  jobSlug: string,
  style: ProductionStyle,
): Promise<boolean> {
  const { error } = await client
    .from("jobs")
    .update({ production_style: style })
    .eq("slug", jobSlug);
  return !error;
}

/** Supabase counterpart of the mock simulateScriptEdit demo action. */
export async function sbSimulateScriptEdit(
  client: SupabaseClient,
  jobSlug: string,
): Promise<boolean> {
  const { data } = await client
    .from("jobs")
    .select("id, script_text, package, status")
    .eq("slug", jobSlug)
    .maybeSingle();
  if (!data) return false;
  const job = data as unknown as JobWriteRow;
  if (!job.script_text) return false;
  const rev = job.script_text.split("\n").filter((l) => l.startsWith("[Revision")).length + 1;
  const update: { script_text: string; status_note: string; status?: Job["status"] } = {
    script_text: `${job.script_text}\n\n[Revision ${rev} — execution plane edit, scaffold demo] One line tightened for pace.`,
    status_note:
      "Script edited after approval — prior script approval is VOID (hash mismatch). Re-review required.",
  };
  if (job.status === "script_approved" || job.status === "package_approved") {
    update.status = "script_review";
  }
  const { error } = await client.from("jobs").update(update).eq("id", job.id);
  return !error;
}

/**
 * Brain routing move after a specialist draft was written back (the draft
 * itself is persisted by lib/agents/writeback.ts through the service role):
 * the job goes to script_review so the draft awaits Tap 1, exactly like a
 * hand-written one. Status only — this never writes script content or
 * approval rows.
 */
export async function sbMoveJobToScriptReview(
  client: SupabaseClient,
  jobSlug: string,
  statusNote: string,
): Promise<boolean> {
  const { error } = await client
    .from("jobs")
    .update({ status: "script_review", status_note: statusNote })
    .eq("slug", jobSlug);
  return !error;
}

/**
 * Creates a job from the inbox "New job" form. The channel is resolved by
 * slug; production_mode + input_assets are written with the row, so this
 * only fully persists once migration 0006 is applied (pre-0006 the insert
 * errors on the unknown columns and null is returned — the caller surfaces
 * no job, exactly like scene saves pre-0005). Returns the job slug, or
 * null when the channel is unknown or the insert failed.
 */
export async function sbCreateJob(
  client: SupabaseClient,
  args: {
    slug: string;
    channelSlug: string;
    kind: Job["kind"];
    title: string;
    status: Job["status"];
    scriptSummary: string;
    scriptText: string;
    productionMode: ProductionMode;
  },
): Promise<string | null> {
  const { data: channel } = await client
    .from("channels")
    .select("id")
    .eq("slug", args.channelSlug)
    .maybeSingle();
  if (!channel) return null;
  const channelId = (channel as { id: string }).id;
  const { error } = await client.from("jobs").insert({
    slug: args.slug,
    channel_id: channelId,
    kind: args.kind,
    title: args.title,
    status: args.status,
    script_summary: args.scriptSummary,
    script_text: args.scriptText,
    production_mode: args.productionMode,
    input_assets: [],
  });
  return error ? null : args.slug;
}

/**
 * Records a recorded-mode run in the credit ledger (contract §2): a
 * 0-credit entry with auth_mode 'none' and production_mode
 * 'recorded_footage', balance_after = the current balance (unchanged).
 * The entry's existence is the zero-cost proof. Returns false when the
 * job or the current subscription period cannot be found, or the insert
 * fails (e.g. migration 0006 not yet applied). Never throws.
 */
export async function sbRecordRecordedRun(
  client: SupabaseClient,
  jobSlug: string,
): Promise<boolean> {
  const { data: jobRow } = await client
    .from("jobs")
    .select("id, title")
    .eq("slug", jobSlug)
    .maybeSingle();
  if (!jobRow) return false;
  const job = jobRow as { id: string; title: string };

  const { data: periodRow } = await client
    .from("subscription_periods")
    .select("id")
    .order("period_start", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!periodRow) return false;
  const periodId = (periodRow as { id: string }).id;

  const balanceAfter = await sbCreditBalance(client);
  const { error } = await client.from("credit_ledger").insert({
    period_id: periodId,
    job_id: job.id,
    label: `Recorded footage run — ${job.title} (0 credits, no provider)`,
    auth_mode: "none",
    production_mode: "recorded_footage",
    credits_delta: 0,
    balance_after: balanceAfter,
  });
  return !error;
}

interface AgentRunRow {
  agent_id: string;
  status: AgentRunRecord["status"];
  summary: string;
  llm_tokens_in: number;
  llm_tokens_out: number;
  started_at: string;
  finished_at: string | null;
}

/**
 * The job's most recent agent_runs row (migration 0003), app-shaped with
 * job_id mapped back to the slug. Returns null when the job or the table
 * has no rows — and when the query errors (e.g. the table is absent in an
 * environment where 0003 was not applied), so the UI degrades to "no runs
 * recorded" instead of failing the page.
 */
export async function sbGetLatestAgentRun(
  client: SupabaseClient,
  jobSlug: string,
): Promise<AgentRunRecord | null> {
  const { data: jobRow } = await client.from("jobs").select("id").eq("slug", jobSlug).maybeSingle();
  if (!jobRow) return null;
  const jobUuid = (jobRow as { id: string }).id;
  const { data, error } = await client
    .from("agent_runs")
    .select("agent_id, status, summary, llm_tokens_in, llm_tokens_out, started_at, finished_at")
    .eq("job_id", jobUuid)
    .order("started_at", { ascending: false })
    .limit(1);
  if (error || !data || data.length === 0) return null;
  const r = (data as unknown as AgentRunRow[])[0];
  return {
    agent_id: r.agent_id,
    job_id: jobSlug,
    status: r.status,
    summary: r.summary,
    llm_tokens_in: r.llm_tokens_in,
    llm_tokens_out: r.llm_tokens_out,
    started_at: r.started_at,
    finished_at: r.finished_at,
  };
}
