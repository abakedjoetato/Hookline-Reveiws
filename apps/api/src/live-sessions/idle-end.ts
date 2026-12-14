/**
 * A live ends by itself once it has been on for at least this long AND the
 * host hasn't played a song from the queue (Load next / Play now) in this
 * long. Stops people submitting to a host who has left.
 */
export const IDLE_END_MINUTES = 90;
export const IDLE_END_MS = IDLE_END_MINUTES * 60 * 1000;

/** When this live will end by itself unless the host plays a song. */
export function autoEndsAt(session: { lastPlaybackActivityAt: Date | null; startedAt: Date | null; createdAt?: Date }): Date {
  const started = (session.startedAt ?? session.createdAt ?? new Date()).getTime();
  const lastPlayed = session.lastPlaybackActivityAt?.getTime() ?? started;
  // Whichever comes later: 90 minutes after going live, or 90 after the last song
  return new Date(Math.max(started, lastPlayed) + IDLE_END_MS);
}
