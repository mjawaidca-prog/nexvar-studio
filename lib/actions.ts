"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { invokeScriptSpecialist } from "./agents/invoke";
import { getCurrentUser } from "./auth";
import { getApprovals, getFactsForJob, getJob } from "./data";
import { contentHashForPackage, contentHashForScript } from "./hash";
import { getStore, nextId } from "./store";
import {
  getSupabaseBackend,
  sbCreateJob,
  sbEnsureReleaseManifest,
  sbMoveJobToScriptReview,
  sbRecordDecision,
  sbRecordRecordedRun,
  sbSetProductionStyle,
  sbSetScene,
  sbSimulateScriptEdit,
} from "./supabase-data";
import { buildRecordedLedgerEntry, PRODUCTION_MODES } from "./recorded";
import { isSceneId } from "./scenes";
import { isProductionStyle } from "./production-styles";
import type { ApprovalDecision, ApprovalStage, Job, JobKind, ProductionMode } from "./types";

/**
 * Server actions — the ONLY way the UI mutates studio data.
 *
 * Dispatcher: when STUDIO_DATA_BACKEND === "supabase" and a Supabase client
 * can be created, writes go to Supabase (lib/supabase-data.ts) with
 * decided_by = the signed-in user's id (RLS in migration 0002 enforces
 * decided_by = auth.uid()); otherwise the in-memory mock store is mutated,
 * exactly as the scaffold behaved. If supabase was requested but is
 * unconfigured, getSupabaseBackend THROWS (fail closed, Arena Dec 7 2026) —
 * the mock is never a silent fallback in production.
 * Posting refuses to proceed unless a hash-current approval row exists for
 * both stages (Blueprint rule 5).
 */

const DECIDER = "Muhammad Jawaid";

function recordApproval(job: Job, stage: ApprovalStage, decision: ApprovalDecision, note: string) {
  const store = getStore();
  const contentHash =
    stage === "script"
      ? contentHashForScript(job.scriptText)
      : job.packageInfo
        ? contentHashForPackage(job.packageInfo)
        : contentHashForScript(""); // null package → hash of "" (HASH-CANONICAL-FORM §4.4)
  store.approvals.push({
    id: nextId(store, "appr"),
    jobId: job.id,
    stage,
    contentHash,
    decision,
    decidedBy: DECIDER,
    decidedAt: new Date().toISOString(),
    note: note || undefined,
  });
}

function refresh(jobId: string) {
  revalidatePath("/inbox");
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath(`/jobs/${jobId}/script`);
  revalidatePath(`/jobs/${jobId}/package`);
}

async function handleDecision(formData: FormData, stage: ApprovalStage, decision: ApprovalDecision) {
  const jobId = String(formData.get("jobId") ?? "");
  const note = String(formData.get("note") ?? "").trim();

  const sb = await getSupabaseBackend();
  if (sb) {
    const user = await getCurrentUser();
    // No signed-in user → no approval may be recorded (RLS would refuse the
    // insert anyway: decided_by must equal auth.uid()). Send the user to
    // sign-in and back, instead of silently swallowing the click (the
    // Nov 23 Tap 2 confusion: five recorded clicks that looked like zero).
    if (!user) {
      redirect(
        `/signin?next=${encodeURIComponent(`/jobs/${jobId}/${stage === "script" ? "script" : "package"}`)}`,
      );
    }
    const reviewPath = `/jobs/${jobId}/${stage === "script" ? "script" : "package"}`;
    // Tap 2 stands behind the finished FILES, not just the package fields:
    // make sure a release manifest bound to the current hashes exists
    // before the decision RPC looks for it (migration 0008).
    if (stage === "package" && decision === "approved") {
      const manifest = await sbEnsureReleaseManifest(sb, jobId, user.id);
      if (!manifest.ok) {
        redirect(`${reviewPath}?error=${encodeURIComponent(manifest.error)}`);
      }
    }
    // The gates live in the record_decision() RPC now; a refusal comes back
    // as an error and is SURFACED on the review page — never swallowed.
    const result = await sbRecordDecision(sb, jobId, stage, decision, note);
    if (!result.ok) {
      redirect(`${reviewPath}?error=${encodeURIComponent(result.error)}`);
    }
    refresh(jobId);
    return;
  }

  const store = getStore();
  const job = store.jobs.find((j) => j.id === jobId);
  if (!job) return;
  recordApproval(job, stage, decision, note);
  if (decision === "approved") {
    job.status = stage === "script" ? "script_approved" : "package_approved";
    job.statusNote =
      stage === "script"
        ? "Script approved (Tap 1) — cleared for render by the execution plane."
        : "Package approved (Tap 2) — cleared for posting (manual, Phase 1).";
  } else {
    job.status = "changes_requested";
    job.statusNote = `${stage === "script" ? "Script" : "Package"} changes requested: ${note || "(no note)"}`;
  }
  refresh(jobId);
}

