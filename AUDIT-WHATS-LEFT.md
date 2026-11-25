# Nexvar Studio — Completeness Audit: What Is Left

**Date:** November 24, 2026 · **Auditor:** Ren (read-only audit — no code changed, nothing pushed)
**Sources:** `~/workspace/video-production/STUDIO-COMPLETION-PLAN.md`, `~/workspace/video-production/PLAN.md`, `~/workspace/video-production/BLUEPRINT-FINAL.md`, `~/workspace/nexvar-studio/DECISIONS.md`, `STAGE3-AGENTS-DESIGN.md`, and the app tree at `~/workspace/nexvar-studio/`.
**Live baseline (verified, given):** Studio LIVE at https://nexvar-studio.nexvarlab.com and https://nexvar-studio.vercel.app; Supabase project `fjihuucawmqyosxrxvee` is the live backend (`STUDIO_DATA_BACKEND=supabase`); HeyGen Creator plan, production voice + photo avatar locked, renders on the plan session only.

**Headline:** By the Nov 3, 2026 definition, Studio was declared COMPLETE on Nov 9, 2026, and the Phase 1 app slice is live and proven (Ep 7, Loans, Hero Promo, Ep 1/Ep 8 taps all through the live app). Everything still open is either (a) Stage 3 Waves 3–4 agent automation, (b) a decision parked on Muhammad's tap, or (c) production-queue work — not a gap in the working studio.

---

## 1. Item-by-item audit

### A. Completion Plan (Nov 3, 2026) — the six steps

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | Voice gate passed, production voice locked | DONE | Clone "Jawaid Muhammad — Fresh Nov 5" locked Nov 5, 2026; `studio-kit/PRODUCTION-LOCK.md` |
| 2 | Production avatar locked | DONE | HeyGen photo avatar "Jawaid Muhammad" (light-blue blazer look) locked Nov 5; Digital Twin parked, not cancelled |
| 3 | HeyGen connected to Ren's operation, plan session only, credit deltas logged | DONE | Operating route verified Nov 5; per-render deltas in the app Credit Ledger (`app/ledger`) and reconciled to HeyGen actuals Nov 21 |
| 4 | Studio kit (cards, lower-third, caption style, cover template, loudness standard, pronunciation lexicon) | DONE | `~/workspace/video-production/studio-kit/` — KIT.md, intro/outro cards, captions-style.ass, cover template, PRONUNCIATION-LEXICON.md |
| 5 | Three pipeline recipes (tax lesson, training episode, marketing short) | DONE | `studio-kit/RECIPE-TAX-LESSON.md`, `RECIPE-TRAINING-EPISODE.md`, `RECIPE-MARKETING-SHORT.md` |
| 6 | Proof run: Episode 7 end-to-end (script → render → assembly → QC → tap → publish) | DONE | Ep 7 published Nov 9, 2026: https://youtu.be/Y7x5rtv5wH4; wired into LedgerPro Help Centre + guide + module sidebar (PR #77) |

### B. Studio App — Phase 1 slice (built after the Nov 3 definition, at Muhammad's direction)

| Item | Status | Evidence |
|---|---|---|
| Control plane live: Production Inbox, job detail, Credit Ledger | DONE | Routes `app/inbox`, `app/jobs/[id]`, `app/ledger`; live on the custom domain |
| Hash-bound Tap 1 (script) + Tap 2 (package), approval voids on content change | DONE | `lib/actions.ts`, `lib/hash.ts`; proven live — Ep 7 approvals current under Muhammad's profile; fixture J5 void case verified Nov 11 |
| Fact Registry + gate (no linked facts → no script approval) | DONE (data layer) | `facts`/`job_facts` tables (migrations 0001–0002); gate enforced on the script review page (`app/jobs/[id]/script`) |
| Fact Registry browsing UI | NOT BUILT | No `/facts` route exists in `app/` — facts are managed via SQL/data layer and seen only through job pages |
| Supabase backend + RLS tightening + hash parity | DONE | Migrations 0001 + 0002 applied live Nov 10; parity ALL PASS in Postgres; 14 RLS policies verified |
| Real auth | DONE | Magic link AND password sign-in both live (`app/signin`, `app/set-password`, `app/auth/callback`); new domain's callback allowlisted Nov 24 |
| Muhammad's profile binding (approvals under his auth id) | DONE | Binding UPDATE Nov 11; Ep 7 approvals re-pointed via 0002 cascades |
| Section 3 acceptance fixtures (data level) | DONE | Fixtures loaded live Nov 11; counts exact, void semantics proven |
| App-level acceptance session with Muhammad | DONE | Core completed Nov 23 (Ep 7 posted view, Ep 1 Tap 1 via live app, ledger verified) per completion-plan log |
| Review-page feedback defect (tap looked dead) | DONE | Fix shipped Nov 23 (commit 77cb410) — "Approved — Tap recorded" card + sign-in redirect with return path |
| Custom domain | DONE | nexvar-studio.nexvarlab.com "Valid Configuration" in Vercel, verified live Nov 24 |
| Episode 1 through the live app (Phase 1 exit) | PARTIAL | Tap 1 landed in the live app (Nov 23, re-landed Nov 24 on the corrected 1160 script); production + posting still open — see §4 production queue |

