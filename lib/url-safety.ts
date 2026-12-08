/**
 * Reference-URL safety (Research Desk, brief §3.2 / §5).
 *
 * The Research Desk stores reference URLs and — in a future adapter — may
 * fetch them. Every URL entering the system passes this validator first:
 *
 * - http: and https: only;
 * - no embedded credentials;
 * - the host must not be an IP literal in a private / loopback /
 *   link-local / reserved range (v4 or v6), nor a well-known internal
 *   hostname (localhost, *.local, *.internal, *.lan, *.home.arpa);
 * - length-capped.
 *
 * The MVP performs NO server-side fetch of reference URLs (a link alone is
 * metadata, never a transcript), so there is no live SSRF surface today;
 * this validator is the gate any future fetch adapter must reuse — DNS
 * revalidation belongs to that adapter, not to intake.
 */

export type UrlSafetyResult =
  | { ok: true; url: string; platform: string }
  | { ok: false; error: string };

const MAX_URL_LENGTH = 2048;

const BLOCKED_HOST_SUFFIXES = [".local", ".internal", ".lan", ".home.arpa", ".localhost"];
const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal"]);

function ipv4Blocked(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p))) return false;
  const [a, b] = parts.map(Number);
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // loopback
  if (a === 0) return true; // "this" network
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 169 && b === 254) return true; // link-local
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a >= 224) return true; // multicast + reserved
  return false;
}

function ipv6Blocked(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "::1" || h === "::") return true;
  if (h.startsWith("fe8") || h.startsWith("fe9") || h.startsWith("fea") || h.startsWith("feb")) return true; // fe80::/10 link-local
  if (h.startsWith("fc") || h.startsWith("fd")) return true; // fc00::/7 unique local
  if (h.startsWith("::ffff:")) {
    // IPv4-mapped — judge the embedded v4 address. Node's URL parser
    // serialises the mapped form in HEX ("::ffff:7f00:1" for 127.0.0.1),
    // so handle both the dotted and the two-group hex spellings.
    const rest = h.slice("::ffff:".length);
    if (rest.includes(".")) return ipv4Blocked(rest);
    const groups = rest.split(":");
    if (groups.length === 2) {
      const hi = parseInt(groups[0], 16);
      const lo = parseInt(groups[1], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        return ipv4Blocked(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
      }
    }
    return true; // unparseable mapped form — refuse rather than guess
  }
  return false;
}

/** Platform label derived from the host — display metadata only. */
export function platformForHost(hostname: string): string {
  const h = hostname.toLowerCase().replace(/^www\./, "");
  if (h === "youtube.com" || h === "youtu.be" || h.endsWith(".youtube.com")) return "youtube";
  if (h === "instagram.com" || h.endsWith(".instagram.com")) return "instagram";
  if (h === "facebook.com" || h.endsWith(".facebook.com") || h === "fb.watch") return "facebook";
  if (h === "tiktok.com" || h.endsWith(".tiktok.com")) return "tiktok";
  if (h === "linkedin.com" || h.endsWith(".linkedin.com")) return "linkedin";
  if (h === "x.com" || h === "twitter.com") return "x";
  if (h === "vimeo.com") return "vimeo";
  return "web";
}

export function validateReferenceUrl(raw: string): UrlSafetyResult {
  const input = (raw ?? "").trim();
  if (!input) return { ok: false, error: "A reference URL is required." };
  if (input.length > MAX_URL_LENGTH) {
    return { ok: false, error: `URL is too long (max ${MAX_URL_LENGTH} characters).` };
  }
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return { ok: false, error: "That does not parse as a URL." };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "Only http(s) URLs are accepted." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "URLs with embedded credentials are not accepted." };
  }
  // Strip one trailing dot ("localhost." is still localhost to a resolver).
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return { ok: false, error: "The URL has no host." };
  if (BLOCKED_HOSTS.has(host) || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) {
    return { ok: false, error: "That host is an internal address and cannot be a reference." };
  }
  if (host.includes(":") || host.startsWith("[")) {
    if (ipv6Blocked(host.replace(/^\[|\]$/g, ""))) {
      return { ok: false, error: "That IPv6 address is private, loopback or link-local." };
    }
  } else if (ipv4Blocked(host)) {
    return { ok: false, error: "That IP address is private, loopback or link-local." };
  }
  // Canonical form: parsed.href normalises case, default ports and dot
  // segments — what we store is what was validated.
  return { ok: true, url: parsed.href, platform: platformForHost(host) };
}
