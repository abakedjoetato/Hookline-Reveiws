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


const n = (x: number) => x.toLocaleString("en-US");

/** Every built-in badge ladder: the levels and how each level is worded. */
export const BADGE_LADDERS: Record<
  Exclude<BadgeCategory, "top-host" | "rating" | "custom">,
  { steps: number[]; label: (v: number) => string; description: (v: number) => string; audience: "ARTIST" | "HOST" }
> = {
  submissions: {
    steps: [1, 10, 50, 250, 1000],
    label: (v) => (v === 1 ? "First Submission" : `${n(v)} Submissions`),
    description: (v) => (v === 1 ? "Sent their first song to a host" : `Has sent ${n(v)}+ songs to hosts`),
    audience: "ARTIST",
  },
  plays: {
    steps: [1, 25, 100, 500, 1000],
    label: (v) => (v === 1 ? "First Play" : `${n(v)} Plays`),
    description: (v) => (v === 1 ? "Had a song played live" : `Has had ${n(v)}+ songs played live`),
    audience: "ARTIST",
  },
  member: {
    steps: [1, 6, 12, 24, 36],
    label: (m) => `${timeLabel(m)} on TheQueue`,
    description: (m) => `Member for ${timeLabel(m)}`,
    audience: "ARTIST",
  },
  priority: {
    steps: [1, 10, 50, 100, 250],
    label: (v) => (v === 1 ? "Priority Pass" : `${n(v)} Priority Spots`),
    description: (v) => (v === 1 ? "Bought a priority spot" : `Has bought ${n(v)}+ priority spots`),
    audience: "ARTIST",
  },
  chart: {
    steps: [1, 5, 10, 25, 50],
    label: (v) => (v === 1 ? "Weekly Top 3" : `Weekly Top 3 ×${v}`),
    description: (v) => (v === 1 ? "Finished a week in the site-wide Top 3" : `Finished ${v} weeks in the site-wide Top 3`),
    audience: "ARTIST",
  },
  "chart-first": {
    steps: [1, 3, 10, 25, 50],
    label: (v) => (v === 1 ? "#1 of the Week" : `#1 of the Week ×${v}`),
    description: (v) => (v === 1 ? "Had the most-played song of a week" : `Had the most-played song in ${v} weeks`),
    audience: "ARTIST",
  },
  tips: {
    steps: [1, 10, 50, 100, 250],
    label: (v) => (v === 1 ? "Tipper" : `${n(v)} Tips Given`),
    description: (v) => (v === 1 ? "Tipped a host" : `Has tipped hosts ${n(v)}+ times`),
    audience: "ARTIST",
  },
  "host-time": {
    steps: [1, 3, 6, 12, 24],
    label: (m) => `Hosting ${timeLabel(m)}`,
    description: (m) => `Has hosted on TheQueue for ${timeLabel(m)}`,
    audience: "HOST",
  },
  picks: {
    steps: [1, 5, 25, 50, 100],
    label: (v) => (v === 1 ? "Host's Pick" : `${n(v)} Host's Picks`),
    description: (v) => (v === 1 ? "A host picked their song as a pick of the night" : `Hosts have picked their songs ${n(v)} times as picks of the night`),
    audience: "ARTIST",
  },
  "host-plays": {
    steps: [100, 500, 1000, 5000, 10000],
    label: (v) => `${n(v)} Songs Played`,
    description: (v) => `Has played ${n(v)}+ songs from the queue`,
    audience: "HOST",
  },
};

/** One badge from a ladder at a value (the highest level reached), or null */
function fromLadder(category: keyof typeof BADGE_LADDERS, value: number): Badge | null {
  const l = BADGE_LADDERS[category];
  return ladderBadge(category, value, l.steps, l.label, l.description);
}

/** Every built-in badge at every level (for the admin artwork screen) */
export function builtInBadgeCatalogue(): (Badge & { audience: "ARTIST" | "HOST" })[] {
  const out: (Badge & { audience: "ARTIST" | "HOST" })[] = [
    { id: "top-host", category: "top-host", label: "Top Host", description: "Trusted host: listed first among live stations, with a gold outline", tier: 5, audience: "HOST" },
    { id: "rating-4.5", category: "rating", label: "Highly Rated", description: "Rated 4.5+ stars by 20+ listeners", tier: 4, audience: "HOST" },
  ];
  for (const [category, l] of Object.entries(BADGE_LADDERS)) {
    l.steps.forEach((step, i) =>
      out.push({
        id: `${category}-${step}`,
        category: category as BadgeCategory,
        label: l.label(step),
        description: l.description(step),
        tier: Math.min(5, i + 1) as BadgeTier,
        audience: l.audience,
      }),
    );
  }
  return out;
}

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

/** Where uploaded badge pictures are served from (same origin via /api/v1) */
const imageUrl = (key: string) => `/api/v1/media/image/${key}`;

