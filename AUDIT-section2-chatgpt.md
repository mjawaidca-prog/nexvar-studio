# Audit — ChatGPT Section 2 Phase 3 Feature Specs (audited by Ren, Nov 9, 2026)

Source: ~/workspace/user/files/Nexvar-Studio-Section-2-Phase-3-Feature-Specs.md
Checked against: BLUEPRINT-FINAL.md (governs), Publishing-Plan.md, adopted Section 1, and Ren's three audit rulings of Nov 9.

## Verdict: ADOPT in full. All three rulings carried exactly; no invented facts; no architecture drift.

## Ruling compliance (verified line by line)
- **Ruling 1 (Caption timing decided):** §2.1 + §2.3 state the function is Phase 1 (Ren's workflow), the agent is its Phase 3 automation, "timing is decided." C3.1/C3.2 preserve the gate (no SRT / no description → no package approval). §2.3 also disambiguates "captions" = subtitle SRT, not social copy — a real naming trap, handled correctly.
- **Ruling 2 (UNVERIFIED calibration):** source-recorded measurements accepted; S4.4 forbids displaying guessed per-second rates or credit savings; platform metadata limits parked as UNVERIFIED for Ren. No HeyGen claims anywhere.
- **Ruling 3 (render-once):** one render for Short + Reel + Story (S1.2, S4.3); caps measured on the ENTIRE export incl. cover and audio tail (S3.1/S3.2 — sharper than the ruling, adopted); sentence boundaries only, excess length resolved by shorter selection, never chop/re-render (S2.3, S3.3); Story flagged inside the Short and checked sentence-by-sentence (S2.2, S3.6); cover card is the first frame of every export incl. downloads, and must be readable uncropped (S3.4, S3.5); captions retimed per cut (S3.7).

## Extra value beyond the brief (adopted)
- S2.4 preserve-meaning: a cut that strips a qualification/exception/tax-year condition is held, not marked ready — matches Muhammad's tax-accuracy discipline.
- C2.4/C2.5 chapters derived from the FINISHED export and rebuilt after edits — the exact Episode 7 lesson (estimated chapters were wrong; pack had to be retimed).
- C2.6 real links only; placeholders surface as unresolved issues (the Lesson 5 placeholder scar).
- C2.8 the live-CRA packaging check for year-sensitive tax material; C1.4 no tax-software promotion; C1.5 unsupported claims flagged in review notes, never in copy.
- S1.3/S1.4 holds on missing/mismatched inputs; no synthesized replacement speech.

## Open questions — Ren's recommendations (Muhammad to confirm, Nov 9)
1. **Reel selection:** mirror the Short for v1 (same selection, platform-formatted). A distinct selection doubles his review burden for no proven gain; revisit with performance data. The Publishing Plan's 60–90s training trailer stays a separate artefact, as the spec notes.
2. **Cover timing:** ~1.5 s cover card, speech begins after it (matches the Episode 7 intro-card pattern); cover time counts inside the duration caps (S3.1/S3.2 already measure it that way).
3. **Chapters for shorts:** omit chapters for Short/Reel/Story in the content brief (marked N/A by the brief, not by the agent); chapters remain mandatory for long lessons.

## Implementation note for Phase 3 (not a spec defect)
Slate-style marketing shorts are produced short-first (the short render IS the source); S1's source/traceability model covers this — the "long render" wording should be read as "the approved source render" when Phase 3 is built.
