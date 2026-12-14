import type { TopSupporter } from "@platform/types";

/** Station setting: show the Top supporters list on the station page ("false" hides it). */
export const SHOW_SUPPORTERS_KEY = "supporters.show_public";
/** User preference: "false" keeps the user out of every supporters list. */
export const SUPPORTER_OPT_OUT_PREF = "showInSupporterLists";

const COUNTED = ["ALLOCATED_TO_STRIPE", "DISPUTED", "REFUNDED"] as const;

/**
 * A host's top supporters: the artists who've paid the most for priority
 * spots with them, all time, after refunds. Grouped by artist name (the
 * artist identity a song was submitted under, else the user's display name).
 * Users who opted out are left out. Amounts are only for the host's own view.
 */
export async function topSupportersForHost(
  prisma: any,
  hostProfileId: string,
  limit = 3,
): Promise<(TopSupporter & { totalPaidCents: number })[]> {
  const earnings: any[] = await prisma.hostEarning.findMany({
    where: { hostId: hostProfileId, status: { in: [...COUNTED] }, submissionId: { not: null } },
    select: {
      grossAmountCents: true,
      payment: {
        select: {
          refundedAmountCents: true,
          payingUserId: true,
          payingUser: { select: { displayName: true, username: true, deletedAt: true } },
          submission: {
            select: {
              artistIdentity: {
                select: { id: true, artistName: true, spotifyUrl: true, isPublic: true, deletedAt: true },
              },
            },
          },
        },
      },
    },
  });
  if (!earnings.length) return [];

  const userIds = [...new Set(earnings.map((e) => e.payment.payingUserId as string))];
  const optedOut = new Set(
    (
      await prisma.userPreference.findMany({
        where: { userId: { in: userIds }, key: SUPPORTER_OPT_OUT_PREF, value: "false" },
        select: { userId: true },
      })
    ).map((r: { userId: string }) => r.userId),
  );

  const totals = new Map<
    string,
    { artistName: string; artistIdentityId: string | null; spotifyUrl: string | null; totalPaidCents: number; songs: number }
  >();
  for (const e of earnings) {
    const p = e.payment;
    if (optedOut.has(p.payingUserId) || p.payingUser?.deletedAt) continue;
    const paid = Math.max(0, e.grossAmountCents - (p.refundedAmountCents ?? 0));
    if (paid <= 0) continue;
    const identity = p.submission?.artistIdentity;
    const usable = identity && !identity.deletedAt && identity.isPublic !== false ? identity : null;
    const key = usable ? `a:${usable.id}` : `u:${p.payingUserId}`;
    const row = totals.get(key) ?? {
      artistName: usable?.artistName || p.payingUser?.displayName || p.payingUser?.username || "Artist",
      artistIdentityId: usable?.id ?? null,
      spotifyUrl: usable?.spotifyUrl ?? null,
      totalPaidCents: 0,
      songs: 0,
    };
    row.totalPaidCents += paid;
    row.songs += 1;
    totals.set(key, row);
  }

  return [...totals.values()]
    .sort((a, b) => b.totalPaidCents - a.totalPaidCents || b.songs - a.songs || a.artistName.localeCompare(b.artistName))
    .slice(0, limit)
    .map((r, i) => ({
      rank: i + 1,
      artistName: r.artistName,
      artistIdentityId: r.artistIdentityId,
      spotifyUrl: r.spotifyUrl,
      prioritySongs: r.songs,
      totalPaidCents: r.totalPaidCents,
    }));
}

export async function supportersShownPublicly(prisma: any, stationId: string): Promise<boolean> {
  const row = await prisma.stationSetting.findUnique({
    where: { stationId_key: { stationId, key: SHOW_SUPPORTERS_KEY } },
  });
  return row?.value !== "false";
}
