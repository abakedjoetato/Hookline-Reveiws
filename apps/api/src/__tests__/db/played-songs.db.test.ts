/**
 * Real-database test of the songs listeners see as already played.
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { PublicService } from "../../public/public.service";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

run("Songs already played, on the station page (real Postgres)", () => {
  let prisma: PrismaClient;
  let pub: PublicService;
  const host = generateUuidV7();
  const station = generateUuidV7();
  const tag = station.slice(-8);
  const slug = `played-${tag}`;

  beforeAll(async () => {
    prisma = new PrismaClient({ connectionString: url });
    pub = new PublicService(prisma, {} as any, {} as any, {} as any, {} as any);
    const name = { email: `${host}@test.local`, username: slug };
    await prisma.user.create({
      data: {
        id: host,
        ...name,
        normalizedEmail: name.email,
        normalizedUsername: slug,
        displayName: "host",
        passwordHash: "x",
        accountStatus: "ACTIVE",
      },
    });
    const profile = generateUuidV7();
    await prisma.hostProfile.create({
      data: { id: profile, userId: host, publicHostName: "H", normalizedHostName: slug, country: "CA", hostSlug: slug, normalizedHostSlug: slug },
    });
    await prisma.station.create({
      data: { id: station, hostId: profile, stationName: slug, normalizedStationName: slug, slug, isPublicVisible: true },
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  beforeEach(async () => {
    await prisma.liveSession.updateMany({ where: { stationId: station }, data: { status: "ENDED", endedAt: new Date() } });
    await prisma.station.update({
      where: { id: station },
      data: {
        historyClearedAt: null,
        publicQueueVisibilityMode: "SHOW_FULL_TRACK_INFORMATION",
        showSongNamePublicly: true,
        showArtistNamePublicly: true,
        showTierPublicly: true,
        showRecentlyPlayedPublicly: true,
      },
    });
  });

  const goLive = async () => {
    const id = generateUuidV7();
    await prisma.liveSession.create({
      data: {
        id,
        stationId: station,
        hostId: host,
        status: "LIVE",
        liveTitle: "Night",
        startedAt: new Date(Date.now() - 3_600_000),
        primaryStreamingPlatform: "TIKTOK",
        savedProfileUrlSnapshot: "https://tiktok.com/@host",
      },
    });
    const tier = generateUuidV7();
    const vip = generateUuidV7();
    const shared = { name: "VIP", priceCents: 500, priorityRank: 1, displayOrder: 0 };
    await prisma.priorityTier.create({ data: { id: tier, stationId: station, ...shared } });
    await prisma.livePriorityTierSnapshot.create({ data: { id: vip, liveSessionId: id, priorityTierId: tier, colorSlot: "TIER_COLOR_2", ...shared } });
    return { id, vip };
  };

  let order = 0;
  const song = async (live: string, name: string, status: string, o: { vip?: string; minutesAgo?: number; picked?: boolean } = {}) => {
    const track = generateUuidV7();
    await prisma.track.create({
      data: { id: track, userId: host, songName: name, normalizedSongName: name, sourceType: "YOUTUBE", playbackCapability: "EXTERNAL_ONLY", processingState: "READY" },
    });
    const played = status === "MOVED_TO_HISTORY";
    await prisma.submission.create({
      data: {
        id: generateUuidV7(),
        submittingUserId: host,
        sourceTrackId: track,
        liveSessionId: live,
        isPriority: Boolean(o.vip),
        priorityTierSnapshotId: o.vip ?? null,
        queueEntry: {
          create: {
            id: generateUuidV7(),
            liveSessionId: live,
            status: status as any,
            sortOrder: ++order,
            movedToHistoryAt: played ? new Date(Date.now() - (o.minutesAgo ?? 0) * 60_000) : null,
            hostPickedAt: o.picked ? new Date() : null,
          },
        },
      },
    });
  };

  it("lists this live's played songs, newest first, with their line and the host's pick", async () => {
    const { id, vip } = await goLive();
    await song(id, "First", "MOVED_TO_HISTORY", { minutesAgo: 20 });
    await song(id, "Second", "MOVED_TO_HISTORY", { minutesAgo: 5, vip, picked: true });
    await song(id, "Waiting", "QUEUED");
    await song(id, "Skipped", "SKIPPED");
    await song(id, "Removed", "REMOVED");
    const res = await pub.getPlayed(slug);
    expect(res).toMatchObject({ live: true, total: 2 });
    expect(res.songs.map((s) => [s.songName, s.lineId, s.picked])).toEqual([
      ["Second", vip, true],
      ["First", "FREE", false],
    ]);
    expect(res.lines.map((l) => l.name)).toEqual(["VIP", "Free line"]);
  });

  it("starts empty in a new live and shows the last live's songs while offline", async () => {
    const before = await goLive();
    await song(before.id, "Last night", "MOVED_TO_HISTORY");
    await prisma.liveSession.update({ where: { id: before.id }, data: { status: "ENDED", endedAt: new Date() } });
    expect(await pub.getPlayed(slug)).toMatchObject({ live: false, songs: [{ songName: "Last night" }] });
    await goLive();
    expect(await pub.getPlayed(slug)).toMatchObject({ live: true, songs: [] });
  });

  it("keeps what the host keeps private", async () => {
    const { id, vip } = await goLive();
    await song(id, "Secret", "MOVED_TO_HISTORY", { vip });
    const set = (data: object) => prisma.station.update({ where: { id: station }, data });
    await set({ showTierPublicly: false });
    expect(await pub.getPlayed(slug)).toMatchObject({ songs: [{ lineId: null }], lines: [] });
    await set({ publicQueueVisibilityMode: "SHOW_ARTIST_ONLY" });
    expect((await pub.getPlayed(slug)).songs[0]).toMatchObject({ songName: null, artistName: "Unknown Artist" });
    for (const hidden of [
      { publicQueueVisibilityMode: "SHOW_POSITION_ONLY" },
      { publicQueueVisibilityMode: "HIDE_PUBLIC_QUEUE" },
      { publicQueueVisibilityMode: "SHOW_FULL_TRACK_INFORMATION", showRecentlyPlayedPublicly: false },
      { showRecentlyPlayedPublicly: true, historyClearedAt: new Date(Date.now() + 1000) },
    ]) {
      await set(hidden);
      expect(await pub.getPlayed(slug)).toMatchObject({ songs: [], total: 0 });
    }
  });
});
