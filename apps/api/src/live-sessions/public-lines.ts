import { FREE_LINE_ID } from "@platform/types";
import type { PublicLine } from "@platform/types";
import type { PrismaClient } from "@platform/database";
import { readQueueCaps, waitingNow } from "../submissions/queue-caps";
import { readSkipSale, tierPriceNow } from "../submissions/skip-sales";

/**
 * The lines listeners see in a live: one for each line the host really has,
 * never a fixed set. Paid lines come from this live's own copy (the prices
 * people are charged), in the host's order, and the free line comes last.
 *
 * - A paid line the host doesn't have on isn't listed, and neither is the
 *   free line when the host went live without it. Songs still waiting in one
 *   keep it listed as closed, so they never lose their place on the page.
 * - Switching a line off during the live closes it; it stays listed.
 */
export async function publicLines(
  prisma: PrismaClient,
  session: {
    id: string;
    stationId: string;
    submissionsOpen: boolean;
    freeLineOpen: boolean;
    paidSubmissionsOpen: boolean;
  },
): Promise<PublicLine[]> {
  const [settings, tiers, freeConfig, waiting] = await Promise.all([
    prisma.stationSetting.findMany({ where: { stationId: session.stationId }, select: { key: true, value: true } }),
    prisma.livePriorityTierSnapshot.findMany({
      where: { liveSessionId: session.id },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    }),
    prisma.freeLineConfiguration.findFirst({
      where: { liveSessionId: session.id },
      orderBy: { createdAt: "desc" },
    }),
    waitingNow(prisma, session.id),
  ]);
  const caps = readQueueCaps(settings);
  const sale = readSkipSale(settings);

  const lines: PublicLine[] = [];
  for (const t of tiers) {
    const inLine = waiting.byTier.get(t.priorityTierId) ?? 0;
    if (!t.isActive && inLine === 0) continue;
    const cap = caps.tiers[t.priorityTierId];
    const open = t.isActive && session.submissionsOpen && session.paidSubmissionsOpen;
    lines.push({
      id: t.id,
      name: t.name,
      isFree: false,
      ...tierPriceNow(t, sale),
      trackCount: t.trackCount ?? 1,
      colorSlot: t.colorSlot,
      status: !open ? "CLOSED" : cap && inLine >= cap ? "FULL" : "OPEN",
    });
  }

  if (session.freeLineOpen || freeConfig?.isEnabled || waiting.free > 0) {
    const open = session.submissionsOpen && session.freeLineOpen && Boolean(freeConfig?.isEnabled);
    const full =
      (caps.freeLine !== null && waiting.free >= caps.freeLine) ||
      (Boolean(freeConfig?.totalFreeCapacityLimit) && waiting.free >= freeConfig!.totalFreeCapacityLimit!);
    lines.push({
      id: FREE_LINE_ID,
      name: "Free line",
      isFree: true,
      priceCents: 0,
      trackCount: 1,
      colorSlot: "FREE_LINE",
      status: !open ? "CLOSED" : full ? "FULL" : "OPEN",
    });
  }
  return lines;
}

/** Which line a song is in: its paid line in this live, or the free line */
export function lineIdOf(submission: { isPriority: boolean; priorityTierSnapshotId?: string | null }): string | null {
  return submission.isPriority ? submission.priorityTierSnapshotId ?? null : FREE_LINE_ID;
}
