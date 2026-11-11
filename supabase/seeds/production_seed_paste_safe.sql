-- ============================================================================
-- Nexvar Studio — PRODUCTION SEED (real data, NOT fixtures)
-- Date: 2026-11-10. Run AFTER migrations 0001 (fixed) + 0002, in the
-- Supabase SQL editor or with psql using the service-role connection.
-- Idempotent: fixed UUIDs + ON CONFLICT throughout, safe to re-run.
--
-- Contents mirror lib/store.ts (the mock seed) with production updates:
--   * Owner profile is a DETERMINISTIC PLACEHOLDER (see BINDING at the end
--     of this file): after Muhammad's first real sign-in, re-key it to his
--     auth.users id — migration 0002's ON UPDATE CASCADEs propagate the new
--     id to channels.owner_id and approvals.decided_by automatically.
--   * Ep 7 is status 'posted' (published Nov 9, 2026), not package_approved.
--   * Ep 7 approval hashes are the REAL canonical hashes (SHA-256 per
--     docs/HASH-CANONICAL-FORM.md), computed 2026-11-10 via a throwaway
--     node run of lib/hash.ts — contentHashForScript / contentHashForPackage
--     — over the exact seed content below (script text extracted verbatim
--     from lib/store.ts):
--       script  : 5d8cfd44672eaf5afe383f217595019b1b36c8c4acf3b3c9a0188fef608c2791
--       package : 1b61a79af21902d6d9c1aad0a5a0d424a444e77af39ee1a7c3490839b84002c6
--     (The package hash cross-checks against the independent hash-parity
--     fixture "ep7-like-credit-55-unicode-breakdown" in
--     tests/hash-parity/fixtures.json.)
--   * Credit ledger: all seven real rows; final balance lands on 663.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Owner profile (PLACEHOLDER id — bind after first sign-in, see footer)
-- ---------------------------------------------------------------------------
insert into public.profiles (id, email, display_name, role)
values (
  '00000000-0000-4000-8000-000000000001',
  'mjawaid.ca@gmail.com',
  'Muhammad Jawaid',
  'owner'
)
on conflict (id) do update
  set email = excluded.email,
      display_name = excluded.display_name,
      role = excluded.role;

-- ---------------------------------------------------------------------------
-- Channel: LedgerPro Training
-- ---------------------------------------------------------------------------
insert into public.channels (id, slug, name, platform, owner_id, style_profile)
values (
  '00000000-0000-4000-8000-000000000002',
  'ledgerpro-training',
  'Nexvar LedgerPro Training',
  'youtube',
  '00000000-0000-4000-8000-000000000001',
  '{}'::jsonb
)
on conflict (slug) do update
  set name = excluded.name,
      platform = excluded.platform,
      owner_id = excluded.owner_id;

-- ---------------------------------------------------------------------------
-- Fact Registry — the 4 real facts (assigned to the ledgerpro-training
-- channel; keys verbatim from lib/store.ts)
-- ---------------------------------------------------------------------------
insert into public.facts
  (id, channel_id, fact_key, statement, value, tax_year, source_url, source_excerpt, retrieved_on)
