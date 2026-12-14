/**
 * A live ends by itself when the host hasn't played a song from the queue
 * (Load next / Play now) for this long, counted from going live if nothing
 * has been played yet. Stops people submitting to a host who has left.
 */
export const IDLE_END_MINUTES = 90;
export const IDLE_END_MS = IDLE_END_MINUTES * 60 * 1000;

/** When this live will end by itself unless the host plays a song. */
export function autoEndsAt(session: { lastPlaybackActivityAt: Date | null; startedAt: Date | null; createdAt?: Date }): Date {
  const from = session.lastPlaybackActivityAt ?? session.startedAt ?? session.createdAt ?? new Date();
  return new Date(from.getTime() + IDLE_END_MS);
}
