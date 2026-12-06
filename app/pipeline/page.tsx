import { getApprovalState, listJobs } from "@/lib/data";
import { PipelineClient } from "@/components/pipeline/PipelineClient";
import { StudioShell } from "@/components/ui/StudioShell";
import { STUDIO_NAV } from "@/components/ui/studio-nav";

export const dynamic = "force-dynamic";

export default async function PipelinePage() {
  const jobs = await listJobs();
  const states = await Promise.all(
    jobs.map(async (job) => ({
      scriptState: await getApprovalState(job, "script"),
      packageState: await getApprovalState(job, "package"),
    })),
  );
  // Same statusNote rule as the Production Inbox adapter: Pipeline
  // renders a non-empty statusNote as a "Blocker:" banner, but the real
  // statusNote is general-purpose. Surface it only where it genuinely
  // blocks or warns — a changes request, or a voided approval.
  const adaptedJobs = jobs.map((job, i) => {
    const { scriptState, packageState } = states[i];
    const blocking =
      job.status === "changes_requested" || scriptState.voided || packageState.voided;
    return { ...job, statusNote: blocking ? job.statusNote : undefined };
  });
  return (
    <StudioShell navigation={STUDIO_NAV} active="pipeline">
      <PipelineClient jobs={adaptedJobs} />
    </StudioShell>
  );
}
