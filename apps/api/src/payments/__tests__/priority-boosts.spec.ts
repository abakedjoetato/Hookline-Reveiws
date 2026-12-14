import { describe, it, expect, vi } from "vitest";
import { applyPriorityBoosts } from "../priority-boosts";

const tier = { id: "tierGold", name: "Gold", priorityRank: 20 };
const ordering = {
  calculateNewSortOrder: vi.fn().mockReturnValue({ midpoint: 5000, needsRebalance: false }),
  generateRebalanceUpdates: vi.fn(),
};
const entry = (id: string, over: any = {}) => ({
  id,
  liveSessionId: "live1",
  status: "QUEUED",
  priorityRank: 0,
  submissionId: `sub-${id}`,
  submission: { isPriority: false },
  ...over,
});

function makeTx(boosts: any[], entries: Record<string, any>, freeLine: any[]) {
  return {
    priorityBoost: { findMany: vi.fn().mockResolvedValue(boosts), update: vi.fn() },
    livePriorityTierSnapshot: { findUnique: vi.fn().mockResolvedValue(tier) },
    queueEntry: {
      findUnique: vi.fn(async ({ where }: any) => entries[where.id] ?? null),
      findMany: vi.fn(async ({ where }: any) =>
        where.priorityRank !== undefined ? [] : freeLine.filter((e) => !(where.id?.notIn ?? []).includes(e.id)),
      ),
      update: vi.fn(),
    },
    submission: { update: vi.fn() },
    liveSession: { update: vi.fn().mockResolvedValue({ lastEventSequence: 1 }) },
    queueEvent: { create: vi.fn() },
  };
}

const boost = (id: string, kind: string, target: string | null = null) => ({
  id,
  kind,
  targetQueueEntryId: target,
  paymentId: "pay1",
  liveSessionId: "live1",
  tierSnapshotId: "tierGold",
  buyerUserId: "buyer",
});

describe("Priority slots used on other songs", () => {
  it("lifts a picked queued song and a random free-line song into the tier", async () => {
    const tx: any = makeTx(
      [boost("b1", "QUEUE_PICK", "q1"), boost("b2", "RANDOM_FREE_LINE")],
      { q1: entry("q1") },
      [entry("f1"), entry("f2")],
    );
    const moved = await applyPriorityBoosts(tx, ordering as any, "pay1", () => 0.99).catch((e) => {
      throw e;
    });
    expect(moved).toBe(2);
    expect(tx.submission.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "sub-q1" }, data: expect.objectContaining({ isPriority: true, priorityTierSnapshotId: "tierGold" }) }),
    );
    expect(tx.queueEntry.update).toHaveBeenCalledWith({ where: { id: "q1" }, data: { priorityRank: 20, sortOrder: 5000 } });
    // Random pick: the last free-line song with random()=0.99
    expect(tx.priorityBoost.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "b2" }, data: expect.objectContaining({ status: "APPLIED", appliedQueueEntryId: "f2" }) }));
    expect(tx.liveSession.update).toHaveBeenCalled();
  });

  it("leaves songs already at that tier or higher, or no longer waiting, where they are", async () => {
    const tx: any = makeTx(
      [boost("b1", "QUEUE_PICK", "q1"), boost("b2", "QUEUE_PICK", "q2")],
      { q1: entry("q1", { priorityRank: 30 }), q2: entry("q2", { status: "MOVED_TO_HISTORY" }) },
      [],
    );
    expect(await applyPriorityBoosts(tx, ordering as any, "pay1")).toBe(0);
    const reasons = tx.priorityBoost.update.mock.calls.map((c: any) => c[0].data.skipReason);
    expect(reasons).toEqual(["The song was already in Gold or higher", "The song had already played or left the queue"]);
    expect(tx.submission.update).not.toHaveBeenCalled();
  });

  it("never picks the buyer's own free-line songs at random", async () => {
    const mine = entry("mine", { submission: { isPriority: false, submittingUserId: "buyer" } });
    const tx: any = makeTx([boost("b1", "RANDOM_FREE_LINE")], {}, [mine]);
    expect(await applyPriorityBoosts(tx, ordering as any, "pay1", () => 0)).toBe(0);
    expect(tx.priorityBoost.update.mock.calls[0][0].data.skipReason).toBe("The free line was empty");
  });

  it("skips a random slot when the free line is empty, and never picks the same song twice", async () => {
    const tx: any = makeTx([boost("b1", "RANDOM_FREE_LINE"), boost("b2", "RANDOM_FREE_LINE")], {}, [entry("f1")]);
    expect(await applyPriorityBoosts(tx, ordering as any, "pay1", () => 0)).toBe(1);
    const second = tx.priorityBoost.update.mock.calls[1][0];
    expect(second).toMatchObject({ where: { id: "b2" }, data: { status: "SKIPPED", skipReason: "The free line was empty" } });
  });
});
