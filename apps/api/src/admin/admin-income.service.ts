import { Injectable, Logger } from "@nestjs/common";
import { PrismaClient } from "@platform/database";
import type { AdminIncomeReport } from "@platform/types";
import { PAID_PAYMENT_STATUSES, StripeFeesService } from "../payments/stripe-fees.service";
import { buildIncomeReport, IncomeItem, IncomeRefund } from "./income-report";

/** How long opening the panel waits on Stripe for missing fees. */
const FEE_FILL_BUDGET_MS = 4000;

/**
 * The owner's income panel: the site's share of every paid song payment and
 * tip, less Stripe's processing fees and the share given back on refunds.
 */
@Injectable()
export class AdminIncomeService {
  private readonly logger = new Logger(AdminIncomeService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly fees: StripeFeesService,
  ) {}

  async getIncomeReport(timeZone: string): Promise<AdminIncomeReport> {
    // Fill in a batch of missing fees first (older payments, or fees Stripe
    // hadn't settled when the payment came in). Never holds the panel up long.
    await Promise.race([
      this.fees.fillMissingFees().catch((err) => {
        this.logger.warn(`Filling missing Stripe fees failed: ${(err as Error).message}`);
        return 0;
      }),
      new Promise((resolve) => setTimeout(resolve, FEE_FILL_BUDGET_MS)),
    ]);

    const [payments, refunds, tips] = await Promise.all([
      this.prisma.payment.findMany({
        where: { status: { in: PAID_PAYMENT_STATUSES } },
        select: {
          grossAmountCents: true,
          platformAllocationCents: true,
          processorFeeCents: true,
          settledAt: true,
          capturedAt: true,
          createdAt: true,
        },
      }),
      this.prisma.refund.findMany({
        where: { status: { in: ["SUCCEEDED", "succeeded"] } },
        select: { platformReversalAmountCents: true, processedAt: true, createdAt: true },
      }),
      this.prisma.tip.findMany({
        where: { status: { in: ["SUCCEEDED", "REFUNDED"] } },
        select: {
          amountCents: true,
          platformAllocationCents: true,
          refundedCents: true,
          processorFeeCents: true,
          succeededAt: true,
          createdAt: true,
        },
      }),
    ]);

    const items: IncomeItem[] = [];
    const refundEvents: IncomeRefund[] = [];

    for (const p of payments) {
      items.push({
        source: "songs",
        paidAt: p.settledAt ?? p.capturedAt ?? p.createdAt,
        chargedCents: p.grossAmountCents,
        siteShareCents: p.platformAllocationCents,
        feeCents: p.processorFeeCents,
      });
    }
    for (const r of refunds) {
      refundEvents.push({
        source: "songs",
        at: r.processedAt ?? r.createdAt,
        siteShareCents: r.platformReversalAmountCents,
      });
    }
    for (const t of tips) {
      const paidAt = t.succeededAt ?? t.createdAt;
      items.push({
        source: "tips",
        paidAt,
        chargedCents: t.amountCents,
        siteShareCents: t.platformAllocationCents,
        feeCents: t.processorFeeCents,
      });
      if (t.refundedCents > 0 && t.amountCents > 0) {
        // Tip refunds keep no date of their own, so they count on the tip's day
        refundEvents.push({
          source: "tips",
          at: paidAt,
          siteShareCents: Math.round((t.refundedCents * t.platformAllocationCents) / t.amountCents),
        });
      }
    }

    return buildIncomeReport({ items, refunds: refundEvents, now: new Date(), timeZone });
  }
}
