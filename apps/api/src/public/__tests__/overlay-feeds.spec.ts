import { describe, it, expect, vi } from "vitest";
import { ALERT_LOOKBACK_MS, alertWindowStart, alertsSince, upNext } from "../overlay-feeds";

const NOW = new Date("2026-12-14T20:00:00Z");
const ago = (s: number) => new Date(NOW.getTime() - s * 1000);

describe("Alerts window", () => {
  it("starts now on first load, so old alerts don't replay", () => {
    expect(alertWindowStart(undefined, NOW)).toEqual(NOW);
    expect(alertWindowStart("not a date", NOW)).toEqual(NOW);
  });
  it("continues from the last poll, but never more than two minutes back", () => {
    expect(alertWindowStart(ago(3).toISOString(), NOW)).toEqual(ago(3));
    expect(alertWindowStart(ago(3600).toISOString(), NOW)).toEqual(new Date(NOW.getTime() - ALERT_LOOKBACK_MS));
    expect(alertWindowStart(new Date(NOW.getTime() + 60_000).toISOString(), NOW)).toEqual(NOW);
  });
});

describe("Alerts feed", () => {
  const sub = (over: any = {}) => ({
    id: "s1",
    isPriority: true,
    trackSnapshot: { artistName: "Havenwell", songName: "Glass Rivers" },
    sourceTrack: null,
    priorityTierSnapshot: { name: "Gold", colorSlot: "AMBER" },
    priorityGrantedByHostAt: ago(5),
    ...over,
  });
  const prisma: any = {
    tip: {
      findMany: vi.fn().mockResolvedValue([
        { id: "t1", tipperName: "Mara", amountCents: 1000, currency: "USD", message: "Love the show", succeededAt: ago(10), createdAt: ago(12) },
      ]),
    },
    payment: {
      findMany: vi.fn().mockResolvedValue([
        { id: "p1", grossAmountCents: 2500, currency: "USD", settledAt: ago(8), createdAt: ago(9), submission: sub() },
        { id: "p2", grossAmountCents: 300, currency: "USD", settledAt: ago(7), createdAt: ago(7), submission: sub({ isPriority: false }) },
      ]),
    },
    submission: { findMany: vi.fn().mockResolvedValue([sub({ id: "s9" })]) },
  };

  it("merges tips, paid priority and host-granted priority, oldest first", async () => {
    const alerts = await alertsSince(prisma, { id: "st1", overlayTestAlertAt: null }, ago(30), NOW);
    expect(alerts.map((a) => a.id)).toEqual(["tip-t1", "pay-p1", "grant-s9"]);
    expect(alerts[0]).toMatchObject({ kind: "TIP", name: "Mara", amountCents: 1000, message: "Love the show" });
    expect(alerts[1]).toMatchObject({ kind: "PRIORITY", name: "Havenwell", songName: "Glass Rivers", tierName: "Gold", amountCents: 2500 });
    // Granted for a payment outside TheQueue: no amount shown
    expect(alerts[2]).toMatchObject({ kind: "PRIORITY", amountCents: null });
    // Only this station's paid priority submissions, inside the window
    expect(prisma.payment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ settledAt: { gt: ago(30), lte: NOW }, submission: { liveSession: { stationId: "st1" } } }),
      }),
    );
  });

  it("includes the host's test alert once, inside its window", async () => {
    const inWindow = await alertsSince(prisma, { id: "st1", overlayTestAlertAt: ago(2) }, ago(3), NOW);
    expect(inWindow.at(-1)).toMatchObject({ kind: "TEST", id: `test-${ago(2).getTime()}` });
    const later = await alertsSince(prisma, { id: "st1", overlayTestAlertAt: ago(2) }, ago(1), NOW);
    expect(later.some((a) => a.kind === "TEST")).toBe(false);
  });
});

describe("Up next", () => {
  const entry = (id: string, status: string, priority = false) => ({
    id,
    status,
    submission: {
      isPriority: priority,
      trackSnapshot: { songName: `Song ${id}`, artistName: `Artist ${id}` },
      sourceTrack: null,
      priorityTierSnapshot: priority ? { name: "Gold", colorSlot: "AMBER" } : null,
    },
  });

  it("puts the loaded-next song first, skips the one in the player, and caps the count", async () => {
    const prisma: any = {
      queueEntry: {
        findMany: vi.fn().mockResolvedValue([entry("a", "QUEUED", true), entry("b", "NEXT"), entry("c", "QUEUED"), entry("d", "QUEUED")]),
        count: vi.fn().mockResolvedValue(4),
      },
    };
    const res = await upNext(prisma, "live1", "playing1", 3);
    expect(res.waiting).toBe(4);
    expect(res.items.map((i) => i.id)).toEqual(["b", "a", "c"]);
    expect(res.items[1]).toMatchObject({ songName: "Song a", tierName: "Gold", isPriority: true });
    expect(res.items[0]).toMatchObject({ tierName: "Free line", colorSlot: "FREE_LINE" });
    expect(prisma.queueEntry.findMany.mock.calls[0][0].where).toMatchObject({ liveSessionId: "live1", id: { not: "playing1" } });
    expect((await upNext(prisma, "live1", null, 99)).items).toHaveLength(4);
  });
});
