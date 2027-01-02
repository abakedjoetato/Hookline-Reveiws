export const STORAGE_SERVICE = "STORAGE_SERVICE";

export interface PresignedUrlResponse {
  url: string;
  objectKey: string;
  expiresAt: Date;
}

export interface ObjectMetadata {
  contentLength: number;
  contentType: string;
  eTag?: string;
}

export interface StorageService {
  createPresignedUpload(
    prefix: string,
    filename: string,
    mimeType: string,
    expiresInSeconds?: number,
    /** Set: storage turns away a file of any other size */
    exactBytes?: number,
  ): Promise<PresignedUrlResponse>;

  createPresignedDownload(
    objectKey: string,
    expiresInSeconds?: number,
  ): Promise<string>;

  headObject(objectKey: string): Promise<ObjectMetadata | null>;

  deleteObject(objectKey: string): Promise<void>;

  verifyObjectExists(objectKey: string): Promise<boolean>;

  /** Reads a stored file (null when it doesn't exist), to send it to the browser directly */
  getObject?(objectKey: string): Promise<StoredObject | null>;
}

export interface StoredObject {
  body: NodeJS.ReadableStream;
  contentType: string;
  contentLength?: number;
  eTag?: string;
}