### C. Blueprint build order (Oct 28) / Stage 3 waves (Nov 22)

| Item | Status | Evidence |
|---|---|---|
| Phase 0 — HeyGen purchase, recording, bake-off, schema v1, app skeleton | DONE | Completion-plan log Nov 4–11, 2026 |
| Phase 1 slice — Fact Registry, script/package review, credit ledger, manual posting | DONE | §B above; three productions posted through the app (Ep 7, S1-X2 Loans, Hero Promo) |
| Phase 2 — Brain proper: style profile + training pack | PARTIAL | Brain pack exists as 10 markdown docs (`brain/` — voice-and-style, rules, formats, research-protocol, expertise-map, feedback-log + 4 specialist packs), displayed on the Agents page with live line counts |
| Phase 2 — Brain bulk import of approved scripts/SRTs, 👍/👎 thumbs with reason chips, embeddings, style-profile diff cards | NOT BUILT | No thumbs/feedback UI or import tooling anywhere in `app/` or `lib/` (grep: only a display mention on the Agents page) |
| Stage 3 Wave 1 — agent registry, deterministic Brain routing, `agent_runs` table | DONE | `lib/agents/registry.ts`, `lib/agents/routing.ts`, migration 0003 applied live; routing board live on `app/agents` |
| Stage 3 Wave 2 — Lesson/Shorts/Promo/Quiz script specialists + Quiz blind re-solve gate + job kinds widened | DONE (code) | `lib/agents/specialists/{lesson,shorts,promo,quiz}.ts`; migration 0004 (quiz, promo, app_promo kinds) applied live; tests in `tests/agents-wave2` |
| Wave 2 specialists drafting for real in the app | PARTIAL | `lib/agents/llm.ts`: without `OPENAI_API_KEY` a labelled deterministic stub answers — drafts are fixture text, never presentable; also no run button/invocation path exists in the app UI (specialists are library modules exercised via tests; `lib/agents/writeback.ts` exists but nothing in `app/` calls it) |
| Research & Facts agent as a software module | NOT BUILT | No research module in `lib/agents/specialists/` — runs in assisted mode (Ren-supervised retrieval writing registry rows), per the Wave 1 design |
| Stage 3 Wave 3 — Clone/Production agent (HeyGen via CLI/MCP from the app, per-render ledger writes) | NOT BUILT | Registry entry is wave 3, "defined" state on the Agents page; Ren's sessions operate HeyGen today |
| Stage 3 Wave 3 — Assembly agent (automated ffmpeg package build) | NOT BUILT | Assembly is Ren's local pipeline per `RECIPE-TRAINING-EPISODE.md`; no assembly code in `lib/` |
| Stage 3 Wave 3 — QA agent (automated silence/volume map, fact/caption checks guarding Tap 2) | NOT BUILT | QA is Ren's manual discipline (standing rule since Nov 21); no QA module in `lib/agents/` |
| Caption Agent automation (blueprint Phase 3; DECISIONS: function via Ren from Phase 1, automating agent later) | NOT BUILT | Captions are produced in Ren's workflow (burned-in + SRT shipped per package); automation was folded into the Wave 3 Assembly scope, which is unbuilt |
| Thumbnail/Cover Agent as a standalone agent (blueprint Phase 5) | NOT BUILT | Folded into Shorts/Assembly scope in the Stage 3 roster (cover-card spec + build); no standalone module |
| Clones module (blueprint Phase 4): in-app voice verify sheet with ASR scoring, avatar registry, season-start avatar health check | NOT BUILT | Voice/avatar verification is done in Ren's pipeline (whisper tooling lives in `~/workspace/video-production/tools/`, not the app); no clones routes or tables in the app |
| Stage 3 Wave 4 — Publishing agent (executes posting against a current Tap 2) | NOT BUILT | Posting runs on the Nov 21 workflow: Ren hands off to the Social Media Desk after Tap 2 (training videos) or prepares Muhammad's ready-to-post pack |
| Stage 3 Wave 4 — Analytics agent (performance + cost-per-view on posted jobs, slate recommendations) | NOT BUILT | No analytics code or platform-analytics pull in the app; blueprint itself sequenced this after ~30 posts |
| Orchestrated worker/runner (claims jobs, executes agent runs unattended) | NOT BUILT | Design §3 specifies it; no worker process, cron, or run trigger exists in the tree — the Agents page is a read-only roster + routing board |
| Fact Registry year-roll refresh (published videos flagged stale at tax-year roll) | NOT BUILT | Facts carry tax year/source/retrieval date (blueprint spine is in place), but no staleness view or refresh report exists |
| Posting automation (Buffer / YouTube API) | NOT BUILT | Blueprint defers this to Phase 6 (YouTube API audit errand); Phase 1 manual/Desk mode is the standing design |
| Channel 2 as a second profile | NOT BUILT | Blueprint: "new profile, no code" — not yet needed or created |
| API-key guard (renders never on a HeyGen API-key balance without an approved cap) | DONE | DB constraint from migration 0001 (converted to a trigger in go-live); `HEYGEN_API_KEY` unset in the app by design |

