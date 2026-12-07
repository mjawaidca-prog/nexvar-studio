// Assumption: timestamps are ISO 8601 with an offset, or ISO calendar dates.
// ADAPTED (integration): display in America/Edmonton — the operator's timezone.
// The handoff assumed UTC; Studio's only reviewer works in Edmonton, and the
// legacy pages slice ISO dates, so a UTC clock time misleads by 6–7 hours.
//
// REDESIGN (Dec 7, 2026): light tokens from the approved mockup — white
// surfaces, ink text, navy primary buttons, gold/amber accents. The class
// strings are the single place the Phase-1 screens take their palette
// from, so the redesign lands here once.
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#4667d8]";
export const studioLink = cn("rounded-sm text-[#4667d8] underline underline-offset-4", focusRing);
export const studioSurface = "rounded-xl border border-[#e9ebef] bg-white shadow-[0_3px_14px_rgba(40,52,74,0.04)]";
export const bodyCopy = "text-sm leading-6 text-[#53617a]";
export const panelTitle = "m-0 text-lg font-semibold text-[#19243a]";

export function studioButtonClass(variant: "primary" | "secondary" | "gold" = "secondary") {
  return cn(
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-4 py-2 text-sm font-semibold transition-colors motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-60",
    focusRing,
    variant === "primary"
      ? "border-[#263c68] bg-[#263c68] text-white enabled:hover:bg-[#354b70]"
      : variant === "gold"
        ? "border-[#e9c77e] bg-[#e9c77e] text-[#24314a] enabled:hover:bg-[#f0d493]"
        : "border-[#d4dae4] bg-white text-[#19243a] enabled:hover:bg-[#f1f4fc]",
  );
}

export function StudioButton({
  variant = "secondary", type = "button", className, ...props
}: ComponentProps<"button"> & { variant?: "primary" | "secondary" | "gold" }) {
  return <button {...props} type={type} className={cn(studioButtonClass(variant), className)} />;
}

export function StudioBadge({
  tone = "neutral", className, ...props
}: ComponentProps<"span"> & { tone?: "neutral" | "blue" | "amber" | "green" }) {
  return <span {...props} className={cn(
    "inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-semibold",
    {
      neutral: "border-[#d4dae4] bg-[#f1f4fc] text-[#33415c]",
      blue: "border-[#b9c8ee] bg-[#eff3ff] text-[#35509e]",
      amber: "border-[#e5cf8f] bg-[#fcf4df] text-[#856b35]",
      green: "border-[#bfe3cc] bg-[#e9f7f1] text-[#2f7a56]",
    }[tone], className,
  )} />;
}

const dateTime = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Edmonton", year: "numeric", month: "short", day: "numeric",
  hour: "2-digit", minute: "2-digit", timeZoneName: "short",
});
const dateOnly = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Edmonton", year: "numeric", month: "short", day: "numeric",
});

export function StudioDate({ value, showTime = true }: { value: string; showTime?: boolean }) {
  const stamp = Date.parse(value);
  if (!Number.isFinite(stamp)) return <span>Date unavailable</span>;
  const calendarDate = /^\d{4}-\d{2}-\d{2}$/.test(value);
  return <time dateTime={value}>{(showTime && !calendarDate ? dateTime : dateOnly).format(stamp)}</time>;
}

const credits = new Intl.NumberFormat("en-CA", { maximumFractionDigits: 20 });
export const formatCredits = (value: number) => credits.format(value);
