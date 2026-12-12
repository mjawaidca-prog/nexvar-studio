/**
 * Package preview hosting (migration 0010, Dec 7, 2026).
 *
 * A package's finished exports live on the execution plane; the package
 * jsonb records them as file names + SHA-256 hashes. To give Tap 2 a real
 * player, the execution plane (scripts/package-preview.mjs) uploads the
 * finished video — or a compressed 720p viewing copy of it — to the
 * PRIVATE `package-previews` Storage bucket and records the object PATH
 * in the package extras under the `preview` key:
 *
 *   preview: {
 *     bucket: "package-previews",
 *     path: "<job slug>/<preview hash>.mp4",
 *     kind: "original" | "viewing_copy",
 *     sha256: "<sha256 of the UPLOADED file>",
 *     bytes: <size of the uploaded file>,
 *     contentType: "video/mp4",
 *     exportName: "<exports[].name the preview belongs to>",
 *     exportFile: "<exports[].file>",
 *     exportSha256: "<sha256 of the real export>",
 *     recordedAt: "<ISO timestamp>",
 *   }
 *
 * kind "original" means the uploaded bytes ARE the export (sha256 equals
 * exportSha256 — the same file the release manifest covers). kind
 * "viewing_copy" means a compressed derivative was uploaded (its sha256
 * differs) and the UI must label it as a viewing copy; the manifest
 * continues to cover the real export.
 *
 * Hash safety: `preview` is an extras key. The canonical package hash
 * (lib/hash.ts / SQL canonical_package_string) reads exactly the 7
 * PackageInfo fields, and harvestReleaseFiles never reads `preview` —
 * recording or replacing a preview cannot move a hash, void an approval,
 * or change a manifest. The node suite (tests/package-preview) and the
 * SQL assertions (tests/package-preview/assert-in-postgres.sql) prove it.
 *
 * Only the PATH is ever recorded — never a signed URL (they expire). The
 * package page server exchanges path → signed URL at render time with the
 * owner's authenticated session (lib/supabase-data.ts), so an anonymous
 * or non-owner session can never obtain a playable URL.
 */

export const PREVIEW_BUCKET = "package-previews";

/** Signed URLs are minted per page render; one hour is ample for a review. */
export const PREVIEW_SIGNED_URL_TTL_S = 3600;

/** Per-object cap — mirrors the bucket's file_size_limit (Free-plan ceiling). */
export const PREVIEW_MAX_BYTES = 50 * 1024 * 1024;

export type PreviewKind = "original" | "viewing_copy";

