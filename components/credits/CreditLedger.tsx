// Assumptions: ledger timestamps are ISO with offsets (or date-only) and amounts are finite; StudioDate is already configured for America/Edmonton.
import {
  StudioBadge,
  StudioDate,
  bodyCopy,
  focusRing,
  formatCredits,
  panelTitle,
  studioSurface,
} from "@/components/ui/studio-primitives";
import type { CreditEntry, Job, SubscriptionPeriod } from "@/lib/types";
import { cn } from "@/lib/utils";

type Props = {
  creditEntries: CreditEntry[];
  subscription: SubscriptionPeriod | null;
  jobs: Job[];
};

const sessionLabels = {
  oauth_plan: "Plan session",
  api_key: "API key",
  none: "No provider",
} satisfies Record<CreditEntry["authMode"], string>;

const cell = "px-3 py-3 align-top text-sm leading-6 wrap-anywhere";
const detailLabel = "text-sm text-[#c5cdda]";
const detailValue = "m-0 mt-1 text-sm font-medium wrap-anywhere";

function newestFirst(a: CreditEntry, b: CreditEntry) {
  const left = Date.parse(a.date);
  const right = Date.parse(b.date);
  if (!Number.isFinite(left)) return Number.isFinite(right) ? 1 : 0;
  if (!Number.isFinite(right)) return -1;
  return right - left;
}

function isZeroCreditRun(entry: CreditEntry) {
  return entry.productionMode === "recorded_footage" && entry.creditsDelta === 0;
}

function decimalPlaces(amount: number) {
  const [coefficient, exponent = "0"] = amount.toString().split("e");
  const fractionLength = coefficient?.split(".")[1]?.length ?? 0;
  return Math.max(0, fractionLength - Number(exponent));
}

function signedCredits(amount: number) {
  if (!Number.isFinite(amount)) return "Unavailable";
  if (amount === 0) return formatCredits(0);
  return (amount > 0 ? "+" : "") + formatCredits(amount);
}

function SubscriptionSummary({ subscription }: { subscription: SubscriptionPeriod }) {
  return (
    <section aria-label="Subscription period" className={cn(studioSurface, "min-w-0 space-y-3 p-4")}>
      <h2 className={panelTitle}>Subscription period</h2>
      <dl className="m-0 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="min-w-0">
          <dt className={detailLabel}>Provider</dt>
          <dd className={detailValue}>{subscription.provider}</dd>
        </div>
        <div className="min-w-0">
          <dt className={detailLabel}>Plan</dt>
          <dd className={detailValue}>{subscription.plan}</dd>
        </div>
        <div className="min-w-0">
          <dt className={detailLabel}>Credit pool</dt>
          <dd className={cn(detailValue, "tabular-nums")}>
            {Number.isFinite(subscription.creditPool)
              ? formatCredits(subscription.creditPool) + " credits"
              : "Unavailable"}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className={detailLabel}>Period start</dt>
          <dd className={cn(detailValue, "tabular-nums")}>
            <StudioDate value={subscription.periodStart} showTime={false} />
          </dd>
        </div>
        <div className="min-w-0">
          <dt className={detailLabel}>Renews on</dt>
          <dd className={cn(detailValue, "tabular-nums")}>
            <StudioDate value={subscription.renewsOn} showTime={false} />
          </dd>
        </div>
      </dl>
    </section>
  );
}

