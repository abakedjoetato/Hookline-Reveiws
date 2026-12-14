import { Global, Injectable, Module } from "@nestjs/common";
import { PrismaClient, Prisma } from "@platform/database";
import { HostRatingsController, HostRatingsService } from "./host-ratings.controller";
import type {
  Badge,
  BadgeCategory,
  BadgeTier,
  HostRatingSummary,
  HostTrustOverride,
  HostTrustStatus,
} from "@platform/types";

/** Trusted ("Top Host") requirements, unless an admin sets it permanently */
export const TRUSTED_MIN_MONTHS = 3;
export const TRUSTED_MIN_SONGS_PLAYED = 1000;
export const TRUSTED_MIN_AVERAGE = 3.5;

/** Payments that count as a priority purchase */
const PAID_STATUSES = ["CAPTURED", "SETTLED", "PARTIALLY_REFUNDED"];


/** Highest rung reached on a ladder, as one badge (tier 1–5 = bronze…diamond) */
function ladderBadge(category: BadgeCategory, value: number, steps: number[], label: (n: number) => string, description: (n: number) => string): Badge | null {
  let reached = -1;
  steps.forEach((s, i) => {
    if (value >= s) reached = i;
  });
  if (reached < 0) return null;
  const at = steps[reached];
  return {
    id: `${category}-${at}`,
    category,
    label: label(at),
    description: description(at),
    tier: Math.min(5, reached + 1) as BadgeTier,
  };
}

