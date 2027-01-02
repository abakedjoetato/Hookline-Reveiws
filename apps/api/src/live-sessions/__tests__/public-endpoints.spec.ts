import { describe, it, expect, vi, beforeEach } from "vitest";
import { LiveSessionsService } from "../live-sessions.service";
import { LiveSessionStatus, QueueStatus, StreamingPlatform } from "@platform/types";

describe("LiveSessionsService - Public Read Endpoints", () => {
  let service: LiveSessionsService;

  const mockPrisma = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    liveSession: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    queueEntry: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn(),
    },
    stationSetting: { findMany: async () => [] },
    livePriorityTierSnapshot: { findMany: async () => [] },
    freeLineConfiguration: { findMany: async () => [] },
  };

  const mockEventService = {
    emitToPublic: vi.fn(),
    emitToHost: vi.fn(),
  };

  const mockGateway = {};

  beforeEach(() => {
    vi.clearAllMocks();
    service = new LiveSessionsService(
      mockPrisma as any,
      mockEventService as any,
      mockGateway as any,
    );
  });

  describe("getPublicLiveSessions", () => {
    it("should return sanitized public live session summaries", async () => {
      const mockDbSessions = [
        {
          id: "session-1",
          stationId: "station-1",
          liveTitle: "Friday Night Review",
          status: LiveSessionStatus.LIVE,
          startedAt: new Date("2026-01-01T00:00:00Z"),
          primaryStreamingPlatform: StreamingPlatform.TWITCH,
          sessionLiveUrl: "https://twitch.tv/djhost",
          savedProfileUrlSnapshot: "https://twitch.tv/djhost",
          submissionsOpen: true,
          freeLineOpen: true,
          paidSubmissionsOpen: true,
          station: {
            stationName: "The Beat Station",
            slug: "the-beat-station",
            profileImageKey: "stations/beat/photo.webp",
            bannerImageKey: null,
            host: {
              publicHostName: "DJ Host",
            },
          },
        },
      ];

      mockPrisma.liveSession.findMany.mockResolvedValue(mockDbSessions);

      const result = await service.getPublicLiveSessions();

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        id: "session-1",
        stationId: "station-1",
        queueCount: 0,
        trusted: false,
        rating: { average: null, count: 0 },
        stationName: "The Beat Station",
        stationSlug: "the-beat-station",
        hostName: "DJ Host",
        profileImageKey: "stations/beat/photo.webp",
        bannerImageKey: null,
        liveTitle: "Friday Night Review",
        status: LiveSessionStatus.LIVE,
        startedAt: new Date("2026-01-01T00:00:00Z"),
        primaryStreamingPlatform: StreamingPlatform.TWITCH,
        streamUrl: "https://twitch.tv/djhost",
        submissionsOpen: true,
        freeLineOpen: true,
        paidSubmissionsOpen: true,
        lines: [
          { id: "FREE", name: "Free line", isFree: true, priceCents: 0, trackCount: 1, colorSlot: "FREE_LINE", status: "CLOSED" },
        ],
      });
    });
  });

  describe("getPublicQueue", () => {
    it("should return sanitized queue entries sorted by priorityRank and sortOrder", async () => {
      mockPrisma.liveSession.findUnique.mockResolvedValue({
        id: "session-1",
      });

      const mockEntries = [
        {
          id: "entry-1",
          liveSessionId: "session-1",
          status: QueueStatus.QUEUED,
          sortOrder: 1000,
          priorityRank: 5,
          submission: {
            isPriority: true,
            priorityTierSnapshotId: "line-1",
            submittedAt: new Date("2026-01-01T00:00:00Z"),
            trackSnapshot: {
              songName: "Track A",
              artistName: "Artist A",
              durationSeconds: 180,
            },
            priorityTierSnapshot: {
              name: "Gold Priority",
              colorSlot: "TIER_COLOR_1",
            },
          },
        },
      ];

      mockPrisma.queueEntry.findMany.mockResolvedValue(mockEntries);

      const result = await service.getPublicQueue("session-1");

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        id: "entry-1",
        liveSessionId: "session-1",
        status: QueueStatus.QUEUED,
        sortOrder: 1000,
        priorityRank: 5,
        isPriority: true,
        tierName: "Gold Priority",
        lineId: "line-1",
        colorSlot: "TIER_COLOR_1",
        songName: "Track A",
        artistName: "Artist A",
        durationSeconds: 180,
        submittedAt: new Date("2026-01-01T00:00:00Z"),
      });
    });
  });
});
