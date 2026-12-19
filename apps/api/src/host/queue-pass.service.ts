import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { LiveSessionStatus, PrismaClient, generateUuidV7 } from "@platform/database";
import { QueueStatus } from "@platform/types";
import type { QueuePassSummary, QueuePassState, QueuePassTarget } from "@platform/types";
import { appendQueueEvent } from "../live-sessions/queue-events";
import { LiveSessionsEventService } from "../live-sessions/live-sessions-event.service";
import { HostService } from "./host.service";

/** An offer nobody answered goes away after this */
const PASS_TTL_MS = 30 * 60 * 1000;
const ON_AIR = [LiveSessionStatus.LIVE, LiveSessionStatus.PAUSED];

/**
 * Pass the queue: a host offers the free-line songs still waiting in their
 * live (or their last live) to another host who is live now. Paid songs
 * never move, because their money went to the first host; they stay and
 * carry over as usual. Songs move only when the other host accepts.
 */
@Injectable()
export class QueuePassService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly host: HostService,
    private readonly events: LiveSessionsEventService,
  ) {}

  /** Free-line songs still waiting in a live */
  private freeWaiting(sessionId: string) {
    return this.prisma.queueEntry.findMany({
      where: {
        liveSessionId: sessionId,
        status: QueueStatus.QUEUED,
        submission: { isPriority: false },
      },
      orderBy: { sortOrder: "asc" },
      select: { id: true, submissionId: true, submission: { select: { submittingUserId: true, sourceTrackId: true } } },
    });
  }

  /** The live songs would be passed from: the one on air, else the last one */
  private async sourceSession(stationId: string) {
    return (
      (await this.prisma.liveSession.findFirst({
        where: { stationId, status: { in: ON_AIR } },
        orderBy: { startedAt: "desc" },
        select: { id: true },
      })) ??
      (await this.prisma.liveSession.findFirst({
        where: { stationId, status: LiveSessionStatus.ENDED },
        orderBy: { endedAt: "desc" },
        select: { id: true },
      }))
    );
  }

  private expired(p: { createdAt: Date }, now = Date.now()) {
    return now - p.createdAt.getTime() > PASS_TTL_MS;
  }

  /** Hosts live right now, other than you */
  async targets(userId: string): Promise<QueuePassTarget[]> {
    const { station } = await this.host.requireApprovedHost(userId);
    const lives = await this.prisma.liveSession.findMany({
      where: { status: { in: ON_AIR }, stationId: { not: station.id }, station: { deletedAt: null } },
      orderBy: { startedAt: "desc" },
      take: 50,
      select: {
        id: true,
        liveTitle: true,
        freeLineOpen: true,
        station: { select: { id: true, stationName: true, slug: true, host: { select: { publicHostName: true } } } },
      },
    });
    return lives.map((l) => ({
      stationId: l.station.id,
      stationName: l.station.stationName,
      hostName: l.station.host.publicHostName || l.station.stationName,
      slug: l.station.slug,
      liveTitle: l.liveTitle,
      freeLineOpen: l.freeLineOpen,
    }));
  }

  private async summary(p: any, now = Date.now()): Promise<QueuePassSummary> {
    const stations = await this.prisma.station.findMany({
      where: { id: { in: [p.fromStationId, p.toStationId] } },
      select: { id: true, stationName: true, host: { select: { publicHostName: true } } },
    });
    const name = (id: string) => {
      const s = stations.find((x) => x.id === id);
      return s ? s.host.publicHostName || s.stationName : "A host";
    };
    const status = p.status === "PENDING" && this.expired(p, now) ? "EXPIRED" : p.status;
    return {
      id: p.id,
      status,
      fromName: name(p.fromStationId),
      toName: name(p.toStationId),
      songCount: p.songCount,
      movedCount: p.movedCount,
      createdAt: p.createdAt.toISOString(),
    };
  }

  /** Your newest outgoing offer, and offers waiting for you */
  async state(userId: string): Promise<QueuePassState> {
    const { station } = await this.host.requireApprovedHost(userId);
    const since = new Date(Date.now() - 6 * 60 * 60 * 1000);
    const [outgoing, incoming] = await Promise.all([
      this.prisma.queuePass.findFirst({
        where: { fromStationId: station.id, createdAt: { gte: since } },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.queuePass.findMany({
        where: { toStationId: station.id, status: "PENDING", createdAt: { gte: new Date(Date.now() - PASS_TTL_MS) } },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
    ]);
    const source = await this.sourceSession(station.id);
    return {
      freeWaiting: source ? (await this.freeWaiting(source.id)).length : 0,
      outgoing: outgoing ? await this.summary(outgoing) : null,
      incoming: await Promise.all(incoming.map((p) => this.summary(p))),
    };
  }

  /** Offer your waiting free-line songs to a host who is live */
  async offer(userId: string, toStationId: string): Promise<QueuePassSummary> {
    const { station } = await this.host.requireApprovedHost(userId);
    if (toStationId === station.id) throw new BadRequestException("Pick another host");
    const target = await this.prisma.liveSession.findFirst({
      where: { stationId: toStationId, status: { in: ON_AIR }, station: { deletedAt: null } },
      select: { id: true },
    });
    if (!target) throw new BadRequestException("That host isn't live right now");
    const source = await this.sourceSession(station.id);
    const songs = source ? await this.freeWaiting(source.id) : [];
    if (!source || songs.length === 0) throw new BadRequestException("You have no free-line songs waiting to pass on");
    // One open offer at a time
    await this.prisma.queuePass.updateMany({
      where: { fromStationId: station.id, status: "PENDING" },
      data: { status: "CANCELLED", respondedAt: new Date() },
    });
    const pass = await this.prisma.queuePass.create({
      data: {
        id: generateUuidV7(),
        fromSessionId: source.id,
        fromStationId: station.id,
        toStationId,
        songCount: songs.length,
      },
    });
    this.events.emit(target.id, "queue.passOffered", { passId: pass.id });
    return this.summary(pass);
  }

  async cancel(userId: string, passId: string) {
    const { station } = await this.host.requireApprovedHost(userId);
    const res = await this.prisma.queuePass.updateMany({
      where: { id: passId, fromStationId: station.id, status: "PENDING" },
      data: { status: "CANCELLED", respondedAt: new Date() },
    });
    if (!res.count) throw new NotFoundException("That offer isn't open any more");
    return { success: true };
  }

  async decline(userId: string, passId: string) {
    const { station } = await this.host.requireApprovedHost(userId);
    const res = await this.prisma.queuePass.updateMany({
      where: { id: passId, toStationId: station.id, status: "PENDING" },
      data: { status: "DECLINED", respondedAt: new Date() },
    });
    if (!res.count) throw new NotFoundException("That offer isn't open any more");
    return { success: true };
  }

  /**
   * Take the songs: each waiting free-line song moves to the end of your
   * free line, in the order it was waiting. Songs from people you've
   * blocked, and songs already in your live, stay where they were.
   */
  async accept(userId: string, passId: string): Promise<QueuePassSummary> {
    const { station } = await this.host.requireApprovedHost(userId);
    const live = await this.prisma.liveSession.findFirst({
      where: { stationId: station.id, status: { in: ON_AIR } },
      orderBy: { startedAt: "desc" },
      select: { id: true, hostId: true },
    });
    if (!live) throw new BadRequestException("Go live first, then accept");

    const pass = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<any[]>`SELECT id FROM "queue_passes" WHERE id = ${passId}::uuid FOR UPDATE`;
      if (!locked.length) throw new NotFoundException("Offer not found");
      const pass = await tx.queuePass.findUniqueOrThrow({ where: { id: passId } });
      if (pass.toStationId !== station.id) throw new ForbiddenException("This offer isn't for you");
      if (pass.status !== "PENDING" || this.expired(pass)) throw new ConflictException("That offer isn't open any more");

      // Both lives are locked in a fixed order so two passes can't cross
      const [a, b] = [pass.fromSessionId, live.id].sort();
      await tx.$queryRaw`SELECT id FROM "live_sessions" WHERE id IN (${a}::uuid, ${b}::uuid) ORDER BY id FOR UPDATE`;

      const songs = await tx.queueEntry.findMany({
        where: { liveSessionId: pass.fromSessionId, status: QueueStatus.QUEUED, submission: { isPriority: false } },
        orderBy: { sortOrder: "asc" },
        select: { id: true, submissionId: true, submission: { select: { submittingUserId: true, sourceTrackId: true } } },
      });
      const blocked = new Set(
        (
          await tx.stationBlockedUser.findMany({
            where: { stationId: station.id, blockedUserId: { in: songs.map((s) => s.submission.submittingUserId) } },
            select: { blockedUserId: true },
          })
        ).map((b) => b.blockedUserId),
      );
      const already = new Set(
        (
          await tx.queueEntry.findMany({
            where: { liveSessionId: live.id, status: { in: [QueueStatus.QUEUED, QueueStatus.NEXT, QueueStatus.PLAYING] } },
            select: { submission: { select: { sourceTrackId: true } } },
          })
        ).map((e) => e.submission.sourceTrackId),
      );
      const last = await tx.queueEntry.findFirst({
        where: { liveSessionId: live.id, priorityRank: 0 },
        orderBy: { sortOrder: "desc" },
        select: { sortOrder: true },
      });
      let sortOrder = Number(last?.sortOrder ?? 0) + 1000;
      let moved = 0;
      for (const song of songs) {
        if (blocked.has(song.submission.submittingUserId) || already.has(song.submission.sourceTrackId)) continue;
        await appendQueueEvent(tx, {
          queueEntryId: song.id,
          liveSessionId: pass.fromSessionId,
          actingUserId: live.hostId,
          eventType: "PASSED_OUT",
          previousState: QueueStatus.QUEUED,
          newState: QueueStatus.QUEUED,
          reason: `Passed to ${station.stationName}`,
        });
        await tx.queueEntry.update({
          where: { id: song.id },
          data: { liveSessionId: live.id, priorityRank: 0, sortOrder },
        });
        await tx.submission.update({ where: { id: song.submissionId }, data: { liveSessionId: live.id } });
        await appendQueueEvent(tx, {
          queueEntryId: song.id,
          liveSessionId: live.id,
          actingUserId: live.hostId,
          eventType: "PASSED_IN",
          newState: QueueStatus.QUEUED,
          reason: "Passed from another host",
        });
        already.add(song.submission.sourceTrackId);
        sortOrder += 1000;
        moved++;
      }
      await tx.liveSession.update({ where: { id: live.id }, data: { queueRevision: { increment: 1 } } });
      await tx.liveSession.update({ where: { id: pass.fromSessionId }, data: { queueRevision: { increment: 1 } } });
      const done = await tx.queuePass.update({
        where: { id: passId },
        data: { status: "ACCEPTED", respondedAt: new Date(), toSessionId: live.id, movedCount: moved },
      });
      return done;
    });
    this.events.queueChanged(live.id, "passed-in");
    this.events.queueChanged(pass.fromSessionId, "passed-out");
    return this.summary(pass);
  }
}
