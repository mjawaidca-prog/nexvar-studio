// Assumption: timestamps are ISO 8601 with an offset, or ISO calendar dates.
// ADAPTED (integration): display in America/Edmonton — the operator's timezone.
// The handoff assumed UTC; Studio's only reviewer works in Edmonton, and the
// legacy pages slice ISO dates, so a UTC clock time misleads by 6–7 hours.
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#93bbff]";
export const studioLink = cn("rounded-sm text-[#a9caff] underline underline-offset-4", focusRing);
export const studioSurface = "rounded-xl border border-[#39465a] bg-[#1A212C]";
export const bodyCopy = "text-sm leading-6 text-[#c5cdda]";
export const panelTitle = "m-0 text-lg font-semibold";

export function studioButtonClass(variant: "primary" | "secondary" = "secondary") {
  return cn(
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-4 py-2 text-sm font-semibold transition-colors motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-60",
    focusRing,
    variant === "primary"
      ? "border-[#85afff] bg-[#85afff] text-[#11151C] enabled:hover:bg-[#aad0ff]"
      : "border-[#53647c] bg-[#1A212C] text-[#F3F5F7] enabled:hover:bg-[#253149]",
  );
}

export function StudioButton({
  variant = "secondary", type = "button", className, ...props
}: ComponentProps<"button"> & { variant?: "primary" | "secondary" }) {
  return <button {...props} type={type} className={cn(studioButtonClass(variant), className)} />;
}

export function StudioBadge({
  tone = "neutral", className, ...props
}: ComponentProps<"span"> & { tone?: "neutral" | "blue" | "amber" | "green" }) {
  return <span {...props} className={cn(
    "inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-semibold",
    {
      neutral: "border-[#53647c] bg-[#222c3b] text-[#e0e7f2]",
      blue: "border-[#5b80bd] bg-[#1c304f] text-[#c3d9ff]",
      amber: "border-[#9b7438] bg-[#3b2c18] text-[#ffe0a0]",
      green: "border-[#478265] bg-[#19352a] text-[#a8e9c5]",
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
