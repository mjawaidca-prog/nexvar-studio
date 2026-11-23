# Brain Training Pack — Feedback Log

**What this is:** Muhammad's corrections and hard lessons, recorded as training signal. Every Tap 1 / Tap 2 change request, rejection, and post-publish correction gets appended here (dated, with the job id). A lesson that generalises is promoted into `rules.md` or a specialist pack — the promotion is noted on the entry. Newest lessons sit in §1; the seed history is §2. **Append, never rewrite history.**

**How to append (every Brain run that receives feedback):**
`### YYYY-MM-DD — <job id or "general"> — <one-line lesson>` followed by: what happened · what Muhammad said/decided · what changes from now on · promoted to (file/section) or "log only".

---

## 1. Standing lessons (promoted — these are already rules)

### 2026-11-21 — S1-X2 Loans episode — A render is not verified until its AUDIO is verified
- **What happened:** the first assembled cut passed frame-grab QA but had no audible sound after ~1 minute on real players: segments had been joined with stream-copy concat across mixed audio layouts (HeyGen avatar MP4s stereo; narration segments mono), so players muted the middle; a second attempt dropped the closing segment's audio entirely. Muhammad found it by watching: "the video is just initially for one minute is the sound is there the remaining video is just quiet no sound why".
- **Rule now:** one ffmpeg pass with the concat **filter** (decode all, resample 48 kHz, pad/trim each segment's audio to its exact length); before any package is called final — full silencedetect map (−45 dB, d=3, zero hits) AND volumedetect in a 10 s window inside EVERY segment (≈ −17 to −20 dB). Frames alone never verify a render.
- **Promoted to:** `rules.md` §E; design doc §2.8/§2.9; `~/AGENTS.md`.

### 2026-11-21 — Studio credit ledger — Measure balances; never trust a stale figure
- **What happened:** the Studio ledger showed 663 credits; HeyGen's actual balance was 571 before the Loans generation and 546 after. The ledger was reconciled to the account, not the other way round.
- **Rule now:** every credit figure is read off the HeyGen account after each render, one render at a time; estimates never enter the ledger.
- **Promoted to:** `rules.md` §B/§F.

### 2026-11-20 — Nexvar Tax (general working rule) — Missing inputs are gaps to build, not decisions to package
- **What happened:** Ren presented build-scope gaps to Muhammad as decisions for him. He corrected it: under his Oct 29 delegation, Ren controls plan and detail — a missing input is work to build, not a question to ask.
- **Rule now:** the Brain applies the same line inside Studio — an unsourced fact, a missing capture, an unbuilt step is a work item with an owner, written into `status_note`; only signature/BN, money, go/no-go, and genuine scope questions go to Muhammad.
- **Promoted to:** `research-protocol.md` Steps 0 and 5.

### 2026-11-19 — Ad planning (general) — Lead with the lean budget
- **What happened:** a proposed $125/day ad plan had to be cut by Muhammad to CA$10/day total (brand $5 + Math $5, two-week test). Affordability was checked after proposing, not before.
- **Rule now:** any Brain proposal touching spend checks affordability first and leads with the lean default; the number is stated up front, not discovered later.
- **Promoted to:** `rules.md` §F; `research-protocol.md` Step 3.

### 2026-11-18 — Public product replies — Never concede publicly
- **What happened:** Muhammad set the rule for public replies about his products: never admit a mistake or concede a shortcoming on a public platform; reply confidently, explaining the facts; make real improvements quietly.
- **Rule now:** applies to all viewer-facing copy the Brain approves — descriptions, pinned comments, replies drafted for posting. Genuine errors follow the correction policy (hold/correct through the approval path), not public apology language.
- **Promoted to:** `rules.md` §G.

### 2026-11-05 — Voice Gate A/B/C — Coach energy outranks vocal fidelity
- **What happened:** two clone builds from flat source audio were rejected; the "Fresh Nov 5" clone — built from an energetic, projected, smiling phone recording — passed. His delivery standard: energetic, professional, coach-like.
- **Rule now:** scripts are written for energy (brisk, projected, smile at the starts); when a render sounds flat, fix the source delivery or re-render the segment — never accept a dull take because the voice "matches".
- **Promoted to:** `voice-and-style.md` §6; `PRODUCTION-LOCK.md`.

### 2026-10-21 — Lesson 5 Short — Cover card is frame 1, always
- **What happened:** a slide-based Short opened on a blank navy slide (text fading in slowly), so the platform-picked cover looked empty.
- **Rule now:** every slide-based Short opens with the cover card (his photo + hook, big bold text, ≈1.5 s, inside the length cap). Standing rule, not a preference.
- **Promoted to:** `rules.md` §D; kit recipes; Posting Standard.

## 2. Seed history (context the Brain should know)

- **2026-11-09 — Shorts format decisions (DECISIONS.md):** Facebook Reel mirrors the Short's sentence selection; chapters are N/A on short formats; cover ≈1.5 s counts inside the cap. Freshness recheck >7 days between approval and posting. One protected weekly review window in season; quality checks never deferred.
- **2026-11-05 — Face rule:** every kit graphic uses his real photo; the AI-presenter frame from Google Vids was retired because its face differs from his picture. Photo avatar chosen over the video twin (teeth artifact accepted, mitigations in recipes; twin revisit parked, not cancelled).
- **2026-11-21 — Posting route for training videos:** Ren produces in Studio; the Social Media Desk posts (full episode to Product Training playlist + the 60–90 s Short). All other content still follows the ready-to-post-pack rule (Muhammad posts) unless he directs otherwise.
- **2026-11-21 — Only live-verified behaviour on screen:** the Loans S7 segment was held to the manual-entry path in narration until document reading was actually configured — an unconfigured feature is never narrated as working.
- **2026-11-22 — Stage 3 direction:** every agent properly trained; the Brain above all — very expert, broad-minded, broad research — because the Brain handles everything. This pack is the result.

## 3. Open feedback (awaiting Muhammad's taps — feedback lands when he acts)

- **S1-X2 Loans — Tap 2 pending** (package at `package_review` since Nov 21). His Tap 2 verdict and any change notes become this log's next entry and a Lesson/Assembly training signal.
- **Ep 1 Getting Started — Tap 1 pending** (script at `script_review`). His change requests will be the Lesson agent's first calibration data.
- **Marketing Slate 01 — go/no-go pending** (~60 credits, 10 shorts). His decision calibrates the Brain's slate economics (Step 3 of the research protocol).
