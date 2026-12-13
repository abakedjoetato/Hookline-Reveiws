import { describe, it, expect, vi, beforeEach } from "vitest";
import { Test, TestingModule } from "@nestjs/testing";
import { LiveSessionsService } from "../live-sessions.service";
import { QueueOrderingService } from "../queue-ordering/queue-ordering.service";
import { LiveSessionsEventService } from "../live-sessions-event.service";
import { PrismaClient } from "@platform/database";

describe("Host Manual Tier Change", () => {
  let service: LiveSessionsService;

  const mockPrisma = {
    $transaction: vi.fn(async (cb) => {
      return cb(mockPrisma);
    }),
    $queryRaw: vi.fn(),
    liveSession: {
      findUnique: vi.fn().mockResolvedValue({ id: "ls_1", hostId: "host_1" }),
      update: vi.fn().mockResolvedValue({ lastEventSequence: 1 }),
    },
    queueEvent: { create: vi.fn() },
    queueEntry: {
      findFirst: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
    },
    submission: {
      update: vi.fn(),
    },
    livePriorityTierSnapshot: {
      findFirst: vi.fn(),
      findUnique: vi.fn().mockResolvedValue({ name: "Old tier" }),
    },
  };

  const mockQueueOrderingService = {
    calculateNewSortOrder: vi.fn().mockReturnValue({ midpoint: 500 }),
    isNoOp: vi.fn(),
    generateRebalanceUpdates: vi.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LiveSessionsService,
        { provide: PrismaClient, useValue: mockPrisma },
        { provide: QueueOrderingService, useValue: mockQueueOrderingService },
        { provide: LiveSessionsEventService, useValue: { emit: vi.fn() } },
      ],
    }).compile();

    service = module.get<LiveSessionsService>(LiveSessionsService);
    vi.clearAllMocks();
    mockPrisma.$queryRaw.mockResolvedValue([{ id: "ls_1", hostId: "host_1" }]);
    mockPrisma.liveSession.update.mockResolvedValue({ lastEventSequence: 1 });
  });

  it("should change tier from Free to Priority and preserve Free origin", async () => {
    mockPrisma.queueEntry.findFirst.mockResolvedValue({
      id: "qe_1",
      submissionId: "sub_1",
      priorityRank: 0,
      sortOrder: 100,
      tierOriginPriorityRank: null,
      tierOriginSortOrder: null,
      status: "QUEUED",
      submission: { isPriority: false },
    });
    mockPrisma.livePriorityTierSnapshot.findFirst.mockResolvedValue({
      id: "ts_1",
      priorityRank: 10,
    });

    await service.changeEntryTier("host_1", "ls_1", "qe_1", {
      destinationType: "PRIORITY_TIER",
      tierSnapshotId: "ts_1",
    });

    expect(mockPrisma.queueEntry.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          priorityRank: 10,
          tierOriginPriorityRank: 0,
          tierOriginSortOrder: 100,
        }),
      }),
    );
  });

  it("should restore Free origin when changing back from Priority to Free", async () => {
    mockPrisma.queueEntry.findFirst.mockResolvedValue({
      id: "qe_1",
      submissionId: "sub_1",
      priorityRank: 10,
      sortOrder: 600,
      tierOriginPriorityRank: 0,
      tierOriginSortOrder: 100,
      status: "QUEUED",
      submission: { isPriority: true, priorityTierSnapshotId: "ts_1" },
    });

    await service.changeEntryTier("host_1", "ls_1", "qe_1", {
      destinationType: "FREE",
    });

    expect(mockPrisma.queueEntry.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          priorityRank: 0,
          sortOrder: 100,
        }),
      }),
    );
  });

  it("records an outside payment, logs it and bumps the queue revision", async () => {
    mockPrisma.queueEntry.findFirst.mockResolvedValue({
      id: "qe_1",
      submissionId: "sub_1",
      priorityRank: 0,
      sortOrder: 100,
      tierOriginPriorityRank: null,
      tierOriginSortOrder: null,
      status: "QUEUED",
      submission: { isPriority: false },
    });
    mockPrisma.livePriorityTierSnapshot.findFirst.mockResolvedValue({ id: "ts_1", name: "VIP", priorityRank: 10 });

    await service.changeEntryTier("host_1", "ls_1", "qe_1", {
      destinationType: "PRIORITY_TIER",
      tierSnapshotId: "ts_1",
      paidOutside: true,
      note: "PayPal $15",
    });

    expect(mockPrisma.submission.update).toHaveBeenCalledWith({
      where: { id: "sub_1" },
      data: expect.objectContaining({
        isPriority: true,
        priorityTierSnapshotId: "ts_1",
        priorityGrantNote: "PayPal $15",
        priorityGrantedByHostAt: expect.any(Date),
      }),
    });
    expect(mockPrisma.queueEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: "TIER_CHANGED",
        previousState: "QUEUED",
        newState: "QUEUED",
        reason: "Free line → VIP. Paid outside TheQueue: PayPal $15",
      }),
    });
    expect(mockPrisma.liveSession.update).toHaveBeenCalledWith({
      where: { id: "ls_1" },
      data: { queueRevision: { increment: 1 } },
      select: { queueRevision: true },
    });
  });

  it("clears the outside-payment note when moved back to the free line", async () => {
    mockPrisma.queueEntry.findFirst.mockResolvedValue({
      id: "qe_1",
      submissionId: "sub_1",
      priorityRank: 10,
      sortOrder: 600,
      tierOriginPriorityRank: null,
      tierOriginSortOrder: null,
      status: "QUEUED",
      submission: { isPriority: true, priorityTierSnapshotId: "ts_1" },
    });
    await service.changeEntryTier("host_1", "ls_1", "qe_1", { destinationType: "FREE" });
    expect(mockPrisma.submission.update).toHaveBeenCalledWith({
      where: { id: "sub_1" },
      data: expect.objectContaining({ isPriority: false, priorityGrantedByHostAt: null, priorityGrantNote: null }),
    });
  });

  it("refuses songs that aren't waiting, other hosts, and tiers from another broadcast", async () => {
    mockPrisma.queueEntry.findFirst.mockResolvedValue({ id: "qe_1", status: "PLAYING", submission: { isPriority: false } });
    await expect(service.changeEntryTier("host_1", "ls_1", "qe_1", { destinationType: "FREE" })).rejects.toThrow(
      "Only songs waiting",
    );

    await expect(service.changeEntryTier("someone_else", "ls_1", "qe_1", { destinationType: "FREE" })).rejects.toThrow(
      "Not authorized",
    );

    mockPrisma.queueEntry.findFirst.mockResolvedValue({ id: "qe_1", status: "QUEUED", submission: { isPriority: false } });
    mockPrisma.livePriorityTierSnapshot.findFirst.mockResolvedValue(null);
    await expect(
      service.changeEntryTier("host_1", "ls_1", "qe_1", { destinationType: "PRIORITY_TIER", tierSnapshotId: "ts_x" }),
    ).rejects.toThrow("isn't part of this broadcast");
  });
});
