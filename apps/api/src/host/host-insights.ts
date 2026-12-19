import { LiveSessionStatus, PrismaClient, QueueStatus } from "@platform/database";
import type { HostInsights, LiveRecapInsights } from "@platform/types";

const PAID = ["SETTLED", "PARTIALLY_REFUNDED"] as const;
const PLAYED = [QueueStatus.MOVED_TO_HISTORY, QueueStatus.COMPLETED];
const QUARTER_MS = 15 * 60 * 1000;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * The deeper numbers for one live: skips, how long songs waited, songs per
 * hour, free vs paid plays, returning artists, and when songs came in.
 */
export async function liveInsights(
  prisma: PrismaClient,
  stationId: string,
  live: { id: string; start: Date; end: Date },
): Promise<LiveRecapInsights> {
  const [entries, submissions, plays] = await Promise.all([
    prisma.queueEntry.findMany({
      where: { liveSessionId: live.id },
      select: {
        id: true,
        status: true,
        countedAsPlay: true,
        createdAt: true,
        submission: { select: { isPriority: true } },
      },
    }),
    prisma.submission.findMany({
      where: { liveSessionId: live.id, currentQueueStatus: { not: QueueStatus.AWAITING_PAYMENT } },
      select: { submittingUserId: true, submittedAt: true },
    }),
    prisma.queueEvent.findMany({
      where: { liveSessionId: live.id, eventType: "PLAY" },
      orderBy: { eventSequence: "asc" },
      select: { queueEntryId: true, createdAt: true },
    }),
  ]);

  const played = entries.filter((e) => e.countedAsPlay || PLAYED.includes(e.status as any));
  const firstPlay = new Map<string, Date>();
  for (const p of plays) if (!firstPlay.has(p.queueEntryId)) firstPlay.set(p.queueEntryId, p.createdAt);
  const waits = played
    .map((e) => {
      const at = firstPlay.get(e.id);
      return at ? Math.max(0, (at.getTime() - e.createdAt.getTime()) / 60000) : null;
    })
    .filter((w): w is number => w !== null);

  const artists = [...new Set(submissions.map((s) => s.submittingUserId))];
  const returning = artists.length
    ? (
        await prisma.submission.findMany({
          where: {
            submittingUserId: { in: artists },
            liveSession: { stationId, startedAt: { lt: live.start } },
          },
          distinct: ["submittingUserId"],
          select: { submittingUserId: true },
        })
      ).length
    : 0;

  const buckets = Math.min(48, Math.max(1, Math.ceil((live.end.getTime() - live.start.getTime()) / QUARTER_MS)));
  const sentByQuarterHour = new Array<number>(buckets).fill(0);
  for (const s of submissions) {
    const i = Math.floor((s.submittedAt.getTime() - live.start.getTime()) / QUARTER_MS);
    if (i >= 0 && i < buckets) sentByQuarterHour[i]!++;
  }

  const hoursOnAir = Math.max((live.end.getTime() - live.start.getTime()) / 3600000, 1 / 60);
  return {
    skipped: entries.filter((e) => e.status === QueueStatus.SKIPPED).length,
    avgWaitMinutes: waits.length ? round1(waits.reduce((a, b) => a + b, 0) / waits.length) : null,
    longestWaitMinutes: waits.length ? Math.round(Math.max(...waits)) : null,
    songsPerHour: round1(played.length / hoursOnAir),
    freePlayed: played.filter((e) => !e.submission.isPriority).length,
    paidPlayed: played.filter((e) => e.submission.isPriority).length,
    returningArtists: returning,
    newArtists: artists.length - returning,
    sentByQuarterHour,
  };
}

/** Your lives over the last N days, with totals, averages and your best day */
export async function hostInsights(prisma: PrismaClient, stationId: string, days = 30, now = new Date()): Promise<HostInsights> {
  const since = new Date(now.getTime() - days * 24 * 3600000);
  const lives = await prisma.liveSession.findMany({
    where: { stationId, status: LiveSessionStatus.ENDED, startedAt: { gte: since } },
    orderBy: { startedAt: "asc" },
    take: 60,
    select: { id: true, liveTitle: true, startedAt: true, endedAt: true },
  });
  const rows = await Promise.all(
    lives.map(async (l) => {
      const [songsPlayed, payments, tips, artists] = await Promise.all([
        prisma.queueEntry.count({
          where: { liveSessionId: l.id, OR: [{ countedAsPlay: true }, { status: { in: PLAYED } }] },
        }),
        prisma.payment.aggregate({
          where: { status: { in: [...PAID] as any }, submission: { liveSessionId: l.id } },
          _sum: { hostAllocationCents: true },
        }),
        prisma.tip.findMany({
          where: { liveSessionId: l.id, status: "SUCCEEDED" },
          select: { hostAllocationCents: true, refundedCents: true },
        }),
        prisma.submission.findMany({
          where: { liveSessionId: l.id },
          distinct: ["submittingUserId"],
          select: { submittingUserId: true },
        }),
      ]);
      const start = l.startedAt!;
      const end = l.endedAt ?? start;
      return {
        id: l.id,
        liveTitle: l.liveTitle,
        startedAt: start.toISOString(),
        minutesOnAir: Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000)),
        songsPlayed,
        earnedCents:
          (payments._sum.hostAllocationCents ?? 0) +
          tips.reduce((a, t) => a + Math.max(0, t.hostAllocationCents - t.refundedCents), 0),
        artists: artists.length,
      };
    }),
  );

  const sum = (k: "minutesOnAir" | "songsPlayed" | "earnedCents" | "artists") => rows.reduce((a, r) => a + r[k], 0);
  const n = rows.length;
  // Best weekday: most songs played per live on that day (at least one live)
  const byDay = new Map<number, { lives: number; songs: number }>();
  for (const r of rows) {
    const d = new Date(r.startedAt).getUTCDay();
    const cur = byDay.get(d) ?? { lives: 0, songs: 0 };
    byDay.set(d, { lives: cur.lives + 1, songs: cur.songs + r.songsPlayed });
  }
  let best: { day: number; avg: number } | null = null;
  for (const [day, v] of byDay) {
    const avg = v.songs / v.lives;
    if (!best || avg > best.avg) best = { day, avg };
  }

  return {
    days,
    lives: rows,
    totals: {
      lives: n,
      minutesOnAir: sum("minutesOnAir"),
      songsPlayed: sum("songsPlayed"),
      earnedCents: sum("earnedCents"),
    },
    perLive: n
      ? {
          minutesOnAir: Math.round(sum("minutesOnAir") / n),
          songsPlayed: round1(sum("songsPlayed") / n),
          earnedCents: Math.round(sum("earnedCents") / n),
          artists: round1(sum("artists") / n),
        }
      : null,
    bestWeekday: best && byDay.size > 1 ? { day: WEEKDAYS[best.day]!, songsPerLive: round1(best.avg) } : null,
  };
}
