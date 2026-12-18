import { readQueueCaps, waitingNow } from "./queue-caps";
import { readSkipSale, tierPriceNow } from "./skip-sales";
import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaClient } from "@platform/database";
import { LiveSessionStatus, QueueStatus } from "@platform/types";
import {
  SubmissionEligibilityResponse,
  SubmissionEligibilityReason,
  TierEligibilityInfo,
} from "./dto/submission.dto";
import { artistLimitStatus, readArtistLimits } from "./artist-limits";

@Injectable()
export class SubmissionEligibilityService {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * What this person can send right now. With an artist profile, that
   * artist's own limits apply too (the tighter of the two wins).
   */
  async getEligibility(
    userId: string,
    liveSessionId: string,
    artistIdentityId?: string | null,
  ): Promise<SubmissionEligibilityResponse> {
    const liveSession = await this.prisma.liveSession.findUnique({
      where: { id: liveSessionId },
      include: {
        station: {
          include: {
            settings: true,
          },
        },
        freeLineConfigurations: true,
        priorityTierSnapshots: {
          orderBy: { displayOrder: "asc" },
        },
      },
    });

    if (!liveSession || liveSession.status !== LiveSessionStatus.LIVE) {
      throw new NotFoundException("This host isn't live right now.");
    }

    const userUsage = await this.prisma.userLiveSubmissionUsage.findUnique({
      where: { userId_liveSessionId: { userId, liveSessionId } },
    });

    const freeUsedCount = userUsage?.freeUsedCount || 0;

    const activeFreeEntries = await this.prisma.queueEntry.findMany({
      where: {
        liveSessionId,
        status: {
          in: [QueueStatus.QUEUED, QueueStatus.NEXT, QueueStatus.PLAYING],
        },
        submission: {
          isPriority: false,
        },
      },
      include: {
        submission: true,
      },
    });

    const totalActiveFree = activeFreeEntries.length;
    const userActiveFree = activeFreeEntries.filter(
      (e) => e.submission.submittingUserId === userId,
    ).length;

    const freeLineConfig = await this.prisma.freeLineConfiguration.findFirst({
      where: { liveSessionId },
      orderBy: { createdAt: "desc" },
    });

    // The host's station setting for free songs per person wins over the
    // per-broadcast default, so changing it applies immediately
    const limits = readArtistLimits(liveSession.station?.settings ?? []);
    const freeSettingSaved = (liveSession.station?.settings ?? []).some(
      (s) => s.key === "limits.free_tracks_per_artist",
    );
    const maxFreePerUser = freeSettingSaved
      ? limits.freeTracksPerArtist
      : freeLineConfig?.maxFreeSubmissionsPerUser || null;

    let freeAvailable = true;
    let freeReason = SubmissionEligibilityReason.AVAILABLE;

    if (!liveSession.submissionsOpen) {
      freeAvailable = false;
      freeReason = SubmissionEligibilityReason.SUBMISSIONS_DISABLED;
    } else if (
      !liveSession.freeLineOpen ||
      !freeLineConfig ||
      !freeLineConfig.isEnabled
    ) {
      freeAvailable = false;
      freeReason = SubmissionEligibilityReason.FREE_LINE_DISABLED;
    } else if (
      freeLineConfig.activeEntryCapacityLimit &&
      userActiveFree >= freeLineConfig.activeEntryCapacityLimit
    ) {
      freeAvailable = false;
      freeReason = SubmissionEligibilityReason.ACTIVE_FREE_LIMIT_REACHED;
    } else if (
      maxFreePerUser !== null &&
      freeUsedCount >= maxFreePerUser
    ) {
      freeAvailable = false;
      freeReason = SubmissionEligibilityReason.TOTAL_FREE_LIMIT_REACHED;
    } else if (
      freeLineConfig.totalFreeCapacityLimit &&
      totalActiveFree >= freeLineConfig.totalFreeCapacityLimit
    ) {
      freeAvailable = false;
      freeReason = SubmissionEligibilityReason.TOTAL_FREE_CAPACITY_REACHED;
    }

    // Host's queue caps: a full line closes until songs play
    const caps = readQueueCaps(liveSession.station?.settings ?? []);
    const waiting =
      caps.freeLine || Object.keys(caps.tiers).length ? await waitingNow(this.prisma, liveSessionId) : null;
    if (freeAvailable && caps.freeLine && waiting && waiting.free >= caps.freeLine) {
      freeAvailable = false;
      freeReason = SubmissionEligibilityReason.LINE_FULL;
    }

    const freeInfo: TierEligibilityInfo = {
      isFree: true,
      available: freeAvailable,
      reason: freeReason,
      name: "Free Line",
      priceCents: 0,
      priorityRank: 0,
      trackCount: 1,
    };

    const priorityTiers: TierEligibilityInfo[] = [];
    const sale = readSkipSale(liveSession.station?.settings ?? []);

    const userActivePriorityEntries = await this.prisma.queueEntry.findMany({
      where: {
        liveSessionId,
        status: {
          in: [
            QueueStatus.AWAITING_PAYMENT,
            QueueStatus.QUEUED,
            QueueStatus.NEXT,
            QueueStatus.PLAYING,
          ],
        },
        submission: {
          submittingUserId: userId,
          isPriority: true,
        },
      },
      include: {
        submission: true,
      },
    });

    // Check station-level per-user paid simultaneous cap (Requirement 13)
    const paidCapSetting = liveSession.station?.settings?.find(
      (s) =>
        s.key === "maxSimultaneousPaidEntriesPerUser" ||
        s.key === "maxPaidActiveEntriesPerUser",
    );
    const stationPaidCap = paidCapSetting
      ? parseInt(paidCapSetting.value, 10)
      : null;
    const userActivePaidCount = userActivePriorityEntries.filter(
      (e) =>
        e.status === QueueStatus.QUEUED ||
        e.status === QueueStatus.NEXT ||
        e.status === QueueStatus.PLAYING,
    ).length;

    const userUpgrades = await this.prisma.submissionUpgrade.findMany({
      where: {
        upgradedByUserId: userId,
        newTierSnapshot: { liveSessionId },
      },
    });

    const userSubmissions = await this.prisma.submission.findMany({
      where: { submittingUserId: userId, liveSessionId, isPriority: true },
    });
    // Songs bought together count as one purchase
    const purchasesIn = (subs: { id: string; bundleId: string | null; priorityTierSnapshotId: string | null }[], tierId: string) =>
      new Set(subs.filter((s) => s.priorityTierSnapshotId === tierId).map((s) => s.bundleId ?? s.id)).size;

    // Also include active unexpired reservations
    const activeReservations =
      await this.prisma.priorityTierReservation.findMany({
        where: {
          tierSnapshot: { liveSessionId },
          status: "ACTIVE",
          expiresAt: { gt: new Date() },
        },
      });

    for (const tier of liveSession.priorityTierSnapshots || []) {
      let tierAvailable = true;
      let tierReason = SubmissionEligibilityReason.AVAILABLE;

      if (!liveSession.submissionsOpen || !liveSession.paidSubmissionsOpen) {
        tierAvailable = false;
        tierReason = SubmissionEligibilityReason.SUBMISSIONS_DISABLED;
      } else if (!tier.isActive) {
        tierAvailable = false;
        tierReason = SubmissionEligibilityReason.TIER_DISABLED;
      } else if (
        stationPaidCap !== null &&
        !isNaN(stationPaidCap) &&
        stationPaidCap > 0 &&
        userActivePaidCount >= stationPaidCap
      ) {
        tierAvailable = false;
        tierReason = SubmissionEligibilityReason.USER_TIER_LIMIT_REACHED;
      } else {
        const userActiveInTier = userActivePriorityEntries.filter(
          (e) => e.submission.priorityTierSnapshotId === tier.id,
        ).length;
        const userReservationsInTier = activeReservations.filter(
          (r) => r.tierSnapshotId === tier.id && r.userId === userId,
        ).length;

        if (
          tier.maxSimultaneousActiveEntries &&
          userActiveInTier + userReservationsInTier >=
            tier.maxSimultaneousActiveEntries
        ) {
          tierAvailable = false;
          tierReason = SubmissionEligibilityReason.USER_TIER_LIMIT_REACHED;
        }

        const totalUserPurchases =
          purchasesIn(userSubmissions, tier.id) +
          userUpgrades.filter((u) => u.newTierSnapshotId === tier.id).length;

        if (
          tier.maxPurchasesPerUserPerLive &&
          totalUserPurchases >= tier.maxPurchasesPerUserPerLive
        ) {
          tierAvailable = false;
          tierReason = SubmissionEligibilityReason.USER_TIER_LIMIT_REACHED;
        }

        if (tier.maxPurchasesPerLive) {
          const tierSubmissions = await this.prisma.submission.findMany({
            where: { priorityTierSnapshotId: tier.id },
            select: { id: true, bundleId: true, priorityTierSnapshotId: true },
          });
          const globalPurchases =
            purchasesIn(tierSubmissions, tier.id) +
            (await this.prisma.submissionUpgrade.count({
              where: { newTierSnapshotId: tier.id },
            }));
          const totalReservationsInTier = activeReservations.filter(
            (r) => r.tierSnapshotId === tier.id,
          ).length;

          if (
            globalPurchases + totalReservationsInTier >=
            tier.maxPurchasesPerLive
          ) {
            tierAvailable = false;
            tierReason =
              SubmissionEligibilityReason.TOTAL_TIER_CAPACITY_REACHED;
          }
        }
      }

      const tierCap = tier.priorityTierId ? caps.tiers[tier.priorityTierId] : null;
      if (tierAvailable && tierCap && waiting && (waiting.byTier.get(tier.priorityTierId!) ?? 0) >= tierCap) {
        tierAvailable = false;
        tierReason = SubmissionEligibilityReason.LINE_FULL;
      }

      priorityTiers.push({
        tierSnapshotId: tier.id,
        isFree: false,
        available: tierAvailable,
        reason: tierReason,
        name: tier.name,
        // A skip sale lowers the price people pay right now (never below $5)
        ...tierPriceNow(tier, sale),
        priorityRank: tier.priorityRank,
        colorSlot: tier.colorSlot,
        trackCount: tier.trackCount ?? 1,
      });
    }

    // The host's per-person limits apply across every line
    const artistLimits = await artistLimitStatus(this.prisma, userId, liveSessionId, limits);
    const capAll = (reason: SubmissionEligibilityReason) => {
      const cap = (t: TierEligibilityInfo): TierEligibilityInfo =>
        t.available ? { ...t, available: false, reason } : t;
      Object.assign(freeInfo, cap(freeInfo));
      // Paid songs skip the limits unless the host counts them
      if (artistLimits.appliesToPaid) {
        for (let i = 0; i < priorityTiers.length; i++) priorityTiers[i] = cap(priorityTiers[i]);
      }
    };
    if (artistLimits.remaining === 0) {
      capAll(
        artistLimits.maxActive !== null && artistLimits.activeCount >= artistLimits.maxActive
          ? SubmissionEligibilityReason.ARTIST_ACTIVE_LIMIT_REACHED
          : SubmissionEligibilityReason.ARTIST_TOTAL_LIMIT_REACHED,
      );
    }

    // …and the chosen artist's own limits, counted for that artist profile only
    const artistSet = limits.artistMaxActive !== null || limits.artistMaxTotal !== null || limits.artistFreePerLive !== null;
    if (artistIdentityId && artistSet) {
      const forArtist = await artistLimitStatus(
        this.prisma,
        { artistIdentityId },
        liveSessionId,
        {
          maxActivePerArtist: limits.artistMaxActive,
          maxTotalPerArtist: limits.artistMaxTotal,
          paidCountsTowardLimits: limits.paidCountsTowardLimits,
        },
      );
      artistLimits.artist = { ...forArtist, maxFree: limits.artistFreePerLive };
      if (forArtist.remaining !== null) {
        artistLimits.remaining =
          artistLimits.remaining === null ? forArtist.remaining : Math.min(artistLimits.remaining, forArtist.remaining);
      }
      if (forArtist.remaining === 0) {
        capAll(
          forArtist.maxActive !== null && forArtist.activeCount >= forArtist.maxActive
            ? SubmissionEligibilityReason.THIS_ARTIST_ACTIVE_LIMIT_REACHED
            : SubmissionEligibilityReason.THIS_ARTIST_TOTAL_LIMIT_REACHED,
        );
      }
      if (
        freeInfo.available &&
        limits.artistFreePerLive !== null &&
        (forArtist.freeCount ?? 0) >= limits.artistFreePerLive
      ) {
        Object.assign(freeInfo, { available: false, reason: SubmissionEligibilityReason.THIS_ARTIST_FREE_LIMIT_REACHED });
      }
    }

    // Blocked by this host: nothing is available, whatever the line rules say
    const blocked = await this.prisma.stationBlockedUser.findUnique({
      where: { stationId_blockedUserId: { stationId: liveSession.stationId, blockedUserId: userId } },
    });
    if (blocked) {
      const block = (t: TierEligibilityInfo): TierEligibilityInfo => ({
        ...t,
        available: false,
        reason: SubmissionEligibilityReason.BLOCKED_BY_HOST,
      });
      return { liveSessionId, free: block(freeInfo), priorityTiers: priorityTiers.map(block), artistLimits };
    }

    return {
      liveSessionId,
      free: freeInfo,
      priorityTiers,
      artistLimits,
    };
  }

  /** Room left for one artist under the host's per-artist limits (null when none are set) */
  async artistRoom(liveSessionId: string, artistIdentityId: string) {
    const session = await this.prisma.liveSession.findUnique({
      where: { id: liveSessionId },
      select: { station: { select: { settings: true } } },
    });
    const limits = readArtistLimits(session?.station?.settings ?? []);
    if (limits.artistMaxActive === null && limits.artistMaxTotal === null && limits.artistFreePerLive === null) return null;
    const status = await artistLimitStatus(this.prisma, { artistIdentityId }, liveSessionId, {
      maxActivePerArtist: limits.artistMaxActive,
      maxTotalPerArtist: limits.artistMaxTotal,
      paidCountsTowardLimits: limits.paidCountsTowardLimits,
    });
    return {
      remaining: status.remaining,
      freeLeft: limits.artistFreePerLive === null ? null : Math.max(0, limits.artistFreePerLive - (status.freeCount ?? 0)),
    };
  }
}
