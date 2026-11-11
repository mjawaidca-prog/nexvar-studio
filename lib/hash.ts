/**
 * Content hashing for hash-bound approvals (Blueprint rule 5:
 * "Two taps, hash-bound — any post-approval change voids the approval").
 *
 * Canonical form — see docs/HASH-CANONICAL-FORM.md. This module and the
 * Postgres helper (migration 0002, replacing the `content_hash` in
 * supabase/migrations/0001_schema_v1.sql) MUST compute byte-identical
 * input strings and hash them as SHA-256 over UTF-8 bytes, lowercase hex.
 *
 *   script  stage: hash input is the script text itself, verbatim.
 *                  (Identical to the 0001 SQL script stage.)
 *   package stage: hash input is canonicalPackageString(pkg) — canonical
 *                  JSON over EXACTLY the 7 PackageInfo fields below.
 *                  (0001 hashed `package::text`, whose Postgres jsonb key
 *                  ordering and ": " separators the app cannot reproduce;
 *                  that is the parity bug this module fixes.)
 *
 * Extra keys a job's package JSONB may carry in the DB (posting metadata
 * such as postedUrl) are OUTSIDE the hashed payload by design: they are
 * ignored here and must be ignored by the SQL function too.
 *
 * Implementation note: node:crypto is used deliberately — this module runs
 * on the server (data layer / server actions). Hash values are digests of
 * public review content, not secrets.
 */

import { createHash } from "node:crypto";
import type { PackageInfo } from "./types";

/** Lowercase hex SHA-256 of the UTF-8 bytes of `input`. */
export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/**
 * The 7 hashed PackageInfo fields, sorted ascending bytewise.
 * All keys are ASCII, so bytewise order == code-unit order here:
 * captionsStatus < coverCard < creditBreakdown < creditCost
 *   < description < durationLabel < title.
 */
const PACKAGE_FIELDS = [
  "captionsStatus",
  "coverCard",
  "creditBreakdown",
  "creditCost",
  "description",
  "durationLabel",
  "title",
] as const;

type PackageField = (typeof PACKAGE_FIELDS)[number];

/**
 * Canonical JSON for a package: an object with exactly the 7 fields in
 * PACKAGE_FIELDS (in that sorted order), separators "," and ":" (no
 * spaces), strings JSON-escaped per JSON.stringify, numbers rendered as
 * JSON numbers. Key order of the input object is irrelevant; any other
 * keys on the input object are ignored.
 */
export function canonicalPackageString(pkg: PackageInfo): string {
  const record = pkg as unknown as Record<string, unknown>;
  const parts: string[] = [];
  for (const field of PACKAGE_FIELDS) {
    const value: unknown = record[field satisfies PackageField];
    const rendered = JSON.stringify(value);
    // PackageInfo guarantees every field is present; `null` keeps a
    // malformed runtime value deterministic instead of emitting the
    // literal text "undefined" (which is not valid JSON).
    parts.push(`${JSON.stringify(field)}:${rendered ?? "null"}`);
  }
  return `{${parts.join(",")}}`;
}

/** Script stage hash — sha256Hex(scriptText), matching the 0001 SQL. */
export function contentHashForScript(scriptText: string): string {
  return sha256Hex(scriptText);
}

/** Package stage hash — sha256Hex of the canonical package string. */
export function contentHashForPackage(pkg: PackageInfo): string {
  return sha256Hex(canonicalPackageString(pkg));
}

/**
 * Legacy export kept so existing call sites (lib/data.ts, lib/actions.ts,
 * lib/store.ts) keep compiling until they are rewired to the stage-aware
 * functions above. NOTE the behaviour change: this is now real SHA-256,
 * not the old FNV-1a demo hash, so hashes stored by the scaffold demo
 * (prefixed `fnv1a:`) will no longer match — by design; approvals recorded
 * against demo hashes are void under the new scheme.
 */
export function contentHash(input: string): string {
  return sha256Hex(input);
}
