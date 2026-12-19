import { NotFoundException } from "@nestjs/common";
import { LiveSessionStatus, PrismaClient, QueueStatus } from "@platform/database";
import type { LiveRecap, LiveRecapListItem } from "@platform/types";
import { liveInsights } from "./host-insights";

const PLAYED = [QueueStatus.MOVED_TO_HISTORY, QueueStatus.COMPLETED];
const PAID = ["SETTLED", "PARTIALLY_REFUNDED"] as const;
const WAITING = [QueueStatus.QUEUED, QueueStatus.NEXT];

const playedWhere = (liveSessionId: string) => ({
  liveSessionId,
  OR: [{ countedAsPlay: true }, { status: { in: PLAYED } }],
});

/** The host's recent finished lives, newest first */
export async function recentLives(prisma: PrismaClient, stationId: string, limit = 20): Promise<LiveRecapListItem[]> {
  const lives = await prisma.liveSession.findMany({
    where: { stationId, status: LiveSessionStatus.ENDED, startedAt: { not: null } },
    orderBy: { startedAt: "desc" },
    take: limit,
    select: { id: true, liveTitle: true, startedAt: true, endedAt: true },
  });
  const counts = await Promise.all(lives.map((l) => prisma.queueEntry.count({ where: playedWhere(l.id) })));
  return lives.map((l, i) => ({
    id: l.id,
    liveTitle: l.liveTitle,
    startedAt: l.startedAt!.toISOString(),
    endedAt: l.endedAt?.toISOString() ?? null,
    songsPlayed: counts[i],
  }));
}

/** How a live went: time on air, songs, artists, money in, new followers */
export async function liveRecap(prisma: PrismaClient, stationId: string, liveSessionId: string): Promise<LiveRecap> {
  const live = await prisma.liveSession.findFirst({
    where: { id: liveSessionId, stationId },
    select: { id: true, liveTitle: true, startedAt: true, endedAt: true, status: true },
  });
  if (!live) throw new NotFoundException("Live not found");
  const start = live.startedAt ?? new Date();
  const end = live.endedAt ?? new Date();

  const [played, submissions, payments, tips, newFollowers, stillWaiting, newerLive] = await Promise.all([
    prisma.queueEntry.findMany({
      where: playedWhere(live.id),
      orderBy: [{ countedPlayAt: "asc" }, { movedToHistoryAt: "asc" }],
      take: 200,
      select: {
        id: true,
        countedPlayAt: true,
        movedToHistoryAt: true,
        hostPickedAt: true,
        submission: {
          select: {
            isPriority: true,
            submittingUserId: true,
            trackSnapshot: { select: { songName: true, artistName: true } },
            sourceTrack: { select: { songName: true } },
            priorityTierSnapshot: { select: { name: true, colorSlot: true } },
          },
        },
      },
    }),
    prisma.submission.findMany({
      where: { liveSessionId: live.id, currentQueueStatus: { not: QueueStatus.AWAITING_PAYMENT } },
      select: { submittingUserId: true, isPriority: true },
    }),
    prisma.payment.findMany({
      where: { status: { in: [...PAID] as any }, submission: { liveSessionId: live.id } },
      select: { hostAllocationCents: true },
    }),
    prisma.tip.findMany({
      where: { liveSessionId: live.id, status: "SUCCEEDED" },
      select: { hostAllocationCents: true, refundedCents: true },
    }),
    prisma.stationFollow.count({ where: { stationId, createdAt: { gte: start, lte: end } } }),
    prisma.queueEntry.count({ where: { liveSessionId: live.id, status: { in: WAITING } } }),
    prisma.liveSession.findFirst({ where: { stationId, startedAt: { gt: start } }, select: { id: true } }),
  ]);

  const artists = new Set(submissions.map((s) => s.submittingUserId));
  // Extra numbers; the recap still shows if they can't be worked out
  const insights = await liveInsights(prisma, stationId, { id: live.id, start, end }).catch(() => undefined);
  return {
    insights,
    id: live.id,
    liveTitle: live.liveTitle,
    startedAt: start.toISOString(),
    endedAt: live.endedAt?.toISOString() ?? null,
    isOnAir: live.status !== LiveSessionStatus.ENDED,
    minutesOnAir: Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000)),
    songsPlayed: played.length,
    songsSubmitted: submissions.length,
    prioritySongs: submissions.filter((s) => s.isPriority).length,
    artists: artists.size,
    priorityEarnedCents: payments.reduce((a, p) => a + p.hostAllocationCents, 0),
    tipCount: tips.length,
    tipsEarnedCents: tips.reduce((a, t) => a + Math.max(0, t.hostAllocationCents - t.refundedCents), 0),
    newFollowers,
    // Waiting songs move into your next live, so this only means something until then
    leftWaiting: newerLive ? null : stillWaiting,
    played: played.map((e) => ({
      id: e.id,
      songName: e.submission.trackSnapshot?.songName || e.submission.sourceTrack?.songName || "Untitled Track",
      artistName: e.submission.trackSnapshot?.artistName || "Unknown Artist",
      tierName: e.submission.isPriority ? e.submission.priorityTierSnapshot?.name || "Priority" : null,
      colorSlot: e.submission.priorityTierSnapshot?.colorSlot ?? null,
      playedAt: (e.countedPlayAt ?? e.movedToHistoryAt)?.toISOString() ?? null,
      hostPick: Boolean(e.hostPickedAt),
    })),
  };
}
