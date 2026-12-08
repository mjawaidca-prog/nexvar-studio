import Link from "next/link";
import {
  creditBalance,
  getPeriod,
  listCreditEntries,
  listIdeas,
  listJobs,
  listResearchRuns,
} from "@/lib/data";
import { StudioShell } from "@/components/ui/StudioShell";
import { STUDIO_NAV } from "@/components/ui/studio-nav";
import { StudioBadge, StudioDate, studioButtonClass } from "@/components/ui/studio-primitives";
import { awaitingAttention } from "@/lib/overview";

export const dynamic = "force-dynamic";

/**
 * Overview — the owner's morning view (combined brief §11B).
 * Everything shown is read from the real records: jobs awaiting his two
 * taps, the latest research run and its fresh ideas, production counts,
 * and the credit balance FROM THE APP LEDGER — labelled as such. The
 * HeyGen provider balance is a separate number, observed at the provider;
 * it is never presented here as if this page had read it.
 */
export default async function OverviewPage() {
  const [jobs, ideas, runs, balance, period, creditEntries] = await Promise.all([
    listJobs(),
    listIdeas(),
    listResearchRuns(),
    creditBalance(),
    getPeriod(),
    listCreditEntries(),
  ]);

  const tap1Jobs = jobs.filter((j) => j.status === "script_review");
  const tap2Jobs = jobs.filter((j) => j.status === "package_review");
  const awaiting = awaitingAttention(jobs);
  const inProduction = jobs.filter((j) => j.status === "in_production").length;
  const freshIdeas = ideas.filter((i) => i.status === "proposed");
  const latestRun = runs[0] ?? null;
  const lastGoodRun = runs.find((r) => r.state === "completed" || r.state === "partial") ?? null;

  return (
    <StudioShell navigation={STUDIO_NAV} active="overview" creditEntries={creditEntries.slice().reverse()}>
      <p className="m-0 text-[10px] font-extrabold uppercase tracking-[1.5px] text-[#b8944b]">
        Your creative headquarters
      </p>
      <h1 className="mb-1 mt-2 text-[30px] font-bold tracking-tight text-[#19243a]">Overview</h1>
      <p className="mb-6 mt-0 text-sm text-[#798398]">
        Your studio at a glance — what needs your tap, what the Research Desk found, and where production stands.
      </p>

      {/* Decisions first (ChatGPT design review, Dec 7, 2026): the actual
          jobs awaiting a tap lead the page, each with its own review
          button. When nothing is waiting, this section is absent and the
          Research Desk hero takes the top spot. */}
      {awaiting.length > 0 && (
        <section aria-label="Awaiting your attention" className="mb-5 rounded-[14px] border border-[#e5cf8f] bg-white p-5 shadow-[0_3px_14px_rgba(40,52,74,0.04)]">
          <div className="mb-1 flex items-center justify-between gap-3">
            <h2 className="m-0 text-[15px] font-bold text-[#19243a]">Awaiting your attention</h2>
            <Link href="/inbox" className="text-xs font-bold text-[#4667d8] no-underline hover:underline">Open inbox →</Link>
          </div>
          <p className="m-0 text-xs text-[#798398]">
            {awaiting.length === 1 ? "One job is waiting on your tap." : `${awaiting.length} jobs are waiting on your tap.`}
          </p>
          <ul className="m-0 list-none p-0">
            {awaiting.map((item) => (
              <li key={item.jobId} className="flex flex-wrap items-center gap-3 border-b border-[#f0f1f4] py-3.5 last:border-0">
                <div className="min-w-0 flex-1">
                  <Link href={item.reviewHref} className="text-[13px] font-bold text-[#19243a] no-underline hover:underline">
                    {item.title}
                  </Link>
                  <p className="m-0 mt-0.5 text-[11px] text-[#96a0af]">{item.channelSlug} · {item.stageLabel}</p>
                </div>
                <StudioBadge tone={item.tap === 1 ? "amber" : "green"}>{item.tapLabel}</StudioBadge>
                <Link href={item.reviewHref} className={studioButtonClass("gold")}>
                  {item.reviewLabel}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Morning Research Desk hero */}
      <section aria-label="Morning Research Desk" className="relative mb-5 overflow-hidden rounded-[17px] bg-[linear-gradient(110deg,#1b2c50,#354b70)] p-6 text-white md:p-7">
        <p className="m-0 text-[10px] font-extrabold uppercase tracking-[1.5px] text-[#e6c982]">The Morning Research Desk</p>
        <h2 className="mb-2 mt-2 text-[23px] font-bold">Good ideas, ready when you are.</h2>
        {latestRun ? (
          <p className="m-0 max-w-[560px] text-sm leading-relaxed text-[#c3cce0]">
            Latest run: <strong className="text-white">{latestRun.state}</strong>
            {" · "}{latestRun.sourcesProcessed} source(s) processed · {latestRun.ideasProduced} idea(s) produced
            {" · "}<StudioDate value={latestRun.createdAt} />
            {latestRun.state === "queued" && " — queued runs are picked up by the research worker (Ren); nothing has been analyzed yet."}
            {latestRun.state === "failed" && latestRun.errorSummary ? ` — ${latestRun.errorSummary}` : ""}
            {lastGoodRun && latestRun.id !== lastGoodRun.id
              ? ` Last successful run: ${lastGoodRun.ideasProduced} idea(s), ${new Date(lastGoodRun.createdAt).toLocaleDateString("en-CA")}.`
              : ""}
          </p>
        ) : (
          <p className="m-0 max-w-[560px] text-sm leading-relaxed text-[#c3cce0]">
            No research run yet. Add a reference and start a manual run — the Desk analyzes its structure
            (hook, problem, development, call to action) and drafts original ideas for your review.
          </p>
        )}
        <Link href="/research"
          className="mt-4 inline-flex min-h-11 items-center rounded-md border border-[#e9c77e] bg-[#e9c77e] px-4 py-2 text-sm font-semibold text-[#24314a] no-underline hover:bg-[#f0d493] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
          Explore research desk →
        </Link>
      </section>

      {/* Stats */}
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-[14px] border border-[#e9ebef] bg-white p-5 shadow-[0_3px_14px_rgba(40,52,74,0.04)]">
          <p className="m-0 text-xs text-[#8d97a9]">Needs your review</p>
          <p className="mb-0.5 mt-2 text-[25px] font-bold tracking-tight text-[#19243a]">{tap1Jobs.length + tap2Jobs.length}</p>
          <p className="m-0 text-[11px] text-[#9aa3b2]">{tap1Jobs.length} at Tap 1 · {tap2Jobs.length} at Tap 2</p>
        </div>
        <div className="rounded-[14px] border border-[#e9ebef] bg-white p-5 shadow-[0_3px_14px_rgba(40,52,74,0.04)]">
          <p className="m-0 text-xs text-[#8d97a9]">Ideas to explore</p>
          <p className="mb-0.5 mt-2 text-[25px] font-bold tracking-tight text-[#19243a]">{freshIdeas.length}</p>
          <p className="m-0 text-[11px] text-[#9aa3b2]">Proposed by the Research Desk, undecided</p>
        </div>
        <div className="rounded-[14px] border border-[#e9ebef] bg-white p-5 shadow-[0_3px_14px_rgba(40,52,74,0.04)]">
          <p className="m-0 text-xs text-[#8d97a9]">In production</p>
          <p className="mb-0.5 mt-2 text-[25px] font-bold tracking-tight text-[#19243a]">{inProduction}</p>
          <p className="m-0 text-[11px] text-[#9aa3b2]">Jobs with the execution plane right now</p>
        </div>
        <div className="rounded-[14px] border border-[#e9ebef] bg-white p-5 shadow-[0_3px_14px_rgba(40,52,74,0.04)]">
          <p className="m-0 text-xs text-[#8d97a9]">Credit balance — app ledger</p>
          <p className="mb-0.5 mt-2 text-[25px] font-bold tracking-tight text-[#19243a]">{balance}</p>
          <p className="m-0 text-[11px] text-[#9aa3b2]">
            Calculated from the Studio ledger{period.plan ? ` · ${period.plan}` : ""}. The provider balance is
            observed separately at HeyGen and is not read by this page.
          </p>
        </div>
      </div>

      <div>
        {/* Fresh ideas */}
        <section aria-label="Fresh ideas" className="rounded-[14px] border border-[#e9ebef] bg-white p-5 shadow-[0_3px_14px_rgba(40,52,74,0.04)]">
          <div className="mb-1 flex items-center justify-between gap-3">
            <h2 className="m-0 text-[15px] font-bold text-[#19243a]">Fresh ideas to explore</h2>
            <Link href="/research" className="text-xs font-bold text-[#4667d8] no-underline hover:underline">See research desk →</Link>
          </div>
          {freshIdeas.length === 0 ? (
            <p className="mb-0 text-sm text-[#798398]">
              No undecided ideas. When a research run completes, its proposals land here — thought starters,
              never finished content, and their claims stay unverified until checked.
            </p>
          ) : (
            <ul className="m-0 list-none p-0">
              {freshIdeas.slice(0, 4).map((idea) => (
                <li key={idea.id} className="border-b border-[#f0f1f4] py-3.5 last:border-0">
                  <p className="m-0 text-[13px] font-bold text-[#19243a]">{idea.title}</p>
                  <p className="m-0 mt-0.5 line-clamp-2 text-[11px] text-[#96a0af]">{idea.rationale}</p>
                  <p className="m-0 mt-1 text-[11px] font-semibold text-[#b45309]">Claims unverified</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </StudioShell>
  );
}
