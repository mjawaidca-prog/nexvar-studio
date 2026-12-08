/**
 * Package evidence view model (ChatGPT design review, approved Dec 7,
 * 2026): the Tap 2 approver should see the checks beside the decision —
 * the QC report, the caption/alignment agreement, and the release
 * manifest — not just the 7 hashed PackageInfo fields.
 *
 * Everything here is a READ-ONLY projection of what the execution plane
 * already recorded in the package jsonb extras (the keys
 * lib/supabase-data.ts keeps out of PackageInfo — see
 * lib/release-manifest.ts) plus the release_manifests row bound to the
 * current hashes. Nothing is invented: a value that was not recorded is
 * presented as not recorded. Parsers are deliberately tolerant — extras
 * are written by the execution plane, whose report shapes vary — but a
 * field is only surfaced when it is present and well-formed.
 */

import { harvestReleaseFiles, type ReleaseFileEntry } from "./release-manifest";
import { parseRecordedPreview, type PreviewKind } from "./preview";
import type { PackageInfo } from "./types";

export type EvidenceState = "pass" | "fail" | "recorded" | "missing";

export interface EvidenceRow {
  label: string;
  detail: string;
  state: EvidenceState;
}

export interface StoredManifestInfo {
  manifestHash: string;
  fileCount: number;
}

export interface PackageEvidence {
  /**
   * Playable URL for the finished video — ONLY when the package extras
   * recorded one (an http(s) URL on the export entry or a videoUrl /
   * previewUrl extra). Recorded exports are usually file names on the
   * execution plane, not hosted URLs; then this stays null and the
   * review screen keeps its labelled placeholder.
   */
  videoUrl: string | null;
  /**
   * Storage path of the hosted preview copy (extras `preview` key,
   * migration 0010), or null when none was recorded. This is a PATH,
   * never a URL: lib/supabase-data.ts exchanges it for a short-lived
   * signed URL with the owner's session and overwrites videoUrl. On its
   * own (mock backend, or a failed signing) the player stays unloaded.
   */
  previewPath: string | null;
  /**
   * What the hosted preview is: "original" (the uploaded bytes are the
   * export itself) or "viewing_copy" (a compressed derivative — the UI
   * labels it, and the manifest still covers the real export). Null when
   * no preview is recorded or the playable URL came from a legacy
   * recorded http URL instead.
   */
  videoKind: PreviewKind | null;
  /** Name of the recorded video export (from its file hash entry). */
  videoName: string | null;
  /** Every finished file the execution plane hashed onto the package. */
  files: ReleaseFileEntry[];
  /** QC report / per-export QC rows, in the order recorded. */
  qcRows: EvidenceRow[];
  /** Caption alignment agreement (faster-whisper report), or its absence. */
  alignmentRow: EvidenceRow;
  manifest: {
    /** A release_manifests row bound to the CURRENT script+package hashes exists. */
    present: boolean;
    /** Files bound in the recorded manifest; when absent, the files that would be bound. */
    fileCount: number;
    manifestHash: string | null;
  };
}

type Rec = Record<string, unknown>;

function asRecord(v: unknown): Rec | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function httpUrl(v: unknown): string | null {
  const s = str(v);
  return /^https?:\/\//i.test(s) ? s : null;
}

function statusState(v: unknown): EvidenceState | null {
  if (v === true) return "pass";
  if (v === false) return "fail";
  const s = str(v).toLowerCase();
  if (["pass", "passed", "ok", "done", "success"].includes(s)) return "pass";
  if (["fail", "failed", "error"].includes(s)) return "fail";
  return null;
}

function countOf(v: unknown): number | null {
  if (Array.isArray(v)) return v.length;
  return num(v);
}

function exportEntries(extras: Rec | null): Rec[] {
  const list = extras?.["exports"];
  if (!Array.isArray(list)) return [];
  return list.filter((e): e is Rec => asRecord(e) !== null);
}

function qcRowFromReport(report: Rec): EvidenceRow {
  const name = str(report["name"]) || str(report["file"]);
  const state =
    statusState(report["status"]) ??
    statusState(report["verdict"]) ??
    statusState(report["result"]) ??
    statusState(report["pass"]);
  const metrics: string[] = [];
  const lufs = num(report["lufs"]) ?? num(report["integratedLufs"]);
  if (lufs !== null) metrics.push(`${lufs} LUFS`);
  const peak = num(report["truePeakDb"]) ?? num(report["truePeak"]);
  if (peak !== null) metrics.push(`true peak ${peak} dBTP`);
  const detail =
    metrics.length > 0
      ? metrics.join(" · ")
      : name
        ? `Report on file (${name}) — no summary values stored on the package`
        : "Report recorded on the package";
  return { label: "QC report", detail, state: state ?? "recorded" };
}