@Injectable()
export class BadgesService {
  constructor(private readonly prisma: PrismaClient) {}

  private artwork: { at: number; byKey: Map<string, string> } | null = null;

  /** Admin-uploaded pictures for built-in badges (cached for a minute) */
  private async artworkByKey(): Promise<Map<string, string>> {
    if (this.artwork && Date.now() - this.artwork.at < 60_000) return this.artwork.byKey;
    const rows: { badgeKey: string; imageKey: string }[] =
      (await this.prisma.badgeArtwork.findMany({ select: { badgeKey: true, imageKey: true } })) ?? [];
    this.artwork = { at: Date.now(), byKey: new Map(rows.map((r) => [r.badgeKey, imageUrl(r.imageKey)])) };
    return this.artwork.byKey;
  }

  /** Forget cached artwork (after an admin uploads or resets one) */
  clearArtworkCache() {
    this.artwork = null;
  }

  /** Puts admin artwork on built-in badges (default design otherwise) */
  async withArtwork(badges: Badge[]): Promise<Badge[]> {
    const art = await this.artworkByKey();
    return badges.map((b) => (art.has(b.id) ? { ...b, imageUrl: art.get(b.id) } : b));
  }

  /** Custom badges an admin gave this person, for artist or host pages */
  async customBadgesFor(userId: string, audience: "ARTIST" | "HOST"): Promise<Badge[]> {
    const awards: any[] =
      (await this.prisma.customBadgeAward.findMany({
        where: { userId, badge: { archivedAt: null, audience: { in: [audience, "ANY"] } } },
        include: { badge: true },
        orderBy: { awardedAt: "asc" },
      })) ?? [];
    return awards.map((a) => ({
      id: `custom-${a.badge.id}`,
      category: "custom" as const,
      label: a.badge.name,
      description: a.note || a.badge.description,
      tier: 3 as BadgeTier,
      imageUrl: a.badge.imageKey ? imageUrl(a.badge.imageKey) : null,
    }));
  }

  /** Host badges with artwork and any custom host badges */
  async hostBadgesFull(trust: HostTrustStatus, hostUserId: string | null): Promise<Badge[]> {
    const custom = hostUserId ? await this.customBadgesFor(hostUserId, "HOST") : [];
    return [...(await this.withArtwork(this.hostBadges(trust))), ...custom];
  }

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
        FROM "playback_events" pe
        JOIN "live_sessions" ls ON ls.id = pe."liveSessionId"
        JOIN "stations" st ON st.id = ls."stationId"
        WHERE pe."eventType" = 'QUALIFIED_PLAY'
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
            ? "Trusted host, chosen by TheQueue. Listed first among live stations, with a gold outline."
            : "Trusted host: 3+ months hosting, 1,000+ songs played and well rated. Listed first among live stations, with a gold outline.",
        tier: 5,
      });
    }
    const time = fromLadder("host-time", trust.monthsHosting);
    if (time) badges.push(time);
    const played = fromLadder("host-plays", trust.songsPlayed);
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
    const [user, submitted, played, priority, chart, tips, picks] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true } }),
      this.prisma.submission.count({
        where: { submittingUserId: userId, currentQueueStatus: { notIn: ["AWAITING_PAYMENT", "REJECTED"] as any } },
      }),
      // Every counted play, from the play log: a song put back from history
      // and counted again keeps one queue entry but gets a second log entry.
      this.prisma.playbackEvent.count({
        where: { eventType: "QUALIFIED_PLAY", queueEntry: { submission: { submittingUserId: userId } } },
      }),
      this.prisma.payment.count({
        where: { payingUserId: userId, submissionId: { not: null }, status: { in: PAID_STATUSES as any } },
      }),
      this.prisma.weeklyChartEntry.findMany({ where: { ownerUserId: userId }, select: { rank: true } }),
      this.prisma.tip.count({ where: { tipperUserId: userId, status: { in: ["SUCCEEDED", "REFUNDED"] as any } } }),
      // Picks of the night, counted across every station
      this.prisma.queueEntry.count({ where: { hostPickedAt: { not: null }, submission: { submittingUserId: userId } } }),
    ]);
    if (!user) return [];

    const badges = [
      fromLadder("submissions", submitted),
      fromLadder("plays", played),
      fromLadder("member", monthsBetween(user.createdAt, now)),
      fromLadder("priority", priority),
      fromLadder("chart", chart.length),
      fromLadder("chart-first", chart.filter((c) => c.rank === 1).length),
      fromLadder("tips", tips),
      fromLadder("picks", picks),
    ];
    const earned = await this.withArtwork(badges.filter((b): b is Badge => Boolean(b)));
    return [...earned, ...(await this.customBadgesFor(userId, "ARTIST"))];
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
