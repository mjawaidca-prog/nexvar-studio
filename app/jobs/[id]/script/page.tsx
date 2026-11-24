import Link from "next/link";
import { notFound } from "next/navigation";
import {
  approveScript,
  requestScriptChanges,
  simulateScriptEdit,
} from "@/lib/actions";
import { getApprovalState, getFactsForJob, getJob } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function ScriptReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const job = await getJob(id);
  if (!job) notFound();

  const facts = await getFactsForJob(job);
  const state = await getApprovalState(job, "script");
  const history = state.latest;

  return (
    <>
      <p className="meta">
        <Link href={`/jobs/${job.id}`}>← {job.title}</Link>
      </p>
      <h1>Script Review — Tap 1</h1>
      <p className="sub">
        Approving records a hash-bound approval row: the approval stays valid only while the
        script below is byte-for-byte the script you approved. Any later edit voids it.
      </p>

      <div className="card">
        <div className="row spread">
          <strong>Approval state</strong>
          {state.current ? (
            <span className="badge ok">Approved — hash matches current script</span>
          ) : state.voided ? (
            <span className="badge bad">VOID — script changed after approval</span>
          ) : history?.decision === "changes_requested" ? (
            <span className="badge bad">Changes requested</span>
          ) : (
            <span className="badge warn">Awaiting your tap</span>
          )}
        </div>
        <div className="hash" style={{ marginTop: 8 }}>
          current script hash: {state.currentHash}
          {history && (
            <>
              <br />
              latest decision: {history.decision} by {history.decidedBy} · {history.decidedAt.slice(0, 10)} · against
              hash {history.contentHash}
              {history.note ? ` · “${history.note}”` : ""}
            </>
          )}
        </div>
      </div>

      <h2>Script</h2>
      {job.scriptText ? (
        <pre className="script">{job.scriptText}</pre>
      ) : (
        <div className="card">
          <p className="meta">No script drafted yet. The execution plane (Ren) drafts it, links its facts, then sends it here.</p>
        </div>
      )}

      <h2>Linked facts — every number in this script traces to the registry</h2>
      <div className="card">
        {facts.length === 0 && (
          <p>
            <span className="badge bad">No facts linked</span> — under the blueprint gate, this script
            cannot be approved until its facts are linked.
          </p>
        )}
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

      <h2>Your decision</h2>
      {state.current ? (
        <div className="card">
          <p>
            <span className="badge ok">✓ Approved — Tap 1 recorded</span>
          </p>
          <p className="meta">
            You approved this script{history ? ` on ${history.decidedAt.slice(0, 10)}` : ""}. It is
            cleared for production — no further tap is needed. If the script is edited, this
            approval voids automatically and the job returns here for a fresh decision.
          </p>
        </div>
      ) : (
      <div className="card">
        <form action={approveScript}>
          <input type="hidden" name="jobId" value={job.id} />
          <label htmlFor="note-a">Note (optional)</label>
          <input id="note-a" type="text" name="note" placeholder="e.g. Approved — proceed to render" />
          <div className="row" style={{ marginTop: 14 }}>
            <button type="submit" disabled={!job.scriptText || facts.length === 0}>
              ✓ Approve script (Tap 1)
            </button>
          </div>
        </form>
        <form action={requestScriptChanges} style={{ marginTop: 18 }}>
          <input type="hidden" name="jobId" value={job.id} />
          <label htmlFor="note-c">What needs to change?</label>
          <input id="note-c" type="text" name="note" placeholder="e.g. Tighten the S5 wording" />
          <div className="row" style={{ marginTop: 14 }}>
            <button type="submit" className="danger">
              Request changes
            </button>
          </div>
        </form>
      </div>
      )}

      <div className="card">
        <strong>Scaffold demo — prove the hash rule:</strong>
        <p className="meta">
          This button simulates the execution plane returning an edited script. The edit changes the
          content hash, so any existing approval above flips to VOID and the job returns to review.
        </p>
        <form action={simulateScriptEdit}>
          <input type="hidden" name="jobId" value={job.id} />
          <button type="submit" className="secondary" disabled={!job.scriptText}>
            Simulate a script edit (demo)
          </button>
        </form>
      </div>
    </>
  );
}
