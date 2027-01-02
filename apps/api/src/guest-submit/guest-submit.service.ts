import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { createHmac, randomInt, randomUUID, timingSafeEqual } from "crypto";
import { LiveSessionStatus, PrismaClient, generateUuidV7 } from "@platform/database";
import { ProcessingState, QueueStatus, UploadIntentType } from "@platform/types";
import type { GuestChallenge, GuestFileResult, GuestFileStart, GuestSubmitResult } from "@platform/types";
import {
  GUEST_FILES_KEY,
  GUEST_FILE_LIMIT_MB,
  GUEST_SUBMIT_KEY,
  detectTrackLink,
  type GuestFileInput,
  type GuestSubmitInput,
} from "@platform/validation";
import { Cron, CronExpression } from "@nestjs/schedule";
import { TracksService, type UploadLimits } from "../tracks/tracks.service";
import { SubmissionsService } from "../submissions/submissions.service";
import { SubmissionEligibilityService } from "../submissions/submission-eligibility.service";
import { makeTicket, readTicket } from "./guest-ticket";

const HOUR = 60 * 60 * 1000;
/** Smaller files than members, and a short-lived link that takes only the announced size */
const FILE_LIMITS: UploadLimits = { maxMb: GUEST_FILE_LIMIT_MB, expiresInSeconds: 15 * 60, exactSize: true };
/** Uploads one guest email can start in an hour */
const MAX_FILES_PER_EMAIL = 4;
/** Uploads all guests together can start in an hour, across the site, so nobody can flood the storage */
const MAX_FILES_ON_SITE = 60;
/** Files never sent to a queue are deleted this long after the upload started */
const KEEP_UNSENT_MS = 2 * HOUR;

const WAITING: QueueStatus[] = [QueueStatus.QUEUED, QueueStatus.NEXT, QueueStatus.PLAYING];

/** Why the free line can't take a guest's song right now, in plain words */
const FREE_LINE_REASON: Record<string, string> = {
  ACTIVE_FREE_LIMIT_REACHED: "You already have a song waiting in this free line.",
  TOTAL_FREE_LIMIT_REACHED: "You've used your free songs for this live.",
  TOTAL_FREE_CAPACITY_REACHED: "The free line is full. It opens again as songs play.",
  LINE_FULL: "The free line is full. It opens again as songs play.",
};

/** How long a human-check question stays good */
const CHALLENGE_MS = 15 * 60 * 1000;
/** Anyone filling the form faster than this is a script */
const MIN_FILL_MS = 3000;

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET is not set");
  return "dev-only-guest-secret";
}

const sign = (payload: string) => createHmac("sha256", secret()).update(`guest-check:${payload}`).digest("base64url");

/** A small sum to answer, signed so the server needn't remember it */
export function makeChallenge(now = Date.now()): GuestChallenge {
  const a = randomInt(2, 10);
  const b = randomInt(2, 10);
  const issued = now;
  const payload = `${a + b}.${issued}.${randomUUID()}`;
  return { question: `What is ${a} + ${b}?`, token: `${Buffer.from(payload).toString("base64url")}.${sign(payload)}` };
}

/** Whether the answer matches a token we handed out, in time, and not too fast */
export function checkChallenge(token: string, answer: string, now = Date.now()): "ok" | "wrong" | "expired" | "too-fast" {
  const [b64, mac] = (token ?? "").split(".");
  if (!b64 || !mac) return "wrong";
  const payload = Buffer.from(b64, "base64url").toString("utf8");
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return "wrong";
  const [sum, issuedRaw] = payload.split(".");
  const issued = Number(issuedRaw);
  if (!Number.isFinite(issued) || now - issued > CHALLENGE_MS) return "expired";
  if (now - issued < MIN_FILL_MS) return "too-fast";
  return String(answer ?? "").trim() === sum ? "ok" : "wrong";
}

export const normalizeGuestEmail = (email: string) => email.trim().toLowerCase();

/**
 * Lets people send a song to a host's free line without an account, when
 * the host turns it on: links, and song files when the host allows those too.
 * Only the free line, no payments. Each guest email gets one account behind
 * the scenes that can't sign in, so the host's per-person limits and blocks
 * work as usual.
 */
@Injectable()
export class GuestSubmitService {
  private readonly logger = new Logger(GuestSubmitService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly tracks: TracksService,
    private readonly submissions: SubmissionsService,
    private readonly eligibility: SubmissionEligibilityService,
  ) {}

  /** Whether a station takes guest songs right now (for the station page) */
  async status(slug: string) {
    const station = await this.station(slug);
    const allows = await this.allows(station.id);
    const live = allows.songs ? await this.liveFor(station.id) : null;
    return {
      enabled: allows.songs,
      open: Boolean(live && live.submissionsOpen && live.freeLineOpen),
      files: allows.files,
    };
  }

