"use client";

// Assumption: the host supplies a playable media URL; captionsStatus is evidence from the host, not a timed-text URL.
import { CheckCircle2, CircleMinus, CircleX } from "lucide-react";
import type { ApprovalState, Job } from "@/lib/types";
import type { EvidenceState, PackageEvidence } from "@/lib/package-evidence";
import { cn } from "@/lib/utils";
import { ApprovalPanel, type ApprovalCallback, type ChangesCallback } from "@/components/ui/ApprovalPanel";
import { bodyCopy, focusRing, formatCredits, panelTitle, StudioBadge, studioSurface } from "@/components/ui/studio-primitives";

type QcItem = { label: string; state: "pass" | "fail" | "na" };
type Props = {
  job: Job;
  videoUrl: string;
  approvalState: ApprovalState;
  qc: QcItem[];
  /** Read-only evidence projection (QC/alignment reports, file hashes, manifest). */
  evidence?: PackageEvidence | null;
  onApprove: ApprovalCallback;
  onRequestChanges: ChangesCallback;
};

const evidenceBadge: Record<EvidenceState, { tone: "green" | "amber" | "blue" | "neutral"; label: string }> = {
  pass: { tone: "green", label: "Pass" },
  fail: { tone: "amber", label: "Fail" },
  recorded: { tone: "blue", label: "Recorded" },
  missing: { tone: "amber", label: "Not recorded" },
};

const fileRoleLabel: Record<string, string> = {
  video: "Video",
  captions: "Captions",
  cover: "Cover",
  qc_report: "QC report",
  alignment_report: "Alignment",
  export: "Export",
};

const qcStyles = {
  pass: { icon: CheckCircle2, label: "Pass", tone: "green" },
  fail: { icon: CircleX, label: "Fail", tone: "amber" },
  na: { icon: CircleMinus, label: "Not applicable", tone: "neutral" },
} as const;

