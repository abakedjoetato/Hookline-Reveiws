import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import type { CollabMemberStatus, CollabSplitInput, CollabState, CollabStatus, CollabSummary, CollabTarget } from "@platform/types";
import { COLLAB_ON_AIR } from "../collab/collab-core";
import { HostService } from "./host.service";

/** Most hosts that can share one live, the lead included */
export const MAX_COLLAB_HOSTS = 4;
const OPEN = ["PENDING", "ACTIVE"];

type CollabWithMembers = {
  id: string;
  status: string;
  leadStationId: string;
  leadSessionId: string;
  createdAt: Date;
  startedAt: Date | null;
  members: Array<{
    id: string;
    stationId: string;
    userId: string;
    isLead: boolean;
    sharePercent: number;
    status: string;
  }>;
};

/**
 * Collab lives. A live host starts one, picks up to three other hosts and
 * sets everyone's percentage of the host share (they add up to 100). Each
 * guest accepts or declines; changing the split asks everyone again. Once
 * every guest has accepted, the collab is ACTIVE: guests' station pages use
 * the lead's live and queue, and its paid songs are split (CollabPayouts).
 * It ends when the lead ends it or the lead's live ends; a guest can leave,
 * which ends it for everyone so nobody is paid at a split they didn't agree to.
 */
@Injectable()
export class CollabService {
  private readonly logger = new Logger(CollabService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly host: HostService,
  ) {}

  private payoutReady(p: { providerAccountId?: string | null; chargesEnabled?: boolean; payoutsEnabled?: boolean } | null | undefined) {
    return Boolean(p?.providerAccountId && p.chargesEnabled && p.payoutsEnabled);
  }

  private async primaryPayout(hostId: string) {
    return this.prisma.hostPayoutAccount.findFirst({
      where: { hostId, isPrimary: true, provider: "STRIPE", disabledAt: null },
      select: { providerAccountId: true, chargesEnabled: true, payoutsEnabled: true },
    });
  }

  private onAir(stationId: string) {
    return this.prisma.liveSession.findFirst({
      where: { stationId, status: { in: COLLAB_ON_AIR } },
      orderBy: { startedAt: "desc" },
      select: { id: true },
    });
  }

  /** Collabs whose lead live has ended are over */
  private async closeFinished(collabIds?: string[]) {
    const open = await this.prisma.collabLive.findMany({
      where: { status: { in: OPEN }, ...(collabIds ? { id: { in: collabIds } } : {}) },
      select: { id: true, leadSessionId: true },
    });
    if (!open.length) return;
    const onAir = await this.prisma.liveSession.findMany({
      where: { id: { in: open.map((c) => c.leadSessionId) }, status: { in: COLLAB_ON_AIR } },
      select: { id: true },
    });
    const live = new Set(onAir.map((s) => s.id));
    const done = open.filter((c) => !live.has(c.leadSessionId)).map((c) => c.id);
    if (done.length) {
      await this.prisma.collabLive.updateMany({
        where: { id: { in: done }, status: { in: OPEN } },
        data: { status: "ENDED", endedAt: new Date() },
      });
    }
  }

  private async summaries(collabs: CollabWithMembers[], userId: string): Promise<CollabSummary[]> {
    const stationIds = [...new Set(collabs.flatMap((c) => c.members.map((m) => m.stationId)))];
    const stations = await this.prisma.station.findMany({
      where: { id: { in: stationIds } },
      select: { id: true, stationName: true, slug: true, host: { select: { publicHostName: true } } },
    });
    const byId = new Map(stations.map((s) => [s.id, s]));
    return collabs.map((c) => {
      const lead = byId.get(c.leadStationId);
      return {
        id: c.id,
        status: c.status as CollabStatus,
        leadStationName: lead?.stationName ?? "A host",
        leadSlug: lead?.slug ?? "",
        createdAt: c.createdAt.toISOString(),
        startedAt: c.startedAt?.toISOString() ?? null,
        youLead: c.members.some((m) => m.isLead && m.userId === userId),
        members: [...c.members]
          .sort((a, b) => Number(b.isLead) - Number(a.isLead) || b.sharePercent - a.sharePercent)
          .map((m) => {
            const s = byId.get(m.stationId);
            return {
              id: m.id,
              stationId: m.stationId,
              stationName: s?.stationName ?? "A station",
              slug: s?.slug ?? "",
              hostName: s?.host.publicHostName || s?.stationName || "A host",
              isLead: m.isLead,
              isYou: m.userId === userId,
              sharePercent: m.sharePercent,
              status: m.status as CollabMemberStatus,
            };
          }),
      };
    });
  }

