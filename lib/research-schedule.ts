/**
 * Research schedule display math (brief §3.1).
 *
 * The schedule is stored as a local wall-clock time + IANA timezone on the
 * research config and stays DISABLED until the owner approves activation;
 * this module only computes the honest "next run" label for display. It is
 * pure and unit-tested across the America/Edmonton DST transitions.
 */

/** UTC instant of a wall-clock time on a given local date in `timeZone`. */
function zonedTimeToUtc(
  year: number, month: number, day: number,
  hour: number, minute: number,
  timeZone: string,
): Date {
  // First guess: treat the wall time as UTC, then correct by the offset
  // the zone reports at that instant (two passes settle DST edges).
  let utc = Date.UTC(year, month - 1, day, hour, minute);
  for (let pass = 0; pass < 2; pass++) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(utc));
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    const wanted = Date.UTC(year, month - 1, day, hour, minute);
    const diff = wanted - asUtc;
    if (diff === 0) break;
    utc += diff;
  }
  return new Date(utc);
}

function localDateParts(instant: Date, timeZone: string): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { year: get("year"), month: get("month"), day: get("day") };
}

/**
 * The next instant strictly after `now` at which the configured local
 * time occurs in the configured zone — or null when the schedule is off
 * or the stored time is malformed.
 */
export function nextScheduledRun(
  config: { scheduleEnabled: boolean; scheduleLocalTime: string; scheduleTimezone: string },
  now: Date,
): Date | null {
  if (!config.scheduleEnabled) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(config.scheduleLocalTime.trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) return null;
  try {
    const today = localDateParts(now, config.scheduleTimezone);
    const candidate = zonedTimeToUtc(today.year, today.month, today.day, hour, minute, config.scheduleTimezone);
    if (candidate.getTime() > now.getTime()) return candidate;
    // Tomorrow, in local-date terms (add a day to the local calendar date).
    const next = new Date(Date.UTC(today.year, today.month - 1, today.day + 1));
    return zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), hour, minute, config.scheduleTimezone);
  } catch {
    // Invalid IANA zone stored on the config: no honest next-run exists.
    return null;
  }
}