export function PackageReview({ job, videoUrl, approvalState, qc, evidence, onApprove, onRequestChanges }: Props) {
  const info = job.packageInfo;
  if (info === null) {
    return <section aria-label="Package Review" className={cn("studio-ui p-4 text-[#19243a]", studioSurface)}>
      <h1 className={panelTitle}>Package Review</h1><p className={bodyCopy}>The package is unavailable. No approval can be saved.</p>
    </section>;
  }

  const missingCaptions = info.captionsStatus === "missing";
  const failed = qc.filter((item) => item.state === "fail").length;
  const blockReasons = [
    ...(missingCaptions ? ["Captions are missing. Add captions before approving the package."] : []),
    ...(failed ? [failed === 1 ? "Resolve the failed QC check before approving."
      : "Resolve all " + failed + " failed QC checks before approving."] : []),
  ];

  return <div className="studio-ui min-w-0 space-y-5 text-[#19243a]">
    <header><p className={cn(bodyCopy, "m-0 font-semibold")}>Package Review</p>
      <h1 className="m-0 text-2xl font-semibold wrap-anywhere">{job.title}</h1></header>
    <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section aria-label="Finished package" className={cn(studioSurface, "min-w-0 self-start space-y-4 p-4 sm:p-5")}>
        {videoUrl ? (
          <>
            <video key={videoUrl} controls playsInline preload="metadata" src={videoUrl} aria-label={"Video preview: " + info.title}
              className={cn("block max-h-[65dvh] min-h-40 w-full rounded-md bg-black", focusRing)}>
              Your browser does not support native video playback.
            </video>
            {evidence?.videoKind === "viewing_copy" && (
              <p className={cn(bodyCopy, "m-0")}>
                <strong>Viewing copy</strong> — a compressed preview of the finished export
                {evidence.videoName ? <> <strong>{evidence.videoName}</strong></> : null}. Tap 2 stands
                behind the full export hashed into the release manifest, not this copy.
              </p>
            )}
            {evidence?.videoKind === "original" && (
              <p className={cn(bodyCopy, "m-0")}>
                <strong>Finished export</strong> — the file playing here is the export itself,
                identical to the copy hashed into the release manifest.
              </p>
            )}
          </>
        ) : (
          // ADAPTED (integration): Studio's PackageInfo carries no playable
          // media URL (the package jsonb's extra keys are posting metadata,
          // outside the hashed payload). The host passes a URL only when
          // the package extras themselves recorded one for the finished
          // export; otherwise the preview degrades to this labelled
          // placeholder instead of a broken player. Approval semantics
          // are unaffected.
          <div className="grid min-h-40 w-full place-items-center rounded-md bg-black p-4 text-center">
            {evidence?.videoName ? (
              <p className={cn(bodyCopy, "m-0")}>
                The finished export <strong className="text-white">{evidence.videoName}</strong> is recorded on
                this package by file hash, but no playable copy is stored in Studio yet.<br />
                Review the package details and the evidence beside the decision.
              </p>
            ) : (
              <p className={cn(bodyCopy, "m-0")}>No playable preview is stored on this package yet.<br />Review the package details and QC evidence below.</p>
            )}
          </div>
        )}
        <h2 className={cn(panelTitle, "wrap-anywhere")}>{info.title}</h2>
        <p className={cn(bodyCopy, "m-0 whitespace-pre-wrap wrap-anywhere")}>{info.description}</p>
        <dl className="m-0 grid gap-3 border-t border-[#dfe4ec] pt-4 text-sm sm:grid-cols-3">
          <div><dt className="text-[#53617a]">Duration</dt><dd className="m-0 mt-1 tabular-nums">{info.durationLabel}</dd></div>
          <div><dt className="text-[#53617a]">Captions</dt><dd className="m-0 mt-1">
            <StudioBadge tone={missingCaptions ? "amber" : "green"}>{missingCaptions ? "Captions missing" : "Captions ready"}</StudioBadge>
          </dd></div>
          <div><dt className="text-[#53617a]">Credit cost</dt><dd className="m-0 mt-1 tabular-nums">
            {formatCredits(info.creditCost)} credits <span className="block whitespace-pre-wrap wrap-anywhere text-[#53617a]">{info.creditBreakdown}</span>
          </dd></div>
        </dl>
      </section>
      <div className="contents xl:block xl:min-w-0 xl:space-y-5">
      <section aria-label="Quality control" className={cn(studioSurface, "min-w-0 self-start space-y-3 p-4 sm:p-5")}>
        <h2 className={panelTitle}>QC checklist</h2>
        {qc.length ? <ul className="m-0 list-none divide-y divide-[#dfe4ec] p-0">
          {qc.map((item, index) => {
            const { icon: Icon, label, tone } = qcStyles[item.state];
            return <li key={JSON.stringify([item.label, index])} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className="min-w-0 wrap-anywhere">{item.label}</span>
              <StudioBadge tone={tone}><Icon size={15} aria-hidden="true" />{label}</StudioBadge>
            </li>;
          })}
        </ul> : <p className={cn(bodyCopy, "m-0")}>No QC items were supplied.</p>}
      </section>
      {evidence && (
        <section aria-label="Package evidence" className={cn(studioSurface, "min-w-0 self-start space-y-3 p-4 sm:p-5")}>
          <h2 className={panelTitle}>Evidence — reports &amp; release manifest</h2>
          <ul className="m-0 list-none divide-y divide-[#dfe4ec] p-0">
            {[...evidence.qcRows, evidence.alignmentRow].map((row, index) => {
              const badge = evidenceBadge[row.state];
              return (
                <li key={`${row.label}-${index}`} className="py-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 wrap-anywhere">{row.label}</span>
                    <StudioBadge tone={badge.tone}>{badge.label}</StudioBadge>
                  </div>
                  <p className="m-0 mt-1 text-[13px] text-[#53617a] wrap-anywhere">{row.detail}</p>
                </li>
              );
            })}
            <li className="py-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 wrap-anywhere">Release manifest</span>
                {evidence.manifest.present ? (
                  <StudioBadge tone="green">Recorded</StudioBadge>
                ) : (
                  <StudioBadge tone="amber">Not yet recorded</StudioBadge>
                )}
              </div>
              <p className="m-0 mt-1 text-[13px] text-[#53617a] wrap-anywhere">
                {evidence.manifest.present
                  ? `${evidence.manifest.fileCount} finished file(s) hashed into the immutable manifest` +
                    (evidence.manifest.manifestHash ? ` · ${evidence.manifest.manifestHash.slice(0, 12)}…` : "") +
                    ". Tap 2 stands behind these files."
                  : evidence.manifest.fileCount > 0
                    ? `${evidence.manifest.fileCount} finished file(s) are hashed on this package; the immutable manifest binding them is recorded when the Tap 2 decision is made.`
                    : "No finished-file hashes are recorded on this package, so no manifest can be bound — Tap 2 cannot complete until the execution plane records the export file hashes."}
              </p>
              {evidence.files.length > 0 && (
                <ul className="m-0 mt-2 list-none space-y-1 p-0">
                  {evidence.files.map((f) => (
                    <li key={`${f.role}-${f.name}-${f.sha256}`} className="flex flex-wrap items-baseline gap-x-2 text-[12px] text-[#53617a]">
                      <span className="font-semibold text-[#33415c]">{fileRoleLabel[f.role] ?? f.role}</span>
                      <span className="min-w-0 wrap-anywhere">{f.name}</span>
                      <span className="font-mono text-[11px]">{f.sha256.slice(0, 12)}…</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          </ul>
        </section>
      )}
      <ApprovalPanel key={JSON.stringify([job.id, approvalState.currentHash])} stage="package"
      approvalState={approvalState} onApprove={onApprove} onRequestChanges={onRequestChanges}
        blockReasons={blockReasons} />
      </div>
    </div>
  </div>;
}