  /** Your collab, invites waiting for you, and whether you can start one */
  async state(userId: string): Promise<CollabState> {
    const { station, payout } = await this.host.requireApprovedHost(userId);
    await this.closeFinished();
    const mine = await this.prisma.collabLive.findFirst({
      where: {
        status: { in: OPEN },
        members: { some: { stationId: station.id, OR: [{ isLead: true }, { status: "ACCEPTED" }] } },
      },
      orderBy: { createdAt: "desc" },
      include: { members: true },
    });
    const invites = await this.prisma.collabLive.findMany({
      where: { status: "PENDING", members: { some: { stationId: station.id, isLead: false, status: "INVITED" } } },
      orderBy: { createdAt: "desc" },
      include: { members: true },
    });
    const [current] = mine ? await this.summaries([mine], userId) : [null];
    return {
      current,
      invites: await this.summaries(invites, userId),
      canStart: Boolean(await this.onAir(station.id)) && !mine,
      payoutsReady: this.payoutReady(payout as any),
    };
  }

  /** Approved hosts you could invite, by station name or address */
  async targets(userId: string, query: string): Promise<CollabTarget[]> {
    const { station } = await this.host.requireApprovedHost(userId);
    const q = (query ?? "").trim().slice(0, 60);
    if (q.length < 2) return [];
    const stations = await this.prisma.station.findMany({
      where: {
        id: { not: station.id },
        deletedAt: null,
        status: "ACTIVE",
        host: { isApproved: true, suspendedAt: null, revokedAt: null },
        OR: [{ stationName: { contains: q, mode: "insensitive" } }, { slug: { contains: q.toLowerCase() } }],
      },
      take: 10,
      orderBy: { stationName: "asc" },
      select: { id: true, stationName: true, slug: true, hostId: true, host: { select: { publicHostName: true } } },
    });
    const out: CollabTarget[] = [];
    for (const s of stations) {
      out.push({
        stationId: s.id,
        stationName: s.stationName,
        slug: s.slug,
        hostName: s.host.publicHostName || s.stationName,
        payoutsReady: this.payoutReady(await this.primaryPayout(s.hostId)),
        isLive: Boolean(await this.onAir(s.id)),
      });
    }
    return out;
  }

  private checkSplit(input: CollabSplitInput, leadStationId: string) {
    const guests = input?.guests ?? [];
    if (!guests.length) throw new BadRequestException("Add at least one host to collab with.");
    if (guests.length + 1 > MAX_COLLAB_HOSTS) {
      throw new BadRequestException(`A collab can have up to ${MAX_COLLAB_HOSTS} hosts, you included.`);
    }
    const ids = new Set(guests.map((g) => g.stationId));
    if (ids.size !== guests.length || ids.has(leadStationId)) {
      throw new BadRequestException("Each host can only be in the collab once.");
    }
    const all = [input.leadPercent, ...guests.map((g) => g.sharePercent)];
    if (all.some((p) => !Number.isInteger(p) || p < 1 || p > 99)) {
      throw new BadRequestException("Each host's share is a whole percent from 1 to 99.");
    }
    if (all.reduce((n, p) => n + p, 0) !== 100) {
      throw new BadRequestException("The shares have to add up to 100%.");
    }
    return guests;
  }

