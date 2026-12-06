import { createSupabaseServerClient } from "./supabase/server";
import { contentHashForPackage, contentHashForScript } from "./hash";
import { DEFAULT_SCENE_ID, isSceneId, type SceneId } from "./scenes";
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
 * STUDIO_DATA_BACKEND === "supabase" AND a Supabase client can be created,
 * they call the functions here; otherwise they use the in-memory mock.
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
 * configured; otherwise null (callers fall back to the mock). When supabase
 * was requested but is unconfigured, warns once per process.
 */
export async function getSupabaseBackend(): Promise<SupabaseClient | null> {
  if (process.env.STUDIO_DATA_BACKEND !== "supabase") return null;
  const client = await createSupabaseServerClient();
  if (!client) {
    if (!warnedUnconfigured) {
      warnedUnconfigured = true;
      console.warn(
        "[nexvar-studio] STUDIO_DATA_BACKEND=supabase but Supabase is not configured " +
          "(NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY missing) — falling back to the mock store.",
      );
    }
    return null;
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
  claimed_by: string | null;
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
    claimedBy: row.claimed_by,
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

/**
 * Records an approval (decided_by = the caller's profile id, enforced again
 * by RLS) and applies the same status transition as the mock actions.
 * Returns false when the job does not exist or no user id was supplied —
 * an approval must never be recorded without a real decider.
 */
export async function sbRecordDecision(
  client: SupabaseClient,
  jobSlug: string,
  stage: ApprovalStage,
  decision: ApprovalDecision,
  note: string,
  decidedByUserId: string,
): Promise<boolean> {
  const { data } = await client
    .from("jobs")
    .select("id, script_text, package, status")
    .eq("slug", jobSlug)
    .maybeSingle();
  if (!data) return false;
  const job = data as unknown as JobWriteRow;

  const pkg = toPackageInfo(job.package);
  const contentHash =
    stage === "script"
      ? contentHashForScript(job.script_text)
      : pkg
        ? contentHashForPackage(pkg)
        : contentHashForScript(""); // null package → hash of "" (spec §4.4)

  const { error: insertError } = await client.from("approvals").insert({
    job_id: job.id,
    stage,
    content_hash: contentHash,
    decision,
    decided_by: decidedByUserId,
    note: note || null,
  });
  if (insertError) return false;

  const status =
    decision === "approved"
      ? stage === "script"
        ? "script_approved"
        : "package_approved"
      : "changes_requested";
  const statusNote =
    decision === "approved"
      ? stage === "script"
        ? "Script approved (Tap 1) — cleared for render by the execution plane."
        : "Package approved (Tap 2) — cleared for posting (manual, Phase 1)."
      : `${stage === "script" ? "Script" : "Package"} changes requested: ${note || "(no note)"}`;

  const { error: updateError } = await client
    .from("jobs")
    .update({ status, status_note: statusNote })
    .eq("id", job.id);
  return !updateError;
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
