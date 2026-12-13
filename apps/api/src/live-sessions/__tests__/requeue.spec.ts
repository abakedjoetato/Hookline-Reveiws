import { describe, it, expect, vi, beforeEach } from "vitest";
import { Test } from "@nestjs/testing";
import { LiveSessionsService } from "../live-sessions.service";
import { QueueOrderingService } from "../queue-ordering/queue-ordering.service";
import { LiveSessionsEventService } from "../live-sessions-event.service";
import { PrismaClient } from "@platform/database";
import { recordQualifyingPlay } from "../play-counting";

describe("Putting a song from history back in the queue", () => {
  const prisma: any = {
    $transaction: vi.fn(async (cb: any) => cb(prisma)),
    $queryRaw: vi.fn(),
    queueEntry: { findUnique: vi.fn(), findMany: vi.fn().mockResolvedValue([]), update: vi.fn() },
    submission: { update: vi.fn(), findUnique: vi.fn().mockResolvedValue({ priorityTierSnapshot: { priorityTierId: "tier_gold" } }) },
    livePriorityTierSnapshot: { findMany: vi.fn().mockResolvedValue([{ id: "snap_new", priorityTierId: "tier_gold", priorityRank: 3 }]) },
    liveSession: { update: vi.fn().mockResolvedValue({ queueRevision: 8, lastEventSequence: 3 }) },
    queueEvent: { create: vi.fn() },
  };
  let service: LiveSessionsService;

  beforeEach(async () => {
    vi.clearAllMocks();
    prisma.$queryRaw.mockResolvedValue([{ id: "ls_1", status: "LIVE", hostId: "host_1", stationId: "st_1" }]);
    prisma.liveSession.update.mockResolvedValue({ queueRevision: 8, lastEventSequence: 3 });
    const module = await Test.createTestingModule({
      providers: [
        LiveSessionsService,
        { provide: PrismaClient, useValue: prisma },
        { provide: QueueOrderingService, useValue: { calculateNewSortOrder: vi.fn().mockReturnValue({ midpoint: 900 }) } },
        { provide: LiveSessionsEventService, useValue: { emit: vi.fn() } },
      ],
    }).compile();
    service = module.get(LiveSessionsService);
  });

  it("puts a played song back at the end of its group", async () => {
    prisma.queueEntry.findUnique.mockResolvedValue({
      id: "qe_1",
      liveSessionId: "ls_1",
      submissionId: "sub_1",
      status: "MOVED_TO_HISTORY",
      priorityRank: 2,
      liveSession: { stationId: "st_1" },
    });
    await service.requeueFromHistory("host_1", "ls_1", "qe_1");
    expect(prisma.queueEntry.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ priorityRank: 2 }) }),
    );
    expect(prisma.queueEntry.update).toHaveBeenCalledWith({
      where: { id: "qe_1" },
      data: expect.objectContaining({ status: "QUEUED", sortOrder: 900, completedAt: null, movedToHistoryAt: null }),
    });
    expect(prisma.submission.update).toHaveBeenCalledWith({ where: { id: "sub_1" }, data: { currentQueueStatus: "QUEUED" } });
    expect(prisma.queueEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ eventType: "REQUEUED" }) });
  });

  it("brings back a song from an earlier broadcast into this one", async () => {
    prisma.queueEntry.findUnique.mockResolvedValue({
      id: "qe_old",
      liveSessionId: "ls_old",
      submissionId: "sub_old",
      status: "SKIPPED",
      priorityRank: 2,
      liveSession: { stationId: "st_1" },
    });
    await service.requeueFromHistory("host_1", "ls_1", "qe_old");
    expect(prisma.queueEntry.update).toHaveBeenCalledWith({
      where: { id: "qe_old" },
      data: { liveSessionId: "ls_1", carryoverFromSessionId: "ls_old", priorityRank: 3 },
    });
    expect(prisma.submission.update).toHaveBeenCalledWith({
      where: { id: "sub_old" },
      data: { liveSessionId: "ls_1", priorityTierSnapshotId: "snap_new" },
    });
  });

  it("won't take a song from another station's history", async () => {
    prisma.queueEntry.findUnique.mockResolvedValue({
      id: "qe_x",
      liveSessionId: "ls_x",
      status: "MOVED_TO_HISTORY",
      liveSession: { stationId: "st_other" },
    });
    await expect(service.requeueFromHistory("host_1", "ls_1", "qe_x")).rejects.toThrow("not found");
  });

  it("refuses songs that aren't in history, other hosts, and ended broadcasts", async () => {
    prisma.queueEntry.findUnique.mockResolvedValue({ id: "qe_1", liveSessionId: "ls_1", status: "QUEUED", liveSession: { stationId: "st_1" } });
    await expect(service.requeueFromHistory("host_1", "ls_1", "qe_1")).rejects.toThrow("Only songs in history");

    prisma.queueEntry.findUnique.mockResolvedValue({ id: "qe_1", liveSessionId: "ls_1", status: "REJECTED", liveSession: { stationId: "st_1" } });
    await expect(service.requeueFromHistory("host_1", "ls_1", "qe_1")).rejects.toThrow("Only songs in history");

    await expect(service.requeueFromHistory("someone_else", "ls_1", "qe_1")).rejects.toThrow("do not own");

    prisma.$queryRaw.mockResolvedValue([{ id: "ls_1", status: "ENDED", hostId: "host_1", stationId: "st_1" }]);
    await expect(service.requeueFromHistory("host_1", "ls_1", "qe_1")).rejects.toThrow("has ended");
  });
});

describe("Playing a requeued song again", () => {
  const now = new Date("2026-12-13T12:00:00Z");
  const txFor = (entry: any) => ({
    queueEntry: { findUnique: vi.fn().mockResolvedValue(entry), findFirst: vi.fn().mockResolvedValue(null), update: vi.fn() },
    playbackEvent: { create: vi.fn() },
    $executeRaw: vi.fn(),
  });
  const base = { id: "qe_1", submission: { sourceTrackId: "t1", trackSnapshot: null, sourceTrack: null, artistIdentity: null } };

  it("doesn't count again within 4 hours, and keeps the earlier count", async () => {
    const tx = txFor({ ...base, countedAsPlay: true, countedPlayAt: new Date(now.getTime() - 30 * 60 * 1000) });
    const res = await recordQualifyingPlay(tx, { queueEntryId: "qe_1", liveSessionId: "ls_1", hostUserId: "h", now });
    expect(res.counted).toBe(false);
    expect(tx.queueEntry.update).not.toHaveBeenCalled();
    expect(tx.playbackEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ eventType: "QUALIFIED_PLAY_NOT_COUNTED" }) });
  });

  it("counts again after 4 hours", async () => {
    const tx = txFor({ ...base, countedAsPlay: true, countedPlayAt: new Date(now.getTime() - 5 * 60 * 60 * 1000) });
    const res = await recordQualifyingPlay(tx, { queueEntryId: "qe_1", liveSessionId: "ls_1", hostUserId: "h", now });
    expect(res.counted).toBe(true);
  });
});