  async submit(slug: string, input: GuestSubmitInput): Promise<GuestSubmitResult> {
    this.checkHuman(input);
    const { station, live } = await this.openLine(slug);
    if (!detectTrackLink(input.url)) {
      throw new BadRequestException("Paste a link from YouTube, SoundCloud, Spotify, Apple Music or another supported site.");
    }

    const userId = await this.guestUser(input.name, input.email, station.id);
    const track = await this.tracks.createLinkTrack(userId, {
      url: input.url,
      songName: input.songName,
      artistName: input.artistName,
      explicitContent: false,
    });
    const res = await this.submissions.createSubmission(
      userId,
      live.id,
      { sourceTrackId: track.id, noteToHost: input.note?.trim() || undefined },
      `guest:${randomUUID()}`,
    );
    this.logger.log(`Guest song on ${station.slug} (${res?.success === false ? "not sent" : "sent"})`);
    return { success: true, songName: input.songName.trim(), place: await this.placeOf(live.id) };
  }

  // ---------------------------------------------------------------- song files

  /**
   * Step 1: every check that can be made before the file arrives, then a
   * short-lived link that takes this one file.
   */
  async startFile(slug: string, input: GuestFileInput): Promise<GuestFileStart> {
    this.checkHuman(input);
    const { station, live } = await this.openLine(slug, { files: true });
    const userId = await this.guestUser(input.name, input.email, station.id);

    // Better to hear it now than after the upload
    const { free } = await this.eligibility.getEligibility(userId, live.id, null);
    if (!free.available) {
      throw new ConflictException(FREE_LINE_REASON[String(free.reason)] ?? "The free line is closed right now.");
    }
    if (input.sha256) await this.refuseWaiting(live.id, input.sha256.toLowerCase());

    const ticket = (trackId: string, uploadIntentId: string | null) =>
      makeTicket(
        {
          userId,
          liveId: live.id,
          trackId,
          uploadIntentId,
          songName: input.songName,
          artistName: input.artistName,
          note: input.note?.trim() || undefined,
        },
        secret(),
      );

    const same = input.sha256 ? await this.tracks.findSameFile(userId, input.sha256) : null;
    if (same) return { ticket: ticket(same, null), uploadUrl: null };

    await this.checkUploadRoom(userId);
    const upload = await this.tracks.createUploadUrl(
      userId,
      {
        songName: input.songName,
        artistName: input.artistName,
        originalFilename: input.originalFilename,
        mimeType: input.mimeType,
        fileSize: input.fileSize,
        sha256: input.sha256,
        explicitContent: false,
      },
      FILE_LIMITS,
    );
    return { ticket: ticket(upload.trackId, upload.uploadIntentId), uploadUrl: upload.uploadUrl };
  }

  /** Step 2: the file is in storage; check its real size and have it read */
  async fileUploaded(slug: string, rawTicket: string) {
    const t = this.ticket(rawTicket);
    await this.openLine(slug, { files: true, liveId: t.liveId });
    if (t.uploadIntentId) await this.tracks.completeUpload(t.userId, t.trackId, t.uploadIntentId, FILE_LIMITS);
    return { success: true };
  }

  /** Step 3: once the file has been read as a real song, it joins the free line */
  async sendFile(slug: string, rawTicket: string): Promise<GuestFileResult> {
    const t = this.ticket(rawTicket);
    const { station, live } = await this.openLine(slug, { files: true, liveId: t.liveId });
    const key = `guest-file:${t.id}`;
    const sent = async (): Promise<GuestFileResult> => ({
      state: "SENT",
      success: true,
      songName: t.songName,
      place: await this.placeOf(live.id),
    });
    // Asked again after the answer got lost on the way: it's already in
    const done = await this.prisma.apiIdempotencyRecord.findFirst({
      where: { userId: t.userId, idempotencyKey: key, status: "COMPLETED" },
      select: { id: true },
    });
    if (done) return sent();

    const track = await this.songFile(t.trackId, t.userId);
    if (!track) throw new NotFoundException("That upload is gone. Pick the file again.");

    let { id: trackId, durationSeconds } = track;
    let media = track.mediaVersions[0];
    if (track.processingState === ProcessingState.FAILED) {
      // The file is one this guest sent before (their browser couldn't tell us): use that song
      const same = media?.sha256Hash ? await this.tracks.findSameFile(t.userId, media.sha256Hash) : null;
      const earlier = same ? await this.songFile(same, t.userId) : null;
      await this.discard(track.id);
      if (!earlier) throw new BadRequestException("That file isn't a song we can play. Try an MP3, WAV, FLAC, M4A or OGG file.");
      ({ id: trackId, durationSeconds } = earlier);
      media = earlier.mediaVersions[0];
    } else if (track.processingState !== ProcessingState.READY) {
      return { state: "CHECKING" };
    }

    if (station.maxTrackDurationSeconds && durationSeconds > station.maxTrackDurationSeconds) {
      await this.discard(trackId);
      const mins = Math.floor(station.maxTrackDurationSeconds / 60);
      const secs = station.maxTrackDurationSeconds % 60;
      throw new BadRequestException(`This host takes songs up to ${mins}:${String(secs).padStart(2, "0")} long.`);
    }
    if (media?.sha256Hash) await this.refuseWaiting(live.id, media.sha256Hash);

    // A song from an earlier live goes by the name they gave this time
    if (trackId !== t.trackId || !t.uploadIntentId) await this.tracks.rename(t.userId, trackId, t.songName, t.artistName);
    await this.submissions.createSubmission(t.userId, live.id, { sourceTrackId: trackId, noteToHost: t.note }, key);
    if (media) {
      await this.tracks
        .checkSentSong(trackId, media.id)
        .catch((err) => this.logger.warn(`A guest file's checks couldn't start: ${err?.message ?? err}`));
    }
    this.logger.log(`Guest file on ${station.slug} (sent)`);
    return sent();
  }

