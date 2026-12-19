import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { LiveSessionStatus, PrismaClient, StationStatus, generateUuidV7 } from "@platform/database";
import type {
  HostQueueEntry,
  LiveActivityResponse,
  ModQueueEntry,
  ModQueueResponse,
  ModeratedStation,
  StationModeratorSummary,
} from "@platform/types";
import { LiveSessionsService } from "../live-sessions/live-sessions.service";
import { liveActivity } from "../live-sessions/live-activity";

const ON_AIR = [LiveSessionStatus.LIVE, LiveSessionStatus.PAUSED];
export const MAX_MODERATORS = 20;

const toModEntry = (e: HostQueueEntry): ModQueueEntry => ({
  id: e.id,
  songName: e.songName,
  artistName: e.artistName,
  submitterName: e.submitterName,
  isPriority: e.isPriority,
  tierName: e.tierName,
  colorSlot: e.colorSlot,
  status: e.status,
  durationSeconds: e.durationSeconds,
  artistNote: e.artistNote ?? null,
});

/**
 * Station moderators: people a host trusts to help run the queue during a
 * live. They can remove a song or move one up next. They can't touch money,
 * tiers, settings or blocks, and can't go live or end a live.
 */
@Injectable()
export class ModeratorsService {
  private readonly logger = new Logger(ModeratorsService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly liveSessions: LiveSessionsService,
  ) {}

  // ------------------------------------------------------------ host side

  async list(stationId: string): Promise<StationModeratorSummary[]> {
    const rows = await this.prisma.stationModerator.findMany({
      where: { stationId },
      orderBy: { addedAt: "asc" },
      include: { user: { select: { id: true, username: true, displayName: true } } },
    });
    return rows.map((r) => ({
      userId: r.user.id,
      username: r.user.username,
      displayName: r.user.displayName,
      addedAt: r.addedAt.toISOString(),
    }));
  }

  async add(station: { id: string; hostId: string }, hostUserId: string, username: string) {
    const handle = (username ?? "").trim().replace(/^@/, "").toLowerCase();
    if (!handle) throw new BadRequestException("Enter a username");
    const user = await this.prisma.user.findFirst({ where: { normalizedUsername: handle, deletedAt: null }, select: { id: true } });
    if (!user) throw new NotFoundException(`No one is called @${handle}`);
    if (user.id === hostUserId) throw new BadRequestException("You already run your station");
    const count = await this.prisma.stationModerator.count({ where: { stationId: station.id } });
    if (count >= MAX_MODERATORS) throw new BadRequestException(`Up to ${MAX_MODERATORS} moderators`);
    await this.prisma.stationModerator.upsert({
      where: { stationId_userId: { stationId: station.id, userId: user.id } },
      create: { id: generateUuidV7(), stationId: station.id, userId: user.id },
      update: {},
    });
    return this.list(station.id);
  }

  async remove(stationId: string, userId: string) {
    await this.prisma.stationModerator.deleteMany({ where: { stationId, userId } });
    return this.list(stationId);
  }

  // ------------------------------------------------------------- mod side

  /** Stations you help moderate */
  async mine(userId: string): Promise<ModeratedStation[]> {
    // Hosts who are guests in a collab help run the lead's shared queue
    const collabLeads = await this.collabLeadStations(userId);
    const rows = await this.prisma.stationModerator.findMany({
      where: { userId, station: { deletedAt: null, status: { not: StationStatus.ARCHIVED } } },
      include: {
        station: {
          include: {
            host: { select: { publicHostName: true } },
            liveSessions: { where: { status: { in: ON_AIR } }, select: { id: true }, take: 1 },
          },
        },
      },
    });
    const extra = collabLeads.length
      ? await this.prisma.station.findMany({
          where: { id: { in: collabLeads }, deletedAt: null, NOT: { id: { in: rows.map((r) => r.stationId) } } },
          include: {
            host: { select: { publicHostName: true } },
            liveSessions: { where: { status: { in: ON_AIR } }, select: { id: true }, take: 1 },
          },
        })
      : [];
    return [...rows, ...extra.map((station) => ({ station }))]
      .map((r) => ({
        slug: r.station.slug,
        stationName: r.station.stationName,
        hostName: r.station.host.publicHostName,
        isLive: r.station.liveSessions.length > 0,
      }))
      .sort((a, b) => Number(b.isLive) - Number(a.isLive) || a.stationName.localeCompare(b.stationName));
  }

