import { QueueStatus } from "@platform/types";

/** Songs still waiting (or loaded) when a broadcast ends. */
export const CARRY_OVER_STATUSES: QueueStatus[] = [QueueStatus.QUEUED, QueueStatus.NEXT, QueueStatus.PLAYING];

/** Statuses that make up a host's history. */
export const HISTORY_STATUSES: QueueStatus[] = [
  QueueStatus.MOVED_TO_HISTORY,
  QueueStatus.COMPLETED,
  QueueStatus.SKIPPED,
  QueueStatus.REMOVED,
  QueueStatus.REJECTED,
];

/**
 * Moves one queue entry (and its submission) from an earlier broadcast into
 * `toSessionId`. A paid tier is re-pointed at the same tier's snapshot in the
 * new broadcast when there is one, so it keeps sorting with that tier. The
 * entry remembers where it came from in `carryoverFromSessionId`.
 */
export async function adoptEntryIntoSession(
  tx: any,
  entry: { id: string; liveSessionId: string; submissionId: string; carryoverFromSessionId?: string | null },
  toSessionId: string,
  tierMap?: Map<string, { id: string; priorityRank: number }>,
) {
  if (entry.liveSessionId === toSessionId) return undefined;
  const map = tierMap ?? (await tierSnapshotMap(tx, toSessionId));
  const sub = await tx.submission.findUnique({
    where: { id: entry.submissionId },
    select: { priorityTierSnapshot: { select: { priorityTierId: true } } },
  });
  const newSnapshot = sub?.priorityTierSnapshot ? map.get(sub.priorityTierSnapshot.priorityTierId) : undefined;

  await tx.queueEntry.update({
    where: { id: entry.id },
    data: {
      liveSessionId: toSessionId,
      carryoverFromSessionId: entry.carryoverFromSessionId ?? entry.liveSessionId,
      // Ranks follow price and may have changed since the earlier broadcast
      ...(newSnapshot ? { priorityRank: newSnapshot.priorityRank } : {}),
    },
  });
  await tx.submission.update({
    where: { id: entry.submissionId },
    data: {
      liveSessionId: toSessionId,
      ...(newSnapshot ? { priorityTierSnapshotId: newSnapshot.id } : {}),
    },
  });
  /** The entry's rank in the new broadcast, if its tier's rank changed */
  return newSnapshot?.priorityRank;
}

/** priorityTierId → this broadcast's snapshot id */
async function tierSnapshotMap(
  tx: any,
  liveSessionId: string,
): Promise<Map<string, { id: string; priorityRank: number }>> {
  const snaps: { id: string; priorityTierId: string; priorityRank: number }[] =
    await tx.livePriorityTierSnapshot.findMany({
      where: { liveSessionId },
      select: { id: true, priorityTierId: true, priorityRank: true },
    });
  return new Map(snaps.map((s) => [s.priorityTierId, { id: s.id, priorityRank: s.priorityRank }]));
}

/**
 * Called when a host goes live: everything still in the queue from their
 * earlier broadcasts moves into the new one, in the same order. A song that
 * was loaded in the player stays loaded. Returns how many songs came across.
 */
export async function carryOverQueue(tx: any, stationId: string, newSessionId: string): Promise<number> {
  const entries: any[] = await tx.queueEntry.findMany({
    where: {
      liveSessionId: { not: newSessionId },
      liveSession: { stationId },
      status: { in: CARRY_OVER_STATUSES },
    },
    orderBy: [{ updatedAt: "desc" }],
  });
  if (!entries.length) return 0;

  const map = await tierSnapshotMap(tx, newSessionId);
  // A song left loaded starts its 120 s play timer again in the new live.
  // Otherwise the time between the two broadcasts counted as playback, and
  // skipping it straight away in the new live still counted as a play.
  const now = new Date();
  // Only one song can be loaded; if several old broadcasts left one, keep the newest
  let loaded: any = null;
  for (const entry of entries) {
    let status = entry.status;
    if (status === QueueStatus.PLAYING) {
      if (loaded) {
        status = QueueStatus.QUEUED;
      } else {
        loaded = entry;
      }
    }
    await adoptEntryIntoSession(tx, entry, newSessionId, map);
    if (entry.status === QueueStatus.PLAYING) {
      await tx.queueEntry.update({
        where: { id: entry.id },
        data: { status, loadedIntoPlayerAt: status === QueueStatus.PLAYING ? now : null },
      });
    } else if (status !== entry.status) {
      await tx.queueEntry.update({ where: { id: entry.id }, data: { status } });
    }
    if (status !== entry.status) {
      await tx.submission.update({ where: { id: entry.submissionId }, data: { currentQueueStatus: status } });
    }
  }
  if (loaded) {
    await tx.liveSession.update({
      where: { id: newSessionId },
      data: { currentQueueEntryId: loaded.id },
    });
  }
  return entries.length;
}