export function CreditLedger({ creditEntries, subscription, jobs }: Props) {
  const entries = [...creditEntries].sort(newestFirst);
  const jobsById = new Map(jobs.map((job) => [job.id, job.title] as const));
  let spent = 0;
  let spendPrecision = 0;
  let incompleteSpend = false;
  let zeroRuns = 0;
  for (const entry of entries) {
    if (!Number.isFinite(entry.creditsDelta)) incompleteSpend = true;
    else if (entry.creditsDelta < 0) {
      spent += entry.creditsDelta;
      spendPrecision = Math.max(spendPrecision, decimalPlaces(entry.creditsDelta));
    }
    if (isZeroCreditRun(entry)) zeroRuns += 1;
  }

  // Round to the precision of the supplied negative deltas to remove floating-point display noise.
  const totalSpent = spendPrecision <= 100 ? Number(spent.toFixed(spendPrecision)) : spent;

  return (
    <div className="studio-ui min-w-0 space-y-4 text-[#F3F5F7]">
      <header>
        <h1 className="m-0 text-2xl font-semibold">Credit Ledger</h1>
      </header>

      {subscription && <SubscriptionSummary subscription={subscription} />}

      <section aria-label="Credit activity" className={cn(studioSurface, "min-w-0 p-4")}>
        <h2 className={panelTitle}>Credit activity</h2>
        {entries.length === 0 ? (
          <p className={cn(bodyCopy, "m-0 mt-3")}>There are no credit entries to display.</p>
        ) : (
          <div
            role="region"
            aria-label="Scrollable credit entries"
            tabIndex={0}
            className={cn("relative mt-3 max-w-full min-w-0 overflow-x-auto rounded-md", focusRing)}
          >
            <table className="w-full min-w-[56rem] table-fixed border-collapse text-left">
              <caption className="sr-only">Credit entries, newest first. Negative changes are spend.</caption>
              <colgroup>
                <col className="w-[16%]" />
                <col className="w-[19%]" />
                <col className="w-[18%]" />
                <col className="w-[15%]" />
                <col className="w-[12%]" />
                <col className="w-[8%]" />
                <col className="w-[12%]" />
              </colgroup>
              <thead className="bg-[#222c3b] text-[#e0e7f2]">
                <tr>
                  <th scope="col" className={cell}>Date</th>
                  <th scope="col" className={cell}>Label</th>
                  <th scope="col" className={cell}>Job</th>
                  <th scope="col" className={cell}>Mode</th>
                  <th scope="col" className={cell}>Session</th>
                  <th scope="col" className={cn(cell, "text-right")}>Change</th>
                  <th scope="col" className={cn(cell, "text-right")}>Balance after</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#39465a]">
                {entries.map((entry) => {
                  const title = entry.jobId === null
                    ? "—"
                    : jobsById.get(entry.jobId) ?? "Job record unavailable";
                  return (
                    <tr key={entry.id}>
                      <td className={cn(cell, "tabular-nums")}><StudioDate value={entry.date} /></td>
                      <th scope="row" className={cn(cell, "text-left font-medium")}>
                        {entry.label || "Entry label unavailable"}
                        {isZeroCreditRun(entry) && (
                          <div className="mt-1">
                            <StudioBadge tone="green">Zero-credit run</StudioBadge>
                          </div>
                        )}
                      </th>
                      <td className={cell}>{title}</td>
                      <td className={cell}>
                        <StudioBadge>{entry.productionMode === "recorded_footage" ? "Recorded footage" : "HeyGen"}</StudioBadge>
                      </td>
                      <td className={cell}>{sessionLabels[entry.authMode]}</td>
                      <td className={cn(cell, "text-right tabular-nums")}>{signedCredits(entry.creditsDelta)}</td>
                      <td className={cn(cell, "text-right tabular-nums")}>
                        {Number.isFinite(entry.balanceAfter) ? formatCredits(entry.balanceAfter) : "Unavailable"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <footer aria-label="Listed entry totals" className="mt-4 border-t border-[#39465a] pt-3">
          <dl className="m-0 flex flex-wrap gap-x-8 gap-y-3 tabular-nums">
            <div>
              <dt className={detailLabel}>Total spent</dt>
              <dd className={detailValue}>
                {incompleteSpend || !Number.isFinite(totalSpent)
                  ? "Unavailable"
                  : signedCredits(totalSpent) + " credits"}
              </dd>
            </div>
            <div>
              <dt className={detailLabel}>Zero-credit recorded runs</dt>
              <dd className={detailValue}>{zeroRuns}</dd>
            </div>
          </dl>
        </footer>
      </section>
    </div>
  );
}
