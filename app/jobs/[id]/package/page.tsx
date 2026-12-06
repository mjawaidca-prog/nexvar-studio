import Link from "next/link";
import { notFound } from "next/navigation";
import { getApprovalState, getJob, listCreditEntries } from "@/lib/data";
import { getScene } from "@/lib/scenes";
import { PackageReviewClient } from "@/components/review/PackageReviewClient";
import { StudioShell } from "@/components/ui/StudioShell";
import { STUDIO_NAV } from "@/components/ui/studio-nav";

export const dynamic = "force-dynamic";

export default async function PackageReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const job = await getJob(id);
  if (!job) notFound();

  const pkg = job.packageInfo;
  const state = await getApprovalState(job, "package");
  const history = state.latest;
  const creditEntries = (await listCreditEntries()).slice().reverse(); // newest-first for CreditChip (see app/inbox/page.tsx)

  return (
    <>
      <p className="meta">
        <Link href={`/jobs/${job.id}`}>← {job.title}</Link>
      </p>

      <StudioShell navigation={STUDIO_NAV} active="pipeline" creditEntries={creditEntries}>
        <PackageReviewClient job={job} approvalState={state} />
      </StudioShell>

      {pkg && (
        <div className="card" style={{ marginTop: 16 }}>
          <strong>Hash record</strong>
          <div className="hash" style={{ marginTop: 8 }}>
            current package hash: {state.currentHash}
            {history && (
              <>
                <br />
                latest decision: {history.decision} by {history.decidedBy} · {history.decidedAt.slice(0, 10)} ·
                against hash {history.contentHash}
                {history.note ? ` · “${history.note}”` : ""}
              </>
            )}
          </div>
          <p className="meta" style={{ marginTop: 8 }}>
            Presenter setting: {getScene(job.sceneId).name} —{" "}
            {getScene(job.sceneId).method === "plate-composite"
              ? "avatar composited over the scene plate"
              : "plate composite (true in-scene look pending Muhammad's source photos)"}
            . A package cannot be approved without captions. Posting stays manual in
            Phase 1 — approval releases the posting pack, Muhammad posts.
          </p>
        </div>
      )}
    </>
  );
}
