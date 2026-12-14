import { describe, it, expect, vi } from "vitest";
import { liveRecap } from "../live-recap";

describe("Live recap", () => {
  const start = new Date("2026-12-14T00:00:00Z");
  const end = new Date("2026-12-14T02:05:00Z");
  const prisma: any = {
    liveSession: {
      findFirst: vi
        .fn()
        .mockResolvedValueOnce({ id: "l1", liveTitle: "Sunday reviews", startedAt: start, endedAt: end, status: "ENDED" })
        .mockResolvedValueOnce(null), // no newer live yet
    },
    queueEntry: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: "q1",
          countedPlayAt: new Date("2026-12-14T00:10:00Z"),
          movedToHistoryAt: null,
          submission: { isPriority: true, trackSnapshot: { songName: "Glass Rivers", artistName: "Havenwell" }, priorityTierSnapshot: { name: "Gold", colorSlot: "TIER_COLOR_2" } },
        },
        {
          id: "q2",
          countedPlayAt: null,
          movedToHistoryAt: new Date("2026-12-14T00:20:00Z"),
          submission: { isPriority: false, trackSnapshot: { songName: "Night Bus", artistName: "Mara" }, priorityTierSnapshot: null },
        },
      ]),
      count: vi.fn().mockResolvedValue(3),
    },
    submission: {
      findMany: vi.fn().mockResolvedValue([
        { submittingUserId: "u1", isPriority: true },
        { submittingUserId: "u1", isPriority: false },
        { submittingUserId: "u2", isPriority: false },
      ]),
    },
    payment: { findMany: vi.fn().mockResolvedValue([{ hostAllocationCents: 2125 }, { hostAllocationCents: 850 }]) },
    tip: { findMany: vi.fn().mockResolvedValue([{ hostAllocationCents: 850, refundedCents: 0 }, { hostAllocationCents: 425, refundedCents: 425 }]) },
    stationFollow: { count: vi.fn().mockResolvedValue(4) },
  };

  it("adds up the live: time, songs, artists, money in, followers", async () => {
    const r = await liveRecap(prisma, "st1", "l1");
    expect(r).toMatchObject({
      liveTitle: "Sunday reviews",
      minutesOnAir: 125,
      songsPlayed: 2,
      songsSubmitted: 3,
      prioritySongs: 1,
      artists: 2,
      priorityEarnedCents: 2975,
      tipCount: 2,
      tipsEarnedCents: 850, // a refunded tip adds nothing
      newFollowers: 4,
      leftWaiting: 3,
      isOnAir: false,
    });
    expect(r.played[0]).toMatchObject({ songName: "Glass Rivers", tierName: "Gold", playedAt: "2026-12-14T00:10:00.000Z" });
    expect(r.played[1]).toMatchObject({ tierName: null, playedAt: "2026-12-14T00:20:00.000Z" });
    // Only this station's lives
    expect(prisma.liveSession.findFirst.mock.calls[0][0].where).toEqual({ id: "l1", stationId: "st1" });
  });

  it("won't show another host's live", async () => {
    prisma.liveSession.findFirst.mockReset().mockResolvedValue(null);
    await expect(liveRecap(prisma, "st1", "other")).rejects.toThrow("Live not found");
  });
});
