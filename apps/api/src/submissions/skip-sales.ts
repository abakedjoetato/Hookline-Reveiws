import { LiveSessionStatus, SKIP_SALE_FLOOR_CENTS } from "@platform/types";
import type { SkipSale } from "@platform/types";
import type { PrismaClient } from "@platform/database";

/**
 * Skip sales: the host takes a percentage or a set amount off chosen paid
 * tiers for a set time. Stored as one station setting and read live at
 * checkout, so a sale starts straight away and prices go back to normal on
 * their own once its time is up (nothing has to run when it ends).
 * No skip ever costs less than $5 after the discount.
 */
export const SKIP_SALE_KEY = "sales.skip";
export { SKIP_SALE_FLOOR_CENTS };

type SettingRow = { key: string; value: string };

/** The sale saved for a station, if it's still running at `now` */
export function readSkipSale(rows: SettingRow[], now: Date = new Date()): SkipSale | null {
  const raw = rows.find((r) => r.key === SKIP_SALE_KEY)?.value;
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Partial<SkipSale>;
    if (s.kind !== "PERCENT" && s.kind !== "AMOUNT") return null;
    if (typeof s.amount !== "number" || !Number.isFinite(s.amount) || s.amount <= 0) return null;
    if (!Array.isArray(s.tierIds) || !s.tierIds.length) return null;
    const ends = new Date(String(s.endsAt));
    if (Number.isNaN(ends.getTime()) || ends.getTime() <= now.getTime()) return null;
    return {
      kind: s.kind,
      amount: Math.floor(s.amount),
      tierIds: s.tierIds.map(String),
      startedAt: String(s.startedAt ?? ""),
      endsAt: ends.toISOString(),
    };
  } catch {
    return null;
  }
}

/**
 * What a tier costs during the sale. Never below $5: a tier that already
 * costs $5 or less isn't discounted at all, and a bigger discount stops at $5.
 */
export function salePriceCents(priceCents: number, sale: Pick<SkipSale, "kind" | "amount">): number {
  if (priceCents <= SKIP_SALE_FLOOR_CENTS) return priceCents;
  const off =
    sale.kind === "PERCENT"
      ? Math.round((priceCents * Math.min(Math.max(sale.amount, 0), 100)) / 100)
      : Math.max(sale.amount, 0);
  return Math.max(SKIP_SALE_FLOOR_CENTS, priceCents - off);
}

/**
 * A tier's price right now. `priorityTierId` is the station tier's id (live
 * snapshots carry it). Returns the normal price too while it's discounted.
 */
export function tierPriceNow(
  tier: { priorityTierId: string | null | undefined; priceCents: number },
  sale: SkipSale | null,
): { priceCents: number; regularPriceCents?: number; saleEndsAt?: string } {
  if (!sale || !tier.priorityTierId || !sale.tierIds.includes(tier.priorityTierId)) {
    return { priceCents: tier.priceCents };
  }
  const price = salePriceCents(tier.priceCents, sale);
  if (price >= tier.priceCents) return { priceCents: tier.priceCents };
  return { priceCents: price, regularPriceCents: tier.priceCents, saleEndsAt: sale.endsAt };
}

/**
 * What viewers see on the station page while a sale is on: the covered tiers
 * with their normal and sale prices. Uses this broadcast's prices when the
 * host is live (they're the ones charged), otherwise the station's tiers.
 */
export async function publicSkipSale(prisma: PrismaClient, stationId: string, now: Date = new Date()) {
  const sale = readSkipSale(await prisma.stationSetting.findMany({ where: { stationId, key: SKIP_SALE_KEY } }), now);
  if (!sale) return null;
  const live = await prisma.liveSession.findFirst({
    where: { stationId, status: { in: [LiveSessionStatus.LIVE, LiveSessionStatus.PAUSED] } },
    orderBy: { startedAt: "desc" },
    select: {
      priorityTierSnapshots: {
        orderBy: { displayOrder: "asc" },
        select: { priorityTierId: true, name: true, priceCents: true, isActive: true, publicVisible: true },
      },
    },
  });
  const tiers: { priorityTierId: string; name: string; priceCents: number; isActive: boolean; publicVisible: boolean }[] =
    live?.priorityTierSnapshots ??
    (
      await prisma.priorityTier.findMany({
        where: { stationId, deletedAt: null },
        orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, name: true, priceCents: true, isActive: true, publicVisible: true },
      })
    ).map((t) => ({ ...t, priorityTierId: t.id }));
  const covered = tiers
    .filter((t) => t.isActive && t.publicVisible)
    .map((t) => ({ name: t.name, priceCents: t.priceCents, salePriceCents: tierPriceNow(t, sale).priceCents }))
    .filter((t) => t.salePriceCents < t.priceCents);
  if (!covered.length) return null;
  return { kind: sale.kind, amount: sale.amount, endsAt: sale.endsAt, tiers: covered };
}
