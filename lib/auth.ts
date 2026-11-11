import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "./supabase/server";

/**
 * Current-user helpers for server components and server actions.
 *
 * getCurrentUser() → the authenticated Supabase user, or null when there is
 * no session — and also null when Supabase is not configured in this
 * environment (local development mode; the sign-in page says so plainly).
 *
 * requireUser() → the user, or a redirect to /signin. In unconfigured mode
 * there is no session to require, so it returns null instead of redirecting
 * everyone into a sign-in that cannot work; pages that need a real identity
 * (e.g. recording who approved what) must treat a null user as "not
 * available in this environment", never as a signed-in person.
 */
export async function getCurrentUser(): Promise<User | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ?? null;
}

export async function requireUser(): Promise<User | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null; // unconfigured: middleware does not gate routes either
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/signin");
  return user;
}
