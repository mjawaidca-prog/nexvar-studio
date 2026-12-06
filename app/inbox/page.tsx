import { createJob } from "@/lib/actions";
import { getApprovalState, listCreditEntries, listJobs } from "@/lib/data";
import { PRODUCTION_MODES, PRODUCTION_MODE_LABEL } from "@/lib/recorded";
import type { JobKind } from "@/lib/types";
import { InboxClient } from "@/components/inbox/InboxClient";
import { StudioShell } from "@/components/ui/StudioShell";
import { STUDIO_NAV } from "@/components/ui/studio-nav";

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

export default async function InboxPage() {
  const jobs = await listJobs();
  // Newest-first for the chip/table components: CreditChip takes the
  // latest-dated entry and lets the FIRST supplied win a date tie, so
  // entries must arrive newest-first with the most recently recorded
  // entry first among equals — otherwise the chip reports a stale
  // same-day balance (the data layer returns oldest-first; the app's own
  // creditBalance() reads the LAST entry).
  const creditEntries = (await listCreditEntries()).slice().reverse();
  const states = await Promise.all(
    jobs.map(async (job) => ({
      scriptState: await getApprovalState(job, "script"),
      packageState: await getApprovalState(job, "package"),
    })),
  );
  // Adapter rule for ProductionInbox's statusNote slot: the component
  // renders it as a "Blocker:" callout, but the real statusNote is a
  // general-purpose note (approval confirmations, run outcomes, …).
  // Only surface it where it genuinely blocks or warns: a changes
  // request, or a voided approval on either stage. Everything else is
  // visible on the job page, unchanged.
  const adaptedJobs = jobs.map((job, i) => {
    const { scriptState, packageState } = states[i];
    const blocking =
      job.status === "changes_requested" || scriptState.voided || packageState.voided;
    return { ...job, statusNote: blocking ? job.statusNote : undefined };
  });
  return (
    <>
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
      <StudioShell navigation={STUDIO_NAV} active="inbox">
        <InboxClient jobs={adaptedJobs} creditEntries={creditEntries} />
      </StudioShell>
    </>
  );
}
