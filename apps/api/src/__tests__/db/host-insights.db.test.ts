/**
 * Real-database test of recap insights and the host's 30-day view.
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { hostInsights, liveInsights } from "../../host/host-insights";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

run("Host insights (real Postgres)", () => {
  let prisma: PrismaClient;
  const ids = { host: generateUuidV7(), profile: generateUuidV7(), station: generateUuidV7(), old: generateUuidV7(), live: generateUuidV7() };
  const fan = generateUuidV7();
  const newFan = generateUuidV7();
  const now = new Date();
  const start = new Date(now.getTime() - 60 * 60 * 1000);
  const mins = (m: number) => new Date(start.getTime() + m * 60000);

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

  async function song(sessionId: string, userId: string, sentAt: Date, status: string, playAt?: Date, paid = false) {
    const trackId = generateUuidV7();
    await prisma.track.create({
      data: { id: trackId, userId, songName: "S", normalizedSongName: "s", sourceType: "YOUTUBE", playbackCapability: "EXTERNAL_ONLY", processingState: "READY", durationSeconds: 180 },
    });
    const entryId = generateUuidV7();
    await prisma.submission.create({
      data: {
        id: generateUuidV7(),
        submittingUserId: userId,
        sourceTrackId: trackId,
        liveSessionId: sessionId,
        isPriority: paid,
        currentQueueStatus: status as any,
        submittedAt: sentAt,
        queueEntry: { create: { id: entryId, liveSessionId: sessionId, status: status as any, priorityRank: paid ? 10 : 0, sortOrder: 1, createdAt: sentAt } },
      },
    });
    if (playAt) {
      const seq = (await prisma.liveSession.update({ where: { id: sessionId }, data: { lastEventSequence: { increment: 1 } } })).lastEventSequence;
      await prisma.queueEvent.create({
        data: { id: generateUuidV7(), queueEntryId: entryId, liveSessionId: sessionId, eventType: "PLAY", newState: "PLAYING", eventSequence: seq, createdAt: playAt },
      });
    }
  }

  beforeAll(async () => {
    prisma = new PrismaClient({ connectionString: url });
    await prisma.user.create({ data: user(ids.host, "host") });
    await prisma.user.create({ data: user(fan, "fan") });
    await prisma.user.create({ data: user(newFan, "newfan") });
    await prisma.hostProfile.create({
      data: { id: ids.profile, userId: ids.host, publicHostName: "Stats", normalizedHostName: "stats", country: "CA", hostSlug: `h-${ids.profile.slice(-8)}`, normalizedHostSlug: `h-${ids.profile.slice(-8)}` },
    });
    await prisma.station.create({
      data: { id: ids.station, hostId: ids.profile, stationName: "Stats", normalizedStationName: "stats", slug: `st-${ids.station.slice(-8)}` },
    });
    const base = { stationId: ids.station, hostId: ids.host, status: "ENDED" as const, primaryStreamingPlatform: "TIKTOK" as const, savedProfileUrlSnapshot: "https://tiktok.com/@host" };
    await prisma.liveSession.create({
      data: { ...base, id: ids.old, liveTitle: "Old", startedAt: new Date(start.getTime() - 3 * 86400000), endedAt: new Date(start.getTime() - 3 * 86400000 + 3600000) },
    });
    await prisma.liveSession.create({ data: { ...base, id: ids.live, liveTitle: "Now", startedAt: start, endedAt: now } });
    await song(ids.old, fan, new Date(start.getTime() - 3 * 86400000), "MOVED_TO_HISTORY");
    // This live: fan's song waits 10 min and plays; newFan's paid song waits 30; one skipped
    await song(ids.live, fan, mins(5), "MOVED_TO_HISTORY", mins(15));
    await song(ids.live, newFan, mins(20), "MOVED_TO_HISTORY", mins(50), true);
    await song(ids.live, newFan, mins(40), "SKIPPED");
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("works out waits, pace, free vs paid, returning artists and when songs came in", async () => {
    const i = await liveInsights(prisma, ids.station, { id: ids.live, start, end: now });
    expect(i).toMatchObject({
      skipped: 1,
      avgWaitMinutes: 20,
      longestWaitMinutes: 30,
      songsPerHour: 2,
      freePlayed: 1,
      paidPlayed: 1,
      returningArtists: 1,
      newArtists: 1,
    });
    expect(i.sentByQuarterHour).toEqual([1, 1, 1, 0]);
  });

  it("adds up the last 30 days", async () => {
    const t = await hostInsights(prisma, ids.station, 30, new Date(now.getTime() + 1000));
    expect(t.totals).toMatchObject({ lives: 2, songsPlayed: 3 });
    expect(t.perLive?.songsPlayed).toBe(1.5);
    expect(t.lives.map((l) => l.liveTitle)).toEqual(["Old", "Now"]);
  });
});
