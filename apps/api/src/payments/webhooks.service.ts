import { appendQueueEvent } from "../live-sessions/queue-events";
import { applyPriorityBoosts } from "./priority-boosts";
import { adoptEntryIntoSession } from "../live-sessions/carry-over";
import { Injectable, Logger } from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";
import { splitPayment } from "@platform/config";
import { postLedgerTransaction } from "./ledger";
import { StripeFeesService } from "./stripe-fees.service";
import { StripeService } from "./stripe.service";
import { collabShares, reverseCollabShares, sendCollabShares } from "./collab-payouts";
import { LiveSessionsEventService, type QueueChangeReason } from "../live-sessions/live-sessions-event.service";
import {
  PrismaClient,
  PaymentStatus,
  QueueStatus,
  generateUuidV7,
} from "@platform/database";
import { QueueOrderingService } from "../live-sessions/queue-ordering/queue-ordering.service";
import { ReorderIntent } from "../live-sessions/dto/live-session.dto";
import Stripe from "stripe";
import * as crypto from "crypto";

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly queueOrderingService: QueueOrderingService,
    private readonly moduleRef: ModuleRef,
  ) {}

  async processEvent(event: Stripe.Event, rawBody: string) {
    const payloadHash = crypto
      .createHash("sha256")
      .update(rawBody)
      .digest("hex");

    // Idempotency / deduplication check
    const existingEvent = await this.prisma.paymentProviderEvent.findUnique({
      where: { providerEventId: event.id },
    });

    if (existingEvent && existingEvent.processingState === "COMPLETED") {
      this.logger.log(`Skipping already completed webhook event: ${event.id}`);
      return;
    }

    const providerEvent = await this.prisma.paymentProviderEvent.upsert({
      where: { providerEventId: event.id },
      update: {
        processingAttempts: { increment: 1 },
      },
      create: {
        id: generateUuidV7(),
        provider: "STRIPE",
        providerEventId: event.id,
        eventType: event.type,
        payloadHash,
        payloadText: JSON.stringify(event.data.object),
        processingState: "PENDING",
      },
    });

    try {
      const kind = (event.data.object as any)?.metadata?.kind;
      if (kind === "tip") {
        // Tips are kept apart from submission payments
        await this.handleTipEvent(event);
      } else if (event.type === "payment_intent.succeeded") {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        await this.handlePaymentIntentSucceeded(paymentIntent);
        // Collab lives: send each host their share (throws so Stripe retries what's missing)
        if (paymentIntent.metadata?.collabId) await this.sendCollabShares(paymentIntent);
      } else if (
        event.type === "payment_intent.payment_failed" ||
        event.type === "payment_intent.canceled"
      ) {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        await this.handlePaymentIntentFailed(paymentIntent);
      } else if (event.type === "checkout.session.expired") {
        await this.handleCheckoutExpired(event.data.object as Stripe.Checkout.Session);
      } else if (event.type === "charge.refunded") {
        const charge = event.data.object as Stripe.Charge;
        if (!(await this.handleTipRefund(charge))) {
          await this.handleChargeRefunded(charge);
          await this.reverseCollabSharesFor(charge);
        }
      } else if (event.type === "charge.dispute.created") {
        await this.handleDispute(event.data.object as Stripe.Dispute, "OPENED");
      } else if (event.type === "charge.dispute.closed") {
        await this.handleDispute(event.data.object as Stripe.Dispute, "CLOSED");
      } else if (event.type === "account.updated") {
        await this.handleAccountUpdated(event.data.object as Stripe.Account);
      }

      // Mark as completed
      await this.prisma.paymentProviderEvent.update({
        where: { id: providerEvent.id },
        data: {
          processingState: "COMPLETED",
          processedAt: new Date(),
          errorState: null,
        },
      });

      // Note Stripe's processing fee for the owner's income panel. Runs after
      // the webhook is done and never fails it; a miss is filled in later.
      if (event.type === "payment_intent.succeeded") {
        const fees = this.feesService();
        if (typeof fees?.recordFeeQuietly === "function") {
          void fees.recordFeeQuietly((event.data.object as Stripe.PaymentIntent).id);
        }
      }
    } catch (error: any) {
      this.logger.error(
        `Error processing webhook event ${event.id}: ${error.message}`,
      );
      await this.prisma.paymentProviderEvent.update({
        where: { id: providerEvent.id },
        data: { processingState: "FAILED", errorState: error.message },
      });
      throw error;
    }
  }

  private stripe(): StripeService | null {
    try {
      return this.moduleRef.get(StripeService, { strict: false }) ?? null;
    } catch {
      return null;
    }
  }

  private async sendCollabShares(intent: Stripe.PaymentIntent) {
    const stripe = this.stripe();
    if (!stripe) throw new Error("Stripe isn't available to send collab shares");
    const { sent } = await sendCollabShares(this.prisma, stripe, intent);
    if (sent) this.logger.log(`Sent ${sent} collab share(s) for ${intent.id}`);
  }

  /** A refunded collab payment takes the same part of each host's share back */
  private async reverseCollabSharesFor(charge: Stripe.Charge) {
    const paymentIntentId =
      typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
    if (!paymentIntentId) return;
    const payment = await this.prisma.payment.findUnique({ where: { providerPaymentId: paymentIntentId } });
    if (!payment) return;
    const hasShares = await this.prisma.collabTransfer.count({ where: { paymentId: payment.id } });
    if (!hasShares) return;
    const stripe = this.stripe();
    if (!stripe) throw new Error("Stripe isn't available to take back collab shares");
    const { reversed } = await reverseCollabShares(this.prisma, stripe, payment.id, charge.amount_refunded ?? 0);
    if (reversed) this.logger.log(`Took back ${reversed} cents of collab shares for payment ${payment.id}`);
  }

  private moduleRefEvents(): LiveSessionsEventService | null {
    try {
      return this.moduleRef.get(LiveSessionsEventService, { strict: false }) ?? null;
    } catch {
      return null;
    }
  }

  /** Tells the live's watchers its queue changed after a payment event (see queueChanged) */
  private async announceQueueChange(providerPaymentId: string | null | undefined, reason: QueueChangeReason) {
    if (!providerPaymentId) return;
    try {
      const events = this.moduleRefEvents();
      if (!events) return;
      const payment = await this.prisma.payment.findUnique({
        where: { providerPaymentId },
        select: { submission: { select: { liveSessionId: true, queueEntry: { select: { id: true } } } } },
      });
      events.queueChanged(payment?.submission?.liveSessionId, reason, payment?.submission?.queueEntry?.id);
    } catch {
      // Live messages are a convenience; pages still refresh on their own
    }
  }

  private feesService(): StripeFeesService | null {
    try {
      return this.moduleRef.get(StripeFeesService, { strict: false }) ?? null;
    } catch {
      return null;
    }
  }

  private async handlePaymentIntentSucceeded(
    paymentIntent: Stripe.PaymentIntent,
  ) {
    // Perform all state transitions in a single atomic transaction
    await this.prisma.$transaction(async (tx) => {
      // Find the payment record
      await this.linkCheckoutPayment(tx, paymentIntent);
      // The host may have restarted their live while this person was paying
      await this.followRestartedLive(tx, paymentIntent.id);
      const payment = await tx.payment.findUnique({
        where: { providerPaymentId: paymentIntent.id },
        include: {
          submission: {
            include: {
              queueEntry: true,
              liveSession: { select: { id: true, station: { select: { hostId: true } } } },
            },
          },
        },
      });

      if (!payment) {
        throw new Error(
          `Payment record not found for PaymentIntent: ${paymentIntent.id}`,
        );
      }

      if (payment.status === PaymentStatus.SETTLED) {
        // Already processed
        return;
      }

      // 1. Mark Payment as SETTLED
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: PaymentStatus.SETTLED, settledAt: new Date() },
      });

      const collabId = paymentIntent.metadata?.collabId || null;
      const destinationAccount = collabId
        ? `collab:${collabId}`
        : (paymentIntent.transfer_data?.destination as string) || "";

      // 2. Create Payment Allocation
      await tx.paymentAllocation.create({
        data: {
          id: generateUuidV7(),
          paymentId: payment.id,
          grossAmountCents: payment.grossAmountCents,
          hostPercentage: 85.0,
          platformPercentage: 15.0,
          hostAmountCents: payment.hostAllocationCents,
          platformGrossAmountCents: payment.platformAllocationCents,
          currency: payment.currency,
          stripeConnectedAccountDest: destinationAccount,
        },
      });

      // 3. Post the balanced ledger transaction for the capture:
      //    gross in, host share passed through to Connect, platform fee kept.
      await postLedgerTransaction(tx, {
        idempotencyKey: `webhook_${paymentIntent.id}_capture`,
        description: `Capture payment ${payment.id}`,
        systemSource: "PAYMENT_CAPTURE",
        paymentId: payment.id,
        lines: [
          { account: "PAYMENT_CLEARING", amountCents: payment.grossAmountCents },
          { account: "HOST_PAYABLE", amountCents: -payment.hostAllocationCents },
          { account: "PLATFORM_COMMISSION", amountCents: -payment.platformAllocationCents },
        ],
      });

      // 4. Record the host's earning (powers the host income page)
      const hostProfileId = payment.submission?.liveSession?.station?.hostId;
      if (collabId) {
        // A collab live: each host earns their agreed part of the host share
        const parts = await collabShares(tx, collabId, payment.hostAllocationCents);
        for (const part of parts) {
          const recorded = await tx.hostEarning.findFirst({ where: { paymentId: payment.id, hostId: part.hostId } });
          if (recorded) continue;
          await tx.hostEarning.create({
            data: {
              id: generateUuidV7(),
              hostId: part.hostId,
              paymentId: payment.id,
              submissionId: payment.submissionId,
              liveSessionId: payment.submission?.liveSession?.id ?? null,
              grossAmountCents: payment.grossAmountCents,
              hostShareCents: part.amountCents,
              status: "ALLOCATED_TO_STRIPE",
              allocatedAt: new Date(),
            },
          });
        }
      } else if (hostProfileId) {
        const alreadyRecorded = await tx.hostEarning.findFirst({ where: { paymentId: payment.id } });
        if (!alreadyRecorded) {
          await tx.hostEarning.create({
            data: {
              id: generateUuidV7(),
              hostId: hostProfileId,
              paymentId: payment.id,
              submissionId: payment.submissionId,
              liveSessionId: payment.submission?.liveSession?.id ?? null,
              grossAmountCents: payment.grossAmountCents,
              hostShareCents: payment.hostAllocationCents,
              status: "ALLOCATED_TO_STRIPE",
              allocatedAt: new Date(),
            },
          });
        }
      } else {
        this.logger.error(`No host found for payment ${payment.id}; host earning not recorded`);
      }

      // 5. Activate Submission & Queue Entry
      if (payment.submission && payment.submission.queueEntry) {
        const isUpgrade = paymentIntent.metadata?.upgradeSubmissionId;

        if (isUpgrade) {
          const submission = payment.submission;
          const liveSessionId = submission.liveSessionId;
          // The song may have moved into a newer live while they paid: use
          // that live's version of the tier
          const newTierSnapshotId =
            (await this.sameTierIn(tx, paymentIntent.metadata.tierSnapshotId, liveSessionId))?.id ??
            paymentIntent.metadata.tierSnapshotId;

          // Get target tier details
          const newTier = await tx.livePriorityTierSnapshot.findUnique({
            where: { id: newTierSnapshotId },
          });

          if (!newTier) throw new Error("Target tier not found for upgrade");

          const destinationEntries = await tx.queueEntry.findMany({
            where: {
              liveSessionId,
              priorityRank: newTier.priorityRank,
              status: { in: ["QUEUED", "NEXT"] },
            },
            orderBy: { sortOrder: "asc" },
          });

          const { midpoint: newSortOrder, needsRebalance } =
            this.queueOrderingService.calculateNewSortOrder(
              ReorderIntent.BOTTOM,
              destinationEntries as any,
              undefined,
            );

          const wasFree = !submission.isPriority;
          const creditCents = Number(paymentIntent.metadata?.creditCents ?? 0) || 0;

          // Update Submission to priority. It's now paid through TheQueue at
          // this tier, so any "paid outside" note from the host no longer applies.
          await tx.submission.update({
            where: { id: submission.id },
            data: {
              isPriority: true,
              priorityTierSnapshotId: newTierSnapshotId,
              currentQueueStatus: QueueStatus.QUEUED,
              priorityGrantedByHostAt: null,
              priorityGrantNote: null,
            },
          });

          if (needsRebalance) {
            const rebalanced =
              this.queueOrderingService.generateRebalanceUpdates([
                ...destinationEntries,
                submission.queueEntry,
              ]);
            for (const update of rebalanced) {
              await tx.queueEntry.update({
                where: { id: update.id },
                data: {
                  sortOrder: update.sortOrder,
                  ...(update.id === submission.queueEntry.id
                    ? {
                        priorityRank: newTier.priorityRank,
                        status: QueueStatus.QUEUED,
                      }
                    : {}),
                },
              });
            }
          } else {
            // Update QueueEntry
            await tx.queueEntry.update({
              where: { id: submission.queueEntry.id },
              data: {
                priorityRank: newTier.priorityRank,
                sortOrder: newSortOrder!,
                status: QueueStatus.QUEUED,
              },
            });
          }

          // Decrement active Free capacity if applicable, but retain historical usage.
          const usage = await tx.userLiveSubmissionUsage.findUnique({
            where: {
              userId_liveSessionId: {
                userId: submission.submittingUserId,
                liveSessionId,
              },
            },
          });

          // A song moving from one tier to another isn't a new paid submission
          if (usage && wasFree) {
            await tx.userLiveSubmissionUsage.update({
              where: { id: usage.id },
              data: {
                paidUsedCount: { increment: 1 },
              },
            });
          }

          await tx.submissionUpgrade.create({
            data: {
              id: generateUuidV7(),
              submissionId: submission.id,
              queueEntryId: submission.queueEntry.id,
              previousTierSnapshotId: submission.priorityTierSnapshotId || null,
              newTierSnapshotId: newTierSnapshotId,
              originalPaymentId: null,
              upgradePaymentId: payment.id,
              previousTotalPaidCents: creditCents,
              upgradeAmountCents: payment.grossAmountCents,
              newTotalPaidCents: creditCents + payment.grossAmountCents,
              upgradedByUserId: payment.payingUserId,
            },
          });

          // Queue Audit Event for Upgrade
          await appendQueueEvent(tx, {
              queueEntryId: submission.queueEntry.id,
              liveSessionId,
              actingUserId: payment.payingUserId,
              eventType: "TIER_UPGRADE",
              newState: QueueStatus.QUEUED,
            });
        } else {
          // New Submission: one payment can cover several songs (a multi-song
          // tier). They share a bundle id; place them in the order picked.
          const lead = payment.submission;
          const liveSessionId = lead.liveSessionId;
          const songs = lead.bundleId
            ? await tx.submission.findMany({
                where: { bundleId: lead.bundleId },
                include: { queueEntry: true },
                orderBy: { submittedAt: "asc" },
              })
            : [lead];
          songs.sort((a, b) => (a.id === lead.id ? -1 : b.id === lead.id ? 1 : a.id.localeCompare(b.id)));

          for (const submission of songs) {
            if (!submission.queueEntry) continue;
            if (submission.queueEntry.status !== QueueStatus.AWAITING_PAYMENT) continue;
            const priorityRank = submission.queueEntry.priorityRank;

            const destinationEntries = await tx.queueEntry.findMany({
              where: {
                liveSessionId,
                priorityRank,
                status: { in: [QueueStatus.QUEUED, QueueStatus.NEXT] },
              },
              orderBy: { sortOrder: "asc" },
            });

            const { midpoint: newSortOrder, needsRebalance } =
              this.queueOrderingService.calculateNewSortOrder(
                ReorderIntent.BOTTOM,
                destinationEntries as any,
                undefined,
              );

            await tx.submission.update({
              where: { id: submission.id },
              data: { currentQueueStatus: QueueStatus.QUEUED },
            });

            if (needsRebalance) {
              const rebalanced =
                this.queueOrderingService.generateRebalanceUpdates([
                  ...destinationEntries,
                  submission.queueEntry,
                ]);
              for (const update of rebalanced) {
                await tx.queueEntry.update({
                  where: { id: update.id },
                  data: {
                    sortOrder: update.sortOrder,
                    ...(update.id === submission.queueEntry.id
                      ? { status: QueueStatus.QUEUED }
                      : {}),
                  },
                });
              }
            } else {
              await tx.queueEntry.update({
                where: { id: submission.queueEntry.id },
                data: {
                  status: QueueStatus.QUEUED,
                  sortOrder: newSortOrder!,
                },
              });
            }

            // Queue Audit Event for Submission
            await appendQueueEvent(tx, {
                queueEntryId: submission.queueEntry.id,
                liveSessionId,
                actingUserId: payment.payingUserId,
                eventType: "SUBMIT",
                newState: QueueStatus.QUEUED,
              });
          }

        }

        // Other slots in the purchase (multi-song tiers, also on boosts):
        // lift a queued song or a random free-line song
        await applyPriorityBoosts(tx, this.queueOrderingService, payment.id);

        // Consume active reservation
        await tx.priorityTierReservation.updateMany({
          where: {
            userId: payment.payingUserId,
            trackId: payment.submission.sourceTrackId,
            status: "ACTIVE",
          },
          data: {
            status: "CONSUMED",
            consumedAt: new Date(),
          },
        });

        // Increment queueRevision to notify clients of the change
        await tx.liveSession.update({
          where: { id: payment.submission.liveSessionId },
          data: { queueRevision: { increment: 1 } },
        });
      }
    });
    await this.announceQueueChange(paymentIntent.id, "paid");
  }

  /** A tip was paid, or its checkout page expired unpaid. */
  private async handleTipEvent(event: Stripe.Event) {
    const object = event.data.object as any;
    const tipId = object?.metadata?.tipId as string | undefined;
    if (!tipId) return;
    const tip = await this.prisma.tip.findUnique({ where: { id: tipId } });
    if (!tip) throw new Error(`Tip not found: ${tipId}`);

    if (event.type === "payment_intent.succeeded") {
      if (tip.status === "SUCCEEDED") return;
      await this.prisma.tip.update({
        where: { id: tipId },
        data: { status: "SUCCEEDED", providerPaymentId: object.id, succeededAt: new Date() },
      });
    } else if (event.type === "checkout.session.expired") {
      if (tip.status !== "PENDING") return;
      await this.prisma.tip.update({ where: { id: tipId }, data: { status: "FAILED" } });
    }
    // A declined card can be retried on Stripe's page, so failed attempts don't end the tip
  }

  /** Refunds of tips (from the Stripe dashboard). Returns false if the charge wasn't a tip. */
  private async handleTipRefund(charge: Stripe.Charge): Promise<boolean> {
    const paymentIntentId =
      typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
    if (!paymentIntentId) return false;
    const tip = await this.prisma.tip.findUnique({ where: { providerPaymentId: paymentIntentId } });
    if (!tip) return false;
    const refunded = Math.min(charge.amount_refunded ?? 0, tip.amountCents);
    await this.prisma.tip.update({
      where: { id: tip.id },
      data: {
        refundedCents: refunded,
        ...(refunded >= tip.amountCents ? { status: "REFUNDED" as const } : {}),
      },
    });
    return true;
  }

  /**
   * Payments made on Stripe's checkout page are saved against the checkout
   * session (its payment intent doesn't exist until the person pays). The
   * first payment-intent event links them by our payment id in the metadata.
   */
  /**
   * If the host ended the live and started a new one while someone was on
   * Stripe's checkout page, the songs they paid for (and any queue or random
   * picks in the purchase) move into the live that's on now, keeping their
   * tier. With the host offline nothing moves here: the songs come across
   * when they next go live, like everything else still waiting.
   */
  private async followRestartedLive(tx: any, providerPaymentId: string) {
    const payment = await tx.payment.findUnique({
      where: { providerPaymentId },
      select: { id: true, status: true, submission: { include: { queueEntry: true } } },
    });
    const lead = payment?.submission;
    if (!payment || payment.status === PaymentStatus.SETTLED || !lead?.queueEntry) return;
    const session = await tx.liveSession.findUnique({ where: { id: lead.liveSessionId }, select: { status: true, stationId: true } });
    if (!session || session.status !== "ENDED") return;
    const current = await tx.liveSession.findFirst({
      where: { stationId: session.stationId, status: { in: ["LIVE", "PAUSED", "PREPARING"] } },
      orderBy: { startedAt: "desc" },
      select: { id: true },
    });
    if (!current || current.id === lead.liveSessionId) return;

    const songs = lead.bundleId
      ? await tx.submission.findMany({ where: { bundleId: lead.bundleId }, include: { queueEntry: true } })
      : [lead];
    for (const s of songs) {
      if (!s.queueEntry || s.queueEntry.liveSessionId === current.id) continue;
      await adoptEntryIntoSession(
        tx,
        { id: s.queueEntry.id, liveSessionId: s.queueEntry.liveSessionId, submissionId: s.id, carryoverFromSessionId: s.queueEntry.carryoverFromSessionId },
        current.id,
      );
    }
    // Picks in the purchase look for songs in the live that's on now
    const boosts = await tx.priorityBoost.findMany({ where: { paymentId: payment.id, status: "PENDING" } });
    for (const b of boosts) {
      const tier = await this.sameTierIn(tx, b.tierSnapshotId, current.id);
      await tx.priorityBoost.update({ where: { id: b.id }, data: { liveSessionId: current.id, tierSnapshotId: tier?.id ?? b.tierSnapshotId } });
    }
    this.logger.log(`Payment ${payment.id} completed after a restart; moved into live ${current.id}`);
  }

  /** The same station tier's snapshot in another live (null if it isn't offered there) */
  private async sameTierIn(tx: any, tierSnapshotId: string, liveSessionId: string) {
    const snap = await tx.livePriorityTierSnapshot.findUnique({ where: { id: tierSnapshotId }, select: { liveSessionId: true, priorityTierId: true } });
    if (!snap) return null;
    if (snap.liveSessionId === liveSessionId) return { id: tierSnapshotId };
    return tx.livePriorityTierSnapshot.findFirst({ where: { liveSessionId, priorityTierId: snap.priorityTierId }, select: { id: true } });
  }

  private async linkCheckoutPayment(tx: any, paymentIntent: Stripe.PaymentIntent) {
    const paymentId = paymentIntent.metadata?.paymentId;
    if (!paymentId) return;
    const existing = await tx.payment.findUnique({ where: { providerPaymentId: paymentIntent.id } });
    if (existing) return;
    const byId = await tx.payment.findUnique({ where: { id: paymentId } });
    if (byId && byId.providerPaymentId !== paymentIntent.id) {
      await tx.payment.update({ where: { id: byId.id }, data: { providerPaymentId: paymentIntent.id } });
    }
  }

  private async handlePaymentIntentFailed(paymentIntent: Stripe.PaymentIntent) {
    // On Stripe's checkout page a declined card can simply be retried, so a
    // failed attempt doesn't end the purchase; the page expiring does
    // (checkout.session.expired).
    if (paymentIntent.metadata?.checkout === "1") return;
    await this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({
        where: { providerPaymentId: paymentIntent.id },
        include: {
          submission: {
            include: { queueEntry: true },
          },
        },
      });
      await this.failPayment(tx, payment, paymentIntent.metadata ?? {});
    });    await this.announceQueueChange(paymentIntent.id, "payment-failed");
  }

  /** The person left Stripe's checkout page without paying and it expired. */
  private async handleCheckoutExpired(session: Stripe.Checkout.Session) {
    let sessionLive: string | null = null;
    await this.prisma.$transaction(async (tx) => {
      const include = { submission: { include: { queueEntry: true } } } as const;
      const payment =
        (await tx.payment.findUnique({ where: { providerPaymentId: session.id }, include })) ??
        (session.metadata?.paymentId
          ? await tx.payment.findUnique({ where: { id: session.metadata.paymentId }, include })
          : null);
      await this.failPayment(tx, payment, session.metadata ?? {});
      sessionLive = payment?.submission?.liveSessionId ?? null;
    });
    this.moduleRefEvents()?.queueChanged(sessionLive, "payment-failed");
  }

  /** Marks an unpaid payment failed and takes its songs out of the queue. */
  private async failPayment(tx: any, payment: any, metadata: Record<string, string>) {
    {
      if (!payment || payment.status === PaymentStatus.SETTLED || payment.status === PaymentStatus.FAILED) {
        return;
      }

      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: PaymentStatus.FAILED,
          failedAt: new Date(),
        },
      });

      if (payment.submission) {
        // Release active reservation
        await tx.priorityTierReservation.updateMany({
          where: {
            userId: payment.payingUserId,
            trackId: payment.submission.sourceTrackId,
            status: "ACTIVE",
          },
          data: {
            status: "RELEASED",
            releasedAt: new Date(),
          },
        });

        const isUpgrade = metadata?.upgradeSubmissionId;
        if (!isUpgrade) {
          // Never convert to free line; reject every song the payment covered
          const lead = payment.submission;
          const songs = lead.bundleId
            ? await tx.submission.findMany({
                where: { bundleId: lead.bundleId },
                include: { queueEntry: true },
              })
            : [lead];
          for (const song of songs) {
            if (song.currentQueueStatus !== QueueStatus.AWAITING_PAYMENT) continue;
            await tx.submission.update({
              where: { id: song.id },
              data: { currentQueueStatus: QueueStatus.REJECTED },
            });
            if (song.queueEntry) {
              await tx.queueEntry.update({
                where: { id: song.queueEntry.id },
                data: { status: QueueStatus.REMOVED },
              });
            }
          }
        }
      }
    }
  }

  /**
   * Refunds are issued from the Stripe dashboard with "reverse transfer" and
   * "refund application fee" on, so the host share and platform fee are both
   * returned in proportion.
   */
  private async handleChargeRefunded(charge: Stripe.Charge) {
    const paymentIntentId =
      typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
    if (!paymentIntentId) return;
    await this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({
        where: { providerPaymentId: paymentIntentId },
        include: { refunds: true },
      });
      if (!payment) return;
      const known = new Set(payment.refunds.map((r) => r.providerRefundId));
      for (const refund of charge.refunds?.data ?? []) {
        if (refund.status !== "succeeded" || known.has(refund.id)) continue;
        const split = splitPayment(refund.amount);
        const refundId = generateUuidV7();
        await tx.refund.create({
          data: {
            id: refundId,
            paymentId: payment.id,
            providerRefundId: refund.id,
            amountCents: refund.amount,
            hostReversalAmountCents: split.hostCents,
            platformReversalAmountCents: split.platformCents,
            reason: refund.reason ?? null,
            status: "SUCCEEDED",
            processedAt: new Date(refund.created * 1000),
          },
        });
        await postLedgerTransaction(tx, {
          idempotencyKey: `webhook_${refund.id}_refund`,
          description: `Refund ${refund.id} for payment ${payment.id}`,
          systemSource: "REFUND_REVERSAL",
          paymentId: payment.id,
          refundId,
          lines: [
            { account: "PAYMENT_CLEARING", amountCents: -refund.amount },
            { account: "HOST_PAYABLE", amountCents: split.hostCents },
            { account: "PLATFORM_COMMISSION", amountCents: split.platformCents },
          ],
        });
      }
      const refunded = charge.amount_refunded;
      const fully = refunded >= payment.grossAmountCents;
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          refundedAmountCents: refunded,
          status: fully ? PaymentStatus.REFUNDED : PaymentStatus.PARTIALLY_REFUNDED,
          refundedAt: new Date(),
        },
      });
      if (fully) {
        await tx.hostEarning.updateMany({
          where: { paymentId: payment.id },
          data: { status: "REFUNDED", reversedAt: new Date() },
        });
      }
    });
  }

  private async handleDispute(dispute: Stripe.Dispute, phase: "OPENED" | "CLOSED") {
    const paymentIntentId =
      typeof dispute.payment_intent === "string" ? dispute.payment_intent : dispute.payment_intent?.id;
    if (!paymentIntentId) return;
    await this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({ where: { providerPaymentId: paymentIntentId } });
      if (!payment) return;
      await tx.dispute.upsert({
        where: { providerDisputeId: dispute.id },
        create: {
          id: generateUuidV7(),
          paymentId: payment.id,
          providerDisputeId: dispute.id,
          reasonCode: dispute.reason,
          amountCents: dispute.amount,
          status: dispute.status,
        },
        update: { status: dispute.status, resolvedAt: phase === "CLOSED" ? new Date() : undefined },
      });
      if (phase === "OPENED") {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: PaymentStatus.DISPUTED, disputedAt: new Date(), disputedAmountCents: dispute.amount },
        });
        await tx.hostEarning.updateMany({ where: { paymentId: payment.id }, data: { status: "DISPUTED" } });
      } else {
        const lost = dispute.status === "lost";
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: lost ? PaymentStatus.CHARGEBACK : PaymentStatus.SETTLED },
        });
        await tx.hostEarning.updateMany({
          where: { paymentId: payment.id },
          data: lost ? { status: "REVERSED", reversedAt: new Date() } : { status: "ALLOCATED_TO_STRIPE" },
        });
      }
    });
  }

  /** Host finished (or changed) Stripe Connect onboarding. */
  private async handleAccountUpdated(account: Stripe.Account) {
    // Resolved lazily to avoid a module import cycle (HostModule imports PaymentsModule)
    const { HostService } = await import("../host/host.service");
    const hostService = this.moduleRef.get(HostService, { strict: false });
    const result = await hostService.applyStripeAccountState(account.id, account);
    if (result) await hostService.maybeAutoApprove(result.userId);
  }
}
