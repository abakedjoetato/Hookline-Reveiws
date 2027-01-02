import { describe, it, expect, vi, beforeEach } from "vitest";
import { Readable } from "stream";
import { AiMusicBackCheck } from "../../processors/ai-music-backcheck";

const version = (id: string, createdAt: string, extra: Record<string, unknown> = {}) => ({
  id,
  trackId: `track-${id}`,
  originalObjectKey: `uploads/${id}.mp3`,
  originalFilename: `${id}.mp3`,
  mimeType: "audio/mpeg",
  sha256Hash: `hash-${id}`,
  createdAt: new Date(createdAt),
  ...extra,
});

describe("AiMusicBackCheck", () => {
  let prisma: any;
  let storage: any;
  let checker: any;
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const make = () => new AiMusicBackCheck(prisma, storage, checker, logger as any);

  beforeEach(() => {
    prisma = {
      platformConfiguration: {
        findUnique: vi.fn().mockResolvedValue({ featureFlags: JSON.stringify({ aiMusicBackCheck: true }) }),
      },
      trackMediaVersion: { findMany: vi.fn().mockResolvedValue([version("v1", "2026-12-01")]) },
      trackAiMusicCheck: { findMany: vi.fn().mockResolvedValue([]) },
    };
    storage = { getObjectStream: vi.fn(async () => Readable.from([Buffer.from("audio")])) };
    checker = {
      enabled: true,
      checkOnce: vi.fn().mockResolvedValue("checked"),
      recordFailure: vi.fn().mockResolvedValue(undefined),
    };
  });

  it("does nothing without an API key", async () => {
    checker.enabled = false;
    expect(await make().tick()).toBe("off");
    expect(prisma.trackMediaVersion.findMany).not.toHaveBeenCalled();
  });

  it("does nothing until the owner turns it on", async () => {
    prisma.platformConfiguration.findUnique.mockResolvedValue({ featureFlags: "{}" });
    expect(await make().tick()).toBe("off");
    expect(checker.checkOnce).not.toHaveBeenCalled();
  });

  it("checks one song that has no result yet, skipping ones that do", async () => {
    prisma.trackMediaVersion.findMany.mockResolvedValue([version("v1", "2026-12-02"), version("v2", "2026-12-01")]);
    prisma.trackAiMusicCheck.findMany.mockResolvedValue([{ mediaVersionId: "v1" }]);

    expect(await make().tick()).toBe("checked");
    expect(checker.checkOnce).toHaveBeenCalledTimes(1);
    expect(checker.checkOnce.mock.calls[0]![0]).toMatchObject({
      mediaVersionId: "v2",
      trackId: "track-v2",
      sha256Hash: "hash-v2",
      filename: "v2.mp3",
    });
    expect(storage.getObjectStream).toHaveBeenCalledWith("uploads/v2.mp3");
    // Only songs that aren't deleted, and only their current, ready file
    expect(prisma.trackMediaVersion.findMany.mock.calls[0]![0].where).toMatchObject({
      isCurrent: true,
      processingState: "READY",
      track: { deletedAt: null },
    });
  });

  it("works out the file's hash when an old upload has none", async () => {
    prisma.trackMediaVersion.findMany.mockResolvedValue([version("v1", "2026-12-01", { sha256Hash: null })]);
    await make().tick();
    expect(checker.checkOnce.mock.calls[0]![0].sha256Hash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("is idle when every song already has a result", async () => {
    prisma.trackAiMusicCheck.findMany.mockResolvedValue([{ mediaVersionId: "v1" }]);
    prisma.trackMediaVersion.findMany
      .mockResolvedValueOnce([version("v1", "2026-12-01")])
      .mockResolvedValueOnce([]);
    expect(await make().tick()).toBe("idle");
    expect(checker.checkOnce).not.toHaveBeenCalled();
  });

  it("pauses for an hour when Modulate is over its usage limit", async () => {
    checker.checkOnce.mockResolvedValue("limited");
    const back = make();
    expect(await back.tick()).toBe("limited");
    expect(back.delayAfter("limited")).toBe(60 * 60_000);
    expect(checker.recordFailure).not.toHaveBeenCalled();
  });

  it("goes slowly: one song, then a 15 second gap", () => {
    expect(make().delayAfter("checked")).toBe(15_000);
  });

  it("gives up on a song after Modulate fails on it three times", async () => {
    checker.checkOnce.mockResolvedValue("unavailable");
    const back = make();
    expect(await back.tick()).toBe("unavailable");
    expect(await back.tick()).toBe("unavailable");
    expect(await back.tick()).toBe("gave-up");
    expect(checker.recordFailure).toHaveBeenCalledTimes(1);
    expect(checker.recordFailure.mock.calls[0]![0]).toMatchObject({ mediaVersionId: "v1" });
  });

  it("stores a failure when the song file can't be read", async () => {
    storage.getObjectStream.mockRejectedValue(new Error("NoSuchKey"));
    expect(await make().tick()).toBe("gave-up");
    expect(checker.checkOnce).not.toHaveBeenCalled();
    expect(checker.recordFailure).toHaveBeenCalledTimes(1);
  });

  it("leaves out guests' files that were never sent, and checks a sent one even while the switch is off", async () => {
    await make().tick();
    expect(prisma.trackMediaVersion.findMany.mock.calls[0]![0].where.track.OR).toEqual([
      { user: { isGuest: false } },
      { submissions: { some: {} } },
    ]);
    checker.checkOnce.mockClear();
    prisma.platformConfiguration.findUnique.mockResolvedValue({ featureFlags: "{}" });
    prisma.trackMediaVersion.findFirst = vi.fn().mockResolvedValue(version("g1", "2026-12-03"));
    expect(await make().checkVersion("g1")).toBe("checked");
    expect(checker.checkOnce.mock.calls[0]![0]).toMatchObject({ mediaVersionId: "g1", sha256Hash: "hash-g1" });
    prisma.trackMediaVersion.findFirst.mockResolvedValue(null);
    expect(await make().checkVersion("gone")).toBe("gone");
  });
});