  /** Lead stations of the active collabs you're an accepted guest in */
  private async collabLeadStations(userId: string): Promise<string[]> {
    const rows = await this.prisma.collabMember.findMany({
      where: { userId, isLead: false, status: "ACCEPTED", collab: { status: "ACTIVE" } },
      select: { collab: { select: { leadStationId: true } } },
    });
    return rows.map((r) => r.collab.leadStationId);
  }

  /** The station and its live, after checking you moderate it (and the host still runs it) */
  private async context(slug: string, userId: string) {
    const station = await this.prisma.station.findFirst({
      where: { slug: (slug ?? "").toLowerCase(), deletedAt: null },
      include: { host: { select: { userId: true, publicHostName: true, isApproved: true, suspendedAt: true, revokedAt: true } } },
    });
    if (!station) throw new NotFoundException("Station not found");
    const mod = await this.prisma.stationModerator.findUnique({
      where: { stationId_userId: { stationId: station.id, userId } },
    });
    if (!mod && !(await this.collabLeadStations(userId)).includes(station.id)) {
      throw new ForbiddenException("You're not a moderator for this station");
    }
    const live = await this.prisma.liveSession.findFirst({
      where: { stationId: station.id, status: { in: ON_AIR } },
      orderBy: { startedAt: "desc" },
      select: { id: true, liveTitle: true, queueRevision: true },
    });
    return { station, live, hostUserId: station.host.userId };
  }

  async queue(slug: string, userId: string): Promise<ModQueueResponse> {
    const { station, live, hostUserId } = await this.context(slug, userId);
    const base = { stationName: station.stationName, hostName: station.host.publicHostName };
    if (!live) return { ...base, isLive: false, liveTitle: null, current: null, waiting: [] };
    const q = await this.liveSessions.getHostQueue(hostUserId, live.id);
    const current = q.active.find((e) => e.id === q.currentQueueEntryId) ?? null;
    return {
      ...base,
      isLive: true,
      liveSessionId: live.id,
      liveTitle: live.liveTitle,
      current: current ? toModEntry(current) : null,
      waiting: q.active.filter((e) => e.id !== q.currentQueueEntryId && e.status !== "PLAYING").map(toModEntry),
    };
  }

  /** Take a song out of the queue (it shows as Removed for the host) */
  async removeSong(slug: string, userId: string, entryId: string) {
    const { live, hostUserId, station } = await this.context(slug, userId);
    if (!live) throw new BadRequestException("The host isn't live");
    const result = await this.liveSessions.removeQueueEntry(hostUserId, live.id, entryId, undefined, userId);
    this.logger.log(`Moderator ${userId} removed queue entry ${entryId} on ${station.slug}`);
    return result;
  }

  /** Move a song up to play next */
  async playNext(slug: string, userId: string, entryId: string) {
    const { live, hostUserId, station } = await this.context(slug, userId);
    if (!live) throw new BadRequestException("The host isn't live");
    const result = await this.liveSessions.moveToNext(hostUserId, live.id, entryId, live.queueRevision, userId);
    this.logger.log(`Moderator ${userId} moved queue entry ${entryId} up next on ${station.slug}`);
    return result;
  }

  /** What happened in the live, for the moderators' action log */
  async activity(slug: string, userId: string, moderatorsOnly: boolean, before?: number): Promise<LiveActivityResponse> {
    const { live } = await this.context(slug, userId);
    if (!live) return { items: [], hasMore: false };
    return liveActivity(this.prisma, live.id, { moderatorsOnly, limit: 80, before });
  }

  /** Whether you moderate this station (for showing the Moderate button) */
  async isModerator(slug: string, userId: string) {
    const station = await this.prisma.station.findFirst({ where: { slug: (slug ?? "").toLowerCase(), deletedAt: null }, select: { id: true } });
    if (!station) return { moderator: false };
    const mod = await this.prisma.stationModerator.findUnique({ where: { stationId_userId: { stationId: station.id, userId } } });
    return { moderator: Boolean(mod) || (await this.collabLeadStations(userId)).includes(station.id) };
  }
}
