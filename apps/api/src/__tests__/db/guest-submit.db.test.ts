/**
 * Real-database test of songs sent without an account (guests).
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { GuestSubmitService, makeChallenge } from "../../guest-submit/guest-submit.service";
import { TracksService } from "../../tracks/tracks.service";
import { TrackRepository } from "../../tracks/track.repository";
import { TrackMediaRepository } from "../../tracks/track-media.repository";
import { UploadIntentRepository } from "../../tracks/intents/upload-intent.repository";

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
    guests = new GuestSubmitService(prisma, tracks as any, submissions as any, {} as any);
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
    expect(await guests.status(slug)).toEqual({ enabled: false, open: false, files: false });
    await expect(guests.submit(slug, form())).rejects.toThrow(/signed-in artists only/);
    expect(submissions.createSubmission).not.toHaveBeenCalled();
  });

  it("sends a guest's link to the free line, with one sign-in-less account per email", async () => {
    await prisma.stationSetting.create({ data: { id: generateUuidV7(), stationId: ids.station, key: "guestSubmit.enabled", value: "true" } });
    expect(await guests.status(slug)).toEqual({ enabled: true, open: true, files: false });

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

  describe("song files", () => {
    const stored = new Map<string, number>();
    const storage = {
      createPresignedUpload: vi.fn(async (_f: string, name: string, _m: string, _s: number, bytes?: number) => ({
        url: `https://storage.test/${name}`,
        objectKey: `tracks/audio/${generateUuidV7()}-${name}`,
        expiresAt: new Date(),
        bytes,
      })),
      headObject: vi.fn(async (key: string) => (stored.has(key) ? { contentLength: stored.get(key)!, contentType: "audio/mpeg" } : null)),
      deleteObject: vi.fn(async (key: string) => void stored.delete(key)),
    };
    const queue = { enqueueExtractAudioMetadata: vi.fn(async () => {}), enqueueCheckSentSong: vi.fn(async () => {}) };
    const room = { free: { available: true, reason: "AVAILABLE" } as { available: boolean; reason: string } };
    let files: GuestSubmitService;
    let n = 0;
    const MB = 1024 * 1024;
    const hash = () => String(++n).padStart(64, "0");

    /** Stands in for the real one: puts the song in the live's free line, once per key */
    const queued = vi.fn(async (userId: string, live: string, dto: any, key: string) => {
      await prisma.submission.create({
        data: {
          id: generateUuidV7(),
          submittingUserId: userId,
          sourceTrackId: dto.sourceTrackId,
          liveSessionId: live,
          queueEntry: { create: { id: generateUuidV7(), liveSessionId: live, status: "QUEUED", sortOrder: ++n } },
        },
      });
      await prisma.apiIdempotencyRecord.create({
        data: { id: generateUuidV7(), userId, idempotencyKey: key, operationPath: "x", requestFingerprint: "x", status: "COMPLETED", expiresAt: new Date(Date.now() + 1000) },
      });
    });

    const fileForm = (extra: Record<string, unknown> = {}) => {
      const { url: _url, ...rest } = form();
      return { ...rest, email: `file-${++n}-${email}`, originalFilename: "song.mp3", mimeType: "audio/mpeg", fileSize: 5 * MB, sha256: hash(), ...extra } as any;
    };
    const intentOf = (ticket: string) =>
      prisma.uploadIntent.findUniqueOrThrow({
        where: { id: JSON.parse(Buffer.from(ticket.split(".")[0]!, "base64url").toString()).uploadIntentId },
      });
    /** The browser's upload landing in storage */
    const land = async (ticket: string, bytes = 5 * MB) => void stored.set((await intentOf(ticket)).objectKey, bytes);
    /** The worker having read the file */
    const read = async (ticket: string, data: { state?: string; seconds?: number; sha256: string }) => {
      const { trackId } = await intentOf(ticket);
      const state = (data.state ?? "READY") as any;
      await prisma.trackMediaVersion.updateMany({
        where: { trackId },
        data: { processingState: state, sha256Hash: data.sha256, isCurrent: state === "READY", durationSeconds: data.seconds ?? 180 },
      });
      await prisma.track.update({ where: { id: trackId }, data: { processingState: state, durationSeconds: data.seconds ?? 180 } });
      return trackId;
    };
    const upload = async (f: any, data: { state?: string; seconds?: number } = {}) => {
      const { ticket } = await files.startFile(slug, f);
      await land(ticket);
      await files.fileUploaded(slug, ticket);
      return { ticket, trackId: await read(ticket, { sha256: f.sha256, ...data }) };
    };

    beforeAll(async () => {
      const real = new TracksService(
        new TrackRepository(prisma),
        new TrackMediaRepository(prisma),
        {} as any,
        new UploadIntentRepository(prisma),
        storage as any,
        queue as any,
        prisma,
      );
      files = new GuestSubmitService(prisma, real, { createSubmission: queued } as any, { getEligibility: async () => room } as any);
      await prisma.liveSession.update({ where: { id: ids.session }, data: { freeLineOpen: true } });
      await prisma.station.update({ where: { id: ids.station }, data: { maxTrackDurationSeconds: 300 } });
    });

    it("stay off when the host only takes links, and with guest songs off altogether", async () => {
      await expect(files.startFile(slug, fileForm())).rejects.toThrow(/links without an account, not files/);
      await prisma.stationSetting.create({ data: { id: generateUuidV7(), stationId: ids.station, key: "guestSubmit.files", value: "true" } });
      expect(await files.status(slug)).toEqual({ enabled: true, open: true, files: true });
      const songs = { stationId_key: { stationId: ids.station, key: "guestSubmit.enabled" } };
      await prisma.stationSetting.update({ where: songs, data: { value: "false" } });
      expect(await files.status(slug)).toEqual({ enabled: false, open: false, files: false });
      await expect(files.startFile(slug, fileForm())).rejects.toThrow(/signed-in artists only/);
      await prisma.stationSetting.update({ where: songs, data: { value: "true" } });
    });

    it("go from upload to the free line, and a repeated answer doesn't send it twice", async () => {
      const f = fileForm({ songName: "My File" });
      const { ticket, uploadUrl } = await files.startFile(slug, f);
      expect(uploadUrl).toContain("song.mp3");
      // A 15-minute link for exactly this many bytes
      expect(storage.createPresignedUpload.mock.calls.at(-1)!.slice(3)).toEqual([900, 5 * MB]);
      await land(ticket);
      await files.fileUploaded(slug, ticket);
      expect(await files.sendFile(slug, ticket)).toEqual({ state: "CHECKING" });
      await read(ticket, { sha256: f.sha256 });
      const before = queued.mock.calls.length;
      expect(await files.sendFile(slug, ticket)).toMatchObject({ state: "SENT", songName: "My File", place: 1 });
      expect(await files.sendFile(slug, ticket)).toMatchObject({ state: "SENT" });
      expect(queued.mock.calls.length).toBe(before + 1);
      expect(queue.enqueueCheckSentSong).toHaveBeenCalledTimes(1);

      // Someone else's email, the same file, while it waits
      await expect(files.startFile(slug, fileForm({ sha256: f.sha256 }))).rejects.toThrow(/already waiting/);
      // Once it has played, the same person doesn't upload it again
      await prisma.queueEntry.updateMany({ where: { liveSessionId: ids.session }, data: { status: "MOVED_TO_HISTORY" } });
      const again = await files.startFile(slug, fileForm({ email: f.email, sha256: f.sha256, songName: "New name" }));
      expect(again.uploadUrl).toBeNull();
      expect(await files.sendFile(slug, again.ticket)).toMatchObject({ state: "SENT", songName: "New name" });
      await prisma.queueEntry.updateMany({ where: { liveSessionId: ids.session }, data: { status: "MOVED_TO_HISTORY" } });
    });

    it("turn away big files, other kinds, bad tickets and people with no room in the line", async () => {
      await expect(files.startFile(slug, fileForm({ fileSize: 51 * MB }))).rejects.toThrow(/50 MB or smaller/);
      await expect(files.startFile(slug, fileForm({ mimeType: "video/mp4" }))).rejects.toThrow(/Unsupported audio/);
      await expect(files.startFile(slug, fileForm({ challengeAnswer: "999" }))).rejects.toThrow(/isn't right/);
      await expect(files.sendFile(slug, "made.up")).rejects.toThrow(/ran out of time/);
      room.free = { available: false, reason: "TOTAL_FREE_LIMIT_REACHED" };
      await expect(files.startFile(slug, fileForm())).rejects.toThrow(/used your free songs/);
      room.free = { available: true, reason: "AVAILABLE" };
      // What lands is measured too, whatever the form said
      const { ticket } = await files.startFile(slug, fileForm());
      await land(ticket, 60 * MB);
      await expect(files.fileUploaded(slug, ticket)).rejects.toThrow(/50 MB or smaller/);
    });

    it("delete a file that isn't a song or is too long for the host", async () => {
      for (const [data, message] of [
        [{ state: "FAILED" }, /isn't a song/],
        [{ seconds: 301 }, /up to 5:00/],
      ] as const) {
        const { ticket, trackId } = await upload(fileForm(), data);
        const key = (await intentOf(ticket)).objectKey;
        await expect(files.sendFile(slug, ticket)).rejects.toThrow(message);
        expect(stored.has(key)).toBe(false);
        expect((await prisma.track.findUniqueOrThrow({ where: { id: trackId } })).deletedAt).not.toBeNull();
      }
    });

    it("don't get a banned or blocked person in", async () => {
      const person = (mail: string, accountStatus: string) => {
        const id = generateUuidV7();
        return prisma.user.create({
          data: { id, email: mail, normalizedEmail: mail, username: id.slice(-10), normalizedUsername: id.slice(-10), displayName: "P", passwordHash: "x", accountStatus: accountStatus as any },
        });
      };
      const banned = `banned-${email}`;
      const blocked = `blocked-${email}`;
      await person(banned, "BANNED");
      const b = await person(blocked, "ACTIVE");
      await prisma.stationBlockedUser.create({ data: { id: generateUuidV7(), stationId: ids.station, blockedUserId: b.id } as any });
      for (const mail of [banned, blocked]) {
        await expect(files.startFile(slug, fileForm({ email: mail }))).rejects.toThrow(/can't be sent/);
        await expect(files.submit(slug, form({ email: mail }))).rejects.toThrow(/can't be sent/);
      }
    });

    it("stop after a few uploads an hour from one email", async () => {
      const mail = `busy-${email}`;
      for (let i = 0; i < 4; i++) await files.startFile(slug, fileForm({ email: mail }));
      await expect(files.startFile(slug, fileForm({ email: mail }))).rejects.toThrow(/a lot of uploads/);
    });

    it("are deleted after two hours when nobody sent them, and kept when they're in a queue", async () => {
      const left = await upload(fileForm());
      const sentOne = await upload(fileForm());
      await files.sendFile(slug, sentOne.ticket);
      const [leftKey, sentKey] = [(await intentOf(left.ticket)).objectKey, (await intentOf(sentOne.ticket)).objectKey];
      await files.deleteUnsentFiles(new Date(Date.now() + 60 * 60_000));
      expect(stored.has(leftKey)).toBe(true);
      await files.deleteUnsentFiles(new Date(Date.now() + 3 * 60 * 60_000));
      expect([stored.has(leftKey), stored.has(sentKey)]).toEqual([false, true]);
    });
  });
});
