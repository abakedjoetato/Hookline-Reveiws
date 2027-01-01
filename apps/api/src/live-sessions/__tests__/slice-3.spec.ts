import { describe, it, expect, vi, beforeEach } from "vitest";
import { LiveSessionsService } from "../live-sessions.service";
import { QueueStatus } from "@platform/types";

describe("LiveSessionsService - Slice 3", () => {
  let service: LiveSessionsService;
  let txMock: any;
  let prismaMock: any;
  let queueOrderingServiceMock: any;

  beforeEach(() => {
    txMock = {
      $queryRaw: vi.fn(),
      $executeRaw: vi.fn(),
      playbackEvent: {
        create: vi.fn(),
      },
      queueEntry: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
      },
      liveSession: {
        update: vi.fn(async () => ({ lastEventSequence: 1, queueRevision: 2 })),
      },
      queueEvent: {
        create: vi.fn(),
      },
      submission: {
        update: vi.fn(),
      },
    };

    prismaMock = {
      $transaction: vi.fn(async (cb) => cb(txMock)),
    };

    queueOrderingServiceMock = {
      isNoOp: vi.fn(),
      calculateNewSortOrder: vi.fn(),
      generateRebalanceUpdates: vi.fn(),
    };

    const mockEventService = { emit: vi.fn() };
    service = new LiveSessionsService(
      prismaMock as any,
      queueOrderingServiceMock as any,
      mockEventService as any
    );
  });

  describe("Play Next", () => {
    it("puts a song that was in the player under a minute back in its spot and loads the next one", async () => {
      const mockSession = {
        id: "sess-1",
        hostId: "host-1",
        queueRevision: 5,
        currentQueueEntryId: "entry-current",
      };
      txMock.$queryRaw.mockResolvedValue([mockSession]);

      const unplayedCurrentEntry = {
        id: "entry-current",
        submissionId: "sub-current",
        submission: { trackSnapshot: { songName: "Wrong Song" } },
        status: QueueStatus.PLAYING,
        loadedIntoPlayerAt: new Date(), // Just loaded (a double-click, the wrong song)
        priorityRank: 0,
        sortOrder: 1000,
        originPriorityRank: 2,
        originSortOrder: 750,
      };

      txMock.queueEntry.findUnique.mockResolvedValue(unplayedCurrentEntry);

      const nextEntry = {
        id: "entry-next",
        submissionId: "sub-next",
        status: QueueStatus.QUEUED,
        priorityRank: 1, // Priority group
        sortOrder: 500,
      };

      txMock.queueEntry.findFirst.mockResolvedValue(nextEntry);
      txMock.queueEntry.findMany.mockResolvedValue([]); // No neighbors for restore

      const result = await service.playNext("host-1", "sess-1", 5);

      expect(result.success).toBe(true);

      // Under a minute in the player: back to the exact spot it came from, not history
      expect(txMock.queueEntry.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "entry-current" },
          data: expect.objectContaining({
            status: QueueStatus.QUEUED,
            priorityRank: 2,
            sortOrder: 750,
            loadedIntoPlayerAt: null,
          }),
        }),
      );
      expect(result.returnedToQueue).toEqual({ id: "entry-current", songName: "Wrong Song" });

      // Verify load
      expect(txMock.queueEntry.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "entry-next" },
          data: expect.objectContaining({ status: QueueStatus.PLAYING }),
        }),
      );

      // Under 2 minutes: not a qualifying play, nothing is counted
      expect(txMock.playbackEvent.create).not.toHaveBeenCalled();

      // Verify session update
      expect(txMock.liveSession.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "sess-1", queueRevision: 5 },
          data: expect.objectContaining({
            queueRevision: { increment: 1 },
            currentQueueEntryId: "entry-next",
          }),
        }),
      );
    });


    it("sends a song that was in the player over a minute to history (counted only after 2 minutes)", async () => {
      txMock.$queryRaw.mockResolvedValue([
        { id: "sess-1", hostId: "host-1", queueRevision: 5, currentQueueEntryId: "entry-current" },
      ]);
      txMock.queueEntry.findUnique.mockResolvedValue({
        id: "entry-current",
        submissionId: "sub-current",
        submission: { trackSnapshot: { songName: "Real Song" } },
        status: QueueStatus.PLAYING,
        loadedIntoPlayerAt: new Date(Date.now() - 90_000), // 90 seconds in
        priorityRank: 0,
        sortOrder: 1000,
        originPriorityRank: 0,
        originSortOrder: 1000,
      });
      txMock.queueEntry.findFirst.mockResolvedValue({
        id: "entry-next",
        submissionId: "sub-next",
        status: QueueStatus.QUEUED,
        priorityRank: 0,
        sortOrder: 2000,
      });
      txMock.queueEntry.findMany.mockResolvedValue([]);

      const result = await service.playNext("host-1", "sess-1", 5);

      expect(result.returnedToQueue).toBeNull();
      expect(txMock.queueEntry.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "entry-current" },
          data: expect.objectContaining({ status: QueueStatus.MOVED_TO_HISTORY, wasPlayed: false }),
        }),
      );
      expect(txMock.playbackEvent.create).not.toHaveBeenCalled();
    });
    it("should move current played track to history", async () => {
      const mockSession = {
        id: "sess-1",
        hostId: "host-1",
        queueRevision: 5,
        currentQueueEntryId: "entry-current",
      };
      txMock.$queryRaw.mockResolvedValue([mockSession]);

      const playedCurrentEntry = {
        id: "entry-current",
        submissionId: "sub-current",
        status: QueueStatus.PLAYING,
        loadedIntoPlayerAt: new Date(Date.now() - 130000), // Loaded > 2 mins ago
        priorityRank: 0,
        sortOrder: 1000,
        originPriorityRank: 0,
        originSortOrder: 1000,
      };

      txMock.queueEntry.findUnique.mockResolvedValue(playedCurrentEntry);
      txMock.queueEntry.findFirst.mockResolvedValue(null); // Queue is empty

      const result = await service.playNext("host-1", "sess-1", 5);

      expect(result.success).toBe(true);

      // Verify displacement (history)
      expect(txMock.queueEntry.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "entry-current" },
          data: expect.objectContaining({
            status: QueueStatus.MOVED_TO_HISTORY,
            wasPlayed: true,
          }),
        }),
      );

      // A qualifying play with no counted play of this track in the last
      // 4 hours for this host counts.
      expect(txMock.queueEntry.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "entry-current" },
          data: expect.objectContaining({
            countedAsPlay: true,
            countedHostUserId: "host-1",
          }),
        }),
      );
      expect(txMock.playbackEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ eventType: "QUALIFIED_PLAY" }),
        }),
      );

      // Verify session update
      expect(txMock.liveSession.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "sess-1", queueRevision: 5 },
          data: expect.objectContaining({
            queueRevision: { increment: 1 },
            currentQueueEntryId: null,
          }),
        }),
      );
    });
  });

  describe("Move to Next", () => {
    it("should update sort order via QueueOrderingService", async () => {
      const mockSession = { id: "sess-1", hostId: "host-1", queueRevision: 5 };
      txMock.$queryRaw.mockResolvedValue([mockSession]);

      const entryToMove = {
        id: "entry-1",
        liveSessionId: "sess-1",
        status: QueueStatus.QUEUED,
        priorityRank: 0,
        sortOrder: 3000,
      };
      txMock.queueEntry.findUnique.mockResolvedValue(entryToMove);

      txMock.queueEntry.findMany.mockResolvedValue([entryToMove]);
      queueOrderingServiceMock.isNoOp.mockReturnValue(false);
      queueOrderingServiceMock.calculateNewSortOrder.mockReturnValue({
        needsRebalance: false,
        midpoint: 500,
      });

      const result = await service.moveToNext("host-1", "sess-1", "entry-1", 5);
      expect(result.success).toBe(true);

      expect(txMock.queueEntry.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "entry-1" },
          data: { sortOrder: 500 },
        }),
      );
      expect(txMock.liveSession.update).toHaveBeenCalled();
    });

    it("should not increment revision if it's a no-op", async () => {
      const mockSession = { id: "sess-1", hostId: "host-1", queueRevision: 5 };
      txMock.$queryRaw.mockResolvedValue([mockSession]);

      const entryToMove = {
        id: "entry-1",
        liveSessionId: "sess-1",
        status: QueueStatus.QUEUED,
        priorityRank: 0,
      };
      txMock.queueEntry.findUnique.mockResolvedValue(entryToMove);
      queueOrderingServiceMock.isNoOp.mockReturnValue(true);

      const result = await service.moveToNext("host-1", "sess-1", "entry-1", 5);
      expect(result.success).toBe(true);

      expect(txMock.queueEntry.update).not.toHaveBeenCalled();
      expect(txMock.liveSession.update).not.toHaveBeenCalled();
    });
  });
});
