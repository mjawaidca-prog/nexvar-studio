import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/safe-next";

/**
 * Magic-link callback. Supabase redirects here with a one-time `code`;
 * we exchange it for a session (cookies are set by the server client),
 * then send the user to `next` — the page they originally opened —
 * defaulting to /inbox.
 *
 * On any failure the user lands back on /signin with ?error=link, where
 * the page shows a plain "that link did not work" message. No success is
 * ever claimed before the session actually exists.
 *
 * Redirect targets are guarded by lib/safe-next (same-origin only — see
 * that file for the /\evil.com case it closes).
 */

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;

  // Redirect base: configured site URL wins, request origin is the fallback.
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? request.nextUrl.origin;

  const code = searchParams.get("code");
  const next = safeNext(searchParams.get("next"), base);

  const supabase = await createSupabaseServerClient();

  if (!supabase || !code) {
    return NextResponse.redirect(new URL("/signin?error=link", base));
  }

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return NextResponse.redirect(new URL("/signin?error=link", base));
  }

  return NextResponse.redirect(new URL(next, base));
}
