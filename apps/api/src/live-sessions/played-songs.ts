import { FREE_LINE_ID, MAX_PLAYED_SHOWN, QueueStatus } from "@platform/types";
import type { StationPlayedResponse } from "@platform/types";
import type { PrismaClient } from "@platform/database";
import { lineIdOf } from "./public-lines";

interface ViewSettings {
  publicQueueVisibilityMode: string;
  showSongNamePublicly: boolean;
  showArtistNamePublicly: boolean;
  showTierPublicly: boolean;
  showCurrentTrackPublicly: boolean;
  showRecentlyPlayedPublicly: boolean;
}

/** What the host lets listeners see of their songs (Station settings → Public queue) */
export function publicView(station: Partial<ViewSettings> | null | undefined) {
  const mode = station?.publicQueueVisibilityMode ?? "SHOW_FULL_TRACK_INFORMATION";
  const showSong = mode === "SHOW_FULL_TRACK_INFORMATION" && (station?.showSongNamePublicly ?? true);
  const showArtist = mode !== "SHOW_POSITION_ONLY" && (station?.showArtistNamePublicly ?? true);
  const hidden = mode === "HIDE_PUBLIC_QUEUE";
  return {
    hidden,
    showSong,
    showArtist,
    showTier: station?.showTierPublicly ?? true,
    showCurrent: station?.showCurrentTrackPublicly ?? true,
    // With neither names nor titles there's nothing to list
    showPlayed: !hidden && (showSong || showArtist) && (station?.showRecentlyPlayedPublicly ?? true),
  };
}

const nothing = (live: boolean): StationPlayedResponse => ({ live, startedAt: null, songs: [], total: 0, lines: [] });

/**
 * The songs played in one live, newest first, under the same privacy choices
 * as the public queue. Skipped and removed songs aren't in it, and clearing
 * the station's history clears it.
 */
export async function playedIn(prisma: PrismaClient, liveSessionId: string | null, live: boolean): Promise<StationPlayedResponse> {
  const session = liveSessionId
    ? await prisma.liveSession.findUnique({
        where: { id: liveSessionId },
        select: { startedAt: true, station: true },
      })
    : null;
  const view = publicView(session?.station);
  if (!session || !view.showPlayed) return nothing(live);

  const clearedAt = session.station?.historyClearedAt;
  const where = {
    liveSessionId: liveSessionId!,
    status: { in: [QueueStatus.MOVED_TO_HISTORY, QueueStatus.COMPLETED] },
    movedToHistoryAt: clearedAt ? { gt: clearedAt } : { not: null },
  };
  const [rows, total, tiers] = await Promise.all([
    prisma.queueEntry.findMany({
      where,
      orderBy: { movedToHistoryAt: "desc" },
      take: MAX_PLAYED_SHOWN,
      select: {
        id: true,
        movedToHistoryAt: true,
        hostPickedAt: true,
        submission: {
          select: {
            isPriority: true,
            priorityTierSnapshotId: true,
            trackSnapshot: { select: { songName: true, artistName: true } },
            sourceTrack: { select: { songName: true, artistIdentity: { select: { artistName: true } } } },
          },
        },
      },
    }),
    prisma.queueEntry.count({ where }),
    prisma.livePriorityTierSnapshot.findMany({
      where: { liveSessionId: liveSessionId! },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, name: true, colorSlot: true },
    }),
  ]);

  return {
    live,
    startedAt: session.startedAt?.toISOString() ?? null,
    total,
    songs: rows.map((r) => {
      const { trackSnapshot: snap, sourceTrack: track } = r.submission;
      return {
        id: r.id,
        songName: view.showSong ? snap?.songName || track?.songName || "Untitled Track" : null,
        artistName: view.showArtist ? snap?.artistName || track?.artistIdentity?.artistName || "Unknown Artist" : null,
        lineId: view.showTier ? lineIdOf(r.submission) : null,
        playedAt: r.movedToHistoryAt!.toISOString(),
        picked: Boolean(r.hostPickedAt),
      };
    }),
    lines: view.showTier ? [...tiers, { id: FREE_LINE_ID, name: "Free line", colorSlot: "FREE_LINE" }] : [],
  };
}
