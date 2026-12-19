import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { createHmac, randomInt, randomUUID, timingSafeEqual } from "crypto";
import { LiveSessionStatus, PrismaClient, generateUuidV7 } from "@platform/database";
import type { GuestChallenge, GuestSubmitResult } from "@platform/types";
import { GUEST_SUBMIT_KEY, detectTrackLink, type GuestSubmitInput } from "@platform/validation";
import { TracksService } from "../tracks/tracks.service";
import { SubmissionsService } from "../submissions/submissions.service";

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
 * the host turns it on. Only links (no uploads) and only the free line: no
 * payments. Each guest email gets one account behind the scenes that can't
 * sign in, so the host's per-person limits and blocks work as usual.
 */
@Injectable()
export class GuestSubmitService {
  private readonly logger = new Logger(GuestSubmitService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly tracks: TracksService,
    private readonly submissions: SubmissionsService,
  ) {}

  /** Whether a station takes guest songs right now (for the station page) */
  async status(slug: string) {
    const station = await this.station(slug);
    const enabled = await this.enabled(station.id);
    const live = enabled ? await this.liveFor(station.id) : null;
    return {
      enabled,
      open: Boolean(live && live.submissionsOpen && live.freeLineOpen),
    };
  }

  async submit(slug: string, input: GuestSubmitInput): Promise<GuestSubmitResult> {
    // Bots fill every field; people never see this one
    if (input.website) throw new BadRequestException("That didn't go through. Try again.");
    const check = checkChallenge(input.challengeToken, input.challengeAnswer);
    if (check === "too-fast") throw new BadRequestException("That was quick! Wait a moment, then send again.");
    if (check === "expired") throw new BadRequestException("The check question timed out. Answer the new one and send again.");
    if (check !== "ok") throw new BadRequestException("That answer isn't right. Try the sum again.");

    const station = await this.station(slug);
    if (!(await this.enabled(station.id))) {
      throw new ForbiddenException("This host takes songs from signed-in artists only.");
    }
    const live = await this.liveFor(station.id);
    if (!live) throw new BadRequestException("The host isn't live right now.");
    if (!live.submissionsOpen || !live.freeLineOpen) {
      throw new BadRequestException("The free line is closed right now.");
    }
    if (!detectTrackLink(input.url)) {
      throw new BadRequestException("Paste a link from YouTube, SoundCloud, Spotify, Apple Music or another supported site.");
    }

    const userId = await this.guestUser(input.name, input.email);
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
    return { success: true, songName: input.songName.trim() };
  }

  private async station(slug: string) {
    const station = await this.prisma.station.findFirst({
      where: { slug: (slug ?? "").toLowerCase(), deletedAt: null },
      select: { id: true, slug: true },
    });
    if (!station) throw new NotFoundException("Station not found");
    return station;
  }

  private async enabled(stationId: string) {
    const row = await this.prisma.stationSetting.findUnique({
      where: { stationId_key: { stationId, key: GUEST_SUBMIT_KEY } },
    });
    return row?.value === "true";
  }

  private liveFor(stationId: string) {
    return this.prisma.liveSession.findFirst({
      where: { stationId, status: { in: [LiveSessionStatus.LIVE, LiveSessionStatus.PAUSED] } },
      orderBy: { startedAt: "desc" },
      select: { id: true, submissionsOpen: true, freeLineOpen: true },
    });
  }

  /** One sign-in-less account per guest email, so limits and blocks follow the person */
  private async guestUser(name: string, email: string): Promise<string> {
    const guestEmail = normalizeGuestEmail(email);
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
}
