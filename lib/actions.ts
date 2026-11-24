"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "./auth";
import { contentHashForPackage, contentHashForScript } from "./hash";
import { getStore, nextId } from "./store";
import { getSupabaseBackend, sbRecordDecision, sbSimulateScriptEdit } from "./supabase-data";
import type { ApprovalDecision, ApprovalStage, Job } from "./types";

/**
 * Server actions — the ONLY way the UI mutates studio data.
 *
 * Dispatcher: when STUDIO_DATA_BACKEND === "supabase" and a Supabase client
 * can be created, writes go to Supabase (lib/supabase-data.ts) with
 * decided_by = the signed-in user's id (RLS in migration 0002 enforces
 * decided_by = auth.uid()); otherwise the in-memory mock store is mutated,
 * exactly as the scaffold behaved. If supabase was requested but is
 * unconfigured, the mock is used and a warning is logged (once).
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
    await sbRecordDecision(sb, jobId, stage, decision, note, user.id);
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
