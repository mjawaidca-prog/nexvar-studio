"use client";

// Assumption: English narration is estimated at 150 whitespace-delimited words per minute; facts arrive already resolved.
import type { ApprovalState, Fact, Job } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ApprovalPanel, type ApprovalCallback, type ChangesCallback } from "@/components/ui/ApprovalPanel";
import { bodyCopy, panelTitle, StudioDate, studioLink, studioSurface } from "@/components/ui/studio-primitives";

type Props = {
  job: Job;
  facts: Fact[];
  approvalState: ApprovalState;
  onApprove: ApprovalCallback;
  onRequestChanges: ChangesCallback;
  // ADAPTED (integration): the host's script-stage gates (no script text yet,
  // no facts linked — the blueprint fact gate) are expressed through the same
  // blockReasons channel PackageReview already uses, so the panel disables
  // approval and says why instead of relying on the callback to fail.
  blockReasons?: readonly string[];
};

function runtime(text: string) {
  const count = text.trim().match(/\S+/gu)?.length ?? 0;
  if (!count) return null;
  const total = Math.max(1, Math.round(count * 60 / 150));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return minutes ? minutes + " min " + seconds + " sec" : seconds + " sec";
}

function sourceLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function FactCard({ fact }: { fact: Fact }) {
  const href = sourceLink(fact.sourceUrl);
  return <article className={cn(studioSurface, "min-w-0 space-y-3 p-4")}>
    <h3 className="m-0 text-sm font-semibold wrap-anywhere">{fact.statement}</h3>
    <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
      <dt className="text-[#c5cdda]">Value</dt><dd className="m-0 wrap-anywhere">{fact.value}</dd>
      <dt className="text-[#c5cdda]">Tax year</dt><dd className="m-0 tabular-nums">{fact.taxYear ?? "—"}</dd>
      <dt className="text-[#c5cdda]">Source</dt><dd className="m-0 wrap-anywhere">
        {href ? <a className={studioLink} href={href}>{fact.sourceUrl}</a> : <span>No valid source link</span>}
      </dd>
      <dt className="text-[#c5cdda]">Retrieved on</dt><dd className="m-0 tabular-nums"><StudioDate value={fact.retrievedOn} showTime={false} /></dd>
    </dl>
    <blockquote className="m-0 border-l-2 border-[#53647c] pl-3 text-sm leading-6 whitespace-pre-wrap wrap-anywhere text-[#c5cdda]">
      {fact.sourceExcerpt}
    </blockquote>
  </article>;
}

export function ScriptReview({ job, facts, approvalState, onApprove, onRequestChanges, blockReasons = [] }: Props) {
  const estimate = runtime(job.scriptText);
  return <div className="studio-ui min-w-0 space-y-5 text-[#F3F5F7]">
    <header><p className={cn(bodyCopy, "m-0 font-semibold")}>Script Review</p>
      <h1 className="m-0 text-2xl font-semibold wrap-anywhere">{job.title}</h1></header>
    <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section aria-label="Script" className={cn(studioSurface, "min-w-0 self-start space-y-4 p-4 sm:p-5")}>
        <h2 className={panelTitle}>Script</h2>
        <p className={cn(bodyCopy, "m-0 whitespace-pre-wrap wrap-anywhere")}>{job.scriptSummary}</p>
        {estimate && <p className="m-0 text-sm tabular-nums text-[#c5cdda]"><strong>Estimated runtime:</strong> {estimate}</p>}
        <div className="border-t border-[#39465a] pt-4">
          <p className="m-0 text-base leading-7 whitespace-pre-wrap wrap-anywhere">{job.scriptText}</p>
        </div>
      </section>
      <section aria-label="Fact Registry" className="min-w-0 space-y-3">
        <h2 className={panelTitle}>Fact Registry</h2>
        {facts.length ? facts.map((fact) => <FactCard key={fact.id} fact={fact} />)
          : <p className={cn(studioSurface, bodyCopy, "m-0 p-4")}>No facts were supplied for this script.</p>}
      </section>
    </div>
    <ApprovalPanel key={JSON.stringify([job.id, approvalState.currentHash])} stage="script"
      approvalState={approvalState} onApprove={onApprove} onRequestChanges={onRequestChanges}
      blockReasons={blockReasons} />
  </div>;
}
