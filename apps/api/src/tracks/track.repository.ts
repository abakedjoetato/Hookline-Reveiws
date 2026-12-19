import { Injectable } from "@nestjs/common";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import {
  TrackSourceType,
  PlaybackCapability,
  ProcessingState,
} from "@platform/types";

@Injectable()
export class TrackRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(data: {
    userId: string;
    artistIdentityId: string;
    songName: string;
    albumName?: string;
    explicitContent?: boolean;
    bpm?: number;
    musicalKey?: string;
  }) {
    return this.prisma.track.create({
      data: {
        id: generateUuidV7(),
        userId: data.userId,
        artistIdentityId: data.artistIdentityId,
        songName: data.songName,
        normalizedSongName: data.songName.toLowerCase().trim(),
        albumName: data.albumName,
        explicitContent: data.explicitContent || false,
        sourceType: TrackSourceType.UPLOADED_AUDIO,
        playbackCapability: PlaybackCapability.NATIVE_AUDIO,
        processingState: ProcessingState.UPLOADING,
        bpm: data.bpm,
        musicalKey: data.musicalKey,
      },
    });
  }

  async createLinkTrack(data: {
    userId: string;
    artistIdentityId: string;
    songName: string;
    albumName?: string;
    explicitContent?: boolean;
    durationSeconds?: number;
    sourceType: TrackSourceType;
    playbackCapability: PlaybackCapability;
    platform: string;
    externalId: string;
    externalUrl: string;
  }) {
    const trackId = generateUuidV7();
    const [track] = await this.prisma.$transaction([
      this.prisma.track.create({
        data: {
          id: trackId,
          userId: data.userId,
          artistIdentityId: data.artistIdentityId,
          songName: data.songName,
          normalizedSongName: data.songName.toLowerCase().trim(),
          albumName: data.albumName,
          explicitContent: data.explicitContent || false,
          sourceType: data.sourceType,
          playbackCapability: data.playbackCapability,
          // Nothing to process: the audio lives on the linked site
          processingState: ProcessingState.READY,
          durationSeconds: Math.round(data.durationSeconds || 0),
        },
      }),
      this.prisma.trackExternalSource.create({
        data: {
          id: generateUuidV7(),
          trackId,
          platform: data.platform,
          externalId: data.externalId.slice(0, 255),
          externalUrl: data.externalUrl,
        },
      }),
    ]);
    return this.findById(track.id);
  }

  async findById(id: string) {
    return this.prisma.track.findUnique({
      where: { id },
      include: {
        artistIdentity: true,
        mediaVersions: {
          where: { isCurrent: true },
        },
        artworks: { orderBy: { createdAt: "desc" } },
        externalSources: { orderBy: { createdAt: "asc" }, take: 1 },
        credits: true,
      },
    });
  }

  async findManyByUserId(userId: string) {
    return this.prisma.track.findMany({
      where: { userId, deletedAt: null },
      include: {
        artistIdentity: true,
        mediaVersions: {
          where: { isCurrent: true },
        },
        artworks: { orderBy: { createdAt: "desc" } },
        externalSources: { orderBy: { createdAt: "asc" }, take: 1 },
        credits: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async search(userId: string, query: string) {
    const normalizedQuery = query.toLowerCase().trim();
    return this.prisma.track.findMany({
      where: {
        userId,
        deletedAt: null,
        OR: [
          { normalizedSongName: { contains: normalizedQuery } },
          {
            artistIdentity: {
              normalizedArtistName: { contains: normalizedQuery },
            },
          },
        ],
      },
      include: {
        artistIdentity: true,
        mediaVersions: {
          where: { isCurrent: true },
        },
        artworks: { orderBy: { createdAt: "desc" } },
        externalSources: { orderBy: { createdAt: "asc" }, take: 1 },
        credits: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async update(id: string, data: any) {
    if (data.songName) {
      data.normalizedSongName = data.songName.toLowerCase().trim();
    }
    return this.prisma.track.update({
      where: { id },
      data,
    });
  }

  async softDelete(id: string) {
    return this.prisma.track.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }
}