### D. DECISIONS.md — settled items still carrying an open tail

| Item | Status | Evidence |
|---|---|---|
| Review notifications | PARKED-BY-DECISION | DECISIONS.md: "inbox-only unless Muhammad asks for a channel" |
| Sign-in preference (magic link vs password) | DONE (both) | Both flows live; the parked either/or choice was overtaken — password added Nov 21, magic link retained |
| Vercel Pro purchase | PARKED-BY-DECISION | App runs on Vercel Hobby; no purchase was needed to deploy (Nov 11 log). Pro remains Muhammad's call (commercial-use terms) |
| Supabase Pro | PARKED-BY-DECISION | Project runs on Supabase Free; blueprint flags free-tier idle pausing as acceptable, Pro-in-season an option — no tap taken |

---

## 2. Genuinely left to build (capability gaps only)

The working studio is complete; these are the real build items if Muhammad wants the app to do more of the work itself:

1. **An invocation path for the Wave 2 specialists** — a run button/worker that calls the specialist modules and writes drafts back (`lib/agents/writeback.ts` exists but is never called from the app). Without this, in-app drafting cannot happen at all, key or no key.
2. **Stage 3 Wave 3 agents** — Clone/Production (HeyGen from the app with per-render ledger writes), Assembly (automated ffmpeg package build), QA (automated audio/fact/caption gate before Tap 2). Today Ren's sessions do all three by hand.
3. **Stage 3 Wave 4 agents** — Publishing (executes posting on a current Tap 2) and Analytics (performance + cost feedback into the Brain).
4. **Research & Facts as a software module** — currently assisted mode only (Ren-supervised); no module exists in `lib/agents/specialists/`.
5. **Brain Phase 2 depth** — bulk import of approved scripts/SRTs, 👍/👎 feedback with reason chips, and style-profile diff cards. The static training pack exists; the learning loop does not.
6. **Fact Registry UI + year-roll staleness report** — facts are DB-only today; there is no screen to browse the registry or see which published videos go stale at a tax-year roll.
7. **Clones module in-app** — voice verify sheet with ASR scoring, avatar registry, season-start health check (blueprint Phase 4). All of this currently lives in Ren's workspace tooling instead.

## 3. Parked decisions (whose tap)

| Decision | Parked since | Whose tap |
|---|---|---|
| Add `OPENAI_API_KEY` in Vercel so the Wave 2 specialists draft with a real LLM (pay-as-you-go OpenAI API billing, separate from ChatGPT) — parked as "not needed for now"; Ren runs the agent roles in-session at no extra cost | Nov 23, 2026 | Muhammad |
| Stock presenters for consumer-product shorts (Math Academy, Deen o Dunya) vs his own face/voice everywhere — Ren's hybrid recommendation sent Nov 8; standing own-image rule remains in force until he decides | Nov 8, 2026 | Muhammad |
| Marketing Slate 01 go/no-go — 10 Math Academy shorts, ~60 HeyGen credits | Nov 9, 2026 | Muhammad |
| Vercel Pro (~$20/mo) — not required to run; commercial-use terms are the consideration | Nov 11, 2026 | Muhammad |
| Supabase Pro ($25/mo) — free tier pauses when idle off-season; Pro avoids that | Blueprint, Oct 28, 2026 | Muhammad |
| Review notifications channel — currently inbox-only by decision | Nov 9, 2026 | Muhammad (only if he wants a channel) |
| Digital Twin (video-trained avatar) — parked at the avatar lock; photo avatar is the production presenter | Nov 5, 2026 | Muhammad (only if he wants to revisit) |

## 4. Production queue (not Studio capability gaps)

| Item | State |
|---|---|
| Episode 1 — Getting Started | Generation complete; assembly waits on Muhammad's 5 Prairie Peak screenshots; then package → Tap 2 → Desk posts. Its posting closes the Phase 1 exit |
| Episode 8 — Payroll Sync | Generation complete; assembly waits on Muhammad's 5 screenshots across LedgerPro + Nexvar Pay; then package → Tap 2 → Desk posts |
| Episode 7 loose ends | Corrected phrase-timed captions.srt swap on YouTube + Facebook trailer post — both Muhammad's taps |
| Loans (S1-X2) wiring | Video posted Nov 23; wiring it into the Loans Help Centre article + module page in LedgerPro is Ren's repo work (GitHub ship — tap count to be stated first) |
| HeyGen credit reconciliation | Nov 29 renewal check: verify what posts at the reset (balance 492), reconcile the unexplained 546 → 537 gap (−9) and Studio ledger rows for recent spends |
