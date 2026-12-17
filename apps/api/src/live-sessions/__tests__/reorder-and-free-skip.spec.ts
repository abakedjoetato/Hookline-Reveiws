import { describe, it, expect, vi, beforeEach } from "vitest";
import { Test } from "@nestjs/testing";
import { LiveSessionsService, FREE_SKIP_NOTE } from "../live-sessions.service";
import { QueueOrderingService } from "../queue-ordering/queue-ordering.service";
import { LiveSessionsEventService } from "../live-sessions-event.service";
import { PrismaClient } from "@platform/database";
import { ReorderIntent } from "../dto/live-session.dto";
import { carryOverQueue } from "../carry-over";

const makePrisma = () => {
  const prisma: any = {
    $transaction: vi.fn(async (cb: any) => cb(prisma)),
    $queryRaw: vi.fn(),
    queueEntry: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    submission: { update: vi.fn(), findUnique: vi.fn() },
    stationSetting: { findUnique: vi.fn() },
    livePriorityTierSnapshot: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
    liveSession: { update: vi.fn().mockResolvedValue({ queueRevision: 6, lastEventSequence: 1 }) },
    queueEvent: { create: vi.fn() },
  };
  return prisma;
};

async function build(prisma: any) {
  const module = await Test.createTestingModule({
    providers: [
      LiveSessionsService,
      QueueOrderingService,
      { provide: PrismaClient, useValue: prisma },
      { provide: LiveSessionsEventService, useValue: { emit: vi.fn() } },
    ],
  }).compile();
  return module.get(LiveSessionsService);
}

const e = (id: string, sortOrder: number, priorityRank = 0, status = "QUEUED") => ({ id, sortOrder, priorityRank, status, submissionId: `sub_${id}` });

describe("Dragging songs within a tier", () => {
  let prisma: any;
  let service: LiveSessionsService;
  beforeEach(async () => {
    prisma = makePrisma();
    prisma.$queryRaw.mockResolvedValue([{ id: "ls_1", hostId: "h1", status: "LIVE", queueRevision: 5 }]);
    service = await build(prisma);
  });

  it("drops a song before another in the same tier", async () => {
    const group = [e("a", 1000), e("b", 2000), e("c", 3000)];
    prisma.queueEntry.findFirst.mockImplementation(({ where }: any) => group.find((g) => g.id === where.id));
    prisma.queueEntry.findMany.mockResolvedValue(group);
    await service.reorderEntry("h1", "ls_1", "c", { intent: ReorderIntent.BEFORE, targetEntryId: "a", expectedQueueRevision: 5 });
    const call = prisma.queueEntry.update.mock.calls.find((c: any) => c[0].where.id === "c");
    expect(Number(call[0].data.sortOrder)).toBeLessThan(1000);
    expect(prisma.queueEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ eventType: "REORDERED" }) });
  });

  it("won't drag across tiers or with a stale queue", async () => {
    const a = e("a", 1000, 0);
    const b = e("b", 1000, 3);
    prisma.queueEntry.findFirst.mockImplementation(({ where }: any) => [a, b].find((g) => g.id === where.id));
    await expect(
      service.reorderEntry("h1", "ls_1", "a", { intent: ReorderIntent.BEFORE, targetEntryId: "b", expectedQueueRevision: 5 }),
    ).rejects.toThrow("within their own tier");
    await expect(
      service.reorderEntry("h1", "ls_1", "a", { intent: ReorderIntent.TOP, expectedQueueRevision: 4 }),
    ).rejects.toThrow("queue changed");
  });
});

