import { queuePositions } from "./queue-position";
import { LiveAudioService } from "./live-audio.service";
import { ownedSongsWhere, ownsSong } from "../submissions/song-ownership";

import { ARTWORK_FILES_SELECT, pickArtworkKey, type ArtworkFiles } from "../common/artwork-key";
import { artLink } from "../common/art-link";

/** A song's credits for the host, as the artist listed them */
function songCredits(rows?: { creditName: string; role: string }[] | null): import("@platform/types").SongCredit[] {
  return (rows ?? []).map((c) => ({ name: c.creditName, role: c.role as import("@platform/types").SongCreditRole }));
}

/** Storage key of a song's artwork: what was sent with it (its web copy once made), else the track's latest */
function artworkKeyOf(sub: {
  trackSnapshot?: { artworkS3Key?: string | null } | null;
  sourceTrack?: { artworks?: ArtworkFiles[] } | null;
}): string | null {
  return pickArtworkKey(sub.trackSnapshot?.artworkS3Key, sub.sourceTrack?.artworks ?? []);
}
import { randomInt } from "node:crypto";
import { QueueOrderingService } from "./queue-ordering/queue-ordering.service";
import { LiveSessionsEventService } from "./live-sessions-event.service";
import { ReorderIntent } from "./dto/live-session.dto";

import {
  Inject,
  Injectable,
  Optional,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
} from "@nestjs/common";
import { PrismaClient, generateUuidV7, PaymentStatus } from "@platform/database";
import { LiveSessionStatus, QueueStatus, StreamingPlatform, WeeklyTop3Response, WeeklyTop3Item } from "@platform/types";
import { getCurrentWeeklyPeriod } from "@platform/config";
import { MAX_PICKS_PER_LIVE } from "@platform/types";
import { SHOW_AI_FLAGS_KEY, type AiMusicFlagName } from "@platform/validation";
import { hasQualifyingDuration, recordQualifyingPlay, leftPlayerTooSoon } from "./play-counting";
import { appendQueueEvent } from "./queue-events";
import { liveActivity } from "./live-activity";
import { loadQueueRules, NO_QUEUE_RULES, pickNextEntry } from "./queue-rules";
import { adoptEntryIntoSession, HISTORY_STATUSES } from "./carry-over";
import { waitingCountsByStation } from "./queue-counts";
import { autoEndsAt } from "./idle-end";
import { lineIdOf, publicLines, publicLinesFor } from "./public-lines";
import { BadgesService } from "../badges/badges.service";

/** Station setting holding the PriorityTier id that a free skip boosts songs to. */
export const FREE_SKIP_TIER_KEY = "free_skip.tier_id";
/** Note stored on a submission boosted by a free skip (no payment involved). */
export const FREE_SKIP_NOTE = "Free skip";
import { STORAGE_SERVICE, StorageService } from "../storage/storage.interface";
import { CreateLiveSessionDto, AddQueueEntryDto } from "./dto/live-session.dto";

