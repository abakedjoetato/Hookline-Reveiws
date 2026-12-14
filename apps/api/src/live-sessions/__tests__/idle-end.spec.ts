import { describe, it, expect, vi, beforeEach } from "vitest";
import { LiveSessionsCronService } from "../live-sessions-cron.service";
import { autoEndsAt, IDLE_END_MINUTES } from "../idle-end";

const NOW = new Date("2026-12-14T05:00:00Z");
const minsAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);

describe("Lives end by themselves after 90 minutes without a song played", () => {
  let prisma: any;
  let events: any;
  let cron: LiveSessionsCronService;

  beforeEach(() => {
    prisma = {
      liveSession: {
        findMany: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue({ status: "ENDED", endedAt: NOW, queueRevision: 8 }),
      },
      liveSessionStatusHistory: { create: vi.fn() },
      $transaction: vi.fn(async (cb: any) => cb(prisma)),
    };
    events = { emit: vi.fn() };
    cron = new LiveSessionsCronService(prisma, events, {} as any);
  });

  it("is 90 minutes", () => {
    expect(IDLE_END_MINUTES).toBe(90);
    expect(autoEndsAt({ lastPlaybackActivityAt: minsAgo(30), startedAt: minsAgo(200) }).getTime()).toBe(
      minsAgo(30).getTime() + 90 * 60_000,
    );
    // Nothing played yet: counted from going live
    expect(autoEndsAt({ lastPlaybackActivityAt: null, startedAt: minsAgo(10) }).getTime()).toBe(
      minsAgo(10).getTime() + 90 * 60_000,
    );
    // Never before the live has been on for 90 minutes
    expect(autoEndsAt({ lastPlaybackActivityAt: minsAgo(200), startedAt: minsAgo(20) }).getTime()).toBe(
      minsAgo(20).getTime() + 90 * 60_000,
    );
  });

  it("only ends lives that have been on 90+ minutes with no song played in the last 90", async () => {
    prisma.liveSession.findMany.mockResolvedValue([]);
    await cron.handleInactivitySweep(NOW);
    const where = prisma.liveSession.findMany.mock.calls[0][0].where;
    expect(where.status.in).toEqual(expect.arrayContaining(["LIVE", "PAUSED"]));
    const cutoff = minsAgo(90);
    expect(where.AND).toEqual([
      // live for at least 90 minutes
      { OR: [{ startedAt: { lt: cutoff } }, { startedAt: null, createdAt: { lt: cutoff } }] },
      // no song played in the last 90 minutes (or never)
      { OR: [{ lastPlaybackActivityAt: { lt: cutoff } }, { lastPlaybackActivityAt: null }] },
    ]);
  });

  it("ends them like the End button: closes submissions, logs it, tells the console", async () => {
    prisma.liveSession.findMany.mockResolvedValue([{ id: "ls_1", status: "LIVE" }]);
    await cron.handleInactivitySweep(NOW);
    expect(prisma.liveSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: "ENDED", endedAt: NOW, submissionsOpen: false, queueRevision: { increment: 1 } },
      }),
    );
    expect(prisma.liveSessionStatusHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ liveSessionId: "ls_1", previousStatus: "LIVE", newStatus: "ENDED" }),
    });
    expect(events.emit).toHaveBeenCalledWith("ls_1", "session.ended", expect.objectContaining({ reason: "idle" }));
  });

  it("leaves a live alone if a song was played in the meantime", async () => {
    prisma.liveSession.findMany.mockResolvedValue([{ id: "ls_1", status: "LIVE" }]);
    prisma.liveSession.updateMany.mockResolvedValue({ count: 0 });
    await cron.handleInactivitySweep(NOW);
    expect(prisma.liveSessionStatusHistory.create).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe("Saving the Weekly Top 3 for badges", () => {
  it("saves each finished week once, with the song's owner, and skips weeks already saved", async () => {
    const prisma: any = {
      weeklyChartEntry: {
        count: vi.fn().mockResolvedValueOnce(0).mockResolvedValue(1),
        createMany: vi.fn(),
      },
      track: { findMany: vi.fn().mockResolvedValue([{ id: "t1", userId: "artist_1" }]) },
    };
    const live: any = {
      rankWeeklyPlays: vi.fn().mockResolvedValue([
        { rank: 1, trackId: "t1", songName: "Kings and Queens", artistName: "Havenwell", qualifyingPlayCount: 9 },
      ]),
    };
    const cron = new LiveSessionsCronService(prisma, { emit: vi.fn() } as any, live);
    await cron.recordFinishedWeeks(new Date("2026-12-14T12:00:00Z"));
    expect(live.rankWeeklyPlays).toHaveBeenCalledTimes(1); // only the unsaved week
    expect(prisma.weeklyChartEntry.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ rank: 1, trackId: "t1", ownerUserId: "artist_1", periodKey: expect.any(String) })],
      skipDuplicates: true,
    });
  });
});
