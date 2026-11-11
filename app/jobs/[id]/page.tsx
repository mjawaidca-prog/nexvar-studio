import Link from "next/link";
import { notFound } from "next/navigation";
import { getApprovalState, getFactsForJob, getJob } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function JobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const job = await getJob(id);
  if (!job) notFound();

  const facts = await getFactsForJob(job);
  const scriptState = await getApprovalState(job, "script");
  const packageState = await getApprovalState(job, "package");

  return (
    <>
      <p className="meta">
        <Link href="/inbox">← Production Inbox</Link>
      </p>
      <h1>{job.title}</h1>
      <p className="sub">{job.scriptSummary}</p>

      <div className="stat-grid">
        <div className="stat">
          <div className="lbl">Status</div>
          <div style={{ fontWeight: 700, fontSize: 18 }}>{job.status.replaceAll("_", " ")}</div>
        </div>
        <div className="stat">
          <div className="lbl">Channel</div>
          <div style={{ fontWeight: 700, fontSize: 18 }}>{job.channelSlug}</div>
        </div>
        <div className="stat">
          <div className="lbl">Execution plane</div>
          <div style={{ fontWeight: 700, fontSize: 18 }}>{job.claimedBy ?? "Unclaimed"}</div>
        </div>
        <div className="stat">
          <div className="lbl">Package cost</div>
          <div className="big">{job.packageInfo ? job.packageInfo.creditCost : "—"}</div>
          <div className="lbl">credits (measured)</div>
        </div>
      </div>

      {job.statusNote && (
        <div className="card" style={{ marginTop: 16 }}>
          <strong>Status note:</strong> {job.statusNote}
        </div>
      )}

      <h2>The two taps</h2>
      <div className="card">
        <div className="row spread">
          <div>
            <strong>Tap 1 — Script</strong>{" "}
            {scriptState.current ? (
              <span className="badge ok">Approved · hash matches</span>
            ) : scriptState.voided ? (
              <span className="badge bad">Approval void — script changed</span>
            ) : (
              <span className="badge warn">Awaiting decision</span>
            )}
            <div className="hash">current script hash: {scriptState.currentHash}</div>
          </div>
          <Link className="btn" href={`/jobs/${job.id}/script`}>
            Open script review
          </Link>
        </div>
      </div>
      <div className="card">
        <div className="row spread">
          <div>
            <strong>Tap 2 — Package</strong>{" "}
            {!job.packageInfo ? (
              <span className="badge">No package yet</span>
            ) : packageState.current ? (
              <span className="badge ok">Approved · hash matches</span>
            ) : packageState.voided ? (
              <span className="badge bad">Approval void — package changed</span>
            ) : (
              <span className="badge warn">Awaiting decision</span>
            )}
            {job.packageInfo && <div className="hash">current package hash: {packageState.currentHash}</div>}
          </div>
          <Link className="btn" href={`/jobs/${job.id}/package`}>
            Open package review
          </Link>
        </div>
      </div>

      <h2>Linked facts (Fact Registry)</h2>
      <div className="card">
        {facts.length === 0 && <p className="meta">No facts linked yet — a script cannot go to review without them.</p>}
        {facts.map((f) => (
          <div className="fact" key={f.id}>
            <strong>{f.statement}</strong>
            <div>
              Value: <strong>{f.value}</strong>
              {f.taxYear ? ` · Tax year ${f.taxYear}` : ""} · Retrieved {f.retrievedOn}
            </div>
            <div className="excerpt">“{f.sourceExcerpt}”</div>
            <div className="meta">Source: {f.sourceUrl}</div>
          </div>
        ))}
      </div>
    </>
  );
}
