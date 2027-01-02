import { sharedLiveForStation } from "../collab/collab-core";
import { capRows, readQueueCaps } from "../submissions/queue-caps";
import { SKIP_SALE_KEY, readSkipSale, salePriceCents } from "../submissions/skip-sales";
import { FollowsService } from "../follows/follows.service";
import { ARTIST_LIMIT_KEYS, ArtistLimitKey, PAID_COUNTS_KEY, encodeArtistLimit, readArtistLimits } from "../submissions/artist-limits";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  Optional,
  NotFoundException,
} from "@nestjs/common";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { TERMS_METADATA } from "@platform/config";
import {
  RESERVED_SLUGS,
  slugifyHostname,
  MAX_ACTIVE_PRIORITY_TIERS,
  SHOW_AI_FLAGS_KEY,
  STREAM_ON_SITE_KEY,
  SONG_ALERTS_KEY,
  GUEST_FILES_KEY,
  GUEST_SUBMIT_KEY,
} from "@platform/validation";
import { loadQueueRules, QUEUE_RULE_KEYS } from "../live-sessions/queue-rules";
import type {
  CreateHostApplicationInput,
  CreateStationPriorityTierInput,
  GoLiveInput,
  StartSkipSaleInput,
  UpdateStationInput,
  UpdateStationPriorityTierInput,
  UpdateHostApplicationInput,
} from "@platform/validation";
import {
  HostApplicationStatus,
  LiveSessionStatus,
  QueueStatus,
  Role,
  StationStatus,
  StreamingPlatform,
} from "@platform/types";
import type {
  HostApplicationHistoryEntry,
  HostApplicationSummary,
  HostOnboardingStatus,
  EvenVolumeSettings,
  HostStationDetail,
  HostSkipSaleStatus,
  HostStationSettings,
  StationBlockedUserSummary,
  StationPriorityTier,
  StationSummary,
  StripeConnectLinkResponse,
  StripeConnectStatusResponse,
} from "@platform/types";
import { StripeService } from "../payments/stripe.service";
import { LegalService } from "../legal/legal.service";
import { PlatformSettingsService } from "../platform/platform-settings.service";
import { LiveSessionsService } from "../live-sessions/live-sessions.service";
import { LiveSessionsEventService } from "../live-sessions/live-sessions-event.service";
import { ImagesService } from "../storage/images.service";
import { carryOverQueue } from "../live-sessions/carry-over";
import { FREE_SKIP_TIER_KEY } from "../live-sessions/live-sessions.service";
import { SHOW_SUPPORTERS_KEY, supportersShownPublicly, topSupportersForHost } from "./top-supporters";

type Tx = Omit<PrismaClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;

const ACTIVE_SESSION_STATES = [
  LiveSessionStatus.SCHEDULED,
  LiveSessionStatus.PREPARING,
  LiveSessionStatus.LIVE,
  LiveSessionStatus.PAUSED,
];

const REVIEWABLE_STATES = [
  HostApplicationStatus.SUBMITTED,
  HostApplicationStatus.UNDER_REVIEW,
  HostApplicationStatus.PAYMENT_VERIFICATION_REQUIRED,
  HostApplicationStatus.MORE_INFORMATION_REQUIRED,
];

/** Applications the applicant can still change themselves. */
const EDITABLE_STATES = REVIEWABLE_STATES;

/** A closed application: the person may send a new one. */
const REAPPLY_STATES = [HostApplicationStatus.REJECTED, HostApplicationStatus.WITHDRAWN];

/** History note that marks an applicant's own edit (status unchanged). */
export const APPLICANT_EDIT_NOTE = "Edited by applicant";

/** Statuses whose history note is written for the applicant to read. */
const APPLICANT_VISIBLE_NOTE_STATES = [
  HostApplicationStatus.REJECTED,
  HostApplicationStatus.MORE_INFORMATION_REQUIRED,
];

const DEFAULT_TIERS = [
  {
    name: "Priority Jump",
    description: "Jump ahead of the free line to the top of the queue.",
    priceCents: 500,
    priorityRank: 1,
    colorSlot: "TIER_COLOR_2" as const,
  },
  {
    name: "VIP Review",
    description: "Top priority with a guaranteed full listen and live feedback.",
    priceCents: 1500,
    priorityRank: 2,
    colorSlot: "TIER_COLOR_1" as const,
  },
];

/** Accepts ISO codes or common names; returns undefined when unsure. */
function toCountryCode(country: string | null | undefined): string | undefined {
  if (!country) return undefined;
  const c = country.trim();
  if (/^[A-Za-z]{2}$/.test(c)) return c.toUpperCase();
  const map: Record<string, string> = {
    "united states": "US",
    usa: "US",
    "united states of america": "US",
    canada: "CA",
    "united kingdom": "GB",
    uk: "GB",
    "great britain": "GB",
    australia: "AU",
    ireland: "IE",
    "new zealand": "NZ",
    germany: "DE",
    france: "FR",
    netherlands: "NL",
    spain: "ES",
    italy: "IT",
    sweden: "SE",
    norway: "NO",
    denmark: "DK",
    finland: "FI",
    japan: "JP",
    mexico: "MX",
    brazil: "BR",
  };
  return map[c.toLowerCase()];
}

/** Station settings keys for even volume in the host's player */
const EVEN_VOLUME_KEYS = {
  enabled: "player.even_volume",
  level: "player.even_volume_level",
  boostQuiet: "player.even_volume_boost",
} as const;

@Injectable()
export class HostService {
  private readonly logger = new Logger(HostService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly stripe: StripeService,
    private readonly legal: LegalService,
    private readonly settings: PlatformSettingsService,
    private readonly liveSessions: LiveSessionsService,
    private readonly events: LiveSessionsEventService,
    private readonly images: ImagesService,
    @Optional() private readonly follows?: FollowsService,
  ) {}

  /** Local development only: lets onboarding complete without real Stripe keys. */
  private get stripeDevBypass(): boolean {
    return (
      process.env.NODE_ENV !== "production" &&
      process.env.STRIPE_CONNECT_DEV_BYPASS === "true"
    );
  }

  // ==========================================================================
  // Mapping helpers
  // ==========================================================================

  private async uniqueSlug(base: string, tx: Tx = this.prisma): Promise<string> {
    let candidate = slugifyHostname(base).slice(0, 40);
    if (candidate.length < 3) candidate = `${candidate}-live`.replace(/^-/, "");
    if ((RESERVED_SLUGS as readonly string[]).includes(candidate)) candidate = `${candidate}-live`;
    for (let n = 1; n < 1000; n++) {
      const slug = n === 1 ? candidate : `${candidate}-${n}`;
      const [host, station] = await Promise.all([
        tx.hostProfile.findUnique({ where: { normalizedHostSlug: slug } }),
        tx.station.findUnique({ where: { slug } }),
      ]);
      if (!host && !station) return slug;
    }
    return `${candidate}-${generateUuidV7().slice(-6)}`;
  }

  toStationSummary(
    station: any,
    host: { id: string; publicHostName: string; isApproved: boolean },
    live?: { id: string } | null,
  ): StationSummary {
    return {
      id: station.id,
      hostId: host.id,
      stationName: station.stationName,
      normalizedStationName: station.normalizedStationName,
      slug: station.slug,
      description: station.description,
      profileImageKey: station.profileImageKey,
      bannerImageKey: station.bannerImageKey,
      status: station.status as StationStatus,
      isPublicVisible: station.isPublicVisible,
      isApproved: host.isApproved,
      primaryStreamingPlatform: station.primaryStreamingPlatform as StreamingPlatform,
      streamUrl: station.streamUrl,
      discordUrl: station.discordUrl ?? null,
      acceptedContentRules: station.acceptedContentRules,
      explicitContentAllowed: station.explicitContentAllowed,
      maxTrackDurationSeconds: station.maxTrackDurationSeconds,
      maxQueueSize: station.maxQueueSize,
      isLive: Boolean(live),
      currentLiveSessionId: live?.id ?? null,
      hostName: host.publicHostName,
      createdAt: station.createdAt.toISOString(),
      updatedAt: station.updatedAt.toISOString(),
    };
  }

  private stripeFlags(payout: any) {
    const connected = Boolean(payout?.providerAccountId);
    const detailsSubmitted = Boolean(payout?.onboardingState === "COMPLETED" || payout?.isIdentityVerified);
    const chargesEnabled = Boolean(payout?.chargesEnabled);
    const payoutsEnabled = Boolean(payout?.payoutsEnabled);
    return {
      connected,
      accountId: payout?.providerAccountId ?? null,
      detailsSubmitted,
      chargesEnabled,
      payoutsEnabled,
      isComplete: connected && detailsSubmitted && chargesEnabled && payoutsEnabled,
    };
  }

