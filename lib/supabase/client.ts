import { createBrowserClient } from "@supabase/ssr";

/**
 * Browser Supabase client — used by client components (the sign-in page).
 *
 * Reads the public env vars at call time. Returns null when Supabase is not
 * configured (env vars absent) so callers can render the honest
 * unconfigured notice instead of crashing.
 */
export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

export function createSupabaseBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  return createBrowserClient(url, anonKey);
}
