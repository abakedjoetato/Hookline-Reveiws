import { describe, it, expect, vi, beforeEach } from "vitest";
import { AudioMetadataProcessor } from "../../processors/audio-metadata.processor";
import { ProcessingState } from "@platform/types";
import { Readable } from "stream";

vi.mock("music-metadata", () => ({
  parseBuffer: vi.fn().mockResolvedValue({
    format: {
      duration: 120,
      bitrate: 128000,
      sampleRate: 44100,
      numberOfChannels: 2,
      codec: "MPEG 1 Layer 3",
    },
  }),
}));

describe("AudioMetadataProcessor", () => {
  let processor: AudioMetadataProcessor;

  const mockStorageService = {
    getObjectStream: vi.fn(),
    uploadObject: vi.fn(),
  };

  const mockPrisma = {
    $transaction: vi.fn((cb) => cb(mockPrisma)),
    trackMediaVersion: {
      findFirst: vi.fn(),
      findUnique: vi.fn().mockResolvedValue({ mimeType: "audio/wav", originalFilename: "song.wav" }),
      update: vi.fn(),
      count: vi.fn(),
    },
    track: {
      update: vi.fn(),
    },
  };

  const mockLogger = {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    processor = new AudioMetadataProcessor(
      mockStorageService as any,
      mockPrisma as any,
      mockLogger as any,
    );
  });

  it("should extract metadata and update database successfully", async () => {
    const job = {
      data: {
        trackId: "track1",
        mediaVersionId: "media1",
        ownerUserId: "user1",
        objectKey: "test.mp3",
      },
    };

    const mockStream = new Readable({
      read() {
        this.push(Buffer.from("fake-audio-data"));
        this.push(null);
      },
    });

    mockStorageService.getObjectStream.mockResolvedValue(mockStream);
    mockPrisma.trackMediaVersion.findFirst.mockResolvedValue(null);

    const result = await processor.process(job as any);

    expect(result.success).toBe(true);
    expect(mockPrisma.trackMediaVersion.update).toHaveBeenCalledWith({
      where: { id: "media1" },
      data: expect.objectContaining({
        durationSeconds: 120,
        processingState: ProcessingState.READY,
        isCurrent: true,
      }),
    });
    expect(mockPrisma.track.update).toHaveBeenCalledWith({
      where: { id: "track1" },
      data: {
        durationSeconds: 120,
        processingState: ProcessingState.READY,
      },
    });
  });

  const makeJob = () => ({
    data: { trackId: "track1", mediaVersionId: "media1", ownerUserId: "user1", objectKey: "tracks/audio/test.mp3" },
  });
  const makeStream = () =>
    new Readable({
      read() {
        this.push(Buffer.from("fake-audio-data"));
        this.push(null);
      },
    });

  it("refuses a file the person already has as another song", async () => {
    mockStorageService.getObjectStream.mockResolvedValue(makeStream());
    mockPrisma.trackMediaVersion.findFirst.mockResolvedValueOnce({ track: { songName: "Night Drive" } });
    mockPrisma.trackMediaVersion.count.mockResolvedValue(0);

    const result = await processor.process(makeJob() as any);

    expect(result.success).toBe(false);
    expect(mockPrisma.trackMediaVersion.findFirst.mock.calls[0]![0].where).toMatchObject({
      isCurrent: true,
      track: { userId: "user1", deletedAt: null, id: { not: "track1" } },
    });
    expect(mockPrisma.trackMediaVersion.update).toHaveBeenCalledWith({
      where: { id: "media1" },
      data: expect.objectContaining({
        processingState: ProcessingState.FAILED,
        processingError: expect.stringContaining('You already uploaded this file as "Night Drive"'),
      }),
    });
    expect(mockPrisma.track.update).toHaveBeenCalledWith({
      where: { id: "track1" },
      data: { processingState: ProcessingState.FAILED },
    });
  });

  it("runs the AI music check after the song is ready, and a failed check doesn't fail the upload", async () => {
    mockStorageService.getObjectStream.mockResolvedValue(makeStream());
    mockPrisma.trackMediaVersion.findFirst.mockResolvedValue(null);
    const checker = { checkOnce: vi.fn().mockRejectedValue(new Error("boom")) };
    const withChecker = new AudioMetadataProcessor(
      mockStorageService as any,
      mockPrisma as any,
      mockLogger as any,
      checker as any,
    );

    const result = await withChecker.process(makeJob() as any);

    expect(result.success).toBe(true);
    expect(checker.checkOnce).toHaveBeenCalledWith(
      expect.objectContaining({ trackId: "track1", mediaVersionId: "media1", filename: "song.wav", mimeType: "audio/wav" }),
    );
    expect(checker.checkOnce.mock.calls[0]![0].sha256Hash).toMatch(/^[a-f0-9]{64}$/);
    expect(mockPrisma.trackMediaVersion.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ processingState: ProcessingState.FAILED }) }),
    );
  });

  it("leaves the AI music check for later when the file came from someone without an account", async () => {
    mockStorageService.getObjectStream.mockResolvedValue(makeStream());
    mockPrisma.trackMediaVersion.findFirst.mockResolvedValue(null);
    mockPrisma.trackMediaVersion.findUnique.mockResolvedValueOnce({
      mimeType: "audio/wav",
      originalFilename: "song.wav",
      track: { user: { isGuest: true } },
    });
    const checker = { checkOnce: vi.fn() };
    const withChecker = new AudioMetadataProcessor(mockStorageService as any, mockPrisma as any, mockLogger as any, checker as any);
    expect((await withChecker.process(makeJob() as any)).success).toBe(true);
    expect(checker.checkOnce).not.toHaveBeenCalled();
  });

  it("doesn't wait for a slow or stuck AI music check before finishing the upload", async () => {
    mockStorageService.getObjectStream.mockResolvedValue(makeStream());
    mockPrisma.trackMediaVersion.findFirst.mockResolvedValue(null);
    const checker = { checkOnce: vi.fn(() => new Promise(() => {})) };
    const withChecker = new AudioMetadataProcessor(
      mockStorageService as any,
      mockPrisma as any,
      mockLogger as any,
      checker as any,
    );

    const result = await withChecker.process(makeJob() as any);

    expect(result.success).toBe(true);
    expect(checker.checkOnce).toHaveBeenCalledTimes(1);
  });

  it("finishes the upload even if starting the AI music check throws", async () => {
    mockStorageService.getObjectStream.mockResolvedValue(makeStream());
    mockPrisma.trackMediaVersion.findFirst.mockResolvedValue(null);
    const checker = {
      checkOnce: vi.fn(() => {
        throw new Error("boom");
      }),
    };
    const withChecker = new AudioMetadataProcessor(
      mockStorageService as any,
      mockPrisma as any,
      mockLogger as any,
      checker as any,
    );

    const result = await withChecker.process(makeJob() as any);

    expect(result.success).toBe(true);
  });
});
