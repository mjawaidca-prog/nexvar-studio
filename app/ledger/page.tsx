import Link from "next/link";
import { creditBalance, creditsUsed, getPeriod, listCreditEntries } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function LedgerPage() {
  const period = await getPeriod();
  const entries = await listCreditEntries();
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

      <div className="card" style={{ marginTop: 16 }}>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Render / event</th>
              <th>Auth</th>
              <th className="num">Credits</th>
              <th className="num">Balance</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td>{e.date}</td>
                <td>
                  {e.label}
                  {e.jobId && (
                    <>
                      {" "}
                      <Link href={`/jobs/${e.jobId}`}>(job)</Link>
                    </>
                  )}
                </td>
                <td>
                  {e.productionMode === "recorded_footage" ? (
                    <span className="badge">Recorded footage · no provider</span>
                  ) : (
                    <span className="badge gold">OAuth · plan</span>
                  )}
                </td>
                <td className="num">{e.creditsDelta}</td>
                <td className="num">{e.balanceAfter}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="meta" style={{ marginTop: 12 }}>
          Voice gates subtotal (test + Gates A/B/C): 82 credits. Episode 7 total: 55 credits
          (hook 27 · close 25 · narration 3). Unused monthly-plan credits roll over one extra
          month at the Nov 29 reset; the one-time bucket does not expire with the period.
        </p>
      </div>
    </>
  );
}
