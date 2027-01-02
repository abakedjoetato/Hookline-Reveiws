import { cleanCredits } from "./song-credits";
import { Injectable, NotFoundException, BadRequestException, ConflictException, Inject } from "@nestjs/common";
import { TrackRepository } from "./track.repository";
import { TrackMediaRepository } from "./track-media.repository";
import { TrackArtworkRepository } from "./track-artwork.repository";
import { StorageService, STORAGE_SERVICE } from "../storage/storage.interface";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import {
  CreateTrackUploadUrlDto,
  UpdateTrackDto,
  ReplaceTrackAudioUrlDto,
  CreateArtworkUploadUrlDto,
  CreateLinkTrackDto,
} from "./dto/track.dto";
import { detectTrackLink, duplicateFileMessage, SUPPORTED_TRACK_LINK_LABELS } from "@platform/validation";
import {
  PlaybackCapability,
  ProcessingState,
  TrackSourceType,
  UploadIntentType,
  UploadIntentStatus,
} from "@platform/types";
import { IMAGE_MIME_EXTENSIONS, imageLimitBytes, imageLimitMessage } from "../storage/images.service";

/** Largest song upload, in MB */
export const AUDIO_LIMIT_MB = 75;
import { MediaProcessingQueueService } from "./media-processing-queue.service";
import { UploadIntentRepository } from "./intents/upload-intent.repository";

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/flac",
  "audio/x-flac",
  "audio/aac",
  "audio/mp4",
  "audio/x-m4a",
  "audio/m4a",
  "audio/ogg",
  "audio/webm",
]);

/** Tighter rules for an upload, when it isn't a signed-in person's own library */
export interface UploadLimits {
  maxMb: number;
  /** How long the upload link works */
  expiresInSeconds: number;
  /** The link only takes a file of exactly the size that was announced */
  exactSize: boolean;
}
const LIBRARY_LIMITS: UploadLimits = { maxMb: AUDIO_LIMIT_MB, expiresInSeconds: 3600, exactSize: false };

@Injectable()
export class TracksService {
  constructor(
    private readonly trackRepo: TrackRepository,
    private readonly mediaRepo: TrackMediaRepository,
    private readonly artworkRepo: TrackArtworkRepository,
    private readonly intentRepo: UploadIntentRepository,
    @Inject(STORAGE_SERVICE) private readonly storageService: StorageService,
    private readonly mediaProcessingQueue: MediaProcessingQueueService,
    private readonly prisma: PrismaClient,
  ) {}

  private async getOrCreateArtistIdentity(
    userId: string,
    artistName: string,
  ): Promise<string> {
    const normalized = artistName.toLowerCase().trim();
    let identity = await this.prisma.artistIdentity.findFirst({
      where: { userId, normalizedArtistName: normalized, deletedAt: null },
    });

    if (!identity) {
      identity = await this.prisma.artistIdentity.create({
        data: {
          id: generateUuidV7(),
          userId,
          artistName,
          normalizedArtistName: normalized,
        },
      });
    }
    return identity.id;
  }

  private audioTooLarge(limits: UploadLimits): string {
    return `Audio files must be ${limits.maxMb} MB or smaller`;
  }

  /**
   * The same file can't be uploaded twice while the earlier song is still in
   * the person's library. (The worker checks again once the file has landed.)
   */
  private async refuseDuplicateFile(userId: string, sha256: string, excludeTrackId?: string) {
    const dup = await this.mediaRepo.findLiveDuplicate(userId, sha256.toLowerCase(), excludeTrackId);
    if (dup) {
      throw new ConflictException({
        statusCode: 409,
        code: "DUPLICATE_FILE",
        existingTrackId: dup.trackId,
        message: duplicateFileMessage(dup.track?.songName),
      });
    }
  }