function buildQcRows(extras: Rec | null, files: ReleaseFileEntry[]): EvidenceRow[] {
  const rows: EvidenceRow[] = [];
  const report = extras ? asRecord(extras["qcReport"]) : null;
  if (report) rows.push(qcRowFromReport(report));

  for (const entry of exportEntries(extras)) {
    const qc = entry["qc"];
    if (qc === undefined || qc === null) continue;
    const name = str(entry["name"]) || str(entry["file"]) || "export";
    const qcRec = asRecord(qc);
    const state = statusState(qc) ?? (qcRec ? statusState(qcRec["status"]) ?? statusState(qcRec["pass"]) : null);
    const metrics: string[] = [];
    if (qcRec) {
      const lufs = num(qcRec["lufs"]) ?? num(qcRec["integratedLufs"]);
      if (lufs !== null) metrics.push(`${lufs} LUFS`);
      const peak = num(qcRec["truePeakDb"]) ?? num(qcRec["truePeak"]);
      if (peak !== null) metrics.push(`true peak ${peak} dBTP`);
    }
    rows.push({
      label: `Export QC — ${name}`,
      detail: metrics.length > 0 ? metrics.join(" · ") : state ? `QC ${state}` : "QC recorded on the export",
      state: state ?? "recorded",
    });
  }

  if (rows.length === 0) {
    const qcFile = files.find((f) => f.role === "qc_report");
    if (qcFile) {
      rows.push({
        label: "QC report",
        detail: `${qcFile.name} recorded on the package — no summary values stored`,
        state: "recorded",
      });
    }
  }
  if (rows.length === 0) {
    rows.push({
      label: "QC evidence",
      detail: "No QC report or per-export QC recorded on this package",
      state: "missing",
    });
  }
  return rows;
}

function buildAlignmentRow(extras: Rec | null, files: ReleaseFileEntry[]): EvidenceRow {
  const report = extras ? asRecord(extras["alignmentReport"]) : null;
  const fileEntry = files.find((f) => f.role === "alignment_report");
  if (!report && !fileEntry) {
    return {
      label: "Caption alignment agreement",
      detail: "No alignment report recorded on this package",
      state: "missing",
    };
  }
  const name = (report && (str(report["name"]) || str(report["file"]))) || fileEntry?.name || "";
  if (!report) {
    return {
      label: "Caption alignment agreement",
      detail: `${name} recorded — its summary is not stored on the package`,
      state: "recorded",
    };
  }
  const rate = num(report["wordMatchRate"]);
  const found = countOf(report["sentencesFound"]);
  const missing = countOf(report["sentencesMissing"]);
  const total =
    found !== null && missing !== null
      ? found + missing
      : (num(report["sentencesTotal"]) ?? num(report["totalSentences"]));
  const parts: string[] = [];
  if (rate !== null) parts.push(`${(rate * 100).toFixed(1)}% word match`);
  if (found !== null && total !== null) parts.push(`${found} of ${total} sentences found`);
  else if (found !== null) parts.push(`${found} sentences found`);
  if (parts.length === 0) {
    return {
      label: "Caption alignment agreement",
      detail: name
        ? `${name} recorded — its summary is not stored on the package`
        : "Alignment report recorded — its summary is not stored on the package",
      state: "recorded",
    };
  }
  return {
    label: "Caption alignment agreement",
    detail: parts.join(" · "),
    state: missing !== null && missing > 0 ? "fail" : "recorded",
  };
}

export function buildPackageEvidence(
  pkg: PackageInfo,
  packageExtras: unknown,
  storedManifest: StoredManifestInfo | null,
): PackageEvidence {
  void pkg; // evidence lives in the extras; PackageInfo is the hashed 7 fields only
  const extras = asRecord(packageExtras);
  const files = harvestReleaseFiles(packageExtras);

  const videoFile = files.find((f) => f.role === "video") ?? null;
  let videoUrl = extras ? (httpUrl(extras["videoUrl"]) ?? httpUrl(extras["previewUrl"])) : null;
  if (!videoUrl && videoFile) {
    // Only the video export's own entry may supply the playable URL —
    // a URL recorded on a caption or report export is not the video.
    const entry = exportEntries(extras).find(
      (e) => (str(e["name"]) || str(e["file"])) === videoFile.name,
    );
    if (entry) videoUrl = httpUrl(entry["url"]) ?? httpUrl(entry["publicUrl"]) ?? httpUrl(entry["href"]);
  }

  // Hosted preview (migration 0010): the extras record a storage PATH,
  // which is deliberately NOT a playable URL — videoUrl stays whatever
  // the legacy rules above produced, and the data layer replaces it with
  // a freshly signed URL when it can mint one for the owner's session.
  const preview = parseRecordedPreview(packageExtras);

  return {
    videoUrl,
    previewPath: preview?.path ?? null,
    videoKind: preview?.kind ?? null,
    videoName: videoFile?.name ?? null,
    files,
    qcRows: buildQcRows(extras, files),
    alignmentRow: buildAlignmentRow(extras, files),
    manifest: {
      present: storedManifest !== null,
      fileCount: storedManifest?.fileCount ?? files.length,
      manifestHash: storedManifest?.manifestHash ?? null,
    },
  };
}
