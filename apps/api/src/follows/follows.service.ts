import { BadRequestException, Inject, Injectable, Logger, NotFoundException, Optional } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { LiveSessionStatus, PrismaClient, StationStatus, generateUuidV7 } from "@platform/database";
import type {
  AppNotification,
  FollowStatus,
  FollowedStation,
  NotificationsResponse,
  ScheduleSlot,
  ScheduleSlotInput,
} from "@platform/types";
import type { MailDeliveryService } from "../mail/mail.interface";
import { ImagesService } from "../storage/images.service";
import { MAX_SLOTS, isValidTimeZone, parseDate, soonestStart, todayIn, upcomingStart } from "./schedule-time";

const ON_AIR = [LiveSessionStatus.LIVE, LiveSessionStatus.PAUSED];
/** A host who restarts within this long doesn't alert followers again */
export const RESTART_QUIET_MS = 30 * 60 * 1000;
/** Followers get a reminder this long before a scheduled live */
export const REMINDER_LEAD_MS = 15 * 60 * 1000;
const KEEP_NOTIFICATIONS_DAYS = 30;

const VISIBLE_STATION = {
  deletedAt: null,
  isPublicVisible: true,
  status: { not: StationStatus.ARCHIVED },
};

const imageUrl = (key: string | null | undefined) =>
  !key ? null : /^(https?:)?\/\//.test(key) || key.startsWith("/") ? key : `/api/v1/media/image/${key}`;

type StoredSlot = {
  id: string;
  dayOfWeek: number;
  startMinute: number;
  durationMinutes: number;
  timeZone: string;
  title: string | null;
  oneOffDate?: string | null;
  description?: string | null;
  posterImageKey?: string | null;
};

/** A stored slot as the public sees it, or null for a one-off show that's over */
export function toSlot(s: StoredSlot, now = new Date()): ScheduleSlot | null {
  const next = upcomingStart(s, now);
  if (!next) return null;
  return {
    id: s.id,
    dayOfWeek: s.dayOfWeek,
    startMinute: s.startMinute,
    durationMinutes: s.durationMinutes,
    timeZone: s.timeZone,
    title: s.title,
    nextStartsAt: next.toISOString(),
    date: s.oneOffDate ?? null,
    description: s.oneOffDate ? (s.description ?? null) : null,
    posterImageKey: s.oneOffDate ? (s.posterImageKey ?? null) : null,
    posterUrl: s.oneOffDate ? imageUrl(s.posterImageKey) : null,
  };
}

/** Checks a host's weekly schedule before saving it */
export function cleanSchedule(slots: ScheduleSlotInput[], timeZone: string, now = new Date()) {
  if (!Array.isArray(slots)) throw new BadRequestException("Send a list of times");
  if (slots.length > MAX_SLOTS) throw new BadRequestException(`Up to ${MAX_SLOTS} shows`);
  if (!isValidTimeZone(timeZone)) throw new BadRequestException("Unknown time zone");
  return slots.map((s) => {
    // A one-off show: the date sets the day of the week
    let oneOffDate: string | null = null;
    let day = Number(s.dayOfWeek);
    if (s.date) {
      const d = parseDate(String(s.date));
      if (!d) throw new BadRequestException("Pick a real date for the one-off show");
      oneOffDate = String(s.date);
      if (oneOffDate < todayIn(timeZone, now)) throw new BadRequestException("A one-off show can't be in the past");
      day = new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
    }
    const start = Number(s.startMinute);
    const length = Number(s.durationMinutes);
    if (!Number.isInteger(day) || day < 0 || day > 6) throw new BadRequestException("Pick a day of the week");
    if (!Number.isInteger(start) || start < 0 || start > 1439) throw new BadRequestException("Pick a start time");
    if (!Number.isInteger(length) || length < 15 || length > 12 * 60) {
      throw new BadRequestException("Lives are 15 minutes to 12 hours");
    }
    const title = (s.title ?? "").trim().slice(0, 60) || null;
    // Events (one-off shows) can also have a description and a poster
    const description = oneOffDate ? (s.description ?? "").trim().slice(0, 500) || null : null;
    const posterImageKey = oneOffDate ? (s.posterImageKey ?? "").trim() || null : null;
    return { dayOfWeek: day, startMinute: start, durationMinutes: length, title, timeZone, oneOffDate, description, posterImageKey };
  });
}

@Injectable()
export class FollowsService {
  private readonly logger = new Logger(FollowsService.name);

  constructor(
    private readonly prisma: PrismaClient,
    @Optional() @Inject("MailDeliveryService") private readonly mail?: MailDeliveryService,
    @Optional() private readonly images?: ImagesService,
  ) {}

