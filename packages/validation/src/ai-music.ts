import { z } from "zod";

/**
 * AI music flags: every uploaded song file is checked once by Modulate's AI
 * music detection, and hosts who turn the flags on see one of four flags on
 * that song. Listeners never see them.
 *
 * Modulate gives a verdict for the whole song (AI vocals, AI instrumental or
 * not AI), and scores the vocals and the instrumental in each few-second
 * window. The four flags come from those:
 *   - Human:           the verdict says not AI
 *   - AI Generated:    both the vocals and the instrumental are AI
 *   - AI Vocal:        the vocals are AI, the instrumental isn't
 *   - AI Instrumental: the instrumental is AI, the vocals aren't (or there are none)
 *
 * The part the verdict names is AI by definition. The other part counts as AI
 * when its score, averaged over the windows where it could be scored, is at
 * least AI_PART_THRESHOLD. Modulate's song-level vocal_ai_percentage can't be
 * used as is: windows without enough singing count as zero in it, so a fully
 * AI song with an intro, breaks and an outro scores well under 50.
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
  windows: z
    .array(
      z.object({
        vocal_ai_probability: z.number().nullish(),
        instrumental_ai_probability: z.number().nullish(),
      }),
    )
    .nullish(),
});
export type ModulateAiMusicResponse = z.infer<typeof modulateAiMusicResponseSchema>;

/** The AI score (0 to 100) of each part, counting only windows where that part could be scored */
export interface AiPartScores {
  vocalAiScore: number | null;
  instrumentalAiScore: number | null;
}

/** What a stored check keeps of Modulate's answer (no windows) */
export interface StoredAiMusicSummary {
  vocalPercentage?: number | null;
  vocalAiPercentage?: number | null;
  instrumentalAiPercentage?: number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

function averageProbability(values: (number | null | undefined)[]): number | null {
  const scored = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (scored.length === 0) return null;
  return round1((scored.reduce((a, b) => a + b, 0) / scored.length) * 100);
}

/**
 * Part scores from the song-level numbers alone (checks stored before the
 * windows were read). The vocal score is spread over the song's whole length,
 * so it is scaled back up by the share of the song that has vocals.
 */
export function aiPartScoresFromSummary(summary: StoredAiMusicSummary): AiPartScores {
  const vocalShare = summary.vocalPercentage ?? 0;
  const vocalAi = summary.vocalAiPercentage;
  const vocalAiScore =
    typeof vocalAi === "number" && vocalShare > 0 ? round1(Math.min(100, (vocalAi / vocalShare) * 100)) : null;
  const instrumentalAi = summary.instrumentalAiPercentage;
  return {
    vocalAiScore,
    instrumentalAiScore: typeof instrumentalAi === "number" ? round1(instrumentalAi) : null,
  };
}

/** Part scores for one Modulate answer: from its windows, or from its song-level numbers when it has none */
export function aiPartScoresFor(result: ModulateAiMusicResponse): AiPartScores {
  const fromSummary = aiPartScoresFromSummary({
    vocalPercentage: result.vocal_percentage,
    vocalAiPercentage: result.vocal_ai_percentage,
    instrumentalAiPercentage: result.instrumental_ai_percentage,
  });
  const windows = result.windows ?? [];
  return {
    vocalAiScore: averageProbability(windows.map((w) => w.vocal_ai_probability)) ?? fromSummary.vocalAiScore,
    instrumentalAiScore:
      averageProbability(windows.map((w) => w.instrumental_ai_probability)) ?? fromSummary.instrumentalAiScore,
  };
}

/** The host flag for a verdict and its part scores */
export function aiMusicFlagForScores(
  primaryVerdict: ModulateAiMusicResponse["primary_verdict"],
  vocalPercentage: number | null | undefined,
  scores: AiPartScores,
): AiMusicFlagName {
  if (primaryVerdict === "not-ai-music") return "HUMAN";
  const hasVocals = (vocalPercentage ?? 0) >= MIN_VOCAL_SHARE;
  const vocalsAi =
    primaryVerdict === "ai-vocal-music" || (hasVocals && (scores.vocalAiScore ?? 0) >= AI_PART_THRESHOLD);
  const instrumentalAi =
    primaryVerdict === "ai-instrumental" || (scores.instrumentalAiScore ?? 0) >= AI_PART_THRESHOLD;
  if (vocalsAi && instrumentalAi) return "AI_GENERATED";
  return primaryVerdict === "ai-vocal-music" ? "AI_VOCAL" : "AI_INSTRUMENTAL";
}

/** The host flag for one Modulate result */
export function aiMusicFlagFor(result: ModulateAiMusicResponse): AiMusicFlagName {
  return aiMusicFlagForScores(result.primary_verdict, result.vocal_percentage, aiPartScoresFor(result));
}

/** Modulate's batch check takes files up to 100 MB */
export const MODULATE_MAX_FILE_BYTES = 100 * 1024 * 1024;
export const MODULATE_AI_MUSIC_BATCH_URL = "https://platform.modulate.ai/api/velma-2-ai-music-detection-batch";
/** Station setting: the host sees AI music flags ("true"); off when missing */
export const SHOW_AI_FLAGS_KEY = "aiFlags.show";
/** Station setting: the host streams on TheQueue (instead of TikTok/Twitch) */
export const STREAM_ON_SITE_KEY = "stream.onSite";
/** Station setting: artists get bell alerts about their songs ("false" turns them off) */
export const SONG_ALERTS_KEY = "songAlerts.enabled";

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