/** Whole months between two dates (calendar months, not 30-day blocks) */
export function monthsBetween(from: Date, to: Date): number {
  let months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  if (to.getUTCDate() < from.getUTCDate()) months -= 1;
  return Math.max(0, months);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const timeLabel = (months: number) =>
  months >= 12 ? plural(months / 12, "year") : plural(months, "month");

function summary(sumHalf: number, count: number): HostRatingSummary {
  return { average: count ? Math.round((sumHalf / count / 2) * 10) / 10 : null, count };
}

/**
 * Decides Trusted. An admin's permanent setting wins over everything;
 * otherwise a host needs 3+ months hosting, 1000+ songs played, and (once
 * rated) a 3.5+ star average. Suspended or revoked hosts are never trusted.
 */
export function decideTrust(input: {
  override: HostTrustOverride;
  approvedAt: Date;
  songsPlayed: number;
  rating: HostRatingSummary;
  suspended?: boolean;
  now?: Date;
}): Pick<HostTrustStatus, "trusted" | "source" | "monthsHosting"> {
  const monthsHosting = monthsBetween(input.approvedAt, input.now ?? new Date());
  if (input.override === "ALWAYS") return { trusted: true, source: "admin", monthsHosting };
  if (input.override === "NEVER" || input.suspended) return { trusted: false, source: null, monthsHosting };
  const earned =
    monthsHosting >= TRUSTED_MIN_MONTHS &&
    input.songsPlayed >= TRUSTED_MIN_SONGS_PLAYED &&
    (input.rating.count === 0 || (input.rating.average ?? 0) >= TRUSTED_MIN_AVERAGE);
  return { trusted: earned, source: earned ? "earned" : null, monthsHosting };
}

@Injectable()
export class BadgesService {
  constructor(private readonly prisma: PrismaClient) {}

  // ---------------------------------------------------------------- hosts

  /** Trust status, rating and songs played for many hosts at once (for lists). */
  async trustForHosts(hostProfileIds: string[], now = new Date()): Promise<Map<string, HostTrustStatus>> {
    const out = new Map<string, HostTrustStatus>();
    const ids = [...new Set(hostProfileIds)];
    if (!ids.length) return out;

    const [hosts, plays, ratings] = await Promise.all([
      this.prisma.hostProfile.findMany({
        where: { id: { in: ids } },
        select: { id: true, approvedAt: true, trustOverride: true, suspendedAt: true, revokedAt: true },
      }),
      this.prisma.$queryRaw<{ hostId: string; n: bigint }[]>`
        SELECT st."hostId" AS "hostId", count(*) AS n
        FROM "queue_entries" q
        JOIN "live_sessions" ls ON ls.id = q."liveSessionId"
        JOIN "stations" st ON st.id = ls."stationId"
        WHERE q."countedAsPlay" = true
          AND st."hostId" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
        GROUP BY st."hostId"
      `,
      this.prisma.hostRating.groupBy({
        by: ["hostProfileId"],
        where: { hostProfileId: { in: ids } },
        _sum: { halfStars: true },
        _count: { _all: true },
      }),
    ]);
    const playsBy = new Map(plays.map((p) => [p.hostId, Number(p.n)]));
    const ratingBy = new Map(ratings.map((r: any) => [r.hostProfileId, summary(r._sum.halfStars ?? 0, r._count._all)]));

    for (const h of hosts) {
      const rating = ratingBy.get(h.id) ?? { average: null, count: 0 };
      const songsPlayed = playsBy.get(h.id) ?? 0;
      const decision = decideTrust({
        override: h.trustOverride as HostTrustOverride,
        approvedAt: h.approvedAt,
        songsPlayed,
        rating,
        suspended: Boolean(h.suspendedAt || h.revokedAt),
        now,
      });
      out.set(h.id, { ...decision, override: h.trustOverride as HostTrustOverride, songsPlayed, rating });
    }
    return out;
  }

  async trustForHost(hostProfileId: string): Promise<HostTrustStatus> {
    return (
      (await this.trustForHosts([hostProfileId])).get(hostProfileId) ?? {
        trusted: false,
        source: null,
        override: "AUTO",
        monthsHosting: 0,
        songsPlayed: 0,
        rating: { average: null, count: 0 },
      }
    );
  }

  /** Host badges: time hosting, songs played, Top Host, highly rated. */
  hostBadges(trust: HostTrustStatus): Badge[] {
    const badges: Badge[] = [];
    if (trust.trusted) {
      badges.push({
        id: "top-host",
        category: "top-host",
        label: "Top Host",
        description:
          trust.source === "admin"
            ? "Trusted host, chosen by TheQueue"
            : "Trusted host: 3+ months hosting, 1,000+ songs played and well rated",
        tier: 5,
      });
    }
    const time = ladderBadge(
      "host-time",
      trust.monthsHosting,
      [1, 3, 6, 12, 24],
      (m) => `Hosting ${timeLabel(m)}`,
      (m) => `Has hosted on TheQueue for ${timeLabel(m)}`,
    );
    if (time) badges.push(time);
    const played = ladderBadge(
      "host-plays",
      trust.songsPlayed,
      [100, 500, 1000, 5000, 10000],
      (n) => `${n.toLocaleString("en-US")} Songs Played`,
      (n) => `Has played ${n.toLocaleString("en-US")}+ songs from the queue`,
    );
    if (played) badges.push(played);
    if (trust.rating.count >= 20 && (trust.rating.average ?? 0) >= 4.5) {
      badges.push({
        id: "rating-4.5",
        category: "rating",
        label: "Highly Rated",
        description: `Rated ${trust.rating.average} stars by ${trust.rating.count} listeners`,
        tier: 4,
      });
    }
    return badges;
  }

  // -------------------------------------------------------------- artists

  /**
   * Artist badges: songs submitted, songs played, time on TheQueue, priority
   * purchases, Weekly Top 3 finishes, #1 of the week, and tips given. Shows
   * the highest level reached in each.
   */
  async artistBadges(userId: string, now = new Date()): Promise<Badge[]> {
    const [user, submitted, played, priority, chart, tips] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true } }),
      this.prisma.submission.count({
        where: { submittingUserId: userId, currentQueueStatus: { notIn: ["AWAITING_PAYMENT", "REJECTED"] as any } },
      }),
      this.prisma.queueEntry.count({ where: { countedAsPlay: true, submission: { submittingUserId: userId } } }),
      this.prisma.payment.count({
        where: { payingUserId: userId, submissionId: { not: null }, status: { in: PAID_STATUSES as any } },
      }),
      this.prisma.weeklyChartEntry.findMany({ where: { ownerUserId: userId }, select: { rank: true } }),
      this.prisma.tip.count({ where: { tipperUserId: userId, status: { in: ["SUCCEEDED", "REFUNDED"] as any } } }),
    ]);
    if (!user) return [];

    const badges = [
      ladderBadge(
        "submissions",
        submitted,
        [1, 10, 50, 250, 1000],
        (n) => (n === 1 ? "First Submission" : `${n.toLocaleString("en-US")} Submissions`),
        (n) => (n === 1 ? "Sent their first song to a host" : `Has sent ${n.toLocaleString("en-US")}+ songs to hosts`),
      ),
      ladderBadge(
        "plays",
        played,
        [1, 25, 100, 500, 1000],
        (n) => (n === 1 ? "First Play" : `${n.toLocaleString("en-US")} Plays`),
        (n) => (n === 1 ? "Had a song played live" : `Has had ${n.toLocaleString("en-US")}+ songs played live`),
      ),
      ladderBadge(
        "member",
        monthsBetween(user.createdAt, now),
        [1, 6, 12, 24, 36],
        (m) => `${timeLabel(m)} on TheQueue`,
        (m) => `Member for ${timeLabel(m)}`,
      ),
      ladderBadge(
        "priority",
        priority,
        [1, 10, 50, 100, 250],
        (n) => (n === 1 ? "Priority Pass" : `${n.toLocaleString("en-US")} Priority Spots`),
        (n) => (n === 1 ? "Bought a priority spot" : `Has bought ${n.toLocaleString("en-US")}+ priority spots`),
      ),
      ladderBadge(
        "chart",
        chart.length,
        [1, 5, 10, 25, 50],
        (n) => (n === 1 ? "Weekly Top 3" : `Weekly Top 3 ×${n}`),
        (n) => (n === 1 ? "Finished a week in the site-wide Top 3" : `Finished ${n} weeks in the site-wide Top 3`),
      ),
      ladderBadge(
        "chart-first",
        chart.filter((c) => c.rank === 1).length,
        [1, 3, 10, 25, 50],
        (n) => (n === 1 ? "#1 of the Week" : `#1 of the Week ×${n}`),
        (n) => (n === 1 ? "Had the most-played song of a week" : `Had the most-played song in ${n} weeks`),
      ),
      ladderBadge(
        "tips",
        tips,
        [1, 10, 50, 100, 250],
        (n) => (n === 1 ? "Tipper" : `${n.toLocaleString("en-US")} Tips Given`),
        (n) => (n === 1 ? "Tipped a host" : `Has tipped hosts ${n.toLocaleString("en-US")}+ times`),
      ),
    ];
    return badges.filter((b): b is Badge => Boolean(b));
  }
}

/** Available everywhere (public pages, host console, admin). */
@Global()
@Module({
  providers: [BadgesService, HostRatingsService],
  controllers: [HostRatingsController],
  exports: [BadgesService, HostRatingsService],
})
export class BadgesModule {}
