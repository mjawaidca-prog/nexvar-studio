# Nexvar Studio — Stage 3: The Agent Layer (Design)

**Directed:** November 22, 2026, by Muhammad. **Status:** design + Wave 1 scaffold (local only — nothing deployed, no database changes).
**Builds on:** `README.md` (control plane vs execution plane), `DECISIONS.md`, `BUILD-REPORT.md`, and the original Oct 28, 2026 direction in `~/workspace/video-production/STUDIO-PLAN.md`.

## 1. What Stage 3 is

Stages 1–2 gave Studio a control plane (inbox, Fact Registry, hash-bound Tap 1 / Tap 2 approvals, credit ledger, live Supabase backend) and proved the pipeline end-to-end twice with Ren doing the production work by hand in interactive sessions (Ep 7 posted; S1-X2 Loans at package review).

Stage 3 builds the **execution plane as software**: a roster of specialized agents modelled on the CloneIQ architecture Muhammad identified on Oct 28, 2026 — a **Brain** that holds his voice, rules and facts, with specialist agents under it for each kind of work, HeyGen as the render engine underneath. The agents are **multi-purpose**, not lessons-only: the same roster serves tax lessons, LedgerPro / Nexvar Pay training and promo, Shorts/Reels, quizzes, and publishing.

**The control plane does not change.** Agents work *through* the existing queue, tables and approval gates — they are a new kind of worker claiming jobs from the same queue Ren's sessions claim today (the README's "Studio Bridge" pattern). Muhammad's two taps remain the only path from draft to published.

### Non-negotiables (inherited, enforced by design)

