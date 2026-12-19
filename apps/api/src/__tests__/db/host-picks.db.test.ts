/**
 * Real-database test of the host's picks of the night: up to 3 per live,
 * shown publicly, and counted toward the artist's pick badges.
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { LiveSessionsService } from "../../live-sessions/live-sessions.service";
import { QueueOrderingService } from "../../live-sessions/queue-ordering/queue-ordering.service";
import { BadgesService } from "../../badges/badges.service";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

run("Host picks of the night (real Postgres)", () => {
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
    for (const [i, name] of ["First", "Second", "Third", "Fourth"].entries()) {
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

  const idOf = async (name: string) => (await live.getHostQueue(ids.hostUser, ids.session)).active.find((e) => e.songName === name)!.id;

  it("lets the host pick up to 3 songs, and shows them publicly", async () => {
    for (const name of ["First", "Second", "Third"]) {
      await live.setHostPick(ids.hostUser, ids.session, await idOf(name), true);
    }
    const q = await live.getHostQueue(ids.hostUser, ids.session);
    expect(q.picksUsed).toBe(3);
    expect(q.active.filter((e) => e.hostPick).map((e) => e.songName)).toEqual(["First", "Second", "Third"]);
    await expect(live.setHostPick(ids.hostUser, ids.session, await idOf("Fourth"), true)).rejects.toThrow(/already picked 3/);
    expect((await live.getPicks(ids.session)).map((p) => p.songName)).toEqual(["First", "Second", "Third"]);
  });

  it("frees a pick when one is unstarred", async () => {
    await live.setHostPick(ids.hostUser, ids.session, await idOf("Second"), false);
    await live.setHostPick(ids.hostUser, ids.session, await idOf("Fourth"), true);
    expect((await live.getPicks(ids.session)).map((p) => p.songName).sort()).toEqual(["First", "Fourth", "Third"]);
  });

  it("counts picks toward the artist's badge", async () => {
    const badges = await new BadgesService(prisma).artistBadges(ids.artist);
    expect(badges.find((b) => b.category === "picks")?.label).toBe("Host's Pick");
  });

  it("refuses anyone but the host", async () => {
    await expect(live.setHostPick(ids.artist, ids.session, await idOf("First"), false)).rejects.toThrow(/do not own/);
  });
});
