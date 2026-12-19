import { PLATFORM_FEE_BPS, splitPayment } from "@platform/config";

/** Platform fee on priority payments and tips (see splitPayment). */
const PLATFORM_FEE_PERCENT = PLATFORM_FEE_BPS / 100;
import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaClient } from "@platform/database";
import type {
  HostEarningsLiveRow,
  HostEarningsSummary,
  HostEarningsYearRow,
  HostLiveEarnings,
} from "@platform/types";

/** Earnings rows that still belong to the host (not reversed by Stripe). */
const COUNTED_STATUSES = ["ALLOCATED_TO_STRIPE", "DISPUTED", "REFUNDED"] as const;

function assertTimeZone(tz: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    throw new BadRequestException("Unknown time zone");
  }
}

/** "2026-12" in the host's time zone */
function monthKeyIn(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" }).formatToParts(date);
  return `${parts.find((p) => p.type === "year")!.value}-${parts.find((p) => p.type === "month")!.value}`;
}

function yearIn(date: Date, timeZone: string): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric" }).format(date));
}

/**
 * Host income, read from HostEarning (one row per paid submission, written when
 * Stripe confirms the payment). Amounts are the host's 85% share in USD cents,
 * net of refunds (refunded host share is subtracted).
 */
@Injectable()
export class HostEarningsService {
  constructor(private readonly prisma: PrismaClient) {}

  private async rows(hostProfileId: string, where: Record<string, unknown> = {}) {
    const earnings = await this.prisma.hostEarning.findMany({
      where: { hostId: hostProfileId, status: { in: [...COUNTED_STATUSES] }, ...where },
      include: {
        payment: {
          select: {
            hostAllocationCents: true,
            refunds: { where: { status: "SUCCEEDED" }, select: { hostReversalAmountCents: true } },
          },
        },
      },
      orderBy: { allocatedAt: "asc" },
    });
    return earnings.map((e) => {
      const paymentRefunded = e.payment.refunds.reduce((sum, r) => sum + r.hostReversalAmountCents, 0);
      // In a collab live each host earned a part of the host share, so a refund takes the same part back
      const fullShare = e.payment.hostAllocationCents;
      const refundedHostCents =
        fullShare > 0 && e.hostShareCents < fullShare
          ? Math.round((paymentRefunded * e.hostShareCents) / fullShare)
          : paymentRefunded;
      return {
        liveSessionId: e.liveSessionId,
        allocatedAt: e.allocatedAt,
        grossCents: e.grossAmountCents,
        hostShareCents: e.hostShareCents,
        refundedHostCents,
        netHostCents: Math.max(0, e.hostShareCents - refundedHostCents),
      };
    });
  }

  /**
   * The host's Payments page: tips and priority income kept apart, totals
   * after the platform fee (and refunds), recent tips, and Stripe status.
   */
  async paymentsOverview(
    hostProfileId: string,
    timeZone = "America/New_York",
  ): Promise<import("@platform/types").HostPaymentsOverview> {
    const tz = assertTimeZone(timeZone);
    const now = new Date();
    const thisYear = yearIn(now, tz);
    const thisMonth = monthKeyIn(now, tz);
    const host = await this.prisma.hostProfile.findUniqueOrThrow({
      where: { id: hostProfileId },
      select: {
        userId: true,
        payoutAccounts: { where: { isPrimary: true, provider: "STRIPE" }, take: 1 },
      },
    });

    // Priority income (paid submissions), net of refunds
    const rows = await this.rows(hostProfileId);
    const priority = rows.reduce(
      (acc, r) => ({ count: acc.count + 1, grossCents: acc.grossCents + r.grossCents, netCents: acc.netCents + r.netHostCents }),
      { count: 0, grossCents: 0, netCents: 0 },
    );

    // Tips: the host's share, less the host's share of anything refunded
    const tips = await this.prisma.tip.findMany({
      where: { hostUserId: host.userId, status: { in: ["SUCCEEDED", "REFUNDED"] } },
      orderBy: { succeededAt: "desc" },
      include: { station: { select: { stationName: true } } },
    });
    const tipNet = (t: (typeof tips)[number]) => {
      const refundedHost = t.refundedCents > 0 ? splitPayment(t.refundedCents).hostCents : 0;
      return Math.max(0, t.hostAllocationCents - refundedHost);
    };
    const kept = tips.filter((t) => t.status === "SUCCEEDED");
    const tipTotals = {
      count: kept.length,
      grossCents: kept.reduce((sum, t) => sum + t.amountCents - t.refundedCents, 0),
      netCents: tips.reduce((sum, t) => sum + tipNet(t), 0),
    };

    // All time / this year / this month, in the host's time zone
    type PeriodKey = "allTime" | "thisYear" | "thisMonth";
    const inPeriod = (d: Date, p: PeriodKey) =>
      p === "allTime" ? true : p === "thisYear" ? yearIn(d, tz) === thisYear : monthKeyIn(d, tz) === thisMonth;

    // Every song sent to the host (free and paid), by when it was submitted
    const [submissionCounts] = await this.prisma.$queryRaw<{ all_time: bigint; this_year: bigint; this_month: bigint }[]>`
      SELECT
        count(*) AS all_time,
        count(*) FILTER (WHERE date_trunc('year', (s."submittedAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})
                               = date_trunc('year', now() AT TIME ZONE ${tz})) AS this_year,
        count(*) FILTER (WHERE date_trunc('month', (s."submittedAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})
                               = date_trunc('month', now() AT TIME ZONE ${tz})) AS this_month
      FROM "submissions" s
      JOIN "live_sessions" ls ON ls.id = s."liveSessionId"
      JOIN "stations" st ON st.id = ls."stationId"
      WHERE st."hostId" = ${hostProfileId}::uuid
        AND s."currentQueueStatus" <> 'AWAITING_PAYMENT'
    `;
    const submittedIn: Record<PeriodKey, number> = {
      allTime: Number(submissionCounts?.all_time ?? 0),
      thisYear: Number(submissionCounts?.this_year ?? 0),
      thisMonth: Number(submissionCounts?.this_month ?? 0),
    };

    const period = (p: PeriodKey): import("@platform/types").HostPaymentsPeriod => {
      const pr = rows.filter((r) => inPeriod(r.allocatedAt, p));
      const tp = tips.filter((t) => inPeriod(t.succeededAt ?? t.createdAt, p));
      const priorityNet = pr.reduce((sum, r) => sum + r.netHostCents, 0);
      const tipsNet = tp.reduce((sum, t) => sum + tipNet(t), 0);
      return {
        tips: { count: tp.filter((t) => t.status === "SUCCEEDED").length, netCents: tipsNet },
        priority: { count: pr.length, netCents: priorityNet },
        submissions: submittedIn[p],
        totalNetCents: tipsNet + priorityNet,
      };
    };

    const payout = host.payoutAccounts[0];
    return {
      currency: "USD",
      platformFeePercent: PLATFORM_FEE_PERCENT,
      timeZone: tz,
      tips: tipTotals,
      priority,
      totalNetCents: tipTotals.netCents + priority.netCents,
      periods: { allTime: period("allTime"), thisYear: period("thisYear"), thisMonth: period("thisMonth") },
      recentTips: tips.slice(0, 25).map((t) => ({
        id: t.id,
        tipperName: t.tipperName,
        message: t.message,
        amountCents: t.amountCents,
        netCents: tipNet(t),
        stationName: t.station.stationName,
        createdAt: (t.succeededAt ?? t.createdAt).toISOString(),
        refunded: t.status === "REFUNDED",
      })),
      stripe: {
        connected: Boolean(payout),
        onboardingComplete: payout ? payout.chargesEnabled && payout.payoutsEnabled : false,
        chargesEnabled: payout?.chargesEnabled ?? false,
        payoutsEnabled: payout?.payoutsEnabled ?? false,
        country: payout?.country ?? null,
        accountType: payout ? "Express" : null,
      },
    };
  }

