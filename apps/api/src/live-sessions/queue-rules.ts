import { QueueStatus } from "@platform/types";
import type { QueueRules } from "@platform/types";

/** Station settings that hold the host's queue rules */
export const QUEUE_RULE_KEYS = {
  freeTurnEvery: "rules.freeTurnEvery",
  noSameArtistTwice: "rules.noSameArtistTwice",
} as const;

export const NO_QUEUE_RULES: QueueRules = { freeTurnEvery: null, noSameArtistTwice: false };

export function readQueueRules(rows: { key: string; value: string }[]): QueueRules {
  const get = (k: string) => rows.find((r) => r.key === k)?.value;
  const n = Number(get(QUEUE_RULE_KEYS.freeTurnEvery));
  return {
    freeTurnEvery: Number.isInteger(n) && n >= 1 && n <= 20 ? n : null,
    noSameArtistTwice: get(QUEUE_RULE_KEYS.noSameArtistTwice) === "true",
  };
}

export async function loadQueueRules(db: any, stationId: string): Promise<QueueRules> {
  const rows = await db.stationSetting.findMany({
    where: { stationId, key: { in: Object.values(QUEUE_RULE_KEYS) } },
    select: { key: true, value: true },
  });
  return readQueueRules(rows);
}

export type RulePickReason = "free-turn" | "no-repeat-artist";

export interface NextPick {
  id: string;
  /** Set when a rule chose a different song than plain queue order would */
  reason: RulePickReason | null;
}

const artistKey = (e: { submission: { artistIdentityId: string | null; submittingUserId: string } }) =>
  e.submission.artistIdentityId ?? `user:${e.submission.submittingUserId}`;

/**
 * The song that plays next. A song the host set as Up next always wins.
 * Otherwise it's the queue's own order (paid tiers first, then the free
 * line), changed only by the host's rules:
 * - free turns: after N paid songs in a row, the first free-line song plays;
 * - no repeats: skip past a song by the artist who just played, but only to
 *   another song in the same tier, so nobody's paid place is lost.
 */
export async function pickNextEntry(db: any, sessionId: string, rules: QueueRules): Promise<NextPick | null> {
  const pinned = await db.queueEntry.findFirst({
    where: { liveSessionId: sessionId, status: QueueStatus.NEXT },
    select: { id: true },
  });
  if (pinned) return { id: pinned.id, reason: null };

  const rulesOn = Boolean(rules.freeTurnEvery) || rules.noSameArtistTwice;
  if (!rulesOn) {
    const top = await db.queueEntry.findFirst({
      where: { liveSessionId: sessionId, status: QueueStatus.QUEUED },
      orderBy: [{ priorityRank: "desc" }, { sortOrder: "asc" }],
      select: { id: true },
    });
    return top ? { id: top.id, reason: null } : null;
  }
  const waiting: {
    id: string;
    priorityRank: number;
    submission: { isPriority: boolean; artistIdentityId: string | null; submittingUserId: string };
  }[] = await db.queueEntry.findMany({
    where: { liveSessionId: sessionId, status: QueueStatus.QUEUED },
    orderBy: [{ priorityRank: "desc" }, { sortOrder: "asc" }],
    take: 300,
    select: {
      id: true,
      priorityRank: true,
      submission: { select: { isPriority: true, artistIdentityId: true, submittingUserId: true } },
    },
  });
  const first = waiting[0];
  if (!first) return null;

  // The songs that started playing most recently, newest first
  const recent: { queueEntry: { submission: { isPriority: boolean; artistIdentityId: string | null; submittingUserId: string } } }[] =
    await db.queueEvent.findMany({
      where: { liveSessionId: sessionId, eventType: "PLAY" },
      orderBy: { eventSequence: "desc" },
      take: Math.max(rules.freeTurnEvery ?? 0, 1),
      select: {
        queueEntry: { select: { submission: { select: { isPriority: true, artistIdentityId: true, submittingUserId: true } } } },
      },
    });

  let pick = first;
  let reason: RulePickReason | null = null;

  const n = rules.freeTurnEvery;
  if (n && first.submission.isPriority && recent.length >= n && recent.slice(0, n).every((r) => r.queueEntry.submission.isPriority)) {
    const free = waiting.find((e) => !e.submission.isPriority);
    if (free) {
      pick = free;
      reason = "free-turn";
    }
  }

  const last = recent[0];
  if (rules.noSameArtistTwice && last && artistKey(last.queueEntry) === artistKey(pick)) {
    const other = waiting.find(
      (e) =>
        e.priorityRank === pick.priorityRank &&
        e.submission.isPriority === pick.submission.isPriority &&
        artistKey(e) !== artistKey(pick),
    );
    if (other) {
      pick = other;
      reason = reason ?? "no-repeat-artist";
    }
  }
  return { id: pick.id, reason };
}