  /** Guests must be approved hosts who can receive a share and aren't in another collab */
  private async loadGuests(guests: CollabSplitInput["guests"], exceptCollabId?: string) {
    const stations = await this.prisma.station.findMany({
      where: {
        id: { in: guests.map((g) => g.stationId) },
        deletedAt: null,
        host: { isApproved: true, suspendedAt: null, revokedAt: null },
      },
      select: { id: true, stationName: true, hostId: true, host: { select: { userId: true } } },
    });
    if (stations.length !== guests.length) throw new NotFoundException("One of those hosts can't be found.");
    for (const s of stations) {
      if (!this.payoutReady(await this.primaryPayout(s.hostId))) {
        throw new ConflictException(`${s.stationName} can't receive a share yet: their payments aren't set up.`);
      }
      const busy = await this.prisma.collabMember.findFirst({
        where: {
          stationId: s.id,
          status: { in: ["INVITED", "ACCEPTED"] },
          collab: { status: { in: OPEN }, ...(exceptCollabId ? { id: { not: exceptCollabId } } : {}) },
        },
      });
      if (busy) throw new ConflictException(`${s.stationName} is already in another collab.`);
    }
    return stations;
  }

  /** Starts a collab on your live and invites the other hosts at the split you set */
  async create(userId: string, input: CollabSplitInput) {
    const { station, hostProfile, payout } = await this.host.requireApprovedHost(userId);
    const live = await this.onAir(station.id);
    if (!live) throw new BadRequestException("Go live first, then start the collab from your console.");
    if (!this.payoutReady(payout as any)) {
      throw new ConflictException("Finish setting up payments first, so your share can be paid.");
    }
    await this.closeFinished();
    const open = await this.prisma.collabMember.findFirst({
      where: { stationId: station.id, status: { in: ["ACCEPTED"] }, collab: { status: { in: OPEN } } },
    });
    const leading = await this.prisma.collabLive.findFirst({ where: { leadStationId: station.id, status: { in: OPEN } } });
    if (open || leading) throw new ConflictException("You're already in a collab. End it before starting another.");

    const guests = this.checkSplit(input, station.id);
    const stations = await this.loadGuests(guests);
    const byId = new Map(stations.map((s) => [s.id, s]));
    const id = generateUuidV7();
    await this.prisma.collabLive.create({
      data: {
        id,
        leadStationId: station.id,
        leadSessionId: live.id,
        createdByUserId: userId,
        members: {
          create: [
            {
              id: generateUuidV7(),
              stationId: station.id,
              hostId: hostProfile.id,
              userId,
              isLead: true,
              sharePercent: input.leadPercent,
              status: "ACCEPTED",
              payoutAccountId: (payout as any).providerAccountId,
              respondedAt: new Date(),
            },
            ...guests.map((g) => {
              const s = byId.get(g.stationId)!;
              return {
                id: generateUuidV7(),
                stationId: s.id,
                hostId: s.hostId,
                userId: s.host.userId,
                sharePercent: g.sharePercent,
                status: "INVITED",
              };
            }),
          ],
        },
      },
    });
    this.logger.log(`Collab ${id} started by station ${station.id} with ${guests.length} guest(s)`);
    return this.state(userId);
  }

  private async leadCollab(userId: string, collabId: string) {
    const { station } = await this.host.requireApprovedHost(userId);
    const collab = await this.prisma.collabLive.findUnique({ where: { id: collabId }, include: { members: true } });
    if (!collab || collab.leadStationId !== station.id) throw new NotFoundException("Collab not found");
    return { collab, station };
  }

  /**
   * Changes the split (and who's in it) before it starts. Everyone is asked
   * again, because a guest's yes was to the old numbers.
   */
  async updateSplit(userId: string, collabId: string, input: CollabSplitInput) {
    const { collab, station } = await this.leadCollab(userId, collabId);
    if (collab.status !== "PENDING") {
      throw new ConflictException("The split is fixed once everyone has accepted. End the collab to start a new one.");
    }
    const guests = this.checkSplit(input, station.id);
    const stations = await this.loadGuests(guests, collab.id);
    const byId = new Map(stations.map((s) => [s.id, s]));
    await this.prisma.$transaction(async (tx) => {
      await tx.collabMember.deleteMany({ where: { collabId, isLead: false } });
      await tx.collabMember.updateMany({ where: { collabId, isLead: true }, data: { sharePercent: input.leadPercent } });
      await tx.collabMember.createMany({
        data: guests.map((g) => {
          const s = byId.get(g.stationId)!;
          return {
            id: generateUuidV7(),
            collabId,
            stationId: s.id,
            hostId: s.hostId,
            userId: s.host.userId,
            sharePercent: g.sharePercent,
            status: "INVITED",
          };
        }),
      });
    });
    return this.state(userId);
  }

