/**
 * Real-database test: after a live ends, the host can still see its queue
 * and history and listen to any song in it.
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { LiveSessionsService } from "../../live-sessions/live-sessions.service";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

run("Queue after a live ends (real Postgres)", () => {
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
    live = new LiveSessionsService(prisma, {} as any, { emit: () => undefined } as any, {
      createPresignedDownload: async (key: string) => `https://files.test/${key}?sig=1`,
    } as any);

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
        status: "ENDED",
        endedAt: new Date(),
        liveTitle: "Last night",
        startedAt: new Date(),
        primaryStreamingPlatform: "TIKTOK",
        savedProfileUrlSnapshot: "https://tiktok.com/@host",
      },
    });
    await prisma.track.create({
      data: {
        id: ids.track,
        userId: ids.artist,
        songName: "Uploaded Song",
        normalizedSongName: "uploaded song",
        sourceType: "UPLOADED_AUDIO",
        playbackCapability: "NATIVE_AUDIO",
        processingState: "READY",
        durationSeconds: 180,
      },
    });
    await prisma.trackMediaVersion.create({
      data: {
        id: ids.version,
        trackId: ids.track,
        originalObjectKey: "tracks/audio/x.mp3",
        mimeType: "audio/mpeg",
        originalFilename: "x.mp3",
        fileSize: 1000,
        durationSeconds: 180,
        processingState: "READY",
        isCurrent: true,
        sha256Hash: sha,
      },
    });
    await (prisma as any).trackAiMusicCheck.create({
      data: {
        id: generateUuidV7(),
        mediaVersionId: ids.version,
        trackId: ids.track,
        sha256Hash: sha,
        status: "CHECKED",
        flag: "AI_VOCAL",
        primaryVerdict: "ai-vocal-music",
      },
    });
    await prisma.track.create({
      data: {
        id: ids.linkTrack,
        userId: ids.artist,
        songName: "Linked Song",
        normalizedSongName: "linked song",
        sourceType: "YOUTUBE",
        playbackCapability: "EXTERNAL_ONLY",
        processingState: "READY",
        durationSeconds: 200,
      },
    });
    await submit(ids.track, "Uploaded Song", 1, ids.version);
    await submit(ids.linkTrack, "Linked Song", 2, null, true);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("still shows the ended live's waiting songs to its host", async () => {
    const q = await live.getHostQueue(ids.hostUser, ids.session);
    expect(q.active.map((e) => e.songName).sort()).toEqual(["Linked Song", "Uploaded Song"]);
  });

  it("gives the host a link to listen to an uploaded song", async () => {
    const q = await live.getHostQueue(ids.hostUser, ids.session);
    const up = q.active.find((e) => e.songName === "Uploaded Song")!;
    const l = await live.getEntryListen(ids.hostUser, ids.session, up.id);
    expect(l.audioUrl).toContain("tracks/audio/x.mp3");
    expect(l.externalUrl).toBeNull();
    expect(l.songName).toBe("Uploaded Song");
  });

  it("sends a link song to its own site, with no audio file", async () => {
    const q = await live.getHostQueue(ids.hostUser, ids.session);
    const link = q.active.find((e) => e.songName === "Linked Song")!;
    const l = await live.getEntryListen(ids.hostUser, ids.session, link.id);
    expect(l.audioUrl).toBeNull();
  });

  it("refuses anyone but the host", async () => {
    const q = await live.getHostQueue(ids.hostUser, ids.session);
    await expect(live.getEntryListen(ids.artist, ids.session, q.active[0].id)).rejects.toThrow(/do not own/);
  });
});
