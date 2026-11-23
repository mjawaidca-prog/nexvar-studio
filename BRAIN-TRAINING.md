# Nexvar Studio — Brain Training Pack

**Created:** November 22, 2026, on Muhammad's direction: *"make sure you have properly trained agent for everything, especially the brain, should be very expert and broad minded and broad research because I think it will be handling everything."*
**Companion to:** `STAGE3-AGENTS-DESIGN.md` (the design — this doc does not replace or edit it). **Status:** local only — nothing pushed, deployed, or written to the database.

## What "training" means here

Per the Oct 28, 2026 plan, an agent = **persona prompt + knowledge files + output recipe + Muhammad's approval-feedback loop**. There is no model fine-tuning; the training *is* this pack: distilled from Muhammad's real scripts, shipped episode packs, kit recipes, settled decisions, and recorded corrections — not invented. Wave 1's Brain routing is deterministic code; this pack is what the Brain (and, from Wave 2, every specialist) loads as its knowledge when LLM runs begin.

## The pack — `brain/`

| File | What it trains | Distilled from |
|---|---|---|
| `voice-and-style.md` | How Muhammad sounds: coach persona, sentence style, pain-first openings, plain-words explanations, verify-out-loud habit, sign-offs — with verbatim lines from approved scripts | Ep 7 + S1-X2 script packs, Lesson 7 Short script, his approved voice sample, Posting Standard §8 |
| `rules.md` | The standing rules as an enforcement checklist: facts/registry, live CRA verification, gates, identity/image/voice, format standards, audio QA, money, public voice | Design doc §4, DECISIONS.md, kit recipes, Posting Standard, standing instructions |
| `formats.md` | The output recipe per format: Lesson, Short/Reel/Story, Training Episode, Promo, Quiz — structure, length, hook rules, caption/cover standards, the universal posting-pack checklist | Kit RECIPE-*.md, COURSE-SYSTEM.md, DECISIONS.md (Nov 9), shipped POSTING-PACK.md files |
| `research-protocol.md` | How the Brain researches broadly before slate/scripting decisions: own-channel performance → topic landscape (CRA calendar, product releases, audience questions, format trends) → cost/capacity → options + one recommendation; and the delegation line — what it decides itself vs presents to Muhammad | Muhammad's Nov 22 direction + his standing delegations (Oct 29 plan/detail, Nov 1 pedagogy, Nov 20 gaps-are-build-work correction) |
| `expertise-map.md` | Domain-by-domain expertise with the source of truth for each: T1, T2/practice, his four products, publishing practice, HeyGen economics, assembly/QA, analytics, his business context | His project files (paths given per domain), live sources named where truth is live |
| `feedback-log.md` | His corrections as permanent training signal, seeded with the seven promoted lessons (Loans audio fault, stale-ledger reconciliation, gaps-are-build-work, lean budgets, never-concede-publicly, voice-gate energy, cover-card rule) + seed history + open feedback awaiting his taps | Studio/Nexvar records Nov 2026, MEMORY.md |

## How a Brain run loads the pack

1. **Always loaded (every run):** `rules.md` (the checklist the run enforces) + the channel's `style_profile` from the database (the Brain's live memory — per-channel voice notes, glossary, disclaimer, end-card rules) + current memory (`~/MEMORY.md` — delegations and corrections there override anything stale in this pack).
2. **Loaded by task:** planning/slate work → `research-protocol.md` + `expertise-map.md` + Analytics output. Script review preparation → `voice-and-style.md` + the relevant section of `formats.md`. QA oversight → `rules.md` §E + `feedback-log.md` (recent lessons first).
3. **Specialists (Wave 2)** load the Brain pack subset for their seat (voice + rules + their format section) **plus** their own specialist pack (below) — the Brain pack is the shared inheritance; no specialist works from the Brain pack alone.

## How Muhammad's feedback folds back in

