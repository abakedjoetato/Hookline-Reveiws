import { describe, expect, it } from "vitest";
import {
  aiMusicFlagFor,
  aiMusicFlagForScores,
  aiPartScoresFor,
  aiPartScoresFromSummary,
  estimateModulateCredits,
  modulateAiMusicResponseSchema,
} from "../ai-music";

const base = {
  primary_verdict: "not-ai-music" as const,
  vocal_percentage: 60,
  vocal_ai_percentage: 3,
  instrumental_percentage: 90,
  instrumental_ai_percentage: 4,
};

describe("aiMusicFlagFor", () => {
  it("is Human when Modulate says not AI", () => {
    expect(aiMusicFlagFor(base)).toBe("HUMAN");
  });

  it("is AI Generated when both vocals and instrumental score as AI", () => {
    expect(
      aiMusicFlagFor({ ...base, primary_verdict: "ai-vocal-music", vocal_ai_percentage: 97, instrumental_ai_percentage: 88 }),
    ).toBe("AI_GENERATED");
    expect(
      aiMusicFlagFor({ ...base, primary_verdict: "ai-instrumental", vocal_ai_percentage: 70, instrumental_ai_percentage: 99 }),
    ).toBe("AI_GENERATED");
  });

  it("is AI Generated for an AI vocal song whose vocals only fill part of it (the reported bug)", () => {
    // Singing in 60% of the song: Modulate's song-level vocal score tops out near 60
    expect(
      aiMusicFlagFor({ ...base, primary_verdict: "ai-vocal-music", vocal_percentage: 60, vocal_ai_percentage: 45, instrumental_ai_percentage: 82 }),
    ).toBe("AI_GENERATED");
    expect(
      aiMusicFlagFor({ ...base, primary_verdict: "ai-instrumental", vocal_percentage: 60, vocal_ai_percentage: 42, instrumental_ai_percentage: 90 }),
    ).toBe("AI_GENERATED");
  });

  it("uses the windows when Modulate sends them", () => {
    const windows = [
      { vocal_ai_probability: 0.9, instrumental_ai_probability: 0.7 },
      { vocal_ai_probability: null, instrumental_ai_probability: 0.8 },
      { vocal_ai_probability: 0.8, instrumental_ai_probability: null },
    ];
    expect(aiPartScoresFor({ ...base, primary_verdict: "ai-vocal-music", windows })).toEqual({
      vocalAiScore: 85,
      instrumentalAiScore: 75,
    });
    expect(
      aiMusicFlagFor({ ...base, primary_verdict: "ai-vocal-music", vocal_ai_percentage: 30, instrumental_ai_percentage: 20, windows }),
    ).toBe("AI_GENERATED");
  });

  it("trusts the verdict for the part it names", () => {
    expect(aiMusicFlagForScores("ai-vocal-music", 70, { vocalAiScore: 10, instrumentalAiScore: 90 })).toBe("AI_GENERATED");
    expect(aiMusicFlagForScores("ai-instrumental", 70, { vocalAiScore: 90, instrumentalAiScore: 5 })).toBe("AI_GENERATED");
  });

  it("is AI Vocal when only the vocals score as AI", () => {
    expect(aiMusicFlagFor({ ...base, primary_verdict: "ai-vocal-music", vocal_ai_percentage: 95, instrumental_ai_percentage: 10 })).toBe(
      "AI_VOCAL",
    );
  });

  it("is AI Instrumental when only the instrumental scores as AI", () => {
    expect(aiMusicFlagFor({ ...base, primary_verdict: "ai-instrumental", vocal_ai_percentage: 8, instrumental_ai_percentage: 91 })).toBe(
      "AI_INSTRUMENTAL",
    );
  });

  it("ignores the vocal score of a song with hardly any vocals", () => {
    expect(
      aiMusicFlagFor({ ...base, primary_verdict: "ai-instrumental", vocal_percentage: 1, vocal_ai_percentage: 90, instrumental_ai_percentage: 95 }),
    ).toBe("AI_INSTRUMENTAL");
  });

  it("copes with missing scores", () => {
    expect(aiMusicFlagFor({ primary_verdict: "ai-vocal-music" })).toBe("AI_VOCAL");
    expect(aiMusicFlagFor({ primary_verdict: "ai-instrumental" })).toBe("AI_INSTRUMENTAL");
  });
});

describe("aiPartScoresFromSummary", () => {
  it("scales the vocal score back up by the share of the song with vocals", () => {
    expect(aiPartScoresFromSummary({ vocalPercentage: 87.5, vocalAiPercentage: 56.5, instrumentalAiPercentage: 10.5 })).toEqual({
      vocalAiScore: 64.6,
      instrumentalAiScore: 10.5,
    });
  });

  it("never goes over 100 and copes with no vocals or missing numbers", () => {
    expect(aiPartScoresFromSummary({ vocalPercentage: 20, vocalAiPercentage: 50 }).vocalAiScore).toBe(100);
    expect(aiPartScoresFromSummary({ vocalPercentage: 0, vocalAiPercentage: 5 }).vocalAiScore).toBeNull();
    expect(aiPartScoresFromSummary({})).toEqual({ vocalAiScore: null, instrumentalAiScore: null });
  });
});

describe("modulateAiMusicResponseSchema", () => {
  it("reads Modulate's response, keeps the window scores and leaves other extras out", () => {
    const parsed = modulateAiMusicResponseSchema.parse({
      ...base,
      windows: [{ start_time_ms: 0, end_time_ms: 4000, vocal_ai_probability: 0.2, instrumental_ai_probability: null }],
      latency_ms: 900,
      filename: "a.mp3",
    });
    expect(parsed.primary_verdict).toBe("not-ai-music");
    expect(parsed.windows).toEqual([{ vocal_ai_probability: 0.2, instrumental_ai_probability: null }]);
    expect((parsed as any).latency_ms).toBeUndefined();
  });

  it("rejects an unknown verdict", () => {
    expect(modulateAiMusicResponseSchema.safeParse({ primary_verdict: "maybe" }).success).toBe(false);
  });
});

describe("estimateModulateCredits", () => {
  it("charges by length at 7 credits an hour", () => {
    expect(estimateModulateCredits(3600)).toBeCloseTo(7);
    expect(estimateModulateCredits(180)).toBeCloseTo(0.35);
  });

  it("charges at least the minimum for a short song", () => {
    expect(estimateModulateCredits(10)).toBeCloseTo(0.117);
    expect(estimateModulateCredits(0)).toBeCloseTo(0.117);
  });
});
