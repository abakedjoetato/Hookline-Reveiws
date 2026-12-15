import { describe, it, expect, vi } from "vitest";
import { artistLimitStatus, encodeArtistLimit, readArtistLimits } from "../artist-limits";

describe("artist limits", () => {
  it("reads saved limits, with 0 meaning unlimited and one free song by default", () => {
    expect(readArtistLimits([])).toEqual({
      maxActivePerArtist: null,
      maxTotalPerArtist: null,
      freeTracksPerArtist: 1,
      artistMaxActive: null,
      artistMaxTotal: null,
      artistFreePerLive: null,
      paidCountsTowardLimits: false,
    });
    expect(
      readArtistLimits([
        { key: "limits.max_active_per_artist", value: "3" },
        { key: "limits.max_total_per_artist", value: "0" },
        { key: "limits.free_tracks_per_artist", value: "0" },
        { key: "limits.paid_counts", value: "true" },
      ]),
    ).toEqual({
      maxActivePerArtist: 3,
      maxTotalPerArtist: null,
      freeTracksPerArtist: null,
      artistMaxActive: null,
      artistMaxTotal: null,
      artistFreePerLive: null,
      paidCountsTowardLimits: true,
    });
    // Each artist's own limits
    expect(
      readArtistLimits([
        { key: "limits.artist.max_active", value: "2" },
        { key: "limits.artist.max_total", value: "5" },
        { key: "limits.artist.free_per_live", value: "1" },
      ]),
    ).toMatchObject({ artistMaxActive: 2, artistMaxTotal: 5, artistFreePerLive: 1, freeTracksPerArtist: 1 });
    expect(encodeArtistLimit(null)).toBe("0");
    expect(encodeArtistLimit(4)).toBe("4");
  });

  const prismaWith = (subs: any[]) => ({ submission: { findMany: vi.fn().mockResolvedValue(subs) } }) as any;
  const now = new Date();
  const old = new Date(Date.now() - 60 * 60 * 1000);

  const mixed = [
      { isPriority: false, submittedAt: old, queueEntry: { status: "COMPLETED" }, payments: [] }, // played free song
      { isPriority: false, submittedAt: now, queueEntry: { status: "QUEUED" }, payments: [] }, // waiting free song
      { isPriority: true, submittedAt: now, queueEntry: { status: "QUEUED" }, payments: [{ status: "SETTLED" }] }, // paid, waiting
      { isPriority: true, submittedAt: now, queueEntry: { status: "AWAITING_PAYMENT" }, payments: [{ status: "CREATED" }] }, // in checkout
      { isPriority: true, submittedAt: old, queueEntry: { status: "REMOVED" }, payments: [{ status: "FAILED" }] }, // failed payment
      { isPriority: true, submittedAt: old, queueEntry: { status: "AWAITING_PAYMENT" }, payments: [{ status: "CREATED" }] }, // abandoned checkout
  ];

  it("by default counts only free-line songs", async () => {
    const status = await artistLimitStatus(prismaWith(mixed), "u", "ls", { maxActivePerArtist: 3, maxTotalPerArtist: 10 });
    expect(status.appliesToPaid).toBe(false);
    expect(status.activeCount).toBe(1);
    expect(status.totalCount).toBe(2);
    expect(status.remaining).toBe(2);
  });

  it("counts paid songs too when the host turns that on, ignoring failed payments", async () => {
    const status = await artistLimitStatus(prismaWith(mixed), "u", "ls", {
      maxActivePerArtist: 3,
      maxTotalPerArtist: 10,
      paidCountsTowardLimits: true,
    });
    expect(status.appliesToPaid).toBe(true);
    expect(status.activeCount).toBe(3);
    expect(status.totalCount).toBe(4);
    expect(status.remaining).toBe(0);
  });

  it("uses the tighter of the two limits, and null when both are unlimited", async () => {
    const prisma = prismaWith([{ isPriority: false, submittedAt: now, queueEntry: { status: "QUEUED" }, payments: [] }]);
    expect((await artistLimitStatus(prisma, "u", "ls", { maxActivePerArtist: 3, maxTotalPerArtist: 2 })).remaining).toBe(1);
    expect((await artistLimitStatus(prisma, "u", "ls", { maxActivePerArtist: null, maxTotalPerArtist: null })).remaining).toBeNull();
  });

  it("counts host-moved songs: outside payments as paid, favours as free", async () => {
    const subs = [
      { isPriority: true, submittedAt: now, priorityGrantedByHostAt: now, queueEntry: { status: "QUEUED" }, payments: [] }, // paid outside
      { isPriority: true, submittedAt: now, priorityGrantedByHostAt: null, queueEntry: { status: "QUEUED" }, payments: [] }, // favour
    ];
    const free = await artistLimitStatus(prismaWith(subs), "u", "ls", { maxActivePerArtist: 5, maxTotalPerArtist: null });
    expect(free.activeCount).toBe(1);
    const all = await artistLimitStatus(prismaWith(subs), "u", "ls", {
      maxActivePerArtist: 5,
      maxTotalPerArtist: null,
      paidCountsTowardLimits: true,
    });
    expect(all.activeCount).toBe(2);
  });
});

describe("each artist's own limits", () => {
  it("counts only songs under that artist profile, free songs included", async () => {
    const prisma: any = {
      submission: {
        findMany: vi.fn().mockResolvedValue([
          { isPriority: false, submittedAt: new Date(), priorityGrantedByHostAt: null, queueEntry: { status: "QUEUED" }, payments: [] },
          { isPriority: false, submittedAt: new Date(), priorityGrantedByHostAt: null, queueEntry: { status: "MOVED_TO_HISTORY" }, payments: [] },
        ]),
      },
    };
    const st = await artistLimitStatus(prisma, { artistIdentityId: "art_9" }, "live1", { maxActivePerArtist: 1, maxTotalPerArtist: 3 });
    expect(prisma.submission.findMany.mock.calls[0][0].where).toEqual({ artistIdentityId: "art_9", liveSessionId: "live1" });
    expect(st).toMatchObject({ activeCount: 1, totalCount: 2, freeCount: 2, remaining: 0 });
    // A person is still counted by their account
    await artistLimitStatus(prisma, "user_1", "live1", { maxActivePerArtist: null, maxTotalPerArtist: null });
    expect(prisma.submission.findMany.mock.calls[1][0].where).toEqual({ submittingUserId: "user_1", liveSessionId: "live1" });
  });
});
