import { PrismaClient } from "@platform/database";
import { PaymentStatus } from "@platform/database";
import { ArtistLimitStatus, QueueStatus } from "@platform/types";

/**
 * Submission limits a host sets for their station, in two separate sets:
 * - each person (account): every song they send, under any artist;
 * - each artist: songs under one artist profile. Two people with the same
 *   artist name are separate artists, so nobody can use up another's limit.
 * Both apply; whichever is tighter wins. Stored in station_settings
 * (key/value) and read live, so a change applies straight away, even
 * mid-broadcast. By default they only cover free-line songs; the host can
 * switch on "paid priority songs count too".
 *
 * (The person keys keep their old "per_artist" names so saved settings carry over.)
 */
export const ARTIST_LIMIT_KEYS = {
  maxActivePerArtist: "limits.max_active_per_artist",
  maxTotalPerArtist: "limits.max_total_per_artist",
  freeTracksPerArtist: "limits.free_tracks_per_artist",
  artistMaxActive: "limits.artist.max_active",
  artistMaxTotal: "limits.artist.max_total",
  artistFreePerLive: "limits.artist.free_per_live",
} as const;

export type ArtistLimitKey = keyof typeof ARTIST_LIMIT_KEYS;

/** "true" when paid priority songs count toward the limits. Off by default. */
export const PAID_COUNTS_KEY = "limits.paid_counts";

/** Free line default when the host hasn't chosen: one free song per broadcast. */
export const DEFAULT_FREE_TRACKS_PER_ARTIST = 1;

/** Checkout window: an unpaid priority song holds its place this long. */
// Stripe's checkout page stays open 30 minutes; hold the place a little longer
export const CHECKOUT_HOLD_MS = 31 * 60 * 1000;

type SettingRow = { key: string; value: string };

/** "0" is stored for unlimited; a missing row means the default. */
export function readArtistLimits(rows: SettingRow[]) {
  const read = (key: string): number | null | undefined => {
    const row = rows.find((r) => r.key === key);
    if (!row) return undefined;
    const n = parseInt(row.value, 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const free = read(ARTIST_LIMIT_KEYS.freeTracksPerArtist);
  return {
    maxActivePerArtist: read(ARTIST_LIMIT_KEYS.maxActivePerArtist) ?? null,
    maxTotalPerArtist: read(ARTIST_LIMIT_KEYS.maxTotalPerArtist) ?? null,
    freeTracksPerArtist: free === undefined ? DEFAULT_FREE_TRACKS_PER_ARTIST : free,
    // Each artist: no limit unless the host sets one
    artistMaxActive: read(ARTIST_LIMIT_KEYS.artistMaxActive) ?? null,
    artistMaxTotal: read(ARTIST_LIMIT_KEYS.artistMaxTotal) ?? null,
    artistFreePerLive: read(ARTIST_LIMIT_KEYS.artistFreePerLive) ?? null,
    paidCountsTowardLimits: rows.find((r) => r.key === PAID_COUNTS_KEY)?.value === "true",
  };
}

/** Stored value for a limit: "0" means unlimited. */
export function encodeArtistLimit(value: number | null): string {
  return value === null ? "0" : String(value);
}

const ACTIVE_STATUSES: string[] = [QueueStatus.QUEUED, QueueStatus.NEXT, QueueStatus.PLAYING];
const PAID_STATUSES: string[] = [
  PaymentStatus.SETTLED,
  PaymentStatus.PARTIALLY_REFUNDED,
  PaymentStatus.DISPUTED,
];

/**
 * Where one person stands against the station's limits in this broadcast.
 *
 * - In the queue: songs waiting or playing, plus paid songs still in checkout.
 * - This broadcast: every free song submitted, and every paid song that was
 *   paid for or is still in checkout. Failed or abandoned payments don't count.
 * Paid songs are left out entirely unless the host counts them.
 */
export async function artistLimitStatus(
  prisma: PrismaClient,
  /** A person (their account) or one artist profile */
  who: string | { artistIdentityId: string },
  liveSessionId: string,
  limits: {
    maxActivePerArtist: number | null;
    maxTotalPerArtist: number | null;
    paidCountsTowardLimits?: boolean;
  },
): Promise<ArtistLimitStatus> {
  const appliesToPaid = Boolean(limits.paidCountsTowardLimits);
  const submissions = await prisma.submission.findMany({
    where: {
      ...(typeof who === "string" ? { submittingUserId: who } : { artistIdentityId: who.artistIdentityId }),
      liveSessionId,
    },
    select: {
      isPriority: true,
      submittedAt: true,
      priorityGrantedByHostAt: true,
      queueEntry: { select: { status: true } },
      payments: { select: { status: true } },
    },
  });

  const holdCutoff = Date.now() - CHECKOUT_HOLD_MS;
  let activeCount = 0;
  let totalCount = 0;
  let freeCount = 0;
  for (const s of submissions) {
    const status = s.queueEntry?.status as string | undefined;
    const inCheckout =
      status === QueueStatus.AWAITING_PAYMENT && new Date(s.submittedAt).getTime() > holdCutoff;
    // Paid through TheQueue, or the host moved it up for an outside payment
    const paid =
      s.payments.some((p) => PAID_STATUSES.includes(p.status as string)) ||
      Boolean(s.priorityGrantedByHostAt);

    // A checkout that failed or was abandoned never took a place
    const failedCheckout =
      s.isPriority && !paid && !inCheckout &&
      (status === QueueStatus.AWAITING_PAYMENT || s.payments.length > 0);
    if (failedCheckout) continue;

    // Free-line songs this broadcast (for "free songs per broadcast")
    if (!paid && !inCheckout && !s.isPriority && status !== QueueStatus.AWAITING_PAYMENT) freeCount++;

    // Paid songs skip the limits unless the host counts them. A song the host
    // moved up as a favour (no payment) still counts as a free song.
    if ((paid || inCheckout) && !appliesToPaid) continue;

    if ((status && ACTIVE_STATUSES.includes(status)) || inCheckout) activeCount++;
    totalCount++;
  }

  const left = [
    limits.maxActivePerArtist === null ? null : limits.maxActivePerArtist - activeCount,
    limits.maxTotalPerArtist === null ? null : limits.maxTotalPerArtist - totalCount,
  ].filter((n): n is number => n !== null);

  return {
    maxActive: limits.maxActivePerArtist,
    maxTotal: limits.maxTotalPerArtist,
    activeCount,
    totalCount,
    freeCount,
    remaining: left.length ? Math.max(0, Math.min(...left)) : null,
    appliesToPaid,
  };
}
