/**
 * Real-database test of the lines listeners see during a live.
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { publicLinesFor } from "../../live-sessions/public-lines";
import { LiveSessionsService } from "../../live-sessions/live-sessions.service";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

run("The lines listeners see (real Postgres)", () => {
  let prisma: PrismaClient;
  let live: LiveSessionsService;
  const host = generateUuidV7();
  const station = generateUuidV7();
  const tag = station.slice(-8);
  let session = "";

  beforeAll(async () => {
    prisma = new PrismaClient({ connectionString: url });
    live = new LiveSessionsService(prisma, { emit() {} } as any, {} as any);
    await prisma.user.create({
      data: {
        id: host,
        email: `${host}@test.local`,
        normalizedEmail: `${host}@test.local`,
        username: `lines-${tag}`,
        normalizedUsername: `lines-${tag}`,
        displayName: "host",
        passwordHash: "x",
        accountStatus: "ACTIVE",
      },
    });
    const profile = generateUuidV7();
    await prisma.hostProfile.create({
      data: {
        id: profile,
        userId: host,
        publicHostName: "Lines Host",
        normalizedHostName: `lines host ${tag}`,
        country: "CA",
        hostSlug: `lines-${tag}`,
        normalizedHostSlug: `lines-${tag}`,
      },
    });
    await prisma.station.create({
      data: { id: station, hostId: profile, stationName: `Lines ${tag}`, normalizedStationName: `lines ${tag}`, slug: `lines-${tag}` },
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  beforeEach(async () => {
    await prisma.stationSetting.deleteMany({ where: { stationId: station } });
    await prisma.station.update({ where: { id: station }, data: { showTierPublicly: true } });
  });

  /** A live with these paid lines, in this order */
  const goLive = async (
    paid: { name: string; price: number; order?: number; active?: boolean; songs?: number }[],
    opts: { free?: boolean; paidOpen?: boolean } = {},
  ) => {
    session = generateUuidV7();
    await prisma.liveSession.updateMany({ where: { hostId: host }, data: { status: "ENDED" } });
    await prisma.liveSession.create({
      data: {
        id: session,
        stationId: station,
        hostId: host,
        status: "LIVE",
        liveTitle: "Lines night",
        startedAt: new Date(),
        primaryStreamingPlatform: "TIKTOK",
        savedProfileUrlSnapshot: "https://tiktok.com/@host",
        submissionsOpen: true,
        freeLineOpen: opts.free ?? true,
        paidSubmissionsOpen: opts.paidOpen ?? true,
        freeLineConfigurations: { create: { id: generateUuidV7(), isEnabled: opts.free ?? true } },
      },
    });
    const made: { tier: string; snapshot: string }[] = [];
    for (const [i, p] of paid.entries()) {
      const tier = generateUuidV7();
      const snapshot = generateUuidV7();
      const shared = {
        name: p.name,
        priceCents: p.price,
        priorityRank: i + 1,
        displayOrder: p.order ?? i,
        isActive: p.active ?? true,
        trackCount: p.songs ?? 1,
      };
      await prisma.priorityTier.create({ data: { id: tier, stationId: station, ...shared } });
      await prisma.livePriorityTierSnapshot.create({
        data: { id: snapshot, liveSessionId: session, priorityTierId: tier, colorSlot: "TIER_COLOR_2", ...shared },
      });
      made.push({ tier, snapshot });
    }
    return made;
  };

  let order = 0;
  const addSong = async (snapshot: string | null) => {
    const entry = generateUuidV7();
    const track = generateUuidV7();
    await prisma.track.create({
      data: {
        id: track,
        userId: host,
        songName: "Song",
        normalizedSongName: "song",
        sourceType: "YOUTUBE",
        playbackCapability: "EXTERNAL_ONLY",
        processingState: "READY",
        durationSeconds: 180,
      },
    });
    await prisma.submission.create({
      data: {
        id: generateUuidV7(),
        submittingUserId: host,
        sourceTrackId: track,
        liveSessionId: session,
        isPriority: Boolean(snapshot),
        priorityTierSnapshotId: snapshot,
        queueEntry: {
          create: { id: entry, liveSessionId: session, status: "QUEUED", priorityRank: snapshot ? 1 : 0, sortOrder: ++order },
        },
      },
    });
    return entry;
  };

  const lines = async () => (await live.getPublicLiveSession(session)).lines!;
  const shown = async () => (await lines()).map((l) => `${l.name} ${l.priceCents} ${l.status}`);

  it("shows only the free line when that's all the host has", async () => {
    await goLive([]);
    expect(await shown()).toEqual(["Free line 0 OPEN"]);
  });

  it("shows every paid line with the host's names and prices, in the host's order", async () => {
    await goLive([
      { name: "Gold", price: 2000, order: 2, songs: 3 },
      { name: "Cut in", price: 500, order: 1 },
    ]);
    expect(await shown()).toEqual(["Cut in 500 OPEN", "Gold 2000 OPEN", "Free line 0 OPEN"]);
    expect((await lines())[1]!.trackCount).toBe(3);
  });

  it("shows all eleven lines of a host with ten paid ones", async () => {
    await goLive(Array.from({ length: 10 }, (_, i) => ({ name: `Line ${i + 1}`, price: 500 * (i + 1) })));
    expect(await lines()).toHaveLength(11);
  });

  it("leaves out the free line when the host went live without it, until they open it", async () => {
    await goLive([{ name: "VIP", price: 1500 }], { free: false });
    expect(await shown()).toEqual(["VIP 1500 OPEN"]);
    await live.updateConfiguration(host, session, { freeLineOpen: true });
    expect(await shown()).toEqual(["VIP 1500 OPEN", "Free line 0 OPEN"]);
  });

  it("keeps a line the host closes mid-live, marked closed", async () => {
    await goLive([{ name: "VIP", price: 1500 }]);
    await live.updateConfiguration(host, session, { freeLineOpen: false, paidSubmissionsOpen: false });
    expect(await shown()).toEqual(["VIP 1500 CLOSED", "Free line 0 CLOSED"]);
  });

  it("drops a paid line the host turns off, unless songs still wait in it", async () => {
    const [vip, gold] = await goLive([
      { name: "VIP", price: 1500 },
      { name: "Gold", price: 2000 },
    ]);
    await addSong(gold!.snapshot);
    await live.updateConfiguration(host, session, {
      priorityTiers: [
        { id: vip!.snapshot, isActive: false },
        { id: gold!.snapshot, isActive: false },
      ],
    } as any);
    expect(await shown()).toEqual(["Gold 2000 CLOSED", "Free line 0 OPEN"]);
  });

  it("follows a new name and price set during the live", async () => {
    const [vip] = await goLive([{ name: "VIP", price: 1500 }]);
    await live.updateConfiguration(host, session, {
      priorityTiers: [{ id: vip!.snapshot, name: "Front row", priceCents: 2500 }],
    } as any);
    expect((await shown())[0]).toBe("Front row 2500 OPEN");
  });

  it("marks a line full at the host's limit, and shows sale prices", async () => {
    const [vip] = await goLive([{ name: "VIP", price: 1500 }]);
    await addSong(vip!.snapshot);
    await prisma.stationSetting.createMany({
      data: [
        { id: generateUuidV7(), stationId: station, key: `caps.tier.${vip!.tier}`, value: "1" },
        {
          id: generateUuidV7(),
          stationId: station,
          key: "sales.skip",
          value: JSON.stringify({ kind: "AMOUNT", amount: 500, tierIds: [vip!.tier], endsAt: new Date(Date.now() + 60_000) }),
        },
      ],
    });
    expect((await lines())[0]).toMatchObject({ status: "FULL", priceCents: 1000, regularPriceCents: 1500 });
  });

  it("keeps each host's lines apart in the live list", async () => {
    await goLive([{ name: "VIP", price: 1500 }]);
    const one = await prisma.liveSession.findUniqueOrThrow({ where: { id: session } });
    await goLive([{ name: "Gold", price: 2000 }, { name: "Cut in", price: 500 }], { free: false });
    const two = await prisma.liveSession.findUniqueOrThrow({ where: { id: session } });
    const both = await publicLinesFor(prisma, [one, two]);
    expect(both.get(one.id)!.map((l) => l.name)).toEqual(["VIP", "Free line"]);
    expect(both.get(two.id)!.map((l) => l.name)).toEqual(["Gold", "Cut in"]);
  });

  it("says which line each song is in, unless the host keeps that private", async () => {
    const [vip] = await goLive([{ name: "VIP", price: 1500 }]);
    await addSong(vip!.snapshot);
    await addSong(null);
    expect((await live.getPublicQueue(session)).map((e) => e.lineId)).toEqual([vip!.snapshot, "FREE"]);
    await prisma.station.update({ where: { id: station }, data: { showTierPublicly: false } });
    const hidden = await live.getPublicQueue(session);
    expect(hidden.map((e) => [e.lineId, e.tierName])).toEqual([[null, null], [null, null]]);
  });
});
