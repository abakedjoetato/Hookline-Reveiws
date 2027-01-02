import { Job } from "bullmq";
import { ExtractAudioMetadataPayload } from "@platform/types";
import { StorageService } from "../storage.service";
import * as mm from "music-metadata";
import crypto from "crypto";
import { PrismaClient } from "@platform/database";
import { ProcessingState } from "@platform/types";
import { AppLogger } from "@platform/logger";
import { duplicateFileMessage } from "@platform/validation";
import { AiMusicChecker } from "./ai-music-check";
import { measureLoudness } from "../loudness";

export class AudioMetadataProcessor {
  constructor(
    private readonly storageService: StorageService,
    private readonly prisma: PrismaClient,
    private readonly logger: AppLogger,
    private readonly aiMusicChecker?: AiMusicChecker,
  ) {}

  async process(job: Job<ExtractAudioMetadataPayload>) {
    const { trackId, mediaVersionId, objectKey, ownerUserId } = job.data;
    this.logger.info(
      `Extracting metadata for track ${trackId}, version ${mediaVersionId}`,
    );

    try {
      // 1. Get the object stream from storage
      const stream = await this.storageService.getObjectStream(objectKey);

      // 2. We need to calculate SHA256 while also parsing metadata.
      // The easiest robust way is to read the stream into a buffer if it's not huge,
      // or use streams. Since files can be up to 50MB, let's read into buffer for simplicity in this milestone.
      const buffer = await this.streamToBuffer(stream);

      const hash = crypto.createHash("sha256").update(buffer).digest("hex");

      // The same file can't be two of a person's songs at once (the site
      // checks before uploading; this catches anything that got past it)
      const duplicate = ownerUserId
        ? await this.prisma.trackMediaVersion.findFirst({
            where: {
              sha256Hash: hash,
              isCurrent: true,
              processingState: ProcessingState.READY,
              id: { not: mediaVersionId },
              track: { userId: ownerUserId, deletedAt: null, id: { not: trackId } },
            },
            select: { track: { select: { songName: true } } },
          })
        : null;
      if (duplicate) {
        await this.markFailed(trackId, mediaVersionId, duplicateFileMessage(duplicate.track?.songName), hash);
        this.logger.info(`Version ${mediaVersionId} is a file this person already has as another song`);
        return { success: false, error: "Duplicate file" };
      }

      // 3. Extract metadata using music-metadata. The stored MIME type is a
      //    hint; music-metadata also sniffs the content, so WAV/FLAC/M4A/OGG
      //    parse correctly (forcing "audio/mpeg" made them all fail).
      const media = await this.prisma.trackMediaVersion.findUnique({
        where: { id: mediaVersionId },
        select: { mimeType: true, originalFilename: true, track: { select: { user: { select: { isGuest: true } } } } },
      });
      const metadata = await mm.parseBuffer(
        buffer,
        { mimeType: media?.mimeType, path: media?.originalFilename },
        { duration: true },
      );

      const format = metadata.format;
      const durationSeconds = format.duration ? Math.round(format.duration) : 0;
      const bitrateBps = format.bitrate || null;
      const sampleRateHz = format.sampleRate || null;
      const channelCount = format.numberOfChannels || null;
      const audioCodec = format.codec || null;

      // A file we can't read a duration from is unusable for playback
      const state =
        durationSeconds > 0 ? ProcessingState.READY : ProcessingState.FAILED;
      // Even volume: how loud the song is (null without ffmpeg, or on failure)
      const loud = state === ProcessingState.READY ? await measureLoudness(buffer) : null;

      // 4. Atomic Database Update (Handling Audio Replacement Safety)
      await this.prisma.$transaction(async (tx: any) => {
        // Find existing current version
        const currentVersion = await tx.trackMediaVersion.findFirst({
          where: { trackId, isCurrent: true, id: { not: mediaVersionId } },
        });

        if (currentVersion) {
          // Mark old version not current
          await tx.trackMediaVersion.update({
            where: { id: currentVersion.id },
            data: { isCurrent: false },
          });
        }

        // Update the processing media version
        await tx.trackMediaVersion.update({
          where: { id: mediaVersionId },
          data: {
            durationSeconds,
            bitrateBps,
            sampleRateHz,
            channelCount,
            audioCodec,
            sha256Hash: hash,
            ...(loud ? { loudnessLufs: loud.lufs, truePeakDb: loud.truePeakDb } : {}),
            processingState: state,
            processingError: state === ProcessingState.FAILED ? "Could not read audio duration" : null,
            isCurrent: state === ProcessingState.READY,
          },
        });

        // Update Track level properties (duration/state)
        await tx.track.update({
          where: { id: trackId },
          data: {
            durationSeconds,
            processingState: state,
          },
        });
      });

      this.logger.info(
        `Successfully processed audio metadata for version ${mediaVersionId}`,
      );

      // AI music check for hosts: once per file, after the song is already
      // usable. It runs in the background so a slow, down or rate-limited
      // Modulate never holds up or fails this upload or the ones behind it.
      // A file sent without an account waits until it's really in a queue
      // (CHECK_SENT_SONG), so files nobody sends don't use up checks.
      if (state === ProcessingState.READY && this.aiMusicChecker && !media?.track?.user?.isGuest) {
        this.startAiMusicCheck({
          trackId,
          mediaVersionId,
          sha256Hash: hash,
          buffer,
          filename: media?.originalFilename || objectKey.split("/").pop() || "song",
          mimeType: media?.mimeType,
        });
      }

      return { success: true };
    } catch (error: any) {
      this.logger.error(
        `Failed to extract audio metadata for version ${mediaVersionId}: ${error.message}`,
      );

      await this.markFailed(trackId, mediaVersionId, "Invalid or unsupported audio format");
      // Do not rethrow the error for permanent validation failures.
      // This stops BullMQ from retrying a job that will never succeed.
      return { success: false, error: "Invalid or unsupported audio format" };
    }
  }

  /** Starts the AI music check without waiting for it. Never throws. */
  private startAiMusicCheck(input: Parameters<AiMusicChecker["checkOnce"]>[0]) {
    const versionId = input.mediaVersionId;
    try {
      void Promise.resolve(this.aiMusicChecker!.checkOnce(input))
        .then((outcome) => this.logger.info(`AI music check for version ${versionId}: ${outcome}`))
        .catch((err: any) => this.logger.warn(`AI music check for version ${versionId} failed: ${err?.message ?? err}`));
    } catch (err: any) {
      this.logger.warn(`AI music check for version ${versionId} failed to start: ${err?.message ?? err}`);
    }
  }

  private async markFailed(trackId: string, mediaVersionId: string, reason: string, sha256Hash?: string) {
    await this.prisma.$transaction(async (tx: any) => {
      await tx.trackMediaVersion.update({
        where: { id: mediaVersionId },
        data: {
          processingState: ProcessingState.FAILED,
          processingError: reason,
          ...(sha256Hash ? { sha256Hash } : {}),
        },
      });

      // Only mark track failed if this was the first/only media version
      const otherVersions = await tx.trackMediaVersion.count({
        where: { trackId, id: { not: mediaVersionId } },
      });

      if (otherVersions === 0) {
        await tx.track.update({
          where: { id: trackId },
          data: { processingState: ProcessingState.FAILED },
        });
      }
    });
  }

  private async streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
    const chunks: Buffer[] = [];
    return new Promise((resolve, reject) => {
      stream.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      stream.on("error", (err) => reject(err));
      stream.on("end", () => resolve(Buffer.concat(chunks)));
    });
  }
}
