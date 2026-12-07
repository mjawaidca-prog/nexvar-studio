"use client";

// Assumptions: opening a job is navigation, not a save; duration is truncated to whole seconds, and hash badges indicate registration only, not verification.
import { useId } from "react";
import {
  StudioBadge,
  StudioButton,
  bodyCopy,
  panelTitle,
  studioSurface,
} from "@/components/ui/studio-primitives";
import type { Job, JobInputAsset } from "@/lib/types";
import { cn } from "@/lib/utils";

type Props = {
  jobs: Job[];
  onOpenJob: (jobId: string) => void;
};

const roleLabels = {
  narration: "Narration",
  screen: "Screen",
  presenter: "Presenter",
} satisfies Record<JobInputAsset["role"], string>;

function formatDuration(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return "Duration unknown";
  }
  const wholeSeconds = Math.floor(seconds);
  const minutes = Math.floor(wholeSeconds / 60);
  return minutes + ":" + String(wholeSeconds % 60).padStart(2, "0");
}

function JobRecordings({ job, onOpenJob }: { job: Job; onOpenJob: Props["onOpenJob"] }) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className={cn(studioSurface, "min-w-0 space-y-3 p-4")}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <h2 id={headingId} className={cn(panelTitle, "wrap-anywhere")}>{job.title}</h2>
          <StudioBadge>{job.productionMode === "recorded_footage" ? "Recorded footage" : "HeyGen"}</StudioBadge>
        </div>
        <StudioButton aria-label={"Open job: " + job.title} onClick={() => onOpenJob(job.id)}>
          Open job
        </StudioButton>
      </header>

      <ul className="m-0 list-none divide-y divide-[#dfe4ec] border-t border-[#dfe4ec] p-0">
        {job.inputAssets.map((asset) => (
          <li
            key={asset.id}
            className="grid min-w-0 gap-2 py-3 sm:grid-cols-[7rem_minmax(0,1fr)_auto] sm:items-start"
          >
            <p className="m-0 text-sm font-semibold">{roleLabels[asset.role]}</p>
            <div className="min-w-0">
              <p className="m-0 text-sm wrap-anywhere">
                {asset.label.trim() ? asset.label : "Recording label unavailable"}
              </p>
              <p className={cn(bodyCopy, "m-0 tabular-nums")}>{formatDuration(asset.durationS)}</p>
            </div>
            <div className="flex min-w-0 flex-wrap items-start gap-2">
              <StudioBadge tone={asset.sha256 === null ? "amber" : "neutral"}>
                {asset.sha256 === null ? "Not yet hashed" : "Hash recorded"}
              </StudioBadge>
              {asset.required && <StudioBadge>Required</StudioBadge>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AssetLibrary({ jobs, onOpenJob }: Props) {
  const jobsWithRecordings = jobs.filter((job) => job.inputAssets.length > 0);
  let total = 0;
  let required = 0;
  let unhashed = 0;
  for (const job of jobsWithRecordings) {
    for (const asset of job.inputAssets) {
      total += 1;
      if (asset.required) required += 1;
      if (asset.sha256 === null) unhashed += 1;
    }
  }

  return (
    <div className="studio-ui min-w-0 space-y-4 text-[#19243a]">
      <header>
        <h1 className="m-0 text-2xl font-semibold">Asset Library</h1>
        <p className={cn(bodyCopy, "m-0 mt-1 tabular-nums")}>
          Total recordings: {total} · Required: {required} · Not yet hashed: {unhashed}
        </p>
      </header>
      {total === 0 ? (
        <p className={cn(studioSurface, bodyCopy, "m-0 p-4")}>No recordings are registered on any job.</p>
      ) : (
        <div className="grid min-w-0 gap-3">
          {jobsWithRecordings.map((job) => (
            <JobRecordings key={job.id} job={job} onOpenJob={onOpenJob} />
          ))}
        </div>
      )}
    </div>
  );
}
