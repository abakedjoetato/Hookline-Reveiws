import { describe, it, expect, vi } from "vitest";
import { artistLimitStatus, encodeArtistLimit, readArtistLimits } from "../artist-limits";

describe("artist limits", () => {
  it("reads saved limits, with 0 meaning unlimited and one free song by default", () => {
    expect(readArtistLimits([])).toEqual({
      maxActivePerArtist: null,
      maxTotalPerArtist: null,
      freeTracksPerArtist: 1,
      paidCountsTowardLimits: false,
    });
    expect(
      readArtistLimits([
        { key: "limits.max_active_per_artist", value: "3" },
        { key: "limits.max_total_per_artist", value: "0" },
        { key: "limits.free_tracks_per_artist", value: "0" },
        { key: "limits.paid_counts", value: "true" },
      ]),
    ).toEqual({ maxActivePerArtist: 3, maxTotalPerArtist: null, freeTracksPerArtist: null, paidCountsTowardLimits: true });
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
