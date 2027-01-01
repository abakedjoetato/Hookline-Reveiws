/**
 * Real-database test of artists' song alerts in the bell: up next, playing,
 * played and skipped, the host's station switch and each artist's own switch.
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { LiveSessionsService } from "../../live-sessions/live-sessions.service";
import { SongAlertsService } from "../../live-sessions/song-alerts.service";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

run("Song alerts (real Postgres)", () => {
  let prisma: PrismaClient;

  /** Each song has been in the player past the minute that counts it as played */
  const playedAMinute = () =>
    prisma.queueEntry.updateMany({
      where: { liveSessionId: ids.session, status: "PLAYING" },
      data: { loadedIntoPlayerAt: new Date(Date.now() - 120_000) },
    });
  let live: LiveSessionsService;
  let alerts: SongAlertsService;
  const ids = {
    hostUser: generateUuidV7(),
    hostProfile: generateUuidV7(),
    station: generateUuidV7(),
    session: generateUuidV7(),
    artist: generateUuidV7(),
    quietArtist: generateUuidV7(),
    track: generateUuidV7(),
  };
  const entries: Record<string, string> = {};

  const user = (id: string, name: string) => ({
    id,
    email: `${name}-${id}@test.local`,
    normalizedEmail: `${name}-${id}@test.local`,
    username: `${name}-${id.slice(-8)}`,
    normalizedUsername: `${name}-${id.slice(-8)}`,
    displayName: name,
    passwordHash: "x",
    accountStatus: "ACTIVE" as const,
  });

  async function submit(userId: string, songName: string, order: number) {
    const entryId = generateUuidV7();
    await prisma.submission.create({
      data: {
        id: generateUuidV7(),
        submittingUserId: userId,
        sourceTrackId: ids.track,
        liveSessionId: ids.session,
        isPriority: false,
        currentQueueStatus: "QUEUED",
        trackSnapshot: {
          create: {
            id: generateUuidV7(),
            artistName: "Artist",
            songName,
            explicitContent: false,
            sourceType: "YOUTUBE",
            playbackCapability: "EXTERNAL_ONLY",
            durationSeconds: 180,
          },
        },
        queueEntry: {
          create: { id: entryId, liveSessionId: ids.session, status: "QUEUED", priorityRank: 0, sortOrder: order },
        },
      },
    });
    entries[songName] = entryId;
  }

  const revision = async () =>
    (await prisma.liveSession.findUniqueOrThrow({ where: { id: ids.session } })).queueRevision;

  const bell = async (userId: string) =>
    (
      await prisma.userNotification.findMany({ where: { userId }, orderBy: { createdAt: "asc" } })
    ).map((n) => `${n.kind}:${n.body}`);

  beforeAll(async () => {
    prisma = new PrismaClient({ connectionString: url });
    live = new LiveSessionsService(prisma, {} as any, { emit: () => undefined, queueChanged: () => undefined } as any);
    alerts = new SongAlertsService(prisma);

    await prisma.user.create({ data: user(ids.hostUser, "host") });
    await prisma.user.create({ data: user(ids.artist, "artist") });
    await prisma.user.create({ data: user(ids.quietArtist, "quiet") });
    await prisma.userPreference.create({
      data: { id: generateUuidV7(), userId: ids.quietArtist, key: "songAlerts", value: "false" },
    });
    await prisma.hostProfile.create({
      data: {
        id: ids.hostProfile,
        userId: ids.hostUser,
        publicHostName: "Alert Host",
        normalizedHostName: "alert host",
        country: "CA",
        hostSlug: `host-${ids.hostProfile.slice(-8)}`,
        normalizedHostSlug: `host-${ids.hostProfile.slice(-8)}`,
      },
    });
    await prisma.station.create({
      data: {
        id: ids.station,
        hostId: ids.hostProfile,
        stationName: "Alert Station",
        normalizedStationName: "alert station",
        slug: `station-${ids.station.slice(-8)}`,
      },
    });
    await prisma.liveSession.create({
      data: {
        id: ids.session,
        stationId: ids.station,
        hostId: ids.hostUser,
        status: "LIVE",
        liveTitle: "Alerts night",
        startedAt: new Date(),
        primaryStreamingPlatform: "TIKTOK",
        savedProfileUrlSnapshot: "https://tiktok.com/@host",
      },
    });
    await prisma.track.create({
      data: {
        id: ids.track,
        userId: ids.artist,
        songName: "Track",
        normalizedSongName: "track",
        sourceType: "YOUTUBE",
        playbackCapability: "EXTERNAL_ONLY",
        processingState: "READY",
        durationSeconds: 180,
      },
    });
    await submit(ids.artist, "First", 1);
    await submit(ids.artist, "Second", 2);
    await submit(ids.quietArtist, "Quiet", 3);
    await submit(ids.artist, "Fourth", 4);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("tells the artist their song is playing, and the next artist they're up next", async () => {
    await playedAMinute();
    await live.playNext(ids.hostUser, ids.session, await revision());
    expect(await alerts.afterChange(ids.session, null)).toBe(2);
    expect(await bell(ids.artist)).toEqual([
      "SONG_PLAYING:“First” is on now.",
      "SONG_UP_NEXT:“Second” plays after the current song.",
    ]);
  });

  it("sends each alert once, however often it runs", async () => {
    expect(await alerts.afterChange(ids.session)).toBe(0);
    expect(await bell(ids.artist)).toHaveLength(2);
  });

  it("says played when the host moves on, and skips artists who turned alerts off", async () => {
    const before = await live.currentEntryId(ids.session);
    await playedAMinute();
    await live.playNext(ids.hostUser, ids.session, await revision());
    await alerts.afterChange(ids.session, before);
    const mine = await bell(ids.artist);
    expect(mine).toContain("SONG_PLAYED:“First” finished playing.");
    expect(mine).toContain("SONG_PLAYING:“Second” is on now.");
    // "Quiet" is up next, but its artist turned song alerts off
    expect(await bell(ids.quietArtist)).toEqual([]);
  });

  it("says skipped when the host skips a song", async () => {
    await live.skipQueueEntry(ids.hostUser, ids.session, entries.Second!, await revision());
    await alerts.afterChange(ids.session, entries.Second);
    expect(await bell(ids.artist)).toContain("SONG_SKIPPED:“Second” was skipped this time.");
  });

  it("sends nothing once the host turns song alerts off for the station", async () => {
    await prisma.stationSetting.create({
      data: { id: generateUuidV7(), stationId: ids.station, key: "songAlerts.enabled", value: "false" },
    });
    await playedAMinute();
    await live.loadQueueEntry(ids.hostUser, ids.session, entries.Fourth!, await revision());
    expect(await alerts.afterChange(ids.session)).toBe(0);
    expect(await bell(ids.artist)).not.toContain("SONG_PLAYING:“Fourth” is on now.");
  });
});
