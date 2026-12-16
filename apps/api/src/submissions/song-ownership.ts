/**
 * Whether a person owns a song in the queue: they sent it, or the track or
 * the artist it's under is theirs. Boosts never apply to your own songs, and
 * the host is told who boosted a song when it's someone else's.
 */
export function ownsSong(
  userId: string,
  sub: {
    submittingUserId: string;
    sourceTrack?: { userId?: string | null; artistIdentity?: { userId?: string | null } | null } | null;
    artistIdentity?: { userId?: string | null } | null;
  },
): boolean {
  return (
    sub.submittingUserId === userId ||
    sub.sourceTrack?.userId === userId ||
    sub.sourceTrack?.artistIdentity?.userId === userId ||
    sub.artistIdentity?.userId === userId
  );
}

/** Prisma include that loads what ownsSong needs */
export const OWNERSHIP_INCLUDE = {
  sourceTrack: { select: { userId: true, artistIdentity: { select: { userId: true } } } },
  artistIdentity: { select: { userId: true } },
} as const;

/**
 * Prisma "where" for songs a person owns (the database version of ownsSong):
 * they sent it, or the track or the artist it's under is theirs.
 */
export function ownedSongsWhere(userId: string) {
  return {
    OR: [
      { submittingUserId: userId },
      { sourceTrack: { userId } },
      { sourceTrack: { artistIdentity: { userId } } },
      { artistIdentity: { userId, deletedAt: null } },
    ],
  };
}
