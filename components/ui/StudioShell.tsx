"use client";

// Nexvar Studio shell — redesigned Dec 7, 2026 from the approved mockup:
// dark navy sidebar, light canvas, gold accents. All existing pages render
// inside it unchanged (routes, actions, approval semantics untouched).
// The Fact Registry has no browsing route yet, so its nav item is a
// non-interactive "Planned" label — never a fake link (brief §11A).
import * as Dialog from "@radix-ui/react-dialog";
import { Menu, X } from "lucide-react";
import type { ReactNode } from "react";
import type { CreditEntry } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { StudioSection } from "./studio-nav";
import { StudioBadge, StudioButton, StudioDate, focusRing, formatCredits } from "./studio-primitives";

const GROUPS: { label: string; items: { key: StudioSection; label: string; pill?: string }[] }[] = [
  {
    label: "Workspace",
    items: [
      { key: "overview", label: "Overview" },
      { key: "inbox", label: "Production Inbox" },
      { key: "research", label: "Research Desk", pill: "New" },
      { key: "pipeline", label: "Pipeline" },
      { key: "agents", label: "Agents" },
      { key: "prompts", label: "Prompt Library" },
    ],
  },
  {
    label: "Studio resources",
    items: [
      { key: "facts", label: "Fact Registry" },
      { key: "assets", label: "Assets" },
      { key: "credits", label: "Credit Ledger" },
    ],
  },
];

const SECTION_LABELS: Record<StudioSection, string> = {
  overview: "Overview",
  inbox: "Production Inbox",
  research: "Research Desk",
  pipeline: "Pipeline",
  agents: "Agents",
  prompts: "Prompt Library",
  facts: "Fact Registry",
  assets: "Assets",
  credits: "Credit Ledger",
};

type Navigation = Record<StudioSection, string | null>;

export function CreditChip({ creditEntries }: { creditEntries: CreditEntry[] }) {
  const latest = creditEntries.reduce<CreditEntry | undefined>((best, entry) => {
    const stamp = Date.parse(entry.date);
    if (!Number.isFinite(stamp)) return best;
    return !best || stamp > Date.parse(best.date) ? entry : best;
  }, undefined);

  if (!latest || !Number.isFinite(latest.balanceAfter)) return <StudioBadge>Balance unavailable</StudioBadge>;

  return <StudioBadge className="flex-wrap tabular-nums">
    <span>Balance: {formatCredits(latest.balanceAfter)} credits</span>
    <span className="font-normal text-[#798398]">as of <StudioDate value={latest.date} /></span>
  </StudioBadge>;
}

function StudioNav({ navigation, active, mobile = false }: {
  navigation: Navigation; active: StudioSection; mobile?: boolean;
}) {
  return (
    <div className="grid gap-5">
      {GROUPS.map((group) => (
        <div key={group.label}>
          <p className="m-0 mb-2 px-3 text-[10px] font-bold uppercase tracking-[1.3px] text-[#7989a7]">
            {group.label}
          </p>
          <nav aria-label={`Studio navigation — ${group.label}`} className="grid gap-1">
            {group.items.map(({ key, label, pill }) => {
              const href = navigation[key];
              if (!href) {
                // No route exists: a labelled, non-interactive "Planned"
                // item — visibly not a working destination.
                return (
                  <span key={key} aria-disabled="true"
                    className="flex min-h-11 cursor-not-allowed items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-[#7d8aa0]">
                    {label}
                    <span className="ml-auto rounded-full border border-[#3d4c68] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#9fb0ca]">
                      Planned
                    </span>
                  </span>
                );
              }
              const link = (
                <a href={href} aria-current={active === key ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium no-underline",
                    active === key
                      ? "bg-[#2b3954] text-white shadow-[inset_3px_0_#e4bf6d]"
                      : "text-[#acb8ce] hover:bg-[#1f2d49] hover:text-white",
                    focusRing,
                  )}>
                  {label}
                  {pill && (
                    <span className="ml-auto rounded-full bg-[#e9c77e] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#24314a]">
                      {pill}
                    </span>
                  )}
                </a>
              );
              return mobile ? <Dialog.Close key={key} asChild>{link}</Dialog.Close> : <div key={key}>{link}</div>;
            })}
          </nav>
        </div>
      ))}
    </div>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5 px-2 pb-6">
      <span aria-hidden="true" className="grid size-[37px] flex-none place-items-center rounded-[11px] bg-[linear-gradient(145deg,#e7cb86,#b98d45)] text-[21px] font-extrabold text-[#15213a]">
        N
      </span>
      <span>
        <span className="block text-base font-semibold leading-tight text-white">Nexvar Studio</span>
        <span className="block text-[10px] font-medium uppercase tracking-[1.5px] text-[#a7b3ca]">Your creative HQ</span>
      </span>
    </div>
  );
}

function SidebarFooter() {
  return (
    <div className="mt-auto border-t border-white/10 px-2 pt-4">
      <p className="m-0 text-[13px] font-semibold text-white">Muhammad Jawaid</p>
      <p className="m-0 text-xs text-[#99a7be]">Nexvar Lab Inc. · Owner</p>
      <a href="/signin" className={cn("mt-2 inline-block rounded-sm text-xs text-[#acb8ce] underline-offset-4 hover:text-white hover:underline", focusRing)}>
        Account sign-in
      </a>
    </div>
  );
}

export function StudioShell({ children, navigation, active, creditEntries }: {
  children: ReactNode; navigation: Navigation; active: StudioSection; creditEntries?: CreditEntry[];
}) {
  return (
    <div className="studio-ui min-h-dvh bg-[#f6f7f8] text-[#19243a] md:grid md:grid-cols-[236px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col overflow-y-auto bg-[#101c35] p-4 md:flex">
        <Brand />
        <StudioNav navigation={navigation} active={active} />
        <SidebarFooter />
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex min-h-14 items-center justify-between gap-3 border-b border-[#e9ebef] bg-white px-4 py-2 md:px-8">
          <div className="flex items-center gap-3">
            <span className="md:hidden">
              <Dialog.Root>
                <Dialog.Trigger asChild>
                  <StudioButton className="size-11 p-0" aria-label="Open studio menu"><Menu size={18} aria-hidden="true" /></StudioButton>
                </Dialog.Trigger>
                <Dialog.Portal>
                  <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
                  <Dialog.Content className="studio-ui fixed inset-y-0 left-0 z-50 flex w-[min(280px,90vw)] flex-col overflow-y-auto bg-[#101c35] p-4 text-white">
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <Brand />
                      <Dialog.Close asChild>
                        <button type="button" aria-label="Close studio menu"
                          className={cn("grid size-11 flex-none place-items-center rounded-md text-[#acb8ce] hover:bg-[#1f2d49] hover:text-white", focusRing)}>
                          <X size={18} aria-hidden="true" />
                        </button>
                      </Dialog.Close>
                    </div>
                    <Dialog.Title className="sr-only">Nexvar Studio</Dialog.Title>
                    <Dialog.Description className="sr-only">Navigate to a Studio section.</Dialog.Description>
                    <StudioNav navigation={navigation} active={active} mobile />
                    <SidebarFooter />
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>
            </span>
            <p className="m-0 text-[13px] text-[#96a0b1]">
              Nexvar Studio <span aria-hidden="true" className="mx-1.5">/</span>{" "}
              <strong className="font-semibold text-[#28344b]">{SECTION_LABELS[active]}</strong>
            </p>
          </div>
          {creditEntries !== undefined && <CreditChip creditEntries={creditEntries} />}
        </header>
        <main className="mx-auto min-w-0 max-w-[1440px] px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}
