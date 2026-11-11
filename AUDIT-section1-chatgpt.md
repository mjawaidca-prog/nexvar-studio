# Audit — ChatGPT Section 1 UX Walkthrough (audited by Ren, Nov 9, 2026)

Source: ~/workspace/user/files/Nexvar-Studio-Section-1-UX-Walkthrough.md
Checked against: BLUEPRINT-FINAL.md (governs) + the Phase 1 build as verified Nov 9 (BUILD-REPORT.md).

## Verdict: ADOPT, with two corrections below. No invented facts, no architecture drift, stayed in its lane.

## Aligned (verified against blueprint/build)
- Two-tap model stated correctly; previews, downloads, change requests are NOT extra gates (blueprint item 5).
- "No link, no script review" gate preserved; blocked-job summary is not a bypass; no fact-approval task pushed to Muhammad (blueprint item 3; build disables Approve when facts are unlinked).
- Fact panel fields match the Fact Registry (fact, year, source URL, excerpt, retrieval date).
- Hash-bound behaviour: no silent approval of changed content; approval voids on change; consequence explained before the tap, result after; no extra confirm dialog.
- No invented progress percentages, queue positions, or finish times.
- Package approval requires captions + description; a missing required item blocks approval (blueprint item 6; build behaviour).
- Download ≠ published; no auto-upload; pack-and-post intact (Publishing Plan).
- Ledger discipline: measured vs estimate vs pending kept distinct; re-renders visible; a failed render is not shown as free.

## Corrections
1. **Open Question 1 (Caption Agent timing) is already decided by the blueprint** — the blueprint governs where sources disagree: the caption *function* is required in the MVP because a package cannot be approved without captions/descriptions; in Phase 1 Ren's workflow produces them (as Episode 7 shipped); the automating Caption *Agent* is Phase 3. No decision needed from Muhammad.
2. **§1.13's "UNVERIFIED" caution applies to ChatGPT's document, not to Muhammad's account.** The ledger figures seeded in the build were measured in his HeyGen account on Nov 5, 2026 (balance 663, renews Nov 29), and the rollover rule was checked against HeyGen's published FAQ on Nov 8. His balance is known.

## Fold into the build (go-live / Phase 1.x list)
- §1.2 display labels (Needs script review / Changes requested / Queued / Rendering / Preparing package / Needs package review / Package approved) as the user-facing status names.
- Return-to-the-same-job after sign-in (deep-link restore) when real auth is wired.
- Ledger "Balance unavailable" / "Credit measurement pending" states for when live balance wiring lands.
- §1.7 change summary shown alongside a revised script, with the original change request visible.

## Parked (genuinely Muhammad's, neither blocks anything)
- Review notifications: inbox-only for Phase 1 unless he asks for a channel.
- Sign-in preference (magic link vs password) — Supabase Auth either way; his preference can land at go-live.
