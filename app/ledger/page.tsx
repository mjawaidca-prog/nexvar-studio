import {
  creditBalance,
  creditsUsed,
  getPeriod,
  listCreditEntries,
  listJobs,
} from "@/lib/data";
import { CreditLedger } from "@/components/credits/CreditLedger";
import { StudioShell } from "@/components/ui/StudioShell";
import { STUDIO_NAV } from "@/components/ui/studio-nav";

export const dynamic = "force-dynamic";

export default async function LedgerPage() {
  const period = await getPeriod();
  // Newest-first (see app/inbox/page.tsx): CreditChip's date-tie rule and
  // CreditLedger's stable newest-first sort both expect the most recently
  // recorded entry first among same-date entries.
  const entries = (await listCreditEntries()).slice().reverse();
  const jobs = await listJobs();
  const used = await creditsUsed();
  const balance = await creditBalance();

  return (
    <>
      <h1>Credit Ledger</h1>
      <p className="sub">
        Every render&apos;s measured credit delta — renders run one at a time and the delta is
        read off the account, never estimated. Renders run on the plan session (OAuth) only;
        API-key spend is refused unless a monthly cap is approved (blueprint guard).
        Recorded-mode runs write a 0-credit entry as their cost proof.
      </p>

      <div className="stat-grid">
        <div className="stat">
          <div className="big">{balance}</div>
          <div className="lbl">Credits remaining</div>
        </div>
        <div className="stat">
          <div className="big">{used}</div>
          <div className="lbl">Credits used this period</div>
        </div>
        <div className="stat">
          <div className="big">{period.creditPool}</div>
          <div className="lbl">Period pool</div>
        </div>
        <div className="stat">
          <div className="lbl">{period.provider} · {period.plan}</div>
          <div style={{ fontWeight: 700, fontSize: 18 }}>Renews {period.renewsOn}</div>
          <div className="lbl">Period started {period.periodStart}</div>
        </div>
      </div>

      <div style={{ marginTop: 16 }}>
        <StudioShell navigation={STUDIO_NAV} active="credits" creditEntries={entries}>
          <CreditLedger creditEntries={entries} subscription={period} jobs={jobs} />
        </StudioShell>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <p className="meta" style={{ margin: 0 }}>
          Voice gates subtotal (test + Gates A/B/C): 82 credits. Episode 7 total: 55 credits
          (hook 27 · close 25 · narration 3). Unused monthly-plan credits roll over one extra
          month at the Nov 29 reset; the one-time bucket does not expire with the period.
        </p>
      </div>
    </>
  );
}