  async createUploadUrl(userId: string, dto: CreateTrackUploadUrlDto, limits: UploadLimits = LIBRARY_LIMITS) {
    if (dto.fileSize > limits.maxMb * 1024 * 1024) {
      throw new BadRequestException(this.audioTooLarge(limits));
    }
    if (!ALLOWED_AUDIO_MIME_TYPES.has(dto.mimeType.toLowerCase())) {
      throw new BadRequestException(
        "Unsupported audio format. Upload MP3, WAV, FLAC, AAC/M4A or OGG.",
      );
    }

    if (dto.sha256) await this.refuseDuplicateFile(userId, dto.sha256);

    const artistIdentityId = await this.getOrCreateArtistIdentity(
      userId,
      dto.artistName,
    );

    const track = await this.trackRepo.create({
      userId,
      artistIdentityId,
      songName: dto.songName,
      albumName: dto.albumName,
      explicitContent: dto.explicitContent,
      bpm: dto.bpm,
      musicalKey: dto.musicalKey,
    });

    const presigned = await this.storageService.createPresignedUpload(
      "tracks/audio",
      dto.originalFilename,
      dto.mimeType,
      limits.expiresInSeconds,
      limits.exactSize ? dto.fileSize : undefined,
    );

    const intent = await this.intentRepo.create({
      userId,
      trackId: track.id,
      type: UploadIntentType.TRACK_AUDIO,
      objectKey: presigned.objectKey,
      mimeType: dto.mimeType,
      originalFilename: dto.originalFilename,
      fileSize: dto.fileSize,
      expiresInSeconds: limits.expiresInSeconds,
    });

    return {
      trackId: track.id,
      uploadIntentId: intent.id,
      uploadUrl: presigned.url,
      expiresAt: presigned.expiresAt,
    };
  }

  /**
   * Adds a track that lives on another site (YouTube, Spotify, Apple Music,
   * SoundCloud, Suno, ...). It is ready to submit straight away.
   */
  async createLinkTrack(userId: string, dto: CreateLinkTrackDto) {
    const link = detectTrackLink(dto.url);
    if (!link) {
      throw new BadRequestException(
        `Unsupported link. Use ${SUPPORTED_TRACK_LINK_LABELS.join(", ")}.`,
      );
    }
    const artistIdentityId = await this.getOrCreateArtistIdentity(userId, dto.artistName.trim());
    const track = await this.trackRepo.createLinkTrack({
      userId,
      artistIdentityId,
      songName: dto.songName.trim(),
      albumName: dto.albumName?.trim() || undefined,
      explicitContent: dto.explicitContent,
      durationSeconds: dto.durationSeconds,
      sourceType: link.sourceType as TrackSourceType,
      // Links always open on their own site; only uploaded files play in the console
      playbackCapability: PlaybackCapability.EXTERNAL_ONLY,
      platform: link.platform,
      externalId: link.externalId,
      externalUrl: link.url,
    });
    return this.mapTrackResponse(track);
  }

  async completeUpload(
    userId: string,
    trackId: string,
    uploadIntentId: string,
    limits: UploadLimits = LIBRARY_LIMITS,
  ) {
    const intent = await this.intentRepo.findById(uploadIntentId);

    if (
      !intent ||
      intent.userId !== userId ||
      intent.trackId !== trackId ||
      intent.type !== UploadIntentType.TRACK_AUDIO
    ) {
      throw new NotFoundException("The upload ran out of time. Try uploading the song again.");
    }

    if (
      intent.status !== UploadIntentStatus.PENDING ||
      intent.expiresAt < new Date()
    ) {
      throw new BadRequestException(
        "Upload intent is expired or already processed",
      );
    }

    const track = await this.trackRepo.findById(trackId);
    if (!track || track.userId !== userId) {
      throw new NotFoundException("That song isn't in your library anymore.");
    }

    // The presigned PUT can't enforce size, so check what actually landed
    // (this is the song itself: the audio limit applies, not the artwork one)
    const head = await this.storageService.headObject(intent.objectKey);
    const exists = Boolean(head);
    if (head && head.contentLength > limits.maxMb * 1024 * 1024) {
      await this.storageService.deleteObject(intent.objectKey).catch(() => undefined);
      await this.intentRepo.updateStatus(intent.id, UploadIntentStatus.FAILED);
      await this.trackRepo.update(trackId, { processingState: ProcessingState.FAILED });
      throw new BadRequestException(this.audioTooLarge(limits));
    }
    if (!exists) {
      await this.intentRepo.updateStatus(intent.id, UploadIntentStatus.FAILED);
      await this.trackRepo.update(trackId, {
        processingState: ProcessingState.FAILED,
      });
      throw new BadRequestException("The song didn't finish uploading. Try again.");
    }

    const currentMedia = await this.mediaRepo.findCurrentByTrackId(trackId);
    const newVersionNumber = currentMedia ? currentMedia.versionNumber + 1 : 1;

    const media = await this.mediaRepo.create({
      trackId: track.id,
      originalObjectKey: intent.objectKey,
      mimeType: intent.mimeType,
      originalFilename: intent.originalFilename,
      fileSize: intent.fileSize ? Number(intent.fileSize) : 0,
      versionNumber: newVersionNumber,
      isCurrent: newVersionNumber === 1 ? true : false,
    });

    await this.intentRepo.updateStatus(
      intent.id,
      UploadIntentStatus.PROCESSING,
    );

    // Only update track state to processing if this is the first version
    if (newVersionNumber === 1) {
      await this.mediaRepo.updateState(media.id, ProcessingState.PROCESSING);
      await this.trackRepo.update(trackId, {
        processingState: ProcessingState.PROCESSING,
      });
    }

    // Enqueue job for metadata extraction and analysis
    await this.mediaProcessingQueue.enqueueExtractAudioMetadata({
      trackId: track.id,
      mediaVersionId: media.id,
      ownerUserId: userId,
      objectKey: intent.objectKey,
    });

    return { success: true };
  }

