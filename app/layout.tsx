import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import "./nexvar-studio.css";

export const metadata: Metadata = {
  title: "Nexvar Studio",
  description: "Control plane for Nexvar Lab video production — inbox, hash-bound approvals, credit ledger.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="topbar">
          <div className="brand">
            Nexvar <span>Studio</span>
          </div>
          <nav>
            <Link href="/inbox">Production Inbox</Link>
            <Link href="/agents">Agents</Link>
            <Link href="/ledger">Credit Ledger</Link>
            <Link href="/signin">Sign in</Link>
          </nav>
        </header>
        <div className="scaffold-strip">
          PRE-LAUNCH — real Supabase Auth is wired; data runs on the local mock until the project keys are placed (STUDIO_DATA_BACKEND=supabase). Nothing here spends credits or posts anything.
        </div>
        <main>{children}</main>
      </body>
    </html>
  );
}
