/**
 * safeNext — one shared guard for post-sign-in redirect targets.
 *
 * Both copies of the old check (`app/auth/callback/route.ts` and
 * `app/signin/page.tsx`) only rejected targets starting with `//`, so a
 * target like `/\evil.com` passed — and `new URL("/\\evil.com", base)`
 * resolves to `https://evil.com/`, an open redirect (Arena review,
 * Dec 7, 2026, commit 9834c21).
 *
 * The fix parses the target against the trusted base and requires the
 * result to stay on that origin. Anything else — protocol-relative hosts,
 * backslash tricks, absolute external URLs, `javascript:` — falls back.
 *
 * Pure function, no imports: covered by tests/safe-next/run.test.mjs.
 */

export function safeNext(
  raw: string | null,
  base: string,
  fallback = "/inbox",
): string {
  if (!raw) return fallback;
  let parsed: URL;
  try {
    parsed = new URL(raw, base);
  } catch {
    return fallback;
  }
  let baseOrigin: string;
  try {
    baseOrigin = new URL(base).origin;
  } catch {
    return fallback;
  }
  if (parsed.origin !== baseOrigin) return fallback;
  if (!parsed.pathname.startsWith("/")) return fallback;
  return parsed.pathname + parsed.search + parsed.hash;
}