  /** One of this person's songs whose file is exactly this one, if any */
  async findSameFile(userId: string, sha256: string): Promise<string | null> {
    return (await this.mediaRepo.findLiveDuplicate(userId, sha256.toLowerCase()))?.trackId ?? null;
  }

  /** Files one of this person's songs under another name and artist; songs already in a queue keep theirs */
  async rename(userId: string, trackId: string, songName: string, artistName: string) {
    const artistIdentityId = await this.getOrCreateArtistIdentity(userId, artistName.trim());
    await this.trackRepo.update(trackId, { songName: songName.trim(), artistIdentityId });
  }

  /** A song file from someone without an account is in a queue now: run the checks that waited for that */
  async checkSentSong(trackId: string, mediaVersionId: string) {
    await this.mediaProcessingQueue.enqueueCheckSentSong({ trackId, mediaVersionId });
  }

  /**
   * Throws away an uploaded song that was never sent anywhere, its file
   * included. Does nothing to a song that is or was in a queue.
   */
  async discardUnsent(trackId: string): Promise<boolean> {
    const track = await this.prisma.track.findFirst({
      where: { id: trackId, submissions: { none: {} } },
      select: { id: true, uploadIntents: { select: { objectKey: true } } },
    });
    if (!track) return false;
    for (const key of new Set(track.uploadIntents.map((i) => i.objectKey))) await this.storageService.deleteObject(key);
    await this.prisma.$transaction([
      this.prisma.track.update({ where: { id: trackId }, data: { deletedAt: new Date() } }),
      this.prisma.trackMediaVersion.updateMany({ where: { trackId }, data: { storageStatus: "DELETED" } }),
      this.prisma.uploadIntent.updateMany({ where: { trackId }, data: { status: "EXPIRED" } }),
    ]);
    return true;
  }

  private mapTrackResponse(track: any) {
    // Ensure we do not leak internal storage paths
    if (track.mediaVersions) {
      track.mediaVersions = track.mediaVersions.map((mv: any) => {
        const { originalObjectKey, processedObjectKey, ...safeVersion } = mv;
        return safeVersion;
      });
    }
    if (track.artworks) {
      track.artworks = track.artworks.map((art: any) => {
        const {
          originalObjectKey,
          masterObjectKey,
          thumbnailObjectKey,
          ...safeArtwork
        } = art;
        return safeArtwork;
      });
    }
    // Newest artwork wins; served through an owner-only redirect
    const art = Array.isArray(track.artworks) ? track.artworks[0] : null;
    track.artworkUrl = art ? `/api/v1/tracks/${track.id}/artwork?v=${art.id}` : null;

    // Credits as the artist listed them (oldest first)
    if (Array.isArray(track.credits)) {
      track.credits = [...track.credits]
        .sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
        .map((c: any) => ({ name: c.creditName, role: c.role }));
    }

    // Link tracks: expose the link and its platform, not the raw relation
    const source = track.externalSources?.[0];
    delete track.externalSources;
    track.externalUrl = source?.externalUrl ?? null;
    track.linkPlatform = source?.platform ?? null;
    return track;
  }

  /** Short-lived link to the owner's current artwork for a track. */
  async getArtworkUrl(userId: string, trackId: string): Promise<string> {
    const track = await this.prisma.track.findUnique({
      where: { id: trackId },
      include: { artworks: { orderBy: { createdAt: "desc" }, take: 1 } },
    });
    if (!track || track.userId !== userId || track.deletedAt) {
      throw new NotFoundException("That song isn't in your library anymore.");
    }
    const art = track.artworks[0];
    const key = art?.thumbnailObjectKey || art?.masterObjectKey || art?.originalObjectKey;
    if (!key) throw new NotFoundException("No artwork");
    return this.storageService.createPresignedDownload(key, 60 * 60);
  }