  private toApplicationSummary(app: any, payout: any, stationSlug: string | null): HostApplicationSummary {
    const review = app.reviews?.[0];
    const s = this.stripeFlags(payout);
    return {
      id: app.id,
      applicantUserId: app.applicantUserId,
      applicantUser: app.applicant
        ? {
            id: app.applicant.id,
            email: app.applicant.email,
            username: app.applicant.username,
            displayName: app.applicant.displayName,
          }
        : undefined,
      publicHostName: app.publicHostName,
      normalizedHostName: app.normalizedHostName,
      primaryStreamingPlatform: app.primaryStreamingPlatform as StreamingPlatform,
      primaryStreamingProfileUrl: app.primaryStreamingProfileUrl,
      country: app.country,
      biography: app.biography,
      acceptedGenres: app.acceptedGenres,
      exampleLivestreamLinks: app.exampleLivestreamLinks,
      payoutOnboardingStatus: s.isComplete ? "COMPLETED" : s.connected ? "IN_PROGRESS" : "NOT_STARTED",
      status: app.status as HostApplicationStatus,
      reviewedByUserId: review?.reviewerUserId ?? null,
      rejectionReasonCode: review?.decision === "REJECTED" ? "REJECTED" : null,
      internalRejectionNotes: review?.decision === "REJECTED" ? review?.internalNotes ?? null : null,
      userFacingRejectionReason: review?.decision === "REJECTED" ? review?.userVisibleNotes ?? null : null,
      submittedAt: (app.submittedAt ?? app.createdAt).toISOString(),
      reviewedAt: review?.reviewedAt?.toISOString() ?? null,
      createdAt: app.createdAt.toISOString(),
      updatedAt: app.updatedAt.toISOString(),
      stripeConnected: s.connected,
      stripeAccountId: s.accountId,
      stripeChargesEnabled: s.chargesEnabled,
      stripePayoutsEnabled: s.payoutsEnabled,
      stripeDetailsSubmitted: s.detailsSubmitted,
      isEligibleForApproval: s.isComplete,
      stationSlug,
      lastEditedAt:
        (app.statusHistory ?? []).find((h: any) => h.notes === APPLICANT_EDIT_NOTE)?.timestamp?.toISOString() ??
        null,
    };
  }

  private applicationInclude = {
    applicant: true,
    reviews: { orderBy: { reviewedAt: "desc" as const }, take: 1 },
    statusHistory: { orderBy: { timestamp: "desc" as const } },
  };

  /** The applicant's view of the history: no admin-only notes. */
  private toApplicantHistory(app: any): HostApplicationHistoryEntry[] {
    return (app.statusHistory ?? []).map((h: any) => {
      const edited = h.notes === APPLICANT_EDIT_NOTE;
      return {
        kind: edited ? "EDITED" : "STATUS",
        status: h.newStatus as HostApplicationStatus,
        at: h.timestamp.toISOString(),
        note:
          !edited && APPLICANT_VISIBLE_NOTE_STATES.includes(h.newStatus as HostApplicationStatus)
            ? h.notes ?? null
            : null,
      };
    });
  }

  /**
   * Keeps a not-yet-approved host profile in step with the application, so
   * the station made at approval uses the name the applicant last gave.
   */
  private async syncUnapprovedProfile(
    tx: Tx,
    userId: string,
    input: { publicHostName: string; biography?: string | null; country: string },
  ) {
    const profile = await tx.hostProfile.findUnique({ where: { userId } });
    if (!profile || profile.isApproved) return;
    const name = input.publicHostName.trim();
    const hasStation = await tx.station.findFirst({ where: { hostId: profile.id }, select: { id: true } });
    let slug = profile.hostSlug;
    if (!hasStation && slugifyHostname(name).slice(0, 40) !== profile.hostSlug.replace(/-\d+$/, "")) {
      slug = await this.uniqueSlug(name, tx);
    }
    await tx.hostProfile.update({
      where: { id: profile.id },
      data: {
        publicHostName: name,
        normalizedHostName: name.toLowerCase(),
        biography: input.biography ?? null,
        country: input.country.trim(),
        hostSlug: slug,
        normalizedHostSlug: slug,
      },
    });
  }

  async loadHostContext(userId: string) {
    const hostProfile = await this.prisma.hostProfile.findUnique({
      where: { userId },
      include: {
        payoutAccounts: { where: { isPrimary: true }, take: 1 },
        stations: { where: { deletedAt: null }, orderBy: { createdAt: "asc" }, take: 1 },
      },
    });
    return {
      hostProfile,
      payout: hostProfile?.payoutAccounts[0] ?? null,
      station: hostProfile?.stations[0] ?? null,
    };
  }

  /** Approved host with a station, or 403/404. */
  async requireApprovedHost(userId: string) {
    const ctx = await this.loadHostContext(userId);
    if (!ctx.hostProfile || !ctx.hostProfile.isApproved || ctx.hostProfile.suspendedAt || ctx.hostProfile.revokedAt) {
      throw new ForbiddenException("An approved host account is required");
    }
    if (!ctx.station) throw new NotFoundException("Station not found");
    return { hostProfile: ctx.hostProfile, payout: ctx.payout, station: ctx.station };
  }

  private async activeSessionFor(stationId: string) {
    return this.prisma.liveSession.findFirst({
      where: { stationId, status: { in: [LiveSessionStatus.LIVE, LiveSessionStatus.PAUSED] } },
      orderBy: { startedAt: "desc" },
      select: { id: true },
    });
  }

  // ==========================================================================
  // Onboarding
  // ==========================================================================

  async onboardingStatus(userId: string): Promise<HostOnboardingStatus> {
    const [app, ctx, settings] = await Promise.all([
      this.prisma.hostApplication.findFirst({
        where: { applicantUserId: userId },
        orderBy: { createdAt: "desc" },
        include: this.applicationInclude,
      }),
      this.loadHostContext(userId),
      this.settings.get(),
    ]);
    const s = this.stripeFlags(ctx.payout);
    const station =
      ctx.station && ctx.hostProfile
        ? this.toStationSummary(ctx.station, ctx.hostProfile, await this.activeSessionFor(ctx.station.id))
        : null;
    const isApproved = Boolean(ctx.hostProfile?.isApproved && station);
    return {
      hasApplication: Boolean(app),
      application: app ? this.toApplicationSummary(app, ctx.payout, station?.slug ?? null) : null,
      stripeConnected: s.connected,
      stripeAccountId: s.accountId,
      stripeChargesEnabled: s.chargesEnabled,
      stripePayoutsEnabled: s.payoutsEnabled,
      stripeDetailsSubmitted: s.detailsSubmitted,
      isEligibleForApproval: s.isComplete,
      isApproved,
      status: app ? (app.status as HostApplicationStatus) : isApproved ? HostApplicationStatus.APPROVED : "NOT_STARTED",
      station,
      requireManualHostApproval: settings.requireManualHostApproval,
      history: app ? this.toApplicantHistory(app) : [],
      canEditApplication: Boolean(app && EDITABLE_STATES.includes(app.status as HostApplicationStatus)),
      canReapply: Boolean(app && !isApproved && REAPPLY_STATES.includes(app.status as HostApplicationStatus)),
    };
  }

