/**
 * Weekly schedule times. Slots are stored in the host's own time zone
 * (day of week + minutes after midnight), so "Tuesdays at 8 PM" stays
 * 8 PM for the host through daylight-saving changes.
 */

const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The wall-clock date and weekday in a time zone at a given moment */
function localParts(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")),
    minute: Number(get("minute")),
    second: Number(get("second")),
    weekday: WEEKDAY[get("weekday")] ?? 0,
  };
}

/** How far ahead of UTC a time zone is at a moment, in minutes */
function offsetMinutes(at: Date, timeZone: string): number {
  const p = localParts(at, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000);
}

/** The moment a wall-clock time happens in a time zone */
export function zonedTimeToUtc(year: number, month: number, day: number, minuteOfDay: number, timeZone: string): Date {
  const guess = Date.UTC(year, month - 1, day, Math.floor(minuteOfDay / 60), minuteOfDay % 60);
  // Two passes settle the offset around daylight-saving changes
  let t = guess - offsetMinutes(new Date(guess), timeZone) * 60000;
  t = guess - offsetMinutes(new Date(t), timeZone) * 60000;
  return new Date(t);
}

/** The next time a weekly slot starts at or after `from` */
export function nextOccurrence(
  slot: { dayOfWeek: number; startMinute: number; timeZone: string },
  from: Date,
): Date {
  const today = localParts(from, slot.timeZone);
  for (let k = 0; k <= 7; k++) {
    // Calendar arithmetic on a plain UTC date avoids time-zone drift
    const d = new Date(Date.UTC(today.year, today.month - 1, today.day + k));
    if (d.getUTCDay() !== slot.dayOfWeek) continue;
    const start = zonedTimeToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), slot.startMinute, slot.timeZone);
    if (start.getTime() >= from.getTime()) return start;
  }
  // Only reached if this week's slot already passed today: next week
  const d = new Date(Date.UTC(today.year, today.month - 1, today.day + 7));
  return zonedTimeToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), slot.startMinute, slot.timeZone);
}

export type SlotTiming = {
  dayOfWeek: number;
  startMinute: number;
  durationMinutes: number;
  timeZone: string;
  oneOffDate?: string | null;
};

/** "2026-12-20" → its parts, or null when it isn't a real date */
export function parseDate(value: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return { year, month, day };
}

/**
 * When a slot next starts, or null when it's a one-off show that has already
 * finished. Weekly slots always have a next time.
 */
export function upcomingStart(slot: SlotTiming, now: Date): Date | null {
  if (slot.oneOffDate) {
    const d = parseDate(slot.oneOffDate);
    if (!d) return null;
    const start = zonedTimeToUtc(d.year, d.month, d.day, slot.startMinute, slot.timeZone);
    const end = start.getTime() + slot.durationMinutes * 60000;
    return end > now.getTime() ? start : null;
  }
  return nextOccurrence(slot, now);
}

/** The soonest upcoming start among a host's slots, or null when nothing is coming up. */
export function soonestStart(slots: SlotTiming[], now: Date): Date | null {
  let soonest: Date | null = null;
  for (const slot of slots) {
    const at = upcomingStart(slot, now);
    if (at && at.getTime() >= now.getTime() && (!soonest || at < soonest)) soonest = at;
  }
  return soonest;
}

/** Today's date (YYYY-MM-DD) in a time zone */
export function todayIn(timeZone: string, now = new Date()): string {
  const p = localParts(now, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export const MAX_SLOTS = 14;
