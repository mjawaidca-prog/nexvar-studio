# Nexvar Studio — Build Report

**Date:** November 9, 2026 · **Scope:** Phase 0 + Phase 1 vertical-slice SCAFFOLD (local only)
**Governing design:** `~/workspace/video-production/BLUEPRINT-FINAL.md`
**Result:** ✅ Built, `npm run build` passes, smoke-tested live. No deployments, no purchases, no external accounts touched, no HeyGen renders run.

## What was built

A Next.js (App Router, TypeScript) control-plane app at `~/workspace/nexvar-studio/`
(Next 16.4.6, React 19.3.1, TypeScript 5.9.3; plain CSS in the studio kit's
navy `#0B2447` / gold `#E8B33C` — no Tailwind, dependency-light).

**Five screens, all functional against a mock data layer:**

1. **Sign-in** (`/signin`) — placeholder auth boundary, clearly badged as such
   in the UI; stores the typed email in localStorage and routes to the inbox.
   Production swaps in Supabase Auth at the same route.
2. **Production Inbox** (`/inbox`) — the job queue: status, channel, execution
   claim, Tap 1 / Tap 2 states, measured package cost per job.
3. **Job detail** (`/jobs/[id]`) — status, both taps with current content
   hashes, linked Fact Registry rows with sources and excerpts.
4. **Script Review card** (`/jobs/[id]/script`) — full script, its linked
   facts, Approve / Request-changes server actions that record a **hash-bound
   approval row**, approval history, plus a clearly-labelled demo button that
   simulates an execution-plane script edit and visibly **voids** the approval
   (the blueprint's hash rule, enforced in the data layer).
5. **Package Review card** (`/jobs/[id]/package`) — package title, description,
   captions state (approval is disabled if captions are missing), cover card,
   measured credit cost + breakdown; Approve / Request-changes actions.
   **Credit Ledger** (`/ledger`) — period card + per-render measured entries.

**Data layer:** all reads via `lib/data.ts`, all writes via server actions in
`lib/actions.ts`, backed by an in-memory seeded store (`lib/store.ts`) kept on
`globalThis`. Swapping in Supabase later touches only that layer.

**Supabase schema v1** — `supabase/migrations/0001_schema_v1.sql` (authored,
**not applied anywhere**): `profiles`, `channels` (style profile JSONB),
`facts` (fact, value, tax year, source URL, excerpt, retrieval date), `jobs`
(queue with `claimed_by` for the execution plane), `job_facts`, `approvals`
(hash-bound, with `content_hash()` SHA-256 helper + `approval_is_current()`
enforcement function), `subscription_periods` (API monthly cap column) and
`credit_ledger` (with a CHECK constraint refusing `api_key` rows when no cap
is approved — the blueprint's OAuth guard). RLS enabled on all tables with
stub policies and tighten-before-go-live comments.

## Seeded with real data

- **Episode 7 job — completed:** "LedgerPro Training Ep 7 — Intercompany",
  real script (S1–S10), real package (title "How to Record an Intercompany
  Transfer in LedgerPro (Both Companies, One Entry)", 5:22, captions ready,
  55 credits = hook 27 + close 25 + narration 3), both approvals recorded —
  script approved Nov 5, 2026; package/publish approved Nov 9, 2026, status
  "awaiting posting".
- **Credit ledger — real numbers:** pool 800; Oct 30 test −7; Gate A −26;
  Gate B −26; Gate C −23 (gates subtotal 82); Ep 7 −27 / −25 / −3; running
  balance lands exactly on **663**; HeyGen Creator $29/mo, renews **Nov 29,
  2026**. Every entry marked OAuth/plan-session.
- **Fact Registry — real rows:** the $5,000 worked example, the $26,575
  baseline (IC-0001 + IC-0002), and the $0.00/Matched reconciliation, all
  sourced to the Nov 5, 2026 capture verification record.
- Also seeded: Ep 1 "Getting Started" in script review (a live demo target
  for Tap 1) and Ep 8 "Payroll Sync" queued.

## Verification

`npm install` completed; `npm run build` passed first attempt:

```
▲ Next.js 16.4.6 (Turbopack)
✓ Compiled successfully in 8.8s
✓ Finished TypeScript in 4.4s
Route (app)
┌ ○ /            ├ ƒ /inbox        ├ ƒ /jobs/[id]
├ ƒ /jobs/[id]/package   ├ ƒ /jobs/[id]/script
├ ƒ /ledger      └ ○ /signin
```

Production server smoke test (local, port 3107, stopped afterwards):
`/inbox` showed Ep 7 package-approved with both taps ✓ and the Ep 1 / Ep 8
states; `/ledger` showed balance 663 and the full entry chain (793 → 718 →
691 → 666 → 663); `/jobs/ep7-intercompany/script` showed "Approved — hash
matches current script"; `/signin` showed the placeholder-auth badge.

## File tree (excluding node_modules/, .next/)

```
app/
  layout.tsx · globals.css · page.tsx (→ /signin)
  signin/page.tsx · inbox/page.tsx · ledger/page.tsx
  jobs/[id]/page.tsx · jobs/[id]/script/page.tsx · jobs/[id]/package/page.tsx
lib/
  types.ts · hash.ts · store.ts (seed + mock) · data.ts (reads) · actions.ts (writes)
supabase/migrations/0001_schema_v1.sql
package.json · tsconfig.json · next.config.mjs · README.md · BUILD-REPORT.md
```

## Open items (all Muhammad's decisions / later phases — by design)

1. **Go-live wiring:** create Supabase project → apply migration → tighten
   RLS stubs → swap `lib/store.ts` for a Supabase client → Supabase Auth on
   `/signin`. Documented step-by-step in README.md.
2. **Vercel Pro (~$20/mo)** is required before deploying a monetised channel
   (Hobby is non-commercial) — **his purchase decision; nothing bought.**
3. **Execution-plane hookup:** Ren's sessions claim jobs / write ledger
   deltas against Supabase instead of the manual log.
4. Demo hash is FNV-1a; production uses the SQL SHA-256 helpers (already in
   the migration) — the app must compute the identical canonical hash.
5. In-memory mock resets on server restart (acceptable for a scaffold;
   disappears with item 1).
6. Not in this slice (blueprint Phases 2–5): Brain/style profile, Shorts +
   Caption agents, Clones module, thumbnail/quiz agents, posting automation.
