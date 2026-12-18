import { describe, expect, it } from "vitest";
import { aiMusicFlagFor, estimateModulateCredits, modulateAiMusicResponseSchema } from "../ai-music";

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

describe("modulateAiMusicResponseSchema", () => {
  it("reads Modulate's response and keeps extra fields out", () => {
    const parsed = modulateAiMusicResponseSchema.parse({ ...base, windows: [], latency_ms: 900, filename: "a.mp3" });
    expect(parsed.primary_verdict).toBe("not-ai-music");
    expect((parsed as any).windows).toBeUndefined();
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