values
(
  '00000000-0000-4000-8000-000000000101',
  '00000000-0000-4000-8000-000000000002',
  'ic.worked_example',
  'Worked example used throughout the episode: fund transfer, Prairie Peak Holdings → Prairie Peak Renovations',
  '$5,000',
  null,
  'workspace://video-production/proof-run-ep7/captures/CAPTURE-VERIFICATION.md',
  '$5,000 Fund Transfer posted (Holdings Dr 1150/Cr 1010 → Renovations Dr 1010/Cr 2260); both journals verified in the live account, Nov 5, 2026.',
  '2026-11-05'
),
(
  '00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000002',
  'ic.baseline_balance',
  'Active intercompany balance in the Prairie Peak sample companies before the demo',
  '$26,575 (IC-0001 $25,000 + IC-0002 $1,575)',
  null,
  'workspace://video-production/proof-run-ep7/captures/CAPTURE-VERIFICATION.md',
  'Baseline verified Nov 5, 2026: only IC-0001 ($25,000) + IC-0002 ($1,575) active, total $26,575. End state restored to baseline after the demo.',
  '2026-11-05'
),
(
  '00000000-0000-4000-8000-000000000103',
  '00000000-0000-4000-8000-000000000002',
  'ic.reconciliation_result',
  'Intercompany reconciliation result after posting and voiding the demo pair',
  'Difference $0.00 · Status Matched',
  null,
  'workspace://video-production/proof-run-ep7/captures/CAPTURE-VERIFICATION.md',
  'Reconciliation verified in-app Nov 5, 2026: Difference $0.00 / Status Matched.',
  '2026-11-05'
),
(
  '00000000-0000-4000-8000-000000000104',
  '00000000-0000-4000-8000-000000000002',
  'training.sample_data',
  'All LedgerPro training demonstrations use the built-in Prairie Peak sample companies — fictional data, live-verified',
  'Prairie Peak Holdings / Prairie Peak Renovations',
  null,
  'workspace://your_files/nexvar-training-videos/Training-Video-Program-Plan.md',
  'All demonstrations use the Prairie Peak sample companies — fictional data, already built and verified. Only shipped, live-verified features are ever shown.',
  '2026-11-03'
)
on conflict (channel_id, fact_key) do update
  set statement = excluded.statement,
      value = excluded.value,
      tax_year = excluded.tax_year,
      source_url = excluded.source_url,
      source_excerpt = excluded.source_excerpt,
      retrieved_on = excluded.retrieved_on;

-- ---------------------------------------------------------------------------
-- Subscription period — HeyGen Creator (api cap NULL: API renders refused)
-- ---------------------------------------------------------------------------
insert into public.subscription_periods
  (id, provider, plan, credit_pool, period_start, renews_on, api_monthly_cap_cents)
values (
  '00000000-0000-4000-8000-000000000201',
  'HeyGen',
  'Creator — $29/mo',
  800,
  '2026-10-29',
  '2026-11-29',
  null
)
on conflict (id) do update
  set provider = excluded.provider,
      plan = excluded.plan,
      credit_pool = excluded.credit_pool,
      period_start = excluded.period_start,
      renews_on = excluded.renews_on,
      api_monthly_cap_cents = excluded.api_monthly_cap_cents;

commit;

begin;

-- ---------------------------------------------------------------------------
-- Job: Ep 7 — Intercompany (POSTED Nov 9, 2026)
-- Script verbatim from lib/store.ts (EP7_SCRIPT).
-- ---------------------------------------------------------------------------
insert into public.jobs
  (id, channel_id, slug, kind, title, status, script_text, script_summary, package, claimed_by, status_note, created_at, updated_at)
