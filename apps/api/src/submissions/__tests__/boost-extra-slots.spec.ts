import { describe, it, expect, vi, beforeEach } from "vitest";
import { SubmissionsService } from "../submissions.service";

/**
 * Boosting someone's song with a multi-song tier: what the other slots can be.
 */
const waiting = (id: string, ownerId: string, over: any = {}) => ({
  id,
  liveSessionId: "ls_1",
  status: "QUEUED",
  submission: { submittingUserId: ownerId, artistIdentity: { userId: ownerId, deletedAt: null }, sourceTrack: null },
  ...over,
});

describe("Boost: extra slots of a multi-song tier", () => {
  let prisma: any;
  let service: SubmissionsService;
  const slots = (trackCount: number, dto: any, mode: "own" | "boost" = "boost") =>
    (service as any).boostExtraSlots("u_buyer", "sub_boosted", trackCount, dto, mode);

  beforeEach(() => {
    prisma = {
      submission: { findUnique: vi.fn().mockResolvedValue({ liveSessionId: "ls_1", queueEntry: { id: "qe_boosted" } }) },
      queueEntry: {
        findMany: vi.fn().mockResolvedValue([
          waiting("qe_a", "u_other"),
          waiting("qe_mine", "u_buyer"),
          waiting("qe_played", "u_other", { status: "PLAYED" }),
          waiting("qe_elsewhere", "u_other", { liveSessionId: "ls_2" }),
          waiting("qe_boosted", "u_other"),
        ]),
      },
    };
    service = new SubmissionsService(prisma, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
  });

  it("one-song tiers take no extra slots", async () => {
    await expect(slots(1, {})).resolves.toEqual([]);
    await expect(slots(1, { randomFreeLineCount: 1 })).rejects.toThrow("one song");
  });

  it("fills slots with picked songs and random free-line songs", async () => {
    await expect(slots(3, { boostQueueEntryIds: ["qe_a"], randomFreeLineCount: 1 })).resolves.toEqual([
      { kind: "QUEUE_PICK", targetQueueEntryId: "qe_a" },
      { kind: "RANDOM_FREE_LINE", targetQueueEntryId: null },
    ]);
  });

  it("needs a confirmation to leave slots empty", async () => {
    await expect(slots(3, { boostQueueEntryIds: ["qe_a"] })).rejects.toThrow("confirm leaving them empty");
    await expect(slots(3, { boostQueueEntryIds: ["qe_a"], confirmEmptySlots: true })).resolves.toHaveLength(1);
    await expect(slots(2, { confirmEmptySlots: true })).resolves.toEqual([]);
  });

  it("won't take more songs than the tier covers", async () => {
    await expect(slots(2, { boostQueueEntryIds: ["qe_a"], randomFreeLineCount: 1 })).rejects.toThrow("up to 1 more");
  });

  it("turns away your own songs, the boosted song, and songs not waiting in this live", async () => {
    await expect(slots(2, { boostQueueEntryIds: ["qe_mine"] })).rejects.toThrow("other people's songs");
    await expect(slots(2, { boostQueueEntryIds: ["qe_boosted"] })).rejects.toThrow("already the one");
    await expect(slots(2, { boostQueueEntryIds: ["qe_played"] })).rejects.toThrow("isn't waiting");
    await expect(slots(2, { boostQueueEntryIds: ["qe_elsewhere"] })).rejects.toThrow("isn't waiting");
  });

  it("moving your own song up stays one song per tier", async () => {
    await expect(slots(3, { randomFreeLineCount: 2 }, "own")).rejects.toThrow("one song");
    await expect(slots(3, {}, "own")).resolves.toEqual([]);
  });
});
