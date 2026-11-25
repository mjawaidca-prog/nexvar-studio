import Link from "next/link";
import { notFound } from "next/navigation";
import {
  approveScript,
  requestScriptChanges,
  runScriptSpecialist,
  simulateScriptEdit,
} from "@/lib/actions";
import { draftingGuard } from "@/lib/agents/invoke";
import { getAgent } from "@/lib/agents/registry";
import { scriptSpecialistFor } from "@/lib/agents/routing";
import { getApprovalState, getApprovals, getFactsForJob, getJob, getLatestAgentRun } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function ScriptReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ run?: string }>;
}) {
  const { id } = await params;
  const { run } = await searchParams;
  const job = await getJob(id);
  if (!job) notFound();

  const facts = await getFactsForJob(job);
  const state = await getApprovalState(job, "script");
  const history = state.latest;
  const approvals = await getApprovals(job.id);
  const specialist = getAgent(scriptSpecialistFor(job));
  const guard = draftingGuard(job, approvals);
  const latestRun = await getLatestAgentRun(job.id);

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

      {run && (
        <div className="card">
          {run === "drafted" && (
            <p>
              <span className="badge ok">✓ Specialist draft written</span> — the {specialist.name}{" "}
              drafted the script below. It has NO approval: it awaits your Tap 1 like any draft.
            </p>
          )}
          {run === "stub" && (
            <p>
              <span className="badge bad">STUB draft written — not a real draft</span> — no
              OPENAI_API_KEY is configured, so the deterministic stub produced fixture text. The
              script below carries the stub banner and the summary is marked [STUB]. Do not approve
              it as a real draft.
            </p>
          )}
          {run === "blocked" && (
            <p>
              <span className="badge bad">The specialist refused to draft</span>
              {latestRun ? <> — {latestRun.summary}</> : " — see the latest run below."}
            </p>
          )}
          {run === "refused" && (
            <p>
              <span className="badge bad">Run refused before drafting</span>
              {latestRun ? <> — {latestRun.summary}</> : " — the drafting guard stopped this run; the reason is recorded in the run log."}
            </p>
          )}
          {run === "failed" && (
            <p>
              <span className="badge bad">The specialist run failed</span>
              {latestRun ? <> — {latestRun.summary}</> : " — see the latest run below."}
            </p>
          )}
          {run === "unwritten" && (
            <p>
              <span className="badge bad">Draft NOT saved</span> — the specialist produced a draft
              but the worker write-back is not configured for this backend, so nothing was written
              and the script below is unchanged.
            </p>
          )}
        </div>
      )}

      <div className="card">
        <div className="row spread">
          <strong>Draft with the {specialist.name}</strong>
          <span className="badge warn">Specialist run — records an agent run, never an approval</span>
        </div>
        <p className="meta" style={{ marginTop: 8 }}>
          This job kind is drafted by the {specialist.name}. A run drafts ONLY from the facts
          linked below (no linked facts → the run is refused and the refusal is recorded), writes
          the draft here for Tap 1, and never touches an approval: a current Tap 1 is never
          overwritten, and a fresh draft still needs your tap. With OPENAI_API_KEY configured the
          specialist drafts with the real model; without it, the deterministic stub produces
          clearly-labelled fixture text — presented as a stub, never as a real draft.
        </p>
        {guard.ok ? (
          <form action={runScriptSpecialist} style={{ marginTop: 10 }}>
            <input type="hidden" name="jobId" value={job.id} />
            <button type="submit" className="secondary">
              Run {specialist.name}
            </button>
          </form>
        ) : (
          <>
            <div className="row" style={{ marginTop: 10 }}>
              <button type="button" className="secondary" disabled>
                Run {specialist.name}
              </button>
            </div>
            <p className="meta" style={{ marginTop: 8 }}>{guard.reason}</p>
          </>
        )}
        {latestRun && (
          <div className="hash" style={{ marginTop: 10 }}>
            latest agent run: {latestRun.agent_id} · {latestRun.status} ·{" "}
            {latestRun.started_at.slice(0, 16).replace("T", " ")}
            <br />
            {latestRun.summary}
          </div>
        )}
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