1. **Tap 1 / Tap 2 model preserved, hash-bound.** Agents can draft, render, assemble and check. They cannot approve. A script reaches Muhammad only as a `script_review` job; a package reaches him only as a `package_review` job. Any content change after a tap voids that tap automatically (existing hash rule).
2. **No facts, no script.** Every number or claim in a script must link to a row in the Fact Registry (`facts` + `job_facts`). The existing gate stands: the Approve button is disabled until facts are linked.
3. **No spend without a current Tap 1.** HeyGen credits are spent only on jobs whose script approval is *current* (hash matches). Renders run one at a time so every credit delta in `credit_ledger` is attributable and measured, never estimated.
4. **Nothing posts without a current Tap 2.** The Publishing agent prepares and (where a channel integration exists) executes posting only against a package whose Tap 2 approval is current, and applies the freshness recheck from `DECISIONS.md` (recheck if >7 days between package approval and posting, or on any material source change).
5. **Plan credits, never the API balance.** Production renders run through the HeyGen plan session (OAuth, via HeyGen's CLI/MCP). The `HEYGEN_API_KEY` stays unset in the app environment; the ledger's existing guard (no `api_key` rows without a Muhammad-approved monthly cap) stays in force.

## 2. Agent roster

Eleven agents. Each entry: purpose · inputs · outputs · tools · Studio tables / job states touched · where Muhammad's gate sits. The machine-readable version of this roster is `lib/agents/registry.ts` — the two must not drift.

### 2.1 Brain / Showrunner — `brain`
- **Purpose:** The coordinator and the keeper of Muhammad's voice. Routes each job to the right specialist, sequences the pipeline, enforces the standing rules (§4), and stops work at the approval gates. Holds the per-channel style profile (voice, persona notes, branding, pronunciation glossary, disclaimer line, end-card rules).
- **Inputs:** Jobs in `queued` / `changes_requested`; the channel's style profile; Muhammad's change-request notes on returned jobs.
- **Outputs:** A work plan per job (which specialists, in what order); routing and claim decisions; escalation notes on the job when something is blocked (missing facts, missing captures, ambiguous instruction).
- **Tools:** LLM (API); reads via `lib/data.ts`; writes claims/notes through the data layer.
- **Tables / states:** `channels` (style profile JSONB — the Brain's memory lives here), `jobs` (reads all; writes `claimed_by`, `status_note`; moves `queued → script_review` only when a specialist's draft + facts are in place).
- **Gate:** None of its own — it can never approve, spend, or post. It exists to make sure nothing reaches a gate half-prepared.

### 2.2 Research & Facts — `research-facts`
- **Purpose:** Builds and maintains the Fact Registry — the spine. For a job's topic, gathers the facts the script will need, each with statement, value, tax year (where applicable), source URL, verbatim excerpt, and retrieval date.
- **Inputs:** Job brief/topic; the channel profile; existing registry rows (reuse before re-fetching).
- **Outputs:** New/updated `facts` rows; `job_facts` links for the job. A "facts ready" signal to the Brain — or a gap report when a needed fact cannot be sourced (the job waits; no agent invents a number).
- **Tools:** Web retrieval against primary sources (CRA Canada.ca / T4127 / provincial sources for tax facts; the product's own live screens/docs for product facts); the registry itself.
- **Tables / states:** `facts`, `job_facts` (writes); job stays `queued` until facts are ready.
- **Gate:** Feeds Tap 1 — Tap 1 cannot happen without its links (existing rule: no link, no script review).

### 2.3 Lesson Agent — `lesson` (script specialist)
- **Purpose:** Long-form teaching scripts: tax lessons for the Learn playlist and LedgerPro / Nexvar Pay training episodes. Produces the segment-structured script (avatar hook/close + narrated segments over screens), worked examples built only from linked facts, chapter list (derived from the finished export, per `DECISIONS.md`).
- **Inputs:** Job brief; linked facts; channel style profile; for training episodes, the feature's Help article / module behaviour and staged demo captures.
- **Outputs:** `scriptText` + `scriptSummary` on the job, ready for Tap 1; a shot list (which segments are avatar, which are screen captures, which are cards).
- **Tools:** LLM (API) with the Brain's style profile; registry reads.
- **Tables / states:** `jobs` (script fields); moves the job to `script_review` via the Brain.
- **Gate:** Its output *is* the Tap 1 content — hash-bound the moment Muhammad approves.

### 2.4 Shorts / Reels Agent — `shorts` (script specialist)
- **Purpose:** Short-form cuts: hook-first Shorts/Reels (≤60s) and story versions (≤26s), including the 60–90s training trailer cut from a finished episode. One sentence selection serves YouTube Short + Facebook Reel (per `DECISIONS.md`, Nov 9); chapters are N/A for short formats — the agent never improvises them.
- **Inputs:** A finished lesson/episode (script + package) or a standalone brief; linked facts for any number spoken on screen.
- **Outputs:** Short script + on-screen text; cover-card spec (his photo + hook, big bold text); the cut list for Assembly.
- **Tools:** LLM (API); registry reads.
- **Tables / states:** Creates a child `marketing_short` job linked to the parent job's facts; same Tap 1 / Tap 2 flow as any job.
- **Gate:** Tap 1 on the short's script; Tap 2 on its package — same as everything else.

### 2.5 Promo Agent — `promo` (script specialist)
- **Purpose:** Product marketing clips: LedgerPro, Nexvar Pay, Math Academy, Deen o Dunya features → 30–60s promo scripts with on-screen text and a call to action. Follows the public-reply rule in spirit: confident, factual, never conceding a deficiency, never promoting any tax-software brand.
- **Inputs:** Feature notes / release notes; product facts from the registry (verified against the live product); channel style profile.
- **Outputs:** Promo script + on-screen text + caption copy for the post.
- **Tools:** LLM (API); registry reads; product Help content.
- **Tables / states:** `jobs` (as `marketing_short` until kinds are widened — see §7), `job_facts`.
- **Gate:** Tap 1 / Tap 2 as usual.

### 2.6 Quiz Agent — `quiz` (script specialist)
- **Purpose:** One verified tax rule → a 3-question quiz Short (his best-performing format family). Questions are written from a linked fact, each with one unambiguously correct answer re-derived from the source, distractors that are plausible but wrong, and no systematic "longest answer is correct" pattern.
- **Inputs:** A linked fact (rule + source); channel style profile.
- **Outputs:** Quiz script (question cards, answer reveal, one-line explanation per answer); cover-card spec.
- **Tools:** LLM (API); registry reads; an independent re-solve pass (a second model call that answers the questions blind and must agree with the key before the draft can advance).
- **Tables / states:** Child job + `job_facts`; Tap 1 / Tap 2 flow.
- **Gate:** Tap 1 / Tap 2 as usual; the blind re-solve must pass before the Brain may move it to `script_review`.

### 2.7 Clone / Production Agent — `clone-production`
- **Purpose:** The HeyGen operator. Turns a Tap-1-approved script into rendered media: avatar hook/close segments with Muhammad's locked photo avatar and locked voice ("Jawaid Muhammad — Fresh Nov 5"), narration audio for screen segments. This is the CloneIQ "Clone" seat: his image and voice, nobody else's.
- **Inputs:** A job in `script_approved` with a *current* Tap 1; the segment/shot list; the current subscription period + ledger balance.
- **Outputs:** Rendered segment files (avatar MP4s, narration MP3s); measured per-render credit deltas written to `credit_ledger` (one render at a time); job moves to `in_production`.
- **Tools:** HeyGen via CLI/MCP on the OAuth plan session (never the API key); ledger writes through the data layer.
- **Tables / states:** `jobs` (`script_approved → in_production`), `credit_ledger`, `subscription_periods` (reads).
- **Gate:** **Requires Tap 1** — refuses to run if the script approval is void or missing. This is the only agent that spends money-equivalent credits, and the gate is why.

### 2.8 Assembly Agent — `assembly`
- **Purpose:** Builds the finished package from rendered segments + captures: screen segments with narration, cover card, burned-in captions + `captions.srt`, end card, loudness normalisation. Produces the `PackageInfo` (title, description, captions status, duration, measured credit cost + breakdown, cover card).
- **Inputs:** Rendered segments; staged demo captures (Muhammad-supplied screenshots where automation cannot capture); the SRT from the script; the posting-pack template.
- **Outputs:** The finished video file + captions file + cover card; `packageInfo` written to the job; job moves to `package_review` **only after QA passes** (§2.9).
- **Tools:** ffmpeg — single-pass concat **filter** graph (never stream-copy concat across mixed audio layouts; every segment's audio resampled to 48 kHz and padded/trimmed to its exact segment length — the Nov 21, 2026 lesson); PIL for frames/cover cards; the subtitles filter with the boxed caption style, cues split to ≤ ~82 chars.
- **Tables / states:** `jobs` (`in_production → package_review`, package fields).
- **Gate:** None of its own; its output becomes the Tap 2 content (hash-bound).

### 2.9 QA Agent — `qa`
- **Purpose:** The independent checker — adversarial, not a rubber stamp. Verifies the package against the script, the facts, and the technical standards before Muhammad ever sees it. A package that fails QA goes back with a defect list; it does not reach `package_review`.
- **Inputs:** Finished package; approved script; linked facts; the standing rules (§4).
- **Outputs:** Pass/fail verdict with a defect list (content mismatches, wrong figures, caption errors, audio defects, missing cover card, duration/format problems).
- **Tools:** ffprobe + ffmpeg `silencedetect` (full map, noise −45 dB, d=3 — expect zero hits) and `volumedetect` in a 10-second window inside **every** segment (expect ≈ −17 to −20 dB narration); frame grabs; transcript-vs-script diff; fact cross-check.
- **Tables / states:** `jobs` (holds the job in `in_production` on failure, with defects in `status_note`; releases to `package_review` on pass).
- **Gate:** **Guards Tap 2** — no QA pass, no package review. (Extends the existing captions gate: captions missing already blocks Tap 2; QA generalizes it.)

### 2.10 Publishing Agent — `publishing`
- **Purpose:** The expert publisher. Takes a Tap-2-approved package and puts it in front of the audience correctly: full episode → Product Training / Learn playlist, Short (with cover card as first frame) → Shorts/Reels, plus the posting pack (title, description, chapters for long formats, pinned links comment, LinkedIn text). Embodies the Nov 21, 2026 workflow: training videos are posted by the Desk on Ren's hand-off; other content follows Muhammad's ready-to-post pack rule unless he directs otherwise.
- **Inputs:** A job in `package_approved` with a *current* Tap 2; the package + posting pack; the freshness recheck (DECISIONS.md Q2).
- **Outputs:** Live links recorded on the job; job moves to `posted`; a hand-off report (what went where, links, anything left unassigned).
- **Tools:** Social Media Desk channels/connectors (YouTube, Facebook, Instagram, LinkedIn); the channel's playlist map.
- **Tables / states:** `jobs` (`package_approved → posted`).
- **Gate:** **Requires Tap 2** — refuses to run on a void or missing package approval.

### 2.11 Analytics Agent — `analytics`
- **Purpose:** Closes the loop. Pulls performance for posted jobs (views, retention, clicks), reconciles cost (ledger credits per finished video) against results, and feeds the Brain: which hooks, formats and topics earn their credits — so slates and the Shorts/Promo selections improve with evidence, not vibes.
- **Inputs:** Posted jobs + live links; platform analytics; `credit_ledger`.
- **Outputs:** Per-job and per-channel performance notes attached to the job record; a periodic slate recommendation to the Brain (e.g. which episodes deserve a Short, which format family is outperforming).
- **Tools:** Platform analytics via the Desk's connectors; ledger reads.
- **Tables / states:** `jobs` (reads; writes analytics notes), `credit_ledger` (reads).
- **Gate:** None — read-only by design. It recommends; it never acts on a channel.

## 3. How agents run

- **Orchestrated worker runs.** A worker process (the Studio Bridge pattern from the README) wakes on a schedule or on demand, asks the Brain for the next unit of work, and executes one agent run at a time per job. Each run: **claim** the job (`jobs.claimed_by` = run id, so the inbox shows who holds it), **read** inputs through `lib/data.ts` (the same layer the app uses — Supabase in production, mock locally), **do the work**, **write results back** through the data layer (drafts, package info, ledger deltas, status notes), **release** the claim.
- **State machine discipline.** Agents move jobs only along the existing `JobStatus` path: `queued → script_review → (changes_requested → script_review) → script_approved → in_production → package_review → package_approved → posted`. Muhammad's taps are the only transitions into `script_approved` and `package_approved` — those transitions stay in `lib/actions.ts` (human server actions), never in worker code.
- **Run records.** Wave 1 adds an `agent_runs` record per run (agent id, job id, started/finished, status, summary, token/credit cost) — proposed as a new table in the Wave 1 migration (authored locally, applied later through the normal route; see §7). Until it exists, runs log to `jobs.status_note`.
- **Idempotent and resumable.** A crashed run leaves the claim stale, not the job corrupted: claims carry the run id + start time, and the Brain re-offers jobs whose claim is older than a threshold. Drafts are written whole (a script is replaced, not patched), so a re-run is safe — and any re-write after a tap voids the tap, by the existing hash rule, which is the correct behaviour.
- **Nothing out-of-band.** Agents never post, spend, or message outside the queue. If an agent needs something only Muhammad can supply (a screenshot, a decision, a sign-in), it writes the need into `status_note` and stops — the same pattern that worked for the Loans episode captures.

## 4. Standing rules every agent enforces

From Muhammad's standing instructions and the Studio record; the Brain carries them into every specialist's prompt, and QA checks them:

1. **Facts only from the Fact Registry.** No number, rate, or product claim enters a script unless it links to a registry fact with a source. Product behaviour claims come from the live product / its Help content, staged and verified — never from memory.
2. **Year-sensitive tax facts verified live.** Rates, brackets, CPP/EI amounts and maximums, credits, form/line numbers, and deadlines are checked against live CRA (Canada.ca / T4127) or provincial sources for the applicable tax year at scripting time. If a live source can't be reached, the job waits and says so — remembered figures are never used quietly.
3. **No tax-software brand promotion.** No tax software brand is promoted in any content (Muhammad is not promoting any particular tax software). Internal benchmarking is fine; viewer-facing content is brand-free.
4. **His image and voice only.** Promotional and training media use Muhammad's own image (locked photo avatar, light-blue blazer) and his locked voice. No fictitious or AI-invented presenters, no stock avatars standing in for him, never the family photo, never his kids in ads.
5. **Cover card first frame on slide-based Shorts.** Every slide-based Short opens with the cover card (his photo + the hook in big bold text), held ≈1.5 s, counted inside the length cap.
6. **Captions + audio QA standard.** No package is called final without: captions ready (SRT + burned-in), a full silence map (silencedetect −45 dB / 3 s — zero hits), and a volume check in a 10-second window inside every segment (≈ −17 to −20 dB narration). Frames alone never verify a render. (The Nov 21, 2026 Loans audio fault is the reason this rule exists.)
7. **Hash honesty.** An agent that changes approved content says so on the job; the voided tap is surfaced, never silently re-approved or worked around.
8. **Costs are measured.** Ledger entries are read off the HeyGen account after each render, one render at a time. Estimates are labelled estimates and never written to the ledger.
9. **Public-confidence rule.** Viewer-facing copy never concedes a product mistake or deficiency; it explains facts confidently. Real fixes happen quietly through the approval path (and the correction policy in `DECISIONS.md` governs genuine errors).

## 5. Cost model

- **LLM (the agents' thinking):** API calls in the gpt-4o-mini class for drafting, routing, re-solve and QA text checks — the same cost shape as Maple the tutor (~0.02–0.03¢ per exchange). A full episode's worth of agent runs (research + script + shorts cut + QA text passes) is expected to land in the **cents-per-job** range, tracked per run in `agent_runs` so the real figure replaces this estimate with use. A new env key (`OPENAI_API_KEY`, server-only) is required; it does not exist in the tree yet.
- **HeyGen (the render):** plan credits only. Creator plan $29/mo, 600-credit pool (renews Nov 29, 2026; balance 546 after the Loans episode). Avatar IV twin renders on plan credits work out to ≈ $1/min effective; the pay-as-you-go API price for the same render is ≈ $4.83/min — **~5× costlier** (HeyGen's own help docs, verified Oct 28, 2026). The API stays overflow-only, behind the ledger's cap guard, and is not part of the steady-state design.
- **Assembly/QA compute:** local ffmpeg/PIL — no per-run cost.
- **Publishing/Analytics:** existing Desk connectors — no new subscription.
- **Steady state:** HeyGen $29/mo + LLM cents ≈ **$29–35/mo**, vs CloneIQ's five-figure studio tier — on the same engine, which was the point of building our own.

## 6. Build waves

### Wave 1 — Foundation (this scaffold starts it)
- **Ships:** `lib/agents/registry.ts` (typed roster, §2 in code) + `lib/agents/README.md` (run flow); this design doc; an authored `agent_runs` migration (not applied); Brain routing as a pure function over the registry + job state (no LLM yet — deterministic routing by job kind/status); Research & Facts run in *assisted* mode (Ren-supervised retrieval writing registry rows through the existing data layer).
- **Verified by:** `npx tsc --noEmit` clean; routing unit checks against the seeded jobs (Ep 7 posted → no work; Ep 1 in script review → awaiting human; a queued job → research first); registry ↔ design-doc roster diff (same ids, same gates).

### Wave 2 — Script specialists
- **Ships:** Lesson, Shorts, Promo, Quiz agents generating drafts into `scriptText`/`scriptSummary` with mandatory `job_facts` links; Quiz blind re-solve gate; `jobs.kind` widened (`quiz`, `promo`, `app_promo`) in types + schema; Brain style-profile assembly from `channels`.
- **Verified by:** one real job per specialist taken to Tap 1; Muhammad's change-request rate per agent tracked in `agent_runs` (the quality signal); a script with an unlinked number is rejected by construction (test case).

### Wave 3 — Production + Assembly + QA
- **Ships:** Clone/Production agent driving HeyGen via CLI/MCP on the plan session with per-render ledger writes; Assembly agent (ffmpeg single-pass filter graph, cover cards, captions); QA agent with the full audio standard (§4.6) and fact/caption checks; the `package_review` gate becomes QA-guarded in the worker flow.
- **Verified by:** one training episode produced end-to-end by agents to Tap 2, with the QA report attached and the ledger matching the HeyGen account balance to the credit (the Loans reconciliation standard).

### Wave 4 — Publishing + Analytics
- **Ships:** Publishing agent executing the posting pack against a current Tap 2 (Desk hand-off first, direct integrations where they exist); Analytics agent attaching performance + cost-per-view to posted jobs and feeding slate recommendations to the Brain.
- **Verified by:** one episode + its Short published by the agent with live links recorded on the job; first analytics note produced for the back catalogue (Ep 7 onward); freshness recheck demonstrated on a deliberately aged approval.

## 7. Constraints found in the existing code (read before building)

1. **`Job.kind` is narrow:** `"training_episode" | "lesson" | "marketing_short"` in `lib/types.ts`, mirrored by the schema. Quiz and Promo specialists need it widened (TS type + DB check) — scheduled in Wave 2, not Wave 1.
2. **No run/queue table for workers.** The schema has no `agent_runs` table; the only execution-plane hooks are `jobs.claimed_by` and `jobs.status_note`. Wave 1 authors the migration; until applied, runs log to `status_note`. Production DB changes go through the established route (paste-safe SQL in the Supabase SQL Editor) — this design authorizes no direct DB writes.
3. **Writes today are human server actions.** `lib/actions.ts` exposes approval actions only. Worker writes (drafts, package info, ledger deltas) need a server-side write path using `SUPABASE_SERVICE_ROLE_KEY` behind the same `STUDIO_DATA_BACKEND` flag — new code in the data layer, not a change to the approval actions.
4. **Package hash covers `PackageInfo`.** Any Assembly/QA rewrite of package fields after Tap 2 voids Tap 2 (correct, but it means QA must finish *before* the package is presented — hence QA's position upstream of `package_review`).
5. **Ledger guard is load-bearing.** `credit_ledger` refuses `api_key` rows without an approved cap; the Production agent must therefore run renders through the OAuth plan session and record `authMode: "oauth_plan"`.
6. **No LLM client or key in the tree.** No `openai` dependency, no `OPENAI_API_KEY` in `.env.example`. Wave 2 adds both; Wave 1's routing is deliberately LLM-free.
7. **The Brain's memory already has a home.** `channels.style_profile` (JSONB) was designed for exactly this; Wave 2's style assembly should read/write there rather than inventing a parallel store.
8. **Mock backend parity.** Everything must keep working under `STUDIO_DATA_BACKEND=mock` for local development; agent code reads/writes only through `lib/data.ts`-style functions.
