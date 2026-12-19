/**
 * Real-database test of Stream Deck control keys.
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { ControlService } from "../../control/control.module";
import { LiveSessionsService } from "../../live-sessions/live-sessions.service";
import { QueueOrderingService } from "../../live-sessions/queue-ordering/queue-ordering.service";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

run("Control keys (real Postgres)", () => {
  let prisma: PrismaClient;
  let control: ControlService;
  const ids = { host: generateUuidV7(), profile: generateUuidV7(), station: generateUuidV7(), session: generateUuidV7(), artist: generateUuidV7() };
  let key = "";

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

  beforeAll(async () => {
    prisma = new PrismaClient({ connectionString: url });
    const live = new LiveSessionsService(prisma, new QueueOrderingService(), { emit: () => undefined, queueChanged: () => undefined } as any);
    const host = {
      requireApprovedHost: async () => ({ station: await prisma.station.findUniqueOrThrow({ where: { id: ids.station } }) }),
    };
    control = new ControlService(prisma, host as any, live, { afterChange: async () => 0 } as any);
    await prisma.user.create({ data: user(ids.host, "host") });
    await prisma.user.create({ data: user(ids.artist, "artist") });
    await prisma.hostProfile.create({
      data: {
        id: ids.profile,
        userId: ids.host,
        publicHostName: "Deck Host",
        normalizedHostName: "deck host",
        country: "CA",
        hostSlug: `h-${ids.profile.slice(-8)}`,
        normalizedHostSlug: `h-${ids.profile.slice(-8)}`,
      },
    });
    await prisma.station.create({
      data: { id: ids.station, hostId: ids.profile, stationName: "Deck", normalizedStationName: "deck", slug: `d-${ids.station.slice(-8)}` },
    });
    await prisma.liveSession.create({
      data: {
        id: ids.session,
        stationId: ids.station,
        hostId: ids.host,
        status: "LIVE",
        liveTitle: "Deck night",
        startedAt: new Date(),
        primaryStreamingPlatform: "TIKTOK",
        savedProfileUrlSnapshot: "https://tiktok.com/@host",
        submissionsOpen: true,
        freeLineOpen: true,
      },
    });
    const trackId = generateUuidV7();
    await prisma.track.create({
      data: { id: trackId, userId: ids.artist, songName: "Deck Song", normalizedSongName: "deck song", sourceType: "YOUTUBE", playbackCapability: "EXTERNAL_ONLY", processingState: "READY", durationSeconds: 180 },
    });
    await prisma.submission.create({
      data: {
        id: generateUuidV7(),
        submittingUserId: ids.artist,
        sourceTrackId: trackId,
        liveSessionId: ids.session,
        isPriority: false,
        currentQueueStatus: "QUEUED",
        trackSnapshot: {
          create: { id: generateUuidV7(), artistName: "Artist", songName: "Deck Song", explicitContent: false, sourceType: "YOUTUBE", playbackCapability: "EXTERNAL_ONLY", durationSeconds: 180 },
        },
        queueEntry: { create: { id: generateUuidV7(), liveSessionId: ids.session, status: "QUEUED", priorityRank: 0, sortOrder: 1 } },
      },
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("makes a key that's shown once and stored only as a hash", async () => {
    const made = await control.create(ids.host);
    key = made.key;
    expect(key.startsWith("tq_ctl_")).toBe(true);
    const row = await prisma.hostControlKey.findUniqueOrThrow({ where: { id: made.id } });
    expect(row.keyHash).not.toContain(key);
    expect((await control.list(ids.host)).map((k) => k.lastFour)).toEqual([key.slice(-4)]);
  });

  it("lets the key read the live and press the buttons", async () => {
    expect(await control.status(`Bearer ${key}`)).toMatchObject({ live: true, waiting: 1, nowPlaying: null, submissionsOpen: true });
    const afterNext = await control.press(`Bearer ${key}`, "next");
    expect(afterNext).toMatchObject({ waiting: 0, nowPlaying: "Deck Song · Artist" });
    const afterToggle = await control.press(`Bearer ${key}`, "toggle-submissions");
    expect(afterToggle.submissionsOpen).toBe(false);
    const afterPlayed = await control.press(`Bearer ${key}`, "played");
    expect(afterPlayed.nowPlaying).toBeNull();
  });

  it("refuses a wrong or removed key", async () => {
    await expect(control.status("Bearer tq_ctl_wrong")).rejects.toThrow();
    await expect(control.status(undefined)).rejects.toThrow();
    const [k] = await control.list(ids.host);
    await control.revoke(ids.host, k!.id);
    await expect(control.status(`Bearer ${key}`)).rejects.toThrow(/removed/);
  });
});