/**
 * Presenter scene picker (job page). Stores the chosen setting on the job
 * so the Assembly step composites the avatar over the right scene plate
 * (lib/scenes; studio-kit/SCENES.md). Not an approval — no hash impact:
 * the scene is production direction, changeable until assembly.
 * On the Supabase backend this persists once migration 0005 is applied.
 */
export async function setJobScene(formData: FormData) {
  const jobId = String(formData.get("jobId") ?? "");
  const sceneId = String(formData.get("sceneId") ?? "");
  if (!isSceneId(sceneId)) return;

  const sb = await getSupabaseBackend();
  if (sb) {
    await sbSetScene(sb, jobId, sceneId);
    refresh(jobId);
    return;
  }

  const job = getStore().jobs.find((j) => j.id === jobId);
  if (!job) return;
  job.sceneId = sceneId;
  refresh(jobId);
}

/**
 * Production style picker (Script Review screen, beside the approval
 * panel). Stores the chosen layout on the job so production builds the
 * video in the style Muhammad picked BEFORE any credits are spent
 * (lib/production-styles; studio-kit/STYLE-LIVELY-PRESENTER.md). Not an
 * approval — no hash impact: the style is production metadata and is not
 * an input to the script or package hash, so changing it never voids
 * Tap 1 or Tap 2. Owner-only in practice: the action runs under the
 * signed-in session and RLS scopes the update to the owner's rows.
 */
export async function setJobProductionStyle(formData: FormData) {
  const jobId = String(formData.get("jobId") ?? "");
  const style = String(formData.get("productionStyle") ?? "");
  if (!isProductionStyle(style)) return;

  const sb = await getSupabaseBackend();
  if (sb) {
    await sbSetProductionStyle(sb, jobId, style);
    refresh(jobId);
    return;
  }

  const job = getStore().jobs.find((j) => j.id === jobId);
  if (!job) return;
  job.productionStyle = style;
  refresh(jobId);
}

/**
 * "Run specialist" (script review page): invoke the job kind's Wave 2
 * script specialist in-app and write its draft back. All rules live in
 * lib/agents/invoke.ts: the drafting guard refuses — and records the
 * refusal — when Tap 1 is current (a hash-bound approved script is never
 * overwritten), when the job sits in an approval state, or when a stale
 * (void) approval needs Muhammad's re-review instead. The specialist's
 * own fact gate applies unchanged. A persisted draft moves the job to
 * script_review (the Brain's routing decision, via the data layer) and
 * awaits Tap 1 with NO approval attached — exactly like a hand-written
 * draft. Stub drafts (no OPENAI_API_KEY) stay labelled as stubs in the
 * script text, the summary, the status note and the outcome banner.
 *
 * The outcome is carried back to the page in ?run= so it is shown
 * honestly: drafted | stub | blocked | failed | refused | unwritten
 * (a draft was produced but the write-back was not configured, so
 * nothing was saved and no status moved).
 */
export async function runScriptSpecialist(formData: FormData) {
  const jobId = String(formData.get("jobId") ?? "");
  const job = await getJob(jobId);
  if (!job) return;

  const [facts, approvals] = await Promise.all([getFactsForJob(job), getApprovals(jobId)]);
  const result = await invokeScriptSpecialist(job, facts, approvals);

  let runParam: string = result.kind;
  if (result.kind === "drafted" && !result.persist.persisted) {
    runParam = "unwritten";
  } else if (result.kind === "drafted" && result.stub) {
    runParam = "stub";
  }

  if (result.kind === "drafted" && result.persist.persisted) {
    const note = result.stub
      ? `STUB draft written by the ${result.specialistName} (in-app run — no LLM API key, fixture text, NOT a real draft). Awaiting Tap 1 review.`
      : `Draft written by the ${result.specialistName} (in-app run). Awaiting Tap 1 review.`;
    const sb = await getSupabaseBackend();
    if (sb) {
      await sbMoveJobToScriptReview(sb, jobId, note);
    } else {
      const storeJob = getStore().jobs.find((j) => j.id === jobId);
      if (storeJob) {
        storeJob.status = "script_review";
        storeJob.statusNote = note;
      }
    }
  }

  refresh(jobId);
  redirect(`/jobs/${jobId}/script?run=${runParam}`);
}

const JOB_KINDS: readonly JobKind[] = [
  "training_episode",
  "lesson",
  "marketing_short",
  "quiz",
  "promo",
  "app_promo",
];

/** Slug-style id from a job title: lowercase, runs of non-alphanumerics → "-". */
function slugifyTitle(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "job";
}

/**
 * "New job" (Production Inbox form). The production mode is an explicit
 * choice (contract §1): when the field is present it must be one of the
 * two modes — a present-but-invalid value creates nothing, there is no
 * silent default. A job with script text starts at script_review (Tap 1);
 * without, it starts queued. Recorded-mode jobs are created with no input
 * assets yet — recordings are registered on the job afterwards.
 */
