/**
 * Real-database test of the host's private AI music flags and the
 * same-file upload block.
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { LiveSessionsService } from "../../live-sessions/live-sessions.service";
import { TrackMediaRepository } from "../../tracks/track-media.repository";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

run("AI music flags (real Postgres)", () => {
  let prisma: PrismaClient;
  let live: LiveSessionsService;
  let media: TrackMediaRepository;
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
    live = new LiveSessionsService(prisma, {} as any, { emit: () => undefined } as any);
    media = new TrackMediaRepository(prisma);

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

  const flags = async (includeAiFlags: boolean) => {
    const q = await live.getHostQueue(ids.hostUser, ids.session, { includeAiFlags });
    return Object.fromEntries(q.active.map((e) => [e.songName, e.aiFlag]));
  };

  it("sends no flags while the host has them off (the default)", async () => {
    expect(await flags(true)).toEqual({ "Uploaded Song": undefined, "Linked Song": undefined });
  });

  it("sends each song's one flag to the host once they turn flags on", async () => {
    await prisma.stationSetting.create({
      data: { id: generateUuidV7(), stationId: ids.station, key: "aiFlags.show", value: "true" },
    });
    expect(await flags(true)).toEqual({ "Uploaded Song": "AI_VOCAL", "Linked Song": "LINK" });
  });

  it("never sends flags on the moderators' path", async () => {
    expect(await flags(false)).toEqual({ "Uploaded Song": undefined, "Linked Song": undefined });
  });

  it("blocks the same file while the earlier song exists, and allows it once deleted", async () => {
    const dup = await media.findLiveDuplicate(ids.artist, sha);
    expect(dup?.trackId).toBe(ids.track);
    expect(dup?.track?.songName).toBe("Uploaded Song");
    // Someone else uploading the same file isn't blocked
    expect(await media.findLiveDuplicate(ids.hostUser, sha)).toBeNull();
    // Replacing the same song's own file isn't blocked
    expect(await media.findLiveDuplicate(ids.artist, sha, ids.track)).toBeNull();

    await prisma.track.update({ where: { id: ids.track }, data: { deletedAt: new Date() } });
    expect(await media.findLiveDuplicate(ids.artist, sha)).toBeNull();

    // The check result is kept for the deleted song's file, for re-uploads
    const kept = await (prisma as any).trackAiMusicCheck.findFirst({ where: { sha256Hash: sha, status: "CHECKED" } });
    expect(kept?.flag).toBe("AI_VOCAL");
  });
});
