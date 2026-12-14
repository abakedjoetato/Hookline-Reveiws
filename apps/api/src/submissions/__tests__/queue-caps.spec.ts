import { describe, it, expect, vi } from "vitest";
import { capRows, readQueueCaps, waitingNow } from "../queue-caps";

describe("Queue caps", () => {
  it("reads free-line and per-tier caps; 0 or junk means no cap", () => {
    const caps = readQueueCaps([
      { key: "caps.free_line", value: "10" },
      { key: "caps.tier.t1", value: "3" },
      { key: "caps.tier.t2", value: "0" },
      { key: "caps.tier.t3", value: "abc" },
      { key: "caps.tier.t4", value: "9999" },
      { key: "limits.free_tracks_per_artist", value: "2" },
    ]);
    expect(caps).toEqual({ freeLine: 10, tiers: { t1: 3, t4: 500 } });
    expect(readQueueCaps([])).toEqual({ freeLine: null, tiers: {} });
  });

  it("writes rows for what changed (null clears a cap)", () => {
    expect(capRows({ freeLine: null, tiers: { t1: 4, t2: null } })).toEqual([
      { key: "caps.free_line", value: "0" },
      { key: "caps.tier.t1", value: "4" },
      { key: "caps.tier.t2", value: "0" },
    ]);
    expect(capRows({ tiers: {} })).toEqual([]);
  });

  it("counts waiting songs per line, by the station tier", async () => {
    const e = (isPriority: boolean, tierId: string | null) => ({
      submission: { isPriority, priorityTierSnapshot: tierId ? { priorityTierId: tierId } : null },
    });
    const prisma: any = {
      queueEntry: { findMany: vi.fn().mockResolvedValue([e(false, null), e(false, null), e(true, "t1"), e(true, "t1"), e(true, "t2")]) },
    };
    const w = await waitingNow(prisma, "live1");
    expect(w.free).toBe(2);
    expect(Object.fromEntries(w.byTier)).toEqual({ t1: 2, t2: 1 });
    // Songs being paid for hold their place too; the playing song doesn't count
    expect(prisma.queueEntry.findMany.mock.calls[0][0].where.status.in).toEqual(["QUEUED", "NEXT", "AWAITING_PAYMENT"]);
  });
});
