import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { LiveSessionStatus } from "@platform/types";
import { LiveSessionsEventService } from "./live-sessions-event.service";
import { IDLE_END_MINUTES, IDLE_END_MS } from "./idle-end";
import { getCurrentWeeklyPeriod } from "@platform/config";
import { LiveSessionsService } from "./live-sessions.service";

/** How many finished weeks to look back over when saving the Weekly Top 3 */
const CHART_BACKFILL_WEEKS = 12;

const ACTIVE = [LiveSessionStatus.PREPARING, LiveSessionStatus.LIVE, LiveSessionStatus.PAUSED];

@Injectable()
export class LiveSessionsCronService {
  private readonly logger = new Logger(LiveSessionsCronService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly eventsService: LiveSessionsEventService,
    private readonly liveSessions: LiveSessionsService,
  ) {}

  /**
   * Hourly: save the site-wide Weekly Top 3 for each finished week that isn't
   * saved yet (the last 12), so "Weekly Top 3" badges have a history to count.
   */
  @Cron(CronExpression.EVERY_HOUR)
  async recordFinishedWeeks(now: Date = new Date()) {
    try {
      let period = getCurrentWeeklyPeriod(now);
      for (let k = 0; k < CHART_BACKFILL_WEEKS; k++) {
        period = getCurrentWeeklyPeriod(new Date(period.startDate.getTime() - 1));
        const saved = await this.prisma.weeklyChartEntry.count({ where: { periodKey: period.periodKey } });
        if (saved > 0) continue;
        const items = await this.liveSessions.rankWeeklyPlays(period);
        if (!items.length) continue;
        const owners = await this.prisma.track.findMany({
          where: { id: { in: items.map((i) => i.trackId) } },
          select: { id: true, userId: true },
        });
        const ownerOf = new Map(owners.map((t) => [t.id, t.userId]));
        await this.prisma.weeklyChartEntry.createMany({
          data: items.map((i) => ({
            id: generateUuidV7(),
            periodKey: period.periodKey,
            periodStart: period.startDate,
            rank: i.rank,
            trackId: i.trackId,
            ownerUserId: ownerOf.get(i.trackId) ?? null,
            artistIdentityId: i.artistIdentityId ?? null,
            songName: i.songName,
            artistName: i.artistName,
            qualifyingPlayCount: i.qualifyingPlayCount,
          })),
          skipDuplicates: true,
        });
        this.logger.log(`Saved Weekly Top 3 for the week of ${period.periodKey}`);
      }
    } catch (error) {
      this.logger.error("Error saving the Weekly Top 3", error);
    }
  }

  /**
   * Every 5 minutes: end any live that has been on for at least 90 minutes
   * and where the host hasn't played a song from the queue in the last 90
   * minutes. Ends it the same way the host's End broadcast button does:
   * submissions close, the queue and history carry over to the next live.
   */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async handleInactivitySweep(now: Date = new Date()) {
    const cutoff = new Date(now.getTime() - IDLE_END_MS);
    try {
      const idle = await this.prisma.liveSession.findMany({
        where: {
          status: { in: ACTIVE },
          AND: [
            // Live for at least 90 minutes…
            { OR: [{ startedAt: { lt: cutoff } }, { startedAt: null, createdAt: { lt: cutoff } }] },
            // …and no song played in the last 90 minutes
            { OR: [{ lastPlaybackActivityAt: { lt: cutoff } }, { lastPlaybackActivityAt: null }] },
          ],
        },
        select: { id: true, status: true },
      });

      for (const session of idle) {
        const ended = await this.prisma.$transaction(async (tx) => {
          // Re-check inside the update so a song played just now keeps the live going
          const result = await tx.liveSession.updateMany({
            where: {
              id: session.id,
              status: { in: ACTIVE },
              AND: [
                { OR: [{ startedAt: { lt: cutoff } }, { startedAt: null, createdAt: { lt: cutoff } }] },
                { OR: [{ lastPlaybackActivityAt: { lt: cutoff } }, { lastPlaybackActivityAt: null }] },
              ],
            },
            data: {
              status: LiveSessionStatus.ENDED,
              endedAt: now,
              submissionsOpen: false,
              queueRevision: { increment: 1 },
            },
          });
          if (result.count === 0) return null;
          await tx.liveSessionStatusHistory.create({
            data: {
              id: generateUuidV7(),
              liveSessionId: session.id,
              previousStatus: session.status,
              newStatus: LiveSessionStatus.ENDED,
            },
          });
          return tx.liveSession.findUnique({
            where: { id: session.id },
            select: { status: true, endedAt: true, queueRevision: true },
          });
        });

        if (ended) {
          this.logger.log(`Live ${session.id} ended: no song played for ${IDLE_END_MINUTES} minutes`);
          this.eventsService.emit(session.id, "session.ended", {
            status: ended.status,
            endedAt: ended.endedAt,
            queueRevision: ended.queueRevision,
            reason: "idle",
          });
        }
      }
    } catch (error) {
      this.logger.error("Error running inactivity sweep", error);
    }
  }
}
