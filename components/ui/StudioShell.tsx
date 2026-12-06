"use client";

// Assumption: the host passes real navigation hrefs; omit creditEntries here for the Inbox, which renders its own chip.
import * as Dialog from "@radix-ui/react-dialog";
import { Menu, X } from "lucide-react";
import type { ReactNode } from "react";
import type { CreditEntry } from "@/lib/types";
import { cn } from "@/lib/utils";
import { StudioBadge, StudioButton, StudioDate, focusRing, formatCredits } from "./studio-primitives";

const sections = [
  ["inbox", "Production Inbox"], ["pipeline", "Pipeline"], ["assets", "Asset Library"],
  ["credits", "Credit Ledger"], ["settings", "Settings"],
] as const;

type Section = (typeof sections)[number][0];
type Navigation = Record<Section, string>;

export function CreditChip({ creditEntries }: { creditEntries: CreditEntry[] }) {
  const latest = creditEntries.reduce<CreditEntry | undefined>((best, entry) => {
    const stamp = Date.parse(entry.date);
    if (!Number.isFinite(stamp)) return best;
    return !best || stamp > Date.parse(best.date) ? entry : best;
  }, undefined);

  if (!latest || !Number.isFinite(latest.balanceAfter)) return <StudioBadge>Balance unavailable</StudioBadge>;

  return <StudioBadge className="flex-wrap tabular-nums">
    <span>Balance: {formatCredits(latest.balanceAfter)} credits</span>
    <span className="font-normal text-[#c5cdda]">as of <StudioDate value={latest.date} /></span>
  </StudioBadge>;
}

function StudioNav({ navigation, active, mobile = false }: {
  navigation: Navigation; active: Section; mobile?: boolean;
}) {
  return <nav aria-label="Studio navigation" className="grid gap-1">
    {sections.map(([key, label]) => {
      const link = <a href={navigation[key]} aria-current={active === key ? "page" : undefined}
        className={cn("flex min-h-11 items-center rounded-md border px-3 py-2 text-sm font-medium no-underline",
          active === key ? "border-[#5b80bd] bg-[#1c304f] text-[#e0ebff]" : "border-transparent text-[#d1daea] hover:bg-[#1A212C]",
          focusRing,
        )}>{label}</a>;
      return mobile ? <Dialog.Close key={key} asChild>{link}</Dialog.Close> : <div key={key}>{link}</div>;
    })}
  </nav>;
}

export function StudioShell({ children, navigation, active, creditEntries }: {
  children: ReactNode; navigation: Navigation; active: Section; creditEntries?: CreditEntry[];
}) {
  return <div className="studio-ui min-h-dvh bg-[#11151C] text-[#F3F5F7] md:grid md:grid-cols-[232px_minmax(0,1fr)]">
    <aside className="hidden border-r border-[#39465a] p-4 md:block">
      <p className="m-0 mb-6 px-3 text-lg font-semibold">Nexvar Studio</p>
      <StudioNav navigation={navigation} active={active} />
    </aside>
    <div className="min-w-0">
      <header className={cn("flex min-h-14 items-center justify-between gap-3 border-b border-[#39465a] px-4 py-2 md:justify-end md:px-6",
        creditEntries === undefined && "md:hidden")}>
        <div className="flex items-center gap-3 md:hidden">
          <Dialog.Root>
            <Dialog.Trigger asChild>
              <StudioButton className="size-11 p-0" aria-label="Open studio menu"><Menu size={18} aria-hidden="true" /></StudioButton>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-40 bg-black/70" />
              <Dialog.Content className="studio-ui fixed inset-y-0 left-0 z-50 w-[min(280px,90vw)] overflow-y-auto border-r border-[#39465a] bg-[#11151C] p-4 text-[#F3F5F7]">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <Dialog.Title className="m-0 text-lg font-semibold">Nexvar Studio</Dialog.Title>
                  <Dialog.Close asChild><StudioButton className="size-11 p-0" aria-label="Close studio menu"><X size={18} aria-hidden="true" /></StudioButton></Dialog.Close>
                </div>
                <Dialog.Description className="sr-only">Navigate to a Studio section.</Dialog.Description>
                <StudioNav navigation={navigation} active={active} mobile />
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <span className="font-semibold">Nexvar Studio</span>
        </div>
        {creditEntries !== undefined && <CreditChip creditEntries={creditEntries} />}
      </header>
      <main className="mx-auto min-w-0 max-w-[1540px] px-4 py-5 md:px-6 md:py-7">{children}</main>
    </div>
  </div>;
}
