import { BadRequestException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { randomUUID } from "crypto";
import Redis from "ioredis";
import { PrismaClient } from "@platform/database";
import { STREAM_ON_SITE_KEY } from "@platform/validation";
import type { LiveChatMessage, LiveChatState } from "@platform/types";
import { LiveSessionsEventService } from "./live-sessions-event.service";

/**
 * Live chat, for lives the host streams on TheQueue. Messages last for that
 * live only (kept in Redis for a day), and arrive on open pages over the live
 * connection. The host and the station's moderators can delete messages, time
 * people out and clear the chat.
 */
const LIST = (sessionId: string) => `chat:${sessionId}`;
const TIMEOUT = (sessionId: string, userId: string) => `chat:to:${sessionId}:${userId}`;
const RATE = (sessionId: string, userId: string) => `chat:rate:${sessionId}:${userId}`;
const KEEP = 200;
const MAX_LENGTH = 300;
const MIN_GAP_MS = 1500;
const TTL_SECONDS = 24 * 60 * 60;

@Injectable()
export class LiveChatService {
  private readonly logger = new Logger(LiveChatService.name);
  private readonly redis: Redis | null = null;
  /** Without Redis (local development): kept in memory */
  private readonly memory = new Map<string, LiveChatMessage[]>();
  private readonly memoryTimeouts = new Map<string, number>();
  private readonly memoryRate = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly events: LiveSessionsEventService,
  ) {
    const url = process.env.REDIS_URL;
    if (url) {
      this.redis = new Redis(url, { family: 0, maxRetriesPerRequest: 2 });
      this.redis.on("error", (e) => this.logger.warn(`Live chat Redis: ${e.message}`));
    }
  }

  /** The live, whether chat is on for it, and whether this person moderates it */
  private async context(sessionId: string, userId?: string | null) {
    const session = await this.prisma.liveSession.findUnique({
      where: { id: sessionId },
      select: { id: true, status: true, hostId: true, stationId: true },
    });
    if (!session) throw new NotFoundException("Live not found");
    const setting = await this.prisma.stationSetting.findUnique({
      where: { stationId_key: { stationId: session.stationId, key: STREAM_ON_SITE_KEY } },
    });
    const enabled = setting?.value === "true";
    const live = session.status === "LIVE" || session.status === "PAUSED";
    let role: LiveChatMessage["role"] = "viewer";
    if (userId) {
      if (session.hostId === userId) role = "host";
      else if (
        await this.prisma.stationModerator.findUnique({
          where: { stationId_userId: { stationId: session.stationId, userId } },
          select: { id: true },
        })
      ) {
        role = "mod";
      }
    }
    return { session, enabled, live, role };
  }

  async state(sessionId: string, userId?: string | null): Promise<LiveChatState> {
    const { enabled, live, role } = await this.context(sessionId, userId);
    return {
      enabled,
      open: enabled && live,
      canModerate: role === "host" || role === "mod",
      signedIn: Boolean(userId),
      messages: enabled ? await this.recent(sessionId) : [],
    };
  }

  async send(sessionId: string, userId: string, rawText: string): Promise<LiveChatMessage> {
    // Drop invisible control characters, then tidy the spaces
    const text = Array.from(String(rawText ?? ""))
      .filter((ch) => {
        const c = ch.charCodeAt(0);
        return c === 9 || c === 10 || (c >= 32 && c !== 127);
      })
      .join("")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) throw new BadRequestException("Type a message first");
    if (text.length > MAX_LENGTH) throw new BadRequestException(`Keep messages under ${MAX_LENGTH} characters`);
    const { enabled, live, role } = await this.context(sessionId, userId);
    if (!enabled) throw new ForbiddenException("Chat isn't on for this live");
    if (!live) throw new ForbiddenException("The live has ended");

    // Only the host is above the chat's limits
    if (role !== "host") {
      const until = await this.timedOutUntil(sessionId, userId);
      if (until > Date.now()) {
        const mins = Math.ceil((until - Date.now()) / 60_000);
        throw new ForbiddenException(`You're timed out of this chat for ${mins} more minute${mins === 1 ? "" : "s"}`);
      }
      if (!(await this.takeRateSlot(sessionId, userId))) {
        throw new HttpException("Slow down a little", 429);
      }
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { displayName: true, username: true, profile: { select: { profileImageKey: true } } },
    });
    const msg: LiveChatMessage = {
      id: randomUUID(),
      userId,
      name: user?.displayName || user?.username || "Someone",
      username: user?.username ?? null,
      imageKey: (user as { profile?: { profileImageKey?: string | null } | null })?.profile?.profileImageKey ?? null,
      role,
      text,
      at: new Date().toISOString(),
    };
    await this.push(sessionId, msg);
    this.events.emit(sessionId, "chat.message", msg);
    return msg;
  }

  async deleteMessage(sessionId: string, userId: string, messageId: string) {
    await this.assertModerator(sessionId, userId);
    const list = await this.recent(sessionId);
    const keep = list.filter((m) => m.id !== messageId);
    await this.replace(sessionId, keep);
    this.events.emit(sessionId, "chat.deleted", { ids: [messageId] });
    return { success: true };
  }

  /** Time someone out (and take their messages down) */
  async timeout(sessionId: string, userId: string, targetUserId: string, minutes: number) {
    const { session, role } = await this.assertModerator(sessionId, userId);
    if (targetUserId === session.hostId) throw new ForbiddenException("The host can't be timed out");
    if (targetUserId === userId) throw new BadRequestException("You can't time yourself out");
    // Moderators can't time each other out; the host can
    if (role === "mod") {
      const targetIsMod = await this.prisma.stationModerator.findUnique({
        where: { stationId_userId: { stationId: session.stationId, userId: targetUserId } },
        select: { id: true },
      });
      if (targetIsMod) throw new ForbiddenException("Only the host can time out a moderator");
    }
    const mins = Math.min(24 * 60, Math.max(1, Math.round(Number(minutes) || 10)));
    const until = Date.now() + mins * 60_000;
    if (this.redis) await this.redis.set(TIMEOUT(sessionId, targetUserId), String(until), "PX", mins * 60_000);
    else this.memoryTimeouts.set(TIMEOUT(sessionId, targetUserId), until);
    const list = await this.recent(sessionId);
    const removed = list.filter((m) => m.userId === targetUserId).map((m) => m.id);
    await this.replace(
      sessionId,
      list.filter((m) => m.userId !== targetUserId),
    );
    this.events.emit(sessionId, "chat.deleted", { ids: removed });
    return { success: true, minutes: mins };
  }

  async clear(sessionId: string, userId: string) {
    await this.assertModerator(sessionId, userId);
    await this.replace(sessionId, []);
    this.events.emit(sessionId, "chat.cleared", {});
    return { success: true };
  }

  private async assertModerator(sessionId: string, userId: string) {
    const ctx = await this.context(sessionId, userId);
    if (ctx.role !== "host" && ctx.role !== "mod") throw new ForbiddenException("Only the host and moderators can do that");
    return ctx;
  }

  private async recent(sessionId: string): Promise<LiveChatMessage[]> {
    if (!this.redis) return [...(this.memory.get(sessionId) ?? [])];
    try {
      const raw = await this.redis.lrange(LIST(sessionId), 0, KEEP - 1);
      return raw
        .map((r) => {
          try {
            return JSON.parse(r) as LiveChatMessage;
          } catch {
            return null;
          }
        })
        .filter((m): m is LiveChatMessage => Boolean(m))
        .reverse();
    } catch {
      return [];
    }
  }

  private async push(sessionId: string, msg: LiveChatMessage) {
    if (!this.redis) {
      const list = this.memory.get(sessionId) ?? [];
      list.push(msg);
      this.memory.set(sessionId, list.slice(-KEEP));
      return;
    }
    await this.redis
      .multi()
      .lpush(LIST(sessionId), JSON.stringify(msg))
      .ltrim(LIST(sessionId), 0, KEEP - 1)
      .expire(LIST(sessionId), TTL_SECONDS)
      .exec();
  }

  /** Oldest first, as recent() returns them */
  private async replace(sessionId: string, list: LiveChatMessage[]) {
    if (!this.redis) {
      this.memory.set(sessionId, list);
      return;
    }
    const multi = this.redis.multi().del(LIST(sessionId));
    if (list.length) {
      multi.lpush(LIST(sessionId), ...list.map((m) => JSON.stringify(m))).expire(LIST(sessionId), TTL_SECONDS);
    }
    await multi.exec();
  }

  private async timedOutUntil(sessionId: string, userId: string): Promise<number> {
    if (!this.redis) return this.memoryTimeouts.get(TIMEOUT(sessionId, userId)) ?? 0;
    const v = await this.redis.get(TIMEOUT(sessionId, userId)).catch(() => null);
    return v ? Number(v) : 0;
  }

  private async takeRateSlot(sessionId: string, userId: string): Promise<boolean> {
    if (!this.redis) {
      const key = RATE(sessionId, userId);
      const last = this.memoryRate.get(key) ?? 0;
      if (Date.now() - last < MIN_GAP_MS) return false;
      this.memoryRate.set(key, Date.now());
      return true;
    }
    const ok = await this.redis.set(RATE(sessionId, userId), "1", "PX", MIN_GAP_MS, "NX").catch(() => "OK");
    return ok === "OK";
  }
}
