import { contentHash, contentHashForPackage } from "./hash";
import type {
  Approval,
  CreditEntry,
  Fact,
  Job,
  PackageInfo,
  SubscriptionPeriod,
} from "./types";

/**
 * SCAFFOLD DATA LAYER — in-memory mock.
 *
 * Everything the UI reads/writes goes through lib/data.ts and lib/actions.ts,
 * which talk to this store. To go live, replace this module's internals with
 * a Supabase client using supabase/migrations/0001_schema_v1.sql — the page
 * code does not change.
 *
 * State is kept on globalThis so it survives Next.js dev module reloads and
 * is shared across requests in the single local Node process. It resets when
 * the server restarts. That is intentional for a scaffold.
 */

export interface StudioStore {
  facts: Fact[];
  jobs: Job[];
  approvals: Approval[];
  creditEntries: CreditEntry[];
  period: SubscriptionPeriod;
  seq: number;
}

const EP7_SCRIPT = `S1 · HOOK (avatar, full screen)
"If you run two companies, you already know this pain: every transfer between them gets typed twice — once in each set of books. In LedgerPro you post it once, and the mirror entry writes itself."

S2 · MEET THE COMPANIES (screen: Prairie Peak Holdings + Prairie Peak Renovations)
The worked example uses the built-in Prairie Peak sample companies. Holdings is the parent; Renovations is the operating company.

S3 · LINKED ENTRIES (screen: Intercompany list)
Every intercompany entry is one record with two sides — a Linked Entry. Open either company and you see the same pair, from that company's point of view.

S4 · THE BALANCE (screen: Due from / Due to accounts)
Before the demo, the two companies carry an active intercompany balance of $26,575 (IC-0001 $25,000 + IC-0002 $1,575).

S5 · POST A $5,000 TRANSFER (cursor clicks "Post both entries")
A $5,000 fund transfer from Holdings to Renovations. Post both entries — LedgerPro debits and credits both companies in one action.

S6 · VERIFY THE MIRROR (screen: both journals)
Holdings: Dr 1150 / Cr 1010. Renovations: Dr 1010 / Cr 2260. Same pair, two journals, one posting.

S7 · THE FOUR KINDS
Fund transfers, expenses paid on behalf, recharges, and loans — the same linked-entry discipline covers all four.

S8 · VOIDING A PAIR, THE RIGHT WAY (cursor clicks "Void both entries")
Never delete one side. Void the pair and both books stay in agreement; the demo pair is voided and the balance returns to baseline.

S9 · RECONCILIATION
Difference $0.00 · Status: Matched. If the two companies disagree, this screen is where you find out — before your accountant does.

S10 · CLOSE (avatar, full screen)
"Post once, reconcile to zero. That's intercompany in LedgerPro. Next episode: Payroll Sync with Nexvar Pay."`;

const EP1_SCRIPT = `S1 · HOOK (avatar, full screen)
"New to LedgerPro? In the next five minutes you'll create your first company, set up its chart of accounts, and enter opening balances — in that order, because order matters."

S2 · CREATE A COMPANY (screen: New Company form)
Name, fiscal year-end, and province. LedgerPro builds the default Canadian chart of accounts for you.

S3 · CHART OF ACCOUNTS (screen: Chart of Accounts)
Keep the defaults for now. Every account you will meet in this series — including the intercompany Due from (1150) and Due to (2260) — lives here.

S4 · OPENING BALANCES (screen: Opening Balances)
Enter balances as of your start date. The trial balance must balance before you post a single live transaction.

S5 · FISCAL YEAR (screen: Settings → Fiscal Year)
Lock the fiscal year settings. Everything in later episodes — GST returns, year-end, T2 readiness — reads from this.

S6 · CLOSE (avatar, full screen)
"Company created, books open. Next episode: Banking & Imports — bring your first statement."`;

