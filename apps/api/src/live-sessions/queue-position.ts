import { PrismaClient, QueueStatus } from "@platform/database";

/** A short pause between songs (host talking, loading the next one) */
export const GAP_SECONDS = 20;

export interface QueuePosition {
  /** 0 = in the host's player now, 1 = next up, … */
  position: number;
  songsAhead: number;
  /** Rough wait until it plays, in seconds (0 when it's in the player) */
  etaSeconds: number;
}

interface Row {
  id: string;
  status: string;
  playingAt: Date | null;
  durationSeconds: number;
}

/**
 * Where each waiting song sits in its live's queue (the host's order:
 * priority rank, then position), and a rough wait: the rest of the song in
 * the player plus every song ahead, with a short gap between each.
 */
export function positionsFor(rows: Row[], currentEntryId: string | null, now: Date): Map<string, QueuePosition> {
  const out = new Map<string, QueuePosition>();
  const current = rows.find((r) => r.id === currentEntryId) ?? rows.find((r) => r.status === QueueStatus.PLAYING) ?? null;
  let wait = 0;
  if (current) {
    out.set(current.id, { position: 0, songsAhead: 0, etaSeconds: 0 });
    const played = current.playingAt ? Math.max(0, (now.getTime() - current.playingAt.getTime()) / 1000) : 0;
    wait = Math.max(0, current.durationSeconds - played) + GAP_SECONDS;
  }
  let position = 0;
  for (const r of rows) {
    if (r === current || (r.status !== QueueStatus.QUEUED && r.status !== QueueStatus.NEXT)) continue;
    position += 1;
    out.set(r.id, { position, songsAhead: position - 1 + (current ? 1 : 0), etaSeconds: Math.round(wait) });
    wait += (r.durationSeconds || 180) + GAP_SECONDS;
  }
  return out;
}

/** Queue positions for every waiting or loaded song in these lives */
export async function queuePositions(
  prisma: PrismaClient,
  liveSessionIds: string[],
  now = new Date(),
): Promise<Map<string, QueuePosition>> {
  const all = new Map<string, QueuePosition>();
  if (liveSessionIds.length === 0) return all;
  const [sessions, entries] = await Promise.all([
    prisma.liveSession.findMany({ where: { id: { in: liveSessionIds } }, select: { id: true, currentQueueEntryId: true } }),
    prisma.queueEntry.findMany({
      where: {
        liveSessionId: { in: liveSessionIds },
        status: { in: [QueueStatus.QUEUED, QueueStatus.NEXT, QueueStatus.PLAYING] },
      },
      orderBy: [{ priorityRank: "desc" }, { sortOrder: "asc" }],
      select: {
        id: true,
        liveSessionId: true,
        status: true,
        playingAt: true,
        submission: {
          select: {
            trackSnapshot: { select: { durationSeconds: true } },
            sourceTrack: { select: { durationSeconds: true } },
          },
        },
      },
    }),
  ]);
  for (const s of sessions) {
    const rows = entries
      .filter((e) => e.liveSessionId === s.id)
      .map((e) => ({
        id: e.id,
        status: e.status,
        playingAt: e.playingAt,
        durationSeconds: e.submission.trackSnapshot?.durationSeconds ?? e.submission.sourceTrack?.durationSeconds ?? 0,
      }));
    for (const [id, p] of positionsFor(rows, s.currentQueueEntryId ?? null, now)) all.set(id, p);
  }
  return all;
}
