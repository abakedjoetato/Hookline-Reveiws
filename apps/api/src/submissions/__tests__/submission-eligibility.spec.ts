import { describe, it, expect, vi } from "vitest";
import { SubmissionEligibilityService } from "../submission-eligibility.service";

/** A live session with a free line and one 2-song tier, plus the host's limit settings. */
function prismaFor(opts: { settings?: { key: string; value: string }[]; userSubmissions?: any[]; freeUsed?: number }) {
  return {
    liveSession: {
      findUnique: vi.fn().mockResolvedValue({
        id: "ls_1",
        stationId: "st_1",
        status: "LIVE",
        submissionsOpen: true,
        freeLineOpen: true,
        paidSubmissionsOpen: true,
        station: { settings: opts.settings ?? [] },
        priorityTierSnapshots: [
          { id: "ts_2", name: "2 for $15", priceCents: 1500, priorityRank: 5, isActive: true, colorSlot: "TIER_COLOR_1", trackCount: 2 },
        ],
      }),
    },
    userLiveSubmissionUsage: { findUnique: vi.fn().mockResolvedValue({ freeUsedCount: opts.freeUsed ?? 0 }) },
    queueEntry: { findMany: vi.fn().mockResolvedValue([]) },
    freeLineConfiguration: {
      findFirst: vi.fn().mockResolvedValue({ isEnabled: true, maxFreeSubmissionsPerUser: 1, activeEntryCapacityLimit: null, totalFreeCapacityLimit: null }),
    },
    submissionUpgrade: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    submission: {
      // First call: the person's paid submissions for tier counting; later: limit status
      findMany: vi.fn().mockImplementation(async (args: any) =>
        args?.select?.queueEntry ? opts.userSubmissions ?? [] : [],
      ),
    },
    priorityTierReservation: { findMany: vi.fn().mockResolvedValue([]) },
    stationBlockedUser: { findUnique: vi.fn().mockResolvedValue(null) },
  } as any;
}

const waiting = { isPriority: false, submittedAt: new Date(), queueEntry: { status: "QUEUED" }, payments: [] };

describe("SubmissionEligibilityService", () => {
  it("reports each tier's song count", async () => {
    const res = await new SubmissionEligibilityService(prismaFor({})).getEligibility("u", "ls_1");
    expect(res.free.trackCount).toBe(1);
    expect(res.priorityTiers[0].trackCount).toBe(2);
    expect(res.artistLimits.remaining).toBeNull();
  });

  it("closes the free line, with the reason, once someone has as many waiting as the host allows; paid stays open", async () => {
    const res = await new SubmissionEligibilityService(
      prismaFor({ settings: [{ key: "limits.max_active_per_artist", value: "1" }], userSubmissions: [waiting] }),
    ).getEligibility("u", "ls_1");
    expect(res.free).toMatchObject({ available: false, reason: "ARTIST_ACTIVE_LIMIT_REACHED" });
    expect(res.priorityTiers[0]).toMatchObject({ available: true, reason: "AVAILABLE" });
  });

  it("closes paid tiers too when the host counts paid songs", async () => {
    const res = await new SubmissionEligibilityService(
      prismaFor({
        settings: [
          { key: "limits.max_active_per_artist", value: "1" },
          { key: "limits.paid_counts", value: "true" },
        ],
        userSubmissions: [waiting],
      }),
    ).getEligibility("u", "ls_1");
    expect(res.priorityTiers[0]).toMatchObject({ available: false, reason: "ARTIST_ACTIVE_LIMIT_REACHED" });
  });

  it("uses the host's free-songs setting over the broadcast default", async () => {
    // Default is 1 free song; this person used 1, but the host allows 3
    const res = await new SubmissionEligibilityService(
      prismaFor({ settings: [{ key: "limits.free_tracks_per_artist", value: "3" }], freeUsed: 1 }),
    ).getEligibility("u", "ls_1");
    expect(res.free.available).toBe(true);

    const unlimited = await new SubmissionEligibilityService(
      prismaFor({ settings: [{ key: "limits.free_tracks_per_artist", value: "0" }], freeUsed: 25 }),
    ).getEligibility("u", "ls_1");
    expect(unlimited.free.available).toBe(true);

    const byDefault = await new SubmissionEligibilityService(prismaFor({ freeUsed: 1 })).getEligibility("u", "ls_1");
    expect(byDefault.free).toMatchObject({ available: false, reason: "TOTAL_FREE_LIMIT_REACHED" });
  });
});