  /** Every hour: delete files guests uploaded but never sent to a queue */
  @Cron(CronExpression.EVERY_HOUR)
  async deleteUnsentFiles(now: Date = new Date()) {
    const stale = await this.prisma.uploadIntent.findMany({
      where: {
        type: UploadIntentType.TRACK_AUDIO,
        status: { not: "EXPIRED" },
        createdAt: { lt: new Date(now.getTime() - KEEP_UNSENT_MS) },
        user: { isGuest: true },
        track: { submissions: { none: {} } },
      },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: { trackId: true },
    });
    for (const { trackId } of stale) await this.discard(trackId);
    if (stale.length) this.logger.log(`Deleted ${stale.length} guest file(s) that were never sent`);
  }

  private async discard(trackId: string) {
    await this.tracks
      .discardUnsent(trackId)
      // The hourly clean-up tries again
      .catch((err) => this.logger.warn(`A guest file couldn't be deleted: ${err?.message ?? err}`));
  }

  private songFile(trackId: string, userId: string) {
    return this.prisma.track.findFirst({
      where: { id: trackId, userId, deletedAt: null },
      select: {
        id: true,
        durationSeconds: true,
        processingState: true,
        mediaVersions: { orderBy: { versionNumber: "desc" }, take: 1, select: { id: true, sha256Hash: true } },
      },
    });
  }

  /** The same file can't wait in one live twice, whoever sent it */
  private async refuseWaiting(liveId: string, sha256Hash: string) {
    const waiting = await this.prisma.queueEntry.count({
      where: {
        liveSessionId: liveId,
        status: { in: WAITING },
        submission: { sourceTrack: { mediaVersions: { some: { sha256Hash } } } },
      },
    });
    if (waiting) throw new ConflictException("That song is already waiting in this live.");
  }

  private async checkUploadRoom(userId: string) {
    const since = { gt: new Date(Date.now() - HOUR) };
    const [mine, everyone] = await Promise.all([
      this.prisma.uploadIntent.count({ where: { userId, createdAt: since } }),
      this.prisma.uploadIntent.count({ where: { user: { isGuest: true }, createdAt: since } }),
    ]);
    if (mine >= MAX_FILES_PER_EMAIL) {
      throw new HttpException("That's a lot of uploads for one hour. Send a link instead, or make a free account.", 429);
    }
    if (everyone >= MAX_FILES_ON_SITE) {
      this.logger.warn("Guest uploads paused: the site's hourly limit is reached");
      throw new HttpException("Lots of files are coming in right now. Send a link instead, or sign in to upload.", 429);
    }
  }

  private ticket(raw: string) {
    const t = readTicket(raw, secret());
    if (!t) throw new BadRequestException("This upload ran out of time. Pick the file again.");
    return t;
  }

  // ---------------------------------------------------------------- shared checks

  private checkHuman(input: { website?: string; challengeToken: string; challengeAnswer: string }) {
    // Bots fill every field; people never see this one
    if (input.website) throw new BadRequestException("That didn't go through. Try again.");
    const check = checkChallenge(input.challengeToken, input.challengeAnswer);
    if (check === "too-fast") throw new BadRequestException("That was quick! Wait a moment, then send again.");
    if (check === "expired") throw new BadRequestException("The check question timed out. Answer the new one and send again.");
    if (check !== "ok") throw new BadRequestException("That answer isn't right. Try the sum again.");
  }