  async getTracks(userId: string) {
    const tracks = await this.trackRepo.findManyByUserId(userId);
    return tracks.map((t) => this.mapTrackResponse(t));
  }

  async searchTracks(userId: string, query: string) {
    const tracks = await this.trackRepo.search(userId, query);
    return tracks.map((t) => this.mapTrackResponse(t));
  }

  async getTrack(userId: string, trackId: string) {
    const track = await this.trackRepo.findById(trackId);
    if (!track || track.userId !== userId || track.deletedAt) {
      throw new NotFoundException("That song isn't in your library anymore.");
    }
    return this.mapTrackResponse(track);
  }

  async updateTrack(userId: string, trackId: string, dto: UpdateTrackDto) {
    const track = await this.trackRepo.findById(trackId);
    if (!track || track.userId !== userId || track.deletedAt) {
      throw new NotFoundException("That song isn't in your library anymore.");
    }

    const dataToUpdate: any = { ...dto };
    delete dataToUpdate.artistName;
    delete dataToUpdate.credits;
    delete dataToUpdate.url;
    if (dto.songName !== undefined) {
      const name = dto.songName.trim();
      if (!name) throw new BadRequestException("The song name can't be empty.");
      dataToUpdate.songName = name;
    }

    // A new link for a link song: checked like adding one, then swapped in
    if (dto.url !== undefined) {
      const current = track.externalSources?.[0];
      if (!current) throw new BadRequestException("Only link songs have a link. Upload a new file to replace this song instead.");
      const link = detectTrackLink(dto.url);
      if (!link) {
        throw new BadRequestException(`Unsupported link. Use ${SUPPORTED_TRACK_LINK_LABELS.join(", ")}.`);
      }
      if (link.url !== current.externalUrl) {
        await this.prisma.$transaction([
          this.prisma.trackExternalSource.deleteMany({ where: { trackId } }),
          this.prisma.trackExternalSource.create({
            data: {
              id: generateUuidV7(),
              trackId,
              platform: link.platform,
              externalId: link.externalId,
              externalUrl: link.url,
            },
          }),
        ]);
        dataToUpdate.sourceType = link.sourceType as TrackSourceType;
      }
    }
    if (dto.startAtSeconds !== undefined && dto.startAtSeconds !== null) {
      const dur = track.durationSeconds || 0;
      if (dur > 0 && dto.startAtSeconds >= dur) {
        throw new BadRequestException("The start point has to be before the song ends.");
      }
    }
    if (dto.credits !== undefined) {
      const credits = cleanCredits(dto.credits);
      await this.prisma.$transaction([
        this.prisma.trackCredit.deleteMany({ where: { trackId } }),
        ...credits.map((c) =>
          this.prisma.trackCredit.create({ data: { id: generateUuidV7(), trackId, creditName: c.name, role: c.role } }),
        ),
      ]);
    }

    if (dto.artistName?.trim()) {
      const artistIdentityId = await this.getOrCreateArtistIdentity(
        userId,
        dto.artistName.trim(),
      );
      dataToUpdate.artistIdentityId = artistIdentityId;
    }

    await this.trackRepo.update(trackId, dataToUpdate);
    // The whole song as the library shows it (artwork link, link source, credits)
    return this.mapTrackResponse(await this.trackRepo.findById(trackId));
  }

  async deleteTrack(userId: string, trackId: string) {
    const track = await this.trackRepo.findById(trackId);
    if (!track || track.userId !== userId) {
      throw new NotFoundException("That song isn't in your library anymore.");
    }
    await this.trackRepo.softDelete(trackId);
    return { success: true };
  }

  async createReplaceAudioUrl(
    userId: string,
    trackId: string,
    dto: ReplaceTrackAudioUrlDto,
  ) {
    const track = await this.trackRepo.findById(trackId);
    if (!track || track.userId !== userId || track.deletedAt) {
      throw new NotFoundException("That song isn't in your library anymore.");
    }
    if (dto.sha256) await this.refuseDuplicateFile(userId, dto.sha256, track.id);

    const presigned = await this.storageService.createPresignedUpload(
      "tracks/audio",
      dto.originalFilename,
      dto.mimeType,
      3600,
    );

    const intent = await this.intentRepo.create({
      userId,
      trackId: track.id,
      type: UploadIntentType.TRACK_AUDIO,
      objectKey: presigned.objectKey,
      mimeType: dto.mimeType,
      originalFilename: dto.originalFilename,
      fileSize: dto.fileSize,
      expiresInSeconds: 3600,
    });

    return {
      uploadIntentId: intent.id,
      uploadUrl: presigned.url,
      expiresAt: presigned.expiresAt,
    };
  }