export interface RecordedPreview {
  bucket: string;
  path: string;
  kind: PreviewKind;
  /** SHA-256 of the uploaded object (== exportSha256 when kind is "original"). */
  sha256: string;
  bytes: number | null;
  exportName: string;
  exportFile: string;
  /** SHA-256 of the real finished export this preview belongs to. */
  exportSha256: string;
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/**
 * A storage object path is safe to sign only if it is a plain relative
 * path inside the bucket: no leading slash, no backslashes, no empty or
 * dot segments, no traversal. The writer (scripts/package-preview.mjs)
 * produces "<slug>/<preview hash>.mp4", but extras are execution-plane
 * data — parse defensively, never trust.
 */
export function isSafePreviewPath(path: unknown): path is string {
  if (typeof path !== "string" || path.length === 0 || path.length > 512) return false;
  if (path.startsWith("/") || path.includes("\\") || path.includes("\0")) return false;
  const segments = path.split("/");
  if (segments.length < 2) return false;
  return segments.every((s) => s.length > 0 && s !== "." && s !== "..");
}

/**
 * Parse the recorded preview out of a package's raw jsonb extras.
 * Returns null when nothing usable is recorded — the review screen then
 * keeps its honest placeholder. A record naming any bucket other than
 * PREVIEW_BUCKET is refused outright: the app signs URLs for its own
 * preview bucket only.
 */
export function parseRecordedPreview(packageExtras: unknown): RecordedPreview | null {
  const extras = asRecord(packageExtras);
  const rec = extras ? asRecord(extras["preview"]) : null;
  if (!rec) return null;

  const bucket = str(rec["bucket"]);
  if (bucket !== PREVIEW_BUCKET) return null;

  const path = rec["path"];
  if (!isSafePreviewPath(path)) return null;

  const kind = rec["kind"];
  if (kind !== "original" && kind !== "viewing_copy") return null;

  const sha256 = str(rec["sha256"]);
  const exportSha256 = str(rec["exportSha256"]);
  if (!SHA256_HEX.test(sha256) || !SHA256_HEX.test(exportSha256)) return null;
  // An "original" whose hash is not the export's hash is a contradiction
  // — refuse the record rather than mislabel a derivative as the export.
  if (kind === "original" && sha256 !== exportSha256) return null;

  // Batch handoffs must still match the recorded export and the exact stored
  // object's digest. Preserve the parser for older filename-based previews.
  if (extras?.["renderSubmission"]) {
    const exports = extras["exports"];
    const file = str(rec["exportFile"]);
    const name = str(rec["exportName"]);
    if (!path.endsWith(`/${sha256}.mp4`) || !Array.isArray(exports) ||
        !exports.some((item) => {
          const entry = asRecord(item);
          return entry?.["name"] === name && entry?.["file"] === file && entry?.["sha256"] === exportSha256;
        })) return null;
  }

  const bytes = rec["bytes"];
  return {
    bucket,
    path,
    kind,
    sha256,
    bytes: typeof bytes === "number" && Number.isFinite(bytes) && bytes >= 0 ? bytes : null,
    exportName: str(rec["exportName"]),
    exportFile: str(rec["exportFile"]),
    exportSha256,
  };
}

/** The storage object path the upload step writes: "<slug>/<file name>". */
export function previewObjectPath(jobSlug: string, fileName: string): string {
  return `${jobSlug}/${fileName}`;
}

/**
 * Exchange a recorded preview for a playable signed URL. The signer is
 * injected so this decision — sign only when a preview is recorded, with
 * the bucket's own TTL, and NEVER surface a failure as a URL — is
 * unit-testable without a Supabase session; lib/supabase-data.ts passes
 * the owner's session client. Any failure resolves to null and the
 * review screen keeps its honest placeholder.
 */
export async function resolvePreviewSignedUrl(
  preview: RecordedPreview | null,
  sign: (bucket: string, path: string, ttlSeconds: number) => Promise<string | null>,
): Promise<string | null> {
  if (!preview) return null;
  try {
    return await sign(preview.bucket, preview.path, PREVIEW_SIGNED_URL_TTL_S);
  } catch {
    return null;
  }
}

/** File name for a compressed viewing copy derived from an export file. */
export function viewingCopyFileName(exportFile: string): string {
  const stem = exportFile.replace(/\.[^.]+$/, "");
  return `${stem}-720p.mp4`;
}

// ---------------------------------------------------------------------------
// Upload decision (used by scripts/package-preview.mjs; pure + unit-tested)
// ---------------------------------------------------------------------------

/** The ffprobe facts the as-is decision needs (subset of ffprobe -show_format/-show_streams). */
export interface PreviewProbe {
  /** ffprobe format_name, e.g. "mov,mp4,m4a,3gp,3g2,mj2". */
  formatName: string;
  /** Codec of the first video stream, e.g. "h264". */
  videoCodec: string;
  /** Codec of the first audio stream, or null when the file has none. */
  audioCodec: string | null;
  sizeBytes: number;
}

/**
 * A file may be uploaded AS the original only when a browser can play it
 * natively and it fits the bucket: an MP4-family container, H.264 video,
 * AAC (or no) audio, within the per-object cap. Anything else gets a
 * compressed 720p H.264/AAC viewing copy instead — the original stays on
 * the execution plane and in the release manifest.
 */
export function isWebPlayableOriginal(probe: PreviewProbe): boolean {
  const formats = probe.formatName.split(",").map((s) => s.trim());
  if (!formats.includes("mp4")) return false;
  if (probe.videoCodec !== "h264") return false;
  if (probe.audioCodec !== null && probe.audioCodec !== "aac") return false;
  if (!(probe.sizeBytes > 0) || probe.sizeBytes > PREVIEW_MAX_BYTES) return false;
  return true;
}

export function decidePreviewKind(probe: PreviewProbe): PreviewKind {
  return isWebPlayableOriginal(probe) ? "original" : "viewing_copy";
}