  private async guestMembership(userId: string, collabId: string) {
    const { station, hostProfile, payout } = await this.host.requireApprovedHost(userId);
    const member = await this.prisma.collabMember.findUnique({
      where: { collabId_stationId: { collabId, stationId: station.id } },
      include: { collab: true },
    });
    if (!member || member.isLead) throw new NotFoundException("Collab invite not found");
    return { member, station, hostProfile, payout };
  }

  /** Accepts the split. The collab starts when every guest has accepted. */
  async accept(userId: string, collabId: string) {
    await this.closeFinished([collabId]);
    const { member, station, payout } = await this.guestMembership(userId, collabId);
    if (member.collab.status !== "PENDING" || member.status !== "INVITED") {
      throw new ConflictException("This invite isn't open any more.");
    }
    if (!this.payoutReady(payout as any)) {
      throw new ConflictException("Finish setting up payments first, so your share can be paid.");
    }
    if (await this.onAir(station.id)) {
      throw new ConflictException("End your own live first. While the collab runs, your station page shows the shared queue.");
    }
    const other = await this.prisma.collabMember.findFirst({
      where: { stationId: station.id, status: "ACCEPTED", collabId: { not: collabId }, collab: { status: { in: OPEN } } },
    });
    if (other) throw new ConflictException("You're already in another collab.");

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "collab_lives" WHERE id = ${collabId}::uuid FOR UPDATE`;
      await tx.collabMember.update({
        where: { id: member.id },
        data: { status: "ACCEPTED", respondedAt: new Date(), payoutAccountId: (payout as any).providerAccountId },
      });
      const waiting = await tx.collabMember.count({ where: { collabId, isLead: false, status: { not: "ACCEPTED" } } });
      if (waiting === 0) {
        await tx.collabLive.update({ where: { id: collabId }, data: { status: "ACTIVE", startedAt: new Date() } });
      }
    });
    return this.state(userId);
  }

  async decline(userId: string, collabId: string) {
    const { member } = await this.guestMembership(userId, collabId);
    if (member.status !== "INVITED") throw new ConflictException("This invite isn't open any more.");
    await this.prisma.collabMember.update({ where: { id: member.id }, data: { status: "DECLINED", respondedAt: new Date() } });
    return this.state(userId);
  }

  /** A guest leaves. That ends the collab, so nobody is paid at a split they didn't agree to. */
  async leave(userId: string, collabId: string) {
    const { member } = await this.guestMembership(userId, collabId);
    if (member.status !== "ACCEPTED" || !OPEN.includes(member.collab.status)) {
      throw new ConflictException("You're not in this collab.");
    }
    await this.prisma.$transaction([
      this.prisma.collabMember.update({ where: { id: member.id }, data: { status: "LEFT", respondedAt: new Date() } }),
      this.prisma.collabLive.update({
        where: { id: collabId },
        data: member.collab.status === "ACTIVE" ? { status: "ENDED", endedAt: new Date() } : { status: "PENDING" },
      }),
    ]);
    return this.state(userId);
  }

  /** The lead ends (or calls off) the collab */
  async end(userId: string, collabId: string) {
    const { collab } = await this.leadCollab(userId, collabId);
    if (!OPEN.includes(collab.status)) return this.state(userId);
    await this.prisma.collabLive.update({
      where: { id: collabId },
      data: { status: collab.status === "ACTIVE" ? "ENDED" : "CANCELLED", endedAt: new Date() },
    });
    return this.state(userId);
  }
}

/** Whether a host is a guest in an active collab (they can't go live on their own meanwhile) */
export async function activeGuestCollab(prisma: Pick<PrismaClient, "collabMember">, stationId: string) {
  return prisma.collabMember.findFirst({
    where: { stationId, isLead: false, status: "ACCEPTED", collab: { status: "ACTIVE" } },
    select: { collabId: true },
  });
}

