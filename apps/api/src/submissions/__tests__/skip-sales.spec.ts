import { describe, it, expect, vi } from "vitest";
import { SKIP_SALE_KEY, publicSkipSale, readSkipSale, salePriceCents, tierPriceNow } from "../skip-sales";
import { SubmissionEligibilityService } from "../submission-eligibility.service";

const NOW = new Date("2026-12-18T12:00:00Z");
const saleRow = (sale: Record<string, unknown>) => ({ key: SKIP_SALE_KEY, value: JSON.stringify(sale) });
const running = (over: Record<string, unknown> = {}) =>
  saleRow({
    kind: "PERCENT",
    amount: 50,
    tierIds: ["pt_10", "pt_20"],
    startedAt: "2026-12-18T11:00:00Z",
    endsAt: "2026-12-18T13:00:00Z",
    ...over,
  });

describe("skip sale prices", () => {
  it("takes the percentage off", () => {
    expect(salePriceCents(2000, { kind: "PERCENT", amount: 25 })).toBe(1500);
    expect(salePriceCents(1999, { kind: "PERCENT", amount: 10 })).toBe(1799);
  });

  it("takes a set amount off", () => {
    expect(salePriceCents(2000, { kind: "AMOUNT", amount: 700 })).toBe(1300);
  });

  it("never goes below $5, by percentage or by amount", () => {
    expect(salePriceCents(1000, { kind: "PERCENT", amount: 90 })).toBe(500);
    expect(salePriceCents(800, { kind: "AMOUNT", amount: 500 })).toBe(500);
    expect(salePriceCents(600, { kind: "AMOUNT", amount: 5000 })).toBe(500);
  });

  it("leaves tiers that already cost $5 or less alone", () => {
    expect(salePriceCents(500, { kind: "PERCENT", amount: 50 })).toBe(500);
    expect(salePriceCents(300, { kind: "AMOUNT", amount: 100 })).toBe(300);
  });
});

describe("reading the saved sale", () => {
  it("returns a running sale", () => {
    const sale = readSkipSale([running()], NOW);
    expect(sale).toMatchObject({ kind: "PERCENT", amount: 50, tierIds: ["pt_10", "pt_20"] });
  });

  it("ends on its own once the time is up", () => {
    expect(readSkipSale([running()], new Date("2026-12-18T13:00:00Z"))).toBeNull();
    expect(readSkipSale([running()], new Date("2026-12-19T00:00:00Z"))).toBeNull();
  });

  it("ignores a missing or broken setting", () => {
    expect(readSkipSale([], NOW)).toBeNull();
    expect(readSkipSale([{ key: SKIP_SALE_KEY, value: "not json" }], NOW)).toBeNull();
    expect(readSkipSale([running({ kind: "FREE" })], NOW)).toBeNull();
    expect(readSkipSale([running({ tierIds: [] })], NOW)).toBeNull();
  });

  it("only discounts the tiers the host ticked", () => {
    const sale = readSkipSale([running()], NOW);
    expect(tierPriceNow({ priorityTierId: "pt_10", priceCents: 1000 }, sale)).toEqual({
      priceCents: 500,
      regularPriceCents: 1000,
      saleEndsAt: "2026-12-18T13:00:00.000Z",
    });
    expect(tierPriceNow({ priorityTierId: "pt_30", priceCents: 3000 }, sale)).toEqual({ priceCents: 3000 });
    expect(tierPriceNow({ priorityTierId: "pt_10", priceCents: 1000 }, null)).toEqual({ priceCents: 1000 });
  });
});

describe("checkout prices during a sale", () => {
  const prismaFor = (settings: { key: string; value: string }[]) =>
    ({
      liveSession: {
        findUnique: vi.fn().mockResolvedValue({
          id: "ls_1",
          stationId: "st_1",
          status: "LIVE",
          submissionsOpen: true,
          freeLineOpen: true,
          paidSubmissionsOpen: true,
          station: { settings },
          priorityTierSnapshots: [
            { id: "ts_10", priorityTierId: "pt_10", name: "$10 skip", priceCents: 1000, priorityRank: 1, isActive: true, trackCount: 1 },
            { id: "ts_20", priorityTierId: "pt_20", name: "$20 skip", priceCents: 2000, priorityRank: 2, isActive: true, trackCount: 1 },
            { id: "ts_30", priorityTierId: "pt_30", name: "$30 skip", priceCents: 3000, priorityRank: 3, isActive: true, trackCount: 1 },
          ],
        }),
      },
      userLiveSubmissionUsage: { findUnique: vi.fn().mockResolvedValue(null) },
      queueEntry: { findMany: vi.fn().mockResolvedValue([]) },
      freeLineConfiguration: { findFirst: vi.fn().mockResolvedValue({ isEnabled: true }) },
      submissionUpgrade: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
      submission: { findMany: vi.fn().mockResolvedValue([]) },
      priorityTierReservation: { findMany: vi.fn().mockResolvedValue([]) },
      stationBlockedUser: { findUnique: vi.fn().mockResolvedValue(null) },
    }) as any;

  it("charges the sale price (with the $5 floor) on ticked tiers and the normal price on the rest", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    try {
      const res = await new SubmissionEligibilityService(prismaFor([running({ amount: 60 })])).getEligibility("u", "ls_1");
      expect(res.priorityTiers.map((t) => [t.tierSnapshotId, t.priceCents, t.regularPriceCents])).toEqual([
        ["ts_10", 500, 1000],
        ["ts_20", 800, 2000],
        ["ts_30", 3000, undefined],
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("goes back to normal prices after the sale ends", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T14:00:00Z"));
    try {
      const res = await new SubmissionEligibilityService(prismaFor([running()])).getEligibility("u", "ls_1");
      expect(res.priorityTiers.map((t) => t.priceCents)).toEqual([1000, 2000, 3000]);
      expect(res.priorityTiers.every((t) => t.regularPriceCents === undefined)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the sale on the station page", () => {
  it("lists the ticked tiers that actually got cheaper", async () => {
    const prisma = {
      stationSetting: { findMany: vi.fn().mockResolvedValue([running({ tierIds: ["pt_10", "pt_5"] })]) },
      liveSession: { findFirst: vi.fn().mockResolvedValue(null) },
      priorityTier: {
        findMany: vi.fn().mockResolvedValue([
          { id: "pt_5", name: "$5 skip", priceCents: 500, isActive: true, publicVisible: true },
          { id: "pt_10", name: "$10 skip", priceCents: 1000, isActive: true, publicVisible: true },
        ]),
      },
    };
    expect(await publicSkipSale(prisma as any, "st_1", NOW)).toEqual({
      kind: "PERCENT",
      amount: 50,
      endsAt: "2026-12-18T13:00:00.000Z",
      tiers: [{ name: "$10 skip", priceCents: 1000, salePriceCents: 500 }],
    });
  });

  it("is null with no sale", async () => {
    const prisma = { stationSetting: { findMany: vi.fn().mockResolvedValue([]) } };
    expect(await publicSkipSale(prisma as any, "st_1", NOW)).toBeNull();
  });
});