  private async stationBySlug(hostname: string) {
    const slug = (hostname ?? "").trim().toLowerCase();
    const station = await this.prisma.station.findFirst({ where: { slug, ...VISIBLE_STATION } });
    if (!station) throw new NotFoundException("Station not found");
    return station;
  }

  // ---------------------------------------------------------------- follows

  async status(hostname: string, userId: string | null): Promise<FollowStatus> {
    const station = await this.stationBySlug(hostname);
    const [followerCount, mine] = await Promise.all([
      this.prisma.stationFollow.count({ where: { stationId: station.id } }),
      userId ? this.prisma.stationFollow.findUnique({ where: { userId_stationId: { userId, stationId: station.id } } }) : null,
    ]);
    return { following: Boolean(mine), emailAlerts: Boolean(mine?.emailAlerts), followerCount };
  }

  async follow(hostname: string, userId: string, emailAlerts?: boolean): Promise<FollowStatus> {
    const station = await this.stationBySlug(hostname);
    const host = await this.prisma.hostProfile.findUnique({ where: { id: station.hostId }, select: { userId: true } });
    if (host?.userId === userId) throw new BadRequestException("You can't follow your own station");
    await this.prisma.stationFollow.upsert({
      where: { userId_stationId: { userId, stationId: station.id } },
      create: { id: generateUuidV7(), userId, stationId: station.id, emailAlerts: Boolean(emailAlerts) },
      update: emailAlerts === undefined ? {} : { emailAlerts },
    });
    return this.status(hostname, userId);
  }

  async unfollow(hostname: string, userId: string): Promise<FollowStatus> {
    const station = await this.stationBySlug(hostname);
    await this.prisma.stationFollow.deleteMany({ where: { userId, stationId: station.id } });
    return this.status(hostname, userId);
  }

  async following(userId: string, now = new Date()): Promise<FollowedStation[]> {
    const rows = await this.prisma.stationFollow.findMany({
      where: { userId, station: VISIBLE_STATION },
      orderBy: { createdAt: "desc" },
      include: {
        station: {
          include: {
            host: { select: { publicHostName: true } },
            scheduleSlots: true,
            liveSessions: { where: { status: { in: ON_AIR } }, select: { id: true }, take: 1 },
          },
        },
      },
    });
    const items = rows.map((r) => {
      const next = soonestStart(r.station.scheduleSlots, now);
      return {
        stationId: r.station.id,
        slug: r.station.slug,
        stationName: r.station.stationName,
        hostName: r.station.host.publicHostName,
        avatarUrl: imageUrl(r.station.profileImageKey),
        isLive: r.station.liveSessions.length > 0,
        emailAlerts: r.emailAlerts,
        nextStartsAt: next ? next.toISOString() : null,
      };
    });
    // Live first, then whoever is on soonest
    return items.sort(
      (a, b) =>
        Number(b.isLive) - Number(a.isLive) ||
        (a.nextStartsAt ?? "9").localeCompare(b.nextStartsAt ?? "9"),
    );
  }

  // ----------------------------------------------------------- notifications

