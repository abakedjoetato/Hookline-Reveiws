import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { splitPayment } from "@platform/config";
import type { CreateTipInput, CreateTipResponse } from "@platform/types";
import { StripeService } from "../payments/stripe.service";

const ON_AIR = ["LIVE", "PAUSED"] as const;

/** What the host sees when someone tips without signing in. */
export const GUEST_TIPPER_NAME = "A Fan";

/**
 * Tips: a viewer gives a host money directly, separate from paying to submit
 * a song. Paid on Stripe's checkout page straight to the host's connected
 * account, with the same platform fee as priority payments. The webhook marks
 * the tip succeeded (or failed if the checkout page expires).
 *
 * Anyone can tip, signed in or not, whether or not the host is live. The host
 * sees the tipper's name when they're signed in, otherwise "A Fan".
 */
@Injectable()
export class TipsService {
  private readonly logger = new Logger(TipsService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly stripe: StripeService,
  ) {}

  private webUrl() {
    return (process.env.NEXT_PUBLIC_WEB_URL || "http://localhost:3000").replace(/\/+$/, "");
  }

  async createTip(userId: string | null, hostname: string, input: CreateTipInput): Promise<CreateTipResponse> {
    const slug = (hostname ?? "").trim().toLowerCase();
    const station = await this.prisma.station.findFirst({
      where: { slug, deletedAt: null, isPublicVisible: true },
      include: {
        host: { include: { payoutAccounts: { where: { isPrimary: true, provider: "STRIPE" } } } },
      },
    });
    if (!station?.host) throw new NotFoundException("Station not found");
    if (userId && station.host.userId === userId) throw new BadRequestException("You can't tip your own station");

    const payout = station.host.payoutAccounts[0];
    if (!payout || !payout.chargesEnabled) {
      throw new ConflictException("This host can't receive tips yet");
    }

    const platform = await this.prisma.stripePlatformConfiguration.findFirst({ orderBy: { createdAt: "desc" } });
    if (!platform?.isPaymentsEnabled) throw new ConflictException("Payments are currently disabled on the platform");
    const emergency = await this.prisma.paymentEmergencyControl.findFirst({ orderBy: { changedAt: "desc" } });
    if (emergency && emergency.state !== "PAYMENTS_ENABLED") throw new ConflictException("Payments are currently paused");

    const tipper = userId
      ? await this.prisma.user.findUnique({
          where: { id: userId },
          select: { email: true, displayName: true, username: true },
        })
      : null;
    const tipperName = (tipper?.displayName || tipper?.username || GUEST_TIPPER_NAME).slice(0, 80);
    const message = input.message?.trim() || null;

    const live = await this.prisma.liveSession.findFirst({
      where: { stationId: station.id, status: { in: [...ON_AIR] as any } },
      orderBy: { startedAt: "desc" },
      select: { id: true },
    });

    const tipId = generateUuidV7();
    const split = splitPayment(input.amountCents);
    await this.prisma.tip.create({
      data: {
        id: tipId,
        stationId: station.id,
        hostUserId: station.host.userId,
        tipperUserId: userId,
        tipperName,
        message,
        amountCents: input.amountCents,
        hostAllocationCents: split.hostCents,
        platformAllocationCents: split.platformCents,
        liveSessionId: live?.id ?? null,
      },
    });

    const back = `${this.webUrl()}/${station.slug}`;
    let checkout: { id: string; url: string | null };
    try {
      checkout = await this.stripe.createCheckoutSession({
        amountCents: input.amountCents,
        connectedAccountId: payout.providerAccountId,
        productName: `Tip for ${station.stationName}`,
        description: message ? `"${message}"` : undefined,
        successUrl: `${back}?tip=success`,
        cancelUrl: `${back}?tip=cancelled&tip_id=${tipId}`,
        customerEmail: tipper?.email ?? null,
        metadata: {
          kind: "tip",
          tipId,
          stationId: station.id,
          hostUserId: station.host.userId,
          ...(userId ? { userId } : {}),
        },
      });
    } catch (err) {
      // Nothing was charged; don't leave a tip waiting forever
      await this.prisma.tip.update({ where: { id: tipId }, data: { status: "FAILED" } }).catch(() => {});
      this.logger.error(`Tip checkout failed for ${station.slug}: ${err}`);
      throw new ServiceUnavailableException("Couldn't open the payment page. You weren't charged. Please try again.");
    }

    await this.prisma.tip.update({ where: { id: tipId }, data: { providerCheckoutId: checkout.id } });
    return { tipId, checkoutUrl: checkout.url! };
  }

  /** Backed out of Stripe's page: close it now (the expiry webhook marks the tip failed). */
  async cancelTip(userId: string | null, tipId: string): Promise<{ cancelled: boolean }> {
    const tip = await this.prisma.tip.findUnique({ where: { id: tipId } });
    // A guest's tip can be closed by its id (only an unpaid checkout page is affected)
    if (!tip || (tip.tipperUserId && tip.tipperUserId !== userId)) throw new NotFoundException("Tip not found");
    if (tip.status !== "PENDING" || !tip.providerCheckoutId) return { cancelled: false };
    try {
      await this.stripe.expireCheckoutSession(tip.providerCheckoutId);
      return { cancelled: true };
    } catch {
      return { cancelled: false };
    }
  }
}
