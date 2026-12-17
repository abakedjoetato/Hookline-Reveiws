import type { AdminIncomePoint, AdminIncomeReport, AdminIncomeTotals } from "@platform/types";

export type IncomeSource = "songs" | "tips";

/** One paid song payment or tip. */
export interface IncomeItem {
  source: IncomeSource;
  paidAt: Date;
  chargedCents: number;
  siteShareCents: number;
  /** Stripe's processing fee, or null while it isn't known yet */
  feeCents: number | null;
}

/** The site's share given back on a refund. */
export interface IncomeRefund {
  source: IncomeSource;
  at: Date;
  siteShareCents: number;
}

export function emptyTotals(): AdminIncomeTotals {
  return { chargedCents: 0, siteShareCents: 0, stripeFeesCents: 0, refundsCents: 0, netCents: 0, paymentsCount: 0 };
}

function addItem(t: AdminIncomeTotals, item: IncomeItem) {
  const fee = item.feeCents ?? 0;
  t.chargedCents += item.chargedCents;
  t.siteShareCents += item.siteShareCents;
  t.stripeFeesCents += fee;
  t.netCents += item.siteShareCents - fee;
  t.paymentsCount += 1;
}

function addRefund(t: AdminIncomeTotals, refund: IncomeRefund) {
  t.refundsCents += refund.siteShareCents;
  t.netCents -= refund.siteShareCents;
}

/** A time zone the server can use, or UTC. */
export function safeTimeZone(tz: string | undefined | null): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/** YYYY-MM-DD for a moment, in a time zone. */
export function dayKeyFormatter(tz: string): (d: Date) => string {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return (d) => {
    const parts = fmt.formatToParts(d);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}`;
  };
}

/** Calendar arithmetic on a YYYY-MM-DD key. */
function shiftDay(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

function shiftMonth(monthKey: string, months: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1 + months, 1));
  return date.toISOString().slice(0, 7);
}

/**
 * Totals for today, this week (from Monday), this month and all time, plus a
 * 30-day and 12-month trend, all by the calendar in the given time zone.
 * Payments count on the day they were paid; refunds on the day they happened.
 */
export function buildIncomeReport(params: {
  items: IncomeItem[];
  refunds: IncomeRefund[];
  now: Date;
  timeZone: string;
}): AdminIncomeReport {
  const tz = safeTimeZone(params.timeZone);
  const dayKey = dayKeyFormatter(tz);

  const today = dayKey(params.now);
  const [y, m, d] = today.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  const weekStart = shiftDay(today, -((weekday + 6) % 7));
  const monthKey = today.slice(0, 7);

  const periods = { today: emptyTotals(), week: emptyTotals(), month: emptyTotals(), allTime: emptyTotals() };
  const sources = { songs: emptyTotals(), tips: emptyTotals() };

  const firstDay = shiftDay(today, -29);
  const daily = new Map<string, AdminIncomePoint>();
  for (let i = 0; i < 30; i++) {
    const key = shiftDay(firstDay, i);
    daily.set(key, { key, chargedCents: 0, netCents: 0 });
  }
  const firstMonth = shiftMonth(monthKey, -11);
  const monthly = new Map<string, AdminIncomePoint>();
  for (let i = 0; i < 12; i++) {
    const key = shiftMonth(firstMonth, i);
    monthly.set(key, { key, chargedCents: 0, netCents: 0 });
  }

  const bucketsFor = (key: string) => {
    const list = [periods.allTime];
    if (key === today) list.push(periods.today);
    if (key >= weekStart && key <= today) list.push(periods.week);
    if (key.slice(0, 7) === monthKey) list.push(periods.month);
    return list;
  };

  let feesPendingCount = 0;
  for (const item of params.items) {
    const key = dayKey(item.paidAt);
    for (const t of bucketsFor(key)) addItem(t, item);
    addItem(sources[item.source], item);
    if (item.feeCents === null) feesPendingCount += 1;
    const net = item.siteShareCents - (item.feeCents ?? 0);
    const day = daily.get(key);
    if (day) {
      day.chargedCents += item.chargedCents;
      day.netCents += net;
    }
    const month = monthly.get(key.slice(0, 7));
    if (month) {
      month.chargedCents += item.chargedCents;
      month.netCents += net;
    }
  }

  for (const refund of params.refunds) {
    const key = dayKey(refund.at);
    for (const t of bucketsFor(key)) addRefund(t, refund);
    addRefund(sources[refund.source], refund);
    const day = daily.get(key);
    if (day) day.netCents -= refund.siteShareCents;
    const month = monthly.get(key.slice(0, 7));
    if (month) month.netCents -= refund.siteShareCents;
  }

  return {
    timeZone: tz,
    generatedAt: params.now.toISOString(),
    periods,
    sources,
    daily: [...daily.values()],
    monthly: [...monthly.values()],
    feesPendingCount,
  };
}
