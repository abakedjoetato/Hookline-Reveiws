import { artLink } from "../common/art-link";
import { activeCollabForSession } from "../collab/collab-core";
import { queuePositions } from "../live-sessions/queue-position";
import { OWNERSHIP_INCLUDE, ownedSongsWhere, ownsSong } from "./song-ownership";
import { appendQueueEvent } from "../live-sessions/queue-events";
import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  Optional,
  Inject,
} from "@nestjs/common";
import { STORAGE_SERVICE, StorageService } from "../storage/storage.interface";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { ImagesService } from "../storage/images.service";
import { LiveSessionsEventService } from "../live-sessions/live-sessions-event.service";
import { QueueStatus, LiveSessionStatus } from "@platform/types";
import { SubmissionEligibilityService } from "./submission-eligibility.service";
import { QueueOrderingService } from "../live-sessions/queue-ordering/queue-ordering.service";
import { ReorderIntent } from "../live-sessions/dto/live-session.dto";
import { IdempotencyService } from "../common/idempotency/idempotency.service";
import { StripeService } from "../payments/stripe.service";
import { splitPayment } from "@platform/config";
import { ApiIdempotencyStatus, PaymentStatus } from "@platform/database";
import * as crypto from "crypto";
import { CHECKOUT_HOLD_MS } from "./artist-limits";
import { ARTWORK_FILES_SELECT, pickArtworkKey } from "../common/artwork-key";

/** Stripe won't charge less than this. */
const MIN_CHARGE_CENTS = 50;

interface PreparedSong {
  trackId: string;
  artistIdentityId: string | null;
  snapshot: {
    artistName: string;
    songName: string;
    albumName: string | null;
    genre: null;
    explicitContent: boolean;
    releaseDate: Date | null;
    artworkS3Key: string | null;
    sourceType: any;
    playbackCapability: any;
    mediaVersionId: string | null;
    externalUrl: string | null;
    durationSeconds: number;
    /** The artist's note to the host, shown under the song in the host's player */
    userProvidedHostNote?: string | null;
  };
}

export const MAX_HOST_NOTE = 300;

/** Trim the artist's note; collapse runs of blank lines; empty → null. */
export function cleanHostNote(raw?: string | null): string | null {
  if (!raw) return null;
  const note = raw.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return note ? note.slice(0, MAX_HOST_NOTE) : null;
}

