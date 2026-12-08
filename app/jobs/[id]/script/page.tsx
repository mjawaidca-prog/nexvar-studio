import Link from "next/link";
import { notFound } from "next/navigation";
import { runScriptSpecialist, setJobProductionStyle, simulateScriptEdit } from "@/lib/actions";
import { PRODUCTION_STYLES } from "@/lib/production-styles";
import { draftingGuard } from "@/lib/agents/invoke";
import { getAgent } from "@/lib/agents/registry";
import { scriptSpecialistFor } from "@/lib/agents/routing";
import {
  getApprovalState,
  getApprovals,
  getFactsForJob,
  getJob,
  getLatestAgentRun,
  listCreditEntries,
} from "@/lib/data";
import { ScriptReviewClient } from "@/components/review/ScriptReviewClient";
import { StudioShell } from "@/components/ui/StudioShell";
import { STUDIO_NAV } from "@/components/ui/studio-nav";

export const dynamic = "force-dynamic";

export default async function ScriptReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ run?: string; error?: string }>;
}) {
  const { id } = await params;
  const { run, error } = await searchParams;
  const job = await getJob(id);
  if (!job) notFound();

  const facts = await getFactsForJob(job);
  const state = await getApprovalState(job, "script");
  const history = state.latest;
  const approvals = await getApprovals(job.id);
  const creditEntries = (await listCreditEntries()).slice().reverse(); // newest-first for CreditChip (see app/inbox/page.tsx)
  const specialist = getAgent(scriptSpecialistFor(job));
  const guard = draftingGuard(job, approvals);
  const latestRun = await getLatestAgentRun(job.id);

  return (
    <>
      <p className="meta">
        <Link href={`/jobs/${job.id}`}>← {job.title}</Link>
      </p>

      {error && (
        <div className="card" role="alert" style={{ marginBottom: 16, borderColor: "#b3261e", color: "#b3261e" }}>
          <strong>Decision not recorded.</strong> {error}
        </div>
      )}

      <StudioShell navigation={STUDIO_NAV} active="pipeline" creditEntries={creditEntries}>
        <ScriptReviewClient job={job} facts={facts} approvalState={state} />
      </StudioShell>

      <div className="card" style={{ marginTop: 16 }}>
        <strong>Production style</strong>
        <p className="meta" style={{ marginTop: 8 }}>
          Pick the look before production spends anything. Lively presenter is the house style
          for every video; screen-led is the exception for pure screen walkthroughs. Changing the
          style is production direction only — it never voids your script approval.
        </p>
        <form action={setJobProductionStyle} style={{ marginTop: 10 }}>
          <input type="hidden" name="jobId" value={job.id} />
          {PRODUCTION_STYLES.map((s) => (
            <label key={s.id} style={{ display: "block", marginBottom: 10 }}>
              <input
                type="radio"
                name="productionStyle"
                value={s.id}
                defaultChecked={job.productionStyle === s.id}
              />{" "}
              <strong>{s.pickerLabel}</strong> — {s.pickerDetail}
              {s.id === "lively_presenter" && <span className="badge ok"> House style</span>}
            </label>
          ))}
          <div className="row" style={{ marginTop: 12 }}>
            <button type="submit">Save style</button>
          </div>
        </form>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <strong>Hash record</strong>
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
        <p className="meta" style={{ marginTop: 8 }}>
          Approving records a hash-bound approval row: the approval stays valid only while the
          script is byte-for-byte the script you approved. Any later edit voids it.
        </p>
      </div>

      {run && (
        <div className="card">
          {run === "drafted" && (
            <p>
              <span className="badge ok">✓ Specialist draft written</span> — the {specialist.name}{" "}
              drafted the script. It has NO approval: it awaits your Tap 1 like any draft.
            </p>
          )}
          {run === "stub" && (
            <p>
              <span className="badge bad">STUB draft written — not a real draft</span> — no
              LLM API key is configured, so the deterministic stub produced fixture text. The
              script carries the stub banner and the summary is marked [STUB]. Do not approve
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
              and the script is unchanged.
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
          linked to the job (no linked facts → the run is refused and the refusal is recorded), writes
          the draft for Tap 1, and never touches an approval: a current Tap 1 is never
          overwritten, and a fresh draft still needs your tap. With an LLM API key configured the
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

      <div className="card">
        <strong>Scaffold demo — prove the hash rule:</strong>
        <p className="meta">
          This button simulates the execution plane returning an edited script. The edit changes the
          content hash, so any existing approval flips to VOID and the job returns to review.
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