  async apply(
    user: { id: string },
    input: CreateHostApplicationInput,
    meta: { ipAddress: string; userAgent?: string },
  ): Promise<HostApplicationSummary> {
    const existing = await this.prisma.hostApplication.findFirst({
      where: {
        applicantUserId: user.id,
        status: { notIn: [HostApplicationStatus.REJECTED, HostApplicationStatus.WITHDRAWN] },
      },
    });
    if (existing) {
      throw new ConflictException({
        message: "You already have a host application",
        code: "APPLICATION_EXISTS",
      });
    }

    const appId = await this.prisma.$transaction(async (tx) => {
      const id = generateUuidV7();
      await tx.hostApplication.create({
        data: {
          id,
          applicantUserId: user.id,
          publicHostName: input.publicHostName.trim(),
          normalizedHostName: input.publicHostName.trim().toLowerCase(),
          country: input.country.trim(),
          primaryStreamingPlatform: input.primaryStreamingPlatform,
          primaryStreamingProfileUrl: input.primaryStreamingProfileUrl,
          biography: input.biography ?? null,
          acceptedGenres: input.acceptedGenres ?? null,
          exampleLivestreamLinks: input.exampleLivestreamLinks ?? null,
          status: HostApplicationStatus.SUBMITTED,
          submittedAt: new Date(),
          statusHistory: {
            create: {
              id: generateUuidV7(),
              newStatus: HostApplicationStatus.SUBMITTED,
              changedByUserId: user.id,
            },
          },
        },
      });

      // The host profile exists (unapproved) from the start so the Stripe
      // Connect account can be attached to it during onboarding.
      const hostProfile = await tx.hostProfile.findUnique({ where: { userId: user.id } });
      if (hostProfile) {
        // Applying again after a rejection or removal: use the new details.
        await this.syncUnapprovedProfile(tx, user.id, input);
      } else {
        const slug = await this.uniqueSlug(input.publicHostName, tx);
        await tx.hostProfile.create({
          data: {
            id: generateUuidV7(),
            userId: user.id,
            publicHostName: input.publicHostName.trim(),
            normalizedHostName: input.publicHostName.trim().toLowerCase(),
            biography: input.biography ?? null,
            country: input.country.trim(),
            isApproved: false,
            isPublicVisible: false,
            hostSlug: slug,
            normalizedHostSlug: slug,
          },
        });
      }

      for (const slug of ["terms", "host-agreement"]) {
        await this.legal.recordAcceptance(
          {
            userId: user.id,
            documentSlug: slug,
            version: input.termsVersion || TERMS_METADATA.version,
            source: "HOST_APPLICATION",
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          },
          tx,
        );
      }
      await tx.userSecurityEvent.create({
        data: {
          id: generateUuidV7(),
          userId: user.id,
          eventType: "HOST_APPLICATION_SUBMITTED",
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
      return id;
    });

    await this.maybeAutoApprove(user.id);
    return this.applicationById(appId);
  }

  /**
   * Applicant edits their application while it waits for review. The status
   * stays the same, except "more information required", which goes back to
   * "submitted" so it returns to the review list.
   */
  async updateApplication(userId: string, input: UpdateHostApplicationInput): Promise<HostOnboardingStatus> {
    const app = await this.prisma.hostApplication.findFirst({
      where: { applicantUserId: userId },
      orderBy: { createdAt: "desc" },
    });
    if (!app) throw new NotFoundException("You don't have a host application yet");
    if (!EDITABLE_STATES.includes(app.status as HostApplicationStatus)) {
      throw new ConflictException({
        message:
          app.status === HostApplicationStatus.APPROVED
            ? "Your application is already approved. Change your station details in the Host Studio."
            : "This application is closed and can't be edited.",
        code: "APPLICATION_NOT_EDITABLE",
      });
    }
    const nextStatus =
      app.status === HostApplicationStatus.MORE_INFORMATION_REQUIRED
        ? HostApplicationStatus.SUBMITTED
        : (app.status as HostApplicationStatus);
    const name = input.publicHostName.trim();
    await this.prisma.$transaction(async (tx) => {
      await tx.hostApplication.update({
        where: { id: app.id },
        data: {
          publicHostName: name,
          normalizedHostName: name.toLowerCase(),
          country: input.country.trim(),
          primaryStreamingPlatform: input.primaryStreamingPlatform,
          primaryStreamingProfileUrl: input.primaryStreamingProfileUrl,
          biography: input.biography ?? null,
          acceptedGenres: input.acceptedGenres ?? null,
          exampleLivestreamLinks: input.exampleLivestreamLinks ?? null,
          status: nextStatus,
          statusHistory: {
            create: {
              id: generateUuidV7(),
              previousStatus: app.status,
              newStatus: nextStatus,
              changedByUserId: userId,
              notes: APPLICANT_EDIT_NOTE,
            },
          },
        },
      });
      await this.syncUnapprovedProfile(tx, userId, input);
    });
    await this.maybeAutoApprove(userId);
    return this.onboardingStatus(userId);
  }

  /**
   * Admin removes an application in any state. An approved application's
   * hosting ends first (role, station and live session, as in a suspension).
   * The application row is then deleted, with a snapshot in the audit log,
   * so the person sees no application and can apply again. Their host
   * profile and Stripe account stay, so payouts and past earnings are kept.
   */
  async removeApplication(applicationId: string, actorUserId: string, reason?: string) {
    const app = await this.prisma.hostApplication.findUnique({ where: { id: applicationId } });
    if (!app) throw new NotFoundException("Host application not found");
    const endsHosting = app.status === HostApplicationStatus.APPROVED;
    const ctx = endsHosting ? await this.loadHostContext(app.applicantUserId) : null;
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      if (endsHosting) {
        if (ctx?.hostProfile) {
          await tx.hostProfile.update({
            where: { id: ctx.hostProfile.id },
            data: { isApproved: false, isPublicVisible: false },
          });
          await tx.station.updateMany({
            where: { hostId: ctx.hostProfile.id },
            data: { status: StationStatus.INACTIVE, statusChangedAt: now },
          });
          await tx.liveSession.updateMany({
            where: { hostId: app.applicantUserId, status: { in: ACTIVE_SESSION_STATES } },
            data: { status: LiveSessionStatus.ENDED, endedAt: now, submissionsOpen: false },
          });
        }
        await tx.userRoleAssignment.deleteMany({
          where: { userId: app.applicantUserId, role: Role.HOST },
        });
        await tx.user.update({ where: { id: app.applicantUserId }, data: { isHost: false } });
      }
      // Reviews block deletion; history and platforms are removed with the row.
      await tx.hostApplicationReview.deleteMany({ where: { applicationId: app.id } });
      await tx.hostApplication.delete({ where: { id: app.id } });
      await tx.adminAuditLog.create({
        data: {
          id: generateUuidV7(),
          actingAdminUserId: actorUserId,
          actionType: "HOST_APPLICATION_REMOVED",
          targetEntityType: "HostApplication",
          targetEntityId: app.id,
          beforeState: JSON.stringify({
            applicantUserId: app.applicantUserId,
            publicHostName: app.publicHostName,
            status: app.status,
            primaryStreamingPlatform: app.primaryStreamingPlatform,
            primaryStreamingProfileUrl: app.primaryStreamingProfileUrl,
            submittedAt: app.submittedAt,
          }),
          reason: reason || "Host application removed",
        },
      });
    });
    return {
      success: true,
      hostingEnded: endsHosting,
      message: endsHosting
        ? "Application removed and hosting turned off."
        : "Application removed.",
    };
  }

  private async applicationById(id: string): Promise<HostApplicationSummary> {
    const app = await this.prisma.hostApplication.findUniqueOrThrow({
      where: { id },
      include: this.applicationInclude,
    });
    const ctx = await this.loadHostContext(app.applicantUserId);
    return this.toApplicationSummary(app, ctx.payout, ctx.station?.slug ?? null);
  }

  async listApplications(status?: string): Promise<HostApplicationSummary[]> {
    const apps = await this.prisma.hostApplication.findMany({
      where: status ? { status: status as any } : {},
      orderBy: { submittedAt: "desc" },
      include: this.applicationInclude,
    });
    const profiles = await this.prisma.hostProfile.findMany({
      where: { userId: { in: apps.map((a) => a.applicantUserId) } },
      include: {
        payoutAccounts: { where: { isPrimary: true }, take: 1 },
        stations: { where: { deletedAt: null }, take: 1 },
      },
    });
    const byUser = new Map(profiles.map((p) => [p.userId, p]));
    return apps.map((a) => {
      const p = byUser.get(a.applicantUserId);
      return this.toApplicationSummary(a, p?.payoutAccounts[0], p?.stations[0]?.slug ?? null);
    });
  }

  /** Approves when manual review is off and Stripe onboarding is complete. */
  async maybeAutoApprove(userId: string): Promise<boolean> {
    const settings = await this.settings.get();
    if (settings.requireManualHostApproval) return false;
    const app = await this.prisma.hostApplication.findFirst({
      where: { applicantUserId: userId, status: { in: REVIEWABLE_STATES } },
      orderBy: { createdAt: "desc" },
    });
    if (!app) return false;
    const { payout } = await this.loadHostContext(userId);
    if (!this.stripeFlags(payout).isComplete) return false;
    await this.approveApplication(app.id, null);
    return true;
  }

  /**
   * Approves an application: grants the HOST role, activates the host profile,
   * and creates the station with starter tiers. `actorUserId` null = automatic.
   */
  async approveApplication(applicationId: string, actorUserId: string | null) {
    const app = await this.prisma.hostApplication.findUnique({ where: { id: applicationId } });
    if (!app) throw new NotFoundException("Host application not found");
    if (app.status === HostApplicationStatus.APPROVED) {
      throw new ConflictException("Application is already approved");
    }
    const ctx = await this.loadHostContext(app.applicantUserId);
    if (!ctx.hostProfile) throw new ConflictException("Host profile missing for this application");
    if (!this.stripeFlags(ctx.payout).isComplete) {
      throw new ConflictException({
        message: "Cannot approve: the applicant has not finished Stripe Connect onboarding",
        code: "STRIPE_ONBOARDING_INCOMPLETE",
      });
    }

    const stationId = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.userRoleAssignment.upsert({
        where: { userId_role: { userId: app.applicantUserId, role: Role.HOST } },
        create: { id: generateUuidV7(), userId: app.applicantUserId, role: Role.HOST },
        update: {},
      });
      await tx.user.update({ where: { id: app.applicantUserId }, data: { isHost: true } });
      await tx.hostProfile.update({
        where: { id: ctx.hostProfile!.id },
        data: {
          isApproved: true,
          approvedAt: now,
          isPublicVisible: true,
          suspendedAt: null,
          revokedAt: null,
        },
      });

      let station = await tx.station.findFirst({
        where: { hostId: ctx.hostProfile!.id, deletedAt: null },
      });
      if (!station) {
        const slugTaken = await tx.station.findUnique({ where: { slug: ctx.hostProfile!.hostSlug } });
        const slug = slugTaken ? await this.uniqueSlug(ctx.hostProfile!.hostSlug, tx) : ctx.hostProfile!.hostSlug;
        station = await tx.station.create({
          data: {
            id: generateUuidV7(),
            hostId: ctx.hostProfile!.id,
            stationName: app.publicHostName,
            normalizedStationName: app.normalizedHostName,
            slug,
            description: app.biography,
            acceptedContentRules: app.acceptedGenres ? `Genres: ${app.acceptedGenres}` : null,
            primaryStreamingPlatform: app.primaryStreamingPlatform as any,
            streamUrl: app.primaryStreamingProfileUrl,
            maxTrackDurationSeconds: 600,
            maxQueueSize: 100,
          },
        });
        for (const [i, tier] of DEFAULT_TIERS.entries()) {
          await tx.priorityTier.create({
            data: { id: generateUuidV7(), stationId: station.id, displayOrder: i + 1, ...tier },
          });
        }
      } else {
        await tx.station.update({
          where: { id: station.id },
          data: { status: StationStatus.ACTIVE, statusChangedAt: now },
        });
      }

      await tx.hostApplication.update({
        where: { id: app.id },
        data: {
          status: HostApplicationStatus.APPROVED,
          payoutOnboardingStatus: "COMPLETED",
          statusHistory: {
            create: {
              id: generateUuidV7(),
              previousStatus: app.status,
              newStatus: HostApplicationStatus.APPROVED,
              changedByUserId: actorUserId,
              notes: actorUserId ? null : "Automatically approved (manual review disabled)",
            },
          },
          reviews: {
            create: {
              id: generateUuidV7(),
              reviewerUserId: actorUserId ?? app.applicantUserId,
              decision: actorUserId ? "APPROVED" : "AUTO_APPROVED",
            },
          },
        },
      });
      if (actorUserId) {
        await tx.adminAuditLog.create({
          data: {
            id: generateUuidV7(),
            actingAdminUserId: actorUserId,
            actionType: "HOST_APPROVED",
            targetEntityType: "HostApplication",
            targetEntityId: app.id,
            reason: "Host application approved",
          },
        });
      }
      return station.id;
    });

