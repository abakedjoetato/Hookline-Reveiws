import { Injectable, InternalServerErrorException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Stripe from "stripe";
import { splitPayment } from "@platform/config";

@Injectable()
export class StripeService {
  private readonly stripe: Stripe;
  private readonly webhookSecret: string;

  constructor(private readonly configService: ConfigService) {
    const secretKey =
      this.configService.get<string>("STRIPE_SECRET_KEY") ||
      (process.env.NODE_ENV === "test" ? "sk_test_dummy_key_for_testing" : undefined);
    if (!secretKey) {
      throw new InternalServerErrorException(
        "STRIPE_SECRET_KEY is not defined in environment",
      );
    }

    this.webhookSecret =
      this.configService.get<string>("STRIPE_WEBHOOK_SECRET") || "";

    this.stripe = new Stripe(secretKey, {
      // Pinned so Stripe changes can't silently alter response shapes
      apiVersion: "2024-06-20" as any,
      appInfo: {
        name: "TheQueue",
      },
    });
  }

  async createPaymentIntent(
    amountCents: number,
    connectedAccountId: string,
    metadata?: Record<string, string>,
  ): Promise<Stripe.PaymentIntent> {
    const feeAmount = splitPayment(amountCents).platformCents; // 15% platform fee

    return this.stripe.paymentIntents.create({
      amount: amountCents,
      currency: "usd",
      application_fee_amount: feeAmount,
      transfer_data: {
        destination: connectedAccountId,
      },
      metadata,
    });
  }

  /**
   * Stripe's own checkout page for one priority purchase. The host gets the
   * payment minus the platform fee, as with createPaymentIntent. Metadata is
   * copied to the payment intent (plus checkout=1) so webhooks can match it.
   * The page expires after 30 minutes (Stripe's minimum).
   */
  async createCheckoutSession(params: {
    amountCents: number;
    connectedAccountId: string;
    productName: string;
    description?: string;
    successUrl: string;
    cancelUrl: string;
    customerEmail?: string | null;
    metadata: Record<string, string>;
    /**
     * A collab live: TheQueue keeps the whole charge, and each host's share
     * is sent to them once it's paid (CollabPayouts). No destination here.
     */
    collabId?: string | null;
  }): Promise<Stripe.Checkout.Session> {
    const feeAmount = splitPayment(params.amountCents).platformCents;
    const routing: Stripe.Checkout.SessionCreateParams.PaymentIntentData = params.collabId
      ? { transfer_group: `collab_${params.collabId}` }
      : { application_fee_amount: feeAmount, transfer_data: { destination: params.connectedAccountId } };
    const metadata = params.collabId ? { ...params.metadata, collabId: params.collabId } : params.metadata;
    return this.stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: params.amountCents,
            product_data: {
              name: params.productName.slice(0, 250),
              ...(params.description ? { description: params.description.slice(0, 500) } : {}),
            },
          },
        },
      ],
      payment_intent_data: {
        ...routing,
        metadata: { ...metadata, checkout: "1" },
      },
      metadata,
      success_url: params.successUrl,
      cancel_url: params.cancelUrl,
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
      ...(params.customerEmail ? { customer_email: params.customerEmail } : {}),
    });
  }

  /**
   * Sends one host their share of a collab payment. Tied to the charge, so it
   * goes out even before the charge's money is available, and keyed so a
   * retried webhook never sends it twice.
   */
  async createTransfer(params: {
    amountCents: number;
    destination: string;
    sourceChargeId: string;
    transferGroup: string;
    idempotencyKey: string;
    metadata: Record<string, string>;
  }): Promise<Stripe.Transfer> {
    return this.stripe.transfers.create(
      {
        amount: params.amountCents,
        currency: "usd",
        destination: params.destination,
        source_transaction: params.sourceChargeId,
        transfer_group: params.transferGroup,
        metadata: params.metadata,
      },
      { idempotencyKey: params.idempotencyKey },
    );
  }

  /** Takes back part of a host's collab share after a refund */
  async reverseTransfer(transferId: string, amountCents: number, idempotencyKey: string): Promise<Stripe.TransferReversal> {
    return this.stripe.transfers.createReversal(transferId, { amount: amountCents }, { idempotencyKey });
  }

  /** Closes an unpaid checkout page now (the expiry webhook then cleans up). */
  async expireCheckoutSession(sessionId: string): Promise<void> {
    await this.stripe.checkout.sessions.expire(sessionId);
  }

  /**
   * Stripe's processing fee on a paid payment intent, in cents, read from the
   * charge's balance transaction. Charges are made on the platform account
   * (destination charges), so this fee comes out of the platform's share.
   * Returns null while Stripe hasn't settled the balance transaction yet.
   */
  async getProcessingFeeCents(paymentIntentId: string): Promise<number | null> {
    const intent = await this.stripe.paymentIntents.retrieve(paymentIntentId, {
      expand: ["latest_charge.balance_transaction"],
    });
    const charge = intent.latest_charge;
    if (!charge || typeof charge === "string") return null;
    const bt = charge.balance_transaction;
    if (!bt || typeof bt === "string") return null;
    // Only Stripe's own fees (and tax on them), never an application fee line
    const appFees = (bt.fee_details ?? [])
      .filter((d) => d.type === "application_fee")
      .reduce((sum, d) => sum + d.amount, 0);
    const fee = Math.max(0, bt.fee - appFees);
    // The platform account may settle in another currency (e.g. CAD). The
    // fee is then in that currency, so turn it back into the charge's (USD).
    if (bt.exchange_rate && bt.currency !== charge.currency) {
      return Math.round(fee / bt.exchange_rate);
    }
    return fee;
  }

  // --------------------------------------------------------------------------
  // Stripe Connect (Express accounts for hosts)
  // --------------------------------------------------------------------------

  async createExpressAccount(params: {
    email: string;
    country?: string;
    userId: string;
    hostProfileId: string;
    profileUrl?: string;
  }): Promise<Stripe.Account> {
    return this.stripe.accounts.create({
      type: "express",
      email: params.email,
      ...(params.country ? { country: params.country } : {}),
      capabilities: {
        card_payments: { requested: true },
        transfers: { requested: true },
      },
      business_profile: params.profileUrl ? { url: params.profileUrl } : undefined,
      metadata: { userId: params.userId, hostProfileId: params.hostProfileId },
    });
  }

  async createOnboardingLink(accountId: string, returnUrl: string, refreshUrl: string) {
    return this.stripe.accountLinks.create({
      account: accountId,
      return_url: returnUrl,
      refresh_url: refreshUrl,
      type: "account_onboarding",
    });
  }

  async retrieveAccount(accountId: string): Promise<Stripe.Account> {
    return this.stripe.accounts.retrieve(accountId);
  }

  /** One-time link into the host's Stripe Express dashboard. */
  async createDashboardLoginLink(accountId: string): Promise<string> {
    const link = await this.stripe.accounts.createLoginLink(accountId);
    return link.url;
  }

  public verifyWebhookSignature(
    payload: string,
    signature: string,
  ): Stripe.Event {
    if (!this.webhookSecret) {
      throw new InternalServerErrorException(
        "STRIPE_WEBHOOK_SECRET not configured",
      );
    }
    return this.stripe.webhooks.constructEvent(
      payload,
      signature,
      this.webhookSecret,
    );
  }
}
