/**
 * Release manifests (Arena review, Dec 7, 2026 — migration 0008).
 *
 * The Tap 2 content hash covers exactly the 7 PackageInfo metadata fields
 * (docs/HASH-CANONICAL-FORM.md). That is the right hash for display/void
 * semantics — it is what Muhammad sees on the review screen — but it does
 * NOT cover the finished files themselves: a video or caption file could
 * change without moving any of the 7 fields.
 *
 * A release manifest closes that gap. It is a versioned, immutable record
 * (table release_manifests; UPDATE/DELETE are refused by a trigger for
 * every role) containing the full SHA-256 of each finished file — video
 * exports, caption files, cover, QC / alignment reports — bound to the
 * script hash and package hash current at creation. record_decision()
 * refuses a package approval unless a manifest bound to the CURRENT
 * hashes exists, so Tap 2 stands behind the files, not just the fields.
 *
 * Posting metadata (live URLs, platform ids) is deliberately NOT part of
 * the manifest: it is written after approval and must never void it.
 *
 * Canonical form: JSON.stringify of an object built in sorted key order
 * (files, jobSlug, packageHash, scriptHash, version), files sorted by
 * (role, name, sha256); SHA-256 over UTF-8, lowercase hex — the same
 * conventions as lib/hash.ts. `createdAt` is a database column, never
 * part of the hashed payload, so the hash is reproducible from content.
 */

import { contentHashForPackage, contentHashForScript, sha256Hex } from "./hash";
import type { Job, PackageInfo } from "./types";

export const MANIFEST_VERSION = 1;

export type ReleaseFileRole =
  | "video"
  | "captions"
  | "cover"
  | "qc_report"
  | "alignment_report"
  | "export";

export interface ReleaseFileEntry {
  role: ReleaseFileRole;
  /** File name or export name as recorded on the package. */
  name: string;
  /** Full SHA-256 of the file, lowercase hex. */
  sha256: string;
}

export interface ReleaseManifest {
  version: number;
  jobSlug: string;
  scriptHash: string;
  packageHash: string;
  files: ReleaseFileEntry[];
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

function classifyExport(name: string): ReleaseFileRole {
  const n = name.toLowerCase();
  if (n.includes("caption") || /\.(srt|vtt|ass)$/.test(n)) return "captions";
  if (n.includes("align")) return "alignment_report";
  if (n.includes("qc") || n.includes("quality")) return "qc_report";
  if (n.includes("cover") || n.includes("thumbnail")) return "cover";
  if (/\.(mp4|mov|webm)$/.test(n)) return "video";
  return "export";
}

function pushEntry(files: ReleaseFileEntry[], role: ReleaseFileRole, name: string, sha256: unknown) {
  if (typeof sha256 !== "string" || !SHA256_HEX.test(sha256)) return;
  if (!files.some((f) => f.role === role && f.name === name && f.sha256 === sha256)) {
    files.push({ role, name, sha256 });
  }
}

/**
 * Harvest file hashes from a package's raw jsonb extras (the keys
 * lib/supabase-data.ts deliberately keeps OUT of PackageInfo). The
 * recorded-footage pipeline records `exports: [{ name, file, sha256, … }]`
 * (docs/RECORDED-MODE-CONTRACT.md); qc/alignment reports may ride as
 * `qcReport` / `alignmentReport` objects with a sha256. Anything that is
 * not a well-formed sha256 hex string is ignored — a manifest must never
 * invent or mangle a hash.
 */
export function harvestReleaseFiles(packageExtras: unknown): ReleaseFileEntry[] {
  const files: ReleaseFileEntry[] = [];
  if (!packageExtras || typeof packageExtras !== "object") return files;
  const extras = packageExtras as Record<string, unknown>;

  const exportsList = extras["exports"];
  if (Array.isArray(exportsList)) {
    for (const item of exportsList) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      const name =
        (typeof entry["name"] === "string" && entry["name"]) ||
        (typeof entry["file"] === "string" && entry["file"]) ||
        "";
      if (!name) continue;
      pushEntry(files, classifyExport(name), name, entry["sha256"]);
    }
  }

  for (const [key, role] of [
    ["qcReport", "qc_report"],
    ["alignmentReport", "alignment_report"],
    ["coverFile", "cover"],
  ] as const) {
    const report = extras[key];
    if (report && typeof report === "object") {
      const r = report as Record<string, unknown>;
      const name = typeof r["name"] === "string" ? r["name"] : typeof r["file"] === "string" ? r["file"] : key;
      pushEntry(files, role, name, r["sha256"]);
    }
  }

  return sortReleaseFiles(files);
}

export function sortReleaseFiles(files: ReleaseFileEntry[]): ReleaseFileEntry[] {
  return [...files].sort((a, b) =>
    a.role !== b.role
      ? a.role < b.role
        ? -1
        : 1
      : a.name !== b.name
        ? a.name < b.name
          ? -1
          : 1
        : a.sha256 < b.sha256
          ? -1
          : a.sha256 > b.sha256
            ? 1
            : 0,
  );
}

/** Build the manifest binding a job's current script + package to its files. */
export function buildReleaseManifest(
  job: Pick<Job, "id" | "scriptText">,
  pkg: PackageInfo,
  packageExtras: unknown,
): ReleaseManifest {
  return {
    version: MANIFEST_VERSION,
    jobSlug: job.id,
    scriptHash: contentHashForScript(job.scriptText),
    packageHash: contentHashForPackage(pkg),
    files: harvestReleaseFiles(packageExtras),
  };
}

/** Canonical string form — the exact bytes manifestHash commits to. */
export function canonicalManifestString(manifest: ReleaseManifest): string {
  const files = sortReleaseFiles(manifest.files).map((f) => ({
    name: f.name,
    role: f.role,
    sha256: f.sha256,
  }));
  return JSON.stringify({
    files,
    jobSlug: manifest.jobSlug,
    packageHash: manifest.packageHash,
    scriptHash: manifest.scriptHash,
    version: manifest.version,
  });
}

export function manifestHash(manifest: ReleaseManifest): string {
  return sha256Hex(canonicalManifestString(manifest));
}
