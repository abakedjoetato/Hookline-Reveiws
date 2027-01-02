import { sharedLiveForStation } from "../collab/collab-core";
import { STREAM_ON_SITE_KEY } from "@platform/validation";
import { ARTWORK_FILES_SELECT, pickArtworkKey } from "../common/artwork-key";
import { BadRequestException, Inject, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { STORAGE_SERVICE, StorageService } from "../storage/storage.interface";
import { PrismaClient } from "@platform/database";
import {
  AccountStatus,
  LiveSessionStatus,
  ProcessingState,
  QueueStatus,
  StationStatus,
  StreamingPlatform,
} from "@platform/types";
import type {
  PublicQueueEntry,
  PublicStationDetail,
  PublicCollabInfo,
  PeopleSearchResult,
  PublicUserProfile,
  StationSummary,
  TrackSummary,
  WeeklyTop3Response,
  StationPlayedResponse,
  TopSupportersResponse,
  PublicSkipSale,
} from "@platform/types";
import { HostService } from "../host/host.service";
import { LiveSessionsService } from "../live-sessions/live-sessions.service";
import { SiteCustomizationService } from "./site-customization.service";
import { playedIn } from "../live-sessions/played-songs";
import { waitingCountsByStation } from "../live-sessions/queue-counts";
import { BadgesService } from "../badges/badges.service";
import { supportersShownPublicly, topSupportersForHost } from "../host/top-supporters";
import { alertsSince, alertWindowStart, upNext } from "./overlay-feeds";
import { FollowsService, toSlot } from "../follows/follows.service";
import { soonestStart } from "../follows/schedule-time";
import { publicSkipSale } from "../submissions/skip-sales";
import type { OverlayAlertsResponse, OverlayUpNextResponse } from "@platform/types";

/** Slugs and usernames are lowercase letters, digits, dashes and underscores. */
const HANDLE_PATTERN = /^[a-z0-9_-]{1,64}$/;

const ON_AIR_STATES = [LiveSessionStatus.LIVE, LiveSessionStatus.PAUSED];

/** Accounts whose public profile can be viewed. */
const VISIBLE_ACCOUNT_STATES = [
  AccountStatus.ACTIVE,
  AccountStatus.PENDING_EMAIL_VERIFICATION,
];

/** A host whose station may appear publicly: approved, not suspended/revoked, page enabled. */
const PUBLIC_HOST_WHERE = {
  isApproved: true,
  suspendedAt: null,
  revokedAt: null,
  isPublicVisible: true,
  publicPageEnabled: true,
};

/** A station that may appear publicly. Archived stations are hidden. */
const PUBLIC_STATION_WHERE = {
  deletedAt: null,
  isPublicVisible: true,
  status: { not: StationStatus.ARCHIVED },
  host: PUBLIC_HOST_WHERE,
};

/** The overlay always shows the loaded track in full (it's the host's own stream graphic). */
const OVERLAY_VISIBILITY = { showSongNamePublicly: true, showArtistNamePublicly: true, showTierPublicly: true };

export interface OverlayResponse {
  /** The live on air now, for live messages (null when off air) */
  liveSessionId?: string | null;
  stationName: string;
  hostname: string;
  isLive: boolean;
  /** artworkUrl: this song's artwork (stable while it plays), or null if it has none. */
  nowPlaying: (PublicQueueEntry & { artworkUrl: string | null }) | null;
  /** Admin-set fallback art; null = use the built-in placeholder. */
  defaultArtworkUrl: string | null;
  theme: { style: string; accentColor: string };
}

/**
 * Unauthenticated read endpoints: the station directory, station pages
 * (/[hostname]), stream overlays and public user profiles.
 */
@Injectable()
export class PublicService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly host: HostService,
    private readonly liveSessions: LiveSessionsService,
    private readonly customization: SiteCustomizationService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    @Optional() private readonly badges?: BadgesService,
    @Optional() private readonly follows?: FollowsService,
  ) {}

  private normalizeHandle(raw: string, what: string): string {
    const handle = (raw ?? "").trim().toLowerCase();
    if (!HANDLE_PATTERN.test(handle)) throw new NotFoundException(`${what} not found`);
    return handle;
  }

  /**
   * The live a station's page, overlays and submit window use: its own, or,
   * for a guest in a collab, the shared live of the host who started it.
   */
  private async onAirSession(stationId: string): Promise<{ id: string; currentQueueEntryId: string | null } | null> {
    const own = await this.prisma.liveSession.findFirst({
      where: { stationId, status: { in: ON_AIR_STATES } },
      orderBy: { startedAt: "desc" },
      select: { id: true, currentQueueEntryId: true },
    });
    if (own) return own;
    const shared = await sharedLiveForStation(this.prisma, stationId);
    return shared ? { id: shared.id, currentQueueEntryId: shared.currentQueueEntryId } : null;
  }

  /** The hosts sharing a live, for the banner on a collab guest's station page */
  private async collabInfo(stationId: string): Promise<PublicCollabInfo | null> {
    const shared = await sharedLiveForStation(this.prisma, stationId);
    if (!shared) return null;
    const members = await this.prisma.collabMember.findMany({
      where: { collabId: shared.collabId, status: "ACCEPTED" },
      orderBy: [{ isLead: "desc" }, { sharePercent: "desc" }],
      select: { stationId: true },
    });
    const stations = await this.prisma.station.findMany({
      where: { id: { in: members.map((m) => m.stationId) } },
      select: { id: true, stationName: true, slug: true, host: { select: { publicHostName: true } } },
    });
    const byId = new Map(stations.map((s) => [s.id, s]));
    const lead = byId.get(shared.leadStationId);
    return {
      leadStationName: lead?.stationName ?? "",
      leadSlug: lead?.slug ?? "",
      hosts: members
        .map((m) => byId.get(m.stationId))
        .filter((s): s is NonNullable<typeof s> => Boolean(s))
        .map((s) => ({ stationName: s.stationName, slug: s.slug, hostName: s.host.publicHostName || s.stationName })),
    };
  }

  /**
   * Finds a public station by its slug. Falls back to the host's page slug,
   * then to a still-active redirect from a host's previous slug.
   */
  private async resolveStation(hostname: string) {
    const slug = this.normalizeHandle(hostname, "Station");
    const include = { host: true } as const;

    const bySlug = await this.prisma.station.findFirst({
      where: { slug, ...PUBLIC_STATION_WHERE },
      include,
    });
    if (bySlug) return bySlug;

    const firstStationOf = (hostId: string) =>
      this.prisma.station.findFirst({
        where: { hostId, ...PUBLIC_STATION_WHERE },
        orderBy: { createdAt: "asc" },
        include,
      });

    const host = await this.prisma.hostProfile.findUnique({
      where: { normalizedHostSlug: slug },
      select: { id: true },
    });
    if (host) {
      const station = await firstStationOf(host.id);
      if (station) return station;
    }

    const redirect = await this.prisma.hostSlugHistory.findFirst({
      where: {
        previousNormalizedSlug: slug,
        redirectEnabled: true,
        OR: [{ redirectExpiresAt: null }, { redirectExpiresAt: { gt: new Date() } }],
      },
      orderBy: { changedAt: "desc" },
      select: { hostId: true },
    });
    if (redirect) {
      const station = await firstStationOf(redirect.hostId);
      if (station) return station;
    }

    throw new NotFoundException("Station not found");
  }

  // ==========================================================================
  // Stations
  // ==========================================================================

  async listStations(): Promise<StationSummary[]> {
    const stations = await this.prisma.station.findMany({
      where: PUBLIC_STATION_WHERE,
      include: { host: true, scheduleSlots: true },
      orderBy: { createdAt: "asc" },
    });
    if (stations.length === 0) return [];

    const live = await this.prisma.liveSession.findMany({
      where: { stationId: { in: stations.map((s) => s.id) }, status: { in: ON_AIR_STATES } },
      orderBy: { startedAt: "desc" },
      select: { id: true, stationId: true },
    });
    const liveByStation = new Map<string, { id: string }>();
    for (const session of live) {
      if (!liveByStation.has(session.stationId)) liveByStation.set(session.stationId, session);
    }

    const waiting = await waitingCountsByStation(this.prisma, stations.map((s) => s.id));
    const trust = (await this.badges?.trustForHosts(stations.map((s) => s.hostId))) ?? new Map();

    // When each host was last on, for the home page's off-air view
    const ended = await this.prisma.liveSession.findMany({
      where: { stationId: { in: stations.map((s) => s.id) }, endedAt: { not: null } },
      orderBy: { endedAt: "desc" },
      distinct: ["stationId"],
      select: { stationId: true, endedAt: true },
    });
    const lastLive = new Map<string, Date>();
    for (const e of ended ?? []) if (e.endedAt) lastLive.set(e.stationId, e.endedAt);
    const now = new Date();

    // Live first, and Trusted hosts first within each group
    return stations
      .map((s) => ({
        ...this.host.toStationSummary(s, s.host, liveByStation.get(s.id) ?? null),
        queueCount: waiting.get(s.id) ?? 0,
        trusted: Boolean(trust.get(s.hostId)?.trusted),
        rating: trust.get(s.hostId)?.rating ?? { average: null, count: 0 },
        nextLiveAt: soonestStart(s.scheduleSlots ?? [], now)?.toISOString() ?? null,
        lastLiveAt: lastLive.get(s.id)?.toISOString() ?? null,
        nextEvent: nextEvent(s.scheduleSlots ?? [], now),
      }))
      .sort(
        (a, b) =>
          Number(Boolean(b.isLive)) - Number(Boolean(a.isLive)) ||
          Number(Boolean(b.trusted)) - Number(Boolean(a.trusted)),
      );
  }

  /** The host streams on TheQueue instead of TikTok/Twitch (their station setting) */
  private async streamsOnSite(stationId: string): Promise<boolean> {
    try {
      const row = await this.prisma.stationSetting.findUnique({
        where: { stationId_key: { stationId, key: STREAM_ON_SITE_KEY } },
      });
      return row?.value === "true";
    } catch {
      return false;
    }
  }

  async getStation(hostname: string): Promise<PublicStationDetail> {
    const station = await this.resolveStation(hostname);
    const live = await this.onAirSession(station.id);
    const currentSession = live ? await this.liveSessions.getPublicLiveSession(live.id) : null;
    // Tips go straight to the host's Stripe account, so they need one that can take charges
    const payout = await this.prisma.hostPayoutAccount.findFirst({
      where: { hostId: station.hostId, isPrimary: true, provider: "STRIPE" },
      select: { chargesEnabled: true },
    });

    return {
      id: station.id,
      stationName: station.stationName,
      hostname: station.slug,
      slug: station.slug,
      discordUrl: station.discordUrl ?? null,
      description: station.description,
      profileImageKey: station.profileImageKey,
      bannerImageKey: station.bannerImageKey,
      primaryStreamingPlatform: station.primaryStreamingPlatform as StreamingPlatform,
      streamUrl: station.streamUrl,
      streamsOnSite: await this.streamsOnSite(station.id),
      acceptedContentRules: station.acceptedContentRules,
      explicitContentAllowed: station.explicitContentAllowed,
      maxTrackDurationSeconds: station.maxTrackDurationSeconds,
      maxQueueSize: station.maxQueueSize,
      hostName: station.host.publicHostName,
      hostBio: station.host.biography,
      isLive: Boolean(currentSession),
      currentSession,
      publicQueueVisibilityMode: station.publicQueueVisibilityMode,
      tipsEnabled: Boolean(payout?.chargesEnabled),
      ...(await this.hostStanding(station.hostId)),
      queueCount: (await waitingCountsByStation(this.prisma, [station.id])).get(station.id) ?? 0,
      schedule: (await this.follows?.schedule(station.id)) ?? [],
      followerCount: await this.prisma.stationFollow.count({ where: { stationId: station.id } }),
      skipSale: await publicSkipSale(this.prisma, station.id),
      collab: currentSession ? await this.collabInfo(station.id) : null,
    };
  }

  /** The weekly Top 3 is site-wide: most-played songs across every host this week. */
  async getWeeklyTop3(date?: string): Promise<WeeklyTop3Response> {
    let reference: Date | undefined;
    if (date) {
      reference = new Date(date);
      if (Number.isNaN(reference.getTime())) {
        throw new BadRequestException("date must be an ISO date such as 2026-11-07");
      }
    }
    return this.liveSessions.getSiteWeeklyTop3(reference);
  }

  /** The skip sale running on the station right now, if any. */
  async getSkipSale(hostname: string): Promise<PublicSkipSale | null> {
    const station = await this.resolveStation(hostname);
    return publicSkipSale(this.prisma, station.id);
  }

  /** Songs played in the live that's on now (a collab's shared live too), or else in the station's last one. */
  async getPlayed(hostname: string): Promise<StationPlayedResponse> {
    const station = await this.resolveStation(hostname);
    const onAir = await this.onAirSession(station.id);
    const last =
      onAir ??
      (await this.prisma.liveSession.findFirst({
        where: { stationId: station.id, endedAt: { not: null } },
        orderBy: { endedAt: "desc" },
        select: { id: true },
      }));
    return playedIn(this.prisma, last?.id ?? null, Boolean(onAir));
  }

  /** The station's Top supporters (names only), unless the host hid the list. */
  async getTopSupporters(hostname: string): Promise<TopSupportersResponse> {
    const station = await this.resolveStation(hostname);
    if (!(await supportersShownPublicly(this.prisma, station.id))) return { enabled: false, items: [] };
    const items = await topSupportersForHost(this.prisma, station.hostId);
    // Never expose what anyone paid
    return { enabled: true, items: items.map(({ totalPaidCents: _paid, ...rest }) => rest) };
  }

  // ==========================================================================
  // Stream overlay (polled every few seconds by OBS browser sources)
  // ==========================================================================

  async getOverlay(hostname: string): Promise<OverlayResponse> {
    const station = await this.resolveStation(hostname);
    const [live, theme] = await Promise.all([
      this.onAirSession(station.id),
      this.customization.getPublic(),
    ]);

    // The overlay is the host's own stream graphic, so it always shows the
    // track loaded in their player (playing or paused) with its real title and
    // artist. The station page's "show publicly" settings don't apply here.
    let nowPlaying: OverlayResponse["nowPlaying"] = null;
    if (live?.currentQueueEntryId) {
      const entry = await this.currentEntry(live.currentQueueEntryId, OVERLAY_VISIBILITY, true);
      if (entry) {
        const key = await this.artworkKeyFor(entry.id);
        nowPlaying = {
          ...entry,
          // Same URL for the whole song, so OBS doesn't reload the image every poll
          artworkUrl: key ? `/api/v1/overlay/${station.slug}/artwork/${entry.id}` : null,
        };
      }
    }

    return {
      stationName: station.stationName,
      hostname: station.slug,
      isLive: Boolean(live),
      liveSessionId: live?.id ?? null,
      nowPlaying,
      defaultArtworkUrl: theme.defaultArtworkUrl ?? null,
      theme: { style: "modern", accentColor: theme.tokens.accentColor },
    };
  }

  /** Tips and priority purchases since the overlay last asked (alerts overlay) */
  async getOverlayAlerts(hostname: string, since?: string): Promise<OverlayAlertsResponse> {
    const station = await this.resolveStation(hostname);
    const now = new Date();
    const from = alertWindowStart(since, now);
    const [alerts, live] = await Promise.all([
      from < now ? alertsSince(this.prisma, station, from, now) : Promise.resolve([]),
      this.onAirSession(station.id),
    ]);
    return { now: now.toISOString(), alerts, liveSessionId: live?.id ?? null };
  }

  /** The next few songs after the loaded one (Up next overlay) */
  async getOverlayUpNext(hostname: string, count = 3): Promise<OverlayUpNextResponse> {
    const station = await this.resolveStation(hostname);
    const live = await this.onAirSession(station.id);
    const feed = live
      ? await upNext(this.prisma, live.id, live.currentQueueEntryId ?? null, count)
      : { items: [], waiting: 0 };
    const theme = await this.customization.getPublic().catch(() => null);
    return {
      stationName: station.stationName,
      isLive: Boolean(live),
      liveSessionId: live?.id ?? null,
      ...feed,
      items: feed.items.map((it) => ({ ...it, artworkUrl: `/api/v1/overlay/${station.slug}/artwork/${it.id}` })),
      defaultArtworkUrl: theme?.defaultArtworkUrl ?? null,
    };
  }

  /** Storage key of a queue entry's artwork: the submitted snapshot, else the track's latest. */
  private async artworkKeyFor(entryId: string): Promise<string | null> {
    const entry = await this.prisma.queueEntry.findUnique({
      where: { id: entryId },
      select: {
        submission: {
          select: {
            trackSnapshot: { select: { artworkS3Key: true } },
            sourceTrack: {
              select: {
                artworks: {
                  orderBy: { createdAt: "desc" },
                  take: 5,
                  select: ARTWORK_FILES_SELECT,
                },
              },
            },
          },
        },
      },
    });
    // The web copy of the artwork sent with the song once it's made, else the track's latest
    return pickArtworkKey(entry?.submission?.trackSnapshot?.artworkS3Key, entry?.submission?.sourceTrack?.artworks ?? []);
  }

  /**
   * Short-lived link to the artwork of the track loaded on this station right
   * now. Only that track's art is served, so other private artwork isn't exposed.
   */
  async resolveOverlayArtwork(hostname: string, entryId: string): Promise<string | null> {
    const key = await this.overlayArtworkKey(hostname, entryId);
    if (!key || !(await this.storage.verifyObjectExists(key))) return null;
    return this.storage.createPresignedDownload(key, 60 * 60);
  }

  /** The stored artwork for a song the overlay may show (playing, waiting in this live, or in one of its battles) */
  async overlayArtworkKey(hostname: string, entryId: string): Promise<string | null> {
    const station = await this.resolveStation(hostname);
    const live = await this.onAirSession(station.id);
    if (!live) return null;
    if (live.currentQueueEntryId !== entryId) {
      // Songs waiting in this live (Up next overlay) may show their artwork too
      const waiting = await this.prisma.queueEntry.findFirst({
        where: { id: entryId, liveSessionId: live.id, status: { in: [QueueStatus.NEXT, QueueStatus.QUEUED] } },
        select: { id: true },
      });
      if (!waiting) {
        // Songs in one of this live's Song Wars battles show theirs on the battle card
        const inBattle = await this.prisma.battle.findFirst({
          where: { liveSessionId: live.id, OR: [{ sideAEntryId: entryId }, { sideBEntryId: entryId }] },
          select: { id: true },
        });
        if (!inBattle) return null;
      }
    }
    return this.artworkKeyFor(entryId);
  }

  /** The storage service, for sending artwork to the browser directly */
  get store(): StorageService {
    return this.storage;
  }

  /**
   * The loaded entry, masked by the given visibility settings. `anyLoaded`
   * accepts whatever is loaded in the host's player, not only PLAYING.
   */
  private async currentEntry(
    entryId: string,
    station: {
      showSongNamePublicly: boolean;
      showArtistNamePublicly: boolean;
      showTierPublicly: boolean;
    },
    anyLoaded = false,
  ): Promise<PublicQueueEntry | null> {
    const entry = await this.prisma.queueEntry.findUnique({
      where: { id: entryId },
      include: {
        submission: {
          include: {
            sourceTrack: { include: { artistIdentity: true } },
            trackSnapshot: true,
            priorityTierSnapshot: true,
            artistIdentity: true,
          },
        },
      },
    });
    const loaded: string[] = [QueueStatus.PLAYING, QueueStatus.NEXT, QueueStatus.QUEUED];
    if (!entry || (anyLoaded ? !loaded.includes(entry.status) : entry.status !== QueueStatus.PLAYING)) return null;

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
      tierName: station.showTierPublicly
        ? tier?.name || (sub.isPriority ? "Priority" : "Free Line")
        : null,
      colorSlot: tier?.colorSlot || "FREE_LINE",
      songName: station.showSongNamePublicly
        ? snap?.songName || track?.songName || "Untitled Track"
        : "Hidden",
      artistName: station.showArtistNamePublicly
        ? snap?.artistName || track?.artistIdentity?.artistName || "Unknown Artist"
        : "Hidden",
      durationSeconds: snap?.durationSeconds ?? track?.durationSeconds ?? 0,
      submittedAt: sub.submittedAt,
      spotifyUrl: station.showArtistNamePublicly ? sub.artistIdentity?.spotifyUrl ?? null : null,
      artistIdentityId: sub.artistIdentityId,
    };
  }

  // ==========================================================================
  // Public user profiles
  // ==========================================================================

  /** Trusted, rating and badges for a host's public pages */
  private async hostStanding(hostProfileId: string) {
    if (!this.badges) return {};
    const trust = await this.badges.trustForHost(hostProfileId);
    const host = await this.prisma.hostProfile.findUnique({ where: { id: hostProfileId }, select: { userId: true } });
    return {
      trusted: trust.trusted,
      rating: trust.rating,
      hostBadges: await this.badges.hostBadgesFull(trust, host?.userId ?? null),
    };
  }

  /**
   * Top-bar people search: matches username, display name or a public artist
   * name. Exact and starts-with matches come first, then live hosts.
   */
  async searchPeople(rawQuery: string): Promise<PeopleSearchResult[]> {
    const q = (rawQuery ?? "").trim().replace(/^@/, "").slice(0, 50);
    if (q.length < 1) return [];
    const contains = { contains: q, mode: "insensitive" as const };
    const users = await this.prisma.user.findMany({
      where: {
        deletedAt: null,
        accountStatus: { in: VISIBLE_ACCOUNT_STATES },
        OR: [
          { username: contains },
          { displayName: contains },
          { artistIdentities: { some: { artistName: contains, isPublic: true, deletedAt: null } } },
        ],
      },
      take: 25,
      orderBy: { username: "asc" },
      select: {
        username: true,
        displayName: true,
        profile: { select: { avatarUrl: true } },
        artistIdentities: {
          where: { artistName: contains, isPublic: true, deletedAt: null },
          select: { artistName: true },
          take: 2,
        },
        hostProfile: {
          select: {
            isApproved: true,
            stations: {
              where: { deletedAt: null, isPublicVisible: true },
              select: { id: true, stationName: true, slug: true },
              take: 1,
            },
          },
        },
      },
    });
    const lower = q.toLowerCase();
    const results = await Promise.all(
      users.map(async (u) => {
        const station = u.hostProfile?.isApproved ? u.hostProfile.stations[0] : undefined;
        const isLive = station ? Boolean(await this.onAirSession(station.id)) : false;
        const names = [u.username, u.displayName, ...u.artistIdentities.map((a) => a.artistName)].map((n) => n.toLowerCase());
        const rank = names.some((n) => n === lower) ? 0 : names.some((n) => n.startsWith(lower)) ? 1 : 2;
        return {
          rank,
          isLive,
          result: {
            username: u.username,
            displayName: u.displayName,
            avatarUrl: u.profile?.avatarUrl ?? null,
            artistNames: u.artistIdentities.map((a) => a.artistName),
            host: station ? { stationName: station.stationName, stationSlug: station.slug, isLive } : null,
          } satisfies PeopleSearchResult,
        };
      }),
    );
    return results
      .sort((a, b) => a.rank - b.rank || Number(b.isLive) - Number(a.isLive))
      .slice(0, 8)
      .map((r) => r.result);
  }

  async getProfile(username: string): Promise<PublicUserProfile> {
    const normalizedUsername = this.normalizeHandle(username, "User");
    const user = await this.prisma.user.findFirst({
      where: {
        normalizedUsername,
        deletedAt: null,
        accountStatus: { in: VISIBLE_ACCOUNT_STATES },
      },
      include: {
        profile: true,
        artistIdentities: {
          where: { isPublic: true, deletedAt: null },
          orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        },
        tracks: {
          where: {
            isPublic: true,
            isArchived: false,
            deletedAt: null,
            processingState: ProcessingState.READY,
          },
          orderBy: { createdAt: "desc" },
          include: {
            artistIdentity: true,
            genres: { include: { genre: true } },
          },
        },
      },
    });
    if (!user) throw new NotFoundException("User not found");

    const publicTracks: TrackSummary[] = user.tracks.map((t) => {
      const identity =
        t.artistIdentity && t.artistIdentity.isPublic && !t.artistIdentity.deletedAt
          ? t.artistIdentity
          : null;
      return {
        id: t.id,
        userId: t.userId,
        artistIdentityId: identity?.id ?? null,
        songName: t.songName,
        albumName: t.albumName,
        explicitContent: t.explicitContent,
        bpm: t.bpm,
        musicalKey: t.musicalKey,
        durationSeconds: t.durationSeconds,
        processingState: t.processingState as ProcessingState,
        isPublic: t.isPublic,
        artistIdentity: identity
          ? { id: identity.id, artistName: identity.artistName, spotifyUrl: identity.spotifyUrl }
          : null,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
      };
    });

    const genres = Array.from(
      new Set(user.tracks.flatMap((t) => t.genres.map((g) => g.genre.name))),
    ).sort((a, b) => a.localeCompare(b));

    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      bio: user.profile?.biography ?? null,
      avatarUrl: user.profile?.avatarUrl ?? null,
      bannerUrl: null,
      country: user.profile?.country ?? null,
      websiteUrl: user.profile?.websiteUrl ?? null,
      spotifyProfileUrl: user.profile?.spotifyProfileUrl ?? null,
      genres,
      artistIdentities: user.artistIdentities.map((a) => ({
        id: a.id,
        artistName: a.artistName,
        spotifyUrl: a.spotifyUrl,
        biography: a.biography,
      })),
      publicTracks,
      badges: this.badges ? await this.badges.artistBadges(user.id) : [],
      host: await this.profileHost(user.id),
      stats: {
        publicTracksCount: publicTracks.length,
        artistIdentitiesCount: user.artistIdentities.length,
        joinedDate: user.createdAt.toISOString(),
      },
    };
  }

  /** The host section of a profile: their station, Trusted, rating and host badges */
  private async profileHost(userId: string): Promise<PublicUserProfile["host"]> {
    if (!this.badges) return null;
    const host = await this.prisma.hostProfile.findUnique({
      where: { userId },
      select: {
        id: true,
        isApproved: true,
        stations: { where: { deletedAt: null, isPublicVisible: true }, select: { stationName: true, slug: true }, take: 1 },
      },
    });
    const station = host?.stations[0];
    if (!host || !host.isApproved || !station) return null;
    const trust = await this.badges.trustForHost(host.id);
    return {
      stationName: station.stationName,
      stationSlug: station.slug,
      trusted: trust.trusted,
      rating: trust.rating,
      badges: await this.badges.hostBadgesFull(trust, userId),
    };
  }
}

/** A host's soonest event (one-off show), for listings */
function nextEvent(
  slots: Parameters<typeof toSlot>[0][],
  now: Date,
): { title: string | null; startsAt: string; posterUrl: string | null } | null {
  const events = slots
    .filter((s) => s.oneOffDate)
    .map((s) => toSlot(s, now))
    .filter((s): s is NonNullable<typeof s> => s !== null)
    .sort((a, b) => a.nextStartsAt.localeCompare(b.nextStartsAt));
  const e = events[0];
  return e ? { title: e.title, startsAt: e.nextStartsAt, posterUrl: e.posterUrl ?? null } : null;
}
