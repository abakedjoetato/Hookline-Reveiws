/**
 * Real-database test of songs sent without an account (guests).
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { GuestSubmitService, makeChallenge } from "../../guest-submit/guest-submit.service";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

run("Guest submissions (real Postgres)", () => {
  let prisma: PrismaClient;
  let guests: GuestSubmitService;
  const tracks = { createLinkTrack: vi.fn(async () => ({ id: "t1" })) };
  const submissions = { createSubmission: vi.fn(async () => ({ success: true })) };
  const ids = { hostUser: generateUuidV7(), hostProfile: generateUuidV7(), station: generateUuidV7(), session: generateUuidV7() };
  const slug = `guest-${ids.station.slice(-8)}`;
  const email = `fan-${ids.station.slice(-6)}@example.com`;

  /** A form as a person fills it: the check was handed out 5 seconds ago */
  const form = (extra: Record<string, unknown> = {}) => {
    const c = makeChallenge(Date.now() - 5000);
    const [a, b] = c.question.match(/\d+/g)!.map(Number);
    return {
      name: "Fan One",
      email,
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      songName: "Guest Song",
      artistName: "Guest Artist",
      challengeToken: c.token,
      challengeAnswer: String(a! + b!),
      ...extra,
    } as any;
  };

  beforeAll(async () => {
    prisma = new PrismaClient({ connectionString: url });
    guests = new GuestSubmitService(prisma, tracks as any, submissions as any);
    await prisma.user.create({
      data: {
        id: ids.hostUser,
        email: `host-${ids.hostUser}@test.local`,
        normalizedEmail: `host-${ids.hostUser}@test.local`,
        username: `host-${ids.hostUser.slice(-8)}`,
        normalizedUsername: `host-${ids.hostUser.slice(-8)}`,
        displayName: "host",
        passwordHash: "x",
        accountStatus: "ACTIVE",
      },
    });
    await prisma.hostProfile.create({
      data: {
        id: ids.hostProfile,
        userId: ids.hostUser,
        publicHostName: "Guest Host",
        normalizedHostName: "guest host",
        country: "CA",
        hostSlug: `host-${ids.hostProfile.slice(-8)}`,
        normalizedHostSlug: `host-${ids.hostProfile.slice(-8)}`,
      },
    });
    await prisma.station.create({
      data: { id: ids.station, hostId: ids.hostProfile, stationName: "Guest Station", normalizedStationName: "guest station", slug },
    });
    await prisma.liveSession.create({
      data: {
        id: ids.session,
        stationId: ids.station,
        hostId: ids.hostUser,
        status: "LIVE",
        liveTitle: "Guests night",
        startedAt: new Date(),
        primaryStreamingPlatform: "TIKTOK",
        savedProfileUrlSnapshot: "https://tiktok.com/@host",
        submissionsOpen: true,
        freeLineOpen: true,
      },
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("is off until the host turns it on", async () => {
    expect(await guests.status(slug)).toEqual({ enabled: false, open: false });
    await expect(guests.submit(slug, form())).rejects.toThrow(/signed-in artists only/);
    expect(submissions.createSubmission).not.toHaveBeenCalled();
  });

  it("sends a guest's link to the free line, with one sign-in-less account per email", async () => {
    await prisma.stationSetting.create({ data: { id: generateUuidV7(), stationId: ids.station, key: "guestSubmit.enabled", value: "true" } });
    expect(await guests.status(slug)).toEqual({ enabled: true, open: true });

    await guests.submit(slug, form());
    await guests.submit(slug, form({ email: email.toUpperCase(), name: "Fan 1" }));
    const users = await prisma.user.findMany({ where: { guestEmail: email } });
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ isGuest: true, displayName: "Fan 1", passwordHash: "!guest" });
    expect(users[0]!.email.endsWith("@guest.invalid")).toBe(true);
    // Free line only: no tier is ever passed
    const call = (submissions.createSubmission.mock.calls as any[])[0];
    expect(call[0]).toBe(users[0]!.id);
    expect(call[1]).toBe(ids.session);
    expect(call[2]).toEqual({ sourceTrackId: "t1", noteToHost: undefined });
  });

  it("turns away bots, wrong answers and a closed free line", async () => {
    await expect(guests.submit(slug, form({ website: "spam.example" }))).rejects.toThrow();
    await expect(guests.submit(slug, form({ challengeAnswer: "999" }))).rejects.toThrow(/isn't right/);
    await prisma.liveSession.update({ where: { id: ids.session }, data: { freeLineOpen: false } });
    await expect(guests.submit(slug, form())).rejects.toThrow(/free line is closed/);
  });
});
