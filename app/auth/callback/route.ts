import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Magic-link callback. Supabase redirects here with a one-time `code`;
 * we exchange it for a session (cookies are set by the server client),
 * then send the user to `next` — the page they originally opened —
 * defaulting to /inbox.
 *
 * On any failure the user lands back on /signin with ?error=link, where
 * the page shows a plain "that link did not work" message. No success is
 * ever claimed before the session actually exists.
 */

// Only allow same-origin relative paths as redirect targets.
function safeNext(raw: string | null): string {
  if (raw && raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return "/inbox";
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNext(searchParams.get("next"));

  // Redirect base: configured site URL wins, request origin is the fallback.
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? request.nextUrl.origin;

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