  async notifications(userId: string): Promise<NotificationsResponse> {
    const [rows, unread] = await Promise.all([
      this.prisma.userNotification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 30 }),
      this.prisma.userNotification.count({ where: { userId, readAt: null } }),
    ]);
    return {
      unread,
      items: rows.map(
        (n): AppNotification => ({
          id: n.id,
          kind: n.kind,
          title: n.title,
          body: n.body,
          url: n.url,
          read: Boolean(n.readAt),
          createdAt: n.createdAt.toISOString(),
        }),
      ),
    };
  }

  async markRead(userId: string, id?: string) {
    await this.prisma.userNotification.updateMany({
      where: { userId, readAt: null, ...(id ? { id } : {}) },
      data: { readAt: new Date() },
    });
    return { success: true };
  }

  /** In-app notification for every follower; email too for those who asked */
  private async notifyFollowers(
    station: { id: string; slug: string; hostId: string },
    kind: "WENT_LIVE" | "SCHEDULE_REMINDER",
    title: string,
    body: string,
    email: { subject: string; message: string } | null,
  ) {
    const host = await this.prisma.hostProfile.findUnique({ where: { id: station.hostId }, select: { userId: true } });
    const followers = await this.prisma.stationFollow.findMany({
      where: { stationId: station.id, userId: host ? { not: host.userId } : undefined, user: { deletedAt: null } },
      select: { userId: true, emailAlerts: true, user: { select: { email: true, emailVerified: true } } },
    });
    if (followers.length === 0) return 0;
    const url = `/${station.slug}`;
    await this.prisma.userNotification.createMany({
      data: followers.map((f) => ({
        id: generateUuidV7(),
        userId: f.userId,
        kind,
        stationId: station.id,
        title: title.slice(0, 120),
        body: body.slice(0, 240),
        url,
      })),
    });
    if (email && this.mail) {
      for (const f of followers.filter((x) => x.emailAlerts && x.user.emailVerified)) {
        await this.mail
          .sendNotice(f.user.email, email.subject, email.message, url, "Open the station")
          .catch((e) => this.logger.warn(`Alert email to a follower failed: ${e}`));
      }
    }
    return followers.length;
  }

  /**
   * Tells followers a host just went live. Skipped when the host restarts a
   * live they ended a few minutes ago, so followers aren't alerted twice.
   */
  async notifyWentLive(stationId: string, liveTitle: string, now = new Date()) {
    const station = await this.prisma.station.findUnique({
      where: { id: stationId },
      include: { host: { select: { publicHostName: true } } },
    });
    if (!station) return 0;
    const recent = await this.prisma.liveSession.findFirst({
      where: { stationId, status: LiveSessionStatus.ENDED, endedAt: { gte: new Date(now.getTime() - RESTART_QUIET_MS) } },
      select: { id: true },
    });
    if (recent) return 0;
    const name = station.host.publicHostName || station.stationName;
    return this.notifyFollowers(
      station,
      "WENT_LIVE",
      `${name} is live`,
      liveTitle ? `“${liveTitle}”. Submit your songs now.` : "Submit your songs now.",
      { subject: `${name} is live on TheQueue`, message: `${name} just went live${liveTitle ? `: “${liveTitle}”` : ""}. Submit your songs now.` },
    );
  }

  // --------------------------------------------------------------- schedules

  async schedule(stationId: string, now = new Date()): Promise<ScheduleSlot[]> {
    const slots = await this.prisma.stationScheduleSlot.findMany({ where: { stationId } });
    return slots
      .map((s) => toSlot(s, now))
      .filter((s): s is ScheduleSlot => s !== null)
      .sort((a, b) => a.nextStartsAt.localeCompare(b.nextStartsAt));
  }

  /** Replaces the host's schedule (weekly times and events). `userId` owns any event posters. */
  async setSchedule(stationId: string, slots: ScheduleSlotInput[], timeZone: string, userId?: string) {
    const clean = cleanSchedule(slots, timeZone);
    // A poster has to be a picture this host uploaded for an event
    for (const s of clean) {
      if (!s.posterImageKey) continue;
      if (!this.images || !userId) throw new BadRequestException("Posters can't be saved right now");
      s.posterImageKey = await this.images.assertOwnedImage(userId, "event-poster", s.posterImageKey);
    }
    await this.prisma.$transaction([
      this.prisma.stationScheduleSlot.deleteMany({ where: { stationId } }),
      this.prisma.stationScheduleSlot.createMany({
        data: clean.map((s) => ({ id: generateUuidV7(), stationId, ...s })),
      }),
    ]);
    return this.schedule(stationId);
  }

  /** Every 5 minutes: remind followers about lives starting in the next 15 */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async sendScheduleReminders(now = new Date()) {
    try {
      const slots = await this.prisma.stationScheduleSlot.findMany({
        where: { station: VISIBLE_STATION },
        include: {
          station: {
            include: {
              host: { select: { publicHostName: true } },
              liveSessions: { where: { status: { in: ON_AIR } }, select: { id: true }, take: 1 },
            },
          },
        },
      });
      let sent = 0;
      for (const slot of slots) {
        const next = upcomingStart(slot, now);
        if (!next) continue;
        const lead = next.getTime() - now.getTime();
        if (lead <= 0 || lead > REMINDER_LEAD_MS) continue;
        if (slot.lastReminderFor && slot.lastReminderFor.getTime() === next.getTime()) continue;
        // Claim this occurrence first, so two servers never both send it
        const claimed = await this.prisma.stationScheduleSlot.updateMany({
          where: { id: slot.id, OR: [{ lastReminderFor: null }, { lastReminderFor: { not: next } }] },
          data: { lastReminderFor: next },
        });
        if (claimed.count === 0 || slot.station.liveSessions.length > 0) continue;
        const name = slot.station.host.publicHostName || slot.station.stationName;
        const mins = Math.max(1, Math.round(lead / 60000));
        sent += await this.notifyFollowers(
          slot.station,
          "SCHEDULE_REMINDER",
          `${name} goes live in ${mins} min`,
          slot.title ? `${slot.oneOffDate ? "Event: " : ""}“${slot.title}”. Get your songs ready.` : "Get your songs ready.",
          null,
        );
      }
      // Tidy old notifications
      await this.prisma.userNotification.deleteMany({
        where: { createdAt: { lt: new Date(now.getTime() - KEEP_NOTIFICATIONS_DAYS * 86_400_000) } },
      });
      if (sent) this.logger.log(`Sent ${sent} schedule reminders`);
    } catch (e) {
      this.logger.error(`Schedule reminders failed: ${e}`);
    }
  }
}
