import { z } from "zod";

/**
 * AI music flags: every uploaded song file is checked once by Modulate's AI
 * music detection, and hosts who turn the flags on see one of four flags on
 * that song. Listeners never see them.
 *
 * Modulate gives a verdict for the whole song (AI vocals, AI instrumental or
 * not AI) plus an AI score (0 to 100) for the vocals and for the instrumental.
 * The four flags come from those:
 *   - Human:           the verdict says not AI
 *   - AI Generated:    both the vocals and the instrumental score as AI
 *   - AI Vocal:        the verdict says AI vocals (the instrumental doesn't)
 *   - AI Instrumental: the verdict says AI instrumental (the vocals don't, or there are none)
 */

export const AI_MUSIC_FLAGS = ["HUMAN", "AI_GENERATED", "AI_VOCAL", "AI_INSTRUMENTAL"] as const;
export type AiMusicFlagName = (typeof AI_MUSIC_FLAGS)[number];

export const AI_MUSIC_FLAG_LABELS: Record<AiMusicFlagName, string> = {
  HUMAN: "Human",
  AI_GENERATED: "AI Generated",
  AI_VOCAL: "AI Vocal",
  AI_INSTRUMENTAL: "AI Instrumental",
};

/** A part (vocals or instrumental) counts as AI at this score or above */
export const AI_PART_THRESHOLD = 50;
/** Vocals have to fill at least this share of the song before their score counts */
export const MIN_VOCAL_SHARE = 5;

/** The parts of Modulate's batch response that TheQueue keeps */
export const modulateAiMusicResponseSchema = z.object({
  primary_verdict: z.enum(["ai-vocal-music", "ai-instrumental", "not-ai-music"]),
  duration_s: z.number().nullish(),
  vocal_percentage: z.number().nullish(),
  vocal_ai_percentage: z.number().nullish(),
  vocal_ai_confidence: z.number().nullish(),
  instrumental_percentage: z.number().nullish(),
  instrumental_ai_percentage: z.number().nullish(),
  instrumental_ai_confidence: z.number().nullish(),
});
export type ModulateAiMusicResponse = z.infer<typeof modulateAiMusicResponseSchema>;

/** The host flag for one Modulate result */
export function aiMusicFlagFor(result: ModulateAiMusicResponse): AiMusicFlagName {
  if (result.primary_verdict === "not-ai-music") return "HUMAN";
  const hasVocals = (result.vocal_percentage ?? 0) >= MIN_VOCAL_SHARE;
  const vocalsAi = hasVocals && (result.vocal_ai_percentage ?? 0) >= AI_PART_THRESHOLD;
  const instrumentalAi = (result.instrumental_ai_percentage ?? 0) >= AI_PART_THRESHOLD;
  if (vocalsAi && instrumentalAi) return "AI_GENERATED";
  return result.primary_verdict === "ai-vocal-music" ? "AI_VOCAL" : "AI_INSTRUMENTAL";
}

/** Modulate's batch check takes files up to 100 MB */
export const MODULATE_MAX_FILE_BYTES = 100 * 1024 * 1024;
export const MODULATE_AI_MUSIC_BATCH_URL = "https://platform.modulate.ai/api/velma-2-ai-music-detection-batch";
/** Station setting: the host sees AI music flags ("true"); off when missing */
export const SHOW_AI_FLAGS_KEY = "aiFlags.show";

/** Platform switch (in PlatformConfiguration.featureFlags) for checking songs uploaded before AI flags existed */
export const AI_MUSIC_BACKCHECK_FLAG = "aiMusicBackCheck";

/** Modulate's price for batch AI music detection, in credits */
export const MODULATE_CREDITS_PER_HOUR = 7;
export const MODULATE_MIN_CREDITS_PER_CALL = 0.117;

/** Roughly what checking one song of this length costs in Modulate credits */
export function estimateModulateCredits(durationSeconds: number): number {
  const byLength = (Math.max(0, durationSeconds) / 3600) * MODULATE_CREDITS_PER_HOUR;
  return Math.max(MODULATE_MIN_CREDITS_PER_CALL, byLength);
}
