import { describe, it, expect, vi } from "vitest";
import { Test } from "@nestjs/testing";
import { LiveSessionsService } from "../live-sessions.service";
import { QueueOrderingService } from "../queue-ordering/queue-ordering.service";
import { LiveSessionsEventService } from "../live-sessions-event.service";
import { PrismaClient } from "@platform/database";

describe("Host console queue", () => {
  it("shows songs marked played (MOVED_TO_HISTORY) in history", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const prisma = {
      liveSession: { findUnique: vi.fn().mockResolvedValue({ id: "ls_1", hostId: "host_1", queueRevision: 3 }) },
      queueEntry: { findMany, count: vi.fn().mockResolvedValue(0) },
      livePriorityTierSnapshot: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const module = await Test.createTestingModule({
      providers: [
        LiveSessionsService,
        { provide: PrismaClient, useValue: prisma },
        { provide: QueueOrderingService, useValue: {} },
        { provide: LiveSessionsEventService, useValue: { emit: vi.fn() } },
      ],
    }).compile();

    await module.get(LiveSessionsService).getHostQueue("host_1", "ls_1");

    const historyQuery = findMany.mock.calls.map((c) => c[0]).find((q) => q.where.status.in.includes("SKIPPED"));
    expect(historyQuery.where.status.in).toEqual(expect.arrayContaining(["MOVED_TO_HISTORY", "COMPLETED"]));
  });
});
