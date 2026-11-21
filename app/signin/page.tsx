"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";

/**
 * Sign in — Supabase Auth.
 *
 * Standard Nexvar login (Muhammad's decision, Nov 21, 2026): email +
 * password is the primary method, with a show-password eye toggle and a
 * Forgot password flow (reset link → /auth/callback → /set-password).
 * The email magic link remains available as the secondary method.
 *
 * NEXT_PUBLIC_STUDIO_AUTH_METHOD=magic_link rolls the page back to the
 * old link-first layout — config only, no code change.
 *
 * Unconfigured mode: when the Supabase env vars are absent, this page says
 * so plainly and links through to /inbox for local development. It never
 * pretends anyone has been authenticated.
 */

const AUTH_METHOD = process.env.NEXT_PUBLIC_STUDIO_AUTH_METHOD ?? "password";
const CONFIGURED = isSupabaseConfigured();

// Only allow same-origin relative paths as post-sign-in targets.
function safeNext(raw: string | null): string {
  if (raw && raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return "/inbox";
}

type View = "password" | "magic" | "forgot";

type Status =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent"; email: string; what: "link" | "reset" }
  | { kind: "error"; message: string };

export default function SignInPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [next, setNext] = useState("/inbox");
  const [linkError, setLinkError] = useState(false);
  const [view, setView] = useState<View>(AUTH_METHOD === "password" ? "password" : "magic");
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  // Read ?next= and ?error= after mount (avoids a Suspense boundary for
  // useSearchParams in this static page).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNext(safeNext(params.get("next")));
    if (params.get("error")) setLinkError(true);
  }, []);

  function switchView(v: View) {
    setView(v);
    setStatus({ kind: "idle" });
  }

  async function sendMagicLink(e: React.FormEvent) {
    e.preventDefault();
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setStatus({ kind: "sending" });
    const site = process.env.NEXT_PUBLIC_SITE_URL ?? window.location.origin;
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: `${site}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    });
    if (error) {
      setStatus({
        kind: "error",
        message: "The sign-in link could not be sent. Check the email address and try again.",
      });
      return;
    }
    setStatus({ kind: "sent", email, what: "link" });
  }

  async function signInWithPassword(e: React.FormEvent) {
    e.preventDefault();
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setStatus({ kind: "sending" });
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setStatus({
        kind: "error",
        message: "Sign-in failed. Check the email and password and try again.",
      });
      return;
    }
    router.push(next);
  }

  async function sendPasswordReset(e: React.FormEvent) {
    e.preventDefault();
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setStatus({ kind: "sending" });
    const site = process.env.NEXT_PUBLIC_SITE_URL ?? window.location.origin;
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${site}/auth/callback?next=${encodeURIComponent("/set-password")}`,
    });
    if (error) {
      setStatus({
        kind: "error",
        message: "The reset link could not be sent. Check the email address and try again.",
      });
      return;
    }
    setStatus({ kind: "sent", email, what: "reset" });
  }

  const emailField = (
    <>
      <label htmlFor="email">Email</label>
      <input
        id="email"
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        required
        autoComplete="email"
      />
    </>
  );

  return (
    <>
      <h1>Sign in</h1>
      <p className="sub">Nexvar Studio — control plane for video production.</p>
      <div className="card" style={{ maxWidth: 440 }}>
        {!CONFIGURED ? (
          <>
            <p>
              <span className="badge warn">Not configured</span>
            </p>
            <p className="meta">
              Supabase is not configured in this environment — local development
              mode. No sign-in is required here, and nothing on this page
              authenticates anyone.
            </p>
            <p>
              <Link className="btn" href="/inbox">
                Continue to the Production Inbox
              </Link>
            </p>
          </>
        ) : status.kind === "sent" ? (
          <>
            <p>
              <span className="badge ok">{status.what === "reset" ? "Reset link sent" : "Link sent"}</span>
            </p>
            <p>
              Check your email — a {status.what === "reset" ? "password reset" : "sign-in"} link is
              on its way to <strong>{status.email}</strong>.
            </p>
            <p className="meta">
              {status.what === "reset"
                ? "You are not signed in yet. Open the link in that email to choose a new password."
                : "You are not signed in yet. Open the link in that email to finish signing in; it will bring you back here."}
            </p>
            <p>
              <button
                type="button"
                className="secondary"
                onClick={() => switchView(AUTH_METHOD === "password" ? "password" : "magic")}
              >
                Back to sign in
              </button>
            </p>
          </>
        ) : (
          <>
            {linkError && (
              <p>
                <span className="badge bad">Link did not work</span>{" "}
                <span className="meta">
                  That link was invalid or has expired. Sign in with your
                  password, or ask for a new link below.
                </span>
              </p>
            )}
            {status.kind === "error" && (
              <p>
                <span className="badge bad">Something went wrong</span>{" "}
                <span className="meta">{status.message}</span>
              </p>
            )}

            {view === "password" && (
              <form onSubmit={signInWithPassword}>
                {emailField}
                <label htmlFor="password">Password</label>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
                <div style={{ marginTop: 16 }}>
                  <button type="submit" disabled={status.kind === "sending"}>
                    {status.kind === "sending" ? "Signing in…" : "Sign in"}
                  </button>
                </div>
                <p className="meta" style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => switchView("forgot")}
                  >
                    Forgot password?
                  </button>{" "}
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => switchView("magic")}
                  >
                    Email me a sign-in link instead
                  </button>
                </p>
              </form>
            )}

            {view === "magic" && (
              <form onSubmit={sendMagicLink}>
                {emailField}
                <div style={{ marginTop: 16 }}>
                  <button type="submit" disabled={status.kind === "sending"}>
                    {status.kind === "sending" ? "Sending…" : "Email me a sign-in link"}
                  </button>
                </div>
                <p className="meta" style={{ marginTop: 12 }}>
                  No password needed. We email you a one-time link; opening it
                  signs you in.
                </p>
                {AUTH_METHOD === "password" && (
                  <p className="meta">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => switchView("password")}
                    >
                      Sign in with a password instead
                    </button>
                  </p>
                )}
              </form>
            )}

            {view === "forgot" && (
              <form onSubmit={sendPasswordReset}>
                <p className="meta">
                  Enter your email and we will send you a link to choose a new
                  password.
                </p>
                {emailField}
                <div style={{ marginTop: 16 }}>
                  <button type="submit" disabled={status.kind === "sending"}>
                    {status.kind === "sending" ? "Sending…" : "Send password reset link"}
                  </button>
                </div>
                <p className="meta" style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => switchView(AUTH_METHOD === "password" ? "password" : "magic")}
                  >
                    Back to sign in
                  </button>
                </p>
              </form>
            )}
          </>
        )}
      </div>
    </>
  );
}
