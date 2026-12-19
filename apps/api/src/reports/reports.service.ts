import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import type { AdminReportItem, ReportReason, ReportTargetType } from "@platform/types";
import { REPORT_REASONS } from "@platform/types";
import { AdminAuditLogsService } from "../admin/admin-audit-logs.service";
import { LiveSessionsEventService } from "../live-sessions/live-sessions-event.service";

const OPEN = ["OPEN", "UNDER_REVIEW"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reports: signed-in people flag a song (a submission in a queue) or a host's
 * station. One open report per person per target (a second one updates it).
 * Admins review them and can remove the song from the queue, hide the track,
 * or suspend the host, or dismiss the report.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly audit: AdminAuditLogsService,
    @Optional() private readonly events?: LiveSessionsEventService,
  ) {}

  async create(
    userId: string,
    input: { targetType: ReportTargetType; targetId: string; reason: ReportReason; details?: string },
  ) {
    const reasons = REPORT_REASONS[input.targetType];
    if (!reasons) throw new BadRequestException("You can report a song or a host");
    if (!reasons.some((r) => r.code === input.reason)) throw new BadRequestException("Pick a reason");
    const details = (input.details ?? "").trim().slice(0, 1000);
    if (input.reason === "OTHER" && details.length < 5) {
      throw new BadRequestException("Tell us a little about what's wrong");
    }

    // Resolve the target, and stop people reporting their own things
    let targetEntityId: string;
    if (input.targetType === "SONG") {
      if (!UUID.test(input.targetId)) throw new NotFoundException("Song not found");
      // Accepts a queue entry id (what pages show) or a submission id
      const entry = await this.prisma.queueEntry.findUnique({
        where: { id: input.targetId },
        select: { submissionId: true },
      });
      const submission = await this.prisma.submission.findUnique({
        where: { id: entry?.submissionId ?? input.targetId },
        select: { id: true, submittingUserId: true },
      });
      if (!submission) throw new NotFoundException("Song not found");
      if (submission.submittingUserId === userId) throw new ForbiddenException("You can't report your own song");
      targetEntityId = submission.id;
    } else {
      const station = await this.prisma.station.findFirst({
        where: {
          ...(UUID.test(input.targetId) ? { id: input.targetId } : { slug: input.targetId.toLowerCase().trim() }),
          deletedAt: null,
        },
        select: { id: true, host: { select: { userId: true } } },
      });
      if (!station) throw new NotFoundException("Station not found");
      if (station.host.userId === userId) throw new ForbiddenException("You can't report your own station");
      targetEntityId = station.id;
    }
    const targetType = input.targetType === "SONG" ? "SUBMISSION" : "STATION";

    const existing = await this.prisma.report.findFirst({
      where: { reporterUserId: userId, targetType, targetEntityId, status: { in: OPEN as any } },
    });
    if (existing) {
      await this.prisma.report.update({
        where: { id: existing.id },
        data: { reasonCode: input.reason, description: details },
      });
      return { success: true, reportId: existing.id, updated: true };
    }
    const report = await this.prisma.report.create({
      data: {
        id: generateUuidV7(),
        reporterUserId: userId,
        targetType,
        targetEntityId,
        reasonCode: input.reason,
        description: details,
      },
    });
    return { success: true, reportId: report.id, updated: false };
  }

  /** Admin list, newest first, with what was reported and how many people reported it. */
  async list(filter: { status?: "open" | "closed" }): Promise<{ items: AdminReportItem[]; openCount: number }> {
    const where =
      filter.status === "closed"
        ? { status: { notIn: OPEN as any } }
        : { status: { in: OPEN as any } };
    const [reports, openCount] = await Promise.all([
      this.prisma.report.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 200,
        include: { reporter: { select: { username: true, displayName: true } } },
      }),
      this.prisma.report.count({ where: { status: { in: OPEN as any } } }),
    ]);

    const subIds = reports.filter((r) => r.targetType === "SUBMISSION").map((r) => r.targetEntityId);
    const stationIds = reports.filter((r) => r.targetType === "STATION").map((r) => r.targetEntityId);
    const [subs, stations, counts] = await Promise.all([
      this.prisma.submission.findMany({
        where: { id: { in: subIds } },
        select: {
          id: true,
          sourceTrackId: true,
          trackSnapshot: { select: { songName: true, artistName: true } },
          submittingUser: { select: { username: true, displayName: true } },
          queueEntry: { select: { id: true, status: true } },
          liveSession: { select: { station: { select: { stationName: true, slug: true } } } },
        },
      }),
      this.prisma.station.findMany({
        where: { id: { in: stationIds } },
        select: { id: true, stationName: true, slug: true, host: { select: { id: true, publicHostName: true, suspendedAt: true } } },
      }),
      this.prisma.report.groupBy({
        by: ["targetType", "targetEntityId"],
        where: { targetEntityId: { in: [...subIds, ...stationIds] } },
        _count: { _all: true },
      }),
    ]);
    const subBy = new Map(subs.map((s) => [s.id, s]));
    const stationBy = new Map(stations.map((s) => [s.id, s]));
    const countBy = new Map(counts.map((c: any) => [`${c.targetType}:${c.targetEntityId}`, c._count._all]));

    const items: AdminReportItem[] = reports.map((r) => {
      const base = {
        id: r.id,
        status: r.status as AdminReportItem["status"],
        reason: r.reasonCode as ReportReason,
        details: r.description || null,
        reporter: r.reporter.displayName || r.reporter.username,
        moderatorNotes: r.moderatorNotes,
        createdAt: r.createdAt.toISOString(),
        timesReported: countBy.get(`${r.targetType}:${r.targetEntityId}`) ?? 1,
      };
      if (r.targetType === "SUBMISSION") {
        const s = subBy.get(r.targetEntityId);
        return {
          ...base,
          targetType: "SONG" as const,
          song: s
            ? {
                submissionId: s.id,
                trackId: s.sourceTrackId,
                songName: s.trackSnapshot?.songName ?? "Untitled",
                artistName: s.trackSnapshot?.artistName ?? "Unknown",
                submittedBy: s.submittingUser.displayName || s.submittingUser.username,
                stationName: s.liveSession.station.stationName,
                stationSlug: s.liveSession.station.slug,
                waiting: ["QUEUED", "NEXT"].includes(s.queueEntry?.status ?? ""),
              }
            : null,
        };
      }
      const st = stationBy.get(r.targetEntityId);
      return {
        ...base,
        targetType: "HOST" as const,
        station: st
          ? {
              stationId: st.id,
              stationName: st.stationName,
              stationSlug: st.slug,
              hostProfileId: st.host.id,
              hostName: st.host.publicHostName,
              suspended: Boolean(st.host.suspendedAt),
            }
          : null,
      };
    });
    return { items, openCount };
  }

  /**
   * Admin decision. action: REVIEW (mark under review), DISMISS, or act on it:
   * REMOVE_FROM_QUEUE, HIDE_TRACK (archive the song), SUSPEND_HOST.
   * Acting closes every open report on the same target.
   */
  async resolve(
    adminUserId: string,
    reportId: string,
    input: { action: "REVIEW" | "DISMISS" | "REMOVE_FROM_QUEUE" | "HIDE_TRACK" | "SUSPEND_HOST"; notes?: string },
  ) {
    if (!["REVIEW", "DISMISS", "REMOVE_FROM_QUEUE", "HIDE_TRACK", "SUSPEND_HOST"].includes(input.action)) {
      throw new BadRequestException("Unknown action");
    }
    const report = await this.prisma.report.findUnique({ where: { id: reportId } });
    if (!report) throw new NotFoundException("Report not found");
    const notes = (input.notes ?? "").trim().slice(0, 1000) || null;

    if (input.action === "REVIEW") {
      await this.prisma.report.update({
        where: { id: reportId },
        data: { status: "UNDER_REVIEW", moderatorUserId: adminUserId, moderatorNotes: notes },
      });
      return { success: true };
    }

    let removedFrom: { sessionId: string; entryId: string } | null = null;
    await this.prisma.$transaction(async (tx) => {
      if (input.action === "REMOVE_FROM_QUEUE" || input.action === "HIDE_TRACK") {
        if (report.targetType !== "SUBMISSION") throw new BadRequestException("That action is for songs");
        const sub = await tx.submission.findUnique({
          where: { id: report.targetEntityId },
          select: { id: true, sourceTrackId: true, liveSessionId: true, queueEntry: { select: { id: true, status: true } } },
        });
        if (!sub) throw new NotFoundException("Song not found");
        if (sub.queueEntry && ["QUEUED", "NEXT"].includes(sub.queueEntry.status)) {
          await tx.queueEntry.update({ where: { id: sub.queueEntry.id }, data: { status: "REMOVED" } });
          await tx.submission.update({ where: { id: sub.id }, data: { currentQueueStatus: "REMOVED" } });
          await tx.liveSession.update({ where: { id: sub.liveSessionId }, data: { queueRevision: { increment: 1 } } });
          removedFrom = { sessionId: sub.liveSessionId, entryId: sub.queueEntry.id };
        }
        if (input.action === "HIDE_TRACK") {
          await tx.track.update({ where: { id: sub.sourceTrackId }, data: { isPublic: false, isArchived: true } });
        }
      }
      if (input.action === "SUSPEND_HOST") {
        if (report.targetType !== "STATION") throw new BadRequestException("That action is for hosts");
        const st = await tx.station.findUnique({ where: { id: report.targetEntityId }, select: { hostId: true } });
        if (!st) throw new NotFoundException("Station not found");
        await tx.hostProfile.update({ where: { id: st.hostId }, data: { suspendedAt: new Date() } });
      }
      const closeAll = input.action !== "DISMISS";
      await tx.report.updateMany({
        where: closeAll
          ? { targetType: report.targetType, targetEntityId: report.targetEntityId, status: { in: OPEN as any } }
          : { id: reportId },
        data: {
          status: input.action === "DISMISS" ? "DISMISSED" : "ACTIONED",
          moderatorUserId: adminUserId,
          moderatorNotes: notes,
        },
      });
    });
    const removed = removedFrom as { sessionId: string; entryId: string } | null;
    if (removed) this.events?.queueChanged(removed.sessionId, "reported", removed.entryId);
    await this.audit.logAction({
      actingAdminUserId: adminUserId,
      actionType: `REPORT_${input.action}`,
      targetEntityType: report.targetType === "SUBMISSION" ? "Submission" : "Station",
      targetEntityId: report.targetEntityId,
      reason: notes || `Report ${reportId}: ${input.action}`,
    });
    return { success: true };
  }
}
