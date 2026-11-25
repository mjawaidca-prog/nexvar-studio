import Link from "next/link";
import { notFound } from "next/navigation";
import { approvePackage, requestPackageChanges } from "@/lib/actions";
import { getApprovalState, getJob } from "@/lib/data";
import { getScene } from "@/lib/scenes";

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

  return (
    <>
      <p className="meta">
        <Link href={`/jobs/${job.id}`}>← {job.title}</Link>
      </p>
      <h1>Package Review — Tap 2</h1>
      <p className="sub">
        The finished package: what will be posted, what it cost (measured credits), and its
        captions state. A package cannot be approved without captions (Caption Agent rule,
        pulled into the MVP by the blueprint). Posting stays manual in Phase 1 — approval
        releases the posting pack, Muhammad posts.
      </p>

      {!pkg ? (
        <div className="card">
          <p className="meta">
            No package yet. The execution plane assembles it after the script tap, then it lands
            here with its measured credit cost.
          </p>
        </div>
      ) : (
        <>
          <div className="card">
            <div className="row spread">
              <strong>Approval state</strong>
              {state.current ? (
                <span className="badge ok">Approved — hash matches current package</span>
              ) : state.voided ? (
                <span className="badge bad">VOID — package changed after approval</span>
              ) : history?.decision === "changes_requested" ? (
                <span className="badge bad">Changes requested</span>
              ) : (
                <span className="badge warn">Awaiting your tap</span>
              )}
            </div>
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
          </div>

          <div className="card">
            <h3>{pkg.title}</h3>
            <p>{pkg.description}</p>
            <table>
              <tbody>
                <tr>
                  <th style={{ width: 180 }}>Runtime</th>
                  <td>{pkg.durationLabel}</td>
                </tr>
                <tr>
                  <th>Captions</th>
                  <td>
                    {pkg.captionsStatus === "ready" ? (
                      <span className="badge ok">Ready (SRT + burned-in)</span>
                    ) : (
                      <span className="badge bad">Missing — approval blocked</span>
                    )}
                  </td>
                </tr>
                <tr>
                  <th>Cover card</th>
                  <td>{pkg.coverCard}</td>
                </tr>
                <tr>
                  <th>Presenter setting</th>
                  <td>
                    {getScene(job.sceneId).name} —{" "}
                    {getScene(job.sceneId).method === "plate-composite"
                      ? "avatar composited over the scene plate"
                      : "plate composite (true in-scene look pending Muhammad's source photos)"}
                  </td>
                </tr>
                <tr>
                  <th>Credit cost (measured)</th>
                  <td>
                    <strong>{pkg.creditCost} credits</strong> — {pkg.creditBreakdown}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <h2>Your decision</h2>
          {state.current ? (
            <div className="card">
              <p>
                <span className="badge ok">✓ Approved — Tap 2 recorded</span>
              </p>
              <p className="meta">
                You approved this package{history ? ` on ${history.decidedAt.slice(0, 10)}` : ""}. It is
                cleared for posting — no further tap is needed. If the package is edited, this
                approval voids automatically and the job returns here for a fresh decision.
              </p>
            </div>
          ) : (
          <div className="card">
            <form action={approvePackage}>
              <input type="hidden" name="jobId" value={job.id} />
              <label htmlFor="note-a">Note (optional)</label>
              <input id="note-a" type="text" name="note" placeholder="e.g. Publish — prepare the posting pack" />
              <div className="row" style={{ marginTop: 14 }}>
                <button type="submit" disabled={pkg.captionsStatus !== "ready"}>
                  ✓ Approve package (Tap 2)
                </button>
              </div>
            </form>
            <form action={requestPackageChanges} style={{ marginTop: 18 }}>
              <input type="hidden" name="jobId" value={job.id} />
              <label htmlFor="note-c">What needs to change?</label>
              <input id="note-c" type="text" name="note" placeholder="e.g. Fix the closing line" />
              <div className="row" style={{ marginTop: 14 }}>
                <button type="submit" className="danger">
                  Request changes
                </button>
              </div>
            </form>
          </div>
          )}
        </>
      )}
    </>
  );
}
