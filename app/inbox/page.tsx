import Link from "next/link";
import { getApprovalState, listJobs } from "@/lib/data";
import type { Job, JobStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<JobStatus, string> = {
  queued: "Queued",
  script_review: "Script review",
  changes_requested: "Changes requested",
  script_approved: "Script approved",
  in_production: "In production",
  package_review: "Package review",
  package_approved: "Package approved",
  posted: "Posted",
};

function badgeClass(job: Job): string {
  if (job.status === "package_approved" || job.status === "posted") return "badge ok";
  if (job.status === "changes_requested") return "badge bad";
  if (job.status === "script_review" || job.status === "package_review") return "badge warn";
  return "badge";
}

export default async function InboxPage() {
  const jobs = await listJobs();
  const states = await Promise.all(
    jobs.map(async (job) => ({
      scriptState: await getApprovalState(job, "script"),
      packageState: await getApprovalState(job, "package"),
    })),
  );
  return (
    <>
      <h1>Production Inbox</h1>
      <p className="sub">
        Every production job in one queue. Muhammad approves here (two taps, hash-bound);
        the execution plane — Ren — claims jobs from this same queue and does the work.
      </p>
      {jobs.map((job, i) => {
        const scriptState = states[i].scriptState;
        const packageState = states[i].packageState;
        return (
          <div className="card" key={job.id}>
            <div className="row spread">
              <h3>
                <Link href={`/jobs/${job.id}`}>{job.title}</Link>
              </h3>
              <span className={badgeClass(job)}>{STATUS_LABEL[job.status]}</span>
            </div>
            <p style={{ margin: "4px 0 8px" }}>{job.scriptSummary}</p>
            <div className="row meta">
              <span>Channel: {job.channelSlug}</span>
              <span>·</span>
              <span>Claimed by: {job.claimedBy ?? "unclaimed"}</span>
              <span>·</span>
              <span>
                Tap 1 (script):{" "}
                {scriptState.current ? "approved ✓" : scriptState.voided ? "VOID — content changed" : "pending"}
              </span>
              <span>·</span>
              <span>
                Tap 2 (package):{" "}
                {!job.packageInfo
                  ? "no package yet"
                  : packageState.current
                    ? "approved ✓"
                    : packageState.voided
                      ? "VOID — content changed"
                      : "pending"}
              </span>
              {job.packageInfo && (
                <>
                  <span>·</span>
                  <span>Cost: {job.packageInfo.creditCost} credits</span>
                </>
              )}
            </div>
            {job.statusNote && <p className="meta" style={{ marginTop: 8 }}>{job.statusNote}</p>}
          </div>
        );
      })}
    </>
  );
}
