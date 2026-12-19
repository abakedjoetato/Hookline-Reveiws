/**
 * Real-database test of passing the queue to another live host.
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { QueuePassService } from "../../host/queue-pass.service";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

run("Pass the queue (real Postgres)", () => {
  let prisma: PrismaClient;
  let passes: QueuePassService;
  const A = { user: generateUuidV7(), profile: generateUuidV7(), station: generateUuidV7(), session: generateUuidV7() };
  const B = { user: generateUuidV7(), profile: generateUuidV7(), station: generateUuidV7(), session: generateUuidV7() };
  const artist = generateUuidV7();
  const blockedArtist = generateUuidV7();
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

  async function hostWithLive(h: typeof A, name: string) {
    await prisma.user.create({ data: user(h.user, name) });
    await prisma.hostProfile.create({
      data: {
        id: h.profile,
        userId: h.user,
        publicHostName: name,
        normalizedHostName: name.toLowerCase(),
        country: "CA",
        hostSlug: `h-${h.profile.slice(-8)}`,
        normalizedHostSlug: `h-${h.profile.slice(-8)}`,
        isApproved: true,
      },
    });
    await prisma.station.create({
      data: { id: h.station, hostId: h.profile, stationName: `${name} Station`, normalizedStationName: `${name} station`, slug: `s-${h.station.slice(-8)}` },
    });
    await prisma.liveSession.create({
      data: {
        id: h.session,
        stationId: h.station,
        hostId: h.user,
        status: "LIVE",
        liveTitle: `${name} live`,
        startedAt: new Date(),
        primaryStreamingPlatform: "TIKTOK",
        savedProfileUrlSnapshot: "https://tiktok.com/@host",
      },
    });
  }

  async function submit(sessionId: string, userId: string, songName: string, order: number, paid = false) {
    const trackId = generateUuidV7();
    await prisma.track.create({
      data: {
        id: trackId,
        userId,
        songName,
        normalizedSongName: songName.toLowerCase(),
        sourceType: "YOUTUBE",
        playbackCapability: "EXTERNAL_ONLY",
        processingState: "READY",
        durationSeconds: 180,
      },
    });
    const entryId = generateUuidV7();
    await prisma.submission.create({
      data: {
        id: generateUuidV7(),
        submittingUserId: userId,
        sourceTrackId: trackId,
        liveSessionId: sessionId,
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
        queueEntry: { create: { id: entryId, liveSessionId: sessionId, status: "QUEUED", priorityRank: paid ? 10 : 0, sortOrder: order } },
      },
    });
    entries[songName] = entryId;
  }

  const hostStub = {
    requireApprovedHost: async (userId: string) => {
      const h = userId === A.user ? A : B;
      const station = await prisma.station.findUniqueOrThrow({ where: { id: h.station } });
      return { station } as any;
    },
  };

  beforeAll(async () => {
    prisma = new PrismaClient({ connectionString: url });
    passes = new QueuePassService(prisma, hostStub as any, { emit: () => undefined, queueChanged: () => undefined } as any);
    await prisma.user.create({ data: user(artist, "artist") });
    await prisma.user.create({ data: user(blockedArtist, "blocked") });
    await hostWithLive(A, "Ava");
    await hostWithLive(B, "Ben");
    await prisma.stationBlockedUser.create({
      data: { id: generateUuidV7(), stationId: B.station, blockedUserId: blockedArtist },
    });
    await submit(A.session, artist, "Free 1", 1);
    await submit(A.session, artist, "Paid 1", 2, true);
    await submit(A.session, blockedArtist, "Free blocked", 3);
    await submit(A.session, artist, "Free 2", 4);
    await submit(B.session, artist, "Ben's own", 1);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("offers only the free-line songs, to a host who is live", async () => {
    expect((await passes.targets(A.user)).map((t) => t.stationId)).toContain(B.station);
    const offer = await passes.offer(A.user, B.station);
    expect(offer).toMatchObject({ status: "PENDING", songCount: 3, toName: "Ben" });
    const forBen = await passes.state(B.user);
    expect(forBen.incoming.map((p) => p.id)).toEqual([offer.id]);
  });

  it("moves the free-line songs to the end of the other host's free line when they accept", async () => {
    const offer = (await passes.state(B.user)).incoming[0]!;
    const done = await passes.accept(B.user, offer.id);
    expect(done).toMatchObject({ status: "ACCEPTED", movedCount: 2 });

    const inB = await prisma.queueEntry.findMany({
      where: { liveSessionId: B.session, status: "QUEUED" },
      orderBy: { sortOrder: "asc" },
      include: { submission: { include: { trackSnapshot: true } } },
    });
    expect(inB.map((e) => e.submission.trackSnapshot!.songName)).toEqual(["Ben's own", "Free 1", "Free 2"]);
    // Paid songs and songs from people Ben blocked stay with Ava
    const leftWithA = await prisma.queueEntry.findMany({ where: { liveSessionId: A.session }, select: { id: true } });
    expect(leftWithA.map((e) => e.id).sort()).toEqual([entries["Paid 1"], entries["Free blocked"]].sort());
  });

  it("can't be accepted twice", async () => {
    const out = (await passes.state(A.user)).outgoing!;
    await expect(passes.accept(B.user, out.id)).rejects.toThrow(/isn't open/);
  });
});
