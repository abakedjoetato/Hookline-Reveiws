import { Injectable, Logger } from "@nestjs/common";
import { PrismaClient, PaymentStatus } from "@platform/database";
import { StripeService } from "./stripe.service";

/** Payments that went through (money was taken), whatever happened after. */
export const PAID_PAYMENT_STATUSES: PaymentStatus[] = [
  PaymentStatus.SETTLED,
  PaymentStatus.PARTIALLY_REFUNDED,
  PaymentStatus.REFUNDED,
  PaymentStatus.DISPUTED,
  PaymentStatus.CHARGEBACK,
];

/**
 * Records Stripe's processing fee on each paid song payment and tip, so the
 * owner can see what the site keeps after fees. The webhook records it as
 * payments come in; anything missing (older payments, or a fee Stripe hadn't
 * settled yet) is filled in from Stripe when the owner opens the income panel.
 */
@Injectable()
export class StripeFeesService {
  private readonly logger = new Logger(StripeFeesService.name);
  /** Payment intents Stripe couldn't give a fee for, skipped until restart. */
  private readonly unavailable = new Set<string>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly stripe: StripeService,
  ) {}

  /** Records the fee for one paid payment intent (song payment or tip). */
  async recordFee(paymentIntentId: string): Promise<boolean> {
    if (!paymentIntentId || this.unavailable.has(paymentIntentId)) return false;
    let fee: number | null;
    try {
      fee = await this.stripe.getProcessingFeeCents(paymentIntentId);
    } catch (err) {
      this.unavailable.add(paymentIntentId);
      this.logger.warn(`Couldn't read Stripe's fee for ${paymentIntentId}: ${(err as Error).message}`);
      return false;
    }
    if (fee === null) return false; // not settled yet; tried again later

    const payment = await this.prisma.payment.findUnique({
      where: { providerPaymentId: paymentIntentId },
      select: { id: true, platformAllocationCents: true },
    });
    if (payment) {
      await this.prisma.payment.update({ where: { id: payment.id }, data: { processorFeeCents: fee } });
      await this.prisma.paymentAllocation.updateMany({
        where: { paymentId: payment.id },
        data: {
          stripeFeeAmountCents: fee,
          platformNetAmountCents: payment.platformAllocationCents - fee,
        },
      });
      return true;
    }
    const tip = await this.prisma.tip.findUnique({
      where: { providerPaymentId: paymentIntentId },
      select: { id: true },
    });
    if (tip) {
      await this.prisma.tip.update({ where: { id: tip.id }, data: { processorFeeCents: fee } });
      return true;
    }
    return false;
  }

  /** Same as recordFee, but never throws: for the webhook, after it's done. */
  async recordFeeQuietly(paymentIntentId: string): Promise<void> {
    try {
      await this.recordFee(paymentIntentId);
    } catch (err) {
      this.logger.warn(`Fee not recorded for ${paymentIntentId}: ${(err as Error).message}`);
    }
  }

  /**
   * Fills in fees that are still missing, newest first, a batch at a time so
   * opening the panel stays quick. Returns how many were filled in.
   */
  async fillMissingFees(limit = 25): Promise<number> {
    const [payments, tips] = await Promise.all([
      this.prisma.payment.findMany({
        where: { status: { in: PAID_PAYMENT_STATUSES }, processorFeeCents: null },
        select: { providerPaymentId: true },
        orderBy: { createdAt: "desc" },
        take: limit,
      }),
      this.prisma.tip.findMany({
        where: {
          status: { in: ["SUCCEEDED", "REFUNDED"] },
          processorFeeCents: null,
          providerPaymentId: { not: null },
        },
        select: { providerPaymentId: true },
        orderBy: { createdAt: "desc" },
        take: limit,
      }),
    ]);
    const ids = [
      ...payments.map((p) => p.providerPaymentId),
      ...tips.map((t) => t.providerPaymentId as string),
    ].filter((id) => !this.unavailable.has(id)).slice(0, limit);

    let filled = 0;
    // A few at a time, to stay well inside Stripe's rate limits
    for (let i = 0; i < ids.length; i += 5) {
      const results = await Promise.all(
        ids.slice(i, i + 5).map((id) => this.recordFee(id).catch(() => false)),
      );
      filled += results.filter(Boolean).length;
    }
    return filled;
  }
}