function seed(): StudioStore {
  const facts: Fact[] = [
    {
      id: "fact-ic-example",
      key: "ic.worked_example",
      statement: "Worked example used throughout the episode: fund transfer, Prairie Peak Holdings → Prairie Peak Renovations",
      value: "$5,000",
      taxYear: null,
      sourceUrl: "workspace://video-production/proof-run-ep7/captures/CAPTURE-VERIFICATION.md",
      sourceExcerpt:
        "$5,000 Fund Transfer posted (Holdings Dr 1150/Cr 1010 → Renovations Dr 1010/Cr 2260); both journals verified in the live account, Nov 5, 2026.",
      retrievedOn: "2026-11-05",
    },
    {
      id: "fact-ic-baseline",
      key: "ic.baseline_balance",
      statement: "Active intercompany balance in the Prairie Peak sample companies before the demo",
      value: "$26,575 (IC-0001 $25,000 + IC-0002 $1,575)",
      taxYear: null,
      sourceUrl: "workspace://video-production/proof-run-ep7/captures/CAPTURE-VERIFICATION.md",
      sourceExcerpt:
        "Baseline verified Nov 5, 2026: only IC-0001 ($25,000) + IC-0002 ($1,575) active, total $26,575. End state restored to baseline after the demo.",
      retrievedOn: "2026-11-05",
    },
    {
      id: "fact-ic-recon",
      key: "ic.reconciliation_result",
      statement: "Intercompany reconciliation result after posting and voiding the demo pair",
      value: "Difference $0.00 · Status Matched",
      taxYear: null,
      sourceUrl: "workspace://video-production/proof-run-ep7/captures/CAPTURE-VERIFICATION.md",
      sourceExcerpt:
        "Reconciliation verified in-app Nov 5, 2026: Difference $0.00 / Status Matched.",
      retrievedOn: "2026-11-05",
    },
    {
      id: "fact-prairie-peak",
      key: "training.sample_data",
      statement: "All LedgerPro training demonstrations use the built-in Prairie Peak sample companies — fictional data, live-verified",
      value: "Prairie Peak Holdings / Prairie Peak Renovations",
      taxYear: null,
      sourceUrl: "workspace://your_files/nexvar-training-videos/Training-Video-Program-Plan.md",
      sourceExcerpt:
        "All demonstrations use the Prairie Peak sample companies — fictional data, already built and verified. Only shipped, live-verified features are ever shown.",
      retrievedOn: "2026-11-03",
    },
  ];

  const ep7Package: PackageInfo = {
    title: "How to Record an Intercompany Transfer in LedgerPro (Both Companies, One Entry)",
    description:
      "Two related companies? Stop typing every intercompany entry twice. Post a $5,000 transfer between Prairie Peak Holdings and Prairie Peak Renovations, watch LedgerPro write the mirror entry automatically, void the pair the correct way, and prove the two companies reconcile to $0.00. (Full posting pack: POSTING-PACK.md in the episode folder.)",
    captionsStatus: "ready",
    durationLabel: "5:22",
    creditCost: 55,
    creditBreakdown: "Avatar hook 27 · Avatar close 25 · Voice narration (S2–S9) 3",
    coverCard: "cover-card.png — his photo + hook, kit template (first frame)",
  };

  const jobs: Job[] = [
    {
      id: "ep7-intercompany",
      channelSlug: "ledgerpro-training",
      kind: "training_episode",
      title: "LedgerPro Training Ep 7 — Intercompany",
      status: "posted",
      scriptSummary:
        "Post a $5,000 intercompany fund transfer once in LedgerPro and the mirror entry writes itself: Linked Entries, pair voiding, and reconciliation to $0.00 across Prairie Peak Holdings and Prairie Peak Renovations. Avatar hook + close; the middle teaches from LedgerPro's own screens changing in step with the narration.",
      scriptText: EP7_SCRIPT,
      factIds: ["fact-ic-example", "fact-ic-baseline", "fact-ic-recon", "fact-prairie-peak"],
      packageInfo: ep7Package,
      claimedBy: "Ren (execution plane)",
      createdAt: "2026-11-03",
      statusNote: "PUBLISHED Nov 9, 2026 — YouTube https://youtu.be/Y7x5rtv5wH4 (playlist 'Nexvar LedgerPro Training'). Facebook trailer ready (62.6s, Episode-07-Facebook-Trailer.mp4; FB-POSTING.md prepared) — posting is Muhammad's tap.",
    },
    {
      id: "ep1-getting-started",
      channelSlug: "ledgerpro-training",
      kind: "training_episode",
      title: "LedgerPro Training Ep 1 — Getting Started",
      status: "script_review",
      scriptSummary:
        "The front door of the training library: create a company, review the default Canadian chart of accounts, enter opening balances, and lock fiscal-year settings. First of the core six, in user-journey order.",
      scriptText: EP1_SCRIPT,
      factIds: ["fact-prairie-peak"],
      packageInfo: null,
      claimedBy: "Ren (execution plane)",
      createdAt: "2026-11-09",
      statusNote: "Draft script ready — awaiting Muhammad's script tap (Tap 1).",
    },
    {
      id: "ep8-payroll-sync",
      channelSlug: "ledgerpro-training",
      kind: "training_episode",
      title: "LedgerPro Training Ep 8 — Payroll Sync with Nexvar Pay",
      status: "queued",
      scriptSummary:
        "Connect LedgerPro and Nexvar Pay, map the payroll accounts, post one journal per pay run, and reverse a run cleanly. Script not drafted yet.",
      scriptText: "",
      factIds: ["fact-prairie-peak"],
      packageInfo: null,
      claimedBy: null,
      createdAt: "2026-11-09",
      statusNote: "Queued behind Ep 1–3, 6, 5 in the core-six production order.",
    },
  ];

  const ep7 = jobs[0];
  const approvals: Approval[] = [
    {
      id: "appr-ep7-script",
      jobId: ep7.id,
      stage: "script",
      contentHash: contentHash(ep7.scriptText),
      decision: "approved",
      decidedBy: "Muhammad Jawaid",
      decidedAt: "2026-11-05T15:11:00-06:00",
      note: "Full proof run approved (script pack as delivered).",
    },
    {
      id: "appr-ep7-package",
      jobId: ep7.id,
      stage: "package",
      contentHash: contentHashForPackage(ep7Package),
      decision: "approved",
      decidedBy: "Muhammad Jawaid",
      decidedAt: "2026-11-09T17:09:00-06:00",
      note: "Publish approved — prepare the posting pack.",
    },
  ];

  const creditEntries: CreditEntry[] = [
    { id: "cr-01", date: "2026-10-30", label: "Avatar/voice test render (bake-off)", jobId: null, authMode: "oauth_plan", creditsDelta: -7, balanceAfter: 793 },
    { id: "cr-02", date: "2026-11-04", label: "Voice Gate A — audition, 'Jawaid Muhammad — From Avatar' (rejected)", jobId: null, authMode: "oauth_plan", creditsDelta: -26, balanceAfter: 767 },
    { id: "cr-03", date: "2026-11-04", label: "Voice Gate B — audition, 'Muhammad Jawaid' (rejected)", jobId: null, authMode: "oauth_plan", creditsDelta: -26, balanceAfter: 741 },
    { id: "cr-04", date: "2026-11-05", label: "Voice Gate C — audition, 'Jawaid Muhammad — Fresh Nov 5' (PASSED — production voice)", jobId: null, authMode: "oauth_plan", creditsDelta: -23, balanceAfter: 718 },
    { id: "cr-05", date: "2026-11-05", label: "Ep 7 — S1 avatar hook render (33s)", jobId: "ep7-intercompany", authMode: "oauth_plan", creditsDelta: -27, balanceAfter: 691 },
    { id: "cr-06", date: "2026-11-05", label: "Ep 7 — S10 avatar close render (31s)", jobId: "ep7-intercompany", authMode: "oauth_plan", creditsDelta: -25, balanceAfter: 666 },
    { id: "cr-07", date: "2026-11-05", label: "Ep 7 — S2–S9 voice narration, TTS (3,901 chars @ 1 credit / 1,000 chars)", jobId: "ep7-intercompany", authMode: "oauth_plan", creditsDelta: -3, balanceAfter: 663 },
  ];

  return {
    facts,
    jobs,
    approvals,
    creditEntries,
    period: {
      provider: "HeyGen",
      plan: "Creator — $29/mo",
      creditPool: 800,
      periodStart: "2026-10-29",
      renewsOn: "2026-11-29",
    },
    seq: 100,
  };
}

const g = globalThis as unknown as { __studioStore?: StudioStore };

export function getStore(): StudioStore {
  if (!g.__studioStore) g.__studioStore = seed();
  return g.__studioStore;
}

export function nextId(store: StudioStore, prefix: string): string {
  store.seq += 1;
  return `${prefix}-${store.seq}`;
}
