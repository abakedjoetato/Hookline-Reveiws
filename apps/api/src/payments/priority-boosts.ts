import { QueueStatus } from "@platform/database";
import { OWNERSHIP_INCLUDE, ownsSong } from "../submissions/song-ownership";
import { appendQueueEvent } from "../live-sessions/queue-events";
import { ReorderIntent } from "../live-sessions/dto/live-session.dto";
import type { QueueOrderingService } from "../live-sessions/queue-ordering/queue-ordering.service";

const WAITING = [QueueStatus.QUEUED, QueueStatus.NEXT];

/**
 * When a multi-song priority purchase is paid, its other slots lift songs
 * already waiting: one the buyer picked from the queue, or a random free-line
 * song. A song already at that tier or higher (or no longer waiting) stays
 * put, and the slot is marked skipped with the reason.
 * Returns how many songs moved.
 */
export async function applyPriorityBoosts(
  tx: any,
  ordering: Pick<QueueOrderingService, "calculateNewSortOrder" | "generateRebalanceUpdates">,
  paymentId: string,
  random: () => number = Math.random,
): Promise<number> {
  const boosts = await tx.priorityBoost.findMany({
    where: { paymentId, status: "PENDING" },
    orderBy: [{ kind: "asc" }, { createdAt: "asc" }], // queue picks first, then random ones
  });
  if (!boosts.length) return 0;

  let moved = 0;
  const used = new Set<string>();
  for (const boost of boosts) {
    const tier = await tx.livePriorityTierSnapshot.findUnique({ where: { id: boost.tierSnapshotId } });
    const skip = (reason: string) =>
      tx.priorityBoost.update({ where: { id: boost.id }, data: { status: "SKIPPED", skipReason: reason, appliedAt: new Date() } });
    if (!tier) {
      await skip("That tier no longer exists");
      continue;
    }

    let entry: any;
    if (boost.kind === "QUEUE_PICK") {
      entry = await tx.queueEntry.findUnique({
        where: { id: boost.targetQueueEntryId },
        include: { submission: { include: OWNERSHIP_INCLUDE } },
      });
      if (!entry || entry.liveSessionId !== boost.liveSessionId || !WAITING.includes(entry.status)) {
        await skip("The song had already played or left the queue");
        continue;
      }
      if (entry.priorityRank >= tier.priorityRank) {
        await skip(`The song was already in ${tier.name} or higher`);
        continue;
      }
    } else {
      const free = (
        await tx.queueEntry.findMany({
          where: {
            liveSessionId: boost.liveSessionId,
            status: { in: WAITING },
            submission: { isPriority: false },
            id: { notIn: [...used] },
          },
          include: { submission: { include: OWNERSHIP_INCLUDE } },
        })
      ).filter((e: any) => !ownsSong(boost.buyerUserId, e.submission)); // never the buyer's own songs
      if (!free.length) {
        await skip("The free line was empty");
        continue;
      }
      entry = free[Math.floor(random() * free.length)];
    }
    used.add(entry.id);

    // Into the tier, at the back of that tier's line
    const destination = await tx.queueEntry.findMany({
      where: { liveSessionId: boost.liveSessionId, priorityRank: tier.priorityRank, status: { in: WAITING } },
      orderBy: { sortOrder: "asc" },
    });
    const { midpoint, needsRebalance } = ordering.calculateNewSortOrder(ReorderIntent.BOTTOM, destination, undefined);
    await tx.submission.update({
      where: { id: entry.submissionId },
      data: { isPriority: true, priorityTierSnapshotId: tier.id, priorityGrantedByHostAt: null, priorityGrantNote: null },
    });
    if (needsRebalance) {
      for (const u of ordering.generateRebalanceUpdates([...destination, entry])) {
        await tx.queueEntry.update({
          where: { id: u.id },
          data: { sortOrder: u.sortOrder, ...(u.id === entry.id ? { priorityRank: tier.priorityRank } : {}) },
        });
      }
    } else {
      await tx.queueEntry.update({ where: { id: entry.id }, data: { priorityRank: tier.priorityRank, sortOrder: midpoint! } });
    }
    await tx.priorityBoost.update({
      where: { id: boost.id },
      data: { status: "APPLIED", appliedQueueEntryId: entry.id, appliedAt: new Date() },
    });
    await appendQueueEvent(tx, {
      queueEntryId: entry.id,
      liveSessionId: boost.liveSessionId,
      actingUserId: boost.buyerUserId,
      eventType: "TIER_UPGRADE",
      newState: entry.status,
      reason:
        boost.kind !== "QUEUE_PICK"
          ? "Picked at random from the free line by a priority purchase"
          : entry.submission && ownsSong(boost.buyerUserId, entry.submission)
            ? "Moved up by the artist's own priority purchase"
            : "Boosted by another person's priority purchase",
    });
    moved += 1;
  }
  if (moved) {
    await tx.liveSession.update({ where: { id: boosts[0].liveSessionId }, data: { queueRevision: { increment: 1 } } });
  }
  return moved;
}