  /** The station and its live, when the host takes this from guests and the free line is open */
  private async openLine(slug: string, need: { files?: boolean; liveId?: string } = {}) {
    const station = await this.station(slug);
    const allows = await this.allows(station.id);
    if (!allows.songs) throw new ForbiddenException("This host takes songs from signed-in artists only.");
    if (need.files && !allows.files) throw new ForbiddenException("This host takes links without an account, not files. Sign in to upload.");
    const live = await this.liveFor(station.id);
    if (!live || (need.liveId && live.id !== need.liveId)) throw new BadRequestException("The host isn't live right now.");
    if (!live.submissionsOpen || !live.freeLineOpen) {
      throw new BadRequestException("The free line is closed right now.");
    }
    return { station, live };
  }

  /** How many songs wait now that this one joined at the end (null when the host hides the queue) */
  private async placeOf(liveId: string): Promise<number | null> {
    const live = await this.prisma.liveSession.findUnique({
      where: { id: liveId },
      select: { station: { select: { publicQueueVisibilityMode: true } } },
    });
    if (live?.station?.publicQueueVisibilityMode === "HIDE_PUBLIC_QUEUE") return null;
    return this.prisma.queueEntry.count({
      where: { liveSessionId: liveId, status: { in: [QueueStatus.QUEUED, QueueStatus.NEXT] } },
    });
  }

  private async station(slug: string) {
    const station = await this.prisma.station.findFirst({
      where: { slug: (slug ?? "").toLowerCase(), deletedAt: null },
      select: { id: true, slug: true, maxTrackDurationSeconds: true },
    });
    if (!station) throw new NotFoundException("Station not found");
    return station;
  }

  /** What the host takes from people without an account. Files only count while guest songs are on. */
  private async allows(stationId: string): Promise<{ songs: boolean; files: boolean }> {
    const rows = await this.prisma.stationSetting.findMany({
      where: { stationId, key: { in: [GUEST_SUBMIT_KEY, GUEST_FILES_KEY] }, value: "true" },
      select: { key: true },
    });
    const on = new Set(rows.map((r) => r.key));
    const songs = on.has(GUEST_SUBMIT_KEY);
    return { songs, files: songs && on.has(GUEST_FILES_KEY) };
  }

  private liveFor(stationId: string) {
    return this.prisma.liveSession.findFirst({
      where: { stationId, status: { in: [LiveSessionStatus.LIVE, LiveSessionStatus.PAUSED] } },
      orderBy: { startedAt: "desc" },
      select: { id: true, submissionsOpen: true, freeLineOpen: true },
    });
  }

  /** One sign-in-less account per guest email, so limits and blocks follow the person */
  private async guestUser(name: string, email: string, stationId: string): Promise<string> {
    const guestEmail = normalizeGuestEmail(email);
    await this.refuseUnwelcome(guestEmail, stationId);
    const displayName = name.trim().slice(0, 60);
    const existing = await this.prisma.user.findFirst({
      where: { isGuest: true, guestEmail },
      select: { id: true, displayName: true, accountStatus: true },
    });
    if (existing) {
      if (existing.accountStatus !== "ACTIVE") throw new ForbiddenException("Songs from this email can't be sent.");
      if (existing.displayName !== displayName) {
        await this.prisma.user.update({ where: { id: existing.id }, data: { displayName } });
      }
      return existing.id;
    }
    const id = generateUuidV7();
    const handle = `guest-${id.replace(/-/g, "").slice(-12)}`;
    await this.prisma.user.create({
      data: {
        id,
        // Not a real mailbox: guests can't sign in or reset a password
        email: `${handle}@guest.invalid`,
        normalizedEmail: `${handle}@guest.invalid`,
        username: handle,
        normalizedUsername: handle,
        displayName,
        passwordHash: "!guest",
        accountStatus: "ACTIVE",
        emailVerified: false,
        isGuest: true,
        guestEmail,
      },
    });
    return id;
  }

  /** Leaving the account out doesn't get someone past a ban, or past this host's block */
  private async refuseUnwelcome(email: string, stationId: string) {
    const people = await this.prisma.user.findMany({
      where: { OR: [{ normalizedEmail: email }, { isGuest: true, guestEmail: email }] },
      select: { id: true, accountStatus: true },
    });
    const shutOut = people.some((p) => p.accountStatus === "BANNED" || p.accountStatus === "SUSPENDED");
    const blocked =
      people.length > 0 &&
      (await this.prisma.stationBlockedUser.count({
        where: { stationId, blockedUserId: { in: people.map((p) => p.id) } },
      })) > 0;
    if (shutOut || blocked) throw new ForbiddenException("Songs from this email can't be sent.");
  }
}
