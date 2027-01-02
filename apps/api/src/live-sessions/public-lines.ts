import { FREE_LINE_ID } from "@platform/types";
import type { PublicLine } from "@platform/types";
import type { PrismaClient } from "@platform/database";
import { FREE_LINE_CAP_KEY, TIER_CAP_PREFIX, readQueueCaps, waitingNow } from "../submissions/queue-caps";
import { SKIP_SALE_KEY, readSkipSale, tierPriceNow } from "../submissions/skip-sales";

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
export async function publicLines(prisma: PrismaClient, session: LineSession): Promise<PublicLine[]> {
  return (await publicLinesFor(prisma, [session])).get(session.id) ?? [];
}

interface LineSession {
  id: string;
  stationId: string;
  submissionsOpen: boolean;
  freeLineOpen: boolean;
  paidSubmissionsOpen: boolean;
}

/** The same for several lives at once (the live list), by live session id */
export async function publicLinesFor(prisma: PrismaClient, sessions: LineSession[]): Promise<Map<string, PublicLine[]>> {
  if (sessions.length === 0) return new Map();
  const ids = sessions.map((s) => s.id);
  const [settings, tiers, freeConfigs, waiting] = await Promise.all([
    prisma.stationSetting.findMany({
      where: {
        stationId: { in: [...new Set(sessions.map((s) => s.stationId))] },
        OR: [{ key: { in: [FREE_LINE_CAP_KEY, SKIP_SALE_KEY] } }, { key: { startsWith: TIER_CAP_PREFIX } }],
      },
      select: { stationId: true, key: true, value: true },
    }),
    prisma.livePriorityTierSnapshot.findMany({
      where: { liveSessionId: { in: ids } },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    }),
    prisma.freeLineConfiguration.findMany({
      where: { liveSessionId: { in: ids } },
      orderBy: { createdAt: "asc" },
    }),
    Promise.all(ids.map(async (id) => [id, await waitingNow(prisma, id)] as const)).then((rows) => new Map(rows)),
  ]);
  return new Map(
    sessions.map((s) => [
      s.id,
      linesOf(
        s,
        settings.filter((r) => r.stationId === s.stationId),
        tiers.filter((t) => t.liveSessionId === s.id),
        // The newest settings win
        freeConfigs.filter((f) => f.liveSessionId === s.id).pop(),
        waiting.get(s.id)!,
      ),
    ]),
  );
}

function linesOf(
  session: LineSession,
  settings: { key: string; value: string }[],
  tiers: Awaited<ReturnType<PrismaClient["livePriorityTierSnapshot"]["findMany"]>>,
  freeConfig: { isEnabled: boolean; totalFreeCapacityLimit: number | null } | undefined,
  waiting: Awaited<ReturnType<typeof waitingNow>>,
): PublicLine[] {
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
