/**
 * Real-database tests for collab lives: invites and splits, the shared live
 * on guests' station pages, and the money (each host's share sent as a
 * transfer, taken back in proportion on a refund). Stripe is a stand-in.
 *   TEST_DATABASE_URL=postgresql://.../thequeue_test npx vitest run src/__tests__/db/collab-lives
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { CollabService } from "../../host/collab.service";
import { WebhooksService } from "../../payments/webhooks.service";
import { StripeService } from "../../payments/stripe.service";
import { QueueOrderingService } from "../../live-sessions/queue-ordering/queue-ordering.service";
import { HostEarningsService } from "../../host/host-earnings.service";
import { activeCollabForSession, sharedLiveForStation, splitHostShare } from "../../collab/collab-core";
import { ModeratorsService } from "../../moderators/moderators.service";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

type Host = { user: string; profile: string; station: string; account: string; slug: string };

run("collab lives (real Postgres)", () => {
  let prisma: PrismaClient;
  let collabs: CollabService;
  let webhooks: WebhooksService;
  let earnings: HostEarningsService;
  const hosts: Record<"a" | "b" | "c" | "d", Host> = {} as any;
  const artist = generateUuidV7();
  const track = generateUuidV7();
  let leadSession = "";
  let collabId = "";

  // Stand-in for Stripe: records transfers and reversals, can be told to fail once
  const transfers: Array<{ id: string; amountCents: number; destination: string; key: string }> = [];
  const reversals: Array<{ transferId: string; amountCents: number }> = [];
  let failNextFor: string | null = null;
  const stripe = {
    createTransfer: async (p: { amountCents: number; destination: string; idempotencyKey: string }) => {
      if (failNextFor === p.destination) {
        failNextFor = null;
        throw new Error("Stripe said no");
      }
      const existing = transfers.find((t) => t.key === p.idempotencyKey);
      if (existing) return { id: existing.id } as any;
      const t = { id: `tr_${transfers.length + 1}`, amountCents: p.amountCents, destination: p.destination, key: p.idempotencyKey };
      transfers.push(t);
      return { id: t.id } as any;
    },
    reverseTransfer: async (transferId: string, amountCents: number) => {
      reversals.push({ transferId, amountCents });
      return {} as any;
    },
  } as unknown as StripeService;

  const ctx = (userId: string) => {
    const h = Object.values(hosts).find((x) => x.user === userId)!;
    return {
      station: { id: h.station },
      hostProfile: { id: h.profile },
      payout: { providerAccountId: h.account, chargesEnabled: true, payoutsEnabled: true },
    };
  };

  async function makeHost(key: "a" | "b" | "c" | "d") {
    const h: Host = {
      user: generateUuidV7(),
      profile: generateUuidV7(),
      station: generateUuidV7(),
      account: `acct_${key}_${generateUuidV7().slice(-8)}`,
      slug: `collab-${key}-${generateUuidV7().slice(-8)}`,
    };
    await prisma.user.create({
      data: {
        id: h.user,
        email: `${h.slug}@test.local`,
        normalizedEmail: `${h.slug}@test.local`,
        username: h.slug,
        normalizedUsername: h.slug,
        displayName: key,
        passwordHash: "x",
        accountStatus: "ACTIVE",
      },
    });
    await prisma.hostProfile.create({
      data: {
        id: h.profile,
        userId: h.user,
        publicHostName: `Host ${key.toUpperCase()}`,
        normalizedHostName: `host ${key}`,
        country: "CA",
        hostSlug: h.slug,
        normalizedHostSlug: h.slug,
        isApproved: true,
      },
    });
    await prisma.station.create({
      data: {
        id: h.station,
        hostId: h.profile,
        stationName: `Station ${key.toUpperCase()}`,
        normalizedStationName: `station ${key}`,
        slug: h.slug,
      },
    });
    await prisma.hostPayoutAccount.create({
      data: {
        id: generateUuidV7(),
        hostId: h.profile,
        providerAccountId: h.account,
        country: "CA",
        chargesEnabled: true,
        payoutsEnabled: true,
      },
    });
    hosts[key] = h;
  }

  async function goLive(h: Host) {
    const id = generateUuidV7();
    await prisma.liveSession.create({
      data: {
        id,
        stationId: h.station,
        hostId: h.user,
        status: "LIVE",
        liveTitle: "Collab night",
        startedAt: new Date(),
        primaryStreamingPlatform: "TIKTOK",
        savedProfileUrlSnapshot: "https://tiktok.com/@host",
      },
    });
    return id;
  }

  async function paidSong(priceCents: number) {
    const submissionId = generateUuidV7();
    const paymentIntentId = `pi_collab_${submissionId.slice(-12)}`;
    await prisma.submission.create({
      data: {
        id: submissionId,
        submittingUserId: artist,
        sourceTrackId: track,
        liveSessionId: leadSession,
        isPriority: true,
        currentQueueStatus: "AWAITING_PAYMENT",
        trackSnapshot: {
          create: {
            id: generateUuidV7(),
            artistName: "Emerald",
            songName: "Night Drive",
            explicitContent: false,
            sourceType: "UPLOADED_AUDIO",
            playbackCapability: "NATIVE_AUDIO",
            durationSeconds: 180,
          },
        },
        queueEntry: { create: { id: generateUuidV7(), liveSessionId: leadSession, status: "AWAITING_PAYMENT", priorityRank: 2 } },
      },
    });
    const platform = Math.round(priceCents * 0.15);
    await prisma.payment.create({
      data: {
        id: generateUuidV7(),
        providerPaymentId: paymentIntentId,
        payingUserId: artist,
        hostUserId: hosts.a.user,
        submissionId,
        grossAmountCents: priceCents,
        hostAllocationCents: priceCents - platform,
        platformAllocationCents: platform,
        status: "CREATED",
      },
    });
    return paymentIntentId;
  }

  const paidEvent = (pi: string) =>
    ({
      id: `evt_${generateUuidV7()}`,
      type: "payment_intent.succeeded",
      data: { object: { id: pi, latest_charge: `ch_${pi}`, metadata: { collabId } } },
    }) as any;

  beforeAll(async () => {
    prisma = new PrismaClient({ connectionString: url });
    collabs = new CollabService(prisma, { requireApprovedHost: async (u: string) => ctx(u) } as any);
    webhooks = new WebhooksService(prisma, new QueueOrderingService(), {
      get: (token: unknown) => (token === StripeService ? stripe : null),
    } as any);
    earnings = new HostEarningsService(prisma);
    for (const [code, category] of [
      ["PAYMENT_CLEARING", "ASSET"],
      ["HOST_PAYABLE", "LIABILITY"],
      ["PLATFORM_COMMISSION", "REVENUE"],
    ]) {
      await prisma.ledgerAccount.upsert({ where: { code }, create: { id: generateUuidV7(), code, name: code, category }, update: {} });
    }
    for (const k of ["a", "b", "c", "d"] as const) await makeHost(k);
    await prisma.user.create({
      data: {
        id: artist,
        email: `artist-${artist}@test.local`,
        normalizedEmail: `artist-${artist}@test.local`,
        username: `artist-${artist.slice(-8)}`,
        normalizedUsername: `artist-${artist.slice(-8)}`,
        displayName: "artist",
        passwordHash: "x",
        accountStatus: "ACTIVE",
      },
    });
    await prisma.track.create({
      data: {
        id: track,
        userId: artist,
        songName: "Night Drive",
        normalizedSongName: "night drive",
        sourceType: "UPLOADED_AUDIO",
        playbackCapability: "NATIVE_AUDIO",
        processingState: "READY",
        durationSeconds: 180,
      },
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("splits a share into whole cents that add up exactly", () => {
    const parts = splitHostShare(1275, [
      { sharePercent: 50, isLead: true },
      { sharePercent: 30, isLead: false },
      { sharePercent: 20, isLead: false },
    ]);
    expect(parts.map((p) => p.amountCents)).toEqual([638, 382, 255]);
    expect(parts.reduce((n, p) => n + p.amountCents, 0)).toBe(1275);
    const thirds = splitHostShare(100, [
      { sharePercent: 34, isLead: true },
      { sharePercent: 33, isLead: false },
      { sharePercent: 33, isLead: false },
    ]);
    expect(thirds.map((p) => p.amountCents)).toEqual([34, 33, 33]);
  });

  it("needs the lead to be live, and shares that add up to 100", async () => {
    await expect(
      collabs.create(hosts.a.user, { leadPercent: 50, guests: [{ stationId: hosts.b.station, sharePercent: 50 }] }),
    ).rejects.toThrow(/Go live first/);
    leadSession = await goLive(hosts.a);
    await expect(
      collabs.create(hosts.a.user, { leadPercent: 50, guests: [{ stationId: hosts.b.station, sharePercent: 40 }] }),
    ).rejects.toThrow(/add up to 100/);
    await expect(
      collabs.create(hosts.a.user, { leadPercent: 100, guests: [{ stationId: hosts.b.station, sharePercent: 0 }] }),
    ).rejects.toThrow(/whole percent/);
  });

  it("starts only after every guest accepts; changing the split asks again", async () => {
    const state = await collabs.create(hosts.a.user, {
      leadPercent: 40,
      guests: [
        { stationId: hosts.b.station, sharePercent: 30 },
        { stationId: hosts.c.station, sharePercent: 30 },
      ],
    });
    collabId = state.current!.id;
    expect(state.current!.status).toBe("PENDING");
    expect((await collabs.state(hosts.b.user)).invites.map((i) => i.id)).toEqual([collabId]);

    await collabs.accept(hosts.b.user, collabId);
    expect((await collabs.state(hosts.a.user)).current!.status).toBe("PENDING");

    // New numbers: B has to say yes again
    await collabs.updateSplit(hosts.a.user, collabId, {
      leadPercent: 50,
      guests: [
        { stationId: hosts.b.station, sharePercent: 30 },
        { stationId: hosts.c.station, sharePercent: 20 },
      ],
    });
    const members = await prisma.collabMember.findMany({ where: { collabId } });
    expect(members.filter((m) => !m.isLead).every((m) => m.status === "INVITED")).toBe(true);

    // A guest who is live can't join until they end their own live
    const cLive = await goLive(hosts.c);
    await expect(collabs.accept(hosts.c.user, collabId)).rejects.toThrow(/End your own live/);
    await prisma.liveSession.update({ where: { id: cLive }, data: { status: "ENDED", endedAt: new Date() } });

    await collabs.accept(hosts.b.user, collabId);
    const after = await collabs.accept(hosts.c.user, collabId);
    expect(after.current!.status).toBe("ACTIVE");
    expect(after.current!.members.map((m) => m.sharePercent)).toEqual([50, 30, 20]);
  });

  it("guests' station pages use the lead's live, and guests help run its queue", async () => {
    const shared = await sharedLiveForStation(prisma, hosts.b.station);
    expect(shared?.id).toBe(leadSession);
    expect(await sharedLiveForStation(prisma, hosts.d.station)).toBeNull();
    expect((await activeCollabForSession(prisma, leadSession))?.members).toHaveLength(3);

    const mods = new ModeratorsService(prisma, {} as any);
    expect(await mods.isModerator(hosts.a.slug, hosts.c.user)).toEqual({ moderator: true });
    expect(await mods.isModerator(hosts.a.slug, hosts.d.user)).toEqual({ moderator: false });
  });

  it("a paid song sends each host their share and records each host's earning", async () => {
    const pi = await paidSong(1500); // host share 1275
    const event = paidEvent(pi);
    await webhooks.processEvent(event, "{}");
    await webhooks.processEvent(event, "{}"); // Stripe redelivers

    const payment = await prisma.payment.findUniqueOrThrow({ where: { providerPaymentId: pi } });
    const rows = await prisma.collabTransfer.findMany({ where: { paymentId: payment.id } });
    expect(rows.every((r) => r.status === "SENT")).toBe(true);
    const byDest = Object.fromEntries(transfers.map((t) => [t.destination, t.amountCents]));
    expect(byDest).toEqual({ [hosts.a.account]: 638, [hosts.b.account]: 382, [hosts.c.account]: 255 });

    const earned = await prisma.hostEarning.findMany({ where: { paymentId: payment.id } });
    expect(Object.fromEntries(earned.map((e) => [e.hostId, e.hostShareCents]))).toEqual({
      [hosts.a.profile]: 638,
      [hosts.b.profile]: 382,
      [hosts.c.profile]: 255,
    });
    const alloc = await prisma.paymentAllocation.findFirstOrThrow({ where: { paymentId: payment.id } });
    expect(alloc.stripeConnectedAccountDest).toBe(`collab:${collabId}`);
  });

  it("a failed transfer fails the webhook, and the retry sends only what's missing", async () => {
    const pi = await paidSong(1000); // host share 850 → 425 / 255 / 170
    const before = transfers.length;
    failNextFor = hosts.b.account;
    const event = paidEvent(pi);
    await expect(webhooks.processEvent(event, "{}")).rejects.toThrow(/Collab shares not sent/);
    expect(transfers.length).toBe(before + 2);
    await webhooks.processEvent(event, "{}");
    expect(transfers.length).toBe(before + 3);
    const payment = await prisma.payment.findUniqueOrThrow({ where: { providerPaymentId: pi } });
    expect(await prisma.collabTransfer.count({ where: { paymentId: payment.id, status: "SENT" } })).toBe(3);
  });

  it("a refund takes the same part of every host's share back", async () => {
    const payment = await prisma.payment.findFirstOrThrow({ where: { grossAmountCents: 1500, hostUserId: hosts.a.user } });
    const refund = (refundId: string, amount: number, total: number) =>
      ({
        id: `evt_${generateUuidV7()}`,
        type: "charge.refunded",
        data: {
          object: {
            id: `ch_${payment.providerPaymentId}`,
            payment_intent: payment.providerPaymentId,
            amount_refunded: total,
            refunds: { data: [{ id: refundId, amount, status: "succeeded", created: Math.floor(Date.now() / 1000) }] },
          },
        },
      }) as any;

    await webhooks.processEvent(refund(`re_half_${payment.id.slice(-8)}`, 750, 750), "{}");
    const half = await prisma.collabTransfer.findMany({ where: { paymentId: payment.id }, orderBy: { amountCents: "desc" } });
    expect(half.map((t) => t.reversedCents)).toEqual([319, 191, 127]);

    // B's earning shows half their share gone
    const bLive = await earnings.forLive(hosts.b.profile, leadSession);
    expect(bLive.netHostCents).toBeGreaterThan(0);

    await webhooks.processEvent(refund(`re_rest_${payment.id.slice(-8)}`, 750, 1500), "{}");
    const full = await prisma.collabTransfer.findMany({ where: { paymentId: payment.id }, orderBy: { amountCents: "desc" } });
    expect(full.map((t) => t.reversedCents)).toEqual([638, 382, 255]);
    expect(reversals.reduce((n, r) => n + r.amountCents, 0)).toBe(1275);
  });

  it("a guest leaving ends the collab, and their page goes back to their own", async () => {
    await collabs.leave(hosts.c.user, collabId);
    expect((await prisma.collabLive.findUniqueOrThrow({ where: { id: collabId } })).status).toBe("ENDED");
    expect(await sharedLiveForStation(prisma, hosts.b.station)).toBeNull();
    expect(await activeCollabForSession(prisma, leadSession)).toBeNull();
  });
});