values (
  '00000000-0000-4000-8000-000000000301',
  '00000000-0000-4000-8000-000000000002',
  'ep7-intercompany',
  'training_episode',
  'LedgerPro Training Ep 7 — Intercompany',
  'posted',
  'S1 · HOOK (avatar, full screen)' || chr(10) || '"If you run two companies, you already know this pain: every transfer between them gets typed twice — once in each set of books. In LedgerPro you post it once, and the mirror entry writes itself."' || chr(10) || '' || chr(10) || 'S2 · MEET THE COMPANIES (screen: Prairie Peak Holdings + Prairie Peak Renovations)' || chr(10) || 'The worked example uses the built-in Prairie Peak sample companies. Holdings is the parent; Renovations is the operating company.' || chr(10) || '' || chr(10) || 'S3 · LINKED ENTRIES (screen: Intercompany list)' || chr(10) || 'Every intercompany entry is one record with two sides — a Linked Entry. Open either company and you see the same pair, from that company''s point of view.' || chr(10) || '' || chr(10) || 'S4 · THE BALANCE (screen: Due from / Due to accounts)' || chr(10) || 'Before the demo, the two companies carry an active intercompany balance of $26,575 (IC-0001 $25,000 + IC-0002 $1,575).' || chr(10) || '' || chr(10) || 'S5 · POST A $5,000 TRANSFER (cursor clicks "Post both entries")' || chr(10) || 'A $5,000 fund transfer from Holdings to Renovations. Post both entries — LedgerPro debits and credits both companies in one action.' || chr(10) || '' || chr(10) || 'S6 · VERIFY THE MIRROR (screen: both journals)' || chr(10) || 'Holdings: Dr 1150 / Cr 1010. Renovations: Dr 1010 / Cr 2260. Same pair, two journals, one posting.' || chr(10) || '' || chr(10) || 'S7 · THE FOUR KINDS' || chr(10) || 'Fund transfers, expenses paid on behalf, recharges, and loans — the same linked-entry discipline covers all four.' || chr(10) || '' || chr(10) || 'S8 · VOIDING A PAIR, THE RIGHT WAY (cursor clicks "Void both entries")' || chr(10) || 'Never delete one side. Void the pair and both books stay in agreement; the demo pair is voided and the balance returns to baseline.' || chr(10) || '' || chr(10) || 'S9 · RECONCILIATION' || chr(10) || 'Difference $0.00 · Status: Matched. If the two companies disagree, this screen is where you find out — before your accountant does.' || chr(10) || '' || chr(10) || 'S10 · CLOSE (avatar, full screen)' || chr(10) || '"Post once, reconcile to zero. That''s intercompany in LedgerPro. Next episode: Payroll Sync with Nexvar Pay."',
  'Post a $5,000 intercompany fund transfer once in LedgerPro and the mirror entry writes itself: Linked Entries, pair voiding, and reconciliation to $0.00 across Prairie Peak Holdings and Prairie Peak Renovations. Avatar hook + close; the middle teaches from LedgerPro''s own screens changing in step with the narration.',
  jsonb_build_object(
    'title', 'How to Record an Intercompany Transfer in LedgerPro (Both Companies, One Entry)',
    'description', 'Two related companies? Stop typing every intercompany entry twice. Post a $5,000 transfer between Prairie Peak Holdings and Prairie Peak Renovations, watch LedgerPro write the mirror entry automatically, void the pair the correct way, and prove the two companies reconcile to $0.00. (Full posting pack: POSTING-PACK.md in the episode folder.)',
    'captionsStatus', 'ready',
    'durationLabel', '5:22',
    'creditCost', 55,
    'creditBreakdown', 'Avatar hook 27 · Avatar close 25 · Voice narration (S2–S9) 3',
    'coverCard', 'cover-card.png — his photo + hook, kit template (first frame)',
    'postedUrl', 'https://youtu.be/Y7x5rtv5wH4',
    'postedOn', '2026-11-09',
    'facebookTrailer', 'Trailer ready (62.6s, Episode-07-Facebook-Trailer.mp4; FB-POSTING.md prepared) — posting is Muhammad''s tap'
  ),
  'Ren (execution plane)',
  'Published Nov 9, 2026 on YouTube (https://youtu.be/Y7x5rtv5wH4) — publish approved by Muhammad Nov 9, 2026, posting pack delivered. Facebook trailer ready — posting is Muhammad''s tap.',
  '2026-11-03T12:00:00-06:00',
  '2026-11-09T17:09:00-06:00'
)
on conflict (slug) do update
  set channel_id = excluded.channel_id,
      kind = excluded.kind,
      title = excluded.title,
      status = excluded.status,
      script_text = excluded.script_text,
      script_summary = excluded.script_summary,
      package = excluded.package,
      claimed_by = excluded.claimed_by,
      status_note = excluded.status_note;

-- ---------------------------------------------------------------------------
-- Job: Ep 1 — Getting Started (script_review)
-- Script verbatim from lib/store.ts (EP1_SCRIPT).
-- ---------------------------------------------------------------------------
insert into public.jobs
  (id, channel_id, slug, kind, title, status, script_text, script_summary, package, claimed_by, status_note, created_at, updated_at)
