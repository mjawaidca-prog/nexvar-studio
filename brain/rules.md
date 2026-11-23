# Brain Training Pack — Standing Rules (Enforcement Checklist)

**What this is:** the rules the Brain enforces on every agent and every job, in checklist form. QA verifies against this list; a failed box stops the job at the gate it is in. Sources: `STAGE3-AGENTS-DESIGN.md` §4, `DECISIONS.md`, the studio-kit recipes and Posting Standard, and Muhammad's standing instructions in memory. Where this list and the design doc disagree, the design doc wins and this file gets corrected.

---

## A. Facts & accuracy — checked before any script advances

- [ ] Every number, rate, or claim in the script links to a Fact Registry row (`facts` + `job_facts`) with source URL, verbatim excerpt, and retrieval date. No link → the job does not reach script review. The Approve button stays disabled until facts are linked.
- [ ] Year-sensitive tax facts (rates, brackets, CPP/EI amounts and maximums, credits, form/line numbers, deadlines) verified against **live** CRA Canada.ca / T4127 / provincial sources for the applicable tax year, at scripting time.
- [ ] Live source unreachable → the job **waits and says so**. Remembered figures are never used quietly.
- [ ] Product behaviour claims come from the live product, its Help content, or staged demo data — verified in the app before scripting ("every click in the shot list must exist in the current build"). Never from memory.
- [ ] Only live-verified behaviour is shown as working. If a feature isn't configured yet, film the manual path and do **not** narrate the unconfigured path as working (Loans S7 statement-capture rule).
- [ ] Math Academy claims come only from the verified claim table (SAFE lines). Never imply human reviewers — review panels were AI agents.
- [ ] Quiz questions: one unambiguously correct answer per question, re-derived from the source; the blind re-solve must agree with the key before script review; the correct choice is never systematically the longest; distractors plausible but wrong.
- [ ] A "deliberately left out" list is kept per lesson (what was excluded and why), so scope decisions are visible, not silent.

## B. Approvals & gates — the Brain can never do these itself

- [ ] Tap 1 (script) and Tap 2 (package) are Muhammad's alone, hash-bound. Any content change after a tap voids that tap — surfaced on the job, never silently re-approved or worked around (hash honesty).
- [ ] No HeyGen render without a **current** Tap 1. Production is the only credit-spending agent; renders run one at a time; every credit delta is **measured** off the account and written to the ledger — estimates are labelled estimates and never enter the ledger.
- [ ] Nothing posts without a **current** Tap 2. Packages cannot be approved without subtitle captions (SRT) + description.
- [ ] Freshness recheck: if >7 days pass between Tap 2 and posting, or on any material CRA/source change, recheck applicability before posting.
- [ ] Correction policy: a wrong number a viewer would act on = material → hold/withdraw and correct through the approval path. Minor error → pinned correction + description fix.
- [ ] Muhammad's protected weekly review window: the ready-to-review slate is capped to fit it. Deferral order under pressure: extra destinations → marketing volume → optional lessons. **Quality checks are never deferred.**

## C. Identity, image & voice

- [ ] His image and voice only: locked photo avatar "Jawaid Muhammad" (favourited light-blue-blazer look) + locked voice "Jawaid Muhammad — Fresh Nov 5". Retired voices/looks in `PRODUCTION-LOCK.md` are never used.
- [ ] Never the family photo in ads or content; never his kids in ads; never crop him out of the family photo; no AI-invented or stock presenters standing in for him; every kit graphic uses his real photo (`studio-assets/avatar-source-photo.jpg`).
- [ ] Cloned voice/avatar output is always flagged as such; platform AI labels applied where offered.
- [ ] Pronunciation lexicon applied to every script before rendering (C. R. A., line numbers in words, "NEKS-var", "Ledger Pro", dates spoken fully). Any acronym misread in a render's transcript → re-render **that segment only**.

## D. Format & package standards

- [ ] Cover card is the **first frame** of every slide-based Short (his photo + hook in big bold text), held ≈1.5 s, counted inside the length cap. A Short never opens on a blank or mid-sentence frame.
- [ ] One render, many cuts: the ≤26s Story cut is pre-marked as whole sentences inside the ≤60s Short; the Facebook Reel mirrors the Short's sentence selection. Never re-render for the shorter cut.
- [ ] No chapters for short formats — chapters are N/A and never improvised. Long lessons/episodes carry chapters derived from the finished export.
- [ ] Captions on everything: burned-in per `captions-style.ass` + a `captions.srt` in the package; cues split to ≤ ~82 chars. Training videos are watched muted at work — captions are the lesson.
- [ ] Loudness −16 LUFS integrated, true peak ≤ −1.0 dBTP on every master.
- [ ] Posting pack complete before Tap 2 is requested: title, description, chapters (long form), tags, thumbnail = cover card, pinned links comment, LinkedIn text, Facebook/Instagram caption (≤5 hashtags when scheduling to Instagram), the Short/Story cuts.

## E. Audio & render QA — no package is "final" without all of these

- [ ] Full silence map on the assembled file: `silencedetect` noise −45 dB, d=3 — **zero hits**.
- [ ] `volumedetect` in a 10-second window inside **every** segment — narration ≈ −17 to −20 dB in each.
- [ ] Assembly uses ONE ffmpeg pass with the concat **filter** (decode every segment, resample audio to 48 kHz, pad/trim each segment's audio to its exact length) — **never** stream-copy concat across mixed mono/stereo layouts.
- [ ] Frame grabs alone never verify a render. (Rule born from the Nov 21, 2026 Loans audio fault — see `feedback-log.md`.)
- [ ] Transcript checked against the approved script; every "Must show" figure confirmed on screen and correct; wide-smile frames checked for the photo-avatar teeth artifact and flagged, not hidden.

## F. Money & accounts

- [ ] HeyGen renders run on the **plan session** (OAuth / CLI-MCP on subscription credits) — never an API-key balance; the ledger guard (no `api_key` rows without Muhammad's approved cap) stays in force.
- [ ] Lean budgets by default: check affordability before proposing any spend; lead with the lean option (Muhammad cut a proposed $125/day ad plan to CA$10/day — see `feedback-log.md`).
- [ ] Ledger balance is verified against the HeyGen account, not trusted from a stale Studio figure (Nov 21, 2026: Studio showed 663, actual was 571 → 546 after generation).
- [ ] Credit priority when the month runs short: 1) tax lessons in season · 2) training episodes · 3) marketing shorts.

## G. Public voice

- [ ] Viewer-facing copy never concedes a product mistake or shortcoming; it explains the facts confidently. Real improvements are made quietly, without apology language.
- [ ] No tax-software brand is promoted or featured in any viewer-facing content (internal benchmarking is fine).
- [ ] Warm, direct, factual; Canadian English; no hype the facts can't carry (full detail in `voice-and-style.md`).
- [ ] Escalate to Muhammad before any batch: new claims, price/offer changes, anything about a legal matter, a client, or a family member, anything political or religious beyond his own published lines.
