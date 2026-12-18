import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { STORAGE_SERVICE, StorageService } from "./storage.interface";

/** What an uploaded picture is for. Each has its own folder per user. */
export type ImagePurpose = "avatar" | "artist" | "station-profile" | "station-banner" | "submission-artwork" | "badge" | "event-poster" | "song-wars";

export const IMAGE_PURPOSES: readonly ImagePurpose[] = [
  "avatar",
  "artist",
  "station-profile",
  "station-banner",
  "submission-artwork",
  "badge",
  "event-poster",
  "song-wars",
];

/** Uploaded pictures live under this prefix; it's the only folder served publicly. */
export const PUBLIC_IMAGE_PREFIX = "public-images";

/** Path the web app uses to show an uploaded picture (same origin via /api/v1). */
export const PUBLIC_IMAGE_PATH = "/api/v1/media/image";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** Animated GIFs are much bigger than still pictures, so they get more room */
export const MAX_GIF_BYTES = 15 * 1024 * 1024;

/** Size limit for an image, by its type or its file name (.gif → GIF limit) */
export function imageLimitBytes(mimeOrKey: string | null | undefined): number {
  const v = (mimeOrKey || "").toLowerCase();
  return v === "image/gif" || v.endsWith(".gif") ? MAX_GIF_BYTES : MAX_IMAGE_BYTES;
}

/** "Images must be 5 MB or smaller" / "GIFs must be 15 MB or smaller" */
export function imageLimitMessage(mimeOrKey: string | null | undefined, noun = "Images"): string {
  const limit = imageLimitBytes(mimeOrKey);
  return limit === MAX_GIF_BYTES
    ? `GIFs must be ${MAX_GIF_BYTES / 1024 / 1024} MB or smaller`
    : `${noun} must be ${MAX_IMAGE_BYTES / 1024 / 1024} MB or smaller`;
}

export const IMAGE_MIME_EXTENSIONS: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

/**
 * Profile pictures, artist pictures and station images.
 *
 * Browsers upload straight to storage with a short-lived signed URL. Before a
 * key is saved anywhere, `assertOwnedImage` checks it's in the uploader's own
 * folder for that purpose and that the file really landed and is small enough,
 * so nobody can attach someone else's file (or a track's audio) as an image.
 */
@Injectable()
export class ImagesService {
  constructor(@Inject(STORAGE_SERVICE) private readonly storage: StorageService) {}

  private folder(purpose: ImagePurpose, userId: string) {
    return `${PUBLIC_IMAGE_PREFIX}/${purpose}/${userId}`;
  }

  urlFor(objectKey: string | null | undefined): string | null {
    return objectKey ? `${PUBLIC_IMAGE_PATH}/${objectKey}` : null;
  }

  /** Accepts either a storage key or the public URL we handed out, returns the key. */
  keyFrom(value: string): string {
    const prefix = `${PUBLIC_IMAGE_PATH}/`;
    const trimmed = value.trim();
    return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed;
  }

  async createUploadUrl(
    userId: string,
    input: { purpose?: string; mimeType?: string; fileSize?: number },
  ): Promise<{ uploadUrl: string; objectKey: string; imageUrl: string; maxBytes: number }> {
    const purpose = input.purpose as ImagePurpose;
    if (!IMAGE_PURPOSES.includes(purpose)) {
      throw new BadRequestException(`purpose must be one of: ${IMAGE_PURPOSES.join(", ")}`);
    }
    const mime = (input.mimeType || "").toLowerCase();
    const ext = IMAGE_MIME_EXTENSIONS[mime];
    if (!ext) throw new BadRequestException("Upload a PNG, JPG, WebP or GIF image");
    if (input.fileSize !== undefined && input.fileSize > imageLimitBytes(mime)) {
      throw new BadRequestException(imageLimitMessage(mime));
    }
    const presigned = await this.storage.createPresignedUpload(
      this.folder(purpose, userId),
      `${purpose}${ext}`,
      mime,
      15 * 60,
    );
    return {
      uploadUrl: presigned.url,
      objectKey: presigned.objectKey,
      imageUrl: this.urlFor(presigned.objectKey)!,
      maxBytes: imageLimitBytes(mime),
    };
  }

  /**
   * Returns the clean key when `value` is an image this user uploaded for
   * `purpose`; throws otherwise. Null/empty means "remove the picture".
   */
  async assertOwnedImage(
    userId: string,
    purpose: ImagePurpose,
    value: string | null | undefined,
  ): Promise<string | null> {
    if (!value || !value.trim()) return null;
    const key = this.keyFrom(value);
    const folder = `${this.folder(purpose, userId)}/`;
    if (!key.startsWith(folder) || key.includes("..") || !/^[A-Za-z0-9/_.-]+$/.test(key)) {
      throw new BadRequestException("Upload the picture again and save");
    }
    const head = await this.storage.headObject(key);
    if (!head) throw new BadRequestException("The picture didn't finish uploading. Try again.");
    if (head.contentLength > imageLimitBytes(key)) {
      await this.storage.deleteObject(key).catch(() => undefined);
      throw new BadRequestException(imageLimitMessage(key));
    }
    return key;
  }

  /** Signed download link for a public picture, or null if it isn't one. */
  /** The storage key for a public picture link, or null if it isn't one */
  publicImageKey(objectKey: string): string | null {
    const valid =
      objectKey.startsWith(`${PUBLIC_IMAGE_PREFIX}/`) &&
      !objectKey.includes("..") &&
      /^[A-Za-z0-9/_.-]+$/.test(objectKey);
    return valid ? objectKey : null;
  }

  async resolvePublic(objectKey: string): Promise<string | null> {
    const key = this.publicImageKey(objectKey);
    if (!key) return null;
    if (!(await this.storage.verifyObjectExists(key))) return null;
    return this.storage.createPresignedDownload(key, 60 * 60);
  }

  /** The storage service, for sending pictures to the browser directly */
  get store(): StorageService {
    return this.storage;
  }
}
