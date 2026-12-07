import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Session refresh + route protection.
 *
 * - Refreshes the Supabase session on every matched request (the standard
 *   @supabase/ssr middleware pattern: getUser() revalidates the token and
 *   any rotated cookies are written onto the response).
 * - Unauthenticated requests for the workspace routes (/inbox, /jobs/*,
 *   /ledger, /research, /prompts, /agents, /pipeline, /assets and the
 *   Overview at /) are redirected to /signin?next=<path>, so the
 *   magic-link callback can return the user to the exact page (e.g. the
 *   job) they originally opened.
 * - /signin and /auth/* are never protected.
 * - GRACEFUL UNCONFIGURED MODE: when the Supabase env vars are absent,
 *   middleware is a pass-through — no crash, no lockout. The /signin page
 *   shows the configuration notice in that mode. Fail-closed for a
 *   misconfigured deploy does NOT live here: the Edge bundle cannot
 *   reliably read non-public env vars (verified Dec 7, 2026 — a
 *   `process.env.STUDIO_DATA_BACKEND` check in this file is compiled
 *   away in the Next 16 Turbopack Edge bundle), so the guarantee is
 *   enforced in the data layer instead — getSupabaseBackend() throws
 *   when STUDIO_DATA_BACKEND=supabase but the keys are missing, and
 *   every data read then fails hard rather than serving mock data.
 */

const PROTECTED_PREFIXES = [
  "/inbox",
  "/jobs",
  "/ledger",
  "/research",
  "/prompts",
  "/agents",
  "/pipeline",
  "/assets",
];

function isProtectedPath(pathname: string): boolean {
  if (pathname === "/") return true; // Overview is a workspace page now.
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Unconfigured: pass everything through untouched.
  if (!url || !anonKey) {
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  // IMPORTANT: getUser() (not getSession()) — it revalidates the token with
  // the Supabase auth server, so the check below can be trusted.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname, search } = request.nextUrl;

  if (!user && isProtectedPath(pathname)) {
    const signInUrl = request.nextUrl.clone();
    signInUrl.pathname = "/signin";
    signInUrl.search = "";
    signInUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(signInUrl);
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Run on all routes except Next internals and static assets, so the
     * session is refreshed everywhere. /signin and /auth/* are matched too
     * (refresh only — never redirected).
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
