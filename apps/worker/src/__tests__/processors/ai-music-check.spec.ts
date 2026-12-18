import { describe, it, expect, vi, beforeEach } from "vitest";
import { AiMusicChecker } from "../../processors/ai-music-check";

const modulateAnswer = {
  filename: "song.mp3",
  duration_s: 180,
  primary_verdict: "ai-vocal-music",
  vocal_percentage: 55,
  vocal_ai_percentage: 96,
  vocal_ai_confidence: 0.9,
  instrumental_percentage: 92,
  instrumental_ai_percentage: 89,
  instrumental_ai_confidence: 0.8,
  silence_percentage: 2,
  windows: [],
  latency_ms: 1200,
};

const input = {
  trackId: "track1",
  mediaVersionId: "media1",
  sha256Hash: "abc123",
  buffer: Buffer.from("fake audio"),
  filename: "song.mp3",
  mimeType: "audio/mpeg",
};

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as any;
}

describe("AiMusicChecker", () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const prisma = {
    trackAiMusicCheck: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  };
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.trackAiMusicCheck.findUnique.mockResolvedValue(null);
    prisma.trackAiMusicCheck.findFirst.mockResolvedValue(null);
    prisma.trackAiMusicCheck.create.mockResolvedValue({});
    prisma.trackAiMusicCheck.findMany.mockResolvedValue([]);
    prisma.trackAiMusicCheck.update.mockResolvedValue({});
    fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, modulateAnswer));
  });

  const checker = (key: string | undefined = "test-key") =>
    new AiMusicChecker(prisma as any, logger as any, key, fetchMock as any);

  it("sends the file to Modulate once and stores the flag", async () => {
    expect(await checker().checkOnce(input)).toBe("checked");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://platform.modulate.ai/api/velma-2-ai-music-detection-batch");
    expect(init.method).toBe("POST");
    expect(init.headers["X-API-Key"]).toBe("test-key");
    expect((init.body as FormData).get("upload_file")).toBeTruthy();

    const saved = prisma.trackAiMusicCheck.create.mock.calls[0]![0].data;
    expect(saved).toMatchObject({
      mediaVersionId: "media1",
      trackId: "track1",
      sha256Hash: "abc123",
      status: "CHECKED",
      flag: "AI_GENERATED",
      primaryVerdict: "ai-vocal-music",
      vocalAiPercentage: 96,
      instrumentalAiPercentage: 89,
    });
  });

  it("never checks a file that already has a result", async () => {
    prisma.trackAiMusicCheck.findUnique.mockResolvedValue({ id: "c1" });
    expect(await checker().checkOnce(input)).toBe("already-checked");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(prisma.trackAiMusicCheck.create).not.toHaveBeenCalled();
  });

  it("reuses the result for the same file uploaded again, with no new Modulate call", async () => {
    prisma.trackAiMusicCheck.findFirst.mockResolvedValue({
      flag: "HUMAN",
      primaryVerdict: "not-ai-music",
      vocalPercentage: 50,
      vocalAiPercentage: 2,
      instrumentalPercentage: 90,
      instrumentalAiPercentage: 3,
      checkedAt: new Date("2026-12-01T00:00:00Z"),
    });
    expect(await checker().checkOnce({ ...input, mediaVersionId: "media2" })).toBe("reused");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(prisma.trackAiMusicCheck.findFirst.mock.calls[0]![0].where).toEqual({ sha256Hash: "abc123", status: "CHECKED" });
    expect(prisma.trackAiMusicCheck.create.mock.calls[0]![0].data).toMatchObject({
      mediaVersionId: "media2",
      status: "CHECKED",
      flag: "HUMAN",
    });
  });

  it("does nothing without an API key", async () => {
    expect(await checker("").checkOnce(input)).toBe("skipped");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(prisma.trackAiMusicCheck.create).not.toHaveBeenCalled();
  });

  it("stores nothing and reports a pause when Modulate is out of credits", async () => {
    fetchMock.mockResolvedValue(jsonResponse(429, { detail: "Insufficient credits" }));
    expect(await checker().checkOnce(input)).toBe("limited");
    expect(prisma.trackAiMusicCheck.create).not.toHaveBeenCalled();
  });

  it("stores nothing when the network fails, so the song is tried again later", async () => {
    fetchMock.mockRejectedValue(new Error("socket hang up"));
    expect(await checker().checkOnce(input)).toBe("unavailable");
    expect(prisma.trackAiMusicCheck.create).not.toHaveBeenCalled();
  });

  it("stores a failed check when Modulate says the file can't be checked", async () => {
    fetchMock.mockResolvedValue(jsonResponse(422, { detail: "Unsupported audio" }));
    expect(await checker().checkOnce(input)).toBe("failed");
    expect(prisma.trackAiMusicCheck.create.mock.calls[0]![0].data).toMatchObject({
      status: "FAILED",
      error: "Modulate answered 422: Unsupported audio",
    });
  });

  it("can store a failure for a file that can't be checked", async () => {
    await checker().recordFailure({ trackId: "track1", mediaVersionId: "media1", sha256Hash: "abc123" }, "File missing");
    expect(prisma.trackAiMusicCheck.create.mock.calls[0]![0].data).toMatchObject({ status: "FAILED", error: "File missing" });
  });

  it("stores a failed check for an answer in the wrong shape", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { primary_verdict: "unsure" }));
    expect(await checker().checkOnce(input)).toBe("failed");
  });

  it("treats a race with another job for the same file as already checked", async () => {
    prisma.trackAiMusicCheck.create.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
    expect(await checker().checkOnce(input)).toBe("already-checked");
  });

  it("never throws even when the database fails", async () => {
    prisma.trackAiMusicCheck.findUnique.mockRejectedValue(new Error("db down"));
    expect(await checker().checkOnce(input)).toBe("failed");
  });

  it("reports a pause when the key is refused", async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { detail: "Invalid API key" }));
    expect(await checker().checkOnce(input)).toBe("limited");
    expect(prisma.trackAiMusicCheck.create).not.toHaveBeenCalled();
  });

  it("stores nothing when Modulate has a server error with no JSON", async () => {
    fetchMock.mockResolvedValue(new Response("Bad Gateway", { status: 502 }));
    expect(await checker().checkOnce(input)).toBe("unavailable");
    expect(prisma.trackAiMusicCheck.create).not.toHaveBeenCalled();
  });

  it("gives up and stores nothing when Modulate doesn't answer in time", async () => {
    fetchMock.mockImplementation(
      (_url: string, init: any) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("The operation timed out")));
        }),
    );
    const slow = new AiMusicChecker(prisma as any, logger as any, "test-key", fetchMock as any, 50);
    expect(await slow.checkOnce(input)).toBe("unavailable");
    expect(prisma.trackAiMusicCheck.create).not.toHaveBeenCalled();
  });

  describe("remapStoredFlags", () => {
    const row = (id: string, extra: Record<string, unknown>) => ({
      id,
      flag: "AI_VOCAL",
      primaryVerdict: "ai-vocal-music",
      vocalPercentage: 60,
      vocalAiPercentage: 45,
      instrumentalAiPercentage: 82,
      ...extra,
    });

    it("corrects a both-AI song stored as AI Vocal, with no Modulate call", async () => {
      prisma.trackAiMusicCheck.findMany
        .mockResolvedValueOnce([row("a", {}), row("b", { instrumentalAiPercentage: 12 })])
        .mockResolvedValueOnce([]);

      expect(await checker().remapStoredFlags()).toBe(1);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(prisma.trackAiMusicCheck.update).toHaveBeenCalledWith({
        where: { id: "a" },
        data: { flag: "AI_GENERATED", vocalAiScore: 75, instrumentalAiScore: 82 },
      });
      // Already right: keeps its flag, gains its scores so it isn't looked at again
      expect(prisma.trackAiMusicCheck.update).toHaveBeenCalledWith({
        where: { id: "b" },
        data: { flag: "AI_VOCAL", vocalAiScore: 75, instrumentalAiScore: 12 },
      });
    });

    it("only looks at checks without part scores, page by page", async () => {
      prisma.trackAiMusicCheck.findMany.mockResolvedValueOnce([row("a", {})]).mockResolvedValueOnce([]);
      await checker().remapStoredFlags();
      const [first, second] = prisma.trackAiMusicCheck.findMany.mock.calls.map((c: any[]) => c[0]);
      expect(first.where).toMatchObject({ status: "CHECKED", vocalAiScore: null, instrumentalAiScore: null });
      expect(second.where.id).toEqual({ gt: "a" });
    });

    it("never throws when the database fails", async () => {
      prisma.trackAiMusicCheck.findMany.mockRejectedValueOnce(new Error("db down"));
      expect(await checker().remapStoredFlags()).toBe(0);
      expect(logger.warn).toHaveBeenCalled();
    });
  });
});
