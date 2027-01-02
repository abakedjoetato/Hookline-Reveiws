import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  NotFound,
  PutBucketCorsCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { generateUuidV7 } from "@platform/database";
import {
  StorageService,
  PresignedUrlResponse,
  ObjectMetadata,
  StoredObject,
} from "./storage.interface";
import * as path from "path";
import { withSisterOrigins } from "@platform/validation";

@Injectable()
export class S3StorageService implements StorageService, OnModuleInit {
  private readonly logger = new Logger(S3StorageService.name);
  private s3Client: S3Client;
  /** Signs URLs the browser will use; differs when S3 is on an internal host. */
  private presignClient: S3Client;
  private bucket: string;

  constructor() {
    const region = process.env.S3_REGION || (process.env.NODE_ENV === "test" ? "us-east-1" : undefined);
    const endpoint = process.env.S3_ENDPOINT;
    const accessKeyId = process.env.S3_ACCESS_KEY || (process.env.NODE_ENV === "test" ? "test-key" : undefined);
    const secretAccessKey = process.env.S3_SECRET_KEY || (process.env.NODE_ENV === "test" ? "test-secret" : undefined);
    this.bucket = process.env.S3_BUCKET || "thequeue-media-local";
    const forcePathStyle = process.env.S3_FORCE_PATH_STYLE === "true";

    if (!region || !accessKeyId || !secretAccessKey) {
      if (process.env.NODE_ENV !== "test") {
        throw new Error("S3 environment variables are missing");
      }
    }

    this.s3Client = new S3Client({
      region,
      endpoint,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
      forcePathStyle, // Required for MinIO
      // Presigned PUT URLs must not bake in a checksum of an empty body.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });

    // e.g. S3_ENDPOINT=http://minio:9000 (container network) but browsers need
    // S3_PUBLIC_ENDPOINT=https://media.example.com
    const publicEndpoint = process.env.S3_PUBLIC_ENDPOINT || endpoint;
    this.presignClient =
      publicEndpoint === endpoint
        ? this.s3Client
        : new S3Client({
            region,
            endpoint: publicEndpoint,
            credentials: { accessKeyId, secretAccessKey },
            forcePathStyle,
            requestChecksumCalculation: "WHEN_REQUIRED",
            responseChecksumValidation: "WHEN_REQUIRED",
          });
  }

  async onModuleInit() {
    this.logger.log(
      `Initialized S3 Storage Service targeting bucket: ${this.bucket}`,
    );
    await this.applyBucketCors();
  }

  /**
   * Browsers PUT uploads straight to the bucket, so it needs a CORS rule for
   * the web origin(s). Applied at startup from S3_CORS_ORIGINS (comma list,
   * falls back to CORS_ALLOWED_ORIGINS), plus the www/plain twin of each.
   * Failure is logged, never fatal.
   */
  private async applyBucketCors() {
    if (process.env.NODE_ENV === "test") return;
    // A site on both example.com and www.example.com needs both here, or
    // uploads fail for whoever is on the address that isn't listed
    const origins = withSisterOrigins(
      (process.env.S3_CORS_ORIGINS || process.env.CORS_ALLOWED_ORIGINS || "").split(","),
    );
    if (origins.length === 0) return;
    try {
      await this.s3Client.send(
        new PutBucketCorsCommand({
          Bucket: this.bucket,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedOrigins: origins,
                AllowedMethods: ["PUT", "GET", "HEAD"],
                AllowedHeaders: ["*"],
                ExposeHeaders: ["ETag"],
                MaxAgeSeconds: 3600,
              },
            ],
          },
        }),
      );
      this.logger.log(`Applied bucket CORS for: ${origins.join(", ")}`);
    } catch (error: any) {
      this.logger.warn(
        `Could not apply bucket CORS (${error?.name ?? "error"}): ${error?.message}`,
      );
    }
  }

  private generateSafeObjectKey(
    prefix: string,
    originalFilename: string,
  ): string {
    const ext = path.extname(originalFilename).toLowerCase();
    const uniqueId = generateUuidV7();
    // Using a date-based partition helps prevent S3 throttling in large buckets
    const datePartition = new Date()
      .toISOString()
      .slice(0, 10)
      .replace(/-/g, "/");
    return `${prefix}/${datePartition}/${uniqueId}${ext}`;
  }

  async createPresignedUpload(
    prefix: string,
    filename: string,
    mimeType: string,
    expiresInSeconds: number = 3600,
    exactBytes?: number,
  ): Promise<PresignedUrlResponse> {
    const objectKey = this.generateSafeObjectKey(prefix, filename);
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: objectKey,
      ContentType: mimeType,
      // Signed into the link, so storage refuses a file of another size
      ...(exactBytes ? { ContentLength: exactBytes } : {}),
    });

    const url = await getSignedUrl(this.presignClient, command, {
      expiresIn: expiresInSeconds,
    });

    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);

    return {
      url,
      objectKey,
      expiresAt,
    };
  }

  async createPresignedDownload(
    objectKey: string,
    expiresInSeconds: number = 3600,
  ): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: objectKey,
    });

    return getSignedUrl(this.presignClient, command, {
      expiresIn: expiresInSeconds,
    });
  }

  async headObject(objectKey: string): Promise<ObjectMetadata | null> {
    try {
      const command = new HeadObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
      });

      const response = await this.s3Client.send(command);

      return {
        contentLength: response.ContentLength || 0,
        contentType: response.ContentType || "application/octet-stream",
        eTag: response.ETag,
      };
    } catch (error: any) {
      if (error instanceof NotFound || error.name === "NotFound") {
        return null;
      }
      this.logger.error(`Error heading object ${objectKey}: ${error.message}`);
      throw error;
    }
  }

  async getObject(objectKey: string): Promise<StoredObject | null> {
    try {
      const res = await this.s3Client.send(new GetObjectCommand({ Bucket: this.bucket, Key: objectKey }));
      if (!res.Body) return null;
      return {
        body: res.Body as NodeJS.ReadableStream,
        contentType: res.ContentType || "application/octet-stream",
        contentLength: res.ContentLength,
        eTag: res.ETag,
      };
    } catch (error: any) {
      if (error?.name === "NoSuchKey" || error?.name === "NotFound" || error?.$metadata?.httpStatusCode === 404) return null;
      this.logger.error(`Error reading object ${objectKey}: ${error.message}`);
      throw error;
    }
  }

  async verifyObjectExists(objectKey: string): Promise<boolean> {
    const metadata = await this.headObject(objectKey);
    return metadata !== null;
  }

  async deleteObject(objectKey: string): Promise<void> {
    try {
      const command = new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
      });

      await this.s3Client.send(command);
    } catch (error: any) {
      this.logger.error(`Error deleting object ${objectKey}: ${error.message}`);
      throw error;
    }
  }
}
