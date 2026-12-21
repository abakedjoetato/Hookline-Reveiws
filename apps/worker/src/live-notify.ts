import type Redis from "ioredis";
import type { PrismaClient } from "@platform/database";
import type { AppLogger } from "@platform/logger";

/**
 * Tells the API that a song waiting in a live changed (its artwork is ready,
 * its AI flag is in, its file finished checking), so the host's panel shows
 * it at once. The API listens on this Redis channel and passes it on to the
 * live's watchers (see apps/api/src/live-sessions/live-events-bridge.ts).
 */
export const LIVE_EVENTS_CHANNEL = "thequeue:live-events";

export type TrackChangeReason = "artwork-ready" | "ai-flag" | "sound-check" | "song-ready";

export class LiveNotifier {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly redis: Redis,
    private readonly logger: AppLogger,
  ) {}

  /** Announces a change to every live where this track waits or plays */
  async trackChanged(trackId: string | null | undefined, reason: TrackChangeReason) {
    if (!trackId) return;
    try {
      const entries = await this.prisma.queueEntry.findMany({
        where: {
          status: { in: ["QUEUED", "NEXT", "PLAYING"] as any },
          submission: { sourceTrackId: trackId },
          liveSession: { status: { in: ["LIVE", "PAUSED"] as any } },
        },
        select: { id: true, liveSessionId: true },
        take: 20,
      });
      for (const e of entries) {
        await this.redis.publish(
          LIVE_EVENTS_CHANNEL,
          JSON.stringify({ sessionId: e.liveSessionId, reason, entryId: e.id }),
        );
      }
    } catch (err: any) {
      // A missed message only means the panel finds it on its next refresh
      this.logger.warn(`Couldn't announce a ${reason} change: ${err?.message}`);
    }
  }
}
