"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";

/**
 * Set / reset password — Supabase Auth.
 *
 * Two ways a user arrives here with the session this page needs:
 *  1. The Forgot password flow: the reset email links to
 *     /auth/callback?next=/set-password, which exchanges the one-time code
 *     for a (recovery) session and lands here.
 *  2. A user who is already signed in (e.g. via a magic link) opens this
 *     page directly to set a first password or change the current one.
 *
 * With no session there is nothing to set a password on, so the page says
 * so plainly and points back to /signin. It never claims a password was
 * changed before updateUser confirms it.
 */

const CONFIGURED = isSupabaseConfigured();

type Phase =
  | { kind: "checking" }
  | { kind: "no-session" }
  | { kind: "ready"; email: string }
  | { kind: "saving" }
  | { kind: "done" }
  | { kind: "error"; message: string };

export default function SetPasswordPage() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: "checking" });
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setPhase({ kind: "no-session" });
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      const session = data.session;
      if (session) {
        setPhase({ kind: "ready", email: session.user.email ?? "" });
      } else {
        setPhase({ kind: "no-session" });
      }
    });
  }, []);

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) {
      setPhase({ kind: "error", message: "Use at least 8 characters for the new password." });
      return;
    }
    if (password !== confirm) {
      setPhase({ kind: "error", message: "The two passwords do not match. Check them and try again." });
      return;
    }
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setPhase({ kind: "saving" });
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      setPhase({
        kind: "error",
        message: `The password could not be set. ${error.message}`,
      });
      return;
    }
    setPhase({ kind: "done" });
  }

  return (
    <>
      <h1>Set your password</h1>
      <p className="sub">Nexvar Studio — choose the password you will sign in with.</p>
      <div className="card" style={{ maxWidth: 440 }}>
        {!CONFIGURED ? (
          <p className="meta">
            Supabase is not configured in this environment — local development
            mode. There is no account here to set a password on.
          </p>
        ) : phase.kind === "checking" ? (
          <p className="meta">Checking your sign-in…</p>
        ) : phase.kind === "no-session" ? (
          <>
            <p>
              <span className="badge warn">Not signed in</span>
            </p>
            <p className="meta">
              This page only works while you are signed in, or right after you
              open a password reset link from your email. Sign in first, then
              come back here — or use “Forgot password?” on the sign-in page.
            </p>
            <p>
              <Link className="btn" href="/signin">
                Go to sign in
              </Link>
            </p>
          </>
        ) : phase.kind === "done" ? (
          <>
            <p>
              <span className="badge ok">Password set</span>
            </p>
            <p>
              Your password is saved. From now on you can sign in with your
              email and this password — no email link needed.
            </p>
            <p>
              <button type="button" onClick={() => router.push("/inbox")}>
                Continue to the Production Inbox
              </button>
            </p>
          </>
        ) : (
          <form onSubmit={savePassword}>
            {phase.kind === "error" && (
              <p>
                <span className="badge bad">Something went wrong</span>{" "}
                <span className="meta">{phase.message}</span>
              </p>
            )}
            {"email" in phase && phase.email && (
              <p className="meta">
                Signed in as <strong>{phase.email}</strong>
              </p>
            )}
            <label htmlFor="new-password">New password</label>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                id="new-password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="new-password"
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
            <label htmlFor="confirm-password">Type it again</label>
            <input
              id="confirm-password"
              type={showPassword ? "text" : "password"}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
              autoComplete="new-password"
            />
            <div style={{ marginTop: 16 }}>
              <button type="submit" disabled={phase.kind === "saving"}>
                {phase.kind === "saving" ? "Saving…" : "Save password"}
              </button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}