@Injectable()
export class LiveSessionsService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly queueOrderingService: QueueOrderingService,
    private readonly events: LiveSessionsEventService,
    @Optional() @Inject(STORAGE_SERVICE) private readonly storage?: StorageService,
    @Optional() private readonly badges?: BadgesService,
    @Optional() private readonly liveAudio?: LiveAudioService,
  ) {}

  async createLiveSession(
    userId: string,
    dto: CreateLiveSessionDto,
  ): Promise<import("./dto/live-session.dto").SafeLiveSessionResponse> {
    return this.prisma.$transaction(async (tx) => {
      // 1. Lock the host profile to serialize concurrent creation requests
      // This guarantees that if two requests arrive simultaneously, one will block
      // until the other finishes and releases the lock, at which point the second
      // will see the newly created active session and fail.
      const lockedHosts = await tx.$queryRaw<any[]>`
        SELECT id FROM "host_profiles" WHERE "userId" = ${userId}::uuid FOR UPDATE
      `;

      if (!lockedHosts.length) {
        throw new ForbiddenException("Only hosts can create live sessions");
      }

      const station = await tx.station.findUnique({
        where: { id: dto.stationId },
      });

      // Station.hostId references HostProfile.id (not the user id)
      if (!station || station.hostId !== lockedHosts[0].id) {
        throw new ForbiddenException("You do not own this station");
      }

      // Check for an existing active session AFTER acquiring the lock
      const activeSession = await tx.liveSession.findFirst({
        where: {
          hostId: userId,
          status: {
            in: [
              LiveSessionStatus.SCHEDULED,
              LiveSessionStatus.PREPARING,
              LiveSessionStatus.LIVE,
              LiveSessionStatus.PAUSED,
            ],
          },
        },
      });

      if (activeSession) {
        throw new ConflictException("Host already has an active live session");
      }

      const id = generateUuidV7();
      const created = await tx.liveSession.create({
        data: {
          id,
          stationId: dto.stationId,
          hostId: userId,
          status: LiveSessionStatus.PREPARING,
          liveTitle: dto.liveTitle,
          primaryStreamingPlatform: dto.primaryStreamingPlatform,
          savedProfileUrlSnapshot: dto.savedProfileUrlSnapshot,
          queueRevision: 0,
        },
      });
      return {
        id: created.id,
        stationId: created.stationId,
        status: created.status,
        liveTitle: created.liveTitle,
        queueRevision: created.queueRevision,
      };
    });
  }

  async getLiveSession(
    userId: string,
    id: string,
  ): Promise<import("./dto/live-session.dto").SafeLiveSessionResponse> {
    const session = await this.prisma.liveSession.findUnique({
      where: { id },
    });

    if (!session) {
      throw new NotFoundException("Live session not found");
    }

    if (session.hostId !== userId) {
      throw new ForbiddenException("You do not own this live session");
    }

    return {
      id: session.id,
      stationId: session.stationId,
      status: session.status,
      liveTitle: session.liveTitle,
      queueRevision: session.queueRevision,
    };
  }

  async startLiveSession(
    userId: string,
    id: string,
    expectedQueueRevision: number,
  ): Promise<import("./dto/live-session.dto").SafeLiveSessionResponse> {
    return this.prisma.$transaction(async (tx) => {
      // 1. Lock the session row to prevent concurrent mutations
      const lockedSessions = await tx.$queryRaw<any[]>`
        SELECT id, status, "hostId", "queueRevision" FROM "live_sessions" WHERE id = ${id}::uuid FOR UPDATE
      `;

      if (!lockedSessions.length) {
        throw new NotFoundException("Live session not found");
      }

      const session = lockedSessions[0];

      if (session.hostId !== userId) {
        throw new ForbiddenException("You do not own this live session");
      }

      if (session.queueRevision !== expectedQueueRevision) {
        throw new ConflictException("Stale queue revision");
      }

      if (session.status !== LiveSessionStatus.PREPARING) {
        throw new BadRequestException(
          "Invalid lifecycle transition. Session must be in PREPARING state to start.",
        );
      }

      const updated = await tx.liveSession.update({
        where: { id, queueRevision: expectedQueueRevision },
        data: {
          status: LiveSessionStatus.LIVE,
          startedAt: new Date(),
          lastPlaybackActivityAt: new Date(),
          queueRevision: { increment: 1 },
        },
      });
      this.events.emit(id, "session.started", { status: updated.status, startedAt: updated.startedAt, queueRevision: updated.queueRevision });
      return {
        id: updated.id,
        stationId: updated.stationId,
        status: updated.status,
        liveTitle: updated.liveTitle,
        queueRevision: updated.queueRevision,
      };
    });
  }

  async pauseLiveSession(
    userId: string,
    id: string,
    expectedQueueRevision: number,
  ): Promise<import("./dto/live-session.dto").SafeLiveSessionResponse> {
    return this.prisma.$transaction(async (tx) => {
      const lockedSessions = await tx.$queryRaw<any[]>`
        SELECT id, status, "hostId", "queueRevision" FROM "live_sessions" WHERE id = ${id}::uuid FOR UPDATE
      `;

      if (!lockedSessions.length) {
        throw new NotFoundException("Live session not found");
      }

      const session = lockedSessions[0];

      if (session.hostId !== userId) {
        throw new ForbiddenException("You do not own this live session");
      }

      if (session.queueRevision !== expectedQueueRevision) {
        throw new ConflictException("Stale queue revision");
      }

      if (session.status !== LiveSessionStatus.LIVE) {
        throw new BadRequestException(
          "Invalid lifecycle transition. Session must be in LIVE state to pause.",
        );
      }

      const updated = await tx.liveSession.update({
        where: { id, queueRevision: expectedQueueRevision },
        data: {
          status: LiveSessionStatus.PAUSED,
          queueRevision: { increment: 1 },
        },
      });
      this.events.emit(id, "session.paused", { status: updated.status, queueRevision: updated.queueRevision });
      return {
        id: updated.id,
        stationId: updated.stationId,
        status: updated.status,
        liveTitle: updated.liveTitle,
        queueRevision: updated.queueRevision,
      };
    });
  }

  async resumeLiveSession(
    userId: string,
    id: string,
    expectedQueueRevision: number,
  ): Promise<import("./dto/live-session.dto").SafeLiveSessionResponse> {
    return this.prisma.$transaction(async (tx) => {
      const lockedSessions = await tx.$queryRaw<any[]>`
        SELECT id, status, "hostId", "queueRevision" FROM "live_sessions" WHERE id = ${id}::uuid FOR UPDATE
      `;

      if (!lockedSessions.length) {
        throw new NotFoundException("Live session not found");
      }

      const session = lockedSessions[0];

      if (session.hostId !== userId) {
        throw new ForbiddenException("You do not own this live session");
      }

      if (session.queueRevision !== expectedQueueRevision) {
        throw new ConflictException("Stale queue revision");
      }

      if (session.status !== LiveSessionStatus.PAUSED) {
        throw new BadRequestException(
          "Invalid lifecycle transition. Session must be in PAUSED state to resume.",
        );
      }

      const updated = await tx.liveSession.update({
        where: { id, queueRevision: expectedQueueRevision },
        data: {
          status: LiveSessionStatus.LIVE,
          queueRevision: { increment: 1 },
        },
      });
      return {
        id: updated.id,
        stationId: updated.stationId,
        status: updated.status,
        liveTitle: updated.liveTitle,
        queueRevision: updated.queueRevision,
      };
    });
  }

  async endLiveSession(
    userId: string,
    id: string,
    expectedQueueRevision: number,
  ): Promise<import("./dto/live-session.dto").SafeLiveSessionResponse> {
    return this.prisma.$transaction(async (tx) => {
      const lockedSessions = await tx.$queryRaw<any[]>`
        SELECT id, status, "hostId", "queueRevision" FROM "live_sessions" WHERE id = ${id}::uuid FOR UPDATE
      `;

      if (!lockedSessions.length) {
        throw new NotFoundException("Live session not found");
      }

      const session = lockedSessions[0];

      if (session.hostId !== userId) {
        throw new ForbiddenException("You do not own this live session");
      }

      if (session.queueRevision !== expectedQueueRevision) {
        throw new ConflictException("Stale queue revision");
      }

      if (
        ![
          LiveSessionStatus.PREPARING,
          LiveSessionStatus.LIVE,
          LiveSessionStatus.PAUSED,
        ].includes(session.status)
      ) {
        throw new BadRequestException(
          "Invalid lifecycle transition. Session cannot be ended from its current state.",
        );
      }

      const updated = await tx.liveSession.update({
        where: { id, queueRevision: expectedQueueRevision },
        data: {
          status: LiveSessionStatus.ENDED,
          endedAt: new Date(),
          queueRevision: { increment: 1 },
        },
      });
      this.events.emit(id, "session.ended", { status: updated.status, endedAt: updated.endedAt, queueRevision: updated.queueRevision });
      return {
        id: updated.id,
        stationId: updated.stationId,
        status: updated.status,
        liveTitle: updated.liveTitle,
        queueRevision: updated.queueRevision,
      };
    });
  }

  async addQueueEntry(
    userId: string,
    id: string,
    dto: AddQueueEntryDto,
  ): Promise<import("./dto/live-session.dto").SafeQueueEntryResponse> {
    return this.prisma.$transaction(async (tx) => {
      const lockedSessions = await tx.$queryRaw<any[]>`
        SELECT id, status, "hostId", "queueRevision" FROM "live_sessions" WHERE id = ${id}::uuid FOR UPDATE
      `;

      if (!lockedSessions.length) {
        throw new NotFoundException("Live session not found");
      }

      const session = lockedSessions[0];

      if (session.hostId !== userId) {
        throw new ForbiddenException("You do not own this live session");
      }

      if (session.queueRevision !== dto.expectedQueueRevision) {
        throw new ConflictException("Stale queue revision");
      }

      const submission = await tx.submission.findUnique({
        where: { id: dto.submissionId },
      });

      if (!submission || submission.liveSessionId !== id) {
        throw new BadRequestException("Invalid submission");
      }

      // Check if entry already exists for this submission
      const existingEntry = await tx.queueEntry.findUnique({
        where: { submissionId: dto.submissionId },
      });

      if (existingEntry) {
        throw new ConflictException(
          "Queue entry already exists for this submission",
        );
      }

      // Determine initial deterministic sort order (simple stable spacing strategy)
      const lastEntry = await tx.queueEntry.findFirst({
        where: { liveSessionId: id },
        orderBy: { sortOrder: "desc" },
      });

      const nextSortOrder = lastEntry
        ? Number(lastEntry.sortOrder) + 1000
        : 1000;

      const entryId = generateUuidV7();

      const newEntry = await tx.queueEntry.create({
        data: {
          id: entryId,
          liveSessionId: id,
          submissionId: dto.submissionId,
          status: QueueStatus.QUEUED,
          sortOrder: nextSortOrder,
          priorityRank: submission.isPriority ? 1 : 0, // Simplified for this foundational slice
        },
      });

      // Update session queueRevision atomically using where constraints
      await tx.liveSession.update({
        where: { id, queueRevision: dto.expectedQueueRevision },
        data: { queueRevision: { increment: 1 } },
      });

      return {
        id: newEntry.id,
        liveSessionId: newEntry.liveSessionId,
        status: newEntry.status,
        sortOrder: Number(newEntry.sortOrder),
        priorityRank: newEntry.priorityRank,
        submission: {
          id: submission.id,
          isPriority: submission.isPriority,
          currentQueueStatus: submission.currentQueueStatus,
          submittedAt: submission.submittedAt,
        },
      };
    });
  }

  async getQueue(
    userId: string,
    id: string,
  ): Promise<import("./dto/live-session.dto").SafeQueueEntryResponse[]> {
    const session = await this.prisma.liveSession.findUnique({ where: { id } });

    if (!session) {
      throw new NotFoundException("Live session not found");
    }

    if (session.hostId !== userId) {
      throw new ForbiddenException("You do not own this live session");
    }

    const entries = await this.prisma.queueEntry.findMany({
      where: { liveSessionId: id },
      orderBy: [{ priorityRank: "desc" }, { sortOrder: "asc" }],
      include: {
        submission: true,
      },
    });

    return entries.map((entry) => ({
      id: entry.id,
      liveSessionId: entry.liveSessionId,
      status: entry.status,
      sortOrder: Number(entry.sortOrder),
      priorityRank: entry.priorityRank,
      submission: {
        id: entry.submission.id,
        isPriority: entry.submission.isPriority,
        currentQueueStatus: entry.submission.currentQueueStatus,
        submittedAt: entry.submission.submittedAt,
      },
    }));
  }

  /**
   * Everything the host console's queue column needs in one call: the waiting
   * queue (with links and submitters) and the most recent history.
   */
  private async aiFlagsShown(stationId: string): Promise<boolean> {
    const row = await this.prisma.stationSetting.findUnique({
      where: { stationId_key: { stationId, key: SHOW_AI_FLAGS_KEY } },
      select: { value: true },
    });
    return row?.value === "true";
  }

  /**
   * Each submission's AI music flag: the check of the file that was sent
   * (or the song's current file when the snapshot doesn't say). Links and
   * unchecked or failed files have none.
   */
  private async aiFlagsFor(
    subs: { id: string; sourceTrackId: string; trackSnapshot: { mediaVersionId: string | null } | null }[],
  ): Promise<Map<string, AiMusicFlagName>> {
    const flags = new Map<string, AiMusicFlagName>();
    if (!subs.length) return flags;
    const checks = await (this.prisma as any).trackAiMusicCheck.findMany({
      where: {
        status: "CHECKED",
        OR: [
          { mediaVersionId: { in: subs.map((s) => s.trackSnapshot?.mediaVersionId).filter(Boolean) as string[] } },
          { trackId: { in: subs.map((s) => s.sourceTrackId) } },
        ],
      },
      orderBy: { checkedAt: "desc" },
      select: { mediaVersionId: true, trackId: true, flag: true },
    });
    const byVersion = new Map<string, AiMusicFlagName>();
    const currentVersions = await this.prisma.trackMediaVersion.findMany({
      where: { trackId: { in: subs.map((s) => s.sourceTrackId) }, isCurrent: true },
      select: { id: true, trackId: true },
    });
    const currentByTrack = new Map(currentVersions.map((v) => [v.trackId, v.id]));
    for (const c of checks) if (c.flag && !byVersion.has(c.mediaVersionId)) byVersion.set(c.mediaVersionId, c.flag);
    for (const sub of subs) {
      const versionId = sub.trackSnapshot?.mediaVersionId ?? currentByTrack.get(sub.sourceTrackId);
      const flag = versionId ? byVersion.get(versionId) : undefined;
      if (flag) flags.set(sub.id, flag);
    }
    return flags;
  }

  /** Admin gave this host sound check (beta) */
  private async soundCheckOn(hostUserId: string): Promise<boolean> {
    const profile = await (this.prisma as any).hostProfile.findUnique({
      where: { userId: hostUserId },
      select: { soundCheckEnabled: true },
    });
    return Boolean(profile?.soundCheckEnabled);
  }

  /**
   * Each submission's sound check: the check of the file that was sent (or
   * the song's current file when the snapshot doesn't say). Links have none.
   * Only played songs are checked: the one playing shows PENDING until the
   * worker is done with it; songs still waiting get nothing.
   */
  private async soundChecksFor(
    entries: { status: string; submission: { id: string; sourceTrackId: string; trackSnapshot: { mediaVersionId: string | null; sourceType?: string | null } | null; sourceTrack?: { sourceType?: string | null } | null } }[],
  ): Promise<Map<string, import("@platform/types").SoundCheckInfo>> {
    const subs = entries.map((e) => e.submission);
    const playing = new Set(entries.filter((e) => e.status === QueueStatus.PLAYING).map((e) => e.submission.id));
    const out = new Map<string, import("@platform/types").SoundCheckInfo>();
    if (!subs.length) return out;
    const currentVersions = await this.prisma.trackMediaVersion.findMany({
      where: { trackId: { in: subs.map((s) => s.sourceTrackId) }, isCurrent: true },
      select: { id: true, trackId: true },
    });
    const currentByTrack = new Map(currentVersions.map((v) => [v.trackId, v.id]));
    const versionOf = (s: (typeof subs)[number]) => s.trackSnapshot?.mediaVersionId ?? currentByTrack.get(s.sourceTrackId) ?? null;
    const ids = subs.map(versionOf).filter((v): v is string => Boolean(v));
    const checks: { mediaVersionId: string; status: string; summary: unknown }[] = ids.length
      ? await (this.prisma as any).trackSoundCheck.findMany({
          where: { mediaVersionId: { in: ids } },
          select: { mediaVersionId: true, status: true, summary: true },
        })
      : [];
    const byVersion = new Map(checks.map((c) => [c.mediaVersionId, c]));
    for (const sub of subs) {
      const sourceType = sub.trackSnapshot?.sourceType ?? sub.sourceTrack?.sourceType ?? "UPLOADED_AUDIO";
      if (sourceType !== "UPLOADED_AUDIO") {
        out.set(sub.id, { status: "LINK" });
        continue;
      }
      const v = versionOf(sub);
      const check = v ? byVersion.get(v) : undefined;
      if (!check) {
        if (playing.has(sub.id)) out.set(sub.id, { status: "PENDING" });
      }
      else if (check.status === "DONE") out.set(sub.id, { status: "DONE", summary: check.summary as any });
      else out.set(sub.id, { status: "FAILED" });
    }
    return out;
  }

  async getHostQueue(
    userId: string,
    id: string,
    opts: { includeAiFlags?: boolean } = {},
  ): Promise<import("@platform/types").HostQueueResponse> {
    const session = await this.prisma.liveSession.findUnique({
      where: { id },
      include: { station: { select: { historyClearedAt: true } } },
    });
    if (!session) throw new NotFoundException("Live session not found");
    if (session.hostId !== userId) throw new ForbiddenException("You do not own this live session");
    const historyClearedAt = session.station?.historyClearedAt ?? null;

    const paidStatuses: PaymentStatus[] = [PaymentStatus.SETTLED, PaymentStatus.PARTIALLY_REFUNDED];
    const include = {
      submission: {
        include: {
          sourceTrack: {
            include: {
              artistIdentity: true,
              // The track's artworks (newest first): the web copy of the one sent, or the latest
              artworks: { orderBy: { createdAt: "desc" as const }, take: 5, select: ARTWORK_FILES_SELECT },
              credits: { orderBy: { createdAt: "asc" as const }, select: { creditName: true, role: true } },
            },
          },
          trackSnapshot: true,
          priorityTierSnapshot: true,
          artistIdentity: true,
          submittingUser: { select: { displayName: true, username: true, isGuest: true } },
          payments: { where: { status: { in: paidStatuses } }, select: { id: true } },
        },
      },
    } as const;

    const [active, history, tiers] = await Promise.all([
      this.prisma.queueEntry.findMany({
        where: {
          liveSessionId: id,
          status: { in: [QueueStatus.QUEUED, QueueStatus.NEXT, QueueStatus.PLAYING] },
        },
        orderBy: [{ priorityRank: "desc" }, { sortOrder: "asc" }],
        include,
      }),
      this.prisma.queueEntry.findMany({
        where: {
          // History carries across broadcasts until the host clears it
          liveSession: { stationId: session.stationId },
          ...(historyClearedAt ? { updatedAt: { gt: historyClearedAt } } : {}),
          // "Mark played" and "Load next" store played songs as MOVED_TO_HISTORY
          status: { in: HISTORY_STATUSES },
        },
        orderBy: [{ updatedAt: "desc" }],
        take: 50,
        include,
      }),
      this.prisma.livePriorityTierSnapshot.findMany({
        where: { liveSessionId: id, isActive: true },
        orderBy: [{ priorityRank: "desc" }, { priceCents: "asc" }],
      }),
    ]);

    // Who boosted each waiting song, when it isn't theirs
    const boostedBy = await this.boostersFor(active.map((e) => ({ entryId: e.id, sub: e.submission })));

    // AI music flags: only for the host's own console, and only when they've turned them on
    const aiFlags =
      opts.includeAiFlags && (await this.aiFlagsShown(session.stationId))
        ? await this.aiFlagsFor([...active, ...history].map((e) => e.submission as any))
        : null;

    // Sound check (beta): only for the host's own console, and only when an admin gave it to them
    const soundChecks =
      opts.includeAiFlags && (await this.soundCheckOn(session.hostId))
        ? await this.soundChecksFor([...active, ...history] as any)
        : null;

    // Each song's artwork at its lasting address; none means the site's default artwork shows
    const artworkUrls = new Map<string, string>();
    for (const e of [...active, ...history]) {
      const url = artLink(artworkKeyOf(e.submission as any));
      if (url) artworkUrls.set(e.id, url);
    }

    const toEntry = (entry: (typeof active)[number]): import("@platform/types").HostQueueEntry => {
      const sub = entry.submission;
      const snap = sub.trackSnapshot;
      const track = sub.sourceTrack;
      const tier = sub.priorityTierSnapshot;
      return {
        id: entry.id,
        liveSessionId: entry.liveSessionId,
        status: entry.status as QueueStatus,
        sortOrder: Number(entry.sortOrder),
        priorityRank: entry.priorityRank,
        isPriority: sub.isPriority,
        tierName: tier?.name || (sub.isPriority ? "Priority" : "Free Line"),
        colorSlot: tier?.colorSlot || "FREE_LINE",
        songName: snap?.songName || track?.songName || "Untitled Track",
        artistName: snap?.artistName || track?.artistIdentity?.artistName || "Unknown Artist",
        durationSeconds: snap?.durationSeconds ?? track?.durationSeconds ?? 0,
        submittedAt: sub.submittedAt,
        spotifyUrl: sub.artistIdentity?.spotifyUrl ?? null,
        artistIdentityId: sub.artistIdentityId,
        submitterName: sub.submittingUser?.isGuest
          ? `${sub.submittingUser.displayName} (guest)`
          : sub.submittingUser?.displayName || sub.submittingUser?.username || "Listener",
        externalUrl: snap?.externalUrl ?? null,
        playbackCapability: snap?.playbackCapability ?? track?.playbackCapability ?? "NATIVE_AUDIO",
        explicitContent: snap?.explicitContent ?? track?.explicitContent ?? false,
        endedAt: (entry.completedAt || entry.skippedAt || entry.removedAt || entry.rejectedAt || entry.updatedAt)?.toISOString() ?? null,
        tierSnapshotId: sub.priorityTierSnapshotId,
        hostGrant: sub.priorityGrantedByHostAt
          ? { at: sub.priorityGrantedByHostAt.toISOString(), note: sub.priorityGrantNote }
          : null,
        paidOnPlatform: sub.payments.length > 0,
        freeSkip: sub.isPriority && !sub.priorityGrantedByHostAt && sub.priorityGrantNote === FREE_SKIP_NOTE,
        songChangedAt: sub.songChangedAt ?? null,
        artistNote: snap?.userProvidedHostNote ?? null,
        boostedBy: boostedBy.get(entry.id) ?? null,
        artworkUrl: artworkUrls.get(entry.id) ?? null,
        startAtSeconds: track?.startAtSeconds ?? null,
        credits: songCredits(track?.credits),
        hostPick: Boolean(entry.hostPickedAt),
        ...(aiFlags
          ? {
              aiFlag:
                aiFlags.get(sub.id) ??
                ((snap?.sourceType ?? track?.sourceType ?? "UPLOADED_AUDIO") !== "UPLOADED_AUDIO" ? "LINK" : null),
            }
          : {}),
        ...(soundChecks ? { soundCheck: soundChecks.get(sub.id) ?? null } : {}),
      };
    };

    const picksUsed = await this.prisma.queueEntry.count({ where: { liveSessionId: id, hostPickedAt: { not: null } } });
    // Show the host which song their rules will play next, when it isn't the top one
    const rules = session.stationId ? await loadQueueRules(this.prisma, session.stationId) : NO_QUEUE_RULES;
    const rulePick = rules.freeTurnEvery || rules.noSameArtistTwice ? await pickNextEntry(this.prisma, id, rules) : null;
    return {
      picksUsed,
      ruleNext: rulePick?.reason ? { entryId: rulePick.id, reason: rulePick.reason } : null,
      queueRevision: session.queueRevision,
      currentQueueEntryId: session.currentQueueEntryId,
      lastPlayedAt: session.lastPlaybackActivityAt?.toISOString() ?? null,
      autoEndsAt: autoEndsAt(session).toISOString(),
      active: active.map(toEntry),
      history: history.map(toEntry),
      tiers: tiers.map((t) => ({
        tierSnapshotId: t.id,
        name: t.name,
        priceCents: t.priceCents,
        priorityRank: t.priorityRank,
        colorSlot: t.colorSlot,
        trackCount: t.trackCount,
      })),
    };
  }

  async getPublicLiveSessions(): Promise<import("./dto/live-session.dto").PublicLiveSessionSummary[]> {
    const sessions = await this.prisma.liveSession.findMany({
      where: {
        status: {
          in: [LiveSessionStatus.LIVE, LiveSessionStatus.PAUSED],
        },
        station: {
          isPublicVisible: true,
          deletedAt: null,
        },
      },
      orderBy: { startedAt: "desc" },
      include: {
        station: {
          include: {
            host: true,
          },
        },
      },
    });

    const waiting = await waitingCountsByStation(this.prisma, [...new Set(sessions.map((s) => s.stationId))]);
    const trust = (await this.badges?.trustForHosts(sessions.map((s) => s.station.hostId))) ?? new Map();
    const lines = await publicLinesFor(this.prisma, sessions);

    // Trusted hosts first, then most recently started
    const ordered = [...sessions].sort(
      (a, b) => Number(Boolean(trust.get(b.station.hostId)?.trusted)) - Number(Boolean(trust.get(a.station.hostId)?.trusted)),
    );

    return ordered.map((s) => ({
      id: s.id,
      stationId: s.stationId,
      queueCount: waiting.get(s.stationId) ?? 0,
      trusted: Boolean(trust.get(s.station.hostId)?.trusted),
      rating: trust.get(s.station.hostId)?.rating ?? { average: null, count: 0 },
      stationName: s.station.stationName,
      stationSlug: s.station.slug,
      hostName: s.station.host.publicHostName,
      profileImageKey: s.station.profileImageKey ?? null,
      bannerImageKey: s.station.bannerImageKey ?? null,
      liveTitle: s.liveTitle,
      status: s.status as LiveSessionStatus,
      startedAt: s.startedAt,
      primaryStreamingPlatform: s.primaryStreamingPlatform as StreamingPlatform,
      streamUrl: s.sessionLiveUrl || s.savedProfileUrlSnapshot || null,
      submissionsOpen: s.submissionsOpen,
      freeLineOpen: s.freeLineOpen,
      paidSubmissionsOpen: s.paidSubmissionsOpen,
      lines: lines.get(s.id) ?? [],
    }));
  }

  /**
   * `viewerUserId`: when the viewer is this session's host, the current
   * track includes short-lived audio/artwork links for the player. Other
   * viewers never receive raw audio.
   */
  async getPublicLiveSession(
    id: string,
    viewerUserId?: string,
  ): Promise<import("./dto/live-session.dto").PublicLiveSessionDetail> {
    const session = await this.prisma.liveSession.findUnique({
      where: { id },
      include: {
        station: {
          include: {
            host: true,
          },
        },
      },
    });

    if (!session) {
      throw new NotFoundException("Live session not found");
    }

    let currentTrack: {
      songName: string;
      artistName: string;
      durationSeconds: number;
      submitterName?: string;
      audioUrl?: string;
      artworkUrl?: string | null;
      spotifyUrl?: string | null;
      artistIdentityId?: string | null;
    } | null = null;

    if (session.currentQueueEntryId) {
      const currentEntry = await this.prisma.queueEntry.findUnique({
        where: { id: session.currentQueueEntryId },
        include: {
          submission: {
            include: {
              sourceTrack: {
                include: {
                  artistIdentity: true,
                  credits: { orderBy: { createdAt: "asc" as const }, select: { creditName: true, role: true } },
                },
              },
              trackSnapshot: true,
              artistIdentity: true,
              submittingUser: { select: { displayName: true } },
            },
          },
        },
      });

      if (currentEntry?.submission) {
        const sub = currentEntry.submission;
        const snap = sub.trackSnapshot;
        const track = sub.sourceTrack;
        currentTrack = {
          songName: snap?.songName || track?.songName || "Untitled Track",
          artistName:
            snap?.artistName ||
            track?.artistIdentity?.artistName ||
            "Unknown Artist",
          durationSeconds: snap?.durationSeconds ?? track?.durationSeconds ?? 0,
          submitterName: sub.submittingUser?.displayName,
          spotifyUrl: sub.artistIdentity?.spotifyUrl ?? null,
          artistIdentityId: sub.artistIdentityId,
        };
        if (viewerUserId && viewerUserId === session.hostId) {
          Object.assign(currentTrack, {
            externalUrl: snap?.externalUrl ?? null,
            playbackCapability: snap?.playbackCapability ?? track?.playbackCapability,
            isPriority: sub.isPriority,
            startAtSeconds: track?.startAtSeconds ?? null,
            credits: songCredits(track?.credits),
          });
          // Uploaded audio gets a signed link; a link track plays from its own site
          if (this.storage && !snap?.externalUrl) {
            Object.assign(currentTrack, await this.hostMediaLinks(snap, sub.sourceTrackId));
          }
        }
      }
    }

    return {
      id: session.id,
      stationId: session.stationId,
      stationName: session.station.stationName,
      stationSlug: session.station.slug,
      hostName: session.station.host.publicHostName,
      hostBio: session.station.host.biography,
      liveTitle: session.liveTitle,
      moreInfo: session.station.acceptedContentRules ?? null,
      status: session.status as LiveSessionStatus,
      startedAt: session.startedAt,
      primaryStreamingPlatform: session.primaryStreamingPlatform as StreamingPlatform,
      streamUrl: session.sessionLiveUrl || session.savedProfileUrlSnapshot || null,
      onSiteAudio: this.liveAudio ? await this.liveAudio.isOnAir(id) : false,
      queueRevision: session.queueRevision,
      submissionsOpen: session.submissionsOpen,
      freeLineOpen: session.freeLineOpen,
      paidSubmissionsOpen: session.paidSubmissionsOpen,
      currentQueueEntryId: session.currentQueueEntryId,
      currentTrack,
      lines: await publicLines(this.prisma, session),
    };
  }

  /**
   * Host's pick of the night: star (or unstar) a song from this live, up to
   * MAX_PICKS_PER_LIVE per live. Picks count toward the artist's badges.
   */
  async setHostPick(userId: string, id: string, entryId: string, picked: boolean) {
    const result = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<any[]>`
        SELECT id, "hostId" FROM "live_sessions" WHERE id = ${id}::uuid FOR UPDATE
      `;
      if (!locked.length) throw new NotFoundException("Live session not found");
      if (locked[0].hostId !== userId) throw new ForbiddenException("You do not own this live session");
      const entry = await tx.queueEntry.findUnique({ where: { id: entryId }, select: { id: true, liveSessionId: true, hostPickedAt: true } });
      if (!entry || entry.liveSessionId !== id) throw new NotFoundException("Song not found");
      if (picked === Boolean(entry.hostPickedAt)) return { changed: false };
      if (picked) {
        const used = await tx.queueEntry.count({ where: { liveSessionId: id, hostPickedAt: { not: null } } });
        if (used >= MAX_PICKS_PER_LIVE) {
          throw new ConflictException(`You've already picked ${MAX_PICKS_PER_LIVE} songs this live. Unstar one to pick this one.`);
        }
      }
      await tx.queueEntry.update({ where: { id: entryId }, data: { hostPickedAt: picked ? new Date() : null } });
      const updated = await tx.liveSession.update({
        where: { id },
        data: { queueRevision: { increment: 1 } },
        select: { queueRevision: true },
      });
      return { changed: true, queueRevision: updated.queueRevision };
    });
    if (result.changed) this.events.emit(id, "queue.picksChanged", { queueRevision: result.queueRevision, entryId });
    return { success: true };
  }

  /** The host's picks of the night in a live, for the station page */
  async getPicks(id: string): Promise<import("@platform/types").LivePick[]> {
    const rows = await this.prisma.queueEntry.findMany({
      where: { liveSessionId: id, hostPickedAt: { not: null } },
      orderBy: { hostPickedAt: "asc" },
      take: MAX_PICKS_PER_LIVE,
      select: {
        id: true,
        hostPickedAt: true,
        submission: {
          select: {
            artistIdentityId: true,
            trackSnapshot: { select: { songName: true, artistName: true } },
            sourceTrack: { select: { songName: true } },
          },
        },
      },
    });
    return rows.map((r) => ({
      entryId: r.id,
      songName: r.submission?.trackSnapshot?.songName || r.submission?.sourceTrack?.songName || "Untitled Track",
      artistName: r.submission?.trackSnapshot?.artistName || "Unknown Artist",
      artistIdentityId: r.submission?.artistIdentityId ?? null,
      pickedAt: r.hostPickedAt!.toISOString(),
    }));
  }

  /**
   * Links for the host to listen to one song from their queue or history,
   * without loading it into the live's player. Works after the live has
   * ended, so the host can still play what was sent.
   */
  async getEntryListen(userId: string, id: string, entryId: string): Promise<import("@platform/types").HostEntryListen> {
    const session = await this.prisma.liveSession.findUnique({ where: { id }, select: { hostId: true } });
    if (!session) throw new NotFoundException("Live session not found");
    if (session.hostId !== userId) throw new ForbiddenException("You do not own this live session");
    const entry = await this.prisma.queueEntry.findUnique({
      where: { id: entryId },
      include: {
        submission: {
          include: {
            sourceTrack: { include: { artistIdentity: true } },
            trackSnapshot: true,
            artistIdentity: true,
            submittingUser: { select: { displayName: true } },
          },
        },
      },
    });
    if (!entry || entry.liveSessionId !== id || !entry.submission) throw new NotFoundException("Song not found");
    const sub = entry.submission;
    const snap = sub.trackSnapshot;
    const track = sub.sourceTrack;
    const externalUrl = snap?.externalUrl ?? null;
    const links = this.storage && !externalUrl ? await this.hostMediaLinks(snap, sub.sourceTrackId) : null;
    const artworkKey = links
      ? null
      : pickArtworkKey(
          snap?.artworkS3Key,
          await this.prisma.trackArtwork.findMany({
            where: { trackId: sub.sourceTrackId },
            orderBy: { createdAt: "desc" },
            take: 5,
            select: ARTWORK_FILES_SELECT,
          }),
        );
    return {
      entryId: entry.id,
      songName: snap?.songName || track?.songName || "Untitled Track",
      artistName: snap?.artistName || track?.artistIdentity?.artistName || "Unknown Artist",
      durationSeconds: snap?.durationSeconds ?? track?.durationSeconds ?? 0,
      submitterName: sub.submittingUser?.displayName ?? undefined,
      spotifyUrl: sub.artistIdentity?.spotifyUrl ?? null,
      audioUrl: links?.audioUrl ?? null,
      artworkUrl: links ? links.artworkUrl ?? null : artLink(artworkKey),
      externalUrl,
    };
  }

  /**
   * Where a live stands, plus the queue changes since `afterSequence`
   * (host only). Cheap: the host panel calls it on reconnect and on its
   * safety timer, and reloads only what changed.
   */
  async getSyncState(userId: string, id: string, afterSequence: number): Promise<import("@platform/types").LiveSyncState> {
    const session = await this.prisma.liveSession.findUnique({
      where: { id },
      select: { id: true, hostId: true, status: true, queueRevision: true, lastEventSequence: true, currentQueueEntryId: true },
    });
    if (!session) throw new NotFoundException("Live session not found");
    if (session.hostId !== userId) throw new ForbiddenException("You do not own this live session");
    const after = Number.isFinite(afterSequence) && afterSequence >= 0 ? Math.floor(afterSequence) : session.lastEventSequence;
    const LIMIT = 50;
    const rows =
      after < session.lastEventSequence
        ? await this.prisma.queueEvent.findMany({
            where: { liveSessionId: id, eventSequence: { gt: after } },
            orderBy: { eventSequence: "asc" },
            take: LIMIT + 1,
            select: { eventSequence: true, eventType: true, queueEntryId: true, newState: true, previousState: true, reason: true, createdAt: true },
          })
        : [];
    return {
      sessionId: session.id,
      status: session.status,
      queueRevision: session.queueRevision,
      lastEventSequence: session.lastEventSequence,
      currentQueueEntryId: session.currentQueueEntryId,
      events: rows.slice(0, LIMIT).map((r) => ({
        sequence: r.eventSequence,
        type: r.eventType,
        entryId: r.queueEntryId,
        newState: r.newState,
        previousState: r.previousState,
        reason: r.reason,
        at: r.createdAt.toISOString(),
      })),
      truncated: rows.length > LIMIT,
    };
  }

  private async hostMediaLinks(
    snap: { mediaVersionId: string | null; artworkS3Key: string | null } | null,
    sourceTrackId: string,
  ): Promise<{ audioUrl?: string; artworkUrl?: string | null; loudnessLufs?: number | null; truePeakDb?: number | null }> {
    const media = snap?.mediaVersionId
      ? await this.prisma.trackMediaVersion.findUnique({ where: { id: snap.mediaVersionId } })
      : await this.prisma.trackMediaVersion.findFirst({ where: { trackId: sourceTrackId, isCurrent: true } });
    const audioKey = media?.processedObjectKey || media?.originalObjectKey;
    // The artwork sent with the song (its web copy once made), else the song's latest artwork
    const artworks = await this.prisma.trackArtwork.findMany({
      where: { trackId: sourceTrackId },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: ARTWORK_FILES_SELECT,
    });
    const artworkKey = pickArtworkKey(snap?.artworkS3Key, artworks);
    return {
      audioUrl: audioKey ? await this.storage!.createPresignedDownload(audioKey, 2 * 60 * 60) : undefined,
      loudnessLufs: media?.loudnessLufs ?? null,
      truePeakDb: media?.truePeakDb ?? null,
      artworkUrl: artLink(artworkKey),
    };
  }

  /**
   * Boosts by people who don't own the song: a slot of their multi-song
   * purchase (picked or random), or a direct boost from the station page.
   * The latest boost wins.
   */
  private async boostersFor(
    rows: { entryId: string; sub: { id: string; submittingUserId: string; sourceTrack?: any; artistIdentity?: any } }[],
  ): Promise<Map<string, import("@platform/types").QueueBoostInfo>> {
    const out = new Map<string, import("@platform/types").QueueBoostInfo>();
    if (!rows.length) return out;
    const [slotBoosts, upgrades] = await Promise.all([
      this.prisma.priorityBoost.findMany({
        where: { status: "APPLIED", appliedQueueEntryId: { in: rows.map((r) => r.entryId) } },
        select: { appliedQueueEntryId: true, buyerUserId: true, kind: true, appliedAt: true },
      }),
      this.prisma.submissionUpgrade.findMany({
        where: { submissionId: { in: rows.map((r) => r.sub.id) } },
        select: { submissionId: true, upgradedByUserId: true, createdAt: true },
      }),
    ]);
    const bySub = new Map(rows.map((r) => [r.sub.id, r]));
    const candidates: { entryId: string; userId: string; random: boolean; at: number; sub: any }[] = [
      ...slotBoosts.map((b) => ({
        entryId: b.appliedQueueEntryId!,
        userId: b.buyerUserId,
        random: b.kind === "RANDOM_FREE_LINE",
        at: b.appliedAt?.getTime() ?? 0,
        sub: rows.find((r) => r.entryId === b.appliedQueueEntryId)!.sub,
      })),
      ...upgrades.map((u) => ({
        entryId: bySub.get(u.submissionId)!.entryId,
        userId: u.upgradedByUserId,
        random: false,
        at: u.createdAt.getTime(),
        sub: bySub.get(u.submissionId)!.sub,
      })),
    ].filter((c) => !ownsSong(c.userId, c.sub));
    if (!candidates.length) return out;
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(candidates.map((c) => c.userId))] } },
      select: { id: true, displayName: true, username: true },
    });
    const name = new Map(users.map((u) => [u.id, u.displayName || u.username]));
    for (const c of candidates.sort((a, b) => a.at - b.at)) {
      out.set(c.entryId, { byName: name.get(c.userId) ?? "A listener", random: c.random });
    }
    return out;
  }

  /** Your songs waiting in this live: where each is in line and the rough wait */
  async getMyPositions(liveSessionId: string, userId: string): Promise<import("@platform/types").MyQueuePosition[]> {
    const mine = await this.prisma.queueEntry.findMany({
      where: {
        liveSessionId,
        status: { in: [QueueStatus.QUEUED, QueueStatus.NEXT, QueueStatus.PLAYING] },
        // Yours: sent by you or under your track or artist
        submission: ownedSongsWhere(userId),
      },
      select: {
        id: true,
        submissionId: true,
        priorityRank: true,
        submission: {
          select: {
            sourceTrackId: true,
            isPriority: true,
            priorityTierSnapshot: { select: { name: true } },
            trackSnapshot: { select: { songName: true } },
            sourceTrack: { select: { songName: true } },
          },
        },
      },
    });
    if (mine.length === 0) return [];
    const positions = await queuePositions(this.prisma, [liveSessionId]);
    return mine
      .map((e) => ({
        submissionId: e.submissionId,
        queueEntryId: e.id,
        songName: e.submission.trackSnapshot?.songName || e.submission.sourceTrack?.songName || "Your song",
        sourceTrackId: e.submission.sourceTrackId ?? null,
        priorityRank: e.priorityRank ?? 0,
        tierName: e.submission.isPriority ? e.submission.priorityTierSnapshot?.name ?? "Priority" : null,
        ...(positions.get(e.id) ?? { position: 0, songsAhead: 0, etaSeconds: 0 }),
      }))
      .sort((a, b) => a.position - b.position);
  }

  async getPublicQueue(
    id: string,
  ): Promise<import("./dto/live-session.dto").PublicQueueEntry[]> {
    const session = await this.prisma.liveSession.findUnique({
      where: { id },
      include: { station: true },
    });

    if (!session) {
      throw new NotFoundException("Live session not found");
    }

    // The host chooses what listeners see (Station settings → Public queue)
    const st = session.station;
    const mode = st?.publicQueueVisibilityMode ?? "SHOW_FULL_TRACK_INFORMATION";
    if (mode === "HIDE_PUBLIC_QUEUE") return [];
    const showSong = mode === "SHOW_FULL_TRACK_INFORMATION" && (st?.showSongNamePublicly ?? true);
    const showArtist = mode !== "SHOW_POSITION_ONLY" && (st?.showArtistNamePublicly ?? true);
    const showTier = st?.showTierPublicly ?? true;
    const showCurrent = st?.showCurrentTrackPublicly ?? true;

    const entries = await this.prisma.queueEntry.findMany({
      where: {
        liveSessionId: id,
        status: {
          in: showCurrent
            ? [QueueStatus.QUEUED, QueueStatus.NEXT, QueueStatus.PLAYING]
            : [QueueStatus.QUEUED, QueueStatus.NEXT],
        },
      },
      orderBy: [{ priorityRank: "desc" }, { sortOrder: "asc" }],
      include: {
        submission: {
          include: {
            sourceTrack: {
              include: { artistIdentity: true },
            },
            trackSnapshot: true,
            priorityTierSnapshot: true,
          },
        },
      },
    });

    return entries.map((entry) => {
      const snap = entry.submission.trackSnapshot;
      const track = entry.submission.sourceTrack;
      const tier = entry.submission.priorityTierSnapshot;
      return {
        id: entry.id,
        liveSessionId: entry.liveSessionId,
        status: entry.status as QueueStatus,
        sortOrder: Number(entry.sortOrder),
        priorityRank: entry.priorityRank,
        isPriority: entry.submission.isPriority,
        tierName: showTier
          ? tier?.name || (entry.submission.isPriority ? "Priority" : "Free Line")
          : null,
        lineId: showTier ? lineIdOf(entry.submission) : null,
        colorSlot: tier?.colorSlot || "FREE_LINE",
        songName: showSong ? snap?.songName || track?.songName || "Untitled Track" : "Hidden track",
        artistName: showArtist
          ? snap?.artistName || track?.artistIdentity?.artistName || "Unknown Artist"
          : "Hidden",
        durationSeconds: snap?.durationSeconds ?? track?.durationSeconds ?? 0,
        submittedAt: entry.submission.submittedAt,
      };
    });
  }


  private async qualifyAndDisplaceCurrentPlayer(
    tx: any,
    currentEntryId: string,
    liveSessionId: string,
    hostUserId: string,
  ) {
    const currentEntry = await tx.queueEntry.findUnique({
      where: { id: currentEntryId },
      include: {
        submission: {
          include: {
            trackSnapshot: { select: { songName: true } },
            sourceTrack: { select: { songName: true } },
          },
        },
      },
    });

    if (!currentEntry) return null;

    if (currentEntry.status !== QueueStatus.PLAYING) {
      return null;
    }

    const now = new Date();
    // In the player under a minute (a double-click, the wrong song): it goes
    // back to the spot it came from instead of to history
    if (leftPlayerTooSoon(currentEntry.loadedIntoPlayerAt, now)) {
      await tx.queueEntry.update({
        where: { id: currentEntryId },
        data: {
          status: QueueStatus.QUEUED,
          priorityRank: currentEntry.originPriorityRank ?? currentEntry.priorityRank,
          sortOrder: currentEntry.originSortOrder ?? currentEntry.sortOrder,
          loadedIntoPlayerAt: null,
          originPriorityRank: null,
          originSortOrder: null,
        },
      });
      await appendQueueEvent(tx, {
        queueEntryId: currentEntryId,
        liveSessionId,
        actingUserId: hostUserId,
        eventType: "BACK_TO_QUEUE",
        newState: QueueStatus.QUEUED,
        reason: "In the player under a minute, so it went back to its spot",
      });
      await tx.submission.update({
        where: { id: currentEntry.submissionId },
        data: { currentQueueStatus: QueueStatus.QUEUED },
      });
      const songName: string =
        currentEntry.submission?.trackSnapshot?.songName || currentEntry.submission?.sourceTrack?.songName || "The last song";
      return { returnedToQueue: { id: currentEntryId, songName } };
    }

    // The host moved on from this song (Load next / Play now), so it goes to
    // history either way. It only counts as a play (stats, weekly top 3) after
    // 120s+ of continuous playback. Putting a song back in the queue on
    // purpose is the player's separate "Back to queue" action (clearPlayer).
    const played = hasQualifyingDuration(currentEntry.loadedIntoPlayerAt, now);

    await tx.queueEntry.update({
      where: { id: currentEntryId },
      data: {
        status: QueueStatus.MOVED_TO_HISTORY,
        completedAt: now,
        movedToHistoryAt: now,
        wasPlayed: played,
        playbackCompleted: played,
        loadedIntoPlayerAt: null,
        originPriorityRank: null,
        originSortOrder: null,
      },
    });

    await appendQueueEvent(tx, { queueEntryId: currentEntryId, liveSessionId: liveSessionId, actingUserId: hostUserId, eventType: "PLAYED", newState: QueueStatus.MOVED_TO_HISTORY });
    await tx.submission.update({
      where: { id: currentEntry.submissionId },
      data: { currentQueueStatus: QueueStatus.MOVED_TO_HISTORY },
    });

    if (played) {
      await recordQualifyingPlay(tx, {
        queueEntryId: currentEntryId,
        liveSessionId,
        hostUserId,
        now,
      });
    }
    return null;
  }

  /** What happened in a live (host only), newest first */
  async getActivity(userId: string, id: string, before?: number) {
    const session = await this.prisma.liveSession.findUnique({ where: { id }, select: { hostId: true } });
    if (!session) throw new NotFoundException("Live session not found");
    if (session.hostId !== userId) throw new ForbiddenException("You do not own this live session");
    return liveActivity(this.prisma, id, { before });
  }

  /** The queue entry in the player right now, if any */
  async currentEntryId(id: string): Promise<string | null> {
    const row = await this.prisma.liveSession.findUnique({ where: { id }, select: { currentQueueEntryId: true } });
    return row?.currentQueueEntryId ?? null;
  }

  async playNext(userId: string, id: string, expectedQueueRevision: number) {
    return this.prisma.$transaction(async (tx) => {
      const lockedSessions = await tx.$queryRaw<any[]>`
        SELECT id, status, "hostId", "stationId", "queueRevision", "currentQueueEntryId" FROM "live_sessions" WHERE id = ${id}::uuid FOR UPDATE
      `;

      if (!lockedSessions.length)
        throw new NotFoundException("Live session not found");
      const session = lockedSessions[0];

      if (session.hostId !== userId)
        throw new ForbiddenException("You do not own this live session");
      if (session.queueRevision !== expectedQueueRevision)
        throw new ConflictException("Stale queue revision");

      // Next song: the host's Up next, else queue order with the host's rules.
      // Chosen before the song in the player steps out, so a song going back to
      // its spot (in the player under a minute) isn't picked straight back up.
      const rules = session.stationId ? await loadQueueRules(tx, session.stationId) : NO_QUEUE_RULES;
      let nextEntry = await tx.queueEntry.findFirst({
        where: { liveSessionId: id, status: QueueStatus.NEXT },
      });
      if (!nextEntry && (rules.freeTurnEvery || rules.noSameArtistTwice)) {
        const pick = await pickNextEntry(tx, id, rules);
        nextEntry = pick ? await tx.queueEntry.findUnique({ where: { id: pick.id } }) : null;
      } else if (!nextEntry) {
        nextEntry = await tx.queueEntry.findFirst({
          where: { liveSessionId: id, status: QueueStatus.QUEUED },
          orderBy: [{ priorityRank: "desc" }, { sortOrder: "asc" }],
        });
      }

      const stepOut = session.currentQueueEntryId
        ? await this.qualifyAndDisplaceCurrentPlayer(tx, session.currentQueueEntryId, id, session.hostId)
        : null;

      if (nextEntry) {
        await tx.queueEntry.update({
          where: { id: nextEntry.id },
          data: {
            status: QueueStatus.PLAYING,
            loadedIntoPlayerAt: new Date(),
            originPriorityRank: nextEntry.priorityRank,
            originSortOrder: nextEntry.sortOrder,
          },
        });
        await appendQueueEvent(tx, { queueEntryId: nextEntry.id, liveSessionId: id, actingUserId: userId, eventType: "PLAY", newState: QueueStatus.PLAYING });
        const sub = await tx.submission.update({
          where: { id: nextEntry.submissionId },
          data: { currentQueueStatus: QueueStatus.PLAYING },
        });
        if (sub?.sourceTrackId) {
          await tx.track.update({
            where: { id: sub.sourceTrackId },
            data: { lastPlayedAt: new Date() },
          }).catch(() => {});
        }
      }

      await tx.liveSession.update({
        where: { id, queueRevision: expectedQueueRevision },
        data: {
          queueRevision: { increment: 1 },
          currentQueueEntryId: nextEntry ? nextEntry.id : null,
          lastPlaybackActivityAt: new Date(),
        },
      });

      this.events.emit(id, "player.playNext", { queueRevision: expectedQueueRevision + 1, currentQueueEntryId: nextEntry ? nextEntry.id : null });
      return { success: true, returnedToQueue: stepOut?.returnedToQueue ?? null };
    });
  }

  async loadQueueEntry(
    userId: string,
    id: string,
    entryId: string,
    expectedQueueRevision: number,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const lockedSessions = await tx.$queryRaw<any[]>`
        SELECT id, status, "hostId", "queueRevision", "currentQueueEntryId" FROM "live_sessions" WHERE id = ${id}::uuid FOR UPDATE
      `;

      if (!lockedSessions.length)
        throw new NotFoundException("Live session not found");
      const session = lockedSessions[0];

      if (session.hostId !== userId)
        throw new ForbiddenException("You do not own this live session");
      if (session.queueRevision !== expectedQueueRevision)
        throw new ConflictException("Stale queue revision");

      const entryToLoad = await tx.queueEntry.findUnique({
        where: { id: entryId },
      });

      if (
        !entryToLoad ||
        entryToLoad.liveSessionId !== id ||
        entryToLoad.status !== QueueStatus.QUEUED
      ) {
        throw new BadRequestException("Invalid entry to load");
      }

      const stepOut = session.currentQueueEntryId
        ? await this.qualifyAndDisplaceCurrentPlayer(tx, session.currentQueueEntryId, id, session.hostId)
        : null;

      await tx.queueEntry.update({
        where: { id: entryId },
        data: {
          status: QueueStatus.PLAYING,
          loadedIntoPlayerAt: new Date(),
          originPriorityRank: entryToLoad.priorityRank,
          originSortOrder: entryToLoad.sortOrder,
        },
      });

      await appendQueueEvent(tx, { queueEntryId: entryId, liveSessionId: id, actingUserId: userId, eventType: "PLAY", newState: QueueStatus.PLAYING });
      const sub = await tx.submission.update({
        where: { id: entryToLoad.submissionId },
        data: { currentQueueStatus: QueueStatus.PLAYING },
      });
      if (sub?.sourceTrackId) {
        await tx.track.update({
          where: { id: sub.sourceTrackId },
          data: { lastPlayedAt: new Date() },
        }).catch(() => {});
      }

      await tx.liveSession.update({
        where: { id, queueRevision: expectedQueueRevision },
        data: {
          queueRevision: { increment: 1 },
          currentQueueEntryId: entryToLoad.id,
          lastPlaybackActivityAt: new Date(),
        },
      });

      this.events.emit(id, "player.loaded", { queueRevision: expectedQueueRevision + 1, currentQueueEntryId: entryToLoad.id });
      return { success: true, returnedToQueue: stepOut?.returnedToQueue ?? null };
    });
  }

  /**
   * Puts a song from this broadcast's history back in the queue, at the end
   * of its group (its tier, or the free line). Played, skipped and removed
   * songs can come back; rejected ones (failed payments) can't.
   */
  /**
   * `undo`: the host pressed Undo right after skipping or removing this song,
   * so it goes back to the spot it left (within 10 minutes, same live, same
   * tier) instead of the end of its tier.
   */
  async requeueFromHistory(userId: string, id: string, entryId: string, opts: { undo?: boolean } = {}) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<any[]>`
        SELECT id, status, "hostId", "stationId" FROM "live_sessions" WHERE id = ${id}::uuid FOR UPDATE
      `;
      if (!locked.length) throw new NotFoundException("Live session not found");
      const session = locked[0];
      if (session.hostId !== userId) throw new ForbiddenException("You do not own this live session");
      if (session.status === LiveSessionStatus.ENDED) {
        throw new ConflictException("This broadcast has ended");
      }

      const entry = await tx.queueEntry.findUnique({
        where: { id: entryId },
        include: { liveSession: { select: { stationId: true } } },
      });
      // History spans the station's broadcasts, so the song may come from an earlier one
      if (!entry || entry.liveSession.stationId !== session.stationId) {
        throw new NotFoundException("Queue entry not found");
      }
      const fromHistory: string[] = [
        QueueStatus.MOVED_TO_HISTORY,
        QueueStatus.COMPLETED,
        QueueStatus.SKIPPED,
        QueueStatus.REMOVED,
      ];
      if (!fromHistory.includes(entry.status)) {
        throw new ConflictException("Only songs in history can be put back in the queue");
      }

      let rank = entry.priorityRank;
      if (entry.liveSessionId !== id) {
        rank = (await adoptEntryIntoSession(tx, entry, id)) ?? rank;
      }

      const group = await tx.queueEntry.findMany({
        where: {
          liveSessionId: id,
          priorityRank: rank,
          status: { in: [QueueStatus.QUEUED, QueueStatus.NEXT] },
        },
        orderBy: { sortOrder: "asc" },
      });
      const leftAt = entry.skippedAt ?? entry.removedAt ?? null;
      const undoInPlace =
        opts.undo === true &&
        entry.liveSessionId === id &&
        (entry.status === QueueStatus.SKIPPED || entry.status === QueueStatus.REMOVED) &&
        leftAt !== null &&
        Date.now() - new Date(leftAt).getTime() < 10 * 60 * 1000 &&
        !group.some((g: any) => Number(g.sortOrder) === Number(entry.sortOrder));
      const { midpoint } = undoInPlace
        ? { midpoint: entry.sortOrder }
        : this.queueOrderingService.calculateNewSortOrder(ReorderIntent.BOTTOM, group as any);

      await tx.queueEntry.update({
        where: { id: entryId },
        data: {
          status: QueueStatus.QUEUED,
          sortOrder: midpoint!,
          completedAt: null,
          movedToHistoryAt: null,
          skippedAt: null,
          removedAt: null,
          loadedIntoPlayerAt: null,
        },
      });
      await tx.submission.update({
        where: { id: entry.submissionId },
        data: { currentQueueStatus: QueueStatus.QUEUED },
      });

      await appendQueueEvent(tx, {
        queueEntryId: entryId,
        liveSessionId: id,
        actingUserId: userId,
        eventType: "REQUEUED",
        previousState: entry.status,
        newState: QueueStatus.QUEUED,
        reason: undoInPlace ? "Undone: back in its place" : "Put back in the queue from history",
      });
      const updated = await tx.liveSession.update({
        where: { id },
        data: { queueRevision: { increment: 1 } },
        select: { queueRevision: true },
      });
      this.events.emit(id, "queue.entryRequeued", { queueRevision: updated.queueRevision, entryId });
      return { success: true };
    });
  }

  async clearPlayer(userId: string, id: string, expectedQueueRevision: number) {
    return this.prisma.$transaction(async (tx) => {
      const lockedSessions = await tx.$queryRaw<any[]>`
        SELECT id, status, "hostId", "queueRevision", "currentQueueEntryId" FROM "live_sessions" WHERE id = ${id}::uuid FOR UPDATE
      `;

      if (!lockedSessions.length)
        throw new NotFoundException("Live session not found");
      const session = lockedSessions[0];

      if (session.hostId !== userId)
        throw new ForbiddenException("You do not own this live session");
      if (session.queueRevision !== expectedQueueRevision)
        throw new ConflictException("Stale queue revision");

      if (session.currentQueueEntryId) {
        // Clear Now Playing: restore to origin in queue, do NOT mark completed or moved to history
        const currentEntry = await tx.queueEntry.findUnique({
          where: { id: session.currentQueueEntryId },
        });
        if (currentEntry && currentEntry.status === QueueStatus.PLAYING) {
          const originRank =
            currentEntry.originPriorityRank ?? currentEntry.priorityRank;
          const originSort =
            currentEntry.originSortOrder ?? currentEntry.sortOrder;
          await tx.queueEntry.update({
            where: { id: currentEntry.id },
            data: {
              status: QueueStatus.QUEUED,
              priorityRank: originRank,
              sortOrder: originSort,
              loadedIntoPlayerAt: null,
              originPriorityRank: null,
              originSortOrder: null,
            },
          });
          await appendQueueEvent(tx, { queueEntryId: currentEntry.id, liveSessionId: id, actingUserId: userId, eventType: "BACK_TO_QUEUE", newState: QueueStatus.QUEUED });
          await tx.submission.update({
            where: { id: currentEntry.submissionId },
            data: { currentQueueStatus: QueueStatus.QUEUED },
          });
        }
      } else {
        // Nothing to clear, no-op
        return { success: true };
      }

      await tx.liveSession.update({
        where: { id, queueRevision: expectedQueueRevision },
        data: {
          queueRevision: { increment: 1 },
          currentQueueEntryId: null,
        },
      });

      this.events.emit(id, "player.cleared", { queueRevision: expectedQueueRevision + 1, currentQueueEntryId: null });
      return { success: true };
    });
  }

  async moveToNext(
    userId: string,
    id: string,
    entryId: string,
    expectedQueueRevision: number,
    /** Who pressed it, when not the host (a moderator), for the action log */
    actorId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const lockedSessions = await tx.$queryRaw<any[]>`
        SELECT id, status, "hostId", "queueRevision" FROM "live_sessions" WHERE id = ${id}::uuid FOR UPDATE
      `;

      if (!lockedSessions.length)
        throw new NotFoundException("Live session not found");
      const session = lockedSessions[0];

      if (session.hostId !== userId)
        throw new ForbiddenException("You do not own this live session");
      if (session.queueRevision !== expectedQueueRevision)
        throw new ConflictException("Stale queue revision");

      const entryToMove = await tx.queueEntry.findUnique({
        where: { id: entryId },
      });

      if (
        !entryToMove ||
        entryToMove.liveSessionId !== id ||
        entryToMove.status !== QueueStatus.QUEUED
      ) {
        throw new BadRequestException("Invalid entry to move");
      }

      const groupEntries = await tx.queueEntry.findMany({
        where: {
          liveSessionId: id,
          status: QueueStatus.QUEUED,
          priorityRank: entryToMove.priorityRank,
        },
        orderBy: { sortOrder: "asc" },
      });

      if (
        this.queueOrderingService.isNoOp(
          entryId,
          ReorderIntent.TOP,
          groupEntries,
        )
      ) {
        return { success: true }; // No-op, no revision increment
      }

      const { needsRebalance, midpoint } =
        this.queueOrderingService.calculateNewSortOrder(
          ReorderIntent.TOP,
          groupEntries,
        );

      if (needsRebalance) {
        // If rebalance is needed, we apply it to the group (excluding the moved entry to simulate TOP)
        const groupWithoutMoved = groupEntries.filter((e) => e.id !== entryId);
        // Prepend the moved entry to top
        const rebalanced = this.queueOrderingService.generateRebalanceUpdates([
          entryToMove,
          ...groupWithoutMoved,
        ]);

        for (const update of rebalanced) {
          await tx.queueEntry.update({
            where: { id: update.id },
            data: { sortOrder: update.sortOrder },
          });
        }
      } else {
        await tx.queueEntry.update({
          where: { id: entryId },
          data: { sortOrder: midpoint },
        });
      }

      await appendQueueEvent(tx, { queueEntryId: entryId, liveSessionId: id, actingUserId: actorId ?? userId, eventType: "MAKE_NEXT", newState: QueueStatus.QUEUED });
      await tx.liveSession.update({
        where: { id, queueRevision: expectedQueueRevision },
        data: { queueRevision: { increment: 1 } },
      });

      return { success: true };
    });
  }

  /**
   * The host moves a waiting song to another priority tier, or back to the
   * free line. `paidOutside` records that the person paid the host some other
   * way (PayPal, gifts, cash), so the console can show why it moved. Moving a
   * song down never refunds a payment made through TheQueue.
   */
  async changeEntryTier(
    userId: string,
    liveSessionId: string,
    entryId: string,
    dto: import("@platform/types").HostTierChangeInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<any[]>`
        SELECT id, "hostId" FROM "live_sessions" WHERE id = ${liveSessionId}::uuid FOR UPDATE
      `;
      if (!locked.length) throw new NotFoundException("Live session not found");
      if (locked[0].hostId !== userId) {
        throw new ForbiddenException("Not authorized to modify queue entries for this live session");
      }

      return this.applyTierChange(tx, userId, liveSessionId, entryId, dto);
    });
  }

  /** The tier move itself; the caller holds the broadcast's row lock. */
  private async applyTierChange(
    tx: any,
    userId: string,
    liveSessionId: string,
    entryId: string,
    dto: import("@platform/types").HostTierChangeInput,
    opts: { freeSkip?: boolean } = {},
  ) {
    {
      const entry = await tx.queueEntry.findFirst({
        where: { id: entryId, liveSessionId },
        include: { submission: true },
      });
      if (!entry) throw new NotFoundException("Queue entry not found");
      if (entry.status !== QueueStatus.QUEUED && entry.status !== QueueStatus.NEXT) {
        throw new ConflictException("Only songs waiting in the queue can change priority");
      }

      const toFree = dto.destinationType === "FREE";
      const tier = toFree
        ? null
        : await tx.livePriorityTierSnapshot.findFirst({
            where: { id: dto.tierSnapshotId, liveSessionId },
          });
      if (!toFree && !tier) throw new NotFoundException("That tier isn't part of this broadcast");

      const wasFree = !entry.submission.isPriority;
      const note = dto.note?.trim() || null;
      const sameTier = toFree ? wasFree : entry.submission.priorityTierSnapshotId === tier!.id;
      if (sameTier && !dto.paidOutside) {
        return { success: true, message: toFree ? "Already on the free line" : `Already in ${tier!.name}` };
      }

      const newRank = toFree ? 0 : tier!.priorityRank;
      const entryData: any = { priorityRank: newRank };

      if (!sameTier) {
        const destination = await tx.queueEntry.findMany({
          where: {
            liveSessionId,
            priorityRank: newRank,
            status: { in: [QueueStatus.QUEUED, QueueStatus.NEXT] },
            id: { not: entryId },
          },
          orderBy: { sortOrder: "asc" },
        });
        if (toFree && entry.tierOriginSortOrder !== null) {
          // Back where it was on the free line
          entryData.sortOrder = entry.tierOriginSortOrder;
          entryData.tierOriginPriorityRank = null;
          entryData.tierOriginSortOrder = null;
        } else {
          entryData.sortOrder = this.queueOrderingService.calculateNewSortOrder(
            ReorderIntent.BOTTOM,
            destination as any,
          ).midpoint;
          if (wasFree && entry.tierOriginSortOrder === null) {
            // Remember its free-line place in case it's moved back
            entryData.tierOriginPriorityRank = entry.priorityRank;
            entryData.tierOriginSortOrder = entry.sortOrder;
          }
        }
      }

      await tx.submission.update({
        where: { id: entry.submissionId },
        data: {
          isPriority: !toFree,
          priorityTierSnapshotId: toFree ? null : tier!.id,
          ...(toFree
            ? { priorityGrantedByHostAt: null, priorityGrantNote: null }
            : opts.freeSkip
              ? { priorityGrantedByHostAt: null, priorityGrantNote: FREE_SKIP_NOTE }
              : dto.paidOutside
              ? { priorityGrantedByHostAt: new Date(), priorityGrantNote: note }
              : {}),
        },
      });
      await tx.queueEntry.update({ where: { id: entryId }, data: entryData });

      // The event's states are queue statuses (unchanged here); the tier move
      // goes in the reason
      const fromName = wasFree
        ? "Free line"
        : (await tx.livePriorityTierSnapshot.findUnique({ where: { id: entry.submission.priorityTierSnapshotId ?? "" } }))?.name ?? "Priority";
      const move = `${fromName} → ${toFree ? "Free line" : tier!.name}`;
      await appendQueueEvent(tx, {
        queueEntryId: entryId,
        liveSessionId,
        actingUserId: userId,
        eventType: "TIER_CHANGED",
        previousState: entry.status,
        newState: entry.status,
        reason: opts.freeSkip
          ? `Free skip: ${move}`
          : dto.paidOutside
          ? `${move}. Paid outside TheQueue${note ? `: ${note}` : ""}`
          : note
            ? `${move}. ${note}`
            : move,
      });
      const bumped = await tx.liveSession.update({
        where: { id: liveSessionId },
        data: { queueRevision: { increment: 1 } },
        select: { queueRevision: true },
      });
      this.events.emit(liveSessionId, "queue.tierChanged", { queueRevision: bumped.queueRevision, entryId });

      return { success: true };
    }
  }

  /**
   * The host drags a waiting song to a new spot within its own tier (or
   * within the free line). Songs can't be dragged across tiers; use Change
   * priority for that.
   */
  async reorderEntry(
    userId: string,
    liveSessionId: string,
    entryId: string,
    dto: { intent: ReorderIntent; targetEntryId?: string; expectedQueueRevision: number },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<any[]>`
        SELECT id, "hostId", status, "queueRevision" FROM "live_sessions" WHERE id = ${liveSessionId}::uuid FOR UPDATE
      `;
      if (!locked.length) throw new NotFoundException("Live session not found");
      const session = locked[0];
      if (session.hostId !== userId) throw new ForbiddenException("You do not own this live session");
      if (session.status === LiveSessionStatus.ENDED) throw new ConflictException("This broadcast has ended");
      if (session.queueRevision !== dto.expectedQueueRevision) {
        throw new ConflictException("The queue changed. Try again.");
      }

      const waiting = [QueueStatus.QUEUED, QueueStatus.NEXT];
      const entry = await tx.queueEntry.findFirst({ where: { id: entryId, liveSessionId } });
      if (!entry || !waiting.includes(entry.status as QueueStatus)) {
        throw new NotFoundException("That song isn't waiting in the queue");
      }
      if (dto.targetEntryId) {
        const target = await tx.queueEntry.findFirst({ where: { id: dto.targetEntryId, liveSessionId } });
        if (!target || !waiting.includes(target.status as QueueStatus)) {
          throw new NotFoundException("That song isn't waiting in the queue");
        }
        if (target.priorityRank !== entry.priorityRank) {
          throw new BadRequestException("Songs can only be dragged within their own tier. Use Change priority to move tiers.");
        }
      }

      const fullGroup = await tx.queueEntry.findMany({
        where: { liveSessionId, priorityRank: entry.priorityRank, status: { in: waiting } },
        orderBy: { sortOrder: "asc" },
      });
      if (this.queueOrderingService.isNoOp(entryId, dto.intent, fullGroup as any, dto.targetEntryId)) {
        return { success: true, queueRevision: session.queueRevision };
      }

      let group = fullGroup.filter((e) => e.id !== entryId);
      let placement = this.queueOrderingService.calculateNewSortOrder(dto.intent, group as any, dto.targetEntryId);
      if (placement.needsRebalance) {
        // Spread the group out again, then place the song
        for (const u of this.queueOrderingService.generateRebalanceUpdates(group)) {
          await tx.queueEntry.update({ where: { id: u.id }, data: { sortOrder: u.sortOrder } });
        }
        group = await tx.queueEntry.findMany({
          where: { liveSessionId, priorityRank: entry.priorityRank, status: { in: waiting }, id: { not: entryId } },
          orderBy: { sortOrder: "asc" },
        });
        placement = this.queueOrderingService.calculateNewSortOrder(dto.intent, group as any, dto.targetEntryId);
      }

      await tx.queueEntry.update({ where: { id: entryId }, data: { sortOrder: placement.midpoint! } });
      await appendQueueEvent(tx, {
        queueEntryId: entryId,
        liveSessionId,
        actingUserId: userId,
        eventType: "REORDERED",
        previousState: entry.status,
        newState: entry.status,
        reason: dto.targetEntryId ? `Moved ${dto.intent.toLowerCase()} another song` : `Moved to the ${dto.intent.toLowerCase()} of its tier`,
      });
      const updated = await tx.liveSession.update({
        where: { id: liveSessionId },
        data: { queueRevision: { increment: 1 } },
        select: { queueRevision: true },
      });
      this.events.emit(liveSessionId, "queue.reordered", { queueRevision: updated.queueRevision, entryId });
      return { success: true, queueRevision: updated.queueRevision };
    });
  }

  /**
   * Free skip: picks a random song waiting on the free line and boosts it to
   * the tier the host chose in Settings. No payment is involved.
   */
  async freeSkip(userId: string, liveSessionId: string) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<any[]>`
        SELECT id, "hostId", "stationId", status FROM "live_sessions" WHERE id = ${liveSessionId}::uuid FOR UPDATE
      `;
      if (!locked.length) throw new NotFoundException("Live session not found");
      const session = locked[0];
      if (session.hostId !== userId) throw new ForbiddenException("You do not own this live session");
      if (session.status === LiveSessionStatus.ENDED) throw new ConflictException("This broadcast has ended");

      const setting = await tx.stationSetting.findUnique({
        where: { stationId_key: { stationId: session.stationId, key: FREE_SKIP_TIER_KEY } },
      });
      if (!setting?.value) {
        throw new BadRequestException("Choose a free skip tier in Settings → Queue first");
      }
      const tier = await tx.livePriorityTierSnapshot.findFirst({
        where: { liveSessionId, priorityTierId: setting.value, isActive: true },
      });
      if (!tier) {
        throw new BadRequestException(
          "Your free skip tier isn't active in this broadcast. Pick another tier in Settings → Queue.",
        );
      }

      const candidates = await tx.queueEntry.findMany({
        where: { liveSessionId, status: QueueStatus.QUEUED, submission: { isPriority: false } },
        select: { id: true },
      });
      if (!candidates.length) throw new ConflictException("No songs are waiting on the free line");
      const pick = candidates[randomInt(candidates.length)];

      await this.applyTierChange(
        tx,
        userId,
        liveSessionId,
        pick.id,
        { destinationType: "PRIORITY_TIER", tierSnapshotId: tier.id },
        { freeSkip: true },
      );

      const chosen = await tx.queueEntry.findUnique({
        where: { id: pick.id },
        include: { submission: { include: { trackSnapshot: true, submittingUser: { select: { displayName: true, username: true } } } } },
      });
      const snap = chosen?.submission.trackSnapshot;
      return {
        success: true,
        entryId: pick.id,
        tierName: tier.name,
        songName: snap?.songName ?? "Untitled Track",
        artistName: snap?.artistName ?? "Unknown Artist",
        submitterName:
          chosen?.submission.submittingUser?.displayName || chosen?.submission.submittingUser?.username || "Listener",
      };
    });
  }

  /** Empties the host's history (it otherwise carries across broadcasts). */
  async clearHistory(userId: string, liveSessionId: string) {
    const session = await this.prisma.liveSession.findUnique({ where: { id: liveSessionId } });
    if (!session) throw new NotFoundException("Live session not found");
    if (session.hostId !== userId) throw new ForbiddenException("You do not own this live session");
    await this.prisma.station.update({
      where: { id: session.stationId },
      data: { historyClearedAt: new Date() },
    });
    const updated = await this.prisma.liveSession.update({
      where: { id: liveSessionId },
      data: { queueRevision: { increment: 1 } },
      select: { queueRevision: true },
    });
    this.events.emit(liveSessionId, "queue.historyCleared", { queueRevision: updated.queueRevision });
    return { success: true };
  }

  async updateConfiguration(
    userId: string,
    liveSessionId: string,
    dto: import("./dto/update-live-session-config.dto").UpdateLiveSessionConfigDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const liveSession = await tx.liveSession.findUnique({
        where: { id: liveSessionId },
      });
      if (!liveSession || liveSession.hostId !== userId) {
        throw new ForbiddenException(
          "Not authorized to configure this live session",
        );
      }

      // Update LiveSession properties
      const lsUpdateData: any = {};
      if (dto.submissionsOpen !== undefined)
        lsUpdateData.submissionsOpen = dto.submissionsOpen;
      if (dto.freeLineOpen !== undefined)
        lsUpdateData.freeLineOpen = dto.freeLineOpen;
      if (dto.paidSubmissionsOpen !== undefined)
        lsUpdateData.paidSubmissionsOpen = dto.paidSubmissionsOpen;

      if (Object.keys(lsUpdateData).length > 0) {
        await tx.liveSession.update({
          where: { id: liveSessionId },
          data: lsUpdateData,
        });
      }

      // Opening the free line in a live that started without one has to turn the
      // line itself on too, or it looks open and still refuses every song
      if (dto.freeLineOpen === true) {
        await tx.freeLineConfiguration.updateMany({
          where: { liveSessionId, isEnabled: false },
          data: { isEnabled: true },
        });
      }

      // Update FreeLineConfiguration
      if (dto.freeLine) {
        const currentFreeLine = await tx.freeLineConfiguration.findFirst({
          where: { liveSessionId },
          orderBy: { createdAt: "desc" },
        });
        if (currentFreeLine) {
          await tx.freeLineConfiguration.update({
            where: { id: currentFreeLine.id },
            data: {
              isEnabled:
                dto.freeLine.isEnabled !== undefined
                  ? dto.freeLine.isEnabled
                  : currentFreeLine.isEnabled,
              maxFreeSubmissionsPerUser:
                dto.freeLine.maxFreeSubmissionsPerUser !== undefined
                  ? dto.freeLine.maxFreeSubmissionsPerUser!
                  : currentFreeLine.maxFreeSubmissionsPerUser,
              totalFreeCapacityLimit:
                dto.freeLine.totalFreeCapacityLimit !== undefined
                  ? dto.freeLine.totalFreeCapacityLimit
                  : currentFreeLine.totalFreeCapacityLimit,
              activeEntryCapacityLimit:
                dto.freeLine.activeEntryCapacityLimit !== undefined
                  ? dto.freeLine.activeEntryCapacityLimit
                  : currentFreeLine.activeEntryCapacityLimit,
            },
          });
        }
      }

      // Update PriorityTiers
      if (dto.priorityTiers && dto.priorityTiers.length > 0) {
        for (const tierDto of dto.priorityTiers) {
          const currentTier = await tx.livePriorityTierSnapshot.findFirst({
            where: { id: tierDto.id, liveSessionId },
          });
          if (currentTier) {
            await tx.livePriorityTierSnapshot.update({
              where: { id: tierDto.id },
              data: {
                name:
                  tierDto.name !== undefined ? tierDto.name : currentTier.name,
                priceCents:
                  tierDto.priceCents !== undefined
                    ? tierDto.priceCents
                    : currentTier.priceCents,
                isActive:
                  tierDto.isActive !== undefined
                    ? tierDto.isActive
                    : currentTier.isActive,
                maxPurchasesPerUserPerLive:
                  tierDto.maxPurchasesPerUserPerLive !== undefined
                    ? tierDto.maxPurchasesPerUserPerLive
                    : currentTier.maxPurchasesPerUserPerLive,
              },
            });
          }
        }
      }

      return { success: true };
    });
  }

  async skipQueueEntry(
    userId: string,
    id: string,
    entryId: string,
    expectedQueueRevision?: number,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const lockedSessions = await tx.$queryRaw<any[]>`
        SELECT id, status, "hostId", "queueRevision", "currentQueueEntryId" FROM "live_sessions" WHERE id = ${id}::uuid FOR UPDATE
      `;
      if (!lockedSessions.length)
        throw new NotFoundException("Live session not found");
      const session = lockedSessions[0];
      if (session.hostId !== userId)
        throw new ForbiddenException("You do not own this live session");
      if (
        expectedQueueRevision !== undefined &&
        session.queueRevision !== expectedQueueRevision
      ) {
        throw new ConflictException("Stale queue revision");
      }

      const entry = await tx.queueEntry.findUnique({ where: { id: entryId } });
      if (!entry || entry.liveSessionId !== id)
        throw new NotFoundException("Queue entry not found");

      await tx.queueEntry.update({
        where: { id: entryId },
        data: {
          status: QueueStatus.SKIPPED,
          skippedAt: new Date(),
          loadedIntoPlayerAt: null,
        },
      });

      await appendQueueEvent(tx, { queueEntryId: entryId, liveSessionId: id, actingUserId: userId, eventType: "SKIP", newState: QueueStatus.SKIPPED });
      await tx.submission.update({
        where: { id: entry.submissionId },
        data: { currentQueueStatus: QueueStatus.SKIPPED },
      });

      const isCurrent = session.currentQueueEntryId === entryId;
      await tx.liveSession.update({
        where: { id },
        data: {
          queueRevision: { increment: 1 },
          ...(isCurrent
            ? { currentQueueEntryId: null, currentTrackId: null }
            : {}),
        },
      });

      this.events.emit(id, "queue.entrySkipped", {
        queueRevision: session.queueRevision + 1,
        entryId,
        isCurrent,
      });
      return { success: true };
    });
  }

  async completeQueueEntry(
    userId: string,
    id: string,
    entryId: string,
    expectedQueueRevision?: number,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const lockedSessions = await tx.$queryRaw<any[]>`
        SELECT id, status, "hostId", "queueRevision", "currentQueueEntryId" FROM "live_sessions" WHERE id = ${id}::uuid FOR UPDATE
      `;
      if (!lockedSessions.length)
        throw new NotFoundException("Live session not found");
      const session = lockedSessions[0];
      if (session.hostId !== userId)
        throw new ForbiddenException("You do not own this live session");
      if (
        expectedQueueRevision !== undefined &&
        session.queueRevision !== expectedQueueRevision
      ) {
        throw new ConflictException("Stale queue revision");
      }

      const entry = await tx.queueEntry.findUnique({ where: { id: entryId } });
      if (!entry || entry.liveSessionId !== id)
        throw new NotFoundException("Queue entry not found");

      const now = new Date();
      // Only a play that reached 120s of continuous playback is a qualifying
      // play; anything shorter still moves to history but is never counted.
      const qualifies = hasQualifyingDuration(entry.loadedIntoPlayerAt, now);

      await tx.queueEntry.update({
        where: { id: entryId },
        data: {
          status: QueueStatus.MOVED_TO_HISTORY,
          completedAt: now,
          movedToHistoryAt: now,
          wasPlayed: true,
          playbackCompleted: true,
          loadedIntoPlayerAt: null,
        },
      });

      await appendQueueEvent(tx, { queueEntryId: entryId, liveSessionId: id, actingUserId: userId, eventType: "PLAYED", newState: QueueStatus.MOVED_TO_HISTORY });
      const sub = await tx.submission.update({
        where: { id: entry.submissionId },
        data: { currentQueueStatus: QueueStatus.MOVED_TO_HISTORY },
      });
      if (sub?.sourceTrackId) {
        await tx.track.updateMany({
          where: { id: sub.sourceTrackId },
          data: { lastPlayedAt: now },
        });
      }

      if (qualifies) {
        await recordQualifyingPlay(tx, {
          queueEntryId: entryId,
          liveSessionId: id,
          hostUserId: session.hostId,
          now,
        });
      }

      const isCurrent = session.currentQueueEntryId === entryId;
      await tx.liveSession.update({
        where: { id },
        data: {
          queueRevision: { increment: 1 },
          ...(isCurrent
            ? { currentQueueEntryId: null, currentTrackId: null }
            : {}),
        },
      });

      this.events.emit(id, "queue.entryCompleted", {
        queueRevision: session.queueRevision + 1,
        entryId,
        isCurrent,
      });
      return { success: true };
    });
  }

  async removeQueueEntry(
    userId: string,
    id: string,
    entryId: string,
    expectedQueueRevision?: number,
    /** Who pressed it, when not the host (a moderator), for the action log */
    actorId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const lockedSessions = await tx.$queryRaw<any[]>`
        SELECT id, status, "hostId", "queueRevision", "currentQueueEntryId" FROM "live_sessions" WHERE id = ${id}::uuid FOR UPDATE
      `;
      if (!lockedSessions.length)
        throw new NotFoundException("Live session not found");
      const session = lockedSessions[0];
      if (session.hostId !== userId)
        throw new ForbiddenException("You do not own this live session");
      if (
        expectedQueueRevision !== undefined &&
        session.queueRevision !== expectedQueueRevision
      ) {
        throw new ConflictException("Stale queue revision");
      }

      const entry = await tx.queueEntry.findUnique({ where: { id: entryId } });
      if (!entry || entry.liveSessionId !== id)
        throw new NotFoundException("Queue entry not found");

      await tx.queueEntry.update({
        where: { id: entryId },
        data: {
          status: QueueStatus.REMOVED,
          removedAt: new Date(),
          loadedIntoPlayerAt: null,
        },
      });

      await appendQueueEvent(tx, { queueEntryId: entryId, liveSessionId: id, actingUserId: actorId ?? userId, eventType: "REMOVE", newState: QueueStatus.REMOVED });
      await tx.submission.update({
        where: { id: entry.submissionId },
        data: { currentQueueStatus: QueueStatus.REMOVED },
      });

      const isCurrent = session.currentQueueEntryId === entryId;
      await tx.liveSession.update({
        where: { id },
        data: {
          queueRevision: { increment: 1 },
          ...(isCurrent
            ? { currentQueueEntryId: null, currentTrackId: null }
            : {}),
        },
      });

      this.events.emit(id, "queue.entryRemoved", {
        queueRevision: session.queueRevision + 1,
        entryId,
        isCurrent,
      });
      return { success: true };
    });
  }

  async getWeeklyTop3(
    sessionIdOrStationId: string,
    referenceDate: Date = new Date(),
  ): Promise<WeeklyTop3Response> {
    const period = getCurrentWeeklyPeriod(referenceDate);

    // Try finding station first, or finding session to get station
    let station: any = await this.prisma.station.findFirst({
      where: {
        OR: [
          { id: sessionIdOrStationId },
          { slug: sessionIdOrStationId },
        ],
      },
      include: {
        host: {
          include: {
            user: true,
          },
        },
      },
    });

    if (!station) {
      const session = await this.prisma.liveSession.findUnique({
        where: { id: sessionIdOrStationId },
        include: {
          station: {
            include: {
              host: {
                include: {
                  user: true,
                },
              },
            },
          },
        },
      });
      if (session) {
        station = session.station;
      }
    }

    if (!station) {
      throw new NotFoundException("Station not found");
    }

    const hostName =
      station.host?.user?.displayName || station.stationName;

    const top3Items = await this.rankWeeklyPlays(period, station.id);

    return {
      stationId: station.id,
      stationName: station.stationName,
      hostName,
      period: {
        start: period.startIso,
        end: period.endIso,
        timeZone: "America/New_York",
        formattedRange: period.formattedRange,
        periodKey: period.periodKey,
      },
      items: top3Items,
    };
  }
  /**
   * Site-wide weekly Top 3: the most-played songs across every host this
   * week. A play counts once per track, per host, per 4 hours (decided when
   * it was played), so a song played by several hosts counts for each.
   */
  async getSiteWeeklyTop3(referenceDate: Date = new Date()): Promise<WeeklyTop3Response> {
    const period = getCurrentWeeklyPeriod(referenceDate);
    return {
      stationId: null,
      stationName: "TheQueue",
      hostName: "All hosts",
      period: {
        start: period.startIso,
        end: period.endIso,
        timeZone: "America/New_York",
        formattedRange: period.formattedRange,
        periodKey: period.periodKey,
      },
      items: await this.rankWeeklyPlays(period),
    };
  }

  /** Top 3 tracks by counted plays in the period, on one station or (no stationId) site-wide. */
  async rankWeeklyPlays(
    period: ReturnType<typeof getCurrentWeeklyPeriod>,
    stationId?: string,
  ): Promise<WeeklyTop3Item[]> {

    // Counted plays in the period, read from the play log rather than the
    // queue entries: a song put back from history and counted again reuses
    // its queue entry, so only the log keeps every counted play. Whether a
    // play counts (once per track, per host, per 4 hours) was decided when it
    // was played, and the station is the one of the live it was played in.
    const countedPlays = await this.prisma.playbackEvent.findMany({
      where: {
        eventType: "QUALIFIED_PLAY",
        timestamp: {
          gte: period.startDate,
          lt: period.endDate,
        },
        ...(stationId ? { liveSession: { stationId } } : {}),
      },
      include: {
        queueEntry: {
          include: {
            submission: {
              include: {
                trackSnapshot: true,
                sourceTrack: true,
                artistIdentity: true,
              },
            },
          },
        },
      },
      orderBy: {
        timestamp: "asc",
      },
    });

    const aggregateMap = new Map<
      string,
      {
        trackId: string;
        songName: string;
        artistName: string;
        qualifyingPlayCount: number;
        lastQualifyingPlayAt?: string;
        spotifyUrl?: string | null;
        artistIdentityId?: string | null;
      }
    >();

    for (const play of countedPlays) {
      const entry = play.queueEntry;
      const sub = entry.submission;
      const songName =
        sub.trackSnapshot?.songName ||
        sub.sourceTrack?.songName ||
        "Unknown Track";
      const artistName =
        sub.trackSnapshot?.artistName ||
        sub.artistIdentity?.artistName ||
        "Unknown Artist";
      const trackId = sub.sourceTrackId || entry.playTrackKey || `${songName}___${artistName}`;
      let item = aggregateMap.get(trackId);
      if (!item) {
        const identity =
          sub.artistIdentity && !sub.artistIdentity.deletedAt ? sub.artistIdentity : null;
        item = {
          trackId,
          songName,
          artistName,
          qualifyingPlayCount: 0,
          spotifyUrl: identity?.spotifyUrl ?? null,
          artistIdentityId: identity?.id ?? null,
        };
        aggregateMap.set(trackId, item);
      }
      item.qualifyingPlayCount++;
      item.lastQualifyingPlayAt = play.timestamp.toISOString();
    }

    const aggregates = [...aggregateMap.values()];

    // Deterministic tie-breaking:
    // 1. play count DESC
    // 2. most recent play DESC
    // 3. stable ID ASC
    aggregates.sort((a, b) => {
      if (b.qualifyingPlayCount !== a.qualifyingPlayCount) {
        return b.qualifyingPlayCount - a.qualifyingPlayCount;
      }
      const timeA = a.lastQualifyingPlayAt
        ? new Date(a.lastQualifyingPlayAt).getTime()
        : 0;
      const timeB = b.lastQualifyingPlayAt
        ? new Date(b.lastQualifyingPlayAt).getTime()
        : 0;
      if (timeB !== timeA) {
        return timeB - timeA;
      }
      return a.trackId.localeCompare(b.trackId);
    });

    const top3Items: WeeklyTop3Item[] = aggregates.slice(0, 3).map((item, index) => ({
      rank: index + 1,
      trackId: item.trackId,
      songName: item.songName,
      artistName: item.artistName,
      qualifyingPlayCount: item.qualifyingPlayCount,
      lastQualifyingPlayAt: item.lastQualifyingPlayAt,
      spotifyUrl: item.spotifyUrl,
      artistIdentityId: item.artistIdentityId,
    }));

    return top3Items;
  }
}
