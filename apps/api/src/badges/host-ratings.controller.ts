import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import type { HostRatingSummary, MyHostRating } from "@platform/types";
import { SessionGuard } from "../auth/guards/session.guard";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";

/**
 * Listeners rate hosts out of 5, in half stars. You can rate a host once
 * they've played one of your songs (so ratings come from real listeners),
 * one rating per person, changeable any time. Hosts can't rate themselves.
 */
@Injectable()
export class HostRatingsService {
  constructor(private readonly prisma: PrismaClient) {}

  private async station(hostname: string) {
    const station = await this.prisma.station.findFirst({
      where: { slug: hostname.toLowerCase().trim(), deletedAt: null },
      select: { id: true, hostId: true, host: { select: { userId: true } } },
    });
    if (!station) throw new NotFoundException("Station not found");
    return station;
  }

  async summary(hostProfileId: string): Promise<HostRatingSummary> {
    const agg = await this.prisma.hostRating.aggregate({
      where: { hostProfileId },
      _sum: { halfStars: true },
      _count: { _all: true },
    });
    const count = agg._count._all;
    return { average: count ? Math.round(((agg._sum.halfStars ?? 0) / count / 2) * 10) / 10 : null, count };
  }

  private async eligibility(userId: string, station: { id: string; host: { userId: string } }) {
    if (station.host.userId === userId) return { canRate: false, reason: "You can't rate your own station" };
    const played = await this.prisma.queueEntry.findFirst({
      where: {
        liveSession: { stationId: station.id },
        submission: { submittingUserId: userId },
        OR: [{ countedAsPlay: true }, { status: { in: ["COMPLETED", "MOVED_TO_HISTORY"] as any } }],
      },
      select: { id: true },
    });
    return played
      ? { canRate: true }
      : { canRate: false, reason: "You can rate this host once they've played one of your songs" };
  }

  async mine(userId: string, hostname: string): Promise<MyHostRating> {
    const station = await this.station(hostname);
    const [existing, eligible, summary] = await Promise.all([
      this.prisma.hostRating.findUnique({
        where: { hostProfileId_userId: { hostProfileId: station.hostId, userId } },
      }),
      this.eligibility(userId, station),
      this.summary(station.hostId),
    ]);
    return { halfStars: existing?.halfStars ?? null, ...eligible, summary };
  }

  async rate(userId: string, hostname: string, halfStars: number): Promise<MyHostRating> {
    if (!Number.isInteger(halfStars) || halfStars < 1 || halfStars > 10) {
      throw new BadRequestException("Rate from half a star to 5 stars");
    }
    const station = await this.station(hostname);
    const eligible = await this.eligibility(userId, station);
    if (!eligible.canRate) throw new ForbiddenException(eligible.reason);
    await this.prisma.hostRating.upsert({
      where: { hostProfileId_userId: { hostProfileId: station.hostId, userId } },
      create: { id: generateUuidV7(), hostProfileId: station.hostId, userId, halfStars },
      update: { halfStars },
    });
    return { halfStars, canRate: true, summary: await this.summary(station.hostId) };
  }

  async remove(userId: string, hostname: string): Promise<MyHostRating> {
    const station = await this.station(hostname);
    await this.prisma.hostRating.deleteMany({ where: { hostProfileId: station.hostId, userId } });
    return { halfStars: null, ...(await this.eligibility(userId, station)), summary: await this.summary(station.hostId) };
  }
}

@Controller("stations/:hostname")
@UseGuards(SessionGuard, ThrottlerGuard)
export class HostRatingsController {
  constructor(private readonly ratings: HostRatingsService) {}

  @Get("my-rating")
  mine(@Req() req: RequestWithUser, @Param("hostname") hostname: string) {
    return this.ratings.mine(req.user.id, hostname);
  }

  @Put("rating")
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  rate(@Req() req: RequestWithUser, @Param("hostname") hostname: string, @Body() body: { halfStars?: number }) {
    return this.ratings.rate(req.user.id, hostname, Number(body?.halfStars));
  }

  @Delete("rating")
  remove(@Req() req: RequestWithUser, @Param("hostname") hostname: string) {
    return this.ratings.remove(req.user.id, hostname);
  }
}
