import { describe, it, expect, vi, beforeEach } from "vitest";
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { LiveSessionStatus, QueueStatus } from "@platform/types";
import { PublicService } from "../public.service";
import {
  DEFAULT_THEME_TOKENS,
  SITE_CUSTOMIZATION_ID,
  SiteCustomizationService,
} from "../site-customization.service";

const now = new Date("2026-11-07T12:00:00Z");

const customizationRow = {
  id: SITE_CUSTOMIZATION_ID,
  siteName: "TheQueue",
  primaryLogoUrl: null,
  alternateLogoUrl: null,
  faviconUrl: null,
  customCss: null,
  updatedByUserId: null,
  createdAt: now,
  updatedAt: now,
  ...DEFAULT_THEME_TOKENS,
};

const station = {
  id: "station-1",
  hostId: "host-1",
  stationName: "Night Shift",
  normalizedStationName: "night shift",
  slug: "nightshift",
  description: null,
  profileImageKey: null,
  bannerImageKey: null,
  status: "ACTIVE",
  isPublicVisible: true,
  primaryStreamingPlatform: "TWITCH",
  streamUrl: null,
  acceptedContentRules: null,
  explicitContentAllowed: true,
  maxTrackDurationSeconds: 600,
  maxQueueSize: 100,
  showCurrentTrackPublicly: true,
  showSongNamePublicly: true,
  showArtistNamePublicly: false,
  showTierPublicly: true,
  createdAt: now,
  updatedAt: now,
  host: { id: "host-1", publicHostName: "DJ Night", biography: "hi", isApproved: true },
};

