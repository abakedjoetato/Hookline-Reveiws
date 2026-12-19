/**
 * Real-database test of the live activity feed and the moderators' action log.
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { LiveSessionsService } from "../../live-sessions/live-sessions.service";
import { liveActivity } from "../../live-sessions/live-activity";
import { QueueOrderingService } from "../../live-sessions/queue-ordering/queue-ordering.service";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

run("Live activity (real Postgres)", () => {
  let prisma: PrismaClient;
  let live: LiveSessionsService;
  const ids = {
    hostUser: generateUuidV7(),
    hostProfile: generateUuidV7(),
    station: generateUuidV7(),
    session: generateUuidV7(),
    artist: generateUuidV7(),
    quietArtist: generateUuidV7(),
    mod: generateUuidV7(),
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
    live = new LiveSessionsService(prisma, new QueueOrderingService(), { emit: () => undefined, queueChanged: () => undefined } as any);

    await prisma.user.create({ data: user(ids.hostUser, "host") });
    await prisma.user.create({ data: user(ids.artist, "artist") });
    await prisma.user.create({ data: user(ids.quietArtist, "quiet") });
    await prisma.user.create({ data: user(ids.mod, "mod") });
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
    await prisma.stationModerator.create({ data: { id: generateUuidV7(), stationId: ids.station, userId: ids.mod } });
    await submit(ids.artist, "First", 1);
    await submit(ids.artist, "Second", 2);
    await submit(ids.quietArtist, "Quiet", 3);
    await submit(ids.artist, "Fourth", 4);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("lists what happened, newest first, with who did it", async () => {
    await live.playNext(ids.hostUser, ids.session, await revision());
    await live.skipQueueEntry(ids.hostUser, ids.session, entries.First!, await revision());
    // A moderator's step is logged as theirs, not the host's
    await live.removeQueueEntry(ids.hostUser, ids.session, entries.Quiet!, undefined, ids.mod);
    await live.moveToNext(ids.hostUser, ids.session, entries.Fourth!, await revision(), ids.mod);

    const feed = await live.getActivity(ids.hostUser, ids.session);
    expect(feed.items.map((i) => `${i.type}:${i.songName}:${i.actor}`)).toEqual([
      "MAKE_NEXT:Fourth:moderator",
      "REMOVE:Quiet:moderator",
      "SKIP:First:host",
      "PLAY:First:host",
    ]);
    expect(feed.items[0]!.actorName).toBe("mod");
  });

  it("shows only moderators' steps in the moderators' log, and pages older ones", async () => {
    const mods = await liveActivity(prisma, ids.session, { moderatorsOnly: true });
    expect(mods.items.map((i) => i.type)).toEqual(["MAKE_NEXT", "REMOVE"]);
    const page = await liveActivity(prisma, ids.session, { limit: 1 });
    expect(page.hasMore).toBe(true);
    const older = await liveActivity(prisma, ids.session, { limit: 10, before: page.items[0]!.sequence });
    expect(older.items).toHaveLength(3);
  });

  it("is the host's alone", async () => {
    await expect(live.getActivity(ids.artist, ids.session)).rejects.toThrow();
  });
});