    const station = await this.prisma.station.findUniqueOrThrow({ where: { id: stationId } });
    const host = await this.prisma.hostProfile.findUniqueOrThrow({ where: { id: station.hostId } });
    return { success: true, message: "Host approved and station created.", station: this.toStationSummary(station, host, null) };
  }

  async rejectApplication(applicationId: string, actorUserId: string, reason?: string) {
    const app = await this.prisma.hostApplication.findUnique({ where: { id: applicationId } });
    if (!app) throw new NotFoundException("Host application not found");
    if (!REVIEWABLE_STATES.includes(app.status as HostApplicationStatus)) {
      throw new ConflictException(`Cannot reject an application that is ${app.status}`);
    }
    await this.prisma.hostApplication.update({
      where: { id: app.id },
      data: {
        status: HostApplicationStatus.REJECTED,
        statusHistory: {
          create: {
            id: generateUuidV7(),
            previousStatus: app.status,
            newStatus: HostApplicationStatus.REJECTED,
            changedByUserId: actorUserId,
            notes: reason ?? null,
          },
        },
        reviews: {
          create: {
            id: generateUuidV7(),
            reviewerUserId: actorUserId,
            decision: "REJECTED",
            userVisibleNotes: reason ?? null,
            internalNotes: reason ?? null,
          },
        },
      },
    });
    await this.prisma.adminAuditLog.create({
      data: {
        id: generateUuidV7(),
        actingAdminUserId: actorUserId,
        actionType: "HOST_REJECTED",
        targetEntityType: "HostApplication",
        targetEntityId: app.id,
        reason: reason || "Host application rejected",
      },
    });
    return { success: true, message: "Application rejected." };
  }

  /** Suspends hosting: ends any live session, hides the station, removes HOST role. */
  async suspendHost(applicationId: string, actorUserId: string, reason?: string) {
    const app = await this.prisma.hostApplication.findUnique({ where: { id: applicationId } });
    if (!app) throw new NotFoundException("Host application not found");
    const ctx = await this.loadHostContext(app.applicantUserId);
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      if (ctx.hostProfile) {
        await tx.hostProfile.update({
          where: { id: ctx.hostProfile.id },
          data: { isApproved: false, suspendedAt: now, isPublicVisible: false },
        });
        await tx.station.updateMany({
          where: { hostId: ctx.hostProfile.id },
          data: { status: StationStatus.INACTIVE, statusChangedAt: now },
        });
        await tx.liveSession.updateMany({
          where: { hostId: app.applicantUserId, status: { in: ACTIVE_SESSION_STATES } },
          data: { status: LiveSessionStatus.ENDED, endedAt: now, submissionsOpen: false },
        });
      }
      await tx.userRoleAssignment.deleteMany({
        where: { userId: app.applicantUserId, role: Role.HOST },
      });
      await tx.user.update({ where: { id: app.applicantUserId }, data: { isHost: false } });
      await tx.hostApplication.update({
        where: { id: app.id },
        data: {
          status: HostApplicationStatus.SUSPENDED,
          statusHistory: {
            create: {
              id: generateUuidV7(),
              previousStatus: app.status,
              newStatus: HostApplicationStatus.SUSPENDED,
              changedByUserId: actorUserId,
              notes: reason ?? null,
            },
          },
        },
      });
      await tx.adminAuditLog.create({
        data: {
          id: generateUuidV7(),
          actingAdminUserId: actorUserId,
          actionType: "HOST_SUSPENDED",
          targetEntityType: "HostApplication",
          targetEntityId: app.id,
          reason: reason || "Host suspended",
        },
      });
    });
    return { success: true, message: "Host suspended." };
  }

  // ==========================================================================
  // Stripe Connect
  // ==========================================================================

  async createStripeConnectLink(user: { id: string; email: string }): Promise<StripeConnectLinkResponse> {
    const app = await this.prisma.hostApplication.findFirst({
      where: { applicantUserId: user.id },
      orderBy: { createdAt: "desc" },
    });
    const ctx = await this.loadHostContext(user.id);
    if (!app || !ctx.hostProfile) {
      throw new BadRequestException("Submit a host application before connecting Stripe");
    }
    const webUrl = process.env.NEXT_PUBLIC_WEB_URL ?? "http://localhost:3000";

    let accountId = ctx.payout?.providerAccountId;
    if (!accountId) {
      if (this.stripeDevBypass) {
        accountId = `acct_dev_${ctx.hostProfile.id.replace(/-/g, "").slice(0, 16)}`;
      } else {
        const account = await this.stripe.createExpressAccount({
          email: user.email,
          country: toCountryCode(app.country),
          userId: user.id,
          hostProfileId: ctx.hostProfile.id,
          profileUrl: app.primaryStreamingProfileUrl,
        });
        accountId = account.id;
      }
      await this.prisma.hostPayoutAccount.create({
        data: {
          id: generateUuidV7(),
          hostId: ctx.hostProfile.id,
          providerAccountId: accountId,
          country: toCountryCode(app.country) ?? app.country,
          onboardingState: "IN_PROGRESS",
        },
      });
    }

    if (this.stripeDevBypass) {
      return {
        accountLinkUrl: `${webUrl}/host/onboarding?stripe_connect=return`,
        accountId,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      };
    }
    const link = await this.stripe.createOnboardingLink(
      accountId,
      `${webUrl}/host/onboarding?stripe_connect=return`,
      `${webUrl}/host/onboarding?stripe_connect=refresh`,
    );
    return {
      accountLinkUrl: link.url,
      accountId,
      expiresAt: new Date(link.expires_at * 1000).toISOString(),
    };
  }

  async getStripeStatus(userId: string): Promise<StripeConnectStatusResponse> {
    const { payout } = await this.loadHostContext(userId);
    return this.stripeFlags(payout);
  }

  /** Pulls the latest account state from Stripe (also done by the account.updated webhook). */
  async syncStripeStatus(userId: string): Promise<StripeConnectStatusResponse> {
    const { payout } = await this.loadHostContext(userId);
    if (!payout) return this.stripeFlags(null);
    if (this.stripeDevBypass && payout.providerAccountId.startsWith("acct_dev_")) {
      await this.applyStripeAccountState(payout.providerAccountId, {
        details_submitted: true,
        charges_enabled: true,
        payouts_enabled: true,
      });
    } else {
      const account = await this.stripe.retrieveAccount(payout.providerAccountId);
      await this.applyStripeAccountState(account.id, account);
    }
    await this.maybeAutoApprove(userId);
    return this.getStripeStatus(userId);
  }

  /** Shared by the status sync and the account.updated webhook. */
  async applyStripeAccountState(
    accountId: string,
    account: { details_submitted?: boolean; charges_enabled?: boolean; payouts_enabled?: boolean },
  ): Promise<{ userId: string } | null> {
    const payout = await this.prisma.hostPayoutAccount.findUnique({
      where: { providerAccountId: accountId },
      include: { host: true },
    });
    if (!payout) return null;
    const complete = Boolean(account.details_submitted && account.charges_enabled && account.payouts_enabled);
    await this.prisma.hostPayoutAccount.update({
      where: { id: payout.id },
      data: {
        chargesEnabled: Boolean(account.charges_enabled),
        payoutsEnabled: Boolean(account.payouts_enabled),
        isIdentityVerified: Boolean(account.details_submitted),
        onboardingState: complete ? "COMPLETED" : "IN_PROGRESS",
        lastVerifiedAt: new Date(),
      },
    });
    return { userId: payout.host.userId };
  }

  /** Link into the host's Stripe Express dashboard (balances, payouts, tax forms). */
  async stripeDashboardLink(userId: string): Promise<{ url: string }> {
    const { payout } = await this.loadHostContext(userId);
    if (!payout) throw new NotFoundException("No Stripe account connected");
    if (this.stripeDevBypass && payout.providerAccountId.startsWith("acct_dev_")) {
      return { url: "https://dashboard.stripe.com/test/connect/accounts/overview" };
    }
    return { url: await this.stripe.createDashboardLoginLink(payout.providerAccountId) };
  }

  // ==========================================================================
  // Station
  // ==========================================================================

  /** Marks a test alert for the stream overlay to pick up on its next poll */
  async sendOverlayTestAlert(stationId: string) {
    await this.prisma.station.update({ where: { id: stationId }, data: { overlayTestAlertAt: new Date() } });
  }

  /** The station's even volume settings (on, Normal, quiet songs turned up, unless changed) */
  private async evenVolume(stationId: string): Promise<EvenVolumeSettings> {
    const rows = await this.prisma.stationSetting.findMany({
      where: { stationId, key: { in: Object.values(EVEN_VOLUME_KEYS) } },
    });
    const get = (k: string) => rows.find((r) => r.key === k)?.value;
    const level = get(EVEN_VOLUME_KEYS.level);
    return {
      enabled: get(EVEN_VOLUME_KEYS.enabled) !== "false",
      level: level === "QUIET" || level === "LOUD" ? level : "NORMAL",
      boostQuiet: get(EVEN_VOLUME_KEYS.boostQuiet) !== "false",
    };
  }

  /** The host agreed to the streaming terms (asked the first time they stream on TheQueue) */
  async acceptOnSiteStreamingTerms(userId: string) {
    const { hostProfile } = await this.requireApprovedHost(userId);
    const at = (hostProfile as { onSiteStreamingTermsAcceptedAt?: Date | null }).onSiteStreamingTermsAcceptedAt;
    if (!at) {
      await this.prisma.hostProfile.update({
        where: { id: hostProfile.id },
        data: { onSiteStreamingTermsAcceptedAt: new Date() },
      });
    }
    return { success: true };
  }

  async getStation(userId: string): Promise<HostStationDetail> {
    const { hostProfile, station } = await this.requireApprovedHost(userId);
    const live = await this.activeSessionFor(station.id);
    // Offline: the last live, whose queue and history stay on the host's screen
    const last = live
      ? null
      : await this.prisma.liveSession.findFirst({
          where: { stationId: station.id, status: LiveSessionStatus.ENDED },
          orderBy: { startedAt: "desc" },
          select: { id: true },
        });
    return {
      ...this.toStationSummary(station, hostProfile, live),
      currentSessionId: live?.id ?? null,
      lastLiveSessionId: last?.id ?? null,
      hostSettings: await this.hostSettingsFor(station),
      onSiteStreamingAllowed: !(hostProfile as { onSiteStreamingBlocked?: boolean }).onSiteStreamingBlocked,
      onSiteStreamingTermsAccepted: Boolean(
        (hostProfile as { onSiteStreamingTermsAcceptedAt?: Date | null }).onSiteStreamingTermsAcceptedAt,
      ),
    };
  }

  /** Go-live defaults live in station_settings (key/value) so no schema change is needed. */
  private static readonly GO_LIVE_DEFAULT_KEYS = {
    defaultSubmissionsOpen: "go_live.submissions_open",
    defaultFreeLineOpen: "go_live.free_line_open",
    defaultPaidSubmissionsOpen: "go_live.paid_submissions_open",
  } as const;

  private static readonly LIVE_TITLE_KEY = "go_live.title";

  /** The live title: the on-air broadcast's, else the one saved for next time. */
  private async liveTitle(stationId: string): Promise<string | null> {
    const live = await this.prisma.liveSession.findFirst({
      where: { stationId, status: { in: [LiveSessionStatus.LIVE, LiveSessionStatus.PAUSED] } },
      orderBy: { startedAt: "desc" },
      select: { liveTitle: true },
    });
    if (live?.liveTitle) return live.liveTitle;
    const saved = await this.prisma.stationSetting.findUnique({
      where: { stationId_key: { stationId, key: HostService.LIVE_TITLE_KEY } },
    });
    return saved?.value ?? null;
  }

  private async goLiveDefaults(stationId: string) {
    const keys = HostService.GO_LIVE_DEFAULT_KEYS;
    const rows = await this.prisma.stationSetting.findMany({
      where: { stationId, key: { in: Object.values(keys) } },
    });
    const read = (key: string) => {
      const row = rows.find((r) => r.key === key);
      return row ? row.value === "true" : true;
    };
    return {
      defaultSubmissionsOpen: read(keys.defaultSubmissionsOpen),
      defaultFreeLineOpen: read(keys.defaultFreeLineOpen),
      defaultPaidSubmissionsOpen: read(keys.defaultPaidSubmissionsOpen),
    };
  }

  private async hostSettingsFor(station: any): Promise<HostStationSettings> {
    return {
      repeatsAllowed: station.repeatsAllowed,
      duplicateTracksAllowed: station.duplicateTracksAllowed,
      publicQueueVisibilityMode: station.publicQueueVisibilityMode,
      showSongNamePublicly: station.showSongNamePublicly,
      showArtistNamePublicly: station.showArtistNamePublicly,
      showTierPublicly: station.showTierPublicly,
      showCurrentTrackPublicly: station.showCurrentTrackPublicly,
      showRecentlyPlayedPublicly: station.showRecentlyPlayedPublicly,
      ...(await this.goLiveDefaults(station.id)),
      ...(await this.artistLimits(station.id)),
      liveTitle: await this.liveTitle(station.id),
      freeSkipTierId: await this.freeSkipTierId(station.id),
      showTopSupporters: await supportersShownPublicly(this.prisma, station.id),
      evenVolume: await this.evenVolume(station.id),
      showAiFlags: await this.aiFlagsShown(station.id),
      streamOnSite:
        (await this.prisma.stationSetting.findUnique({
          where: { stationId_key: { stationId: station.id, key: STREAM_ON_SITE_KEY } },
        }))?.value === "true",
      songAlerts: await this.songAlertsOn(station.id),
      queueRules: await loadQueueRules(this.prisma, station.id),
      guestSubmissions:
        (await this.prisma.stationSetting.findUnique({
          where: { stationId_key: { stationId: station.id, key: GUEST_SUBMIT_KEY } },
        }))?.value === "true",
      guestFiles:
        (await this.prisma.stationSetting.findUnique({
          where: { stationId_key: { stationId: station.id, key: GUEST_FILES_KEY } },
        }))?.value === "true",
      queueCaps: readQueueCaps(
        await this.prisma.stationSetting.findMany({
          where: { stationId: station.id, key: { startsWith: "caps." } },
          select: { key: true, value: true },
        }),
      ),
    };
  }

  /** Top 3 supporters with amounts, for the host's own console. */
  async topSupporters(hostProfileId: string): Promise<import("@platform/types").HostTopSupportersResponse> {
    const station = await this.prisma.station.findFirst({ where: { hostId: hostProfileId, deletedAt: null } });
    return {
      enabled: station ? await supportersShownPublicly(this.prisma, station.id) : true,
      items: await topSupportersForHost(this.prisma, hostProfileId),
    };
  }

  /** Whether the host sees the private AI music flags (off unless they turn it on) */
  private async aiFlagsShown(stationId: string): Promise<boolean> {
    const row = await this.prisma.stationSetting.findUnique({
      where: { stationId_key: { stationId, key: SHOW_AI_FLAGS_KEY } },
    });
    return row?.value === "true";
  }

  /** Whether artists get bell alerts about their songs (on unless the host turns them off) */
  private async songAlertsOn(stationId: string): Promise<boolean> {
    const row = await this.prisma.stationSetting.findUnique({
      where: { stationId_key: { stationId, key: SONG_ALERTS_KEY } },
    });
    return row?.value !== "false";
  }

  private async freeSkipTierId(stationId: string): Promise<string | null> {
    const row = await this.prisma.stationSetting.findUnique({
      where: { stationId_key: { stationId, key: FREE_SKIP_TIER_KEY } },
    });
    return row?.value || null;
  }

  private async artistLimits(stationId: string) {
    const rows = await this.prisma.stationSetting.findMany({
      where: { stationId, key: { in: [...Object.values(ARTIST_LIMIT_KEYS), PAID_COUNTS_KEY] } },
    });
    return readArtistLimits(rows);
  }

  /** Editable whether or not the host is live. */
  async updateStation(userId: string, input: UpdateStationInput): Promise<HostStationDetail> {
    const { hostProfile, station } = await this.requireApprovedHost(userId);

    const keys = HostService.GO_LIVE_DEFAULT_KEYS;
    const defaults = (Object.keys(keys) as (keyof typeof keys)[])
      .filter((k) => input[k] !== undefined)
      .map((k) =>
        this.prisma.stationSetting.upsert({
          where: { stationId_key: { stationId: station.id, key: keys[k] } },
          create: { id: generateUuidV7(), stationId: station.id, key: keys[k], value: String(input[k]) },
          update: { value: String(input[k]) },
        }),
      );
    if (defaults.length) await this.prisma.$transaction(defaults);

    // Live title: saved for the next broadcast, and applied to the current one
    if (input.liveTitle !== undefined) {
      const title = input.liveTitle.trim();
      await this.prisma.stationSetting.upsert({
        where: { stationId_key: { stationId: station.id, key: HostService.LIVE_TITLE_KEY } },
        create: { id: generateUuidV7(), stationId: station.id, key: HostService.LIVE_TITLE_KEY, value: title },
        update: { value: title },
      });
      await this.prisma.liveSession.updateMany({
        where: { stationId: station.id, status: { in: [LiveSessionStatus.LIVE, LiveSessionStatus.PAUSED] } },
        data: { liveTitle: title },
      });
    }

    // Per-person limits (null = unlimited); read live by eligibility, so they
    // apply straight away, even mid-broadcast
    const limitWrites = (Object.keys(ARTIST_LIMIT_KEYS) as ArtistLimitKey[])
      .filter((k) => input[k] !== undefined)
      .map((k) => {
        const value = encodeArtistLimit(input[k] ?? null);
        return this.prisma.stationSetting.upsert({
          where: { stationId_key: { stationId: station.id, key: ARTIST_LIMIT_KEYS[k] } },
          create: { id: generateUuidV7(), stationId: station.id, key: ARTIST_LIMIT_KEYS[k], value },
          update: { value },
        });
      });
    if (input.paidCountsTowardLimits !== undefined) {
      const value = String(input.paidCountsTowardLimits);
      limitWrites.push(
        this.prisma.stationSetting.upsert({
          where: { stationId_key: { stationId: station.id, key: PAID_COUNTS_KEY } },
          create: { id: generateUuidV7(), stationId: station.id, key: PAID_COUNTS_KEY, value },
          update: { value },
        }),
      );
    }
    if (limitWrites.length) await this.prisma.$transaction(limitWrites);

    // Free skip tier: must be one of this station's tiers
    if (input.freeSkipTierId !== undefined) {
      if (input.freeSkipTierId) {
        const tier = await this.prisma.priorityTier.findFirst({
          where: { id: input.freeSkipTierId, stationId: station.id, deletedAt: null },
        });
        if (!tier) throw new BadRequestException("That tier doesn't belong to your station");
      }
      const value = input.freeSkipTierId ?? "";
      await this.prisma.stationSetting.upsert({
        where: { stationId_key: { stationId: station.id, key: FREE_SKIP_TIER_KEY } },
        create: { id: generateUuidV7(), stationId: station.id, key: FREE_SKIP_TIER_KEY, value },
        update: { value },
      });
    }

    // Queue caps: read live by eligibility, so they apply straight away
    if (input.queueCaps) {
      const tierIds = Object.keys(input.queueCaps.tiers ?? {});
      if (tierIds.length) {
        const mine = await this.prisma.priorityTier.count({ where: { id: { in: tierIds }, stationId: station.id } });
        if (mine !== tierIds.length) throw new BadRequestException("That tier doesn't belong to your station");
      }
      const rows = capRows(input.queueCaps as any);
      if (rows.length) {
        await this.prisma.$transaction(
          rows.map((r) =>
            this.prisma.stationSetting.upsert({
              where: { stationId_key: { stationId: station.id, key: r.key } },
              create: { id: generateUuidV7(), stationId: station.id, key: r.key, value: r.value },
              update: { value: r.value },
            }),
          ),
        );
      }
    }

    // Even volume in the host's player: each part saved on its own
    if (input.evenVolume) {
      const ev = input.evenVolume;
      const writes = (
        [
          [EVEN_VOLUME_KEYS.enabled, ev.enabled === undefined ? undefined : String(ev.enabled)],
          [EVEN_VOLUME_KEYS.level, ev.level],
          [EVEN_VOLUME_KEYS.boostQuiet, ev.boostQuiet === undefined ? undefined : String(ev.boostQuiet)],
        ] as const
      )
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) =>
          this.prisma.stationSetting.upsert({
            where: { stationId_key: { stationId: station.id, key } },
            create: { id: generateUuidV7(), stationId: station.id, key, value: value! },
            update: { value: value! },
          }),
        );
      if (writes.length) await this.prisma.$transaction(writes);
    }

    // Top supporters on the station page (on unless the host turns it off)
    if (input.showTopSupporters !== undefined) {
      const value = String(Boolean(input.showTopSupporters));
      await this.prisma.stationSetting.upsert({
        where: { stationId_key: { stationId: station.id, key: SHOW_SUPPORTERS_KEY } },
        create: { id: generateUuidV7(), stationId: station.id, key: SHOW_SUPPORTERS_KEY, value },
        update: { value },
      });
    }

    // Where the host streams: on TheQueue, or TikTok/Twitch (their platform and link)
    if (input.streamOnSite !== undefined) {
      if (input.streamOnSite && (hostProfile as { onSiteStreamingBlocked?: boolean }).onSiteStreamingBlocked) {
        throw new ForbiddenException("Streaming on TheQueue isn't available for your station");
      }
      const value = String(Boolean(input.streamOnSite));
      await this.prisma.stationSetting.upsert({
        where: { stationId_key: { stationId: station.id, key: STREAM_ON_SITE_KEY } },
        create: { id: generateUuidV7(), stationId: station.id, key: STREAM_ON_SITE_KEY, value },
        update: { value },
      });
    }

    // AI music flags in the host's console (private to the host)
    if (input.showAiFlags !== undefined) {
      const value = String(Boolean(input.showAiFlags));
      await this.prisma.stationSetting.upsert({
        where: { stationId_key: { stationId: station.id, key: SHOW_AI_FLAGS_KEY } },
        create: { id: generateUuidV7(), stationId: station.id, key: SHOW_AI_FLAGS_KEY, value },
        update: { value },
      });
    }

    // Queue rules: read when the host presses Next, so they apply straight away
    if (input.queueRules) {
      const writes: { key: string; value: string }[] = [];
      if (input.queueRules.freeTurnEvery !== undefined) {
        writes.push({ key: QUEUE_RULE_KEYS.freeTurnEvery, value: input.queueRules.freeTurnEvery ? String(input.queueRules.freeTurnEvery) : "" });
      }
      if (input.queueRules.noSameArtistTwice !== undefined) {
        writes.push({ key: QUEUE_RULE_KEYS.noSameArtistTwice, value: String(Boolean(input.queueRules.noSameArtistTwice)) });
      }
      if (writes.length) {
        await this.prisma.$transaction(
          writes.map(({ key, value }) =>
            this.prisma.stationSetting.upsert({
              where: { stationId_key: { stationId: station.id, key } },
              create: { id: generateUuidV7(), stationId: station.id, key, value },
              update: { value },
            }),
          ),
        );
      }
    }

    // Song files without an account, on top of links
    if (input.guestFiles !== undefined) {
      const value = String(Boolean(input.guestFiles));
      await this.prisma.stationSetting.upsert({
        where: { stationId_key: { stationId: station.id, key: GUEST_FILES_KEY } },
        create: { id: generateUuidV7(), stationId: station.id, key: GUEST_FILES_KEY, value },
        update: { value },
      });
    }

    // Songs without an account (free line)
    if (input.guestSubmissions !== undefined) {
      const value = String(Boolean(input.guestSubmissions));
      await this.prisma.stationSetting.upsert({
        where: { stationId_key: { stationId: station.id, key: GUEST_SUBMIT_KEY } },
        create: { id: generateUuidV7(), stationId: station.id, key: GUEST_SUBMIT_KEY, value },
        update: { value },
      });
    }

    // Artists' bell alerts: up next, playing, played, skipped
    if (input.songAlerts !== undefined) {
      const value = String(Boolean(input.songAlerts));
      await this.prisma.stationSetting.upsert({
        where: { stationId_key: { stationId: station.id, key: SONG_ALERTS_KEY } },
        create: { id: generateUuidV7(), stationId: station.id, key: SONG_ALERTS_KEY, value },
        update: { value },
      });
    }

    const visibility = (
      [
        "repeatsAllowed",
        "duplicateTracksAllowed",
        "publicQueueVisibilityMode",
        "showSongNamePublicly",
        "showArtistNamePublicly",
        "showTierPublicly",
        "showCurrentTrackPublicly",
        "showRecentlyPlayedPublicly",
      ] as const
    ).reduce<Record<string, unknown>>((acc, key) => {
      if (input[key] !== undefined) acc[key] = input[key];
      return acc;
    }, {});

    const images: Record<string, string | null> = {};
    if (input.profileImageKey !== undefined) {
      images.profileImageKey = await this.images.assertOwnedImage(userId, "station-profile", input.profileImageKey);
    }
    if (input.bannerImageKey !== undefined) {
      images.bannerImageKey = await this.images.assertOwnedImage(userId, "station-banner", input.bannerImageKey);
    }

    const updated = await this.prisma.station.update({
      where: { id: station.id },
      data: {
        ...visibility,
        ...images,
        ...(input.description !== undefined ? { description: input.description || null } : {}),
        ...(input.primaryStreamingPlatform ? { primaryStreamingPlatform: input.primaryStreamingPlatform } : {}),
        ...(input.streamUrl !== undefined ? { streamUrl: input.streamUrl || null } : {}),
        ...(input.discordUrl !== undefined ? { discordUrl: input.discordUrl?.trim() || null } : {}),
        ...(input.acceptedContentRules !== undefined ? { acceptedContentRules: input.acceptedContentRules || null } : {}),
        ...(input.explicitContentAllowed !== undefined ? { explicitContentAllowed: input.explicitContentAllowed } : {}),
        ...(input.maxTrackDurationSeconds !== undefined ? { maxTrackDurationSeconds: input.maxTrackDurationSeconds } : {}),
        ...(input.maxQueueSize !== undefined ? { maxQueueSize: input.maxQueueSize } : {}),
      },
    });
    const live = await this.activeSessionFor(station.id);
    return {
      ...this.toStationSummary(updated, hostProfile, live),
      currentSessionId: live?.id ?? null,
      hostSettings: await this.hostSettingsFor(updated),
    };
  }

  // ==========================================================================
  // Blocking people from submitting
  // ==========================================================================

  async listBlocked(userId: string): Promise<StationBlockedUserSummary[]> {
    const { station } = await this.requireApprovedHost(userId);
    const rows = await this.prisma.stationBlockedUser.findMany({
      where: { stationId: station.id },
      orderBy: { blockedAt: "desc" },
    });
    if (!rows.length) return [];
    const users = await this.prisma.user.findMany({
      where: { id: { in: rows.map((r) => r.blockedUserId) } },
      select: { id: true, displayName: true, username: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    return rows.map((r) => ({
      userId: r.blockedUserId,
      displayName: byId.get(r.blockedUserId)?.displayName ?? "Deleted user",
      username: byId.get(r.blockedUserId)?.username ?? "",
      reason: r.reason,
      blockedAt: r.blockedAt.toISOString(),
    }));
  }

  /**
   * Blocks whoever submitted a queue entry from submitting to this station
   * again. Optionally removes their tracks still waiting in the live queue
   * (paid entries go through the normal removal, which handles refunds).
   */
  async blockSubmitter(
    userId: string,
    input: { queueEntryId: string; reason?: string; removeQueued?: boolean },
  ): Promise<{ blocked: StationBlockedUserSummary; removed: number }> {
    const { station } = await this.requireApprovedHost(userId);
    const entry = await this.prisma.queueEntry.findUnique({
      where: { id: input.queueEntryId },
      include: { submission: true, liveSession: { select: { stationId: true } } },
    });
    if (!entry || entry.liveSession.stationId !== station.id) {
      throw new NotFoundException("Queue entry not found");
    }
    const targetId = entry.submission.submittingUserId;
    if (targetId === userId) throw new BadRequestException("You can't block yourself");

    const reason = input.reason?.trim().slice(0, 500) || null;
    await this.prisma.stationBlockedUser.upsert({
      where: { stationId_blockedUserId: { stationId: station.id, blockedUserId: targetId } },
      create: { id: generateUuidV7(), stationId: station.id, blockedUserId: targetId, reason },
      update: { reason },
    });

    let removed = 0;
    if (input.removeQueued) {
      const waiting = await this.prisma.queueEntry.findMany({
        where: {
          liveSessionId: entry.liveSessionId,
          status: { in: [QueueStatus.QUEUED, QueueStatus.NEXT] },
          submission: { submittingUserId: targetId },
        },
        select: { id: true },
      });
      for (const w of waiting) {
        try {
          await this.liveSessions.removeQueueEntry(userId, entry.liveSessionId, w.id);
          removed++;
        } catch {
          /* already gone or changed; keep going */
        }
      }
    }

    const [blocked] = (await this.listBlocked(userId)).filter((b) => b.userId === targetId);
    return { blocked, removed };
  }

  async unblock(userId: string, blockedUserId: string) {
    const { station } = await this.requireApprovedHost(userId);
    await this.prisma.stationBlockedUser.deleteMany({
      where: { stationId: station.id, blockedUserId },
    });
    return { success: true };
  }

  // ==========================================================================
  // Going live
  // ==========================================================================

  /**
   * Starts a live session: ends any session left open, snapshots the
   * station's tiers and settings (so mid-stream edits never change what
   * people paid for), and opens submissions.
   */
  async goLive(user: { id: string }, input: GoLiveInput, meta: { ipAddress: string; userAgent?: string }) {
    const { hostProfile, payout, station } = await this.requireApprovedHost(user.id);
    if (station.status !== StationStatus.ACTIVE) {
      throw new ForbiddenException("Your station is not active");
    }
    // A collab guest's station page already shows the shared live
    if (await sharedLiveForStation(this.prisma, station.id)) {
      throw new ConflictException("You're in a collab right now. Leave it from your console to go live on your own.");
    }
    const paidAllowed = this.stripeFlags(payout).isComplete;
    const now = new Date();
    const saved = await this.goLiveDefaults(station.id);
    const submissionsOpen = input.submissionsOpen ?? saved.defaultSubmissionsOpen;
    const freeLineOpen = input.freeLineOpen ?? saved.defaultFreeLineOpen;
    const paidSubmissionsOpen = input.paidSubmissionsOpen ?? saved.defaultPaidSubmissionsOpen;

    await this.rerankTiersByPrice(station.id);
    const { sessionId, endedIds } = await this.prisma.$transaction(async (tx) => {
      // Serialize go-live per host
      await tx.$queryRaw`SELECT id FROM "host_profiles" WHERE id = ${hostProfile.id}::uuid FOR UPDATE`;

      const stale = await tx.liveSession.findMany({
        where: { hostId: user.id, status: { in: ACTIVE_SESSION_STATES } },
        select: { id: true },
      });
      if (stale.length) {
        await tx.liveSession.updateMany({
          where: { id: { in: stale.map((s) => s.id) } },
          data: {
            status: LiveSessionStatus.ENDED,
            endedAt: now,
            submissionsOpen: false,
            queueRevision: { increment: 1 },
          },
        });
      }

      const id = generateUuidV7();
      const streamUrl = input.streamUrl || station.streamUrl || null;
      await tx.liveSession.create({
        data: {
          id,
          stationId: station.id,
          hostId: user.id,
          status: LiveSessionStatus.LIVE,
          liveTitle: input.liveTitle.trim(),
          startedAt: now,
          lastPlaybackActivityAt: now,
          submissionsOpen,
          freeLineOpen,
          paidSubmissionsOpen: paidSubmissionsOpen && paidAllowed,
          primaryStreamingPlatform: input.primaryStreamingPlatform,
          savedProfileUrlSnapshot: station.streamUrl ?? streamUrl ?? "",
          sessionLiveUrl: streamUrl,
          linkSource: input.streamUrl ? "USER" : "SYSTEM",
          statusHistory: {
            create: { id: generateUuidV7(), newStatus: LiveSessionStatus.LIVE },
          },
          settingsSnapshots: {
            create: {
              id: generateUuidV7(),
              maxTrackDurationSeconds: station.maxTrackDurationSeconds,
              maxQueueSize: station.maxQueueSize,
              repeatsAllowed: station.repeatsAllowed,
              duplicateTracksAllowed: station.duplicateTracksAllowed,
              queuePositionsVisible: station.queuePositionsVisible,
              waitTimeVisible: station.waitTimeVisible,
              explicitContentAllowed: station.explicitContentAllowed,
              publicQueueVisibilityMode: station.publicQueueVisibilityMode,
              showArtworkPublicly: station.showArtworkPublicly,
              showArtistNamePublicly: station.showArtistNamePublicly,
              showSongNamePublicly: station.showSongNamePublicly,
              showTierPublicly: station.showTierPublicly,
              showQueuePositionPublicly: station.showQueuePositionPublicly,
              showCurrentTrackPublicly: station.showCurrentTrackPublicly,
              showRecentlyPlayedPublicly: station.showRecentlyPlayedPublicly,
            },
          },
          freeLineConfigurations: {
            create: { id: generateUuidV7(), isEnabled: freeLineOpen },
          },
        },
      });

      const tiers = await tx.priorityTier.findMany({
        where: { stationId: station.id, isActive: true, deletedAt: null },
        orderBy: { displayOrder: "asc" },
      });
      for (const t of tiers) {
        await tx.livePriorityTierSnapshot.create({
          data: {
            id: generateUuidV7(),
            liveSessionId: id,
            priorityTierId: t.id,
            name: t.name,
            description: t.description,
            priceCents: t.priceCents,
            currency: t.currency,
            priorityRank: t.priorityRank,
            isActive: t.isActive,
            isUpgradeEnabled: t.isUpgradeEnabled,
            maxPurchasesPerLive: t.maxPurchasesPerLive,
            maxPurchasesPerUserPerLive: t.maxPurchasesPerUserPerLive,
            maxSimultaneousActiveEntries: t.maxSimultaneousActiveEntries,
            trackCount: t.trackCount,
            refundPolicyNotes: t.refundPolicyNotes,
            visualMetadata: t.visualMetadata,
            colorSlot: t.colorSlot,
            publicVisible: t.publicVisible,
            displayOrder: t.displayOrder,
          },
        });
      }
      // Songs still waiting from earlier broadcasts carry into this one
      await carryOverQueue(tx, station.id, id);
      // A collab you lead follows you into the restarted live
      await tx.collabLive.updateMany({
        where: {
          leadStationId: station.id,
          status: { in: ["PENDING", "ACTIVE"] },
          leadSessionId: { in: stale.map((s) => s.id) },
        },
        data: { leadSessionId: id },
      });
      return { sessionId: id, endedIds: stale.map((s) => s.id) };
    });

    for (const ended of endedIds) {
      this.events.emit(ended, "session.ended", { status: LiveSessionStatus.ENDED, endedAt: now });
    }
    await this.legal
      .recordAcceptance({
        userId: user.id,
        documentSlug: "host-agreement",
        version: TERMS_METADATA.version,
        source: "HOST_GO_LIVE",
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      })
      .catch((e) => this.logger.warn(`Could not record go-live acceptance: ${e}`));
    this.events.emit(sessionId, "session.started", { status: LiveSessionStatus.LIVE, startedAt: now });
    // Tell followers (in the background: going live never waits on emails)
    this.follows
      ?.notifyWentLive(station.id, input.liveTitle.trim(), now)
      .catch((e) => this.logger.warn(`Went-live alerts failed: ${e}`));
    return this.liveSessions.getPublicLiveSession(sessionId);
  }

  async goOffline(userId: string) {
    const { station } = await this.requireApprovedHost(userId);
    const now = new Date();
    const sessions = await this.prisma.liveSession.findMany({
      where: { stationId: station.id, status: { in: ACTIVE_SESSION_STATES } },
      select: { id: true, status: true },
    });
    if (!sessions.length) return { success: true, message: "You are already offline." };
    await this.prisma.$transaction(
      sessions.flatMap((s) => [
        this.prisma.liveSession.update({
          where: { id: s.id },
          data: {
            status: LiveSessionStatus.ENDED,
            endedAt: now,
            submissionsOpen: false,
            queueRevision: { increment: 1 },
          },
        }),
        this.prisma.liveSessionStatusHistory.create({
          data: {
            id: generateUuidV7(),
            liveSessionId: s.id,
            previousStatus: s.status,
            newStatus: LiveSessionStatus.ENDED,
          },
        }),
      ]),
    );
    for (const s of sessions) {
      this.events.emit(s.id, "session.ended", { status: LiveSessionStatus.ENDED, endedAt: now });
    }
    return { success: true, message: "Broadcast ended." };
  }

  // ==========================================================================
  // Priority tiers (ADR 0026: max 10 active, fixed color slots)
  // ==========================================================================

  private toTier(t: any): StationPriorityTier {
    return {
      id: t.id,
      stationId: t.stationId,
      name: t.name,
      description: t.description,
      priceCents: t.priceCents,
      priorityRank: t.priorityRank,
      colorSlot: t.colorSlot,
      isActive: t.isActive,
      isUpgradeEnabled: t.isUpgradeEnabled,
      trackCount: t.trackCount ?? 1,
      sortOrder: t.displayOrder,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    };
  }

  // ==========================================================================
  // Skip sales: a timed discount on chosen tiers, never below $5 a skip
  // ==========================================================================

  async getSkipSale(userId: string): Promise<HostSkipSaleStatus> {
    const { station } = await this.requireApprovedHost(userId);
    return this.skipSaleStatus(station.id);
  }

  async startSkipSale(userId: string, input: StartSkipSaleInput): Promise<HostSkipSaleStatus> {
    const { station } = await this.requireApprovedHost(userId);
    const tierIds = [...new Set(input.tierIds)];
    const mine = await this.prisma.priorityTier.findMany({
      where: { id: { in: tierIds }, stationId: station.id, deletedAt: null },
      select: { id: true, priceCents: true },
    });
    if (mine.length !== tierIds.length) throw new BadRequestException("That tier doesn't belong to your station");
    // Tiers at $5 or less can't go lower, so a sale needs at least one that can
    if (!mine.some((t) => salePriceCents(t.priceCents, input) < t.priceCents)) {
      throw new BadRequestException("No skip can go below $5, so this sale wouldn't lower any of the tiers you picked.");
    }
    const now = new Date();
    const value = JSON.stringify({
      kind: input.kind,
      amount: input.amount,
      tierIds,
      startedAt: now.toISOString(),
      endsAt: new Date(now.getTime() + input.durationMinutes * 60_000).toISOString(),
    });
    await this.prisma.stationSetting.upsert({
      where: { stationId_key: { stationId: station.id, key: SKIP_SALE_KEY } },
      create: { id: generateUuidV7(), stationId: station.id, key: SKIP_SALE_KEY, value },
      update: { value },
    });
    return this.skipSaleStatus(station.id);
  }

  /** Ends the sale early; prices go straight back to normal */
  async endSkipSale(userId: string): Promise<HostSkipSaleStatus> {
    const { station } = await this.requireApprovedHost(userId);
    await this.prisma.stationSetting.deleteMany({ where: { stationId: station.id, key: SKIP_SALE_KEY } });
    return this.skipSaleStatus(station.id);
  }

  private async skipSaleStatus(stationId: string): Promise<HostSkipSaleStatus> {
    const [rows, tiers] = await Promise.all([
      this.prisma.stationSetting.findMany({ where: { stationId, key: SKIP_SALE_KEY } }),
      this.prisma.priorityTier.findMany({
        where: { stationId, deletedAt: null },
        orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, name: true, priceCents: true, isActive: true },
      }),
    ]);
    const sale = readSkipSale(rows);
    return {
      sale,
      tiers: tiers.map((t) => ({
        ...t,
        salePriceCents: sale && sale.tierIds.includes(t.id) ? salePriceCents(t.priceCents, sale) : t.priceCents,
      })),
    };
  }

  async listTiers(userId: string): Promise<StationPriorityTier[]> {
    const { station } = await this.requireApprovedHost(userId);
    const tiers = await this.prisma.priorityTier.findMany({
      where: { stationId: station.id, deletedAt: null },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    });
    return tiers.map((t) => this.toTier(t));
  }

  private async assertPriceInPlatformRange(priceCents: number) {
    const s = await this.settings.get();
    if (priceCents < s.minimumPriorityPrice || priceCents > s.maximumPriorityPrice) {
      throw new BadRequestException(
        `Tier price must be between $${(s.minimumPriorityPrice / 100).toFixed(2)} and $${(s.maximumPriorityPrice / 100).toFixed(2)}`,
      );
    }
  }

  private async assertActiveTierCapacity(stationId: string, excludingTierId?: string) {
    const active = await this.prisma.priorityTier.count({
      where: { stationId, isActive: true, deletedAt: null, ...(excludingTierId ? { id: { not: excludingTierId } } : {}) },
    });
    if (active >= MAX_ACTIVE_PRIORITY_TIERS) {
      throw new ConflictException(`A station can have at most ${MAX_ACTIVE_PRIORITY_TIERS} active paid tiers`);
    }
  }

  async createTier(userId: string, input: CreateStationPriorityTierInput) {
    const { station } = await this.requireApprovedHost(userId);
    await this.assertPriceInPlatformRange(input.priceCents);
    if (input.isActive !== false) await this.assertActiveTierCapacity(station.id);
    const last = await this.prisma.priorityTier.findFirst({
      where: { stationId: station.id, deletedAt: null },
      orderBy: { displayOrder: "desc" },
    });
    const tier = await this.prisma.priorityTier.create({
      data: {
        id: generateUuidV7(),
        stationId: station.id,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        priceCents: input.priceCents,
        priorityRank: 1, // set from price by rerankTiersByPrice below
        colorSlot: input.colorSlot,
        isActive: input.isActive ?? true,
        trackCount: input.trackCount ?? 1,
        // Upgrading moves one song, so multi-song tiers are bought fresh
        isUpgradeEnabled: (input.trackCount ?? 1) > 1 ? false : input.isUpgradeEnabled ?? true,
        displayOrder: (last?.displayOrder ?? 0) + 1,
      },
    });
    await this.rerankTiersByPrice(station.id);
    return this.toTier(await this.prisma.priorityTier.findUniqueOrThrow({ where: { id: tier.id } }));
  }

  private async ownedTier(stationId: string, tierId: string) {
    const tier = await this.prisma.priorityTier.findUnique({ where: { id: tierId } });
    if (!tier || tier.deletedAt || tier.stationId !== stationId) throw new NotFoundException("Tier not found");
    return tier;
  }

  /** Edits apply to future live sessions; a session in progress keeps its snapshot. */
  async updateTier(userId: string, tierId: string, input: UpdateStationPriorityTierInput) {
    const { station } = await this.requireApprovedHost(userId);
    const tier = await this.ownedTier(station.id, tierId);
    if (input.priceCents !== undefined) await this.assertPriceInPlatformRange(input.priceCents);
    if (input.isActive === true && !tier.isActive) await this.assertActiveTierCapacity(station.id, tierId);
    const updated = await this.prisma.priorityTier.update({
      where: { id: tierId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
        ...(input.priceCents !== undefined ? { priceCents: input.priceCents } : {}),
        ...(input.colorSlot !== undefined ? { colorSlot: input.colorSlot } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.isUpgradeEnabled !== undefined ? { isUpgradeEnabled: input.isUpgradeEnabled } : {}),
        ...(input.trackCount !== undefined ? { trackCount: input.trackCount } : {}),
        ...((input.trackCount ?? tier.trackCount ?? 1) > 1 ? { isUpgradeEnabled: false } : {}),
        ...(input.sortOrder !== undefined ? { displayOrder: input.sortOrder } : {}),
      },
    });
    if (input.priceCents !== undefined) await this.rerankTiersByPrice(station.id);
    return this.toTier(await this.prisma.priorityTier.findUniqueOrThrow({ where: { id: updated.id } }));
  }

  /**
   * Tier rank follows price: the cheapest tier is rank 1 and each higher price
   * ranks higher. Tiers with the same price share a rank. Broadcasts already
   * on air keep their snapshot; the next go-live picks up the new ranks.
   */
  private async rerankTiersByPrice(stationId: string) {
    const tiers = await this.prisma.priorityTier.findMany({
      where: { stationId, deletedAt: null },
      select: { id: true, priceCents: true, priorityRank: true },
    });
    const prices = [...new Set(tiers.map((t) => t.priceCents))].sort((a, b) => a - b);
    const writes = tiers
      .map((t) => ({ id: t.id, rank: prices.indexOf(t.priceCents) + 1, old: t.priorityRank }))
      .filter((t) => t.rank !== t.old)
      .map((t) => this.prisma.priorityTier.update({ where: { id: t.id }, data: { priorityRank: t.rank } }));
    if (writes.length) await this.prisma.$transaction(writes);
  }

  /** Soft delete: past sessions and payments still reference the tier. */
  async deleteTier(userId: string, tierId: string) {
    const { station } = await this.requireApprovedHost(userId);
    await this.ownedTier(station.id, tierId);
    await this.prisma.priorityTier.update({
      where: { id: tierId },
      data: { deletedAt: new Date(), isActive: false },
    });
    await this.rerankTiersByPrice(station.id);
    return { success: true, message: "Tier removed. It stays on past broadcasts." };
  }

  async reorderTiers(userId: string, tierIds: string[]) {
    const { station } = await this.requireApprovedHost(userId);
    const owned = await this.prisma.priorityTier.findMany({
      where: { id: { in: tierIds }, stationId: station.id, deletedAt: null },
      select: { id: true },
    });
    if (owned.length !== tierIds.length) throw new BadRequestException("Unknown tier in reorder list");
    await this.prisma.$transaction(
      tierIds.map((id, i) =>
        this.prisma.priorityTier.update({ where: { id }, data: { displayOrder: i + 1 } }),
      ),
    );
    return this.listTiers(userId);
  }
}
