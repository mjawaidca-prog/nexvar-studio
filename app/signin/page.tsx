"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";

/**
 * Sign in — Supabase Auth.
 *
 * Default method is a magic link (email). Muhammad's final choice between
 * magic link and password is parked: setting
 * NEXT_PUBLIC_STUDIO_AUTH_METHOD=password additionally enables the
 * email + password form below — config only, no code change.
 *
 * Unconfigured mode: when the Supabase env vars are absent, this page says
 * so plainly and links through to /inbox for local development. It never
 * pretends anyone has been authenticated.
 */

const AUTH_METHOD = process.env.NEXT_PUBLIC_STUDIO_AUTH_METHOD ?? "magic_link";
const CONFIGURED = isSupabaseConfigured();

// Only allow same-origin relative paths as post-sign-in targets.
function safeNext(raw: string | null): string {
  if (raw && raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return "/inbox";
}

type Status =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent"; email: string }
  | { kind: "error"; message: string };

export default function SignInPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [next, setNext] = useState("/inbox");
  const [linkError, setLinkError] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  // Read ?next= and ?error= after mount (avoids a Suspense boundary for
  // useSearchParams in this static page).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNext(safeNext(params.get("next")));
    if (params.get("error")) setLinkError(true);
  }, []);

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
    setStatus({ kind: "sent", email });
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
              <span className="badge ok">Link sent</span>
            </p>
            <p>
              Check your email — a sign-in link is on its way to{" "}
              <strong>{status.email}</strong>.
            </p>
            <p className="meta">
              You are not signed in yet. Open the link in that email to finish
              signing in; it will bring you back here.
            </p>
            <p>
              <button
                type="button"
                className="secondary"
                onClick={() => setStatus({ kind: "idle" })}
              >
                Use a different email
              </button>
            </p>
          </>
        ) : (
          <>
            {linkError && (
              <p>
                <span className="badge bad">Link did not work</span>{" "}
                <span className="meta">
                  That sign-in link was invalid or has expired. Enter your email
                  to get a new one.
                </span>
              </p>
            )}
            {status.kind === "error" && (
              <p>
                <span className="badge bad">Something went wrong</span>{" "}
                <span className="meta">{status.message}</span>
              </p>
            )}
            <form onSubmit={sendMagicLink}>
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
              <div style={{ marginTop: 16 }}>
                <button type="submit" disabled={status.kind === "sending"}>
                  {status.kind === "sending" ? "Sending…" : "Email me a sign-in link"}
                </button>
              </div>
              <p className="meta" style={{ marginTop: 12 }}>
                No password needed. We email you a one-time link; opening it
                signs you in.
              </p>
            </form>

            {AUTH_METHOD === "password" && (
              <form
                onSubmit={signInWithPassword}
                style={{ marginTop: 24, borderTop: "1px solid var(--line)", paddingTop: 8 }}
              >
                <p className="meta">Or sign in with a password:</p>
                <label htmlFor="password-email">Email</label>
                <input
                  id="password-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                />
                <label htmlFor="password">Password</label>
                <input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                />
                <div style={{ marginTop: 16 }}>
                  <button
                    type="submit"
                    className="secondary"
                    disabled={status.kind === "sending"}
                  >
                    {status.kind === "sending" ? "Signing in…" : "Sign in with password"}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </>
  );
}
