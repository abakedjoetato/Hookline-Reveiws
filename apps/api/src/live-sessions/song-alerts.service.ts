import { Injectable, Logger } from "@nestjs/common";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { LiveSessionStatus, QueueStatus } from "@platform/types";
import { SONG_ALERTS_KEY } from "@platform/validation";

export type SongAlertKind = "SONG_UP_NEXT" | "SONG_PLAYING" | "SONG_PLAYED" | "SONG_SKIPPED";

/** User preference key for each artist's own switch (on unless set to "false") */
export const SONG_ALERTS_PREF = "songAlerts";

const quote = (s: string) => `“${s.length > 80 ? `${s.slice(0, 79)}…` : s}”`;

/** What each alert says, in the bell */
export function songAlertText(kind: SongAlertKind, song: string, station: string) {
  switch (kind) {
    case "SONG_UP_NEXT":
      return { title: `You're up next on ${station}`, body: `${quote(song)} plays after the current song.` };
    case "SONG_PLAYING":
      return { title: `Your song is playing on ${station}`, body: `${quote(song)} is on now.` };
    case "SONG_PLAYED":
      return { title: `Your song was played on ${station}`, body: `${quote(song)} finished playing.` };
    case "SONG_SKIPPED":
      return { title: `Your song was skipped on ${station}`, body: `${quote(song)} was skipped this time.` };
  }
}

/**
 * Bell alerts for artists about their own songs: up next, playing, played
 * and skipped. The host can turn them off for the station, and each artist
 * can turn them off for themselves. Each alert is sent once per song in a
 * queue, so calling this again after any change is safe.
 */
@Injectable()
export class SongAlertsService {
  private readonly logger = new Logger(SongAlertsService.name);

  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Call after a host action. `leftEntryId` is a song that may just have left
   * the player or the queue: it gets "played" if it went to history, or
   * "skipped" if it was skipped. Never throws: an alert that fails must not
   * undo or slow the host's action.
   */
  async afterChange(sessionId: string, leftEntryId?: string | null): Promise<number> {
    try {
      return await this.send(sessionId, leftEntryId ?? undefined);
    } catch (e) {
      this.logger.warn(`Song alerts for ${sessionId} failed: ${e}`);
      return 0;
    }
  }

  private async send(sessionId: string, leftEntryId?: string): Promise<number> {
    const session = await this.prisma.liveSession.findUnique({
      where: { id: sessionId },
      select: {
        status: true,
        hostId: true,
        stationId: true,
        currentQueueEntryId: true,
        station: { select: { slug: true, stationName: true, host: { select: { publicHostName: true } } } },
      },
    });
    if (!session) return 0;
    const off = await this.prisma.stationSetting.findUnique({
      where: { stationId_key: { stationId: session.stationId, key: SONG_ALERTS_KEY } },
    });
    if (off?.value === "false") return 0;

    const wanted: { entryId: string; kind: SongAlertKind }[] = [];
    if (leftEntryId) {
      const left = await this.prisma.queueEntry.findUnique({ where: { id: leftEntryId }, select: { status: true } });
      if (left?.status === QueueStatus.MOVED_TO_HISTORY) wanted.push({ entryId: leftEntryId, kind: "SONG_PLAYED" });
      else if (left?.status === QueueStatus.SKIPPED) wanted.push({ entryId: leftEntryId, kind: "SONG_SKIPPED" });
    }
    const onAir = session.status === LiveSessionStatus.LIVE || session.status === LiveSessionStatus.PAUSED;
    if (onAir) {
      if (session.currentQueueEntryId) wanted.push({ entryId: session.currentQueueEntryId, kind: "SONG_PLAYING" });
      const next =
        (await this.prisma.queueEntry.findFirst({
          where: { liveSessionId: sessionId, status: QueueStatus.NEXT },
          select: { id: true },
        })) ??
        (await this.prisma.queueEntry.findFirst({
          where: { liveSessionId: sessionId, status: QueueStatus.QUEUED },
          orderBy: [{ priorityRank: "desc" }, { sortOrder: "asc" }],
          select: { id: true },
        }));
      // "Up next" only means something while a song is on
      if (next && session.currentQueueEntryId) wanted.push({ entryId: next.id, kind: "SONG_UP_NEXT" });
    }
    if (!wanted.length) return 0;

    const entries = await this.prisma.queueEntry.findMany({
      where: { id: { in: wanted.map((w) => w.entryId) }, liveSessionId: sessionId },
      select: {
        id: true,
        submission: {
          select: {
            submittingUserId: true,
            trackSnapshot: { select: { songName: true } },
            sourceTrack: { select: { songName: true } },
          },
        },
      },
    });
    const byId = new Map(entries.map((e) => [e.id, e]));
    const userIds = [...new Set(entries.map((e) => e.submission.submittingUserId))];
    const optedOut = new Set(
      (
        await this.prisma.userPreference.findMany({
          where: { userId: { in: userIds }, key: SONG_ALERTS_PREF, value: "false" },
          select: { userId: true },
        })
      ).map((p) => p.userId),
    );

    const station = session.station.host.publicHostName || session.station.stationName;
    const rows = wanted.flatMap(({ entryId, kind }) => {
      const entry = byId.get(entryId);
      if (!entry) return [];
      const userId = entry.submission.submittingUserId;
      // The host's own songs in their own queue need no alert
      if (userId === session.hostId || optedOut.has(userId)) return [];
      const song = entry.submission.trackSnapshot?.songName || entry.submission.sourceTrack?.songName || "Your song";
      const text = songAlertText(kind, song, station);
      return [
        {
          id: generateUuidV7(),
          userId,
          kind,
          stationId: session.stationId,
          refId: entryId,
          title: text.title.slice(0, 120),
          body: text.body.slice(0, 240),
          url: `/${session.station.slug}`,
        },
      ];
    });
    if (!rows.length) return 0;
    const res = await this.prisma.userNotification.createMany({ data: rows, skipDuplicates: true });
    return res.count;
  }
}