- Every Tap 1 / Tap 2 change request, rejection, and post-publish correction is appended to `brain/feedback-log.md` by the Brain run that receives it (dated, job id, what he said, what changes).
- A lesson that generalises is **promoted**: edited into `rules.md`, `voice-and-style.md`, or a specialist pack, and the log entry records the promotion. One-off preferences stay in the log (and in the channel's `style_profile` when channel-specific).
- `agent_runs` change-request rate per agent is the quality signal: a specialist whose drafts keep coming back gets its pack revised before it gets more work.
- Muhammad never has to "train" the system in a separate session — his normal taps ARE the training loop. The ~15-minute acceptance session and his pending taps (Loans Tap 2, Ep 1 Tap 1) are the first live calibration data.

## What remains to train — per specialist, Wave 2

The Brain pack is shared inheritance. Each specialist still needs its **own** pack before its first unsupervised draft:

- **Research & Facts:** source playbooks per fact type (which CRA page/T4127 table for which figure; product-fact staging procedure in Prairie Peak); excerpt/registry writing standard. *Gap: no written playbook exists yet — today this lives in Ren's session practice.*
- **Lesson:** the full course-map + lesson-package template (exists in `~/workspace/course-production/COURSE-SYSTEM.md` — needs conversion into an agent pack), deck-design constants, the worked-example tie-out method.
- **Shorts/Reels:** hook library from his posted Shorts with 48-h performance attached (needs Analytics data joined to hooks — not yet assembled); Story-cut sentence-marking practice from shipped packs.
- **Promo:** per-product claim banks (LedgerPro/Pay feature claims verified against the live apps; the Academy claim table exists and is reusable as the model), per-platform caption patterns from the Desk's posted history.
- **Quiz:** question-writing pack — distractor construction, the blind re-solve procedure, difficulty calibration from his posted quiz Shorts' performance.
- **Clone/Production:** the HeyGen session runbook (plan-session route, one-render-at-a-time, ledger write procedure, retired-asset list) — exists across KIT.md/PRODUCTION-LOCK.md; needs consolidation into one runbook.
- **Assembly:** the proven ffmpeg filter graph + frame/cover generation scripts (exist in the S1-X2 and Ep 7 build folders; needs extraction into a reusable pipeline script with the QA commands built in).
- **QA:** the defect taxonomy + verdict template (CLEAR / NOT CLEAR with defect list), built from the Loans fault and the Nexvar Tax battery practice.
- **Publishing:** playlist map, per-platform posting procedures, freshness-recheck checklist — largely exists as the Desk's Posting Standard + TRAINING-VIDEO-PUBLISHING.md; needs conversion to an agent pack.
- **Analytics:** the performance-note template + slate-recommendation format; needs a first back-catalogue pass (Ep 7 onward) to have baseline data.

## Known gaps in Muhammad's own material (Brain will need content or a decision)

1. **No hook/performance library exists** — Analytics has never been joined back to individual Shorts' hooks, so the Shorts agent's "what works" training starts thin and builds from Wave 4 data.
2. **No written Research & Facts playbook** — fact-sourcing practice is proven (every shipped pack has verified facts) but tacit; Wave 2 must write it down before the agent runs unsupervised.
3. **Channel style profiles beyond the main channels are unwritten** — the umbrella "Nexvar Lab" YouTube restructure (playlists: Learn / Product Training / Nexvar Lab Updates / Travel) is decided and being executed by the Desk, but per-playlist voice/format profiles (esp. Nexvar Lab Updates and Travel — the cruise/travel-log format is still awaiting his verdict on the Istanbul sample) don't exist yet. Travel content has no settled format pack at all.
4. **Quiz performance data is anecdotal** — "best-performing format family" is his and Ren's standing assessment; no per-quiz metrics file exists to calibrate difficulty and topic choice.
5. **Deen o Dunya promo material is thin** — the App promo lane was deferred in the Oct 28 scope; there are no shipped Deen promo scripts to distill voice/format from (product facts live in the Deen project files only).