values (
  '00000000-0000-4000-8000-000000000302',
  '00000000-0000-4000-8000-000000000002',
  'ep1-getting-started',
  'training_episode',
  'LedgerPro Training Ep 1 — Getting Started',
  'script_review',
  'S1 · HOOK (avatar, full screen)' || chr(10) || '"New to LedgerPro? In the next five minutes you''ll create your first company, set up its chart of accounts, and enter opening balances — in that order, because order matters."' || chr(10) || '' || chr(10) || 'S2 · CREATE A COMPANY (screen: New Company form)' || chr(10) || 'Name, fiscal year-end, and province. LedgerPro builds the default Canadian chart of accounts for you.' || chr(10) || '' || chr(10) || 'S3 · CHART OF ACCOUNTS (screen: Chart of Accounts)' || chr(10) || 'Keep the defaults for now. Every account you will meet in this series — including the intercompany Due from (1150) and Due to (2260) — lives here.' || chr(10) || '' || chr(10) || 'S4 · OPENING BALANCES (screen: Opening Balances)' || chr(10) || 'Enter balances as of your start date. The trial balance must balance before you post a single live transaction.' || chr(10) || '' || chr(10) || 'S5 · FISCAL YEAR (screen: Settings → Fiscal Year)' || chr(10) || 'Lock the fiscal year settings. Everything in later episodes — GST returns, year-end, T2 readiness — reads from this.' || chr(10) || '' || chr(10) || 'S6 · CLOSE (avatar, full screen)' || chr(10) || '"Company created, books open. Next episode: Banking & Imports — bring your first statement."',
  'The front door of the training library: create a company, review the default Canadian chart of accounts, enter opening balances, and lock fiscal-year settings. First of the core six, in user-journey order.',
  null,
  'Ren (execution plane)',
  'Draft script ready — awaiting Muhammad''s script tap (Tap 1).',
  '2026-11-09T12:00:00-06:00',
  '2026-11-09T12:00:00-06:00'
)
on conflict (slug) do update
  set channel_id = excluded.channel_id,
      kind = excluded.kind,
      title = excluded.title,
      status = excluded.status,
      script_text = excluded.script_text,
      script_summary = excluded.script_summary,
      package = excluded.package,
      claimed_by = excluded.claimed_by,
      status_note = excluded.status_note;

-- ---------------------------------------------------------------------------
-- Job: Ep 8 — Payroll Sync with Nexvar Pay (queued, no script yet)
-- ---------------------------------------------------------------------------
insert into public.jobs
  (id, channel_id, slug, kind, title, status, script_text, script_summary, package, claimed_by, status_note, created_at, updated_at)
values (
  '00000000-0000-4000-8000-000000000303',
  '00000000-0000-4000-8000-000000000002',
  'ep8-payroll-sync',
  'training_episode',
  'LedgerPro Training Ep 8 — Payroll Sync with Nexvar Pay',
  'queued',
  '',
  'Connect LedgerPro and Nexvar Pay, map the payroll accounts, post one journal per pay run, and reverse a run cleanly. Script not drafted yet.',
  null,
  null,
  'Queued behind Ep 1–3, 6, 5 in the core-six production order.',
  '2026-11-09T12:00:00-06:00',
  '2026-11-09T12:00:00-06:00'
)
on conflict (slug) do update
  set channel_id = excluded.channel_id,
      kind = excluded.kind,
      title = excluded.title,
      status = excluded.status,
      script_text = excluded.script_text,
      script_summary = excluded.script_summary,
      package = excluded.package,
      claimed_by = excluded.claimed_by,
      status_note = excluded.status_note;

-- ---------------------------------------------------------------------------
-- job_facts links (Ep 7 → all 4 facts; Ep 1 → sample_data; Ep 8 → sample_data)
-- ---------------------------------------------------------------------------
insert into public.job_facts (job_id, fact_id)
values
  ('00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000101'),
  ('00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000102'),
  ('00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000103'),
  ('00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000104'),
  ('00000000-0000-4000-8000-000000000302', '00000000-0000-4000-8000-000000000104'),
  ('00000000-0000-4000-8000-000000000303', '00000000-0000-4000-8000-000000000104')
on conflict do nothing;

commit;

begin;

-- ---------------------------------------------------------------------------
-- Ep 7 approvals — REAL canonical hashes (see header for how computed).
-- decided_by is the placeholder profile; the binding UPDATE (footer)
-- re-keys these rows to Muhammad's real id via ON UPDATE CASCADE (0002).
-- ---------------------------------------------------------------------------
insert into public.approvals
  (id, job_id, stage, content_hash, decision, decided_by, note, decided_at)
