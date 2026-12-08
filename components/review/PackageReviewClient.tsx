"use client";

/**
 * Adapter: feeds PackageReview from the real data layer and wires its
 * callbacks to the REAL approval flow — approvePackage /
 * requestPackageChanges in lib/actions.ts, which recompute the package
 * hash server-side and record the hash-bound approval row. Same contract
 * as ScriptReviewClient: resolve only after the confirmed save, then
 * router.refresh() for the authoritative state.
 *
 * videoUrl: Studio's PackageInfo stores no playable media URL, so the
 * adapter passes "" and PackageReview renders its labelled placeholder.
 * The package jsonb's extra keys (postedUrl, …) are posting metadata
 * outside the hashed payload and are deliberately NOT surfaced here —
 * adding a preview URL to PackageInfo would change the canonical hash
 * form (docs/HASH-CANONICAL-FORM.md) and void existing approvals.
 * The exceptions are display-only, both resolved server-side by
 * lib/package-evidence.ts + lib/supabase-data.ts (read-only): when the
 * extras themselves recorded a playable URL for the finished export it
 * is surfaced as-is; and when the extras record a hosted preview
 * (migration 0010 — a storage PATH under the `preview` key), the data
 * layer exchanges the path for a short-lived signed URL minted with the
 * owner's session. Reading an extra never changes the hashed payload.
 *
 * evidence: the same read-only projection (QC report, alignment
 * agreement, recorded file hashes, release-manifest status) rendered
 * beside the approval panel so the approver sees the checks at the
 * decision point (ChatGPT design review, Dec 7, 2026).
 *
 * The QC list is DERIVED from evidence already on the package record —
 * it introduces no new checks: cover card supplied, duration recorded,
 * credit cost measured (PackageInfo.creditCost is by construction a
 * measured value, never an estimate). Captions are not repeated here:
 * PackageReview derives its own caption block reason from
 * captionsStatus, matching the real rule that a package cannot be
 * approved without captions.
 */
import { useRouter } from "next/navigation";
import { approvePackage, requestPackageChanges } from "@/lib/actions";
import type { PackageEvidence } from "@/lib/package-evidence";
import type { ApprovalState, Job } from "@/lib/types";
import { PackageReview } from "./PackageReview";

type QcItem = { label: string; state: "pass" | "fail" | "na" };

export function PackageReviewClient({
  job,
  approvalState,
  evidence,
}: {
  job: Job;
  approvalState: ApprovalState;
  evidence?: PackageEvidence | null;
}) {
  const router = useRouter();
  const info = job.packageInfo;

  const qc: QcItem[] = info
    ? [
        {
          label: "Cover card supplied",
          state: info.coverCard.trim() ? "pass" : "fail",
        },
        {
          label: "Duration recorded",
          state: info.durationLabel.trim() ? "pass" : "na",
        },
        {
          label: "Credit cost measured",
          state: Number.isFinite(info.creditCost) ? "pass" : "na",
        },
      ]
    : [];

  async function decide(
    action: (formData: FormData) => Promise<void>,
    note?: string,
  ) {
    const formData = new FormData();
    formData.set("jobId", job.id);
    if (note) formData.set("note", note);
    await action(formData);
    router.refresh();
  }

  return (
    <PackageReview
      job={job}
      videoUrl={evidence?.videoUrl ?? ""}
      approvalState={approvalState}
      qc={qc}
      evidence={evidence ?? null}
      onApprove={() => decide(approvePackage)}
      onRequestChanges={(note) => decide(requestPackageChanges, note)}
    />
  );
}
