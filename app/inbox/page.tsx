import Link from "next/link";
import { createJob } from "@/lib/actions";
import { getApprovalState, listJobs } from "@/lib/data";
import { PRODUCTION_MODE_LABEL, PRODUCTION_MODES } from "@/lib/recorded";
import type { Job, JobKind, JobStatus } from "@/lib/types";

const CHANNELS = ["ledgerpro-training", "math-academy", "agentic-ai"] as const;

const JOB_KINDS: readonly JobKind[] = [
  "training_episode",
  "lesson",
  "marketing_short",
  "quiz",
  "promo",
  "app_promo",
];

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
      <div className="card">
        <h3 style={{ marginTop: 0 }}>New job</h3>
        <form action={createJob}>
          <div style={{ marginBottom: 10 }}>
            <label>
              Title{" "}
              <input type="text" name="title" required style={{ width: "70%" }} />
            </label>
          </div>
          <div className="row" style={{ marginBottom: 10 }}>
            <label>
              Channel{" "}
              <select name="channelSlug">
                {CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Kind{" "}
              <select name="kind">
                {JOB_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Production mode{" "}
              <select name="productionMode">
                {PRODUCTION_MODES.map((m) => (
                  <option key={m} value={m}>
                    {PRODUCTION_MODE_LABEL[m]}
                    {m === "recorded_footage" ? " (no provider renders)" : " (avatar/voice renders)"}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div style={{ marginBottom: 10 }}>
            <label>
              Script summary{" "}
              <input type="text" name="scriptSummary" style={{ width: "70%" }} />
            </label>
          </div>
          <div style={{ marginBottom: 10 }}>
            <label>
              Script text
              <br />
              <textarea name="scriptText" rows={8} style={{ width: "100%" }} />
            </label>
          </div>
          <button type="submit">Create job</button>
        </form>
      </div>
      {jobs.map((job, i) => {
        const scriptState = states[i].scriptState;
        const packageState = states[i].packageState;
        return (
          <div className="card" key={job.id}>
            <div className="row spread">
              <h3>
                <Link href={`/jobs/${job.id}`}>{job.title}</Link>
              </h3>
              <span className="row">
                <span className="badge">{PRODUCTION_MODE_LABEL[job.productionMode]}</span>
                <span className={badgeClass(job)}>{STATUS_LABEL[job.status]}</span>
              </span>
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