describe("PublicService", () => {
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    station: { findFirst: vi.fn(), findMany: vi.fn() },
    hostProfile: { findUnique: vi.fn() },
    hostSlugHistory: { findFirst: vi.fn() },
    liveSession: { findFirst: vi.fn(), findMany: vi.fn() },
    collabMember: { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn().mockResolvedValue([]) },
    hostPayoutAccount: { findFirst: vi.fn().mockResolvedValue({ chargesEnabled: true }) },
    queueEntry: { findUnique: vi.fn(), findFirst: vi.fn() },
    battle: { findFirst: vi.fn().mockResolvedValue(null) },
    stationFollow: { count: vi.fn().mockResolvedValue(0) },
    user: { findFirst: vi.fn() },
    stationSetting: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const host = {
    toStationSummary: vi.fn((s: any, h: any, live: any) => ({
      id: s.id,
      hostName: h.publicHostName,
      isLive: Boolean(live),
    })),
  };
  const liveSessions = {
    getPublicLiveSession: vi.fn(),
    getWeeklyTop3: vi.fn(),
  };
  const customization = {
    getPublic: vi.fn(async () => ({ tokens: DEFAULT_THEME_TOKENS, defaultArtworkUrl: null as string | null })),
  };
  const overlayStorage = {
    verifyObjectExists: vi.fn(async () => true),
    createPresignedDownload: vi.fn(async () => "https://s3/art.png"),
  };
  let service: PublicService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new PublicService(
      prisma as any,
      host as any,
      liveSessions as any,
      customization as any,
      overlayStorage as any,
    );
  });

  it("rejects malformed hostnames without querying the database", async () => {
    await expect(service.getStation("../etc")).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.station.findFirst).not.toHaveBeenCalled();
  });

  it("follows an active slug redirect to the host's current station", async () => {
    prisma.station.findFirst
      .mockResolvedValueOnce(null) // by slug
      .mockResolvedValueOnce(station); // host's first station
    prisma.hostProfile.findUnique.mockResolvedValue(null);
    prisma.hostSlugHistory.findFirst.mockResolvedValue({ hostId: "host-1" });
    prisma.liveSession.findFirst.mockResolvedValue(null);

    const result = await service.getStation("OldName");

    expect(prisma.station.findFirst.mock.calls[0][0].where.slug).toBe("oldname");
    expect(result).toMatchObject({
      id: "station-1",
      hostname: "nightshift",
      hostName: "DJ Night",
      isLive: false,
      currentSession: null,
    });
  });

  it("includes the current session when the station is on air", async () => {
    prisma.station.findFirst.mockResolvedValueOnce(station);
    prisma.liveSession.findFirst.mockResolvedValue({ id: "live-1", currentQueueEntryId: null });
    liveSessions.getPublicLiveSession.mockResolvedValue({ id: "live-1" });

    const result = await service.getStation("nightshift");

    expect(liveSessions.getPublicLiveSession).toHaveBeenCalledWith("live-1");
    expect(result.isLive).toBe(true);
    expect(result.currentSession).toEqual({ id: "live-1" });
  });

  it("lists live stations first", async () => {
    prisma.station.findMany.mockResolvedValue([
      { ...station, id: "a" },
      { ...station, id: "b" },
    ]);
    prisma.liveSession.findMany.mockResolvedValue([{ id: "live-b", stationId: "b" }]);

    const result = await service.listStations();

    expect(result.map((s) => s.id)).toEqual(["b", "a"]);
  });

  it("tells the home page when each off-air host was last on and is next on", async () => {
    prisma.station.findMany.mockResolvedValue([
      {
        ...station,
        id: "a",
        scheduleSlots: [{ dayOfWeek: 1, startMinute: 20 * 60, durationMinutes: 60, timeZone: "America/Halifax" }],
      },
      { ...station, id: "b" },
    ]);
    prisma.liveSession.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ stationId: "b", endedAt: new Date("2026-12-16T03:00:00Z") }]);

    const result = await service.listStations();

    const a = result.find((s) => s.id === "a")!;
    expect(a.lastLiveAt).toBeNull();
    expect(new Date(a.nextLiveAt!).getTime()).toBeGreaterThan(Date.now() - 1000);
    expect(result.find((s) => s.id === "b")!.nextLiveAt).toBeNull();
    expect(a.nextEvent).toBeNull();
    expect(result.find((s) => s.id === "b")!.lastLiveAt).toBe("2026-12-16T03:00:00.000Z");
  });

  it("shows a host's next event, with its poster, on the home page", async () => {
    prisma.station.findMany.mockResolvedValue([
      {
        ...station,
        id: "a",
        scheduleSlots: [
          { id: "w", dayOfWeek: 1, startMinute: 0, durationMinutes: 60, timeZone: "UTC", title: null },
          {
            id: "e",
            dayOfWeek: 0,
            startMinute: 0,
            durationMinutes: 60,
            timeZone: "UTC",
            title: "Holiday special",
            oneOffDate: "2099-01-04",
            posterImageKey: "public-images/event-poster/u1/p.png",
          },
        ],
      },
    ]);
    prisma.liveSession.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    const [a] = await service.listStations();

    expect(a.nextEvent).toEqual({
      title: "Holiday special",
      startsAt: "2099-01-04T00:00:00.000Z",
      posterUrl: "/api/v1/media/image/public-images/event-poster/u1/p.png",
    });
  });

  it("rejects an invalid weekly-top3 date", async () => {
    await expect(service.getWeeklyTop3("not-a-date")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("always shows the loaded track in full, whatever the public-page settings", async () => {
    prisma.station.findFirst.mockResolvedValueOnce({ ...station, showCurrentTrackPublicly: false });
    prisma.liveSession.findFirst.mockResolvedValue({
      id: "live-1",
      currentQueueEntryId: "entry-1",
      status: LiveSessionStatus.LIVE,
    });
    prisma.queueEntry.findUnique.mockResolvedValue({
      id: "entry-1",
      liveSessionId: "live-1",
      status: QueueStatus.PLAYING,
      sortOrder: 1,
      priorityRank: 0,
      submission: {
        isPriority: false,
        submittedAt: now,
        artistIdentityId: "artist-1",
        artistIdentity: { spotifyUrl: "https://open.spotify.com/artist/x" },
        trackSnapshot: { songName: "Song", artistName: "Secret Artist", durationSeconds: 200 },
        sourceTrack: null,
        priorityTierSnapshot: null,
      },
    });

    const overlay = await service.getOverlay("nightshift");

    expect(overlay.isLive).toBe(true);
    expect(overlay.theme.accentColor).toBe(DEFAULT_THEME_TOKENS.accentColor);
    expect(overlay.nowPlaying).toMatchObject({
      songName: "Song",
      artistName: "Secret Artist",
      tierName: "Free Line",
    });
  });

  it("shows a loaded track even before the host presses play", async () => {
    prisma.station.findFirst.mockResolvedValueOnce(station);
    prisma.liveSession.findFirst.mockResolvedValue({ id: "live-1", currentQueueEntryId: "entry-2" });
    prisma.queueEntry.findUnique.mockResolvedValue({
      id: "entry-2",
      liveSessionId: "live-1",
      status: QueueStatus.NEXT,
      sortOrder: 1,
      priorityRank: 0,
      submission: {
        isPriority: false,
        submittedAt: now,
        artistIdentityId: null,
        artistIdentity: null,
        trackSnapshot: { songName: "Loaded", artistName: "Someone", durationSeconds: 100 },
        sourceTrack: null,
        priorityTierSnapshot: null,
      },
    });
    const overlay = await service.getOverlay("nightshift");
    expect(overlay.nowPlaying?.songName).toBe("Loaded");
  });

  describe("overlay artwork", () => {
    const playing = (artworkS3Key: string | null) => ({
      id: "01a26204-0000-7000-8000-000000000001",
      liveSessionId: "live-1",
      status: QueueStatus.PLAYING,
      sortOrder: 1,
      priorityRank: 0,
      submission: {
        isPriority: false,
        submittedAt: now,
        artistIdentityId: null,
        artistIdentity: null,
        trackSnapshot: { songName: "Song", artistName: "Artist", durationSeconds: 200, artworkS3Key },
        sourceTrack: { artworks: [] },
        priorityTierSnapshot: null,
      },
    });

    it("gives the playing song a stable artwork link, plus the admin default", async () => {
      prisma.station.findFirst.mockResolvedValueOnce(station);
      prisma.liveSession.findFirst.mockResolvedValue({ id: "live-1", currentQueueEntryId: playing("k").id });
      prisma.queueEntry.findUnique.mockResolvedValue(playing("tracks/art/cover.png"));
      customization.getPublic.mockResolvedValueOnce({
        tokens: DEFAULT_THEME_TOKENS,
        defaultArtworkUrl: "/api/v1/media/public/site-assets/artwork/default.png",
      });

      const overlay = await service.getOverlay("nightshift");
      expect(overlay.nowPlaying?.artworkUrl).toBe(`/api/v1/overlay/nightshift/artwork/${playing("k").id}`);
      expect(overlay.defaultArtworkUrl).toBe("/api/v1/media/public/site-assets/artwork/default.png");
    });

    it("has no artwork link when the song has none", async () => {
      prisma.station.findFirst.mockResolvedValueOnce(station);
      prisma.liveSession.findFirst.mockResolvedValue({ id: "live-1", currentQueueEntryId: playing(null).id });
      prisma.queueEntry.findUnique.mockResolvedValue(playing(null));
      const overlay = await service.getOverlay("nightshift");
      expect(overlay.nowPlaying?.artworkUrl).toBeNull();
    });

    it("only serves artwork for the song playing now or waiting in this live", async () => {
      prisma.station.findFirst.mockResolvedValue(station);
      prisma.liveSession.findFirst.mockResolvedValue({ id: "live-1", currentQueueEntryId: "another-entry" });
      prisma.queueEntry.findFirst.mockResolvedValue(null);
      expect(await service.resolveOverlayArtwork("nightshift", playing("k").id)).toBeNull();
      expect(prisma.queueEntry.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ liveSessionId: "live-1" }) }),
      );

      // A song waiting in the queue (Up next overlay)
      prisma.queueEntry.findFirst.mockResolvedValue({ id: playing("k").id });
      prisma.queueEntry.findUnique.mockResolvedValue(playing("tracks/art/cover.png"));
      expect(await service.resolveOverlayArtwork("nightshift", playing("k").id)).toBe("https://s3/art.png");

      prisma.liveSession.findFirst.mockResolvedValue({ id: "live-1", currentQueueEntryId: playing("k").id });
      prisma.queueEntry.findUnique.mockResolvedValue(playing("tracks/art/cover.png"));
      expect(await service.resolveOverlayArtwork("nightshift", playing("k").id)).toBe("https://s3/art.png");
      prisma.station.findFirst.mockReset();
    });
  });

  it("returns 404 for an unknown or hidden user", async () => {
    prisma.user.findFirst.mockResolvedValue(null);
    await expect(service.getProfile("nobody")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("builds a public profile from public tracks and identities only", async () => {
    prisma.user.findFirst.mockResolvedValue({
      id: "user-1",
      username: "Tayer",
      displayName: "Tayer",
      createdAt: now,
      profile: { biography: "bio", avatarUrl: null, country: "CA", websiteUrl: null, spotifyProfileUrl: null },
      artistIdentities: [{ id: "artist-1", artistName: "Emerald", spotifyUrl: null, biography: null }],
      tracks: [
        {
          id: "track-1",
          userId: "user-1",
          songName: "Track",
          albumName: null,
          explicitContent: false,
          bpm: null,
          musicalKey: null,
          durationSeconds: 180,
          processingState: "READY",
          isPublic: true,
          createdAt: now,
          updatedAt: now,
          artistIdentity: { id: "artist-2", artistName: "Private", isPublic: false, deletedAt: null },
          genres: [{ genre: { name: "Rock" } }, { genre: { name: "Pop" } }],
        },
      ],
    });

    const profile = await service.getProfile("TAYER");

    expect(prisma.user.findFirst.mock.calls[0][0].where.normalizedUsername).toBe("tayer");
    expect(profile.genres).toEqual(["Pop", "Rock"]);
    expect(profile.publicTracks[0].artistIdentity).toBeNull();
    expect(profile.stats).toMatchObject({ publicTracksCount: 1, artistIdentitiesCount: 1 });
  });
});

describe("SiteCustomizationService", () => {
  const prisma = {
    siteCustomization: { upsert: vi.fn(), update: vi.fn() },
    adminAuditLog: { create: vi.fn() },
    $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const storage = {
    createPresignedUpload: vi.fn(),
    createPresignedDownload: vi.fn(),
    verifyObjectExists: vi.fn(),
  };
  let service: SiteCustomizationService;

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.siteCustomization.upsert.mockResolvedValue(customizationRow);
    prisma.siteCustomization.update.mockImplementation(async ({ data }: any) => ({
      ...customizationRow,
      ...data,
    }));
    service = new SiteCustomizationService(prisma as any, storage as any);
  });

  it("returns defaults publicly without admin-only fields", async () => {
    const theme = await service.getPublic();
    expect(theme.tokens).toEqual(DEFAULT_THEME_TOKENS);
    expect(theme).not.toHaveProperty("customCss");
  });

  it("applies token colours, clears URLs and writes an audit entry", async () => {
    const result = await service.update("admin-1", {
      siteName: "  TheQueue Live  ",
      primaryLogoUrl: null,
      tokens: { primaryColor: "#123456", notAToken: "#000000" },
    });

    const data = prisma.siteCustomization.update.mock.calls[0][0].data;
    expect(data).toMatchObject({
      siteName: "TheQueue Live",
      primaryLogoUrl: null,
      primaryColor: "#123456",
      updatedByUserId: "admin-1",
    });
    expect(data).not.toHaveProperty("notAToken");
    expect(result.tokens.primaryColor).toBe("#123456");
    expect(prisma.adminAuditLog.create).toHaveBeenCalledTimes(1);
  });

  it("rejects a non-hex token colour", async () => {
    await expect(
      service.update("admin-1", { tokens: { primaryColor: "red; background:url(x)" } }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.siteCustomization.update).not.toHaveBeenCalled();
  });

  it("only issues upload URLs for supported image types", async () => {
    await expect(
      service.createAssetUploadUrl({ assetType: "logo", mimeType: "text/html" }),
    ).rejects.toBeInstanceOf(BadRequestException);

    storage.createPresignedUpload.mockResolvedValue({
      url: "https://s3/upload",
      objectKey: "site-assets/logo/2026/11/07/abc.png",
      expiresAt: now,
    });
    const result = await service.createAssetUploadUrl({ assetType: "logo", mimeType: "image/png" });
    expect(result).toEqual({
      uploadUrl: "https://s3/upload",
      assetUrl: "/api/v1/media/public/site-assets/logo/2026/11/07/abc.png",
    });
  });

  it("never serves objects outside the site-asset prefix", async () => {
    expect(await service.resolvePublicAsset("tracks/user-1/song.mp3")).toBeNull();
    expect(await service.resolvePublicAsset("site-assets/../tracks/song.mp3")).toBeNull();
    expect(storage.verifyObjectExists).not.toHaveBeenCalled();

    storage.verifyObjectExists.mockResolvedValue(true);
    storage.createPresignedDownload.mockResolvedValue("https://s3/download");
    expect(await service.resolvePublicAsset("site-assets/logo/a.png")).toBe("https://s3/download");
  });
});

describe("Station Top supporters and the site-wide Top 3", () => {
  const station = { id: "st_1", slug: "emerald", hostId: "hp_1", isPublicVisible: true, deletedAt: null, status: "ACTIVE" };
  const build = (prisma: any, liveSessions: any = {}) =>
    new PublicService(prisma, {} as any, liveSessions as any, {} as any, {} as any);

  it("never sends amounts publicly, and hides the list when the host turned it off", async () => {
    const prisma: any = {
      station: { findFirst: vi.fn().mockResolvedValue(station) },
      stationSetting: { findUnique: vi.fn().mockResolvedValue(null) },
      hostEarning: {
        findMany: vi.fn().mockResolvedValue([
          {
            grossAmountCents: 700,
            payment: {
              refundedAmountCents: 0,
              payingUserId: "u1",
              payingUser: { displayName: "Fan", deletedAt: null },
              submission: { artistIdentity: { id: "a1", artistName: "Nova", isPublic: true, deletedAt: null } },
            },
          },
        ]),
      },
      userPreference: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const svc: any = build(prisma);
    svc.resolveStation = vi.fn().mockResolvedValue(station);
    const res = await svc.getTopSupporters("emerald");
    expect(res.enabled).toBe(true);
    expect(res.items[0]).toEqual({ rank: 1, artistName: "Nova", artistIdentityId: "a1", spotifyUrl: null, prioritySongs: 1 });
    expect(JSON.stringify(res)).not.toContain("700");

    prisma.stationSetting.findUnique.mockResolvedValue({ value: "false" });
    expect(await svc.getTopSupporters("emerald")).toEqual({ enabled: false, items: [] });
  });

  it("serves the site-wide chart", async () => {
    const liveSessions = { getSiteWeeklyTop3: vi.fn().mockResolvedValue({ stationId: null, items: [] }) };
    const svc: any = build({}, liveSessions);
    await svc.getWeeklyTop3();
    expect(liveSessions.getSiteWeeklyTop3).toHaveBeenCalled();
  });
});