  async createArtworkUploadUrl(
    userId: string,
    trackId: string,
    dto: CreateArtworkUploadUrlDto,
  ) {
    const track = await this.trackRepo.findById(trackId);
    if (!track || track.userId !== userId || track.deletedAt) {
      throw new NotFoundException("That song isn't in your library anymore.");
    }
    if (!IMAGE_MIME_EXTENSIONS[dto.mimeType?.toLowerCase()]) {
      throw new BadRequestException("Upload a PNG, JPG, WebP or GIF image");
    }
    if (dto.fileSize > imageLimitBytes(dto.mimeType)) {
      throw new BadRequestException(imageLimitMessage(dto.mimeType, "Artwork"));
    }

    const presigned = await this.storageService.createPresignedUpload(
      "tracks/artwork",
      dto.originalFilename,
      dto.mimeType,
      3600,
    );

    const intent = await this.intentRepo.create({
      userId,
      trackId: track.id,
      type: UploadIntentType.TRACK_ARTWORK,
      objectKey: presigned.objectKey,
      mimeType: dto.mimeType,
      originalFilename: dto.originalFilename,
      fileSize: dto.fileSize,
      expiresInSeconds: 3600,
    });

    return {
      artworkUploadIntentId: intent.id,
      uploadUrl: presigned.url,
      expiresAt: presigned.expiresAt,
    };
  }

  async createDownloadUrl(userId: string, trackId: string, versionId?: string) {
    const track = await this.trackRepo.findById(trackId);
    if (!track || track.userId !== userId || track.deletedAt) {
      throw new NotFoundException("That song isn't in your library anymore.");
    }

    const media = versionId
      ? track.mediaVersions.find((m) => m.id === versionId)
      : track.mediaVersions.find((m) => m.isCurrent);

    if (!media || media.processingState !== ProcessingState.READY) {
      throw new BadRequestException("Track media is not ready for download");
    }

    const url = await this.storageService.createPresignedDownload(
      media.originalObjectKey,
      3600,
    );
    // `downloadUrl` is what the web client reads; keep `url` for compatibility
    return { url, downloadUrl: url };
  }

  async completeArtworkUpload(
    userId: string,
    trackId: string,
    artworkUploadIntentId: string,
  ) {
    const intent = await this.intentRepo.findById(artworkUploadIntentId);

    if (
      !intent ||
      intent.userId !== userId ||
      intent.trackId !== trackId ||
      intent.type !== UploadIntentType.TRACK_ARTWORK
    ) {
      throw new NotFoundException("The upload ran out of time. Try uploading the song again.");
    }

    if (
      intent.status !== UploadIntentStatus.PENDING ||
      intent.expiresAt < new Date()
    ) {
      throw new BadRequestException(
        "Upload intent is expired or already processed",
      );
    }

    const track = await this.trackRepo.findById(trackId);
    if (!track || track.userId !== userId || track.deletedAt) {
      throw new NotFoundException("That song isn't in your library anymore.");
    }

    // The presigned PUT can't enforce size, so check what actually landed
    const head = await this.storageService.headObject(intent.objectKey);
    const exists = Boolean(head);
    if (head && head.contentLength > imageLimitBytes(intent.mimeType || intent.objectKey)) {
      // Bad artwork shouldn't take the track itself out of service
      await this.storageService.deleteObject(intent.objectKey).catch(() => undefined);
      await this.intentRepo.updateStatus(intent.id, UploadIntentStatus.FAILED);
      throw new BadRequestException(imageLimitMessage(intent.mimeType || intent.objectKey, "Artwork"));
    }
    if (!exists) {
      await this.intentRepo.updateStatus(intent.id, UploadIntentStatus.FAILED);
      throw new BadRequestException("The artwork didn't finish uploading. Try again.");
    }

    const artwork = await this.artworkRepo.create({
      trackId,
      originalObjectKey: intent.objectKey,
      mimeType: intent.mimeType,
    });

    await this.intentRepo.updateStatus(
      intent.id,
      UploadIntentStatus.PROCESSING,
    );

    // Enqueue a job to process the artwork (generate thumbnails)
    await this.mediaProcessingQueue.enqueueProcessArtwork({
      trackId,
      artworkId: artwork.id,
      ownerUserId: userId,
      objectKey: intent.objectKey,
    });

    return { success: true };
  }
}