  async summary(hostProfileId: string, timeZone = "America/New_York"): Promise<HostEarningsSummary> {
    const tz = assertTimeZone(timeZone);
    const rows = await this.rows(hostProfileId);

    const total = rows.reduce(
      (acc, r) => ({
        grossCents: acc.grossCents + r.grossCents,
        netHostCents: acc.netHostCents + r.netHostCents,
        refundedHostCents: acc.refundedHostCents + r.refundedHostCents,
        paidSubmissions: acc.paidSubmissions + 1,
      }),
      { grossCents: 0, netHostCents: 0, refundedHostCents: 0, paidSubmissions: 0 },
    );

    const byYear = new Map<number, HostEarningsYearRow>();
    for (const r of rows) {
      const year = yearIn(r.allocatedAt, tz);
      const y = byYear.get(year) ?? { year, grossCents: 0, netHostCents: 0, paidSubmissions: 0 };
      y.grossCents += r.grossCents;
      y.netHostCents += r.netHostCents;
      y.paidSubmissions += 1;
      byYear.set(year, y);
    }

    const byLive = new Map<string, { grossCents: number; netHostCents: number; paidSubmissions: number }>();
    for (const r of rows) {
      if (!r.liveSessionId) continue;
      const l = byLive.get(r.liveSessionId) ?? { grossCents: 0, netHostCents: 0, paidSubmissions: 0 };
      l.grossCents += r.grossCents;
      l.netHostCents += r.netHostCents;
      l.paidSubmissions += 1;
      byLive.set(r.liveSessionId, l);
    }

    // Every broadcast is listed, including ones that earned nothing
    const host = await this.prisma.hostProfile.findUniqueOrThrow({
      where: { id: hostProfileId },
      select: { userId: true },
    });
    const sessions = await this.prisma.liveSession.findMany({
      where: { hostId: host.userId, startedAt: { not: null } },
      orderBy: { startedAt: "desc" },
      select: { id: true, liveTitle: true, status: true, startedAt: true, endedAt: true, station: { select: { stationName: true } } },
    });
    const perLive: HostEarningsLiveRow[] = sessions.map((s) => {
      const l = byLive.get(s.id) ?? { grossCents: 0, netHostCents: 0, paidSubmissions: 0 };
      return {
        liveSessionId: s.id,
        liveTitle: s.liveTitle,
        stationName: s.station.stationName,
        status: s.status as HostEarningsLiveRow["status"],
        startedAt: s.startedAt!.toISOString(),
        endedAt: s.endedAt?.toISOString() ?? null,
        ...l,
      };
    });

    return {
      currency: "USD",
      timeZone: tz,
      total,
      yearly: [...byYear.values()].sort((a, b) => b.year - a.year),
      perLive,
    };
  }

  /** Earnings for one broadcast (used by the live dashboard). */
  async forLive(hostProfileId: string, liveSessionId: string): Promise<HostLiveEarnings> {
    const rows = await this.rows(hostProfileId, { liveSessionId });
    return {
      liveSessionId,
      currency: "USD",
      grossCents: rows.reduce((s, r) => s + r.grossCents, 0),
      netHostCents: rows.reduce((s, r) => s + r.netHostCents, 0),
      paidSubmissions: rows.length,
    };
  }
}
