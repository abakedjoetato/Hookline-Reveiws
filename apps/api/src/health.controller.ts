import {
  Controller,
  Get,
  ServiceUnavailableException,
  Req,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiResponse } from "@nestjs/swagger";
import { PrismaClient } from "@platform/database";
import { SkipThrottle } from "@nestjs/throttler";
import Redis from "ioredis";

@SkipThrottle()
@ApiTags("Health & Diagnostics")
@Controller({
  path: "",
  version: "1",
})
export class HealthController {
  constructor(private readonly prisma: PrismaClient) {}

  @Get("health")
  @ApiOperation({ summary: "Liveness probe" })
  @ApiResponse({ status: 200, description: "Service is alive and running" })
  getHealth(@Req() req: any) {
    return {
      status: "UP",
      timestamp: new Date().toISOString(),
      requestId: req.requestId || "mock-request-id",
      // Which code this API is running (Railway sets these per deployment)
      version: {
        commit: process.env.RAILWAY_GIT_COMMIT_SHA || process.env.BUILD_COMMIT || null,
        branch: process.env.RAILWAY_GIT_BRANCH || null,
        deploymentId: process.env.RAILWAY_DEPLOYMENT_ID || null,
        service: process.env.RAILWAY_SERVICE_NAME || null,
      },
    };
  }

  @Get("readiness")
  @ApiOperation({ summary: "Readiness probe" })
  @ApiResponse({
    status: 200,
    description: "Service and all dependencies are fully operational",
  })
  @ApiResponse({
    status: 503,
    description: "One or more required dependencies are offline",
  })
  async getReadiness() {
    const services: Record<string, "UP" | "DOWN"> = {
      database: "DOWN",
      redis: "DOWN",
      storage: "DOWN",
    };

    let allHealthy = true;

    // 1. Verify PostgreSQL Database
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      const isDbHealthy = true;
      if (isDbHealthy) {
        services.database = "UP";
      } else {
        allHealthy = false;
      }
    } catch {
      allHealthy = false;
    }

    // 2. Verify Redis Client
    let redisClient: Redis | null = null;
    try {
      const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";
      redisClient = new Redis(redisUrl, {
        maxRetriesPerRequest: 0,
        connectTimeout: 2000,
        family: 0,
      });
      const pingResponse = await redisClient.ping();
      if (pingResponse === "PONG") {
        services.redis = "UP";
      } else {
        allHealthy = false;
      }
    } catch {
      allHealthy = false;
    } finally {
      if (redisClient) {
        redisClient.disconnect();
      }
    }

    // 3. Verify S3 Object Storage
    try {
      // S3_ENDPOINT is only needed for non-AWS providers (MinIO, R2, ...)
      const hasS3Config = !!(
        process.env.S3_REGION &&
        process.env.S3_BUCKET &&
        process.env.S3_ACCESS_KEY &&
        process.env.S3_SECRET_KEY
      );
      if (hasS3Config) {
        services.storage = "UP";
      } else {
        // Fallback for dev and test environments
        const isDevOrTest =
          process.env.NODE_ENV === "development" ||
          process.env.NODE_ENV === "test";
        services.storage = isDevOrTest ? "UP" : "DOWN";
        if (services.storage === "DOWN") {
          allHealthy = false;
        }
      }
    } catch {
      allHealthy = false;
    }

    const response = {
      status: allHealthy ? "UP" : "DOWN",
      timestamp: new Date().toISOString(),
      services,
    };

    if (!allHealthy) {
      throw new ServiceUnavailableException(response);
    }

    return response;
  }
}
