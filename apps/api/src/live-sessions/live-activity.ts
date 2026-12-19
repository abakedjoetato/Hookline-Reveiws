import { PrismaClient } from "@platform/database";
import type { LiveActivityItem, LiveActivityResponse } from "@platform/types";

/** Queue event types shown in the activity feed, and how each reads */
const SHOWN = new Set([
  "SUBMIT",
  "TIER_UPGRADE",
  "SONG_CHANGED",
  "PLAY",
  "PLAYED",
  "SKIP",
  "REMOVE",
  "ADMIN_REMOVE",
  "MAKE_NEXT",
  "BACK_TO_QUEUE",
  "REQUEUED",
  "TIER_CHANGED",
  "REORDERED",
  "PASSED_IN",
  "PASSED_OUT",
]);

/**
 * What happened in a live, newest first, from the queue event log: songs
 * sent, paid, boosted, played, skipped and removed, and who did it (host,
 * moderator, artist or TheQueue itself). For the host's Activity tab and
 * the moderators' action log.
 */
export async function liveActivity(
  prisma: PrismaClient,
  sessionId: string,
  opts: { limit?: number; before?: number; moderatorsOnly?: boolean } = {},
): Promise<LiveActivityResponse> {
  const limit = Math.min(Math.max(opts.limit ?? 60, 1), 200);
  const session = await prisma.liveSession.findUnique({
    where: { id: sessionId },
    select: { hostId: true, stationId: true },
  });
  if (!session) return { items: [], hasMore: false };
  const mods = await prisma.stationModerator.findMany({
    where: { stationId: session.stationId },
    select: { userId: true },
  });
  const modIds = new Set(mods.map((m) => m.userId));
  if (opts.moderatorsOnly && modIds.size === 0) return { items: [], hasMore: false };

  const rows = await prisma.queueEvent.findMany({
    where: {
      liveSessionId: sessionId,
      eventType: { in: [...SHOWN] },
      ...(opts.before !== undefined && Number.isFinite(opts.before) ? { eventSequence: { lt: opts.before } } : {}),
      ...(opts.moderatorsOnly ? { actingUserId: { in: [...modIds] } } : {}),
    },
    orderBy: { eventSequence: "desc" },
    take: limit + 1,
    select: {
      eventSequence: true,
      eventType: true,
      actingUserId: true,
      createdAt: true,
      queueEntryId: true,
      queueEntry: {
        select: {
          submission: {
            select: {
              submittingUserId: true,
              submittingUser: { select: { displayName: true } },
              trackSnapshot: { select: { songName: true, artistName: true } },
            },
          },
        },
      },
    },
  });

  const actorIds = [...new Set(rows.map((r) => r.actingUserId).filter((id): id is string => Boolean(id)))];
  const names = new Map(
    (
      await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, displayName: true } })
    ).map((u) => [u.id, u.displayName]),
  );

  const items = rows.slice(0, limit).map((r): LiveActivityItem => {
    const sub = r.queueEntry?.submission;
    const actor: LiveActivityItem["actor"] = !r.actingUserId
      ? "system"
      : r.actingUserId === session.hostId
        ? "host"
        : modIds.has(r.actingUserId)
          ? "moderator"
          : r.actingUserId === sub?.submittingUserId
            ? "artist"
            : "someone";
    return {
      sequence: r.eventSequence,
      type: r.eventType,
      at: r.createdAt.toISOString(),
      entryId: r.queueEntryId,
      songName: sub?.trackSnapshot?.songName ?? "A song",
      artistName: sub?.trackSnapshot?.artistName ?? null,
      submitterName: sub?.submittingUser?.displayName ?? null,
      actor,
      actorName: r.actingUserId ? names.get(r.actingUserId) ?? null : null,
    };
  });
  return { items, hasMore: rows.length > limit };
}
