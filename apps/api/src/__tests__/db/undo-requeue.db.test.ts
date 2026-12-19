/**
 * Real-database test of Undo after the host skips or removes a waiting song:
 * it goes back to the spot it left, not the end of its tier.
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { LiveSessionsService } from "../../live-sessions/live-sessions.service";
import { QueueOrderingService } from "../../live-sessions/queue-ordering/queue-ordering.service";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

run("Undo a skip or remove (real Postgres)", () => {
  let prisma: PrismaClient;
  let live: LiveSessionsService;
  const ids = {
    hostUser: generateUuidV7(),
    hostProfile: generateUuidV7(),
    station: generateUuidV7(),
    session: generateUuidV7(),
    artist: generateUuidV7(),
    track: generateUuidV7(),
    version: generateUuidV7(),
    linkTrack: generateUuidV7(),
  };
  const sha = "ab".repeat(32);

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

  async function submit(trackId: string, songName: string, order: number, mediaVersionId: string | null, link = false) {
    await prisma.submission.create({
      data: {
        id: generateUuidV7(),
        submittingUserId: ids.artist,
        sourceTrackId: trackId,
        liveSessionId: ids.session,
        isPriority: false,
        currentQueueStatus: "QUEUED",
        trackSnapshot: {
          create: {
            id: generateUuidV7(),
            artistName: "Artist",
            songName,
            explicitContent: false,
            sourceType: link ? "YOUTUBE" : "UPLOADED_AUDIO",
            playbackCapability: link ? "EXTERNAL_ONLY" : "NATIVE_AUDIO",
            mediaVersionId,
            durationSeconds: 180,
          },
        },
        queueEntry: {
          create: { id: generateUuidV7(), liveSessionId: ids.session, status: "QUEUED", priorityRank: 0, sortOrder: order },
        },
      },
    });
  }

  beforeAll(async () => {
    prisma = new PrismaClient({ connectionString: url });
    live = new LiveSessionsService(prisma, new QueueOrderingService(), { emit: () => undefined } as any);

    await prisma.user.create({ data: user(ids.hostUser, "host") });
    await prisma.user.create({ data: user(ids.artist, "artist") });
    await prisma.hostProfile.create({
      data: {
        id: ids.hostProfile,
        userId: ids.hostUser,
        publicHostName: "Flag Host",
        normalizedHostName: "flag host",
        country: "CA",
        hostSlug: `host-${ids.hostProfile.slice(-8)}`,
        normalizedHostSlug: `host-${ids.hostProfile.slice(-8)}`,
      },
    });
    await prisma.station.create({
      data: {
        id: ids.station,
        hostId: ids.hostProfile,
        stationName: "Flag Station",
        normalizedStationName: "flag station",
        slug: `station-${ids.station.slice(-8)}`,
      },
    });
    await prisma.liveSession.create({
      data: {
        id: ids.session,
        stationId: ids.station,
        hostId: ids.hostUser,
        status: "LIVE",
        liveTitle: "Flags night",
        startedAt: new Date(),
        primaryStreamingPlatform: "TIKTOK",
        savedProfileUrlSnapshot: "https://tiktok.com/@host",
      },
    });
    for (const [i, name] of ["First", "Second", "Third"].entries()) {
      const trackId = generateUuidV7();
      await prisma.track.create({
        data: {
          id: trackId,
          userId: ids.artist,
          songName: name,
          normalizedSongName: name.toLowerCase(),
          sourceType: "YOUTUBE",
          playbackCapability: "EXTERNAL_ONLY",
          processingState: "READY",
          durationSeconds: 120,
        },
      });
      await submit(trackId, name, i + 1, null, true);
    }
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  const order = async () => (await live.getHostQueue(ids.hostUser, ids.session)).active.map((e) => e.songName);
  const idOf = async (name: string) => (await live.getHostQueue(ids.hostUser, ids.session)).active.find((e) => e.songName === name)!.id;

  it("puts a skipped song back where it was", async () => {
    expect(await order()).toEqual(["First", "Second", "Third"]);
    const second = await idOf("Second");
    await live.skipQueueEntry(ids.hostUser, ids.session, second);
    expect(await order()).toEqual(["First", "Third"]);
    await live.requeueFromHistory(ids.hostUser, ids.session, second, { undo: true });
    expect(await order()).toEqual(["First", "Second", "Third"]);
  });

  it("puts a removed song back where it was", async () => {
    const first = await idOf("First");
    await live.removeQueueEntry(ids.hostUser, ids.session, first);
    await live.requeueFromHistory(ids.hostUser, ids.session, first, { undo: true });
    expect(await order()).toEqual(["First", "Second", "Third"]);
  });

  it("still sends a song from history to the end without undo", async () => {
    const first = await idOf("First");
    await live.skipQueueEntry(ids.hostUser, ids.session, first);
    await live.requeueFromHistory(ids.hostUser, ids.session, first);
    expect(await order()).toEqual(["Second", "Third", "First"]);
  });
});
