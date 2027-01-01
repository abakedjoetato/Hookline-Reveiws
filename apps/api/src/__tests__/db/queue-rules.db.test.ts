/**
 * Real-database test of the host's queue rules: free-line turns and no repeat artist.
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { LiveSessionsService } from "../../live-sessions/live-sessions.service";
import { QueueOrderingService } from "../../live-sessions/queue-ordering/queue-ordering.service";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

run("Queue rules (real Postgres)", () => {
  let prisma: PrismaClient;

  /** Each song has been in the player past the minute that counts it as played */
  const playedAMinute = () =>
    prisma.queueEntry.updateMany({
      where: { liveSessionId: ids.session, status: "PLAYING" },
      data: { loadedIntoPlayerAt: new Date(Date.now() - 120_000) },
    });
  let live: LiveSessionsService;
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

  async function submit(userId: string, songName: string, order: number, paid = false) {
    const entryId = generateUuidV7();
    await prisma.submission.create({
      data: {
        id: generateUuidV7(),
        submittingUserId: userId,
        sourceTrackId: ids.track,
        liveSessionId: ids.session,
        isPriority: paid,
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
          create: { id: entryId, liveSessionId: ids.session, status: "QUEUED", priorityRank: paid ? 10 : 0, sortOrder: order },
        },
      },
    });
    entries[songName] = entryId;
  }

  const revision = async () =>
    (await prisma.liveSession.findUniqueOrThrow({ where: { id: ids.session } })).queueRevision;

  const playing = async () => {
    const s = await prisma.liveSession.findUniqueOrThrow({ where: { id: ids.session } });
    const e = await prisma.queueEntry.findUniqueOrThrow({ where: { id: s.currentQueueEntryId! }, include: { submission: { include: { trackSnapshot: true } } } });
    return e.submission.trackSnapshot!.songName;
  };
  const rule = (key: string, value: string) =>
    prisma.stationSetting.upsert({
      where: { stationId_key: { stationId: ids.station, key } },
      create: { id: generateUuidV7(), stationId: ids.station, key, value },
      update: { value },
    });

  beforeAll(async () => {
    prisma = new PrismaClient({ connectionString: url });
    live = new LiveSessionsService(prisma, new QueueOrderingService(), { emit: () => undefined, queueChanged: () => undefined } as any);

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
    // Paid: A1, A2 (artist), Q1 (quiet). Free: F1 (quiet)
    await submit(ids.artist, "A1", 1, true);
    await submit(ids.artist, "A2", 2, true);
    await submit(ids.quietArtist, "Q1", 3, true);
    await submit(ids.quietArtist, "F1", 4, false);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("skips past the artist who just played, within the same tier", async () => {
    await rule("rules.noSameArtistTwice", "true");
    await playedAMinute();
    await live.playNext(ids.hostUser, ids.session, await revision());
    expect(await playing()).toBe("A1");
    // A2 is next in order, but it's the same artist: Q1 (same paid tier) goes first
    const q = await live.getHostQueue(ids.hostUser, ids.session);
    expect(q.ruleNext).toEqual({ entryId: entries.Q1, reason: "no-repeat-artist" });
    await playedAMinute();
    await live.playNext(ids.hostUser, ids.session, await revision());
    expect(await playing()).toBe("Q1");
  });

  it("gives the free line a turn after a run of paid songs", async () => {
    await rule("rules.noSameArtistTwice", "false");
    await rule("rules.freeTurnEvery", "2");
    // A1 and Q1 were paid, in a row: the free-line song plays before A2
    await playedAMinute();
    await live.playNext(ids.hostUser, ids.session, await revision());
    expect(await playing()).toBe("F1");
    await playedAMinute();
    await live.playNext(ids.hostUser, ids.session, await revision());
    expect(await playing()).toBe("A2");
  });

  it("goes back to plain queue order when the rules are off", async () => {
    await submit(ids.quietArtist, "F2", 5, false);
    await submit(ids.artist, "A3", 6, true);
    await rule("rules.freeTurnEvery", "");
    const q = await live.getHostQueue(ids.hostUser, ids.session);
    expect(q.ruleNext).toBeNull();
    await playedAMinute();
    await live.playNext(ids.hostUser, ids.session, await revision());
    expect(await playing()).toBe("A3");
  });
});
