import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import Redis from "ioredis";
import { LiveSessionsEventService, type QueueChangeReason } from "./live-sessions-event.service";

/** Must match apps/worker/src/live-notify.ts */
const LIVE_EVENTS_CHANNEL = "thequeue:live-events";
const WORKER_REASONS = new Set<QueueChangeReason>(["artwork-ready", "ai-flag", "sound-check", "song-ready"]);

/**
 * Passes the worker's live messages (a waiting song's artwork, file or AI
 * flag is ready) on to the live's watchers. The worker has no socket of its
 * own, so it publishes on a Redis channel that every API instance listens to;
 * only one instance needs to emit, and the Redis socket adapter fans it out,
 * but each one emitting is harmless (pages just refresh once more).
 */
@Injectable()
export class LiveEventsBridge implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LiveEventsBridge.name);
  private sub?: Redis;

  constructor(private readonly events: LiveSessionsEventService) {}

  async onModuleInit() {
    if (process.env.NODE_ENV === "test") return;
    const url = process.env.REDIS_URL || "redis://localhost:6379";
    try {
      this.sub = new Redis(url, { lazyConnect: true, family: 0, maxRetriesPerRequest: null });
      this.sub.on("error", (err) => this.logger.warn(`Live messages from the worker: ${err.message}`));
      this.sub.on("message", (_channel, raw) => this.handle(raw));
      await this.sub.connect();
      await this.sub.subscribe(LIVE_EVENTS_CHANNEL);
    } catch (err: any) {
      this.logger.warn(`Not listening for the worker's live messages: ${err?.message}`);
    }
  }

  handle(raw: string) {
    try {
      const msg = JSON.parse(raw) as { sessionId?: unknown; reason?: unknown; entryId?: unknown };
      if (typeof msg.sessionId !== "string" || !WORKER_REASONS.has(msg.reason as QueueChangeReason)) return;
      this.events.queueChanged(msg.sessionId, msg.reason as QueueChangeReason, typeof msg.entryId === "string" ? msg.entryId : null);
    } catch {
      // Not one of ours
    }
  }

  async onModuleDestroy() {
    await this.sub?.quit().catch(() => undefined);
  }
}
