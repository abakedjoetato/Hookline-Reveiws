import { PrismaClient, QueueStatus } from "@platform/database";
import type { QueueCaps } from "@platform/types";

/**
 * Queue caps: the most songs a host lets wait at once, for the free line and
 * for each priority tier. When a line is full it closes by itself and opens
 * again as songs play. Stored in station_settings and read live, so changes
 * apply straight away, even mid-broadcast.
 */
export const FREE_LINE_CAP_KEY = "caps.free_line";
export const TIER_CAP_PREFIX = "caps.tier.";
export const MAX_CAP = 500;

type SettingRow = { key: string; value: string };

const asCap = (v: string | undefined) => {
  const n = v === undefined ? NaN : parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, MAX_CAP) : null;
};

export function readQueueCaps(rows: SettingRow[]): QueueCaps {
  const tiers: Record<string, number | null> = {};
  for (const r of rows) {
    if (r.key.startsWith(TIER_CAP_PREFIX)) {
      const cap = asCap(r.value);
      if (cap) tiers[r.key.slice(TIER_CAP_PREFIX.length)] = cap;
    }
  }
  return { freeLine: asCap(rows.find((r) => r.key === FREE_LINE_CAP_KEY)?.value), tiers };
}

/** Station-setting rows to write for a caps update (0 / null = no cap) */
export function capRows(caps: Partial<QueueCaps>): { key: string; value: string }[] {
  const rows: { key: string; value: string }[] = [];
  if (caps.freeLine !== undefined) rows.push({ key: FREE_LINE_CAP_KEY, value: String(caps.freeLine ?? 0) });
  for (const [tierId, cap] of Object.entries(caps.tiers ?? {})) {
    rows.push({ key: `${TIER_CAP_PREFIX}${tierId}`, value: String(cap ?? 0) });
  }
  return rows;
}

/** Songs waiting now: free line, and per station tier (by the tier's id, not the live snapshot) */
export async function waitingNow(prisma: PrismaClient, liveSessionId: string) {
  const rows = await prisma.queueEntry.findMany({
    where: {
      liveSessionId,
      status: { in: [QueueStatus.QUEUED, QueueStatus.NEXT, QueueStatus.AWAITING_PAYMENT] },
    },
    select: { submission: { select: { isPriority: true, priorityTierSnapshot: { select: { priorityTierId: true } } } } },
  });
  let free = 0;
  const byTier = new Map<string, number>();
  for (const r of rows) {
    const tierId = r.submission.priorityTierSnapshot?.priorityTierId;
    if (!r.submission.isPriority || !tierId) free += 1;
    else byTier.set(tierId, (byTier.get(tierId) ?? 0) + 1);
  }
  return { free, byTier };
}