@Injectable()
export class SubmissionsService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly eligibilityService: SubmissionEligibilityService,
    private readonly queueOrderingService: QueueOrderingService,
    private readonly idempotencyService: IdempotencyService,
    private readonly stripeService: StripeService,
    @Optional() private readonly images?: ImagesService,
    @Optional() private readonly events?: LiveSessionsEventService,
    @Optional() @Inject(STORAGE_SERVICE) private readonly storage?: StorageService,
  ) {}

  /**
   * The waiting submission an artist wants to change, after checking they may.
   * Only the user who owns the submission's artist can change it (or, with no
   * artist attached, the person who sent it), and only while it's waiting in
   * the queue: not once it's playing or played.
   */
  private async editableSubmission(userId: string, submissionId: string) {
    const sub = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: {
        artistIdentity: { select: { userId: true, deletedAt: true } },
        queueEntry: { select: { id: true, status: true } },
        trackSnapshot: true,
        liveSession: { select: { id: true, stationId: true, station: { select: { maxTrackDurationSeconds: true, explicitContentAllowed: true } } } },
      },
    });
    if (!sub) throw new NotFoundException("That song request couldn't be found.");
    const owner =
      sub.artistIdentity && !sub.artistIdentity.deletedAt ? sub.artistIdentity.userId : sub.submittingUserId;
    if (owner !== userId) {
      throw new ForbiddenException("Only the artist who owns this submission can change it");
    }
    const status = sub.queueEntry?.status;
    if (status !== QueueStatus.QUEUED && status !== QueueStatus.NEXT) {
      throw new ConflictException(
        status === QueueStatus.PLAYING
          ? "This song is playing now, so it can't be changed"
          : "Only songs waiting in the queue can be changed",
      );
    }
    return sub;
  }

  /** After a change: mark it for the host, log it, and refresh everyone's queue. */
  private async announceChange(tx: any, sub: { id: string; liveSessionId: string; queueEntry: { id: string; status: string } | null }, userId: string, reason: string) {
    await tx.submission.update({ where: { id: sub.id }, data: { songChangedAt: new Date() } });
    await appendQueueEvent(tx, {
      queueEntryId: sub.queueEntry!.id,
      liveSessionId: sub.liveSessionId,
      actingUserId: userId,
      eventType: "SONG_CHANGED",
      previousState: sub.queueEntry!.status as QueueStatus,
      newState: sub.queueEntry!.status as QueueStatus,
      reason,
    });
    const updated = await tx.liveSession.update({
      where: { id: sub.liveSessionId },
      data: { queueRevision: { increment: 1 } },
      select: { queueRevision: true },
    });
    return updated.queueRevision as number;
  }

  /**
   * Swap the song in a waiting submission for another track from the
   * artist's library. It keeps its place, tier and payment; the new song's
   * details and artwork replace the old ones. The host sees "Changed by artist".
   */
  async swapSong(userId: string, submissionId: string, sourceTrackId: string) {
    const sub = await this.editableSubmission(userId, submissionId);
    if (sub.sourceTrackId === sourceTrackId) {
      throw new BadRequestException("That's already the song in the queue");
    }
    const song = await this.prepareSong(userId, sourceTrackId, undefined);

    // The host's rules apply to the new song too
    const rules = sub.liveSession.station;
    if (rules.maxTrackDurationSeconds && song.snapshot.durationSeconds > rules.maxTrackDurationSeconds) {
      const mins = Math.floor(rules.maxTrackDurationSeconds / 60);
      throw new BadRequestException(`This host takes songs up to ${mins} minute${mins === 1 ? "" : "s"} long`);
    }
    if (!rules.explicitContentAllowed && song.snapshot.explicitContent) {
      throw new BadRequestException("This host doesn't take explicit songs");
    }
    const alreadyWaiting = await this.prisma.queueEntry.findFirst({
      where: {
        id: { not: sub.queueEntry!.id },
        status: { in: [QueueStatus.QUEUED, QueueStatus.NEXT, QueueStatus.PLAYING] },
        liveSession: { stationId: sub.liveSession.stationId },
        submission: { sourceTrackId },
      },
      select: { id: true },
    });
    if (alreadyWaiting) throw new ConflictException("That song is already in this host's queue");

    const oldName = sub.trackSnapshot?.songName ?? "the old song";
    const revision = await this.prisma.$transaction(async (tx) => {
      await tx.submission.update({
        where: { id: sub.id },
        data: { sourceTrackId: song.trackId, artistIdentityId: song.artistIdentityId },
      });
      const { userProvidedHostNote: _note, ...fields } = song.snapshot as any;
      if (sub.trackSnapshot) {
        await tx.submissionTrackSnapshot.update({
          where: { submissionId: sub.id },
          data: { ...fields, snapshotCreatedAt: new Date() },
        });
      } else {
        await tx.submissionTrackSnapshot.create({ data: { id: generateUuidV7(), submissionId: sub.id, ...fields } });
      }
      return this.announceChange(tx, sub, userId, `Artist swapped "${oldName}" for "${song.snapshot.songName}"`);
    });
    this.events?.emit(sub.liveSessionId, "queue.songChanged", { queueRevision: revision, entryId: sub.queueEntry!.id });
    return { success: true, songName: song.snapshot.songName, artistName: song.snapshot.artistName };
  }

  /**
   * Change the artwork shown for a waiting submission. Pass an uploaded
   * image (purpose "submission-artwork"), or null to go back to the track's own.
   */
  async changeArtwork(userId: string, submissionId: string, imageKey: string | null) {
    const sub = await this.editableSubmission(userId, submissionId);
    let key: string | null;
    if (imageKey) {
      if (!this.images) throw new BadRequestException("Image uploads aren't available");
      key = await this.images.assertOwnedImage(userId, "submission-artwork", imageKey);
    } else {
      const track = await this.prisma.track.findUnique({
        where: { id: sub.sourceTrackId },
        include: { artworks: { orderBy: { createdAt: "desc" }, take: 1 } },
      });
      key = track?.artworks?.[0]?.masterObjectKey || track?.artworks?.[0]?.originalObjectKey || null;
    }
    const revision = await this.prisma.$transaction(async (tx) => {
      await tx.submissionTrackSnapshot.update({ where: { submissionId: sub.id }, data: { artworkS3Key: key } });
      return this.announceChange(tx, sub, userId, imageKey ? "Artist changed the artwork" : "Artist reset the artwork");
    });
    this.events?.emit(sub.liveSessionId, "queue.songChanged", { queueRevision: revision, entryId: sub.queueEntry!.id });
    return { success: true };
  }

  /**
   * Rename a waiting song as it shows in this host's queue, player and
   * overlays. Only this queued song changes, not the track in the library.
   */
  async renameSong(userId: string, submissionId: string, input: { songName?: string; artistName?: string }) {
    const sub = await this.editableSubmission(userId, submissionId);
    if (!sub.trackSnapshot) throw new ConflictException("This song can't be renamed. Try swapping it instead.");
    const songName = input.songName?.trim() || sub.trackSnapshot.songName;
    const artistName = input.artistName?.trim() || sub.trackSnapshot.artistName;
    if (songName === sub.trackSnapshot.songName && artistName === sub.trackSnapshot.artistName) {
      return { success: true, songName, artistName };
    }
    const changes = [
      songName !== sub.trackSnapshot.songName ? `song name to "${songName}"` : null,
      artistName !== sub.trackSnapshot.artistName ? `artist name to "${artistName}"` : null,
    ].filter(Boolean);
    const revision = await this.prisma.$transaction(async (tx) => {
      await tx.submissionTrackSnapshot.update({ where: { submissionId: sub.id }, data: { songName, artistName } });
      return this.announceChange(tx, sub, userId, `Artist changed the ${changes.join(" and ")}`);
    });
    this.events?.emit(sub.liveSessionId, "queue.songChanged", { queueRevision: revision, entryId: sub.queueEntry!.id });
    return { success: true, songName, artistName };
  }

  async createSubmission(
    userId: string,
    liveSessionId: string,
    dto: {
      sourceTrackId: string;
      additionalTrackIds?: string[];
      boostQueueEntryIds?: string[];
      randomFreeLineCount?: number;
      artistIdentityId?: string | null;
      tierSnapshotId?: string;
      /** Optional note to the host (same note on every song in the purchase) */
      noteToHost?: string;
    },
    idempotencyKey: string,
  ): Promise<any> {
    const fingerprint = crypto
      .createHash("sha256")
      .update(JSON.stringify(dto))
      .digest("hex");
    const path = `/live-sessions/${liveSessionId}/submissions`;

    const lock = await this.idempotencyService.claimLock(
      userId,
      idempotencyKey,
      path,
      fingerprint,
    );
    if (!lock.claimed) {
      return lock.cachedResponse;
    }

    try {
      // 0. Hosts can block people from their station
      const session = await this.prisma.liveSession.findUnique({
        where: { id: liveSessionId },
        select: { stationId: true },
      });
      if (session) {
        const blocked = await this.prisma.stationBlockedUser.findUnique({
          where: { stationId_blockedUserId: { stationId: session.stationId, blockedUserId: userId } },
        });
        if (blocked) {
          throw new ForbiddenException("This host isn't accepting submissions from your account.");
        }
      }

      const trackIds = [dto.sourceTrackId, ...(dto.additionalTrackIds ?? [])];
      if (new Set(trackIds).size !== trackIds.length) {
        throw new BadRequestException("Pick each song only once");
      }
      if (!dto.tierSnapshotId && trackIds.length > 1) {
        throw new BadRequestException("The free line takes one song at a time");
      }

      // 1. Validate the artist identity once (it applies to every song in the purchase)
      let chosenIdentity: { id: string; artistName: string } | null | undefined = undefined;
      if (dto.artistIdentityId && dto.artistIdentityId !== "none") {
        const identity = await this.prisma.artistIdentity.findUnique({
          where: { id: dto.artistIdentityId },
        });
        if (!identity || identity.deletedAt) {
          throw new NotFoundException("That artist profile was removed. Pick another artist.");
        }
        if (identity.userId !== userId) {
          throw new ForbiddenException(
            "You can only send songs as an artist on your own account.",
          );
        }
        chosenIdentity = { id: identity.id, artistName: identity.artistName };
      } else if (dto.artistIdentityId === null || dto.artistIdentityId === "none") {
        chosenIdentity = null;
      }

      // 2. Validate every song: ownership, readiness and storage (Requirement 2)
      let songs: PreparedSong[] = [];
      const note = cleanHostNote(dto.noteToHost);
      for (const trackId of trackIds) {
        const song = await this.prepareSong(userId, trackId, chosenIdentity, true);
        song.snapshot.userProvidedHostNote = note;
        songs.push(song);
      }

      // 2b. A song that's already waiting in this live is moved up, never
      // added a second time (paying for a skip used to leave the free-line
      // copy in place and add a paid copy).
      const copies = await this.waitingCopies(liveSessionId, trackIds);
      const playingCopy = copies.find((c) => c.status === QueueStatus.PLAYING);
      if (playingCopy) {
        throw new ConflictException(`"${playingCopy.songName}" is in the host's player right now.`);
      }
      // Your waiting songs that ride in this purchase as moved slots
      let ownMoveIds: string[] = [];
      if (copies.length) {
        if (!dto.tierSnapshotId) {
          throw new ConflictException(
            `"${copies[0].songName}" is already waiting in this host's queue. To move it up, pick a paid option.`,
          );
        }
        const pickedTier = await this.prisma.livePriorityTierSnapshot.findUnique({
          where: { id: dto.tierSnapshotId },
          select: { name: true, priorityRank: true, trackCount: true },
        });
        if (pickedTier) {
          const already = copies.find((c) => c.priorityRank >= pickedTier.priorityRank);
          if (already) {
            throw new ConflictException(`"${already.songName}" is already waiting in ${pickedTier.name} or higher.`);
          }
        }
        const onlyThisSong =
          trackIds.length === 1 && !(dto.boostQueueEntryIds?.length) && !(dto.randomFreeLineCount && dto.randomFreeLineCount > 0);
        if (onlyThisSong && (pickedTier?.trackCount ?? 1) === 1) {
          // One song, one-song tier: the same as "Move up" in My Submissions.
          // From the free line it costs the tier's price; from a cheaper tier, the difference.
          const moved = await this.upgradeSubmission(
            userId,
            copies[0].submissionId,
            { tierSnapshotId: dto.tierSnapshotId },
            `${idempotencyKey}:move-up`,
            "own",
          );
          const responseData = { ...moved, movedQueueEntryId: copies[0].queueEntryId };
          await this.idempotencyService.releaseLock(lock.record!.id, ApiIdempotencyStatus.COMPLETED, responseData);
          return responseData;
        }
        // A multi-song purchase: the waiting songs move into the tier as slots
        ownMoveIds = copies.map((c) => c.queueEntryId);
        songs = songs.filter((s) => !copies.some((c) => c.trackId === s.trackId));
        if (!songs.length) {
          throw new ConflictException(
            "All the songs you picked are already waiting in this host's queue. Move each one up from My Submissions, or add a new song too.",
          );
        }
      }

      const eligibility = await this.eligibilityService.getEligibility(
        userId,
        liveSessionId,
        songs[0]?.artistIdentityId ?? null,
      );

      // Per-person limits: every song in the purchase takes a place. Paid
      // songs skip them unless the host counts them.
      const limitsApply = !dto.tierSnapshotId || Boolean(eligibility.artistLimits?.appliesToPaid);

      // Each artist's own limits, for every artist in the purchase
      const byArtist = new Map<string, number>();
      for (const song of songs) {
        if (song.artistIdentityId) byArtist.set(song.artistIdentityId, (byArtist.get(song.artistIdentityId) ?? 0) + 1);
      }
      for (const [artistIdentityId, count] of byArtist) {
        const forArtist = await this.eligibilityService.artistRoom(liveSessionId, artistIdentityId);
        if (!forArtist) continue;
        const artistName = songs.find((x) => x.artistIdentityId === artistIdentityId)?.snapshot.artistName ?? "This artist";
        if (limitsApply && forArtist.remaining !== null && count > forArtist.remaining) {
          throw new ConflictException(
            forArtist.remaining === 0
              ? `${artistName} has reached this host's limit for one artist`
              : `This host lets ${artistName} add ${forArtist.remaining} more song${forArtist.remaining === 1 ? "" : "s"} right now`,
          );
        }
        if (!dto.tierSnapshotId && forArtist.freeLeft !== null && forArtist.freeLeft < count) {
          throw new ConflictException(`${artistName} has used this host's free songs for one artist this live`);
        }
      }
      const remaining = limitsApply ? eligibility.artistLimits?.remaining ?? null : null;
      if (remaining !== null && songs.length > remaining) {
        throw new ConflictException(
          remaining === 0
            ? "You've reached this host's limit for now"
            : `This host lets you add ${remaining} more song${remaining === 1 ? "" : "s"} right now`,
        );
      }

      if (!dto.tierSnapshotId) {
        // FREE Submission (Requirement 3 & 4)
        if (!eligibility.free.available) {
          throw new ConflictException(
            `Free submission not available: ${eligibility.free.reason}`,
          );
        }
        const song = songs[0];

        const responseData = await this.prisma.$transaction(async (tx) => {
          // Increment user's free usage
          await tx.userLiveSubmissionUsage.upsert({
            where: { userId_liveSessionId: { userId, liveSessionId } },
            update: { freeUsedCount: { increment: 1 } },
            create: {
              id: generateUuidV7(),
              userId,
              liveSessionId,
              freeUsedCount: 1,
              paidUsedCount: 0,
            },
          });

          // Create submission
          const submissionId = generateUuidV7();
          const submission = await tx.submission.create({
            data: {
              id: submissionId,
              submittingUserId: userId,
              sourceTrackId: song.trackId,
              artistIdentityId: song.artistIdentityId,
              liveSessionId,
              isPriority: false,
              currentQueueStatus: QueueStatus.QUEUED,
            },
          });

          // Create Immutable Track Snapshot (Requirement 15)
          await tx.submissionTrackSnapshot.create({
            data: { id: generateUuidV7(), submissionId, ...song.snapshot },
          });

          // We fetch existing active entries for bottom ordering
          const destinationEntries = await tx.queueEntry.findMany({
            where: {
              liveSessionId,
              priorityRank: 0,
              status: { in: [QueueStatus.QUEUED, QueueStatus.NEXT] },
            },
            orderBy: { sortOrder: "asc" },
          });

          const { midpoint: newSortOrder } =
            this.queueOrderingService.calculateNewSortOrder(
              ReorderIntent.BOTTOM,
              destinationEntries as any,
              undefined,
            );

          const queueEntryId = generateUuidV7();
          const queueEntry = await tx.queueEntry.create({
            data: {
              id: queueEntryId,
              liveSessionId,
              submissionId,
              status: QueueStatus.QUEUED,
              priorityRank: 0,
              sortOrder: newSortOrder!,
            },
          });

          // Queue Audit Event
          await appendQueueEvent(tx, {
              queueEntryId,
              liveSessionId,
              actingUserId: userId,
              eventType: "SUBMIT",
              newState: QueueStatus.QUEUED,
            });

          // Increment session queueRevision
          await tx.liveSession.update({
            where: { id: liveSessionId },
            data: { queueRevision: { increment: 1 } },
          });

          return { submission, queueEntry };
        });
        this.events?.queueChanged(liveSessionId, "submitted", responseData?.queueEntry?.id);

        await this.idempotencyService.releaseLock(
          lock.record!.id,
          ApiIdempotencyStatus.COMPLETED,
          responseData,
        );
        return responseData;
      } else {
        // PRIORITY TIER Submission (Requirement 5, 6, 7 & 8)
        const tier = eligibility.priorityTiers.find(
          (t) => t.tierSnapshotId === dto.tierSnapshotId,
        );
        if (!tier) {
          throw new NotFoundException(
            "Priority tier not found for this live session",
          );
        }

        if (!tier.available) {
          throw new ConflictException(
            `Priority submission not available: ${tier.reason}`,
          );
        }

        const tierTrackCount = tier.trackCount ?? 1;
        // Other slots can lift a song already in the queue, or a random free-line song
        const boostIds = [...new Set(dto.boostQueueEntryIds ?? [])];
        const randomCount = Math.max(0, Math.floor(dto.randomFreeLineCount ?? 0));
        if (songs.length + ownMoveIds.length + boostIds.length + randomCount > tierTrackCount) {
          throw new BadRequestException(
            `${tier.name} includes ${tierTrackCount} song${tierTrackCount === 1 ? "" : "s"}`,
          );
        }
        const boostTargets = boostIds.length
          ? await this.prisma.queueEntry.findMany({
              where: { id: { in: boostIds }, liveSessionId, status: { in: [QueueStatus.QUEUED, QueueStatus.NEXT] } },
              select: {
                id: true,
                submission: {
                  select: {
                    submittingUserId: true,
                    trackSnapshot: { select: { songName: true, artistName: true } },
                    ...OWNERSHIP_INCLUDE,
                  },
                },
              },
            })
          : [];
        if (boostTargets.length !== boostIds.length) {
          throw new ConflictException("One of the songs you picked from the queue has already played or left the queue");
        }
        if (boostTargets.some((b) => ownsSong(userId, b.submission))) {
          throw new ConflictException("One of the songs you picked from the queue is yours. Add your own songs as \"Your song\" instead.");
        }

        // Verify payments are enabled
        const platformConfig =
          await this.prisma.stripePlatformConfiguration.findFirst({
            orderBy: { createdAt: "desc" },
          });
        if (!platformConfig || !platformConfig.isPaymentsEnabled) {
          throw new ConflictException(
            "Payments are currently disabled on the platform",
          );
        }

        const emergencyControl =
          await this.prisma.paymentEmergencyControl.findFirst({
            orderBy: { changedAt: "desc" },
          });
        if (emergencyControl && emergencyControl.state !== "PAYMENTS_ENABLED") {
          throw new ConflictException("Payments are currently paused");
        }

        const liveSession = await this.prisma.liveSession.findUnique({
          where: { id: liveSessionId },
          include: {
            station: {
              include: {
                host: {
                  include: {
                    payoutAccounts: {
                      where: { isPrimary: true, provider: "STRIPE" },
                    },
                  },
                },
              },
            },
          },
        });

        if (
          !liveSession ||
          !liveSession.station.host ||
          liveSession.station.host.payoutAccounts.length === 0
        ) {
          throw new ConflictException("This host can't take paid songs yet. Send it free, or try again later.");
        }

        const connectedAccountId =
          liveSession.station.host.payoutAccounts[0].providerAccountId;

        const snapshotRecord =
          await this.prisma.livePriorityTierSnapshot.findUnique({
            where: { id: dto.tierSnapshotId },
          });
        if (!snapshotRecord) {
          throw new NotFoundException("Priority tier snapshot not found");
        }

        // One payment covers every song; the payment points at the first one
        // and the rest share its bundle id
        const submissionIds = songs.map(() => generateUuidV7());
        const leadSubmissionId = submissionIds[0];
        const bundleId = songs.length > 1 ? leadSubmissionId : null;
        const paymentId = generateUuidV7();
        const reservationId = generateUuidV7();

        // Stripe's checkout page, with authoritative reconciliation metadata (Requirement 8)
        // In a collab live TheQueue takes the payment and sends each host their share
        const collab = await activeCollabForSession(this.prisma, liveSessionId);
        const checkout = await this.stripeService.createCheckoutSession({
          amountCents: tier.priceCents,
          connectedAccountId,
          collabId: collab?.id ?? null,
          productName: `${tier.name}${tier.regularPriceCents ? " (sale)" : ""} · ${liveSession.station.stationName}`,
          description: [
            ...(tier.regularPriceCents ? [`Skip sale: normally ${formatUsd(tier.regularPriceCents)}`] : []),
            ...songs.map((s) => `"${s.snapshot.songName}" by ${s.snapshot.artistName}`),
            ...copies.map((c) => `"${c.songName}" (already waiting, moves up)`),
            ...boostTargets.map(
              (b) => `"${b.submission.trackSnapshot?.songName ?? "A queued song"}" by ${b.submission.trackSnapshot?.artistName ?? "another artist"} (from the queue)`,
            ),
            ...(randomCount ? [`${randomCount} random free-line song${randomCount === 1 ? "" : "s"}`] : []),
          ].join(", "),
          ...this.checkoutUrls(paymentId),
          customerEmail: await this.emailOf(userId),
          metadata: {
            paymentId,
            submissionId: leadSubmissionId,
            liveSessionId,
            stationId: liveSession.stationId,
            tierSnapshotId: dto.tierSnapshotId,
            userId,
            idempotencyKey,
            tierPriceCents: String(tier.priceCents),
            ...(tier.regularPriceCents ? { regularPriceCents: String(tier.regularPriceCents) } : {}),
            trackCount: String(songs.length),
            ...(boostIds.length || randomCount || ownMoveIds.length
              ? { boosts: String(boostIds.length + ownMoveIds.length + randomCount) }
              : {}),
            ...(bundleId ? { bundleId } : {}),
          },
        });

        const responseData = await this.prisma.$transaction(async (tx) => {
          const created: { submission: any; queueEntry: any }[] = [];
          for (let i = 0; i < songs.length; i++) {
            const song = songs[i];
            const submissionId = submissionIds[i];
            const submission = await tx.submission.create({
              data: {
                id: submissionId,
                submittingUserId: userId,
                sourceTrackId: song.trackId,
                artistIdentityId: song.artistIdentityId,
                liveSessionId,
                isPriority: true,
                priorityTierSnapshotId: dto.tierSnapshotId,
                bundleId,
                currentQueueStatus: QueueStatus.AWAITING_PAYMENT,
              },
            });

            // Create Immutable Track Snapshot (Requirement 15)
            await tx.submissionTrackSnapshot.create({
              data: { id: generateUuidV7(), submissionId, ...song.snapshot },
            });

            // Create initial QueueEntry in AWAITING_PAYMENT status
            const queueEntry = await tx.queueEntry.create({
              data: {
                id: generateUuidV7(),
                liveSessionId,
                submissionId,
                status: QueueStatus.AWAITING_PAYMENT,
                priorityRank: tier.priorityRank,
                sortOrder: 0, // Assigned upon payment settlement
              },
            });
            created.push({ submission, queueEntry });
          }

          // One reservation per purchase (Requirement 7)
          await tx.priorityTierReservation.create({
            data: {
              id: reservationId,
              tierSnapshotId: dto.tierSnapshotId!,
              priorityTierId: snapshotRecord.priorityTierId,
              userId,
              trackId: songs[0].trackId,
              status: "ACTIVE",
              expiresAt: new Date(Date.now() + CHECKOUT_HOLD_MS),
            },
          });

          await tx.payment.create({
            data: {
              id: paymentId,
              // The checkout session until the person pays; the webhook then
              // switches it to the payment intent
              providerPaymentId: checkout.id,
              payingUserId: userId,
              hostUserId: liveSession.hostId,
              submissionId: leadSubmissionId,
              grossAmountCents: tier.priceCents,
              hostAllocationCents: splitPayment(tier.priceCents).hostCents,
              platformAllocationCents: splitPayment(tier.priceCents).platformCents,
              status: PaymentStatus.CREATED,
            },
          });

          // Applied when the payment completes (see priority-boosts.ts)
          const boostRows = [
            // Your own waiting songs first, then songs picked from the queue
            ...[...ownMoveIds, ...boostIds].map((targetQueueEntryId) => ({ kind: "QUEUE_PICK" as const, targetQueueEntryId })),
            ...Array.from({ length: randomCount }, () => ({ kind: "RANDOM_FREE_LINE" as const, targetQueueEntryId: null })),
          ];
          if (boostRows.length) {
            await tx.priorityBoost.createMany({
              data: boostRows.map((b) => ({
                id: generateUuidV7(),
                paymentId,
                liveSessionId,
                tierSnapshotId: dto.tierSnapshotId!,
                buyerUserId: userId,
                ...b,
              })),
            });
          }

          return {
            submission: created[0].submission,
            queueEntry: created[0].queueEntry,
            submissions: created.map((c) => c.submission),
            paymentId,
            checkoutUrl: checkout.url,
          };
        });

        await this.idempotencyService.releaseLock(
          lock.record!.id,
          ApiIdempotencyStatus.COMPLETED,
          responseData,
        );
        return responseData;
      }
    } catch (error) {
      await this.idempotencyService.releaseLock(
        lock.record!.id,
        ApiIdempotencyStatus.FAILED,
      );
      throw error;
    }
  }

  /** Copies of these songs already waiting (or playing) in this live */
  private async waitingCopies(liveSessionId: string, trackIds: string[]) {
    const rows = await this.prisma.queueEntry.findMany({
      where: {
        liveSessionId,
        status: { in: [QueueStatus.QUEUED, QueueStatus.NEXT, QueueStatus.PLAYING] },
        submission: { sourceTrackId: { in: trackIds } },
      },
      select: {
        id: true,
        status: true,
        priorityRank: true,
        submissionId: true,
        submission: { select: { sourceTrackId: true, trackSnapshot: { select: { songName: true } } } },
      },
    });
    return (rows ?? []).map((r: any) => ({
      queueEntryId: r.id as string,
      status: r.status as string,
      priorityRank: r.priorityRank as number,
      submissionId: r.submissionId as string,
      trackId: r.submission?.sourceTrackId as string,
      songName: (r.submission?.trackSnapshot?.songName as string | undefined) || "That song",
    }));
  }

  /**
   * Checks one song can be submitted and builds its immutable snapshot.
   * `chosenIdentity`: undefined = use the track's own artist, null = no artist.
   */
  private async prepareSong(
    userId: string,
    trackId: string,
    chosenIdentity: { id: string; artistName: string } | null | undefined,
    /** New submissions: no artist chosen means your default artist */
    preferDefault = false,
  ): Promise<PreparedSong> {
    const track = await this.prisma.track.findUnique({
      where: { id: trackId },
      include: {
        artistIdentity: true,
        artworks: { orderBy: { createdAt: "desc" }, take: 1 },
        mediaVersions: { where: { isCurrent: true }, take: 1 },
        externalSources: { orderBy: { createdAt: "asc" }, take: 1 },
      },
    });

    if (!track || track.deletedAt) {
      throw new NotFoundException("That song isn't in your library anymore. Pick another one.");
    }

    if (track.userId !== userId) {
      throw new ForbiddenException(
        "You can only send songs from your own library.",
      );
    }

    if (track.processingState !== "READY") {
      throw new BadRequestException("This song is still being checked. Try again in a few seconds.");
    }

    const currentMedia = track.mediaVersions?.[0];
    if (currentMedia && currentMedia.storageStatus !== "AVAILABLE") {
      throw new BadRequestException("This song's file is missing. Upload it again from your library.");
    }

    let artistIdentityId: string | null = null;
    let artistName = track.songName || "Independent Artist";
    // No artist chosen: the artist the song is filed under in the library,
    // else (new sends only) your default artist
    const fallback =
      chosenIdentity === undefined
        ? (track.artistIdentityId && track.artistIdentity && !track.artistIdentity.deletedAt
            ? { id: track.artistIdentityId, artistName: track.artistIdentity.artistName }
            : null) ??
          (preferDefault
            ? await this.prisma.artistIdentity.findFirst({ where: { userId, isDefault: true, deletedAt: null } })
            : null)
        : null;
    const artist = chosenIdentity ?? fallback;
    if (artist) {
      artistIdentityId = artist.id;
      artistName = artist.artistName;
    }

    return {
      trackId: track.id,
      artistIdentityId,
      snapshot: {
        artistName,
        songName: track.songName,
        albumName: track.albumName,
        genre: null,
        explicitContent: track.explicitContent,
        releaseDate: track.releaseDate,
        artworkS3Key:
          track.artworks?.[0]?.masterObjectKey ||
          track.artworks?.[0]?.originalObjectKey ||
          null,
        sourceType: track.sourceType,
        playbackCapability: track.playbackCapability,
        mediaVersionId: currentMedia?.id || null,
        externalUrl: track.externalSources?.[0]?.externalUrl ?? null,
        durationSeconds: track.durationSeconds,
      },
    };
  }

  /**
   * What it costs to move one waiting song to each priority tier. From the
   * free line it's the tier's full price; from a tier it's the difference
   * (a $10 song moving to a $15 tier pays $5). A song from a multi-song tier
   * is worth its share (2 for $15 = $7.50 each). Only tiers worth more are
   * offered, and only one-song tiers.
   */
  private async upgradeQuote(userId: string, submissionId: string, mode: "own" | "boost" = "own") {
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: { queueEntry: true, priorityTierSnapshot: true, liveSession: true, ...OWNERSHIP_INCLUDE },
    });
    if (!submission) throw new NotFoundException("That song request couldn't be found.");
    // Your own song: you sent it, or it's under your track or artist
    if (mode === "own" && !ownsSong(userId, submission)) {
      throw new ForbiddenException("Only the artist who sent this song can change it.");
    }
    // Boosting is for other people's songs; your own move up from My Submissions
    if (mode === "boost" && ownsSong(userId, submission)) {
      throw new ForbiddenException("That's your own song. Move it up from My Submissions instead.");
    }
    if (submission.queueEntry?.status !== QueueStatus.QUEUED) {
      throw new ConflictException("Only songs waiting in the queue can be moved up");
    }
    if (submission.liveSession.status !== LiveSessionStatus.LIVE) {
      throw new ConflictException("This host's show has ended.");
    }

    const current = submission.isPriority ? submission.priorityTierSnapshot : null;
    // What the song is worth: its share of the tier price, but never more than
    // was actually paid for it (a song bought in a skip sale is worth the sale price)
    const valueCents = current
      ? await this.paidValueCents(submission, Math.round(current.priceCents / Math.max(1, current.trackCount ?? 1)))
      : 0;

    const eligibility = await this.eligibilityService.getEligibility(userId, submission.liveSessionId);
    // Moving a song up doesn't add one, so the per-artist limits don't apply
    const limitReasons: string[] = ["ARTIST_ACTIVE_LIMIT_REACHED", "ARTIST_TOTAL_LIMIT_REACHED"];

    // Boosts can use multi-song tiers: the other slots lift more waiting songs
    const options = eligibility.priorityTiers
      .filter((t) => mode === "boost" || (t.trackCount ?? 1) === 1)
      .filter((t) => t.tierSnapshotId !== current?.id)
      .filter((t) => t.priceCents > valueCents)
      .map((t) => {
        const costCents = t.priceCents - valueCents;
        const tierOpen = t.available || limitReasons.includes(t.reason as string);
        const bigEnough = costCents >= MIN_CHARGE_CENTS;
        return {
          tierSnapshotId: t.tierSnapshotId!,
          name: t.name,
          priceCents: t.priceCents,
          priorityRank: t.priorityRank,
          colorSlot: t.colorSlot ?? "TIER_COLOR_1",
          trackCount: mode === "boost" ? t.trackCount ?? 1 : 1,
          ...(t.regularPriceCents ? { regularPriceCents: t.regularPriceCents, saleEndsAt: t.saleEndsAt } : {}),
          costCents,
          available: tierOpen && bigEnough,
          reason: !tierOpen ? (t.reason as string) : bigEnough ? "AVAILABLE" : "DIFFERENCE_TOO_SMALL",
        };
      });

    return { submission, current, valueCents, options };
  }

  /**
   * The most a priority song can count for when it moves up: what was really
   * paid for it. Looks at its last move-up, then a multi-song purchase that
   * lifted it, then the purchase that sent it. Songs the host moved up for
   * free keep their tier's value, as before.
   */
  private async paidValueCents(
    submission: { id: string; bundleId: string | null; queueEntry: { id: string } | null },
    tierShareCents: number,
  ): Promise<number> {
    const paid: PaymentStatus[] = [PaymentStatus.CAPTURED, PaymentStatus.SETTLED, PaymentStatus.PARTIALLY_REFUNDED];
    const lastUpgrade = await this.prisma.submissionUpgrade.findFirst({
      where: { submissionId: submission.id },
      orderBy: { createdAt: "desc" },
      select: { newTotalPaidCents: true },
    });
    if (lastUpgrade) return Math.min(tierShareCents, lastUpgrade.newTotalPaidCents);

    const share = (grossCents: number, trackCount: number | null | undefined) =>
      Math.round(grossCents / Math.max(1, trackCount ?? 1));

    if (submission.queueEntry) {
      const boost = await this.prisma.priorityBoost.findFirst({
        where: { appliedQueueEntryId: submission.queueEntry.id, status: "APPLIED" },
        orderBy: { appliedAt: "desc" },
        select: { paymentId: true, tierSnapshotId: true },
      });
      if (boost) {
        const [payment, tier] = await Promise.all([
          this.prisma.payment.findUnique({ where: { id: boost.paymentId }, select: { grossAmountCents: true, status: true } }),
          this.prisma.livePriorityTierSnapshot.findUnique({ where: { id: boost.tierSnapshotId }, select: { trackCount: true } }),
        ]);
        if (payment && paid.includes(payment.status as PaymentStatus)) {
          return Math.min(tierShareCents, share(payment.grossAmountCents, tier?.trackCount));
        }
      }
    }

    // The purchase points at the first song of its bundle; move-up payments
    // point at the song too, so leave those out
    const purchase = await this.prisma.payment.findFirst({
      where: {
        submissionId: submission.bundleId ?? submission.id,
        status: { in: paid },
        upgradeUpgrades: { none: {} },
      },
      orderBy: { createdAt: "asc" },
      select: { grossAmountCents: true, submission: { select: { priorityTierSnapshot: { select: { trackCount: true } } } } },
    });
    if (purchase) {
      return Math.min(tierShareCents, share(purchase.grossAmountCents, purchase.submission?.priorityTierSnapshot?.trackCount));
    }
    return tierShareCents;
  }

  async getUpgradeOptions(
    userId: string,
    submissionId: string,
  ): Promise<import("@platform/types").UpgradeOptions> {
    const { current, valueCents, options } = await this.upgradeQuote(userId, submissionId);
    return {
      submissionId,
      currentTier: current ? { tierSnapshotId: current.id, name: current.name, valueCents } : null,
      options,
    };
  }

  async upgradeSubmission(
    userId: string,
    submissionId: string,
    dto: { tierSnapshotId: string; boostQueueEntryIds?: string[]; randomFreeLineCount?: number; confirmEmptySlots?: boolean },
    idempotencyKey: string,
    mode: "own" | "boost" = "own",
  ): Promise<any> {
    const fingerprint = crypto
      .createHash("sha256")
      .update(JSON.stringify(dto))
      .digest("hex");
    const path = mode === "boost" ? `/submissions/${submissionId}/boost` : `/submissions/${submissionId}/upgrade`;

    const lock = await this.idempotencyService.claimLock(
      userId,
      idempotencyKey,
      path,
      fingerprint,
    );
    if (!lock.claimed) {
      return lock.cachedResponse;
    }

    try {
      const quote = await this.upgradeQuote(userId, submissionId, mode);
      const option = quote.options.find((o) => o.tierSnapshotId === dto.tierSnapshotId);
      if (!option) {
        throw new ConflictException("Pick a tier above the one this song is in");
      }
      if (!option.available) {
        throw new ConflictException(
          option.reason === "DIFFERENCE_TOO_SMALL"
            ? "The difference is under $0.50, which is too small to charge. Ask the host to move you instead."
            : `Priority submission not available: ${option.reason}`,
        );
      }
      const amountCents = option.costCents;
      // Multi-song tier on a boost: the other slots lift more waiting songs
      const extraSlots = await this.boostExtraSlots(userId, submissionId, option.trackCount ?? 1, dto, mode);

      const submission = await this.prisma.submission.findUnique({
        where: { id: submissionId },
        include: {
          queueEntry: true,
          liveSession: {
            include: {
              station: {
                include: {
                  host: {
                    include: {
                      payoutAccounts: {
                        where: { isPrimary: true, provider: "STRIPE" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      });
      if (!submission) throw new NotFoundException("That song request couldn't be found.");
      const liveSessionId = submission.liveSessionId;

      // Verify payments are enabled
      const platformConfig =
        await this.prisma.stripePlatformConfiguration.findFirst({
          orderBy: { createdAt: "desc" },
        });
      if (!platformConfig || !platformConfig.isPaymentsEnabled) {
        throw new ConflictException(
          "Payments are currently disabled on the platform",
        );
      }

      const emergencyControl =
        await this.prisma.paymentEmergencyControl.findFirst({
          orderBy: { changedAt: "desc" },
        });
      if (emergencyControl && emergencyControl.state !== "PAYMENTS_ENABLED") {
        throw new ConflictException("Payments are currently paused");
      }

      if (
        !submission.liveSession.station.host ||
        submission.liveSession.station.host.payoutAccounts.length === 0
      ) {
        throw new ConflictException("This host can't take paid songs yet. Send it free, or try again later.");
      }

      const connectedAccountId =
        submission.liveSession.station.host.payoutAccounts[0].providerAccountId;

      const snapshotRecord =
        await this.prisma.livePriorityTierSnapshot.findUnique({
          where: { id: dto.tierSnapshotId },
        });
      if (!snapshotRecord) {
        throw new NotFoundException("Priority tier snapshot not found");
      }

      const paymentId = generateUuidV7();
      const collab = await activeCollabForSession(this.prisma, liveSessionId);
      const checkout = await this.stripeService.createCheckoutSession({
        amountCents,
        connectedAccountId,
        collabId: collab?.id ?? null,
        productName: `${option.name} · ${submission.liveSession.station.stationName}`,
        description:
          mode === "boost"
            ? `Boost someone else's song${quote.current ? ` from ${quote.current.name} (you pay the difference)` : ""}`
            : quote.current
              ? `Move up from ${quote.current.name} (you pay the difference)`
              : "Priority placement for a song already in the queue",
        ...this.checkoutUrls(
          paymentId,
          mode === "boost" ? `/${submission.liveSession.station.slug}?boost=` : undefined,
        ),
        customerEmail: await this.emailOf(userId),
        metadata: {
          paymentId,
          submissionId,
          liveSessionId,
          stationId: submission.liveSession.stationId,
          tierSnapshotId: dto.tierSnapshotId,
          userId,
          upgradeSubmissionId: submission.id,
          ...(mode === "boost" ? { boost: "1" } : {}),
          idempotencyKey,
          tierPriceCents: String(option.priceCents),
          // What the song was already worth; the charge is the difference
          creditCents: String(quote.valueCents),
          ...(quote.current ? { previousTierSnapshotId: quote.current.id } : {}),
        },
      });

      const responseData = await this.prisma.$transaction(async (tx) => {
        // Hold the tier while the checkout page is open
        await tx.priorityTierReservation.create({
          data: {
            id: generateUuidV7(),
            tierSnapshotId: dto.tierSnapshotId,
            priorityTierId: snapshotRecord.priorityTierId,
            userId,
            trackId: submission.sourceTrackId,
            status: "ACTIVE",
            expiresAt: new Date(Date.now() + CHECKOUT_HOLD_MS),
          },
        });

        const payment = await tx.payment.create({
          data: {
            id: paymentId,
            providerPaymentId: checkout.id,
            payingUserId: userId,
            hostUserId: submission.liveSession.hostId,
            submissionId: submissionId,
            grossAmountCents: amountCents,
            hostAllocationCents: splitPayment(amountCents).hostCents,
            platformAllocationCents: splitPayment(amountCents).platformCents,
            status: PaymentStatus.CREATED,
          },
        });

        // Applied when the payment completes (see priority-boosts.ts)
        if (extraSlots.length) {
          await tx.priorityBoost.createMany({
            data: extraSlots.map((b) => ({
              id: generateUuidV7(),
              paymentId,
              liveSessionId,
              tierSnapshotId: dto.tierSnapshotId,
              buyerUserId: userId,
              ...b,
            })),
          });
        }

        return { payment, paymentId, checkoutUrl: checkout.url, amountCents };
      });

      await this.idempotencyService.releaseLock(
        lock.record!.id,
        ApiIdempotencyStatus.COMPLETED,
        responseData,
      );
      return responseData;
    } catch (error) {
      await this.idempotencyService.releaseLock(
        lock.record!.id,
        ApiIdempotencyStatus.FAILED,
      );
      throw error;
    }
  }

  /** Where Stripe's checkout page sends people back to (boosts go back to the station) */
  private checkoutUrls(paymentId: string, boostReturn?: string) {
    const web = (process.env.NEXT_PUBLIC_WEB_URL || "http://localhost:3000").replace(/\/+$/, "");
    if (boostReturn) {
      return {
        successUrl: `${web}${boostReturn}success&payment_id=${paymentId}`,
        cancelUrl: `${web}${boostReturn}cancelled&payment_id=${paymentId}`,
      };
    }
    return {
      successUrl: `${web}/submissions?payment=success&payment_id=${paymentId}`,
      cancelUrl: `${web}/submissions?payment=cancelled&payment_id=${paymentId}`,
    };
  }

  /**
   * A boost with a multi-song tier: what fills its other slots. Each is another
   * waiting song in this live (never the buyer's own, never the boosted song),
   * or a random free-line song. Slots left empty need the buyer's OK.
   */
  private async boostExtraSlots(
    userId: string,
    submissionId: string,
    trackCount: number,
    dto: { boostQueueEntryIds?: string[]; randomFreeLineCount?: number; confirmEmptySlots?: boolean },
    mode: "own" | "boost",
  ): Promise<{ kind: "QUEUE_PICK" | "RANDOM_FREE_LINE"; targetQueueEntryId: string | null }[]> {
    const picks = [...new Set(dto.boostQueueEntryIds ?? [])];
    const random = Math.max(0, Math.floor(dto.randomFreeLineCount ?? 0));
    const extra = Math.max(0, trackCount - 1);
    if (mode !== "boost" || extra === 0) {
      if (picks.length || random) throw new BadRequestException("This tier is for one song");
      return [];
    }
    if (picks.length + random > extra) {
      throw new BadRequestException(`This tier covers ${trackCount} songs, so you can add up to ${extra} more`);
    }
    if (picks.length + random < extra && !dto.confirmEmptySlots) {
      throw new BadRequestException("Fill the other song slots, or confirm leaving them empty");
    }
    const boosted = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      select: { liveSessionId: true, queueEntry: { select: { id: true } } },
    });
    if (picks.length) {
      const entries = await this.prisma.queueEntry.findMany({
        where: { id: { in: picks } },
        include: { submission: { include: OWNERSHIP_INCLUDE } },
      });
      for (const id of picks) {
        const e = entries.find((x) => x.id === id);
        if (!e || e.liveSessionId !== boosted?.liveSessionId || !["QUEUED", "NEXT"].includes(e.status)) {
          throw new BadRequestException("One of the songs you picked isn't waiting in this queue any more");
        }
        if (e.id === boosted?.queueEntry?.id) throw new BadRequestException("That song is already the one you're boosting");
        if (ownsSong(userId, e.submission)) {
          throw new BadRequestException("Boosts are for other people's songs. Move your own up from My Submissions.");
        }
      }
    }
    return [
      ...picks.map((targetQueueEntryId) => ({ kind: "QUEUE_PICK" as const, targetQueueEntryId })),
      ...Array.from({ length: random }, () => ({ kind: "RANDOM_FREE_LINE" as const, targetQueueEntryId: null })),
    ];
  }

  /** Boost someone else's waiting song: the tiers you can move it to, and the cost */
  async getBoostOptions(userId: string, queueEntryId: string): Promise<import("@platform/types").BoostOptions> {
    const entry = await this.prisma.queueEntry.findUnique({ where: { id: queueEntryId }, select: { submissionId: true } });
    if (!entry) throw new NotFoundException("That song isn't in the queue");
    const { submission, current, valueCents, options } = await this.upgradeQuote(userId, entry.submissionId, "boost");
    const snap = await this.prisma.submissionTrackSnapshot.findUnique({ where: { submissionId: submission.id } });
    return {
      queueEntryId,
      songName: snap?.songName ?? "This song",
      artistName: snap?.artistName ?? "",
      currentTier: current ? { tierSnapshotId: current.id, name: current.name, valueCents } : null,
      options,
    };
  }

  /** Pay to move someone else's waiting song up to a tier */
  async boostQueueEntry(
    userId: string,
    queueEntryId: string,
    dto: { tierSnapshotId: string; boostQueueEntryIds?: string[]; randomFreeLineCount?: number; confirmEmptySlots?: boolean },
    idempotencyKey: string,
  ) {
    const entry = await this.prisma.queueEntry.findUnique({ where: { id: queueEntryId }, select: { submissionId: true } });
    if (!entry) throw new NotFoundException("That song isn't in the queue");
    return this.upgradeSubmission(userId, entry.submissionId, dto, idempotencyKey, "boost");
  }

  private async emailOf(userId: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    return user?.email ?? null;
  }

  /**
   * The person backed out of Stripe's checkout page: close it now so their
   * unpaid songs leave the queue straight away (via the expiry webhook)
   * rather than after 30 minutes. Paid or already-closed payments are left alone.
   */
  async cancelCheckout(userId: string, paymentId: string): Promise<{ cancelled: boolean }> {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment || payment.payingUserId !== userId) throw new NotFoundException("Payment not found");
    if (payment.status !== PaymentStatus.CREATED || !payment.providerPaymentId.startsWith("cs_")) {
      return { cancelled: false };
    }
    try {
      await this.stripeService.expireCheckoutSession(payment.providerPaymentId);
      return { cancelled: true };
    } catch {
      // Already paid or expired; the webhook has it
      return { cancelled: false };
    }
  }

  async getMySubmissions(
    userId: string,
    liveSessionId?: string,
  ): Promise<import("@platform/types").UserSubmissionSummary[]> {
    const submissions = await this.prisma.submission.findMany({
      // Songs you sent, and songs sent under your artist (you can change those)
      where: { ...ownedSongsWhere(userId), ...(liveSessionId ? { liveSessionId } : {}) },
      orderBy: { submittedAt: "desc" },
      include: {
        liveSession: {
          include: {
            station: true,
          },
        },
        sourceTrack: {
          include: {
            artistIdentity: true,
          },
        },
        trackSnapshot: true,
        priorityTierSnapshot: true,
        queueEntry: true,
        artistIdentity: { select: { userId: true, deletedAt: true } },
      },
    });

    // Artwork links for songs still waiting (the ones an artist can change)
    const artworkUrls = new Map<string, string>();
    if (this.storage) {
      const waitingSubs = submissions.filter((sub) => sub.queueEntry && ["QUEUED", "NEXT"].includes(sub.queueEntry.status));
      const trackArt = waitingSubs.length
        ? await this.prisma.trackArtwork.findMany({
            where: { trackId: { in: [...new Set(waitingSubs.map((sub) => sub.sourceTrackId))] } },
            orderBy: { createdAt: "desc" },
            select: { trackId: true, ...ARTWORK_FILES_SELECT },
          })
        : [];
      for (const sub of waitingSubs) {
        const snapKey = sub.trackSnapshot?.artworkS3Key;
        // Only songs sent with artwork; the web copy once the worker has made it
        const key = snapKey ? pickArtworkKey(snapKey, trackArt.filter((a) => a.trackId === sub.sourceTrackId)) : null;
        const url = artLink(key);
        if (url) artworkUrls.set(sub.id, url);
      }
    }

    // Place in line and rough wait for songs still waiting in a live
    const onAir = ["LIVE", "PAUSED", "PREPARING"];
    const liveIds = [
      ...new Set(
        submissions
          .filter((s) => s.queueEntry && ["QUEUED", "NEXT", "PLAYING"].includes(s.queueEntry.status) && onAir.includes(s.liveSession.status))
          .map((s) => s.liveSessionId),
      ),
    ];
    const positions = await queuePositions(this.prisma, liveIds);

    return submissions.map((sub) => {
      const snap = sub.trackSnapshot;
      const owner =
        sub.artistIdentity && !sub.artistIdentity.deletedAt ? sub.artistIdentity.userId : sub.submittingUserId;
      const waiting = sub.queueEntry?.status === "QUEUED" || sub.queueEntry?.status === "NEXT";
      const track = sub.sourceTrack;
      const tier = sub.priorityTierSnapshot;
      return {
        id: sub.id,
        liveSessionId: sub.liveSessionId,
        sessionTitle: sub.liveSession.liveTitle,
        sessionStatus: sub.liveSession.status as LiveSessionStatus,
        stationName: sub.liveSession.station.stationName,
        songName: snap?.songName || track?.songName || "Untitled Track",
        artistName:
          snap?.artistName ||
          track?.artistIdentity?.artistName ||
          "Unknown Artist",
        durationSeconds: snap?.durationSeconds ?? track?.durationSeconds ?? 0,
        isPriority: sub.isPriority,
        tierName:
          tier?.name || (sub.isPriority ? "Priority" : "Free Line"),
        tierColorSlot: tier?.colorSlot || (sub.isPriority ? "TIER_COLOR_1" : "FREE_LINE"),
        tierSnapshotId: sub.priorityTierSnapshotId,
        currentQueueStatus: sub.currentQueueStatus as QueueStatus,
        submittedAt: sub.submittedAt,
        sourceTrackId: sub.sourceTrackId,
        artworkUrl: artworkUrls.get(sub.id) ?? null,
        customArtwork: Boolean(snap?.artworkS3Key?.includes("/submission-artwork/")),
        canChangeSong: owner === userId && waiting,
        songChangedAt: sub.songChangedAt,
        queuePosition: (sub.queueEntry && positions.get(sub.queueEntry.id)) || null,
        queueEntry: sub.queueEntry
          ? {
              id: sub.queueEntry.id,
              status: sub.queueEntry.status as QueueStatus,
              priorityRank: sub.queueEntry.priorityRank,
              sortOrder: Number(sub.queueEntry.sortOrder),
            }
          : null,
      };
    });
  }
}

/** $12.50 */
function formatUsd(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}
