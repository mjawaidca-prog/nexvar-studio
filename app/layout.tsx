import type { Metadata } from "next";
import "./globals.css";
import "./nexvar-studio.css";

export const metadata: Metadata = {
  title: "Nexvar Studio",
  description: "Control plane for Nexvar Lab video production — inbox, hash-bound approvals, credit ledger.",
};

/**
 * Root layout — chrome only. The redesigned shell (components/ui/
 * StudioShell.tsx: navy sidebar, light canvas) is rendered by each app
 * page, so auth screens stay bare. The pre-launch scaffold strip that
 * used to sit here was removed in the Dec 7, 2026 redesign: its claim
 * ("data runs on the local mock") stopped being true when the Supabase
 * backend went live, and a wrong banner is worse than none.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
