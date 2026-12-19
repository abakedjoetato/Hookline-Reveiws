import { LiveSessionStatus, type PrismaClient } from "@platform/database";

/**
 * Collab lives, the parts other services need: which live a station's page
 * should use, which collab a payment belongs to, and how a host share is cut.
 *
 * A collab shares the lead host's live. While it's ACTIVE, every member
 * station's page, overlays and submit window use that live, and paid songs
 * in it are charged to TheQueue and split between the hosts.
 */

export const COLLAB_ON_AIR = [LiveSessionStatus.LIVE, LiveSessionStatus.PAUSED];

type Db = Pick<PrismaClient, "collabLive" | "collabMember" | "liveSession">;

export interface CollabPayoutMember {
  id: string;
  hostId: string;
  stationId: string;
  sharePercent: number;
  payoutAccountId: string;
  isLead: boolean;
}

/** The active collab sharing this live, with each member's payout account */
export async function activeCollabForSession(db: Db, liveSessionId: string) {
  const collab = await db.collabLive.findFirst({
    where: { leadSessionId: liveSessionId, status: "ACTIVE" },
    include: { members: { where: { status: "ACCEPTED" } } },
  });
  if (!collab) return null;
  const members = collab.members.filter((m): m is typeof m & { payoutAccountId: string } => Boolean(m.payoutAccountId));
  // Every member accepted with a payout account; anything else isn't a usable split
  if (members.length !== collab.members.length || members.length < 2) return null;
  if (members.reduce((n, m) => n + m.sharePercent, 0) !== 100) return null;
  return {
    id: collab.id,
    leadStationId: collab.leadStationId,
    members: members.map<CollabPayoutMember>((m) => ({
      id: m.id,
      hostId: m.hostId,
      stationId: m.stationId,
      sharePercent: m.sharePercent,
      payoutAccountId: m.payoutAccountId,
      isLead: m.isLead,
    })),
  };
}

/**
 * The collab live a member station's page should show: the lead's live, when
 * this station is an accepted guest in an active collab and the lead is on air.
 */
export async function sharedLiveForStation(db: Db, stationId: string) {
  const member = await db.collabMember.findFirst({
    where: { stationId, isLead: false, status: "ACCEPTED", collab: { status: "ACTIVE" } },
    orderBy: { respondedAt: "desc" },
    select: { collab: { select: { id: true, leadSessionId: true, leadStationId: true } } },
  });
  if (!member) return null;
  const live = await db.liveSession.findFirst({
    where: { id: member.collab.leadSessionId, status: { in: COLLAB_ON_AIR } },
    select: { id: true, currentQueueEntryId: true },
  });
  return live ? { ...live, collabId: member.collab.id, leadStationId: member.collab.leadStationId } : null;
}

/**
 * Cuts a host share into each member's part by their percentage. Whole cents
 * only; leftover cents go to the largest remainders, then to the lead, so the
 * parts always add up to the share exactly.
 */
export function splitHostShare<T extends { sharePercent: number; isLead: boolean }>(
  hostCents: number,
  members: T[],
): Array<T & { amountCents: number }> {
  const raw = members.map((m) => (hostCents * m.sharePercent) / 100);
  const parts = raw.map((r) => Math.floor(r));
  let left = hostCents - parts.reduce((n, p) => n + p, 0);
  const order = members
    .map((m, i) => ({ i, frac: raw[i] - parts[i], lead: m.isLead }))
    .sort((a, b) => b.frac - a.frac || Number(b.lead) - Number(a.lead));
  for (let k = 0; left > 0 && k < order.length; k++, left--) parts[order[k].i] += 1;
  return members.map((m, i) => ({ ...m, amountCents: parts[i] }));
}

/** How much of each transfer to take back once `refundedCents` of the payment is refunded */
export function reversalTargets(
  transfers: Array<{ id: string; amountCents: number }>,
  grossCents: number,
  refundedCents: number,
) {
  const ratio = grossCents > 0 ? Math.min(1, Math.max(0, refundedCents / grossCents)) : 0;
  return transfers.map((t) => ({
    id: t.id,
    // A full refund takes back everything; a partial one its share, rounded down
    targetCents: ratio >= 1 ? t.amountCents : Math.floor(t.amountCents * ratio),
  }));
}
