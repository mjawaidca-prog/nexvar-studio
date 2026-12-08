import { contentHash, contentHashForPackage } from "./hash";
import { DEFAULT_RESEARCH_AREAS, STARTER_PROMPTS } from "./research-defaults";
import type { AgentRunRecord } from "./agents/specialists/shared";
import type {
  Approval,
  CreditEntry,
  Fact,
  Job,
  PackageInfo,
  PromptTemplate,
  PromptTemplateVersion,
  ReferenceAnalysis,
  ResearchConfig,
  ResearchIdea,
  ResearchReference,
  ResearchRun,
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
  /** Agent run log — the mock counterpart of the agent_runs table (migration 0003); appended only via lib/agents/writeback.ts. */
  agentRuns: AgentRunRecord[];
  /** Research Desk (migration 0009) — mock counterparts of the research_* tables. */
  researchConfigs: ResearchConfig[];
  researchRuns: ResearchRun[];
  researchReferences: ResearchReference[];
  referenceAnalyses: ReferenceAnalysis[];
  researchIdeas: ResearchIdea[];
  /** Prompt Library (migration 0009) — mock counterparts of prompt_templates(+versions). */
  promptTemplates: PromptTemplate[];
  promptVersions: PromptTemplateVersion[];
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

const LOANS_SCRIPT = `S1 · HOOK (avatar, full screen)
"If your company has a vehicle loan, you probably also have a spreadsheet — the one that splits every payment into principal and interest, that nobody fully trusts, and that breaks the moment a payment changes. In this video I'll show you the loan tool in Nexvar LedgerPro. You enter what the paperwork says, LedgerPro builds the schedule, splits every payment for you, and proves the balance three different ways. No spreadsheet, and no payment ever dumped into one mixed expense account again."

S2 · THE HABIT THIS REPLACES (voiceover; screen: bank feed / expense coding)
Here's the habit this replaces: a loan payment leaves the bank, and the whole amount gets coded to a single expense account — vehicle expenses, say. But a payment is never one thing. Part of it is interest, which is an expense, and part is principal, which pays down a liability. Mix them and your expenses are wrong, your loan balance is wrong, and your year-end interest figure is a guess. The loan tool keeps the three pieces separate from the start.

S3 · SET UP THE LOAN (screen: Loans → New Loan)
Let's set up a typical vehicle loan. In Loans, choose New Loan. LedgerPro asks for what your paperwork actually states — and dealer paperwork states the payment, not the term. So I enter the principal, thirty-five thousand dollars, the rate, six point nine nine percent, and the monthly payment from the agreement: six hundred ninety-two dollars and eighty-eight cents. If your paperwork states the term instead, enter that and LedgerPro solves the payment. Either way, it builds the full schedule from the real numbers — no formula of yours to get wrong.

S4 · THE SCHEDULE (screen: Loan schedule)
Here's the schedule: sixty monthly payments, each one already split. The first payment is two hundred three dollars and eighty-seven cents of interest, and four hundred eighty-nine dollars and one cent of principal. Over the loan's life, total interest is six thousand five hundred seventy-two dollars and fifty-five cents, and the final payment absorbs the rounding so the balance closes at exactly zero — the same way the lender's own statement does it. LedgerPro also created the loan's own liability account and an interest expense account, properly coded for the tax return, so the pieces have clean homes.

S5 · POST A PAYMENT (screen: Schedule row → review → approve)
When a payment is made, nothing posts itself. You open the schedule row, check the split — and if the real payment differed, you enter the actual amount and date, and the rest of the schedule re-amortizes from the true balance. Approve it, and LedgerPro writes the journal: debit the loan for the principal, debit interest expense, credit the bank. Balanced, dated, and stamped as a loan payment, so you can always trace it back. Missed a payment? Mark it missed and the schedule rolls forward — the obligation never silently disappears.

S6 · THE PROOF (screen: Loan page — three balances)
Now the proof. The loan page compares three balances: what the schedule says, what the general ledger says, and what the lender's statement says. When they agree, it says so. When they don't, the difference is shown — never hidden. And because every split is already in the books, the interest for your fiscal year is just there on the page, sliced on your own year-end — that's the figure your corporate tax return needs, with no year-end reconstruction.

S7 · STATEMENT CHECK (voiceover; visual: title-card placeholder — screen segment to follow)
Once or twice a year, check the schedule against the lender's own paperwork. In Loans, choose Import from statement and upload the statement — a PDF or a photo. LedgerPro reads the lender, the balance, the payment and the rate, and shows you how confident it is in each field; anything it couldn't read stays blank for you, never a guess. Pick the loan, and it compares the statement balance to your schedule at the statement date, to the cent. If there's a difference and you accept it, the remaining schedule rebuilds from the statement balance. Your posted history is never touched.

S8 · CLOSE (avatar, full screen)
"That's loans in LedgerPro: entered from the paperwork, split automatically, approved by you, and proven three ways. One more thing worth knowing — shareholder loans live here too, with the repayment-deadline warnings the tax rules demand, so an advance never quietly becomes a tax problem. Try it in the Prairie Peak sample companies, and if you get stuck, this video is linked from the Loans help article inside LedgerPro. Next in this series: Fixed Assets and the CCA Register. Thanks for watching."`;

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
    {
      id: "fact-loan-example",
      key: "loans.worked_example",
      statement: "Worked example used throughout the episode: vehicle loan in the Prairie Peak demo flow — principal, rate, and the monthly payment as stated on dealer paperwork (LedgerPro solves the 60-payment schedule)",
      value: "$35,000 at 6.99% — payment $692.88/month, 60 payments",
      taxYear: null,
      sourceUrl: "workspace://your_files/nexvar-training-videos/extension-02-loans-without-the-spreadsheet/SCRIPT.md",
      sourceExcerpt:
        "Loan figures from the episode pack, computed by the LedgerPro loan engine and verified against it Nov 20–21, 2026 (Phase 1 loan tool, live-verified).",
      retrievedOn: "2026-11-21",
    },
    {
      id: "fact-loan-split",
      key: "loans.first_payment_split",
      statement: "First payment split and lifetime interest on the worked example; the final payment absorbs rounding so the balance closes at exactly zero",
      value: "First payment: interest $203.87 / principal $489.01 · Total interest $6,572.55",
      taxYear: null,
      sourceUrl: "workspace://your_files/nexvar-training-videos/extension-02-loans-without-the-spreadsheet/SCRIPT.md",
      sourceExcerpt:
        "Engine-verified Nov 20–21, 2026: payment $692.88; first split $203.87 interest / $489.01 principal; total interest $6,572.55 over 60 payments.",
      retrievedOn: "2026-11-21",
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
      productionMode: "heygen",
      inputAssets: [],
      sceneId: "studio-plain",
      productionStyle: "screen_led",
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
      productionMode: "heygen",
      inputAssets: [],
      sceneId: "studio-plain",
      productionStyle: "lively_presenter",
      claimedBy: "Ren (execution plane)",
      createdAt: "2026-11-09",
      statusNote: "Draft script ready — awaiting Muhammad's script tap (Tap 1).",
    },
    {
      id: "ep-loans-no-spreadsheet",
      channelSlug: "ledgerpro-training",
      kind: "training_episode",
      title: "LedgerPro Training S1-X2 — Loans Without the Spreadsheet",
      status: "script_review",
      scriptSummary:
        "The Phase 1 loan tool end to end: set up a $35,000 vehicle loan from the paperwork's own numbers, watch LedgerPro split every payment (first: $203.87 interest / $489.01 principal), approve postings yourself, prove the balance three ways, and check it against the lender's statement. Avatar hook + close; the middle teaches from LedgerPro's own screens. Extension episode X2 of the LedgerPro training series.",
      scriptText: LOANS_SCRIPT,
      factIds: ["fact-loan-example", "fact-loan-split", "fact-prairie-peak"],
      packageInfo: null,
      productionMode: "heygen",
      inputAssets: [],
      sceneId: "studio-plain",
      productionStyle: "lively_presenter",
      claimedBy: "Ren (execution plane)",
      createdAt: "2026-11-21",
      statusNote: "Draft script ready — awaiting Muhammad's script tap (Tap 1). Screen segments S2–S7 are captured from the live Loans tool after script approval; S7's visual is a title-card placeholder until the statement-capture screens are filmed (Azure document reading not yet configured — the segment is never shown as a live read).",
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
      productionMode: "heygen",
      inputAssets: [],
      sceneId: "studio-plain",
      productionStyle: "lively_presenter",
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
    { id: "cr-01", date: "2026-10-30", label: "Avatar/voice test render (bake-off)", jobId: null, authMode: "oauth_plan", productionMode: "heygen", creditsDelta: -7, balanceAfter: 793 },
    { id: "cr-02", date: "2026-11-04", label: "Voice Gate A — audition, 'Jawaid Muhammad — From Avatar' (rejected)", jobId: null, authMode: "oauth_plan", productionMode: "heygen", creditsDelta: -26, balanceAfter: 767 },
    { id: "cr-03", date: "2026-11-04", label: "Voice Gate B — audition, 'Muhammad Jawaid' (rejected)", jobId: null, authMode: "oauth_plan", productionMode: "heygen", creditsDelta: -26, balanceAfter: 741 },
    { id: "cr-04", date: "2026-11-05", label: "Voice Gate C — audition, 'Jawaid Muhammad — Fresh Nov 5' (PASSED — production voice)", jobId: null, authMode: "oauth_plan", productionMode: "heygen", creditsDelta: -23, balanceAfter: 718 },
    { id: "cr-05", date: "2026-11-05", label: "Ep 7 — S1 avatar hook render (33s)", jobId: "ep7-intercompany", authMode: "oauth_plan", productionMode: "heygen", creditsDelta: -27, balanceAfter: 691 },
    { id: "cr-06", date: "2026-11-05", label: "Ep 7 — S10 avatar close render (31s)", jobId: "ep7-intercompany", authMode: "oauth_plan", productionMode: "heygen", creditsDelta: -25, balanceAfter: 666 },
    { id: "cr-07", date: "2026-11-05", label: "Ep 7 — S2–S9 voice narration, TTS (3,901 chars @ 1 credit / 1,000 chars)", jobId: "ep7-intercompany", authMode: "oauth_plan", productionMode: "heygen", creditsDelta: -3, balanceAfter: 663 },
  ];

  return {
    facts,
    jobs,
    approvals,
    creditEntries,
    agentRuns: [],
    researchConfigs: DEFAULT_RESEARCH_AREAS.map((a, i) => ({
      id: `rcfg-${i + 1}`,
      channelSlug: a.channelSlug,
      area: a.area,
      audience: a.audience,
      topicTerms: [...a.topicTerms],
      exclusions: [...a.exclusions],
      maxIdeas: 6,
      enabled: true,
      scheduleEnabled: false,
      scheduleLocalTime: "04:00",
      scheduleTimezone: "America/Edmonton",
    })),
    researchRuns: [],
    researchReferences: [],
    referenceAnalyses: [],
    researchIdeas: [],
    promptTemplates: STARTER_PROMPTS.map((p, i) => ({
      id: `prompt-${i + 1}`,
      title: p.title,
      category: p.category,
      description: p.description,
      body: p.body,
      inputs: p.inputs.map((x) => ({ ...x })),
      tags: [...p.tags],
      sendsToModel: p.sendsToModel,
      currentVersion: 1,
      createdAt: "2026-12-07T00:00:00.000Z",
      updatedAt: "2026-12-07T00:00:00.000Z",
    })),
    promptVersions: STARTER_PROMPTS.map((p, i) => ({
      id: `prompt-${i + 1}-v1`,
      templateId: `prompt-${i + 1}`,
      version: 1,
      title: p.title,
      category: p.category,
      description: p.description,
      body: p.body,
      inputs: p.inputs.map((x) => ({ ...x })),
      tags: [...p.tags],
      sendsToModel: p.sendsToModel,
      editedBy: "Muhammad Jawaid",
      createdAt: "2026-12-07T00:00:00.000Z",
    })),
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
