"use client";

// Assumption: Job has no updatedAt; the only available date is labeled “Created.”
import { AlertTriangle, ImageOff } from "lucide-react";
import type { CreditEntry, Job, JobKind, JobStatus } from "@/lib/types";
import { PRODUCTION_MODE_LABEL } from "@/lib/recorded";
import { cn } from "@/lib/utils";
import { CreditChip } from "@/components/ui/StudioShell";
import { bodyCopy, panelTitle, StudioBadge, StudioButton, StudioDate, studioSurface } from "@/components/ui/studio-primitives";

type Props = {
  jobs: Job[];
  creditEntries: CreditEntry[];
  onOpenJob: (jobId: string) => void;
  onParkJob: (jobId: string) => void;
};

const kinds: Record<JobKind, string> = {
  training_episode: "Training episode", lesson: "Lesson", marketing_short: "Marketing short",
  quiz: "Quiz", promo: "Promo", app_promo: "App promo",
};
const statuses: Record<JobStatus, string> = {
  queued: "Queued", script_review: "Needs script review", changes_requested: "Changes requested",
  script_approved: "Script approved", in_production: "In production", package_review: "Needs package review",
  package_approved: "Package approved", posted: "Posted",
};

function needsReview(job: Job) {
  return job.status === "script_review" || job.status === "package_review";
}

function createdTime(job: Job) {
  const time = Date.parse(job.createdAt);
  return Number.isFinite(time) ? time : Number.MAX_SAFE_INTEGER;
}

function JobRow({ job, onOpenJob, onParkJob }: Pick<Props, "onOpenJob" | "onParkJob"> & { job: Job }) {
  const action = job.status === "script_review" ? "Review script"
    : job.status === "package_review" ? "Review package" : "Open job";
  const cover = job.packageInfo?.coverCard.trim();
  const note = job.statusNote?.trim();
  const tone = needsReview(job) ? "blue" : job.status === "changes_requested" ? "amber" : "neutral";

  return <li className={cn(studioSurface, "grid min-w-0 gap-3 p-3 sm:grid-cols-[96px_minmax(0,1fr)] xl:grid-cols-[96px_minmax(0,1fr)_auto]")}>
    {cover ? (
      <img src={cover} alt="" loading="lazy" decoding="async"
        className="aspect-video w-24 rounded-md bg-[#253149] object-cover" />
    ) : (
      <div aria-hidden="true" className="grid aspect-video w-24 place-items-center rounded-md bg-[#253149] text-[#b3c0d2]">
        <ImageOff size={18} />
      </div>
    )}
    <div className="min-w-0">
      <h3 className="m-0 text-base font-semibold wrap-anywhere">{job.title}</h3>
      <div className={cn(bodyCopy, "mt-1 flex flex-wrap items-center gap-x-3 gap-y-2")}>
        <span>{kinds[job.kind]}</span><StudioBadge tone={tone}>{statuses[job.status]}</StudioBadge>
        <StudioBadge>{PRODUCTION_MODE_LABEL[job.productionMode]}</StudioBadge>
        <span className="tabular-nums">Created <StudioDate value={job.createdAt} /></span>
      </div>
      {note && <div className="mt-3 flex items-start gap-2 rounded-md border border-[#9b7438] bg-[#3b2c18] p-2 text-sm text-[#ffe0a0]">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <p className="m-0 whitespace-pre-wrap wrap-anywhere"><strong>Blocker: </strong>{note}</p>
      </div>}
    </div>
    <div className="flex flex-wrap items-start gap-2 sm:col-start-2 xl:col-start-3">
      <StudioButton variant={needsReview(job) ? "primary" : "secondary"}
        aria-label={action + ": " + job.title} onClick={() => onOpenJob(job.id)}>{action}</StudioButton>
      <StudioButton aria-label={"Park: " + job.title} onClick={() => onParkJob(job.id)}>Park</StudioButton>
    </div>
  </li>;
}

export function ProductionInbox({ jobs, creditEntries, onOpenJob, onParkJob }: Props) {
  const review = jobs.filter(needsReview).sort((a, b) => createdTime(a) - createdTime(b));
  const other = jobs.filter((job) => !needsReview(job));
  const groups = [
    { title: "Needs your review", jobs: review, empty: "No jobs need review." },
    { title: "In progress", jobs: other, empty: "No other jobs to show." },
  ];

  return <div className="studio-ui min-w-0 space-y-6 text-[#F3F5F7]">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <h1 className="m-0 text-2xl font-semibold">Production Inbox</h1>
      <CreditChip creditEntries={creditEntries} />
    </header>
    {groups.map((group) => <section key={group.title} aria-label={group.title} className="space-y-3">
      <h2 className={panelTitle}>{group.title}</h2>
      {group.jobs.length > 0 ? <ul className="m-0 grid list-none gap-3 p-0">
        {group.jobs.map((job) => <JobRow key={job.id} job={job} onOpenJob={onOpenJob} onParkJob={onParkJob} />)}
      </ul> : <p className={cn(studioSurface, bodyCopy, "m-0 p-4")}>{group.empty}</p>}
    </section>)}
  </div>;
}