describe("Free skip", () => {
  let prisma: any;
  let service: LiveSessionsService;
  beforeEach(async () => {
    prisma = makePrisma();
    prisma.$queryRaw.mockResolvedValue([{ id: "ls_1", hostId: "h1", stationId: "st_1", status: "LIVE" }]);
    service = await build(prisma);
  });

  it("boosts a random free-line song to the chosen tier without charging", async () => {
    prisma.stationSetting.findUnique.mockResolvedValue({ value: "tier_gold" });
    prisma.livePriorityTierSnapshot.findFirst
      .mockResolvedValueOnce({ id: "snap_gold", name: "Gold", priorityRank: 3 }) // free skip tier lookup
      .mockResolvedValueOnce({ id: "snap_gold", name: "Gold", priorityRank: 3 }); // tier change lookup
    prisma.queueEntry.findMany
      .mockResolvedValueOnce([{ id: "q1" }, { id: "q2" }]) // free-line candidates
      .mockResolvedValueOnce([]); // destination group
    prisma.queueEntry.findFirst.mockImplementation(({ where }: any) => ({
      id: where.id,
      status: "QUEUED",
      priorityRank: 0,
      sortOrder: 1000,
      tierOriginSortOrder: null,
      submissionId: `sub_${where.id}`,
      submission: { isPriority: false, priorityTierSnapshotId: null },
    }));
    prisma.queueEntry.findUnique.mockResolvedValue({
      submission: { trackSnapshot: { songName: "Song", artistName: "Artist" }, submittingUser: { displayName: "Fan" } },
    });

    const res = await service.freeSkip("h1", "ls_1");
    expect(["q1", "q2"]).toContain(res.entryId);
    expect(res.tierName).toBe("Gold");
    expect(prisma.submission.update).toHaveBeenCalledWith({
      where: { id: `sub_${res.entryId}` },
      data: expect.objectContaining({ isPriority: true, priorityTierSnapshotId: "snap_gold", priorityGrantNote: FREE_SKIP_NOTE, priorityGrantedByHostAt: null }),
    });
  });

  it("explains when it isn't set up or the free line is empty", async () => {
    prisma.stationSetting.findUnique.mockResolvedValue(null);
    await expect(service.freeSkip("h1", "ls_1")).rejects.toThrow("Choose a free skip tier");

    prisma.stationSetting.findUnique.mockResolvedValue({ value: "tier_gold" });
    prisma.livePriorityTierSnapshot.findFirst.mockResolvedValue({ id: "snap_gold", name: "Gold", priorityRank: 3 });
    prisma.queueEntry.findMany.mockResolvedValue([]);
    await expect(service.freeSkip("h1", "ls_1")).rejects.toThrow("No songs are waiting on the free line");
  });
});

describe("Carrying the queue into the next broadcast", () => {
  it("moves waiting songs into the new broadcast and keeps the loaded one loaded", async () => {
    const tx: any = makePrisma();
    tx.queueEntry.findMany.mockResolvedValue([
      { id: "p", liveSessionId: "old", submissionId: "sp", status: "PLAYING" },
      { id: "w", liveSessionId: "old", submissionId: "sw", status: "QUEUED" },
    ]);
    tx.submission.findUnique.mockResolvedValue({ priorityTierSnapshot: null });
    const n = await carryOverQueue(tx, "st_1", "new");
    expect(n).toBe(2);
    expect(tx.queueEntry.update).toHaveBeenCalledWith({ where: { id: "w" }, data: { liveSessionId: "new", carryoverFromSessionId: "old" } });
    expect(tx.submission.update).toHaveBeenCalledWith({ where: { id: "sw" }, data: { liveSessionId: "new" } });
    expect(tx.liveSession.update).toHaveBeenCalledWith({ where: { id: "new" }, data: { currentQueueEntryId: "p" } });
  });

  it("restarts the loaded song's play timer, so the gap between lives never counts as playback", async () => {
    const tx: any = makePrisma();
    const before = Date.now();
    tx.queueEntry.findMany.mockResolvedValue([
      { id: "p1", liveSessionId: "old", submissionId: "sp1", status: "PLAYING", loadedIntoPlayerAt: new Date("2026-12-01T00:00:00Z") },
      { id: "p2", liveSessionId: "older", submissionId: "sp2", status: "PLAYING", loadedIntoPlayerAt: new Date("2026-11-01T00:00:00Z") },
    ]);
    tx.submission.findUnique.mockResolvedValue({ priorityTierSnapshot: null });
    await carryOverQueue(tx, "st_1", "new");

    const updates = tx.queueEntry.update.mock.calls.map((c: any[]) => c[0]);
    const kept = updates.find((u: any) => u.where.id === "p1" && "loadedIntoPlayerAt" in u.data);
    expect(kept.data.status).toBe("PLAYING");
    expect(kept.data.loadedIntoPlayerAt.getTime()).toBeGreaterThanOrEqual(before);
    // The second loaded song goes back to waiting, with no timer
    const demoted = updates.find((u: any) => u.where.id === "p2" && "loadedIntoPlayerAt" in u.data);
    expect(demoted.data).toEqual({ status: "QUEUED", loadedIntoPlayerAt: null });
  });
});
