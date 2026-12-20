import { EVEN_VOLUME_LEVELS, type EvenVolumeSettings } from "@platform/types";

/**
 * Even volume: how much to turn a song up or down (in dB) so it plays near
 * the host's chosen level. Loud songs come down (at most 20 dB); quiet songs
 * go up when the host allows it, at most 12 dB, and no further than their
 * peaks allow (with a few dB the player's limiter can safely catch).
 */
export const MAX_CUT_DB = 20;
export const MAX_BOOST_DB = 12;
/** How far past a song's measured peak the limiter may be asked to hold it */
export const LIMITER_ALLOWANCE_DB = 4;

export const DEFAULT_EVEN_VOLUME: EvenVolumeSettings = { enabled: true, level: "NORMAL", boostQuiet: true };

export function evenVolumeGainDb(
  lufs: number | null | undefined,
  truePeakDb: number | null | undefined,
  settings: EvenVolumeSettings,
): number {
  if (!settings.enabled || lufs === null || lufs === undefined || !Number.isFinite(lufs)) return 0;
  const diff = EVEN_VOLUME_LEVELS[settings.level] - lufs;
  if (diff <= 0) return Math.max(-MAX_CUT_DB, diff);
  if (!settings.boostQuiet) return 0;
  // Room before the song's loudest moment would reach -1 dBTP, plus what the limiter can catch
  const peakRoom =
    truePeakDb === null || truePeakDb === undefined || !Number.isFinite(truePeakDb)
      ? 6
      : Math.max(0, -1 - truePeakDb) + LIMITER_ALLOWANCE_DB;
  return Math.max(0, Math.min(diff, MAX_BOOST_DB, peakRoom));
}

export const dbToGain = (db: number) => Math.pow(10, db / 20);

/** "turned up 4 dB" / "turned down 6 dB" / "played as it is" */
export function describeGain(db: number): string {
  const r = Math.round(db);
  return r > 0 ? `turned up ${r} dB` : r < 0 ? `turned down ${-r} dB` : "played as it is";
}
