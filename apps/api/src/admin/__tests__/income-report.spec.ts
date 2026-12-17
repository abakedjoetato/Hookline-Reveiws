import { describe, it, expect } from "vitest";
import { buildIncomeReport, safeTimeZone } from "../income-report";

// Thursday 17 Dec 2026, 12:00 UTC (8 AM in Halifax)
const NOW = new Date("2026-12-17T12:00:00Z");

describe("buildIncomeReport", () => {
  it("takes Stripe fees and refunded shares off the site's share", () => {
    const r = buildIncomeReport({
      now: NOW,
      timeZone: "America/Halifax",
      items: [
        { source: "songs", paidAt: new Date("2026-12-17T11:00:00Z"), chargedCents: 1000, siteShareCents: 150, feeCents: 59 },
        { source: "tips", paidAt: new Date("2026-12-17T11:30:00Z"), chargedCents: 500, siteShareCents: 75, feeCents: 45 },
      ],
      refunds: [{ source: "songs", at: new Date("2026-12-17T11:45:00Z"), siteShareCents: 150 }],
    });
    expect(r.periods.today).toEqual({
      chargedCents: 1500,
      siteShareCents: 225,
      stripeFeesCents: 104,
      refundsCents: 150,
      netCents: 225 - 104 - 150,
      paymentsCount: 2,
    });
    expect(r.sources.tips.netCents).toBe(30);
    expect(r.feesPendingCount).toBe(0);
  });

  it("puts payments in today, this week (from Monday) and this month by the owner's calendar", () => {
    const r = buildIncomeReport({
      now: NOW,
      timeZone: "America/Halifax",
      items: [
        // 1 AM UTC on the 17th is still the 16th in Halifax: this week, not today
        { source: "songs", paidAt: new Date("2026-12-17T01:00:00Z"), chargedCents: 1000, siteShareCents: 150, feeCents: 0 },
        // Monday the 14th: this week
        { source: "songs", paidAt: new Date("2026-12-14T15:00:00Z"), chargedCents: 1000, siteShareCents: 150, feeCents: 0 },
        // Sunday the 13th: this month, last week
        { source: "songs", paidAt: new Date("2026-12-13T15:00:00Z"), chargedCents: 1000, siteShareCents: 150, feeCents: 0 },
        // November: all time only
        { source: "songs", paidAt: new Date("2026-11-20T15:00:00Z"), chargedCents: 1000, siteShareCents: 150, feeCents: null },
      ],
      refunds: [],
    });
    expect(r.periods.today.paymentsCount).toBe(0);
    expect(r.periods.week.paymentsCount).toBe(2);
    expect(r.periods.month.paymentsCount).toBe(3);
    expect(r.periods.allTime.paymentsCount).toBe(4);
    expect(r.feesPendingCount).toBe(1);
  });

  it("gives a 30-day and a 12-month trend, oldest first", () => {
    const r = buildIncomeReport({
      now: NOW,
      timeZone: "UTC",
      items: [{ source: "songs", paidAt: new Date("2026-12-01T10:00:00Z"), chargedCents: 1000, siteShareCents: 150, feeCents: 50 }],
      refunds: [],
    });
    expect(r.daily).toHaveLength(30);
    expect(r.daily[0].key).toBe("2026-11-18");
    expect(r.daily[29].key).toBe("2026-12-17");
    expect(r.daily.find((d) => d.key === "2026-12-01")?.netCents).toBe(100);
    expect(r.monthly).toHaveLength(12);
    expect(r.monthly[0].key).toBe("2026-01");
    expect(r.monthly[11]).toEqual({ key: "2026-12", chargedCents: 1000, netCents: 100 });
  });

  it("falls back to UTC for an unknown time zone", () => {
    expect(safeTimeZone("Not/AZone")).toBe("UTC");
    expect(safeTimeZone("America/Halifax")).toBe("America/Halifax");
  });
});
