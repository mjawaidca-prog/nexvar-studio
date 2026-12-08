"use client";

// Assumptions: opening a job is navigation, not a save; registered assets are ready by presence only, and package data is expected from Package Review onward.
import { AlertTriangle } from "lucide-react";
import {
  StudioBadge,
  StudioButton,
  StudioDate,
  bodyCopy,
  focusRing,
  panelTitle,
  studioSurface,
} from "@/components/ui/studio-primitives";
import type { Job, JobKind, JobStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

type Props = {
  jobs: Job[];
  onOpenJob: (jobId: string) => void;
};

const columns = [
  ["queued", "Queued"],
  ["script_review", "Needs script review"],
  ["changes_requested", "Changes requested"],
  ["script_approved", "Script approved"],
  ["in_production", "In production"],
  ["package_review", "Needs package review"],
  ["package_approved", "Package approved"],
  ["posted", "Posted"],
] as const satisfies ReadonlyArray<readonly [JobStatus, string]>;

const kindLabels = {
  training_episode: "Training episode",
  lesson: "Lesson",
  marketing_short: "Marketing short",
  quiz: "Quiz",
  promo: "Promo",
  app_promo: "App promo",
} satisfies Record<JobKind, string>;

const roleLabels = {
  narration: "Narration",
  screen: "Screen",
  presenter: "Presenter",
} satisfies Record<Job["inputAssets"][number]["role"], string>;

function PipelineCard({ job, onOpenJob }: { job: Job; onOpenJob: Props["onOpenJob"] }) {
  const recorded = job.productionMode === "recorded_footage";
  const packageExpected =
    job.status === "package_review" || job.status === "package_approved" || job.status === "posted";
  const registered = job.inputAssets.length;
  const blocker = job.statusNote?.trim();

  return (
    <li className={cn(studioSurface, "min-w-0 space-y-3 p-3")}>
      <div className="min-w-0 space-y-1">
        <h3 className="m-0 text-base font-semibold wrap-anywhere">{job.title}</h3>
        <p className={cn(bodyCopy, "m-0")}>{kindLabels[job.kind]}</p>
      </div>
      <StudioBadge>{recorded ? "Recorded footage" : "HeyGen"}</StudioBadge>
      <p className={cn(bodyCopy, "m-0 tabular-nums")}>
        Created <StudioDate value={job.createdAt} />
      </p>

      {recorded && (
        <div className="space-y-2">
          {registered === 0 ? (
            <p className="m-0 rounded-md border border-[#d9b45c] bg-[#fcf4df] p-2 text-sm text-[#856b35]">
              No recordings registered
            </p>
          ) : (
            <>
              <p className={cn(bodyCopy, "m-0 tabular-nums")}>
                Recordings: {registered} of {registered} ready
              </p>
              <ul aria-label="Registered recordings" className="m-0 flex list-none flex-wrap gap-2 p-0">
                {job.inputAssets.map((asset) => (
                  <li key={asset.id} className="min-w-0 max-w-full">
                    <StudioBadge className="wrap-anywhere">
                      {roleLabels[asset.role]}: {asset.label}
                    </StudioBadge>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {packageExpected && job.packageInfo === null && (
        <p className="m-0 rounded-md border border-[#d9b45c] bg-[#fcf4df] p-2 text-sm text-[#856b35]">
          Package record unavailable
        </p>
      )}

      {blocker && (
        <div className="flex items-start gap-2 rounded-md border border-[#d9b45c] bg-[#fcf4df] p-2 text-sm text-[#856b35]">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p className="m-0 whitespace-pre-wrap wrap-anywhere">
            <strong>Blocker: </strong>{blocker}
          </p>
        </div>
      )}

      <StudioButton aria-label={"Open job: " + job.title} onClick={() => onOpenJob(job.id)}>
        Open job
      </StudioButton>
    </li>
  );
}

export function Pipeline({ jobs, onOpenJob }: Props) {
  const jobsByStatus = new Map<JobStatus, Job[]>();
  for (const job of jobs) {
    const group = jobsByStatus.get(job.status);
    if (group) group.push(job);
    else jobsByStatus.set(job.status, [job]);
  }

  return (
    <div className="studio-ui min-w-0 space-y-4 text-[#19243a]">
      <header>
        <h1 className="m-0 text-2xl font-semibold">Pipeline</h1>
        <p className={cn(bodyCopy, "m-0 mt-1")}>Scroll across to see every stage. Readiness counts registered recordings only.</p>
      </header>

      <section
        aria-label="Production pipeline board"
        tabIndex={0}
        className={cn(
          "relative max-w-full min-w-0 overflow-x-auto rounded-md px-1 pt-1 pb-3",
          focusRing,
        )}
      >
        <div className="grid w-max min-w-full grid-flow-col auto-cols-[17rem] gap-3">
          {columns.map(([status, label]) => {
            const stageJobs = jobsByStatus.get(status) ?? [];
            return (
              <section
                key={status}
                aria-label={label}
                className="min-w-0 rounded-xl border border-[#dfe4ec] bg-[#f6f7f8] p-3"
              >
                <header className="mb-3 flex min-w-0 items-start justify-between gap-2">
                  <h2 className={cn(panelTitle, "min-w-0 wrap-anywhere")}>{label}</h2>
                  <StudioBadge className="shrink-0 tabular-nums">
                    {stageJobs.length}
                    <span className="sr-only">{stageJobs.length === 1 ? " job" : " jobs"}</span>
                  </StudioBadge>
                </header>
                {stageJobs.length === 0 ? (
                  <p className={cn(bodyCopy, "m-0")}>No jobs</p>
                ) : (
                  <ul className="m-0 grid list-none gap-3 p-0">
                    {stageJobs.map((job) => (
                      <PipelineCard key={job.id} job={job} onOpenJob={onOpenJob} />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </section>
    </div>
  );
}