values
(
  '00000000-0000-4000-8000-000000000401',
  '00000000-0000-4000-8000-000000000301',
  'script',
  '5d8cfd44672eaf5afe383f217595019b1b36c8c4acf3b3c9a0188fef608c2791',
  'approved',
  '00000000-0000-4000-8000-000000000001',
  'Full proof run approved (script pack as delivered).',
  '2026-11-05T15:11:00-06:00'
),
(
  '00000000-0000-4000-8000-000000000402',
  '00000000-0000-4000-8000-000000000301',
  'package',
  '1b61a79af21902d6d9c1aad0a5a0d424a444e77af39ee1a7c3490839b84002c6',
  'approved',
  '00000000-0000-4000-8000-000000000001',
  'Publish approved — prepare the posting pack.',
  '2026-11-09T17:09:00-06:00'
)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Credit ledger — ALL SEVEN real rows (labels verbatim from lib/store.ts).
-- auth_mode 'oauth_plan' throughout; created_at midday -06:00 so
-- created_at::date reproduces the store's entry dates. Balance ends at 663.
-- ---------------------------------------------------------------------------
insert into public.credit_ledger
  (id, period_id, job_id, label, auth_mode, credits_delta, balance_after, created_at)
values
(
  '00000000-0000-4000-8000-000000000501',
  '00000000-0000-4000-8000-000000000201',
  null,
  'Avatar/voice test render (bake-off)',
  'oauth_plan', -7, 793,
  '2026-10-30T12:00:00-06:00'
),
(
  '00000000-0000-4000-8000-000000000502',
  '00000000-0000-4000-8000-000000000201',
  null,
  'Voice Gate A — audition, ''Jawaid Muhammad — From Avatar'' (rejected)',
  'oauth_plan', -26, 767,
  '2026-11-04T12:00:00-06:00'
),
(
  '00000000-0000-4000-8000-000000000503',
  '00000000-0000-4000-8000-000000000201',
  null,
  'Voice Gate B — audition, ''Muhammad Jawaid'' (rejected)',
  'oauth_plan', -26, 741,
  '2026-11-04T13:00:00-06:00'
),
(
  '00000000-0000-4000-8000-000000000504',
  '00000000-0000-4000-8000-000000000201',
  null,
  'Voice Gate C — audition, ''Jawaid Muhammad — Fresh Nov 5'' (PASSED — production voice)',
  'oauth_plan', -23, 718,
  '2026-11-05T12:00:00-06:00'
),
(
  '00000000-0000-4000-8000-000000000505',
  '00000000-0000-4000-8000-000000000201',
  '00000000-0000-4000-8000-000000000301',
  'Ep 7 — S1 avatar hook render (33s)',
  'oauth_plan', -27, 691,
  '2026-11-05T13:00:00-06:00'
),
(
  '00000000-0000-4000-8000-000000000506',
  '00000000-0000-4000-8000-000000000201',
  '00000000-0000-4000-8000-000000000301',
  'Ep 7 — S10 avatar close render (31s)',
  'oauth_plan', -25, 666,
  '2026-11-05T14:00:00-06:00'
),
(
  '00000000-0000-4000-8000-000000000507',
  '00000000-0000-4000-8000-000000000201',
  '00000000-0000-4000-8000-000000000301',
  'Ep 7 — S2–S9 voice narration, TTS (3,901 chars @ 1 credit / 1,000 chars)',
  'oauth_plan', -3, 663,
  '2026-11-05T15:00:00-06:00'
)
on conflict (id) do nothing;

commit;

-- ============================================================================
-- BINDING SCRIPT — run ONCE, after Muhammad's first real sign-in creates
-- his auth.users row, in the Supabase SQL editor (service role; RLS does
-- not apply there). It re-keys the placeholder profile to his real id;
-- migration 0002's ON UPDATE CASCADEs propagate the new id to
-- channels.owner_id and approvals.decided_by automatically. Nothing else
-- references profiles(id). Uncomment and run:
--
-- update public.profiles
-- set id = (select id from auth.users where email = 'mjawaid.ca@gmail.com')
-- where id = '00000000-0000-4000-8000-000000000001';
--
-- Verify afterwards: the profile row carries the auth id, the channel and
-- both Ep 7 approvals point at it, and the app (signed in as Muhammad)
-- reads Ep 7 as posted with both taps current.
-- ============================================================================
