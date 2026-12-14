import { PrismaClient, QueueStatus } from "@platform/database";
import type { OverlayAlert, OverlayUpNextItem } from "@platform/types";

/** How far back an alerts poll may reach (covers an OBS reload or a short outage) */
export const ALERT_LOOKBACK_MS = 2 * 60 * 1000;
const PAID = ["SETTLED", "PARTIALLY_REFUNDED"] as const;

/**
 * Where the alerts feed starts: the time the overlay last asked, but never
 * further back than two minutes, so a reloaded overlay doesn't replay old alerts.
 */
export function alertWindowStart(since: string | undefined, now: Date): Date {
  const floor = new Date(now.getTime() - ALERT_LOOKBACK_MS);
  const t = since ? new Date(since) : null;
  if (!t || Number.isNaN(t.getTime())) return now; // first load: only new alerts from here on
  return t < floor ? floor : t > now ? now : t;
}

/**
 * Tips and priority purchases for a station since `from`, oldest first.
 * Priority covers Stripe payments and priority the host granted for a payment
 * made elsewhere. The host's "Send test alert" shows as a TEST alert.
 */
export async function alertsSince(
  prisma: PrismaClient,
  station: { id: string; overlayTestAlertAt?: Date | null },
  from: Date,
  now: Date,
): Promise<OverlayAlert[]> {
  const window = { gt: from, lte: now };
  const [tips, payments, granted] = await Promise.all([
    prisma.tip.findMany({
      where: { stationId: station.id, status: "SUCCEEDED", succeededAt: window },
      orderBy: { succeededAt: "asc" },
      take: 20,
    }),
    prisma.payment.findMany({
      where: {
        status: { in: [...PAID] as any },
        settledAt: window,
        submission: { liveSession: { stationId: station.id } },
      },
      orderBy: { settledAt: "asc" },
      take: 20,
      include: {
        submission: {
          include: {
            trackSnapshot: true,
            sourceTrack: { include: { artistIdentity: true } },
            priorityTierSnapshot: true,
          },
        },
      },
    }),
    prisma.submission.findMany({
      where: { priorityGrantedByHostAt: window, liveSession: { stationId: station.id } },
      orderBy: { priorityGrantedByHostAt: "asc" },
      take: 20,
      include: {
        trackSnapshot: true,
        sourceTrack: { include: { artistIdentity: true } },
        priorityTierSnapshot: true,
      },
    }),
  ]);

  const song = (sub: any) => ({
    name: sub?.trackSnapshot?.artistName || sub?.sourceTrack?.artistIdentity?.artistName || "An artist",
    songName: sub?.trackSnapshot?.songName || sub?.sourceTrack?.songName || null,
    tierName: sub?.priorityTierSnapshot?.name || "Priority",
    colorSlot: sub?.priorityTierSnapshot?.colorSlot || null,
  });

  const alerts: OverlayAlert[] = [
    ...tips.map((t) => ({
      id: `tip-${t.id}`,
      kind: "TIP" as const,
      name: t.tipperName || "Someone",
      amountCents: t.amountCents,
      currency: t.currency,
      message: t.message,
      tierName: null,
      colorSlot: null,
      songName: null,
      at: (t.succeededAt ?? t.createdAt).toISOString(),
    })),
    ...payments
      .filter((p) => p.submission?.isPriority)
      .map((p) => ({
        id: `pay-${p.id}`,
        kind: "PRIORITY" as const,
        amountCents: p.grossAmountCents,
        currency: p.currency,
        message: null,
        ...song(p.submission),
        at: (p.settledAt ?? p.createdAt).toISOString(),
      })),
    ...granted.map((s) => ({
      id: `grant-${s.id}`,
      kind: "PRIORITY" as const,
      amountCents: null,
      currency: "USD",
      message: null,
      ...song(s),
      at: s.priorityGrantedByHostAt!.toISOString(),
    })),
  ];

  const test = station.overlayTestAlertAt;
  if (test && test > from && test <= now) {
    alerts.push({
      id: `test-${test.getTime()}`,
      kind: "TEST",
      name: "TheQueue",
      amountCents: 500,
      currency: "USD",
      message: "This is a test alert. Your overlay is working!",
      tierName: null,
      colorSlot: null,
      songName: null,
      at: test.toISOString(),
    });
  }

  return alerts.sort((a, b) => a.at.localeCompare(b.at));
}

export const UP_NEXT_MAX = 5;

/**
 * The songs after the one loaded in the player, in queue order. The overlay is
 * the host's own stream graphic, so it shows real titles and artists.
 */
export async function upNext(
  prisma: PrismaClient,
  liveSessionId: string,
  currentEntryId: string | null,
  count: number,
): Promise<{ items: OverlayUpNextItem[]; waiting: number }> {
  const where = {
    liveSessionId,
    status: { in: [QueueStatus.NEXT, QueueStatus.QUEUED] },
    ...(currentEntryId ? { id: { not: currentEntryId } } : {}),
  };
  const [entries, waiting] = await Promise.all([
    prisma.queueEntry.findMany({
      where,
      // Loaded-next first, then the queue's own order
      orderBy: [{ status: "asc" }, { priorityRank: "desc" }, { sortOrder: "asc" }],
      take: 40,
      include: {
        submission: {
          include: {
            trackSnapshot: true,
            sourceTrack: { include: { artistIdentity: true } },
            priorityTierSnapshot: true,
          },
        },
      },
    }),
    prisma.queueEntry.count({ where }),
  ]);
  const ordered = [
    ...entries.filter((e) => e.status === QueueStatus.NEXT),
    ...entries.filter((e) => e.status !== QueueStatus.NEXT),
  ];
  return {
    waiting,
    items: ordered.slice(0, Math.max(1, Math.min(UP_NEXT_MAX, count))).map((e) => {
      const sub = e.submission;
      return {
        id: e.id,
        songName: sub.trackSnapshot?.songName || sub.sourceTrack?.songName || "Untitled Track",
        artistName: sub.trackSnapshot?.artistName || sub.sourceTrack?.artistIdentity?.artistName || "Unknown Artist",
        isPriority: sub.isPriority,
        tierName: sub.isPriority ? sub.priorityTierSnapshot?.name || "Priority" : "Free line",
        colorSlot: sub.priorityTierSnapshot?.colorSlot || "FREE_LINE",
      };
    }),
  };
}
