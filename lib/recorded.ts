import type { CreditEntry, Job, JobInputAsset, ProductionMode } from "./types";

/**
 * Recorded-footage production mode — pure helpers (contract §4).
 *
 * This module is deliberately self-contained: it imports types only, and
 * nothing from the avatar-render pipeline. The recorded path (Muhammad's
 * recorded narration + screen footage in, finished exports out) shares no
 * code with the provider render path, so a failure or change on one side
 * can never leak into the other. The isolation is testable — see
 * tests/recorded-mode/run.test.mjs, which greps this file's imports.
 *
 * Everything here is a pure function of its arguments: no store, no I/O.
 * The deterministic render pipeline (pipeline/recorded/) implements the
 * same segment parse and caption split in its own tree; this module is
 * the app-side source both the UI and the caption-match check read.
 */

export const PRODUCTION_MODES: readonly ProductionMode[] = ["heygen", "recorded_footage"];

export const PRODUCTION_MODE_LABEL: Record<ProductionMode, string> = {
  heygen: "HeyGen",
  recorded_footage: "Recorded footage",
};

/**
 * Required input assets that are not fully registered yet — a required
 * asset counts as missing while it has no path or no recorded hash
 * (registration-level completeness, contract §4). A recorded-mode job
 * with anything in this list is not ready to render.
 */
export function missingRequiredAssets(job: Job): JobInputAsset[] {
  return job.inputAssets.filter(
    (a) => a.required && (a.path.trim() === "" || !a.sha256),
  );
}

/**
 * The zero-cost ledger entry for a recorded-mode run (contract §2):
 * creditsDelta 0, authMode "none" (no provider session involved),
 * productionMode "recorded_footage", balance unchanged. The entry's
 * existence is the zero-cost proof.
 */
export function buildRecordedLedgerEntry(args: {
  id: string;
  date: string;
  jobId: string;
  jobTitle: string;
  balanceBefore: number;
}): CreditEntry {
  return {
    id: args.id,
    date: args.date,
    label: `Recorded footage run — ${args.jobTitle} (0 credits, no provider)`,
    jobId: args.jobId,
    authMode: "none",
    productionMode: "recorded_footage",
    creditsDelta: 0,
    balanceAfter: args.balanceBefore,
  };
}

// ---------------------------------------------------------------------------
// Script segmentation — spoken lines per `S<n> · …` segment
// ---------------------------------------------------------------------------

const SEGMENT_HEADER = /^S(\d+)\s*·\s*(.+)$/;

/**
 * Spoken lines per segment of a script, in script order: headers and any
 * SHOT LIST section are excluded, blank lines dropped, each segment's
 * lines joined with single spaces. This is the single source the
 * pipeline's captions and the caption-match check share (contract §4).
 * Returns [] when the script has no segment structure.
 */
export function spokenTextBySegment(scriptText: string): { id: string; text: string }[] {
  const segments: { id: string; lines: string[] }[] = [];
  let current: { id: string; lines: string[] } | null = null;
  for (const rawLine of scriptText.split("\n")) {
    const line = rawLine.trim();
    if (/^SHOT LIST\b/i.test(line)) break;
    const m = SEGMENT_HEADER.exec(line);
    if (m) {
      current = { id: `S${m[1]}`, lines: [] };
      segments.push(current);
    } else if (current && line.length > 0) {
      current.lines.push(line);
    }
  }
  return segments.map((s) => ({ id: s.id, text: s.lines.join(" ") }));
}

// ---------------------------------------------------------------------------
// Captions — sentence/phrase split (house rule: cues ≤ ~82 chars) + SRT
// ---------------------------------------------------------------------------

/**
 * Split spoken text into sentences. A `.`/`!`/`?` ends a sentence only
 * when followed by whitespace and an opening character (capital, digit,
 * quote) or by the end of the text — so decimals like "$0.00" and
 * abbreviations mid-phrase never split.
 */
function splitSentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== "." && ch !== "!" && ch !== "?") continue;
    // Absorb a closing quote straight after the punctuation.
    let end = i + 1;
    if (end < text.length && (text[end] === '"' || text[end] === "”")) end += 1;
    const rest = text.slice(end);
    if (rest === "" || /^\s+[A-Z0-9"“]/.test(rest)) {
      out.push(text.slice(start, end).trim());
      start = end;
    }
  }
  const tail = text.slice(start).trim();
  if (tail) out.push(tail);
  return out.filter((s) => s.length > 0);
}

const CLAUSE_BREAKS = [", ", "; ", ": ", " — "];

/** Split one over-long unit at clause breaks, then at spaces. */
function splitLongUnit(unit: string, maxChars: number): string[] {
  const pieces: string[] = [];
  let rest = unit;
  while (rest.length > maxChars) {
    const window = rest.slice(0, maxChars + 1);
    let cut = -1;
    let breakLen = 0;
    for (const b of CLAUSE_BREAKS) {
      const idx = window.lastIndexOf(b);
      if (idx > cut) {
        cut = idx;
        breakLen = b.length;
      }
    }
    if (cut > 0) {
      pieces.push(rest.slice(0, cut + breakLen - 1).trim());
      rest = rest.slice(cut + breakLen).trim();
      continue;
    }
    const space = window.lastIndexOf(" ");
    if (space > 0) {
      pieces.push(rest.slice(0, space).trim());
      rest = rest.slice(space + 1).trim();
      continue;
    }
    // No break inside the window at all (a single >maxChars token):
    // hard-cut so the length rule still holds.
    pieces.push(rest.slice(0, maxChars));
    rest = rest.slice(maxChars).trim();
  }
  if (rest) pieces.push(rest);
  return pieces;
}

/**
 * Split spoken text into caption cues of at most `maxChars` characters
 * (house caption rule ≤ ~82): sentences are packed greedily, and a
 * sentence that alone exceeds the limit is split at clause breaks, then
 * spaces. Joining the cues with single spaces reproduces the input,
 * whitespace-normalised.
 */
export function splitCues(text: string, maxChars = 82): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  const cues: string[] = [];
  let current = "";
  const flush = () => {
    if (current) cues.push(current);
    current = "";
  };
  for (const sentence of splitSentences(normalized)) {
    const units = sentence.length > maxChars ? splitLongUnit(sentence, maxChars) : [sentence];
    for (const unit of units) {
      if (!current) {
        current = unit;
      } else if (current.length + 1 + unit.length <= maxChars) {
        current = `${current} ${unit}`;
      } else {
        flush();
        current = unit;
      }
    }
  }
  flush();
  return cues;
}

function srtTimestamp(totalSeconds: number): string {
  const totalMs = Math.max(0, Math.round(totalSeconds * 1000));
  const ms = totalMs % 1000;
  const totalS = Math.floor(totalMs / 1000);
  const s = totalS % 60;
  const totalM = Math.floor(totalS / 60);
  const m = totalM % 60;
  const h = Math.floor(totalM / 60);
  const p2 = (n: number) => String(n).padStart(2, "0");
  return `${p2(h)}:${p2(m)}:${p2(s)},${String(ms).padStart(3, "0")}`;
}

/** Render cues as an SRT document (numbered blocks, HH:MM:SS,mmm timing). */
export function buildSrt(cues: { startS: number; endS: number; text: string }[]): string {
  if (cues.length === 0) return "";
  const blocks = cues.map(
    (c, i) => `${i + 1}\n${srtTimestamp(c.startS)} --> ${srtTimestamp(c.endS)}\n${c.text}`,
  );
  return `${blocks.join("\n\n")}\n`;
}
