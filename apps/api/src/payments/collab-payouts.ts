import { generateUuidV7, type PrismaClient } from "@platform/database";
import type Stripe from "stripe";
import { reversalTargets, splitHostShare } from "../collab/collab-core";
import type { StripeService } from "./stripe.service";

/**
 * Money for collab lives. A paid song in an active collab is charged to
 * TheQueue's own account (no destination). Once it's paid, each host's part
 * of the 85% host share is sent to them as a Stripe transfer tied to the
 * charge; a refund takes the same proportion back from each host.
 *
 * Both steps are safe to repeat: each transfer has its own row and a Stripe
 * idempotency key, so a retried webhook only sends what's still missing.
 */

type Db = Pick<PrismaClient, "collabMember" | "collabTransfer" | "payment">;

/** Members whose shares a collab payment pays: everyone who accepted, even if they left since */
export async function collabPayees(db: Pick<PrismaClient, "collabMember">, collabId: string) {
  const members = await db.collabMember.findMany({
    where: { collabId, status: { in: ["ACCEPTED", "LEFT"] }, payoutAccountId: { not: null } },
    orderBy: [{ isLead: "desc" }, { id: "asc" }],
  });
  return members.map((m) => ({
    id: m.id,
    hostId: m.hostId,
    sharePercent: m.sharePercent,
    isLead: m.isLead,
    payoutAccountId: m.payoutAccountId as string,
  }));
}

/** Each host's part of a payment's host share, by their agreed percentage */
export async function collabShares(db: Pick<PrismaClient, "collabMember">, collabId: string, hostCents: number) {
  const payees = await collabPayees(db, collabId);
  if (payees.reduce((n, m) => n + m.sharePercent, 0) !== 100) {
    throw new Error(`Collab ${collabId} shares don't add up to 100%`);
  }
  return splitHostShare(hostCents, payees);
}

function chargeIdOf(intent: Stripe.PaymentIntent): string | null {
  const c = intent.latest_charge;
  if (!c) return null;
  return typeof c === "string" ? c : c.id;
}

/**
 * Sends each host their share of a paid collab payment. Throws if any
 * transfer couldn't be sent, so Stripe retries the webhook (the ones
 * already sent are skipped).
 */
export async function sendCollabShares(db: Db, stripe: StripeService, intent: Stripe.PaymentIntent) {
  const collabId = intent.metadata?.collabId;
  if (!collabId) return { sent: 0 };
  const payment = await db.payment.findUnique({ where: { providerPaymentId: intent.id } });
  if (!payment) throw new Error(`Collab payment not found for ${intent.id}`);
  const chargeId = chargeIdOf(intent);
  if (!chargeId) throw new Error(`Collab payment ${payment.id} has no charge yet`);

  const parts = await collabShares(db, collabId, payment.hostAllocationCents);
  const failures: string[] = [];
  let sent = 0;
  for (const part of parts) {
    if (part.amountCents <= 0) continue;
    const row = await db.collabTransfer.upsert({
      where: { paymentId_memberId: { paymentId: payment.id, memberId: part.id } },
      update: {},
      create: {
        id: generateUuidV7(),
        paymentId: payment.id,
        collabId,
        memberId: part.id,
        hostId: part.hostId,
        amountCents: part.amountCents,
        destination: part.payoutAccountId,
      },
    });
    if (row.status === "SENT") continue;
    try {
      const transfer = await stripe.createTransfer({
        amountCents: row.amountCents,
        destination: row.destination,
        sourceChargeId: chargeId,
        transferGroup: `collab_${collabId}`,
        idempotencyKey: `collab_${payment.id}_${part.id}`,
        metadata: { collabId, paymentId: payment.id, memberId: part.id },
      });
      await db.collabTransfer.update({
        where: { id: row.id },
        data: { status: "SENT", providerTransferId: transfer.id, sentAt: new Date(), error: null },
      });
      sent += 1;
    } catch (err: any) {
      const message = String(err?.message ?? err).slice(0, 500);
      await db.collabTransfer.update({ where: { id: row.id }, data: { status: "FAILED", error: message } });
      failures.push(`${part.id}: ${message}`);
    }
  }
  if (failures.length) throw new Error(`Collab shares not sent for payment ${payment.id}: ${failures.join("; ")}`);
  return { sent };
}

/**
 * After a refund, takes back the same proportion of every host's share
 * (all of it for a full refund). Throws if any reversal failed, so the
 * webhook is retried.
 */
export async function reverseCollabShares(db: Db, stripe: StripeService, paymentId: string, refundedCents: number) {
  const payment = await db.payment.findUnique({ where: { id: paymentId } });
  if (!payment) return { reversed: 0 };
  const transfers = await db.collabTransfer.findMany({ where: { paymentId, status: "SENT" } });
  if (!transfers.length) return { reversed: 0 };
  const targets = new Map(
    reversalTargets(transfers, payment.grossAmountCents, refundedCents).map((t) => [t.id, t.targetCents]),
  );
  const failures: string[] = [];
  let reversed = 0;
  for (const t of transfers) {
    const target = targets.get(t.id) ?? 0;
    const delta = target - t.reversedCents;
    if (delta <= 0 || !t.providerTransferId) continue;
    try {
      await stripe.reverseTransfer(t.providerTransferId, delta, `collab_rev_${t.id}_${target}`);
      await db.collabTransfer.update({ where: { id: t.id }, data: { reversedCents: target } });
      reversed += delta;
    } catch (err: any) {
      failures.push(`${t.id}: ${String(err?.message ?? err).slice(0, 300)}`);
    }
  }
  if (failures.length) throw new Error(`Collab shares not taken back for payment ${paymentId}: ${failures.join("; ")}`);
  return { reversed };
}