export async function createJob(formData: FormData) {
  const title = String(formData.get("title") ?? "").trim();
  const channelSlug = String(formData.get("channelSlug") ?? "").trim();
  const kindRaw = String(formData.get("kind") ?? "");
  const scriptSummary = String(formData.get("scriptSummary") ?? "").trim();
  const scriptText = String(formData.get("scriptText") ?? "");
  if (!title || !channelSlug) return;
  if (!JOB_KINDS.includes(kindRaw as JobKind)) return;
  const kind = kindRaw as JobKind;

  const modeRaw = formData.get("productionMode");
  let productionMode: ProductionMode = "heygen";
  if (modeRaw !== null) {
    const modeStr = String(modeRaw);
    if (!PRODUCTION_MODES.includes(modeStr as ProductionMode)) return;
    productionMode = modeStr as ProductionMode;
  }

  const status: Job["status"] = scriptText.trim() ? "script_review" : "queued";

  const sb = await getSupabaseBackend();
  if (sb) {
    await sbCreateJob(sb, {
      slug: slugifyTitle(title),
      channelSlug,
      kind,
      title,
      status,
      scriptSummary,
      scriptText,
      productionMode,
    });
    revalidatePath("/inbox");
    return;
  }

  const store = getStore();
  const base = slugifyTitle(title);
  let id = base;
  for (let n = 2; store.jobs.some((j) => j.id === id); n++) id = `${base}-${n}`;
  store.jobs.push({
    id,
    channelSlug,
    kind,
    productionMode,
    inputAssets: [],
    title,
    status,
    scriptSummary,
    scriptText,
    factIds: [],
    packageInfo: null,
    sceneId: "studio-plain",
    productionStyle: "lively_presenter",
    claimedBy: null,
    createdAt: new Date().toISOString().slice(0, 10),
  });
  revalidatePath("/inbox");
}

/**
 * Records a recorded-mode run's zero-cost ledger entry (contract §2): the
 * pipeline calls this after a recorded render completes; the entry —
 * delta 0, auth "none", balance unchanged — is the cost proof. Only
 * meaningful for recorded-mode jobs; anything else is ignored.
 */
export async function recordRecordedRun(formData: FormData) {
  const jobId = String(formData.get("jobId") ?? "");
  if (!jobId) return;

  const sb = await getSupabaseBackend();
  if (sb) {
    await sbRecordRecordedRun(sb, jobId);
    refresh(jobId);
    revalidatePath("/ledger");
    return;
  }

  const store = getStore();
  const job = store.jobs.find((j) => j.id === jobId);
  if (!job || job.productionMode !== "recorded_footage") return;
  const entries = store.creditEntries;
  const balanceBefore = entries.length
    ? entries[entries.length - 1].balanceAfter
    : store.period.creditPool;
  entries.push(
    buildRecordedLedgerEntry({
      id: nextId(store, "cr"),
      date: new Date().toISOString().slice(0, 10),
      jobId: job.id,
      jobTitle: job.title,
      balanceBefore,
    }),
  );
  refresh(jobId);
  revalidatePath("/ledger");
}

export async function approveScript(formData: FormData) {
  await handleDecision(formData, "script", "approved");
}

export async function requestScriptChanges(formData: FormData) {
  await handleDecision(formData, "script", "changes_requested");
}

export async function approvePackage(formData: FormData) {
  await handleDecision(formData, "package", "approved");
}

export async function requestPackageChanges(formData: FormData) {
  await handleDecision(formData, "package", "changes_requested");
}

/**
 * SCAFFOLD DEMO control: simulates the execution plane returning a revised
 * script. The edit changes the content hash, which VOIDS any existing script
 * approval — the review card then shows the approval as void, exactly as the
 * blueprint requires ("any post-approval change voids the approval").
 */
export async function simulateScriptEdit(formData: FormData) {
  const jobId = String(formData.get("jobId") ?? "");

  const sb = await getSupabaseBackend();
  if (sb) {
    await sbSimulateScriptEdit(sb, jobId);
    refresh(jobId);
    return;
  }

  const store = getStore();
  const job = store.jobs.find((j) => j.id === jobId);
  if (!job || !job.scriptText) return;
  const rev = job.scriptText.split("\n").filter((l) => l.startsWith("[Revision")).length + 1;
  job.scriptText = `${job.scriptText}\n\n[Revision ${rev} — execution plane edit, scaffold demo] One line tightened for pace.`;
  if (job.status === "script_approved" || job.status === "package_approved") {
    job.status = "script_review";
  }
  job.statusNote = "Script edited after approval — prior script approval is VOID (hash mismatch). Re-review required.";
  refresh(jobId);
}
