"use client";

// Assumption: the host supplies a playable media URL; captionsStatus is evidence from the host, not a timed-text URL.
import { CheckCircle2, CircleMinus, CircleX } from "lucide-react";
import type { ApprovalState, Job } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ApprovalPanel, type ApprovalCallback, type ChangesCallback } from "@/components/ui/ApprovalPanel";
import { bodyCopy, focusRing, formatCredits, panelTitle, StudioBadge, studioSurface } from "@/components/ui/studio-primitives";

type QcItem = { label: string; state: "pass" | "fail" | "na" };
type Props = {
  job: Job;
  videoUrl: string;
  approvalState: ApprovalState;
  qc: QcItem[];
  onApprove: ApprovalCallback;
  onRequestChanges: ChangesCallback;
};

const qcStyles = {
  pass: { icon: CheckCircle2, label: "Pass", tone: "green" },
  fail: { icon: CircleX, label: "Fail", tone: "amber" },
  na: { icon: CircleMinus, label: "Not applicable", tone: "neutral" },
} as const;

export function PackageReview({ job, videoUrl, approvalState, qc, onApprove, onRequestChanges }: Props) {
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
          <video key={videoUrl} controls playsInline preload="metadata" src={videoUrl} aria-label={"Video preview: " + info.title}
            className={cn("block max-h-[65dvh] min-h-40 w-full rounded-md bg-black", focusRing)}>
            Your browser does not support native video playback.
          </video>
        ) : (
          // ADAPTED (integration): Studio's PackageInfo carries no playable
          // media URL (the package jsonb's extra keys are posting metadata,
          // outside the hashed payload), so the host passes "" and the
          // preview degrades to a labelled placeholder instead of a broken
          // player. Approval semantics are unaffected.
          <div className="grid min-h-40 w-full place-items-center rounded-md bg-black p-4 text-center">
            <p className={cn(bodyCopy, "m-0")}>No playable preview is stored on this package yet.<br />Review the package details and QC evidence below.</p>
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
      <ApprovalPanel key={JSON.stringify([job.id, approvalState.currentHash])} stage="package"
      approvalState={approvalState} onApprove={onApprove} onRequestChanges={onRequestChanges}
        blockReasons={blockReasons} />
      </div>
    </div>
  </div>;
}
