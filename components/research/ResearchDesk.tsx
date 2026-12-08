"use client";

/**
 * Research Desk UI (combined brief §3, §11C).
 *
 * Honesty rules baked into this component:
 * - A reference with no transcript says so; an analysis records what it
 *   actually saw (input coverage) and stub analyses are badged as stubs.
 * - Metrics render only when observed (with their observation time);
 *   missing metrics say "not observed", never 0.
 * - A queued run is labelled queued — the worker (Ren) runs it from the
 *   execution plane; this page never pretends a run happened.
 * - Every idea carries "Claims unverified" until the job flow checks it.
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  addReference,
  createJobFromIdea,
  decideIdea,
  requestResearchRun,
  seedResearchConfigs,
  updateResearchConfig,
} from "@/lib/research-actions";
import { nextScheduledRun } from "@/lib/research-schedule";
import type {
  ReferenceAnalysis,
  ReferenceMetrics,
  ResearchConfig,
  ResearchIdea,
  ResearchReference,
  ResearchRun,
} from "@/lib/types";
import { StudioBadge, StudioButton, StudioDate, studioSurface } from "@/components/ui/studio-primitives";
import { cn } from "@/lib/utils";

export interface IdeaView {
  idea: ResearchIdea;
  area: string | null;
  reference: {
    title: string | null;
    sourceUrl: string;
    platform: string;
    creator: string | null;
    accessibility: ResearchReference["accessibility"];
    metrics: ReferenceMetrics | null;
  } | null;
  analysis: ReferenceAnalysis | null;
}

const RUN_STATE_TONE: Record<ResearchRun["state"], "neutral" | "blue" | "amber" | "green"> = {
  queued: "amber",
  running: "blue",
  completed: "green",
  partial: "amber",
  failed: "neutral",
};

function MetricsLine({ metrics }: { metrics: ReferenceMetrics | null }) {
  if (!metrics || (metrics.views === undefined && metrics.likes === undefined && metrics.comments === undefined)) {
    return <span className="text-[#96a0af]">Performance: not observed</span>;
  }
  const parts: string[] = [];
  if (metrics.views !== undefined) parts.push(`${metrics.views.toLocaleString("en-CA")} views`);
  if (metrics.likes !== undefined) parts.push(`${metrics.likes.toLocaleString("en-CA")} likes`);
  if (metrics.comments !== undefined) parts.push(`${metrics.comments.toLocaleString("en-CA")} comments`);
  return (
    <span>
      {parts.join(" · ")}
      {metrics.observedAt ? <> · observed <StudioDate value={metrics.observedAt} /></> : null}
    </span>
  );
}

function AnalysisBlock({ analysis }: { analysis: ReferenceAnalysis }) {
  const sections = [
    ["Hook", analysis.hook],
    ["Problem", analysis.problem],
    ["Development / twist", analysis.development],
    ["Call to action", analysis.cta],
  ] as const;
  return (
    <div className="mt-3 grid gap-2 text-[13px] leading-6 text-[#53617a]">
      <p className="m-0">
        <strong className="text-[#19243a]">Coverage:</strong>{" "}
        {analysis.inputCoverage.replaceAll("_", " ")} — the analysis only saw this much of the reference.
        {analysis.stub && (
          <span className="ml-2">
            <StudioBadge tone="amber">Stub analysis — no LLM key configured; fixture text, not a real analysis</StudioBadge>
          </span>
        )}
      </p>
      {analysis.summary && <p className="m-0"><strong className="text-[#19243a]">Summary:</strong> {analysis.summary}</p>}
      {sections.map(([label, s]) => s ? (
        <p key={label} className="m-0">
          <strong className="text-[#19243a]">{label}:</strong> {s.text}
          {s.evidence ? <span className="text-[#96a0af]"> ({s.evidence})</span> : null}
        </p>
      ) : null)}
      {analysis.formatNotes && <p className="m-0"><strong className="text-[#19243a]">Format:</strong> {analysis.formatNotes}</p>}
      {analysis.relevance && <p className="m-0"><strong className="text-[#19243a]">Relevance:</strong> {analysis.relevance}</p>}
      {analysis.adaptationAngles.length > 0 && (
        <p className="m-0"><strong className="text-[#19243a]">Adaptation angles:</strong> {analysis.adaptationAngles.join(" · ")}</p>
      )}
      {analysis.limitations && <p className="m-0"><strong className="text-[#19243a]">Limitations:</strong> {analysis.limitations}</p>}
      <p className="m-0 text-xs text-[#96a0af]">
        {analysis.provider ?? "unknown provider"} · {analysis.model ?? "unknown model"} · prompt {analysis.promptVersion ?? "?"}
        {analysis.confidence ? ` · confidence ${analysis.confidence}` : ""}
      </p>
    </div>
  );
}

function IdeaCard({ view }: { view: IdeaView }) {
  const { idea, reference, analysis, area } = view;
  const [open, setOpen] = useState(false);
  return (
    <article className={cn(studioSurface, "flex flex-col p-5")}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {area && <StudioBadge tone="blue">{area}</StudioBadge>}
        <StudioBadge>{idea.format}</StudioBadge>
        {idea.status === "saved" && <StudioBadge tone="green">Saved</StudioBadge>}
        {idea.status === "dismissed" && <StudioBadge tone="neutral">Dismissed</StudioBadge>}
        {idea.status === "job_created" && <StudioBadge tone="green">Job created</StudioBadge>}
      </div>
      <h3 className="m-0 text-[15px] font-bold leading-snug text-[#19243a]">{idea.title}</h3>
      {idea.suggestedHook && (
        <p className="mb-0 mt-2 text-[13px] italic leading-6 text-[#53617a]">“{idea.suggestedHook}”</p>
      )}
      {idea.rationale && <p className="mb-0 mt-2 text-[13px] leading-6 text-[#53617a]">{idea.rationale}</p>}
      {idea.outline && open && (
        <p className="mb-0 mt-2 whitespace-pre-wrap text-[13px] leading-6 text-[#53617a]">
          <strong className="text-[#19243a]">Outline:</strong>{"\n"}{idea.outline}
        </p>
      )}
      <div className="mt-3 text-xs leading-5 text-[#798398]">
        {reference ? (
          <p className="m-0">
            Source:{" "}
            <a href={reference.sourceUrl} target="_blank" rel="noreferrer" className="font-semibold text-[#4667d8] underline-offset-4 hover:underline">
              {reference.title ?? reference.sourceUrl}
            </a>{" "}
            · {reference.platform}
            {reference.creator ? ` · ${reference.creator}` : ""}
            {reference.accessibility === "inaccessible" ? " · marked inaccessible" : ""}
            <br />
            <MetricsLine metrics={reference.metrics} />
          </p>
        ) : (
          <p className="m-0">Source: no reference linked.</p>
        )}
        <p className="m-0 mt-1 font-semibold text-[#b45309]">Factual claims unverified — checked against the Fact Registry only inside the job flow.</p>
      </div>
      {analysis && open && <AnalysisBlock analysis={analysis} />}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
        <StudioButton type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? "Hide details" : "View idea"}
        </StudioButton>
        {idea.status === "job_created" && idea.createdJobId ? (
          <Link href={`/jobs/${idea.createdJobId}`} className="text-sm font-bold text-[#4667d8] underline-offset-4 hover:underline">
            Open the job →
          </Link>
        ) : (
          <>
            {idea.status !== "saved" && idea.status !== "dismissed" && (
              <form action={decideIdea}>
                <input type="hidden" name="ideaId" value={idea.id} />
                <input type="hidden" name="decision" value="saved" />
                <StudioButton type="submit">Save idea</StudioButton>
              </form>
            )}
            {idea.status === "saved" && (
              <form action={decideIdea}>
                <input type="hidden" name="ideaId" value={idea.id} />
                <input type="hidden" name="decision" value="proposed" />
                <StudioButton type="submit">Return to list</StudioButton>
              </form>
            )}
            {idea.status !== "dismissed" && (
              <form action={decideIdea} className="flex items-center gap-2">
                <input type="hidden" name="ideaId" value={idea.id} />
                <input type="hidden" name="decision" value="dismissed" />
                <label className="sr-only" htmlFor={`reason-${idea.id}`}>Dismissal reason (optional)</label>
                <input id={`reason-${idea.id}`} name="reason" type="text" placeholder="Reason (optional)"
                  className="min-h-11 rounded-md border border-[#d4dae4] bg-white px-3 text-sm text-[#19243a]" />
                <StudioButton type="submit">Dismiss</StudioButton>
              </form>
            )}
            {idea.status !== "dismissed" && (
              <form action={createJobFromIdea}>
                <input type="hidden" name="ideaId" value={idea.id} />
                <StudioButton type="submit" variant="primary">Create job</StudioButton>
              </form>
            )}
          </>
        )}
      </div>
      {idea.decisionReason && (
        <p className="mb-0 mt-2 text-xs text-[#96a0af]">Decision note: {idea.decisionReason}</p>
      )}
    </article>
  );
}

export function ResearchDesk({
  configs, runs, references, analyses, ideas, channelSlugs, error, notice, jobCreated,
}: {
  configs: ResearchConfig[];
  runs: ResearchRun[];
  references: ResearchReference[];
  analyses: Record<string, ReferenceAnalysis>;
  ideas: IdeaView[];
  channelSlugs: string[];
  error?: string;
  notice?: string;
  jobCreated?: string;
}) {
  const [query, setQuery] = useState("");
  const [areaFilter, setAreaFilter] = useState<string>("all");
  const [showAdd, setShowAdd] = useState(false);

  const areas = useMemo(() => [...new Set(ideas.map((v) => v.area).filter(Boolean))] as string[], [ideas]);
  const visibleIdeas = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ideas.filter((v) => {
      if (areaFilter !== "all" && v.area !== areaFilter) return false;
      if (!q) return true;
      const hay = `${v.idea.title} ${v.idea.rationale} ${v.idea.suggestedHook} ${v.area ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [ideas, query, areaFilter]);

  const latestRun = runs[0] ?? null;
  const lastGoodRun = runs.find((r) => r.state === "completed" || r.state === "partial") ?? null;
  const cfgById = new Map(configs.map((c) => [c.id, c]));

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="m-0 text-[10px] font-extrabold uppercase tracking-[1.5px] text-[#b8944b]">Research & inspiration</p>
          <h1 className="mb-1 mt-2 text-[30px] font-bold tracking-tight text-[#19243a]">Research desk</h1>
          <p className="m-0 max-w-[640px] text-sm leading-relaxed text-[#798398]">
            Discover ideas, understand what works, and make them your own. A reference is inspiration,
            never a fact source — and nothing here approves, renders or posts.
          </p>
        </div>
        <div className="flex gap-2">
          <StudioButton type="button" onClick={() => setShowAdd((v) => !v)} aria-expanded={showAdd}>
            + Add reference
          </StudioButton>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-[10px] border border-[#f3c6c2] bg-[#fbe7e5] px-4 py-3 text-sm text-[#b3261e]">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-4 rounded-[10px] border border-[#bfe3cc] bg-[#e9f7f1] px-4 py-3 text-sm text-[#2f7a56]">
          {notice}
        </p>
      )}
      {jobCreated && (
        <p role="status" className="mt-4 rounded-[10px] border border-[#bfe3cc] bg-[#e9f7f1] px-4 py-3 text-sm text-[#2f7a56]">
          Job created and queued:{" "}
          <Link href={`/jobs/${jobCreated}`} className="font-bold underline underline-offset-4">{jobCreated}</Link>
          {" "}— it has no script and no approval; it starts exactly like any other queued job.
        </p>
      )}

      {configs.length === 0 ? (
        <div className={cn(studioSurface, "mt-6 p-6")}>
          <h2 className="m-0 text-lg font-semibold text-[#19243a]">No research areas yet</h2>
          <p className="mb-4 text-sm leading-6 text-[#53617a]">
            Set up the three standing research areas — Canadian tax and accounting, LedgerPro and product
            training, practical AI education. You can retarget each area&apos;s channel and idea cap afterwards.
          </p>
          <form action={seedResearchConfigs}>
            <StudioButton type="submit" variant="primary">Set up the research areas</StudioButton>
          </form>
        </div>
      ) : (
        <>
          {/* Run status */}
          <section aria-label="Research runs" className={cn(studioSurface, "mt-6 p-5")}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="m-0 text-[15px] font-bold text-[#19243a]">Research runs</h2>
              <div className="flex flex-wrap gap-2">
                {configs.filter((c) => c.enabled).map((c) => (
                  <form key={c.id} action={requestResearchRun}>
                    <input type="hidden" name="configId" value={c.id} />
                    <StudioButton type="submit" variant="primary">✧ Run research — {c.area}</StudioButton>
                  </form>
                ))}
              </div>
            </div>
            {latestRun ? (
              <p className="mb-0 mt-3 text-sm leading-6 text-[#53617a]">
                Latest run ({cfgById.get(latestRun.configId)?.area ?? "unknown area"}):{" "}
                <StudioBadge tone={RUN_STATE_TONE[latestRun.state]}>{latestRun.state}</StudioBadge>{" "}
                · {latestRun.sourcesProcessed} source(s) · {latestRun.ideasProduced} idea(s) ·{" "}
                <StudioDate value={latestRun.createdAt} />
                {latestRun.state === "queued" && " — queued runs wait for the research worker (Ren); requesting a run does not analyze anything by itself."}
                {latestRun.state === "failed" && latestRun.errorSummary ? ` — ${latestRun.errorSummary}` : ""}
                {lastGoodRun && latestRun.id !== lastGoodRun.id && (
                  <> · Last successful run <StudioDate value={lastGoodRun.createdAt} /> ({lastGoodRun.ideasProduced} idea(s)).</>
                )}
              </p>
            ) : (
              <p className="mb-0 mt-3 text-sm text-[#53617a]">
                No runs yet. A manual run queues work for the research worker; references you add are
                analyzed for structure — hook, problem, development, call to action — and turned into
                original idea cards.
              </p>
            )}
            {runs.length > 1 && (
              <ul className="mb-0 mt-3 list-none p-0 text-xs text-[#798398]">
                {runs.slice(1, 6).map((r) => (
                  <li key={r.id} className="border-t border-[#f0f1f4] py-1.5">
                    {cfgById.get(r.configId)?.area ?? "unknown area"} · {r.state} · {r.ideasProduced} idea(s) ·{" "}
                    <StudioDate value={r.createdAt} />
                    {r.errorSummary ? ` · ${r.errorSummary}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Add reference */}
          {showAdd && (
            <form action={addReference} className={cn(studioSurface, "mt-4 grid gap-3 p-5")} aria-label="Add a reference">
              <h2 className="m-0 text-[15px] font-bold text-[#19243a]">Add a reference</h2>
              <p className="m-0 text-[13px] leading-6 text-[#53617a]">
                Save a link plus, ideally, a transcript you supply. A link alone is metadata — the analyzer
                will say it only saw the metadata, and will never claim it watched the video.
              </p>
              <div className="grid gap-3 md:grid-cols-2">
                <label className="grid gap-1 text-[13px] font-semibold text-[#19243a]">
                  Reference URL *
                  <input name="sourceUrl" type="url" required placeholder="https://…"
                    className="min-h-11 rounded-md border border-[#d4dae4] bg-white px-3 text-sm font-normal" />
                </label>
                <label className="grid gap-1 text-[13px] font-semibold text-[#19243a]">
                  Research area
                  <select name="configId" className="min-h-11 rounded-md border border-[#d4dae4] bg-white px-3 text-sm font-normal" defaultValue="">
                    <option value="">No area (library only)</option>
                    {configs.map((c) => <option key={c.id} value={c.id}>{c.area}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-[13px] font-semibold text-[#19243a]">
                  Title (if known)
                  <input name="title" type="text" className="min-h-11 rounded-md border border-[#d4dae4] bg-white px-3 text-sm font-normal" />
                </label>
                <label className="grid gap-1 text-[13px] font-semibold text-[#19243a]">
                  Creator (if known)
                  <input name="creator" type="text" className="min-h-11 rounded-md border border-[#d4dae4] bg-white px-3 text-sm font-normal" />
                </label>
              </div>
              <label className="grid gap-1 text-[13px] font-semibold text-[#19243a]">
                Transcript you supply (optional, max 20,000 characters)
                <textarea name="transcript" rows={4} className="rounded-md border border-[#d4dae4] bg-white px-3 py-2 text-sm font-normal" />
              </label>
              <label className="grid gap-1 text-[13px] font-semibold text-[#19243a]">
                Your notes (optional)
                <textarea name="notes" rows={2} className="rounded-md border border-[#d4dae4] bg-white px-3 py-2 text-sm font-normal"
                  placeholder="What caught your attention?" />
              </label>
              <div>
                <StudioButton type="submit" variant="primary">Save reference</StudioButton>
              </div>
            </form>
          )}

          {/* Ideas */}
          <div className="mb-3 mt-8 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="m-0 text-[17px] font-bold text-[#19243a]">Ideas for you</h2>
              <p className="m-0 mt-1 text-xs text-[#929bad]">Thought starters, not ready-to-publish content.</p>
            </div>
          </div>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="idea-search">Search ideas or topics</label>
            <input id="idea-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="⌕  Search ideas or topics"
              className="min-h-11 min-w-[230px] flex-1 rounded-[10px] border border-[#e4e7ec] bg-white px-3.5 text-sm text-[#27344a]" />
            <button type="button" onClick={() => setAreaFilter("all")} aria-pressed={areaFilter === "all"}
              className={cn("min-h-11 rounded-full border px-3.5 text-xs font-semibold",
                areaFilter === "all" ? "border-[#263c68] bg-[#263c68] text-white" : "border-[#e7eaf0] bg-white text-[#748093]")}>
              All ideas
            </button>
            {areas.map((a) => (
              <button key={a} type="button" onClick={() => setAreaFilter(a)} aria-pressed={areaFilter === a}
                className={cn("min-h-11 rounded-full border px-3.5 text-xs font-semibold",
                  areaFilter === a ? "border-[#263c68] bg-[#263c68] text-white" : "border-[#e7eaf0] bg-white text-[#748093]")}>
                {a}
              </button>
            ))}
          </div>
          {visibleIdeas.length === 0 ? (
            <div className={cn(studioSurface, "p-8 text-center text-sm text-[#929cad]")}>
              {ideas.length === 0
                ? "No ideas yet — they arrive when a research run completes."
                : "No ideas match your search."}
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {visibleIdeas.map((v) => <IdeaCard key={v.idea.id} view={v} />)}
            </div>
          )}

          {/* References */}
          <h2 className="mb-3 mt-10 text-[17px] font-bold text-[#19243a]">Reference library</h2>
          {references.length === 0 ? (
            <div className={cn(studioSurface, "p-8 text-center text-sm text-[#929cad]")}>
              No references yet. Add one above — a link plus any transcript you can supply.
            </div>
          ) : (
            <div className={cn(studioSurface, "divide-y divide-[#f0f1f4] px-5")}>
              {references.map((r) => {
                const a = analyses[r.id];
                return (
                  <div key={r.id} className="py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <a href={r.sourceUrl} target="_blank" rel="noreferrer"
                        className="text-sm font-bold text-[#19243a] underline-offset-4 hover:underline">
                        {r.title ?? r.sourceUrl}
                      </a>
                      <StudioBadge>{r.platform}</StudioBadge>
                      <StudioBadge tone={r.status === "analyzed" ? "green" : r.status === "failed" ? "neutral" : "amber"}>
                        {r.status}
                      </StudioBadge>
                      {r.accessibility === "inaccessible" && <StudioBadge tone="amber">inaccessible</StudioBadge>}
                      {!r.transcriptText && <StudioBadge>no transcript supplied</StudioBadge>}
                    </div>
                    <p className="mb-0 mt-1 text-xs text-[#798398]">
                      {r.creator ? `${r.creator} · ` : ""}added <StudioDate value={r.createdAt} /> · via {r.obtainedVia.replaceAll("_", " ")}
                      {" · "}<MetricsLine metrics={r.metrics} />
                    </p>
                    {r.ownerNotes && <p className="mb-0 mt-1 text-[13px] text-[#53617a]">Your notes: {r.ownerNotes}</p>}
                    {a ? <AnalysisBlock analysis={a} /> : (
                      <p className="mb-0 mt-2 text-[13px] text-[#96a0af]">Not analyzed yet — it will be picked up by the next run for its area.</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Research areas */}
          <h2 className="mb-3 mt-10 text-[17px] font-bold text-[#19243a]">Research areas</h2>
          <div className="grid gap-4 lg:grid-cols-3">
            {configs.map((c) => {
              const next = nextScheduledRun(c, new Date());
              return (
                <form key={c.id} action={updateResearchConfig} className={cn(studioSurface, "grid gap-3 p-5")} aria-label={`Research area ${c.area}`}>
                  <input type="hidden" name="configId" value={c.id} />
                  <h3 className="m-0 text-[15px] font-bold text-[#19243a]">{c.area}</h3>
                  <label className="grid gap-1 text-[13px] font-semibold text-[#19243a]">
                    Audience
                    <input name="audience" type="text" defaultValue={c.audience}
                      className="min-h-11 rounded-md border border-[#d4dae4] bg-white px-3 text-sm font-normal" />
                  </label>
                  <label className="grid gap-1 text-[13px] font-semibold text-[#19243a]">
                    Job channel
                    <select name="channelSlug" defaultValue={c.channelSlug ?? ""}
                      className="min-h-11 rounded-md border border-[#d4dae4] bg-white px-3 text-sm font-normal">
                      <option value="">Not set — ideas cannot become jobs yet</option>
                      {channelSlugs.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1 text-[13px] font-semibold text-[#19243a]">
                    Max ideas per run
                    <input name="maxIdeas" type="number" min={1} max={24} defaultValue={c.maxIdeas}
                      className="min-h-11 rounded-md border border-[#d4dae4] bg-white px-3 text-sm font-normal" />
                  </label>
                  <label className="flex min-h-11 items-center gap-2 text-[13px] font-semibold text-[#19243a]">
                    <input name="enabled" type="checkbox" defaultChecked={c.enabled} className="size-4" />
                    Area enabled
                  </label>
                  <p className="m-0 text-xs leading-5 text-[#798398]">
                    Topic terms: {c.topicTerms.join(", ") || "—"}<br />
                    Exclusions: {c.exclusions.join(", ") || "—"}<br />
                    Schedule: {c.scheduleEnabled
                      ? <>daily at {c.scheduleLocalTime} {c.scheduleTimezone}{next ? <> · next <StudioDate value={next.toISOString()} /></> : ""}</>
                      : <>off — scheduled runs stay disabled until you approve activation (manual runs only)</>}
                  </p>
                  <div>
                    <StudioButton type="submit">Save area</StudioButton>
                  </div>
                </form>
              );
            })}
          </div>

          {/* How it works */}
          <div className={cn(studioSurface, "mt-10 p-5")}>
            <h2 className="m-0 text-[15px] font-bold text-[#19243a]">How it works</h2>
            <p className="mb-0 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#53617a]">
              <span>① Find references</span><span aria-hidden="true">→</span>
              <span>② Analyze structure</span><span aria-hidden="true">→</span>
              <span>③ Choose an idea</span><span aria-hidden="true">→</span>
              <span>④ Create a queued job</span><span aria-hidden="true">→</span>
              <span>⑤ Your two taps, as always</span>
            </p>
          </div>
        </>
      )}
    </>
  );
}
