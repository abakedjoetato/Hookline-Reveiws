import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsBoolean,
  IsNumber,
  MaxLength,
  Min,
  Max,
  Matches,
  ValidateIf,
  IsInt,
  IsArray,
  ArrayMaxSize,
} from "class-validator";
import { Type } from "class-transformer";

export class SearchTrackDto {
  @IsString()
  @IsNotEmpty()
  query: string;
}

export class CreateTrackUploadUrlDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  songName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  artistName: string;

  @IsString()
  @IsNotEmpty()
  originalFilename: string;

  @IsString()
  @IsNotEmpty()
  mimeType: string;

  @IsNumber()
  @Min(1)
  fileSize: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  albumName?: string;

  @IsOptional()
  @IsBoolean()
  explicitContent?: boolean;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  bpm?: number;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  musicalKey?: string;

  /** SHA-256 of the file (lowercase hex), worked out by the browser, so the same file isn't uploaded twice */
  @IsOptional()
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  sha256?: string;
}

export class CompleteTrackUploadDto {
  // Empty DTO for now, future proofing
}

export class ReplaceTrackAudioUrlDto {
  @IsString()
  @IsNotEmpty()
  originalFilename: string;

  @IsString()
  @IsNotEmpty()
  mimeType: string;

  @IsNumber()
  @Min(1)
  fileSize: number;

  /** SHA-256 of the file (lowercase hex), worked out by the browser, so the same file isn't uploaded twice */
  @IsOptional()
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  sha256?: string;
}

export class CreateArtworkUploadUrlDto {
  @IsString()
  @IsNotEmpty()
  originalFilename: string;

  @IsString()
  @IsNotEmpty()
  mimeType: string;

  @IsNumber()
  @Min(1)
  fileSize: number;
}

export class UpdateTrackDto {
  @IsOptional()
  @IsString()
  @MaxLength(150)
  songName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  artistName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  albumName?: string;

  @IsOptional()
  @IsBoolean()
  explicitContent?: boolean;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  bpm?: number;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  musicalKey?: string;

  @IsOptional()
  @IsBoolean()
  isArchived?: boolean;

  /** "Start here", in seconds; null clears it */
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(3600)
  startAtSeconds?: number | null;

  /** A new link for a link song (checked like adding one) */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  url?: string;

  /** Who made the song; replaces the whole list (checked in the service) */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  credits?: Array<{ name: string; role: string }>;
}

/** Adds a track by link (YouTube, Spotify, Apple Music, SoundCloud, Suno, ...). */
export class CreateLinkTrackDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  url: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  songName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  artistName: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  albumName?: string;

  @IsOptional()
  @IsBoolean()
  explicitContent?: boolean;

  /** Optional so hosts can see the length; links can't be measured server-side. */
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  @Max(7200)
  durationSeconds?: number;
}
